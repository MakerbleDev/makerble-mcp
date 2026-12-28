/**
 * server.js — Makerble MCP HTTP Server
 *
 * Authentication — sources checked in order of priority:
 *   1. Request headers:  X-Makerble-Key, or X-Makerble-Email + X-Makerble-Token  (programmatic / Claude Code)
 *   2. Query parameters: ?key=mk_live_...   (personal link from Makerble's User Settings, then AI assistants)
 *                        ?email=...&token=... (personal URL from /connect page)
 *   3. Environment vars: MAKERBLE_EMAIL + MAKERBLE_TOKEN       (single-org fallback / local dev)
 *
 * Environment (which Makerble deployment to talk to) — same resolution pattern:
 *   1. Request header:  X-Makerble-Env
 *   2. Query parameter: ?env=qa|preview|preprod|production
 *   3. Defaults to "production" if not supplied (so existing links keep working).
 *
 * Endpoints:
 *   GET  /          — health check
 *   GET  /capabilities.json — each tool and the Makerble capabilities it belongs to, read daily by Makerble (CP-9785)
 *   GET  /connect   — self-service web UI for non-technical users to get their personal MCP URL
 *   POST /auth      — JSON endpoint called by the /connect page (email+password → token+URL)
 *   POST /mcp       — Streamable HTTP transport (MCP spec 2025-03-26), stateless
 *   GET  /sse       — retired legacy SSE transport; returns 410 Gone pointing to /mcp
 *   POST /messages  — retired legacy SSE transport; returns 410 Gone pointing to /mcp
 *
 * Environment variables (Vercel dashboard):
 *   MAKERBLE_BASE_URL — optional, overrides the "production" entry in ENV_CONFIG below
 *   MAKERBLE_EMAIL    — optional org-wide fallback email
 *   MAKERBLE_TOKEN    — optional org-wide fallback token
 */

import express from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { makeApiClient, buildTools, registerTools } from "./makerble-tools.js";
import { CAPABILITY_LINKS } from "./capability-links.js";

// ─── Config ───────────────────────────────────────────────────────────────────

const ENV_EMAIL = process.env.MAKERBLE_EMAIL || "";
const ENV_TOKEN = process.env.MAKERBLE_TOKEN || "";
const PORT      = process.env.PORT           || 3000;

// ─── Environment config ───────────────────────────────────────────────────────
// The four Makerble deployments. Each tab on /connect maps to one of these keys.
// MAKERBLE_BASE_URL (if set) overrides the production entry, preserving the old
// single-environment behaviour for anyone who hasn't updated their deployment.

const ENV_CONFIG = {
  production: {
    label:   "Production",
    baseUrl: process.env.MAKERBLE_BASE_URL || "https://makerble.com/api/v2",
  },
  preprod: {
    label:   "Pre-production",
    baseUrl: "https://pre-production.makerble.com/api/v2",
  },
  qa: {
    label:   "QA",
    baseUrl: "https://qa.makerble.com/api/v2",
  },
  preview: {
    label:   "Preview",
    baseUrl: "https://preview.makerble.com/api/v2",
  },
};

const DEFAULT_ENV = "production";

// ─── Credential resolution ────────────────────────────────────────────────────
// Called per-request so each user's credentials are isolated.

function resolveCredentials(req) {
  // 0. An AI assistant key (CP-9182), from a personal link made in Makerble. Its use is billed to the
  //    organisation chosen for it.
  const key = req.headers["x-makerble-key"] || req.query.key;
  if (key && key.toString().startsWith("mk_live_")) {
    return { key: key.toString(), source: req.headers["x-makerble-key"] ? "headers" : "query" };
  }

  // 1. Headers (programmatic clients / Claude Code)
  const headerEmail = req.headers["x-makerble-email"];
  const headerToken = req.headers["x-makerble-token"];
  if (headerEmail && headerToken) {
    return { email: headerEmail, token: headerToken, source: "headers" };
  }

  // 2. Query params (personal URL from /connect page)
  const queryEmail = req.query.email;
  const queryToken = req.query.token;
  if (queryEmail && queryToken) {
    return { email: queryEmail, token: queryToken, source: "query" };
  }

  // 3. Environment variables (org-wide fallback / local dev)
  if (ENV_EMAIL && ENV_TOKEN) {
    return { email: ENV_EMAIL, token: ENV_TOKEN, source: "env" };
  }

  return null;
}

