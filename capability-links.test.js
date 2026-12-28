// Every tool says which Makerble capability it belongs to (CP-9785). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeApiClient, buildTools } from "./makerble-tools.js";
import { CAPABILITIES, CAPABILITY_LINKS } from "./capability-links.js";

const toolNames = buildTools(makeApiClient("https://example.com", "email", "token")).map((tool) => tool.name);
const ALONE = ["shared", "unassigned"];
// How many tools had no capability when the list was made. Lower it as capabilities are added; never raise it.
const MOST_UNASSIGNED = 92;

test("every tool names its capability", () => {
  const missing = toolNames.filter((name) => !CAPABILITY_LINKS[name]);
  assert.deepEqual(missing, [], `Add to CAPABILITY_LINKS in capability-links.js, with the keys of their capabilities: ${missing.join(", ")}`);
});

test("every line is for a tool that exists", () => {
  const stale = Object.keys(CAPABILITY_LINKS).filter((name) => !toolNames.includes(name));
  assert.deepEqual(stale, [], `Take out of capability-links.js: ${stale.join(", ")}`);
});

test("every key is a capability, or shared or unassigned on its own", () => {
  const wrong = Object.entries(CAPABILITY_LINKS).filter(([, keys]) => {
    if (keys.length === 1 && ALONE.includes(keys[0])) return false;
    return keys.length === 0 || keys.some((key) => !CAPABILITIES.includes(key));
  });
  assert.deepEqual(wrong, [], "Use keys listed in CAPABILITIES in capability-links.js, or shared or unassigned on its own");
});

test("no more tools are unassigned than before", () => {
  const unassigned = Object.values(CAPABILITY_LINKS).filter((keys) => keys.includes("unassigned")).length;
  assert.ok(unassigned <= MOST_UNASSIGNED,
    `${unassigned} tools are unassigned, and the most allowed is ${MOST_UNASSIGNED}. Create the capability in Makerble's Site Overview and use its key.`);
});