// ─── AI assistant link (CP-9182) ──────────────────────────────────────────────
// Makes the person's AI assistant link through API v2, billed to the organisation they choose. With one
// organisation it is chosen for them; with several the /connect page asks which (choose_organisation); with
// none there is nothing to bill, so they're told. A Makerble environment that doesn't have the endpoint yet
// answers 404, and the old email and token link is made instead (key: null) until it does.

async function makeAssistantLink(env, email, token, charityId) {
  const headers = {
    "X-User-Email": email,
    "X-User-Token": token,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const status = await fetch(`${env.baseUrl}/ai_assistant_link`, { headers });
  if (status.status === 404) return { key: null };
  if (!status.ok) return failure(502, "Makerble couldn't make your link just now. Please try again in a moment.");

  const { organisations = [] } = await status.json();
  if (organisations.length === 0) {
    return failure(403, "You'll be able to connect an AI assistant once you're part of an organisation on Makerble.");
  }

  const chosen = charityId
    ? organisations.find((o) => String(o.id) === String(charityId))
    : organisations.length === 1 && organisations[0];
  if (!chosen) {
    return { error: true, status: 409, body: { choose_organisation: true, organisations } };
  }

  const created = await fetch(`${env.baseUrl}/ai_assistant_link`, {
    method: "POST",
    headers,
    body: JSON.stringify({ charity_id: chosen.id }),
  });
  if (!created.ok) return failure(502, "Makerble couldn't make your link just now. Please try again in a moment.");

  const { url } = await created.json();
  return { key: new URL(url).searchParams.get("key"), organisationName: chosen.name };
}

function failure(status, error) {
  return { error: true, status, body: { error } };
}

// ─── Environment resolution ───────────────────────────────────────────────────
// Same header → query → default pattern as credentials. Unknown values fall
// back to production rather than erroring, so a typo can't silently break a link.

function resolveEnvironment(req) {
  const raw = (req.headers["x-makerble-env"] || req.query.env || DEFAULT_ENV)
    .toString()
    .toLowerCase();
  const key = ENV_CONFIG[raw] ? raw : DEFAULT_ENV;
  return { key, ...ENV_CONFIG[key] };
}

// ─── MCP Server factory ───────────────────────────────────────────────────────
// Creates a fresh Server instance per session with credentials AND environment
// scoped to that user/session — two users can be pointed at different deployments
// at the same time.

function createMcpServer(creds, baseUrl) {
  const api    = makeApiClient(baseUrl, creds.email, creds.token, creds.key);
  const tools  = buildTools(api);
  const server = new Server(
    { name: "makerble-mcp", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );
  registerTools(server, tools);
  return server;
}

// ─── Express app ─────────────────────────────────────────────────────────────

const app = express();

// Trust Vercel's proxy headers (X-Forwarded-Proto, X-Forwarded-Host) so
// req.protocol correctly reports "https" instead of the default "http" —
// otherwise personal MCP links generated by /auth come out as http://,
// which clients like ChatGPT reject outright as an unsafe URL.
app.set("trust proxy", 1);

app.use(express.json());

// ─────────────────────────────────────────────────────────────────────────────
// Health check
// ─────────────────────────────────────────────────────────────────────────────

app.get("/", (_req, res) => {
  res.json({
    name: "Makerble MCP Server",
    version: "1.0.0",
    status: "ok",
    endpoints: {
      connect:        "GET  /connect  — get your personal MCP URL (no technical knowledge needed)",
      streamableHttp: "POST /mcp      — MCP Streamable HTTP transport",
    },
    auth: "Pass credentials via headers (X-Makerble-Email / X-Makerble-Token), " +
          "query params (?email=&token=), or set MAKERBLE_EMAIL / MAKERBLE_TOKEN env vars.",
    environment: "Pass X-Makerble-Env header or ?env= query param " +
                 `(${Object.keys(ENV_CONFIG).join(" | ")}). Defaults to "${DEFAULT_ENV}".`,
    docs: "https://app.swaggerhub.com/apis/makerble/makerble-api/2.0.0",
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// /capabilities.json — which Makerble capability each tool belongs to (CP-9785)
// ─────────────────────────────────────────────────────────────────────────────
// Public, like the tool names themselves: it holds nothing about any organisation.

app.get("/capabilities.json", (_req, res) => {
  res.json({ tools: CAPABILITY_LINKS });
});

// ─────────────────────────────────────────────────────────────────────────────
// /connect — self-service page for non-technical users
// ─────────────────────────────────────────────────────────────────────────────

app.get("/connect", (_req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Connect to Makerble — AI Integration</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f5f7fa;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      color: #1a1a2e;
    }

    .card {
      background: #fff;
      border-radius: 16px;
      box-shadow: 0 4px 24px rgba(0,0,0,0.08);
      width: 100%;
      max-width: 480px;
      padding: 40px;
    }

    .logo {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 28px;
    }

    .logo-mark {
      width: 36px;
      height: 36px;
      background: #0d6efd;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      font-weight: 700;
      font-size: 18px;
      flex-shrink: 0;
    }

    .logo-text {
      font-size: 20px;
      font-weight: 700;
      color: #1a1a2e;
    }

    h1 {
      font-size: 22px;
      font-weight: 700;
      margin-bottom: 8px;
    }

    .subtitle {
      font-size: 15px;
      color: #555;
      margin-bottom: 28px;
      line-height: 1.5;
    }

    label {
      display: block;
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 6px;
      color: #333;
    }

    input {
      width: 100%;
      padding: 11px 14px;
      border: 1.5px solid #dde1e9;
      border-radius: 8px;
      font-size: 15px;
      outline: none;
      transition: border-color 0.15s;
      margin-bottom: 18px;
      background: #fafbfc;
    }

    input:focus { border-color: #0d6efd; background: #fff; }

    select {
      width: 100%;
      padding: 11px 14px;
      border: 1.5px solid #767676;
      border-radius: 8px;
      font-size: 15px;
      margin-bottom: 6px;
      background: #fafbfc;
    }

    .hint { margin: 0 0 18px; font-size: 13px; color: #5d6883; }

    button {
      width: 100%;
      padding: 13px;
      background: #0d6efd;
      color: white;
      border: none;
      border-radius: 8px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s, opacity 0.15s;
    }

    button:hover:not(:disabled) { background: #0b5ed7; }
    button:disabled { opacity: 0.6; cursor: not-allowed; }

    .error {
      margin-top: 16px;
      padding: 12px 14px;
      background: #fff0f0;
      border: 1px solid #ffc5c5;
      border-radius: 8px;
      color: #c0392b;
      font-size: 14px;
      display: none;
    }

    .result {
      margin-top: 24px;
      display: none;
    }

    .result h2 {
      font-size: 17px;
      font-weight: 700;
      margin-bottom: 8px;
      color: #1a7a4a;
    }

    .result p {
      font-size: 14px;
      color: #555;
      margin-bottom: 14px;
      line-height: 1.5;
    }

    .url-box {
      position: relative;
      margin-bottom: 18px;
    }

    .url-display {
      width: 100%;
      padding: 11px 44px 11px 14px;
      border: 1.5px solid #b7e4c7;
      border-radius: 8px;
      font-size: 13px;
      background: #f0fdf4;
      color: #1a1a2e;
      word-break: break-all;
      font-family: "SF Mono", "Fira Code", "Fira Mono", monospace;
      line-height: 1.5;
      white-space: pre-wrap;
      cursor: text;
      min-height: 48px;
    }

    .copy-btn {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      width: 32px;
      height: 32px;
      padding: 0;
      background: #fff;
      border: 1.5px solid #b7e4c7;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.15s;
      flex-shrink: 0;
    }

    .copy-btn:hover { background: #f0fdf4; }
    .copy-btn svg { width: 16px; height: 16px; stroke: #1a7a4a; }
    .copy-btn.copied { background: #dcfce7; border-color: #86efac; }

    .security-note {
      display: flex;
      gap: 10px;
      padding: 12px 14px;
      background: #fffbeb;
      border: 1px solid #fde68a;
      border-radius: 8px;
      font-size: 13px;
      color: #78350f;
      line-height: 1.5;
      margin-bottom: 18px;
    }

    .security-note svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      margin-top: 1px;
      stroke: #b45309;
    }

    .regen-btn {
      background: none;
      color: #0d6efd;
      border: 1.5px solid #0d6efd;
      margin-top: 4px;
      font-size: 14px;
      padding: 10px;
    }

    .regen-btn:hover:not(:disabled) { background: #f0f6ff; }

    .platforms {
      margin-top: 20px;
    }

    .platforms h3 {
      font-size: 14px;
      font-weight: 700;
      color: #333;
      margin-bottom: 12px;
    }

    .platform {
      margin-bottom: 14px;
    }

    .platform-name {
      font-size: 13px;
      font-weight: 600;
      color: #444;
      margin-bottom: 4px;
    }

    .platform-steps {
      font-size: 13px;
      color: #666;
      line-height: 1.6;
      padding-left: 2px;
    }

    .platform-steps code {
      background: #f0f0f0;
      padding: 1px 5px;
      border-radius: 4px;
      font-family: monospace;
      font-size: 12px;
    }

    .divider {
      border: none;
      border-top: 1px solid #eee;
      margin: 20px 0;
    }

    .spinner {
      display: inline-block;
      width: 18px;
      height: 18px;
      border: 2.5px solid rgba(255,255,255,0.4);
      border-top-color: white;
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
      vertical-align: middle;
      margin-right: 8px;
    }

    @keyframes spin { to { transform: rotate(360deg); } }

    .env-tabs {
      display: flex;
      gap: 6px;
      margin-bottom: 24px;
      background: #f0f2f6;
      border-radius: 10px;
      padding: 4px;
    }

    .env-tab {
      flex: 1;
      text-align: center;
      padding: 9px 6px;
      border-radius: 7px;
      font-size: 13px;
      font-weight: 600;
      color: #555;
      cursor: pointer;
      user-select: none;
      transition: background 0.15s, color 0.15s;
    }

    .env-tab:hover { color: #1a1a2e; }

    .env-tab.active {
      background: #fff;
      color: #0d6efd;
      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
    }

    .env-badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
      background: #eef4ff;
      color: #0d6efd;
      margin-bottom: 14px;
    }

    .env-badge.non-prod {
      background: #fff7ed;
      color: #c2410c;
    }

    .password-box {
      position: relative;
      margin-bottom: 18px;
    }

    .password-box input {
      margin-bottom: 0;
      padding-right: 44px;
    }

    .toggle-pw {
      position: absolute;
      right: 6px;
      top: 50%;
      transform: translateY(-50%);
      width: 32px;
      height: 32px;
      padding: 0;
      background: transparent;
      border: none;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      border-radius: 6px;
    }

    .toggle-pw:hover { background: #f0f2f6; }
    .toggle-pw svg { width: 18px; height: 18px; stroke: #777; }
    .toggle-pw.active svg { stroke: #0d6efd; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">
      <div class="logo-mark">M</div>
      <div class="logo-text">Makerble</div>
    </div>

    <div id="formSection">
      <h1>Connect to your AI assistant</h1>
      <p class="subtitle">
        Sign in with your Makerble account to get a personal link that lets
        Claude, ChatGPT, and other AI assistants access your Makerble data.
      </p>
      <p class="subtitle">
        Already signed in to Makerble? Get your link from
        <a id="settingsLink" href="https://makerble.com/ai_assistant_link">User Settings, then AI assistants</a>,
        where you also choose which organisation its use is billed to.
      </p>

      <div class="env-tabs" id="envTabs">
        <div class="env-tab active" data-env="production">Production</div>
        <div class="env-tab" data-env="qa">QA</div>
        <div class="env-tab" data-env="preview">Preview</div>
        <div class="env-tab" data-env="preprod">Pre-prod</div>
      </div>

      <label for="email">Makerble email</label>
      <input type="email" id="email" placeholder="you@yourorganisation.org" autocomplete="email" />

      <label for="password">Makerble password</label>
      <div class="password-box">
        <input type="password" id="password" placeholder="••••••••" autocomplete="current-password" />
        <button type="button" class="toggle-pw" id="togglePw" onclick="togglePassword()" title="Show password" aria-label="Show password">
          <svg id="eyeIcon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
            <circle cx="12" cy="12" r="3"></circle>
          </svg>
        </button>
      </div>

      <div id="organisationBox" hidden>
        <label for="organisation">Organisation to bill for its use</label>
        <select id="organisation"></select>
        <p class="hint">Your assistant's use counts as API usage for this organisation.</p>
      </div>

      <button id="connectBtn" onclick="connect()">Get my personal link</button>
      <div class="error" id="errorBox"></div>
    </div>

    <div class="result" id="resultSection">
      <h2>✓ Your personal MCP link is ready</h2>
      <div class="env-badge" id="envBadge"></div>
      <p class="hint" id="billedTo" hidden></p>
      <p>Copy the link below and paste it into your AI assistant. That's it — no further setup needed.</p>

      <div class="url-box">
        <div class="url-display" id="urlDisplay"></div>
        <button class="copy-btn" id="copyBtn" onclick="copyUrl()" title="Copy link">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
        </button>
      </div>

      <div class="security-note">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
          <line x1="12" y1="9" x2="12" y2="13"></line>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <span>
          <strong>Keep this link private.</strong> It gives access to your Makerble data.
          Don't share it in emails, Slack, or anywhere others might see it.
          If you think it's been compromised, use the button below to generate a new one.
        </span>
      </div>

      <button class="regen-btn" onclick="regenerate()">Generate a new link</button>

      <hr class="divider" />

      <div class="platforms">
        <h3>How to connect your AI assistant</h3>

        <div class="platform">
          <div class="platform-name">Claude (claude.ai)</div>
          <div class="platform-steps">
            Go to <strong>Settings → Integrations → Add integration</strong>,
            choose <strong>Custom MCP</strong>, and paste your link.
          </div>
        </div>

        <div class="platform">
          <div class="platform-name">Claude Desktop app</div>
          <div class="platform-steps">
            Open <strong>Settings → Integrations</strong> and paste your link,
            or ask your IT team to add it to the config file for you.
          </div>
        </div>

        <div class="platform">
          <div class="platform-name">ChatGPT (Plus / Pro)</div>
          <div class="platform-steps">
            Go to <strong>Settings → Apps → Create app → Remote MCP</strong>
            and paste your link. (Requires ChatGPT Plus or Pro with Developer Mode enabled.)
          </div>
        </div>

        <div class="platform">
          <div class="platform-name">Microsoft Copilot</div>
          <div class="platform-steps">
            Copilot currently requires an IT admin to connect MCP servers via Copilot Studio.
            Share this page with your IT team and give them your link.
          </div>
        </div>

        <div class="platform">
          <div class="platform-name">Gemini</div>
          <div class="platform-steps">
            MCP connections for Gemini currently require a developer.
            Share this page with your IT team and give them your link.
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    let currentUrl = "";
    let selectedEnv = "production";
    const SETTINGS_URLS = ${JSON.stringify(Object.fromEntries(Object.entries(ENV_CONFIG).map(([key, env]) => [key, env.baseUrl.replace(/\/api\/v2$/, "/ai_assistant_link")])))};

    document.getElementById("envTabs").addEventListener("click", (e) => {
      const tab = e.target.closest(".env-tab");
      if (!tab) return;
      document.querySelectorAll(".env-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      selectedEnv = tab.dataset.env;
      document.getElementById("settingsLink").href = SETTINGS_URLS[selectedEnv];
      document.getElementById("organisationBox").hidden = true;
    });

    function togglePassword() {
      const input = document.getElementById("password");
      const btn   = document.getElementById("togglePw");
      const icon  = document.getElementById("eyeIcon");
      const showing = input.type === "text";

      input.type = showing ? "password" : "text";
      btn.classList.toggle("active", !showing);
      btn.title = showing ? "Show password" : "Hide password";
      btn.setAttribute("aria-label", btn.title);

      icon.innerHTML = showing
        ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>'
        : '<path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a18.6 18.6 0 0 1 5.06-5.94M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a18.6 18.6 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line>';
    }

    async function connect() {
      const email    = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;
      const btn      = document.getElementById("connectBtn");
      const errorBox = document.getElementById("errorBox");

      if (!email || !password) {
        showError("Please enter both your email address and password.");
        return;
      }

      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span>Connecting…';
      errorBox.style.display = "none";

      try {
        const res  = await fetch("/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, env: selectedEnv, charity_id: chosenOrganisation() }),
        });
        const data = await res.json();

        if (data.choose_organisation) {
          showOrganisations(data.organisations);
          return;
        }

        if (!res.ok) {
          showError(data.error || "Sign-in failed. Please check your email and password.");
          return;
        }

        currentUrl = data.mcp_url;
        document.getElementById("urlDisplay").textContent = currentUrl;

        const badge = document.getElementById("envBadge");
        badge.textContent = data.env_label + " environment";
        badge.classList.toggle("non-prod", data.env !== "production");

        const billedTo = document.getElementById("billedTo");
        billedTo.hidden = !data.organisation_name;
        billedTo.textContent = data.organisation_name
          ? "Its use counts as API usage for " + data.organisation_name + ". Any earlier personal link has stopped working."
          : "";

        document.getElementById("formSection").style.display  = "none";
        document.getElementById("resultSection").style.display = "block";

      } catch {
        showError("Something went wrong. Please try again in a moment.");
      } finally {
        btn.disabled = false;
        btn.textContent = "Get my personal link";
      }
    }

    // Someone in several organisations chooses which one their assistant's use is billed to (CP-9182).
    function chosenOrganisation() {
      const box = document.getElementById("organisationBox");
      return box.hidden ? undefined : document.getElementById("organisation").value;
    }

    function showOrganisations(organisations) {
      const select = document.getElementById("organisation");
      select.replaceChildren(...organisations.map((o) => new Option(o.name, o.id)));
      document.getElementById("organisationBox").hidden = false;
      select.focus();
    }

    function showError(msg) {
      const box = document.getElementById("errorBox");
      box.textContent = msg;
      box.style.display = "block";
    }

    async function copyUrl() {
      try {
        await navigator.clipboard.writeText(currentUrl);
        const btn = document.getElementById("copyBtn");
        btn.classList.add("copied");
        btn.innerHTML = \`<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>\`;
        setTimeout(() => {
          btn.classList.remove("copied");
          btn.innerHTML = \`<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>\`;
        }, 2000);
      } catch {
        // Fallback: select the text
        const el = document.getElementById("urlDisplay");
        const range = document.createRange();
        range.selectNodeContents(el);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      }
    }

    function regenerate() {
      currentUrl = "";
      document.getElementById("urlDisplay").textContent = "";
      document.getElementById("resultSection").style.display = "none";
      document.getElementById("formSection").style.display   = "block";
      document.getElementById("email").value    = "";
      document.getElementById("password").value = "";
      document.getElementById("errorBox").style.display = "none";
      // Note: leaves the environment tab as-is, since regenerating is usually
      // for the same environment (e.g. a rotated token).
    }

    // Allow Enter key to submit
    document.addEventListener("keydown", (e) => {
      if (e.key === "Enter") connect();
    });
  </script>
</body>
</html>`);
});

// ─────────────────────────────────────────────────────────────────────────────
// /auth — called by the /connect page
// Accepts { email, password }, calls Makerble sign-in, returns personal MCP URL
// ─────────────────────────────────────────────────────────────────────────────

app.post("/auth", async (req, res) => {
  const { email, password, env: rawEnv, charity_id: charityId } = req.body || {};

  if (!email || !password) {
    return res.status(400).json({ error: "email and password are required." });
  }

  const envKey = ENV_CONFIG[rawEnv] ? rawEnv : DEFAULT_ENV;
  const env    = ENV_CONFIG[envKey];

  try {
    const body = new URLSearchParams({
      "user[email]":    email,
      "user[password]": password,
    });
    const response = await fetch(`${env.baseUrl}/users/sign_in`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const data = await response.json();

    // Someone who hasn't accepted their Makerble invitation has no password of their own yet (CP-9182).
    if (data.error === "invitation-pending") {
      return res.status(401).json({
        error: "You haven't set your Makerble password yet. Open the invitation email we sent you to set one, " +
               "or use Forgot your password? on the Makerble sign in page to get a new invitation link.",
      });
    }

    if (!response.ok || !data.authentication_token) {
      return res.status(401).json({
        error: `Invalid email or password for ${env.label}. Please check your details and try again.`,
      });
    }

    // We use the request host so this works on any deployment (Vercel, localhost, custom domain).
    // Protocol: trust the (now-trusted) req.protocol, but fall back to https unless
    // we're clearly on localhost — belt-and-braces against ever generating an
    // http:// link again, which clients like ChatGPT reject as unsafe.
    const isLocalhost = /^(localhost|127\.0\.0\.1)/.test(req.get("host") || "");
    const protocol = isLocalhost ? req.protocol : "https";
    const host   = `${protocol}://${req.get("host")}`;

    // The link carries an AI assistant key whose use counts as API usage for an organisation the person
    // chooses (CP-9182), the same link as Makerble's User Settings, then AI assistants.
    const link = await makeAssistantLink(env, email, data.authentication_token, charityId);
    if (link.error) return res.status(link.status).json(link.body);

    const mcpUrl = link.key
      ? `${host}/mcp?key=${encodeURIComponent(link.key)}&env=${envKey}`
      : `${host}/mcp?email=${encodeURIComponent(email)}` +
        `&token=${encodeURIComponent(data.authentication_token)}` +
        `&env=${envKey}`;

    return res.json({
      mcp_url:  mcpUrl,
      organisation_name: link.organisationName || null,
      user_id:  data.user_id,
      env:      envKey,
      env_label: env.label,
    });

  } catch (err) {
    console.error("Auth error:", err);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Streamable HTTP transport  (MCP 2025-03-26)
// ─────────────────────────────────────────────────────────────────────────────

app.all("/mcp", async (req, res) => {
  const creds = resolveCredentials(req);
  const env   = resolveEnvironment(req);

  if (!creds) {
    return res.status(401).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Unauthorised: no Makerble credentials supplied. " +
                 "Visit /connect to get your personal MCP link, or pass " +
                 "X-Makerble-Email and X-Makerble-Token headers.",
      },
      id: null,
    });
  }

  // Stateless mode. This runs on Vercel, where consecutive requests are served
  // by different short-lived instances, so an in-memory session map (the old
  // `sessions[sessionId]` lookup) misses on almost every call after
  // `initialize` and the client gets "Bad request: no valid session ID".
  // Credentials and environment arrive on every request (headers or the
  // personal-link query string), so nothing needs to persist between calls:
  // each POST gets a fresh Server + transport, and no Mcp-Session-Id is
  // issued. A stale Mcp-Session-Id cached by a client is ignored rather than
  // rejected, so old connections recover without a disconnect/reconnect.
  if (req.method !== "POST") {
    // No server-initiated SSE stream and no session to DELETE in stateless mode.
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed. Use POST for MCP requests." },
      id: null,
    });
  }

  try {
    const server    = createMcpServer(creds, env.baseUrl);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);

  } catch (err) {
    console.error("Error on /mcp:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Legacy SSE transport  (MCP 2024-11-05) — retired
// ─────────────────────────────────────────────────────────────────────────────
// The old SSE transport can't work on Vercel: replies travel down the stream
// opened by GET /sse, so every POST /messages must reach the same instance,
// and Vercel spreads requests across short-lived instances and caps how long
// a function may run. The spec has deprecated it in favour of Streamable
// HTTP, and /connect only hands out /mcp links, so these routes now return
// 410 Gone with a pointer to /mcp.

function sseRetired(_req, res) {
  res.status(410).json({
    jsonrpc: "2.0",
    error: {
      code: -32000,
      message: "The legacy SSE transport (/sse, /messages) has been retired. " +
               "Use the Streamable HTTP endpoint at /mcp instead — visit /connect " +
               "to get your personal /mcp link.",
    },
    id: null,
  });
}

app.all("/sse", sseRetired);
app.all("/messages", sseRetired);

// ─────────────────────────────────────────────────────────────────────────────
// Start
// ─────────────────────────────────────────────────────────────────────────────

if (process.env.NODE_ENV !== "test") {
  app.listen(PORT, () => {
    console.log(`\nMakerble MCP Server running on port ${PORT}`);
    console.log(`  Connect page:     http://localhost:${PORT}/connect`);
    console.log(`  Streamable HTTP:  http://localhost:${PORT}/mcp\n`);
  });
}

export default app;
