/**
 * makerble-tools.js
 * All 503 Makerble MCP tool definitions.
 * Imported by server.js and used by both transports (stdio & HTTP).
 */

import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";

// What makerble_create_task and makerble_update_task can set (CP-8845).
const TASK_ASSIGNEE_SETTINGS = ["only_me", "individual_list", "only_charity_colleagues", "only_project_colleagues", "charity_plus_network"];
const TASK_SHARE_SETTINGS = ["everyone", "only_charity_colleagues", "only_project_colleagues", "only_me", "charity_plus_network"];
const TASK_FIELDS = {
  name: { type: "string", description: "What to do, e.g. 'Call Amara's school'" },
  description: { type: "string", description: "More detail" },
  deadline: { type: ["string", "null"], description: "YYYY-MM-DD, or YYYY-MM-DD HH:MM. null removes it" },
  done: { type: "boolean", description: "true marks it done, false undoes that" },
  beneficiary_id: { type: ["number", "null"], description: "The Contact (Beneficiary) it is about" },
  charity_id: { type: "number", description: "The Organisation (Charity). Left out: the Contact's" },
  source_story_id: { type: ["number", "null"], description: "The story (Survey Response or case note) the task was made from, which the user must be able to see. null removes it" },
  assignee_ids: { type: "array", items: { type: "number" }, description: "The ids of the people (Users) to do it" },
  assignee_setting: { type: "string", enum: TASK_ASSIGNEE_SETTINGS, description: "Instead of assignee_ids, to give it to a group: everyone in the Organisation, everyone on its Projects, or the Organisation and its network. only_me is the task's creator" },
  share_setting: { type: "string", enum: TASK_SHARE_SETTINGS, description: "Who else its details are shared with" },
  project_ids: { type: "array", items: { type: "number" }, description: "Projects (workspaces) it belongs to" },
  case_ids: { type: "array", items: { type: "number" }, description: "Cases it belongs to" },
  survey_ids: { type: "array", items: { type: "number" }, description: "Surveys (Story Categories) it relates to" },
  indicator_ids: { type: "array", items: { type: "number" }, description: "Metrics (Indicators) it relates to" },
  change_ids: { type: "array", items: { type: "number" }, description: "Activity Trackers (Changes) it relates to" },
  outcome_ids: { type: "array", items: { type: "number" }, description: "Outcomes it relates to" },
};

// The settings that makerble_create_event_format and makerble_update_event_format share for an Event Format's
// Activity Tracker and fields (CP-9596).
const EVENT_FORMAT_TRACKER_AND_FIELDS = {
  activity_tracker_id: { type: ["number", "null"], description: "The Activity Tracker that counts the format's events: one of yours, the organisation's or its projects', from makerble_list_changes. null for none. Don't send it with new_activity_tracker_name" },
  new_activity_tracker_name: { type: "string", description: "Creates an Activity Tracker with this name, owned by the organisation, and counts the format's events in it. Look for one to reuse first" },
  event_fields: {
    type: "array",
    description: "The additional fields staff fill in when they create an event of this format, in order, replacing the current ones (send [] to remove them all; leave it out to change nothing). The event's name and dates are always on the form, so don't list them. Find fields with makerble_list_event_format_field_options, used_for 'event_fields'",
    items: {
      type: "object",
      properties: {
        field_class: { type: "string", enum: ["CustomField", "RatioSet"], description: "As listed: RatioSet is a Dropdown" },
        field_id: { type: "number" },
        is_mandatory: { type: "boolean", description: "Whether it must be filled in. Left out: no for a new field, unchanged for one already on the form" },
        choice: { type: "string", enum: ["single_choice", "limited_choice", "unlimited_choice"], description: "Dropdowns only: how many answers can be chosen. A newly added Dropdown takes one unless you say otherwise" },
        choice_value: { type: "number", description: "The most answers that can be chosen, with limited_choice" },
      },
      required: ["field_class", "field_id"],
    },
  },
  enable_guest_booking_form: { type: "boolean", description: "Turn on the Guest Booking Form: extra questions answered for each guest booked onto an event" },
  booking_form_field_ids: { type: "array", items: { type: "number" }, description: "The custom fields on the Guest Booking Form, in order, replacing the current ones ([] removes them). Needs enable_guest_booking_form on. Find ids with makerble_list_event_format_field_options, used_for 'booking_form'" },
  enable_guest_fields: { type: "boolean", description: "Turn on guest information: details from each guest's Bio Form shown beside their name on the event" },
  guest_information_field_ids: { type: "array", items: { type: "number" }, description: "The Bio Form fields shown as guest information, replacing the current ones ([] removes them). Needs enable_guest_fields on. These are not custom field ids: find them with makerble_list_event_format_field_options, used_for 'guest_information'" },
  show_guest_age: { type: "boolean", description: "Show each guest's age with the guest information" },
};

// ─── HTTP helper ──────────────────────────────────────────────────────────────

// apiKey is an AI assistant key (mk_live_…) from a personal link made in Makerble's User Settings, then AI
// assistants (CP-9182). It is sent as Authorization: Bearer instead of the email and token, and its use counts as
// API usage for the organisation chosen for it.
export function makeApiClient(baseUrl, email, token, apiKey = null) {
  async function request(method, path, body = null, params = null) {
    if (!apiKey && (!email || !token)) {
      throw new McpError(
        ErrorCode.InvalidRequest,
        "MAKERBLE_EMAIL and MAKERBLE_TOKEN environment variables must be set."
      );
    }

    let url = `${baseUrl}${path}`;
    if (params) {
      const qs = new URLSearchParams();
      // Arrays become key[]=…; objects (e.g. story_filters) become
      // key[sub][]=…, the nesting Rails parses back into a hash.
      const append = (key, value) => {
        if (value === undefined || value === null) return;
        if (Array.isArray(value)) {
          for (const item of value) append(`${key}[]`, item);
        } else if (typeof value === "object") {
          for (const [sub, inner] of Object.entries(value)) append(`${key}[${sub}]`, inner);
        } else {
          qs.append(key, String(value));
        }
      };
      for (const [k, v] of Object.entries(params)) append(k, v);
      const qstr = qs.toString();
      if (qstr) url += `?${qstr}`;
    }

    const headers = {
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : { "X-User-Email": email, "X-User-Token": token }),
      // Lets Makerble attribute Access Log views to the MCP server rather than the API.
      "X-Makerble-Client": "makerble-mcp",
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    const options = { method, headers };
    if (body) options.body = JSON.stringify(body);

    const res = await fetch(url, options);
    const text = await res.text();

    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }

    if (!res.ok) {
      // A 409 from a create endpoint lists the items to reuse instead (CP-8888);
      // a 422 for a duplicate names the one to reuse in existing_id (CP-9004).
      const msg = data?.duplicates
        ? { error: data.error, duplicates: data.duplicates }
        : data?.existing_id
          ? { errors: data.errors, existing_id: data.existing_id }
          : data?.error || data?.errors || `HTTP ${res.status} ${res.statusText}`;
      throw new McpError(ErrorCode.InternalError, `Makerble API error: ${JSON.stringify(msg)}`);
    }
    return data;
  }

  return {
    get: (path, params) => request("GET", path, null, params),
    post: (path, body) => request("POST", path, body),
    patch: (path, body) => request("PATCH", path, body),
    put: (path, body) => request("PUT", path, body),
    del: (path, body) => request("DELETE", path, body),
    postBearer: async (path, body, bearerToken) => {
      const url = `${baseUrl}${path}`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { raw: text }; }
      if (!res.ok) {
        const msg = data?.error || data?.errors || `HTTP ${res.status} ${res.statusText}`;
        throw new McpError(ErrorCode.InternalError, `Makerble API error: ${JSON.stringify(msg)}`);
      }
      return data;
    },
    signIn: async (email, password) => {
      const body = new URLSearchParams({
        "user[email]": email,
        "user[password]": password,
      });
      const res = await fetch(`${baseUrl}/users/sign_in`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      return res.json();
    },
  };
}

// ─── Tool definitions ─────────────────────────────────────────────────────────

// Webhook events an endpoint can subscribe to (WebhookEndpoint::EVENT_TYPES in the Rails app).
const WEBHOOK_EVENTS = [
  "contact.created", "contact.updated", "contact.deleted", "contact.merged", "contact.restored",
  "story.created", "story.updated", "story.deleted",
  "project.created", "project.updated", "project.deleted", "project.contact_added", "project.contact_removed",
  "import.completed",
];

// A Calendar Feed's filters, as the Event Filters the Calendar Feeds page saves (Event.filter_events).
function feedFilters({ project_ids, event_category_ids, user_ids, beneficiary_ids }) {
  const filters = { project_ids, event_category_ids, user_ids, beneficiary_ids };
  return Object.fromEntries(Object.entries(filters).filter(([, v]) => Array.isArray(v) && v.length));
}

export function buildTools(api) {
  const { get, post, patch, put, del, postBearer, signIn } = api;
  const query = (p) => { const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined)); return qs.toString() ? `?${qs}` : ""; };
  // One question of a Survey, as makerble_create_survey and makerble_update_survey take it.
  const surveyQuestion = {
    type: "object",
    properties: {
      metric_id: { type: "number", description: "Reuse this Metric (Indicator)" },
      field_id: { type: "number", description: "Reuse this Field (Custom Field)" },
      activity_tracker_id: { type: "number", description: "Reuse this Activity tracker (Change)" },
      new_metric: {
        type: "object",
        properties: {
          name: { type: "string" },
          metric_type: { type: "string", enum: ["scale", "value", "binary"] },
          default_question: { type: "string", description: "The question as people see it, e.g. 'How confident do you feel?'" },
          list_id: { type: "number", description: "Scale only: an existing List (Ratio Set) of answers" },
          list: {
            type: "object",
            description: "Scale only: a new List instead of list_id",
            properties: { name: { type: "string" }, choices: { type: "array", items: { type: "string" } } },
            required: ["name", "choices"],
          },
          outcome_id: { type: "number", description: "The Outcome (from makerble_search_library, or makerble_create_outcome) that this Metric measures" },
          unit_id: { type: "number", description: "Value only: the Unit, e.g. hours (optional)" },
          success_direction: { type: "string", enum: ["top to bottom", "bottom to top", "none"] },
          description: { type: "string" },
          points: {
            type: "object",
            description: "Scale only, for a scored Survey: whole-number points for every answer on its List, e.g. {\"Never\": 0, \"Often\": 2}",
            additionalProperties: { type: "integer" },
          },
        },
        required: ["name", "metric_type", "default_question", "outcome_id"],
      },
      new_field: {
        type: "object",
        properties: {
          field_name: { type: "string" },
          field_data_type: { type: "string", enum: ["text", "number", "date", "time", "file", "section_title", "email_address", "telephone"] },
          section_text: { type: "string", description: "section_title only: the text under the heading" },
          private: { type: "boolean" },
        },
        required: ["field_name", "field_data_type"],
      },
      is_mandatory: { type: "boolean" },
      once_per_contact: { type: "boolean", description: "Fields only (new_field or field_id), not section headings: true asks the question separately for each Contact when a response (Story) covers several; false asks it once for them all" },
      choice: { type: "string", enum: ["single_choice", "unlimited_choice", "limited_choice"], description: "Scale Metrics: how many answers may be picked (default single_choice)" },
      choice_value: { type: "number", description: "With limited_choice: how many" },
      external_description: { type: "string", description: "Help text shown to the person answering" },
      by_interval: {
        type: "array",
        description: "Needs intervals: how this question is reworded or hidden in them (Adjust When)",
        items: {
          type: "object",
          properties: {
            interval: { type: "string", description: "One of intervals; leave out for every Interval" },
            respondent: {
              type: "string",
              enum: ["participant", "colleague", "observer", "public"],
              description: "Who answers: participant (the Contact), colleague, observer (a 360° observer) or public (anyone with the universal link); leave out for everyone",
            },
            question: { type: "string", description: "The wording there, e.g. 'How confident do you feel now, after the course?'" },
            hide: { type: "boolean", description: "true to hide the question there instead of rewording it" },
          },
        },
      },
      only_in_intervals: {
        type: "array",
        items: { type: "string" },
        description: "Needs intervals: show this question only in these, e.g. ['Endpoint']",
      },
      display_if: {
        type: "object",
        description: "Display If: show this question only when an earlier scale question is answered with one of answers",
        properties: {
          question: { type: "number", description: "The earlier question's number, e.g. 2" },
          answers: { type: "array", items: { type: "string" }, description: "Answers from its List, e.g. ['No']" },
        },
        required: ["question", "answers"],
      },
      skip_to: {
        type: "array",
        description: "Skip To, on a scale question: for these answers, jump forward to a later question that isn't mandatory",
        items: {
          type: "object",
          properties: {
            answers: { type: "array", items: { type: "string" }, description: "Answers from this question's List, e.g. ['No']" },
            question: { type: "number", description: "The later question's number to jump to" },
          },
          required: ["answers", "question"],
        },
      },
    },
  };
  const metricDestinationPath = (metricType, metricId, destination, targetId, context) =>
    `/metrics/${metricType}/${metricId}/destinations/${destination}${targetId ? `/${targetId}` : ""}${query(context)}`;
  // A Measurement Plan is read and changed through its Impact Framework, or through a project for the project's Theory of Change.
  const measurementPlanPath = ({ impact_framework_id, project_id }) => {
    if (!impact_framework_id === !project_id) {
      throw new McpError(ErrorCode.InvalidParams, "Pass exactly one of impact_framework_id or project_id.");
    }
    return project_id ? `/projects/${project_id}/measurement_plan` : `/impact_frameworks/${impact_framework_id}/measurement_plan`;
  };

  return [
    // ── Authentication ────────────────────────────────────────────────────────
    {
      name: "makerble_sign_in",
      description:
        "Authenticate with Makerble and retrieve a long-lived token. " +
        "Returns user_id, email, and authentication_token. Tokens do not expire.",
      inputSchema: {
        type: "object",
        properties: {
          email: { type: "string" },
          password: { type: "string" },
        },
        required: ["email", "password"],
      },
      handler: ({ email, password }) => signIn(email, password),
    },

    // ── Organisations ─────────────────────────────────────────────────────────
    {
      name: "makerble_get_organisation",
      description:
        "Get a single Organisation (Charity) by ID. Organisations own Projects. Returns {id, name, " +
        "default_project_story_privacy (the Story Privacy Level each new project starts with), participant_pass_sign_in_enabled, " +
        "region and industry ({id, name} or null: the Region and Industry its localised Financial Values use, unless a " +
        "project sets its own), created_at, updated_at}.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/charities/${id}`),
    },

    {
      name: "makerble_update_organisation",
      description:
        "Change an Organisation's (Charity's) settings from Charity Preferences: the " +
        "\"Default story level privacy setting on each project\": the Story Privacy Level each NEW project " +
        "in the Organisation starts with (who can see the Survey Responses / Stories posted in it). " +
        "Existing projects keep their own level; to change one project's level use makerble_update_project_settings. " +
        "Levels: only_project_colleagues (Project colleagues only), only_charity_colleagues (Organisation colleagues only), " +
        "charity_plus_network (Network & organisation colleagues only), everyone (Everyone). " +
        "Use makerble_get_organisation to see the current level (default_project_story_privacy). " +
        "Only an Organisation Admin (Charity Editor) can do this; anyone else gets forbidden. " +
        "Also participant_pass_sign_in_enabled ('Enable contacts to sign in using a participant pass'): when false, " +
        "a Contact's profile hides the Participating As tab unless the Contact is already linked to a user. " +
        "Also the Organisation's Region and Industry (region_factor_option_id, industry_factor_option_id), as on Edit " +
        "organisation profile: localised Financial Values, such as the TOM System's local employment and local spend " +
        "Measures, are worked out from them for every project that doesn't set its own. Get the ids from " +
        "makerble_list_regions_and_industries; null clears one, so the national amount applies. Contribution figures " +
        "update in the background a few minutes later. " +
        "Send only the settings to change. " +
        "Returns the Organisation, as makerble_get_organisation does.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Organisation (Charity) ID." },
          default_project_story_privacy: {
            type: "string",
            enum: ["only_project_colleagues", "only_charity_colleagues", "charity_plus_network", "everyone"],
            description: "The Story Privacy Level each new project starts with.",
          },
          participant_pass_sign_in_enabled: {
            type: "boolean",
            description: "Enable contacts to sign in using a participant pass.",
          },
          region_factor_option_id: {
            type: ["number", "null"],
            description: "The Organisation's Region, from makerble_list_regions_and_industries (dimension region). null clears it.",
          },
          industry_factor_option_id: {
            type: ["number", "null"],
            description: "The Organisation's Industry, from makerble_list_regions_and_industries (dimension industry). null clears it.",
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/charities/${id}`, body),
    },

    {
      name: "makerble_list_regions_and_industries",
      description:
        "List the Regions and Industries (Factor Options) an Organisation or Project can choose, each with the factors " +
        "it holds. Makerble publishes these tables (e.g. the TOM System 2024 \"Location\" and \"Industry\" sheets): a " +
        "Region holds median_wage, regional_gva and national_gva; an Industry holds gva_multiplier. A localised Financial " +
        "Value's formula names them as dimension.key, e.g. region.median_wage, and each project values it with its own " +
        "Region and Industry, falling back to its organisation's.\n" +
        "Use it to find the id to pass as region_factor_option_id or industry_factor_option_id to makerble_update_project_settings " +
        "or makerble_update_organisation, or to explain how a localised Financial Value is worked out.\n" +
        "Returns { page, page_size, page_count, total_count, data: [{ id, name, dimension ('region' or 'industry'), " +
        "dimension_name, edition, year, position, factors: [{ key, name, value }], updated_at }] }, in the order the " +
        "tables list them. There are about 12 Regions and 104 Industries, so filter by dimension and page with per_page.",
      inputSchema: {
        type: "object",
        properties: {
          dimension: { type: "string", enum: ["region", "industry"], description: "Only Regions or only Industries" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
          last_synced_datetime: { type: "string", description: "Only those changed since this time (ISO 8601)" },
        },
      },
      handler: (params) => get("/factor_options", params),
    },

    {
      name: "makerble_get_supplementary_details",
      description:
        "Get an Organisation's (Charity's) Supplementary Details: the details about the organisation and the person who " +
        "represents it that Twilio, Makerble's SMS partner, needs before the Organisation can send SMS messages " +
        "(the Supplementary details page). Returns {organisation_id, country, country_iso_code, " +
        "registration_identifier_automatic, verification_status (not_started, pending_review, in_review, twilio_rejected, " +
        "twilio_approved), editable, missing_fields, and every field: website_url, business_type, business_industry, " +
        "business_registration_identifier, other_registration_identifier, business_registration_number, " +
        "business_regions_of_operation, address_friendly_name, street, street_secondary, city, region, postal_code, " +
        "representative_first_name, representative_last_name, representative_business_title, representative_job_position, " +
        "representative_other_job_position, representative_email, representative_phone_number}. " +
        "Use missing_fields to see what Twilio still needs, then makerble_update_supplementary_details. " +
        "Only an Organisation Admin (Charity Editor); anyone else gets forbidden.",
      inputSchema: {
        type: "object",
        properties: { organisation_id: { type: "number", description: "The Organisation (Charity) ID" } },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id }) => get(`/organisations/${organisation_id}/supplementary_details`),
    },

    {
      name: "makerble_update_supplementary_details",
      description:
        "Fill in or change an Organisation's (Charity's) Supplementary Details for Twilio, as on the Supplementary details " +
        "page. Send only the fields to change; they can be saved part-filled. Refused while Twilio is checking them or once " +
        "it has approved them (editable false). Fixed lists use Twilio's values: business_type is one of Sole Proprietorship, " +
        "Partnership, Limited Liability Corporation, Co-operative, Non-profit Corporation, Corporation; business_industry e.g. " +
        "NOT_FOR_PROFIT, EDUCATION, HEALTHCARE; business_registration_identifier is EIN, CBN, CN, ACN, CIN, VAT, VATRN, RN or " +
        "Other (ignored when registration_identifier_automatic is true, as the country decides it); " +
        "business_regions_of_operation is AFRICA, ASIA, EUROPE, LATIN_AMERICA, USA_AND_CANADA or AUSTRALIA; " +
        "representative_job_position is Director, GM, VP, CEO, CFO, General Counsel or Other. website_url is a web address, e.g. " +
        "www.example.org (https:// is added when left out); representative_phone_number is international, e.g. +447700900123. Send country_id only when " +
        "the Organisation has no country. Typical flow: makerble_get_supplementary_details, then send the missing_fields. " +
        "Once nothing is missing, saving sends the details to Twilio to check; verification_status then moves on from " +
        "not_started and the details can't be changed while Twilio checks them. " +
        "Only an Organisation Admin (Charity Editor).",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          country_id: { type: "number", description: "Sets the Organisation's country when it has none" },
          website_url: { type: "string" },
          business_type: { type: "string" },
          business_industry: { type: "string" },
          business_registration_identifier: { type: "string" },
          other_registration_identifier: { type: "string", description: "Name of the registration type, when it is Other" },
          business_registration_number: { type: "string" },
          business_regions_of_operation: { type: "string" },
          address_friendly_name: { type: "string", description: "e.g. Headquarters" },
          street: { type: "string" },
          street_secondary: { type: "string" },
          city: { type: "string" },
          region: { type: "string", description: "State, province or region" },
          postal_code: { type: "string" },
          representative_first_name: { type: "string" },
          representative_last_name: { type: "string" },
          representative_business_title: { type: "string", description: "Job title" },
          representative_job_position: { type: "string" },
          representative_other_job_position: { type: "string", description: "The job position, when it is Other" },
          representative_email: { type: "string" },
          representative_phone_number: { type: "string" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...body }) => patch(`/organisations/${organisation_id}/supplementary_details`, body),
    },

    // ── Projects ──────────────────────────────────────────────────────────────
    {
      name: "makerble_list_projects",
      description:
        "List all Projects accessible to the authenticated user. " +
        "Supports pagination and incremental sync via last_synced_datetime.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/projects", p),
    },

    {
      name: "makerble_get_project",
      description:
        "Get a single Project by ID. beneficiary_states lists the Contact statuses (Beneficiary States, e.g. " +
        "Enrolled, Waiting List) switched on for the Project: use their ids as beneficiary_state_id in " +
        "makerble_add_contacts_to_project.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/projects/${id}`),
    },

    {
      name: "makerble_get_project_form",
      description:
        "Get what the Create Project form offers in an organisation, before creating or editing a Project with " +
        "makerble_create_project or makerble_update_project. Returns the Project Types (each with its solutions) and " +
        "the organisation's Project Categories. Each category lists its form fields in order: standard fields with " +
        "the parameter that sets them (e.g. project[help_statement] for Short Description, project[reporter_ids] for " +
        "Changemakers), custom questions with the field_id their answer goes under in custom_fields, and dropdowns " +
        "with the field_id their choices go under in sub_ratios (use makerble_list_answer_choices for the choices). " +
        "is_mandatory marks the fields the form requires. Get the organisation id from makerble_list_charities.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation (Charity) to create the Project in." },
        },
        required: ["charity_id"],
      },
      handler: ({ charity_id }) => get("/projects/form", { charity_id }),
    },

    {
      name: "makerble_list_project_templates",
      description:
        "List an organisation's Project Templates (Project Categories in the API). A Project Template decides which " +
        "fields the Create Project form asks for and applies settings and Surveys to every Project made from it. Use " +
        "it to find a Project Template's id, or to see which ones are used most. Returns {page, page_size, page_count, " +
        "total_count, data}, each with id, name, charity_id, projects_count (the Projects made from it that the user " +
        "can see), created_at and updated_at, in name order. Then use makerble_get_project_template for one's settings, " +
        "form and Projects. Any colleague in the organisation can use it; another organisation is a 404. Get the " +
        "organisation id from makerble_list_charities.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation (Charity)" },
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Project Templates per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601: only those changed after this" },
        },
        required: ["charity_id"],
      },
      handler: (params) => get("/project_categories", params),
    },

    {
      name: "makerble_get_project_template",
      description:
        "Get one Project Template (Project Category) as its profile page shows it: name, projects_count, settings and " +
        "fields, with the album its Projects join (or null) and the project_type they start with, each {id, name}. settings lists only what is on: ticked settings under the label the app gives them, with any names " +
        "chosen beside them in values, and links ({label, url}), such as the link for guests to create projects; and " +
        "content such as the default surveys (ticked: false). fields is the Create Project form in order, each with " +
        "label, kind (standard, custom_field, dropdown or section), field_id, data_type, required and, for a section, " +
        "its description. Use it to explain how a Project Template is set up. To create a Project use " +
        "makerble_get_project_form instead, which gives the parameter for each field. Get the id from " +
        "makerble_list_project_templates; for the Projects made from it use makerble_list_project_template_projects. " +
        "Only the organisation's Organisation Admins and Project Creators can use it; anyone else gets a 404.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Project Template (Project Category) id" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/project_categories/${id}`),
    },

    {
      name: "makerble_update_project_template",
      description:
        "Choose the Album every Project made from a Project Template (Project Category) joins, and the Project Type " +
        "those Projects start with. Send only what should change. When the Album changes, the template's existing " +
        "Projects are added to it straight away, and later ones as they are made; Projects are never removed from an " +
        "Album they are already in. To use an Album that exists send album_id (from makerble_list_albums; it must " +
        "belong to the template's organisation). To make a new one send new_album_name instead: the user becomes its " +
        "Album Manager. Only the organisation's Organisation Admins can use it. Returns the Project Template with " +
        "album (or null) and project_type, each {id, name}.\n" +
        "Before changing anything, show the user the current values (makerble_get_project_template) and what you will " +
        "change, and only go ahead when they agree.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Project Template (Project Category) id, from makerble_list_project_templates" },
          album_id: { type: ["number", "null"], description: "The Album its Projects join. null stops adding Projects to an Album" },
          new_album_name: { type: "string", description: "Make a new Album with this name and use it. Look for one to reuse first" },
          project_type_id: { type: ["number", "null"], description: "The Project Type its Projects start with, from makerble_get_project_form. null for the default, Universal" },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/project_categories/${id}`, body),
    },

    {
      name: "makerble_set_up_partnership",
      description:
        "Set up partner organisations (e.g. an organisation's clients or members) to collect responses to a Survey from " +
        "their own Microsite, the simplified site they see when they sign in. Makes a Project Template (Project " +
        "Category) and an Album, both with the partnership's name; every partner's Project joins both, so everyone's " +
        "results can be seen together. Either name up to three partners in partner_names, and each gets a Project, or " +
        "set self_signup to true so partners can sign up through a public link. Someone at a named partner can sign in " +
        "once they are added to its Project as a Project Reporter (makerble_add_users_to_project). Only an Organisation Admin can use " +
        "it. It isn't idempotent: a name that a Project Template already has is refused. Returns project_template (as " +
        "makerble_get_project_template does, with the sign-up link in settings when self_signup is on) and projects, " +
        "each {id, name}.\n" +
        "Workflow: (1) get the Survey with makerble_list_surveys or makerble_create_survey; (2) ask who the partners " +
        "are and how they collect responses; (3) show the user what will be made and only go ahead when they agree. " +
        "With 'anonymous' in responses anyone with a partner's survey link can answer without signing in, so say so.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation setting up its partners" },
          name: { type: "string", description: "What the partnership is called, e.g. Clients, Members or an initiative's name" },
          responses: { type: "array", items: { type: "string", enum: ["anonymous", "survey_requests"] }, description: "At least one. anonymous: each partner shares one link anyone can answer from. survey_requests: partners send each person their own link from the Microsite" },
          story_category_id: { type: "number", description: "The Survey (Story Category) partners collect responses to" },
          partner_names: { type: "array", items: { type: "string" }, maxItems: 3, description: "Up to three partners, each given a new Project of that name. Ignored when self_signup is true" },
          self_signup: { type: "boolean", description: "Let partners sign up through a public link. Default false" },
          welcome_message: { type: "string", description: "With self_signup, what partners read once they have signed up and in their email. Simple HTML allowed" },
          tabs: { type: "array", items: { type: "string", enum: ["results", "progress_board", "demographics", "events"] }, description: "What is in the Microsite's menu besides Home. Default results only" },
          home_page: { type: "string", enum: ["Survey Results", "Progress Board", "Demographic Comparison", "Events", "Send Survey Invitations"], description: "The page partners start on; it has to be in the menu. Send Survey Invitations needs survey_requests. Default Survey Results" },
        },
        required: ["charity_id", "name", "responses"],
      },
      handler: (body) => post("/partnerships", body),
    },

    {
      name: "makerble_create_demo_login",
      description:
        "Make the user's own demo login for one partner's Project, so they can see the Microsite (the simplified site a " +
        "partner sees when they sign in) as that partner does. Use it after makerble_set_up_partnership, or when the " +
        "user asks what their partners see. The demo login is a Makerble user who is a Project Reporter on the Project, " +
        "at a plus address of the user's own email (sam+demo-12@example.com). It takes no paid seat and gets no emails. " +
        "Safe to repeat: asked for the same Project again, it returns the one the user has. Only an Organisation Admin " +
        "can use it, for a Project whose Project Template (Project Category) has a Microsite.\n" +
        "You can't sign the user in, and there is no password to pass on. Tell them to open the Project Template's " +
        "profile page and use Try for yourself, which signs them out of their own account and into the demo one. Only the " +
        "person who made a demo login can use it.\n" +
        "Returns id, user {id, name, email}, project {id, name} and created_at.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The partner's Project, from makerble_set_up_partnership or makerble_list_project_template_projects" },
        },
        required: ["project_id"],
      },
      handler: (body) => post("/demo_logins", body),
    },

    {
      name: "makerble_list_project_template_projects",
      description:
        "List the Projects made using one Project Template (Project Category), in name order, open and closed. " +
        "Returns {page, page_size, page_count, total_count, data}, each with id, name, is_closed, managers ({id, " +
        "name}), contacts_count, surveys_count, event_formats_count, last_story_update, created_at and updated_at. " +
        "Only the organisation's Organisation Admins and Project Creators can use it; anyone else gets a 404. " +
        "Get the id from makerble_list_project_templates.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Project Template (Project Category) id" },
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Projects per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601: only Projects changed after this" },
        },
        required: ["id"],
      },
      handler: ({ id, ...params }) => get(`/project_categories/${id}/projects`, params),
    },

    {
      name: "makerble_create_project",
      description:
        "Create a Project in an organisation, as the Create Project page does, with the same permissions: the user must " +
        "be allowed to create projects there (an Organisation Admin, or a colleague with project creation switched on). " +
        "The user becomes the Project's Manager unless editor_ids is given. Any Project Automation the new Project " +
        "matches is applied. Returns the Project.\n" +
        "Workflow: (1) Look before you make: call makerble_list_projects and check the organisation doesn't already " +
        "have this Project; suggest using or editing an existing one instead of a near-duplicate. " +
        "(2) makerble_get_project_form → project_type_id, project_category_id and the category's fields. " +
        "(3) makerble_create_project with the fields the category's form asks for. " +
        "(4) Set its Project Preferences and targets separately once those tools exist.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation (Charity) to create the Project in." },
          name: { type: "string", description: "The Project's name." },
          project_type_id: { type: "number", description: "From makerble_get_project_form. Required." },
          solution_group_id: { type: "number", description: "One of the chosen Project Type's solutions, from makerble_get_project_form." },
          project_category_id: { type: "number", description: "One of the organisation's Project Categories. Defaults to its default category." },
          help_statement: { type: "string", description: "Short Description." },
          help_description: { type: "string", description: "Long Description." },
          location: { type: "string" },
          editor_ids: { type: "array", items: { type: "number" }, description: "Managers (Project Editors) by user id." },
          reporter_ids: { type: "array", items: { type: "number" }, description: "Changemakers (Project Reporters) by user id." },
          observer_ids: { type: "array", items: { type: "number" }, description: "Analysts (Project Observers) by user id." },
          story_category_ids: { type: "array", items: { type: "number" }, description: "Surveys (Story Categories) to use in the Project, on top of the Project Category's own." },
          privacy: {
            type: "string",
            enum: ["only_charity_colleagues", "only_project_colleagues", "only_certain_individual", "charity_plus_network", "everyone"],
            description: "Who can see the Project. only_certain_individual uses individual_list.",
          },
          individual_list: { type: "array", items: { type: "number" }, description: "User ids the Project is shared with, for only_certain_individual." },
          custom_fields: { type: "object", description: "Answers to the category's custom questions: { \"<field_id>\": value }." },
          sub_ratios: { type: "object", description: "Choices in the category's dropdowns: { \"<field_id>\": [choice ids] }." },
        },
        required: ["charity_id", "name", "project_type_id"],
      },
      handler: ({ charity_id, story_category_ids, privacy, individual_list, custom_fields, sub_ratios, ...project }) =>
        post("/projects", { charity_id, project, story_category_ids, privacy, individual_list, custom_fields, sub_ratios }),
    },

    {
      name: "makerble_update_project",
      description:
        "Edit a Project's details, as the Edit Project page does, with the same permissions (a Manager of the Project or " +
        "an Organisation Admin; a Changemaker can't). Only what you send changes. A colleague list you send replaces " +
        "that role's colleagues; one you leave out is kept. story_category_ids adds Surveys (Story Categories) to the " +
        "Project and never removes or stops any. Returns the Project.\n" +
        "Before changing anything, show the user the Project's current values (makerble_get_project) and what you will " +
        "change, and only go ahead when they agree.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Project's id." },
          name: { type: "string" },
          project_type_id: { type: "number" },
          solution_group_id: { type: "number" },
          project_category_id: { type: "number", description: "One of the organisation's Project Categories." },
          help_statement: { type: "string", description: "Short Description." },
          help_description: { type: "string", description: "Long Description." },
          location: { type: "string" },
          editor_ids: { type: "array", items: { type: "number" }, description: "Replaces the Managers (Project Editors)." },
          reporter_ids: { type: "array", items: { type: "number" }, description: "Replaces the Changemakers (Project Reporters)." },
          observer_ids: { type: "array", items: { type: "number" }, description: "Replaces the Analysts (Project Observers)." },
          story_category_ids: { type: "array", items: { type: "number" }, description: "Surveys to add to the Project." },
          privacy: {
            type: "string",
            enum: ["only_charity_colleagues", "only_project_colleagues", "only_certain_individual", "charity_plus_network", "everyone"],
          },
          individual_list: { type: "array", items: { type: "number" } },
          custom_fields: { type: "object", description: "Answers to the category's custom questions: { \"<field_id>\": value }." },
          sub_ratios: { type: "object", description: "Choices in the category's dropdowns: { \"<field_id>\": [choice ids] }." },
        },
        required: ["id"],
      },
      handler: ({ id, story_category_ids, privacy, individual_list, custom_fields, sub_ratios, ...project }) =>
        patch(`/projects/${id}`, { project, story_category_ids, privacy, individual_list, custom_fields, sub_ratios }),
    },

    {
      name: "makerble_set_projects_status",
      description:
        "Close or reopen several Projects at once, as Close projects / Reopen projects do for the projects ticked in the " +
        "Rows view of the My Projects page. A closed Project can't get new updates (Stories) or Contacts and its updates " +
        "can't be edited until it is reopened; closed Projects are listed on the organisation's Closed Projects page. Each " +
        "Project is closed or reopened as from its own settings menu, so its team is told.\n" +
        "Closing a Project also archives the Progress Boards generated for it (\"<Survey> on <Project>\"), and reopening it " +
        "reopens those boards; a board someone archived by hand stays archived.\n" +
        "Who may do it: an Organisation Admin of the Project's organisation, or a Manager (Project Editor) of the Project. " +
        "If any listed Project is one the user may not change, nothing changes and the reply names those Projects.\n" +
        "close only changes listed Projects that are open, and reopen only those that are closed.\n" +
        "Closing a Project that an active Signup Page uses would break that Signup Page, so close needs signup_pages: " +
        "\"deactivate\" deactivates those Signup Pages and then closes the Project; \"skip\" leaves those Projects open and " +
        "closes the rest. Ask the user which they want.\n" +
        "Workflow: find the Projects with makerble_list_projects (is_closed shows each one's status), show the user which " +
        "Projects you will close or reopen, and only go ahead when they agree. The change runs in the background: this " +
        "returns straight away and the user is emailed when it has finished. Check the result afterwards with " +
        "makerble_get_project (is_closed).",
      inputSchema: {
        type: "object",
        properties: {
          status_action: { type: "string", enum: ["close", "reopen"], description: "Whether to close or reopen the Projects." },
          project_ids: {
            type: "array",
            items: { type: "number" },
            minItems: 1,
            maxItems: 200,
            description: "The Projects to change, at most 200.",
          },
          signup_pages: {
            type: "string",
            enum: ["deactivate", "skip"],
            description: "Required with close. What to do with Projects that an active Signup Page uses.",
          },
        },
        required: ["status_action", "project_ids"],
      },
      handler: (body) => post("/projects/bulk_status_change", body),
    },

    {
      name: "makerble_delete_projects",
      description:
        "Permanently delete several closed Projects at once, as Delete projects does for the projects ticked in the Rows " +
        "view of the My Projects page. Deletion is permanent and cannot be undone. Each Project is deleted as with the " +
        "Delete project button on the organisation's Closed Projects page: its team is emailed, it is listed under Deleted " +
        "Projects there, and its automations are turned off.\n" +
        "Only closed Projects are deleted: open Projects in the list are kept and returned in kept_project_ids. To delete " +
        "an open Project, close it first with makerble_set_projects_status. A list with no closed Project is refused.\n" +
        "Who may do it: an Organisation Admin of the Project's organisation, or a Manager (Project Editor) of the Project. " +
        "If any listed Project is one the user may not delete, nothing is deleted and the reply names those Projects.\n" +
        "Workflow: find the Projects with makerble_list_projects (is_closed shows which are closed), show the user the " +
        "exact Projects that will be deleted, warn that it cannot be undone, and only go ahead when they confirm. The " +
        "deletion runs in the background: this returns straight away with project_ids (to be deleted) and kept_project_ids.",
      inputSchema: {
        type: "object",
        properties: {
          project_ids: {
            type: "array",
            items: { type: "number" },
            minItems: 1,
            maxItems: 200,
            description: "The Projects to delete, at most 200. Only the closed ones are deleted.",
          },
        },
        required: ["project_ids"],
      },
      handler: (body) => post("/projects/bulk_deletion", body),
    },

    {
      name: "makerble_get_project_settings",
      description:
        "Get a Project's Project Preferences, as its Project Preferences page shows them: which bio forms (Contact " +
        "Forms) create and edit Contacts (contact_form_ids, edit_contact_form_ids), which Contact statuses are " +
        "switched on (beneficiary_state_ids: Waiting List, Enrolled, Alumni, Declined) with each status's form and " +
        "baseline Surveys, editorial control (which bio forms each role may edit), Events (is_creation_of_events_required, " +
        "event_creator_ids, event_category_ids for Event Formats, display_register_for_event_series), Cases (is_creation_of_new_cases_enabled, " +
        "case_creator_ids, custom_field_category_id for the Case Form), Timesheets, the default privacy of new Stories, " +
        "the Mailchimp list, and the Region and Industry its localised Financial Values use (region_factor_option_id and " +
        "industry_factor_option_id are the project's own, null when it uses its organisation's; region and industry are " +
        "the ones in effect, {id, name, source: 'project' or 'organisation'}, or null when neither is set and national " +
        "amounts apply), and who can give Contacts each status (state_permissions: [{beneficiary_state_id, name, restricted, " +
        "team_ids, project_ids}]; restricted false means Any colleague, true means only Organisation Admins, the leaders and " +
        "members of those Teams and the Managers and Reporters of those workspaces). Requires a Project Manager or Organisation Admin. Use it before " +
        "makerble_update_project_settings to show the user the current values.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Project's id." } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/projects/${id}/preferences`),
    },

    {
      name: "makerble_update_project_settings",
      description:
        "Change a Project's Project Preferences, as its Project Preferences page does, with the same permissions " +
        "(a Project Manager or Organisation Admin; a Changemaker can't). Send only the settings to change, using the " +
        "names makerble_get_project_settings returns; a list you send replaces that list ([] empties it). Forms, " +
        "Case Forms, Event Formats and Surveys must be the Project's organisation's. Examples: switch on the " +
        "Waiting List and Enrolled statuses with beneficiary_state_ids; choose a bio form with contact_form_ids; " +
        "switch on Events with is_creation_of_events_required: true; set the Project's Region with region_factor_option_id " +
        "(an id from makerble_list_regions_and_industries, or null to use the organisation's); let only the intake team make " +
        "Contacts Enrolled with state_permissions: [{beneficiary_state_id: <Enrolled's id>, restricted: true, team_ids: [<team id>]}] " +
        "(Team ids from makerble_list_teams; Project ids from makerble_list_projects). Returns the Project Preferences.\n" +
        "Before changing anything, show the user the current values (makerble_get_project_settings) and what you will " +
        "change, and only go ahead when they agree.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Project's id." },
          beneficiary_state_ids: { type: "array", items: { type: "number" }, description: "Contact statuses switched on." },
          contact_form_ids: { type: "array", items: { type: "number" }, description: "Bio forms used to create Contacts." },
          edit_contact_form_ids: { type: "array", items: { type: "number" }, description: "Bio forms that can be added to a Contact's bio." },
          is_creation_of_events_required: { type: "boolean", description: "Enable Events." },
          display_register_for_event_series: {
            type: "boolean",
            description: "Display a register for each event series (a Register page per recurring Event). Switching it on also " +
              "switches on edit_story_on_event_attendance; switching Events on switches it on.",
          },
          event_creator_ids: { type: "array", items: { type: "number" }, description: "Users who may create Events besides Project Managers." },
          event_category_ids: { type: "array", items: { type: "number" }, description: "The Project's Event Formats." },
          is_creation_of_new_cases_enabled: { type: "boolean", description: "Enable Cases." },
          case_creator_ids: { type: "array", items: { type: "number" }, description: "Changemakers and Analysts who may create Cases." },
          custom_field_category_id: { type: ["number", "null"], description: "The Case Form for the Project's Cases." },
          is_creation_of_timesheets_required: { type: "boolean", description: "Enable Timesheets." },
          default_story_privacy: {
            type: "string",
            enum: ["only_charity_colleagues", "only_project_colleagues", "only_certain_individual", "charity_plus_network", "everyone"],
            description: "Who sees a new Story by default. only_certain_individual uses individual_list.",
          },
          individual_list: { type: "array", items: { type: "number" } },
          default_results_template_id: { type: ["number", "null"], description: "The Impact Framework the Results Canvas shows by default; null for All metrics." },
          region_factor_option_id: {
            type: ["number", "null"],
            description: "The Project's own Region for localised Financial Values, from makerble_list_regions_and_industries; null to use the organisation's.",
          },
          industry_factor_option_id: {
            type: ["number", "null"],
            description: "The Project's own Industry for localised Financial Values, from makerble_list_regions_and_industries; null to use the organisation's.",
          },
          state_permissions: {
            type: "array",
            description: "Who can give Contacts each status (\"Who can give contacts the Enrolled status in this workspace?\"). Send only " +
              "the statuses to change. restricted: false is Any colleague; restricted: true needs at least one team_ids or project_ids " +
              "entry from this organisation. Organisation Admins can always give every status.",
            items: {
              type: "object",
              properties: {
                beneficiary_state_id: { type: "number", description: "The status (Beneficiary State), from beneficiary_states on makerble_get_project." },
                restricted: { type: "boolean", description: "false for Any colleague, true for only the Teams and workspaces listed." },
                team_ids: { type: "array", items: { type: "number" }, description: "Teams whose leaders and members can give the status." },
                project_ids: { type: "array", items: { type: "number" }, description: "Workspaces (Projects) whose Managers and Reporters can give the status." },
              },
              required: ["beneficiary_state_id", "restricted"],
            },
          },
        },
        required: ["id"],
        additionalProperties: true,
      },
      handler: ({ id, ...body }) => patch(`/projects/${id}/preferences`, body),
    },

    {
      name: "makerble_get_project_targets",
      description:
        "Get a Project's targets, as its Set Targets page shows them: year_start_date (the day its target year " +
        "starts), the one-off target on each Activity (Change) and Outcome (Indicator) metric on the Project (metrics), " +
        "on each Cohort, Workflow and Formula Tracker and filtered version (trackers), and its deadline targets " +
        "(deadlines). Requires rights to edit the Project's targets. Use before makerble_set_project_targets.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Project's id." } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/projects/${id}/targets`),
    },

    {
      name: "makerble_set_project_targets",
      description:
        "Set a Project's targets, as its Set Targets page does. Only metrics and trackers already on the Project (see " +
        "makerble_get_project_targets) can be given a target; to add a metric use makerble_add_metric_to, and to add a " +
        "tracker makerble_add_cohort_tracker_to_project, makerble_add_workflow_tracker_to_project or " +
        "makerble_add_formula_tracker_to_project. Anything not on " +
        "the Project is refused and nothing is saved. " +
        "deadlines, when sent, replaces all the Project's deadline targets; send [] to clear them. Returns the targets.\n" +
        "Before changing anything, show the user the current targets and what you will change, and only go ahead when they agree.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Project's id." },
          year_start_date: { type: "string", description: "The day the Project's target year starts, YYYY-MM-DD." },
          metrics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                metric_type: { type: "string", enum: ["Change", "Indicator"] },
                metric_id: { type: "number" },
                target: { type: "number", description: "A whole number, 0 or more." },
              },
              required: ["metric_type", "metric_id", "target"],
            },
          },
          trackers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                tracker_type: { type: "string", enum: ["CohortTracker", "WorkflowTracker", "FormulaTracker", "FilteredMetric"] },
                tracker_id: { type: "number" },
                target: { type: "number" },
              },
              required: ["tracker_type", "tracker_id", "target"],
            },
          },
          deadlines: {
            type: "array",
            description: "Deadline targets: what to reach by a date. Replaces them all.",
            items: {
              type: "object",
              properties: {
                metric_type: { type: "string" },
                metric_id: { type: "number" },
                date: { type: "string", description: "YYYY-MM-DD." },
                number: { type: "number" },
              },
              required: ["metric_type", "metric_id", "date", "number"],
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/projects/${id}/targets`, body),
    },

    {
      name: "makerble_list_toolkits",
      description:
        "List Toolkits (Collections in the API): ready-made sets of Surveys, Contact Forms (Bio Forms), Impact " +
        "Frameworks, metrics and tips on Explore Toolkits that an organisation can add to its Projects in one go. " +
        "Returns each Toolkit's id, name, toolkit_number (e.g. \"T14\"), strapline, whether Makerble has approved it, " +
        "its thumbnail and cover image URLs, the cover image's alt text (cover_image_alt), whether each image is " +
        "darkened (darken_thumbnail_image, darken_cover_image) " +
        "and its page url. A user with Marketing or Admin system access also sees listed Toolkits awaiting approval. " +
        "Paginated; use last_synced_datetime for incremental sync.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200." },
          last_synced_datetime: { type: "string", description: "Only Toolkits changed after this ISO 8601 time." },
        },
      },
      handler: (p) => get("/toolkits", p),
    },

    {
      name: "makerble_get_toolkit",
      description:
        "Get one Toolkit (Collection) by id: its name, toolkit_number, strapline, description, approval, thumbnail " +
        "and cover image URLs, the cover image's alt text, darkening settings, the url of its page, and its " +
        "checklist_templates and story_labels (each id and name). A Toolkit the user can't see returns not found.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Toolkit's id." } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/toolkits/${id}`),
    },

    {
      name: "makerble_create_toolkit",
      description:
        "Create a Toolkit (a Collection): a ready-made set of Surveys, Contact Forms, Impact Frameworks, metrics and " +
        "Ideas for one kind of work, with a page that explains it. Look for an existing Toolkit first " +
        "(makerble_search_impact_store and makerble_search_library with toolkit) and reuse it if it fits. Make its parts " +
        "first, in this order: makerble_create_impact_framework, then makerble_create_survey (reusing the framework's " +
        "Metrics by id) and makerble_create_contact_form; reuse existing ones where you can. Then call this once with " +
        "their ids as items, in the order the Toolkit shows them. You can see an item when it is in your organisation's " +
        "library or the public library. new_ideas (Tips, practical advice, each with a title and description) and faqs " +
        "are made with the Toolkit; link an Idea to Metrics, Outcomes or Activity trackers with metric_ids, outcome_ids and " +
        "activity_tracker_ids so it appears where it helps. causes, sub_causes (each under one of the causes), solution " +
        "and organisation_types are names exactly as Makerble lists them. activity, engagement, ability, behaviour and " +
        "growth are the page's logic model summaries, each {title, benefit, example}. project_type_id is the Project Type " +
        "projects started from it use; only Makerble staff can make one with new_project_type {strapline, description, " +
        "contacts, create_a_project_for, trays [{name, apps (App names)}], panels [{headline, explanation}]}. Nothing is " +
        "created unless everything is. A name one of the organisation's own Toolkits already has, or an Idea with a near-identical title to one you " +
        "could reuse, returns a 409 error: choose another name, reuse the Idea as an item, or send force: true if no " +
        "Idea fits (force doesn't allow a repeated Toolkit name). It stays private to the organisation unless you are Makerble staff and send " +
        "approved: true, which lists it on Explore Toolkits. Returns data: the Toolkit's id, type, name, owner, description, contents (each type, id and name) " +
        "and approved.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The organisation (Charity) that will own it; you must be one of its editors" },
          name: { type: "string", description: "Not already used by another Toolkit of this organisation, e.g. 'Youth Mentoring'" },
          description: { type: "string" },
          strapline: { type: "string" },
          headline: { type: "string" },
          seo_title: { type: "string" },
          seo_description: { type: "string" },
          ...Object.fromEntries(
            ["activity", "engagement", "ability", "behaviour", "growth"].map((summary) => [
              summary,
              {
                type: "object",
                properties: { title: { type: "string" }, benefit: { type: "string" }, example: { type: "string" } },
              },
            ])
          ),
          items: {
            type: "array",
            maxItems: 100,
            items: {
              type: "object",
              properties: {
                item_type: {
                  type: "string",
                  enum: ["impact_framework", "survey", "contact_form", "metric", "activity_tracker", "outcome", "idea"],
                },
                item_id: { type: "number" },
                description: { type: "string", description: "One sentence on how this Toolkit uses it" },
              },
              required: ["item_type", "item_id"],
            },
          },
          new_ideas: {
            type: "array",
            maxItems: 20,
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: { type: "string" },
                metric_ids: { type: "array", items: { type: "number" } },
                outcome_ids: { type: "array", items: { type: "number" } },
                activity_tracker_ids: { type: "array", items: { type: "number" } },
              },
              required: ["title", "description"],
            },
          },
          faqs: {
            type: "array",
            maxItems: 20,
            items: {
              type: "object",
              properties: { question: { type: "string" }, answer: { type: "string" } },
              required: ["question", "answer"],
            },
          },
          causes: { type: "array", items: { type: "string" } },
          sub_causes: { type: "array", items: { type: "string" } },
          solution: { type: "string" },
          organisation_types: { type: "array", items: { type: "string" } },
          project_type_id: { type: "number" },
          new_project_type: { type: "object", description: "Makerble staff only" },
          approved: { type: "boolean", description: "Makerble staff only" },
          force: { type: "boolean", description: "Make new Ideas although near-identical ones exist" },
        },
        required: ["organisation_id", "name"],
      },
      handler: (p) => post("/toolkits", p),
    },

    {
      name: "makerble_set_up_area_of_work",
      description:
        "Set up an organisation's (Charity's) area of work, such as a programme or service, from a Toolkit, as the " +
        "onboarding journey's \"Start from a toolkit\" path does: one workspace (Project) per name with the Toolkit " +
        "installed, an extra workspace for each extra chosen (Referrals, Volunteers and so on, each with its own " +
        "Project Type), and a Checklist (participant journey) that every contact in the area's workspaces gets. " +
        "Or, instead of toolkit_id, give stages: the stages of the organisation's own process, as the onboarding " +
        "journey's \"Personalise the platform to my organisation\" path does. Each stage is {name, action} and " +
        "becomes one step of the same name in the Checklist; action is what happens at that stage, one of " +
        "complete_form_external (the contact fills in a form), complete_form_internal (a colleague fills it in), " +
        "complete_survey, add_to_project, add_flag, invite_to_event, add_observer, add_relationship, add_role " +
        "(add to an audience), add_skill (add a specialist need), add_to_group, complete_form_for_relative, " +
        "complete_survey_for_relative, create_case, create_task, invite_to_participate, send_sms, send_email, " +
        "receive_sms, receive_email, send_survey, send_360_survey or create_labelled_story. Content for the stages " +
        "(forms, surveys, flags and so on) is not set up this way; add it in Makerble afterwards. " +
        "spacing says how the area is split into workspaces: 'facilitator' (one per coach, mentor or practitioner), " +
        "'site' (one per location), 'cohort' (one per intake of a group or class) or 'single' (only one workspace, " +
        "named after the area of work when workspace_names is empty). Up to 50 workspace_names, each with an " +
        "optional colour in workspace_colours (same order, six-digit hex such as '#22B573'). Use " +
        "makerble_list_toolkits to find toolkit_id and makerble_list_onboarding_extras for extra_ids. Needs a " +
        "Charity Editor or Charity Reporter of the organisation. The workspaces are made in the background: this " +
        "returns the set-up with status 'building'; call makerble_get_area_of_work_setup until status is " +
        "'completed' (workspace_ids and checklist_id are then filled in) or 'failed' (nothing was made; set it up again).",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "integer", description: "The organisation (Charity) id" },
          area_of_work: { type: "string", description: "The area of work's name, e.g. 'Youth mentoring' (up to 100 characters)" },
          toolkit_id: { type: "integer", description: "The listed Toolkit (Collection) to install into each workspace. Leave out when giving stages." },
          stages: {
            type: "array",
            description: "Instead of toolkit_id: the stages of the organisation's process, in order (1 to 20)",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "The stage's name, e.g. 'Assessment' (up to 100 characters)" },
                action: { type: "string", description: "What happens at the stage, e.g. 'complete_survey' (see the tool description)" },
              },
              required: ["name", "action"],
            },
          },
          spacing: { type: "string", enum: ["facilitator", "site", "cohort", "single"], description: "How the area is split into workspaces" },
          workspace_names: { type: "array", items: { type: "string" }, description: "One name per workspace (up to 100 characters each)" },
          workspace_colours: { type: "array", items: { type: "string" }, description: "Each workspace's colour, in the same order as workspace_names, as a six-digit hex colour; a missing one gets the next Makerble brand colour" },
          extra_ids: { type: "array", items: { type: "integer" }, description: "Extras from makerble_list_onboarding_extras" },
        },
        required: ["organisation_id", "area_of_work", "spacing"],
      },
      handler: ({ organisation_id, ...body }) => post(`/organisations/${organisation_id}/onboarding_journeys`, body),
    },

    {
      name: "makerble_get_area_of_work_setup",
      description:
        "Get an area of work set up with makerble_set_up_area_of_work (an onboarding journey): its status " +
        "('building', 'completed' or 'failed'), area_of_work, path ('toolkit' or 'personalise'), toolkit_id, " +
        "stages (each {name, action}, on the personalise path), spacing, workspace_names, " +
        "workspace_colours and extra_ids, " +
        "and once completed the workspace_ids (Projects) it made, the area's own first then the extras', and the " +
        "checklist_id of its Checklist. Only the person who set it up can see it.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "integer", description: "The set-up's id, returned by makerble_set_up_area_of_work" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/onboarding_journeys/${id}`),
    },

    {
      name: "makerble_list_onboarding_extras",
      description:
        "List the extra workspaces an area of work can be set up with (Referrals, Parents, Referees, Volunteers, " +
        "Fundraising and any others Makerble offers), as on the onboarding journey's Add extras step. Returns each " +
        "one's id, name, description, the Project Type its workspace gets (project_type_id, project_type_name) and " +
        "the name of the icon it is shown with (icon, or null), " +
        "in the paginated envelope {page, page_size, page_count, total_count, data}. Pass ids as extra_ids to " +
        "makerble_set_up_area_of_work.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "integer", description: "Page number (default 1)" },
          per_page: { type: "integer", description: "Results per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/onboarding_extras", p),
    },

    {
      name: "makerble_update_toolkit",
      description:
        "Set a Toolkit's (Collection's) number, cover image alt text and image darkening, as the Create/Edit " +
        "Collection page does. " +
        "toolkit_number is a short label such as \"T14\", shown first on Site Overview > Manage Toolkits. " +
        "darken_thumbnail_image puts a dark translucent layer over its card's image on Explore Toolkits; " +
        "darken_cover_image does the same for the cover image at the top of the Toolkit's page, which helps white " +
        "text on a bright photo. cover_image_alt is the text a screen reader reads out for the cover image (up to 255 " +
        "characters): describe what the photo shows, or send an empty string if it is only decoration. " +
        "Only the fields sent change. Needs a user who can edit the Toolkit (its owner, an " +
        "editor of its organisation, or Marketing or Admin system access). Replacing the images themselves is done " +
        "in Makerble (Manage Toolkits > Replace) or with a multipart PATCH /api/v2/toolkits/{id}/image; this tool " +
        "can't upload files.\n" +
        "Before changing anything, show the user the Toolkit's current values (makerble_get_toolkit) and what you " +
        "will change, and only go ahead when they agree.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Toolkit's id." },
          toolkit_number: { type: ["string", "null"], description: "The Toolkit's number, e.g. T14; null clears it." },
          darken_thumbnail_image: { type: "boolean", description: "Darken the thumbnail on Explore Toolkits." },
          darken_cover_image: { type: "boolean", description: "Darken the cover image on the Toolkit's page." },
          cover_image_alt: {
            type: ["string", "null"],
            maxLength: 255,
            description: "Alt text for the cover image, read out by screen readers; empty or null marks it as decoration.",
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/toolkits/${id}`, body),
    },

    {
      name: "makerble_change_toolkit_items",
      description:
        "Add a Checklist Template or a story Label to a Toolkit (Collection), or take one out, as Available Fields " +
        "does on the Create/Edit Collection page. A Toolkit bundles the Surveys, Contact Forms, story Labels and " +
        "metrics for a type of programme; a Checklist Template in the same Toolkit is its \"how to run it\" " +
        "companion, and its steps can count the Toolkit's own Surveys, Contact Forms and story Labels as done, so " +
        "they arrive already set up when the Toolkit is installed. " +
        "action is 'add' or 'remove'. item_type is checklist_template (a Checklist Template, from My Checklist " +
        "Templates: makerble_list_checklist_templates) or story_label (a Label that tags stories; ask the user for " +
        "its id if you don't have it). The item must belong to one of the user's organisations (a story " +
        "Label may also be the user's own), and the user must be able to edit the Toolkit. Adding an item the " +
        "Toolkit already has changes nothing; removing leaves the item itself as it is. " +
        "Returns the item's type, id and name when added. Check the result with makerble_get_toolkit.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Toolkit's id (makerble_list_toolkits)." },
          action: { type: "string", enum: ["add", "remove"], description: "Add the item to the Toolkit, or take it out." },
          item_type: { type: "string", enum: ["checklist_template", "story_label"], description: "A Checklist Template or a story Label." },
          item_id: { type: "number", description: "The Checklist Template's or story Label's id." },
        },
        required: ["id", "action", "item_type", "item_id"],
      },
      handler: async ({ id, action, item_type, item_id }) => {
        if (action === "remove") {
          await del(`/toolkits/${id}/items`, { item_type, item_id });
          return { removed: true, item_type, item_id };
        }
        return post(`/toolkits/${id}/items`, { item_type, item_id });
      },
    },

    {
      name: "makerble_list_custom_tables",
      description:
        "List the Custom Tables (CustomListView in the API: a saved column layout for the Contacts list on " +
        "Manage Contacts) the user can see: their own, and their organisations' tables shared with them. Returns " +
        "each table's id, name, charity_id, owner (User = only its creator sees it; Charity = shared with " +
        "colleagues), visibility, can_edit, its columns and saved_filter_ids (the saved contact filters it offers as " +
        "preset views in its Table menu, among those you can see). synced is true for a table Makerble generated from a " +
        "Contact Form or Signup Page and keeps in step with it; origin says which ({type: contact_form or signup_page, " +
        "id}), so to see a form's or page's contacts as a table look for it here before creating one. starred is true " +
        "for a table the user has starred, which lists it under Starred tables in their Table menu. " +
        "Use makerble_get_custom_table for a table's values. " +
        "Paginated; use last_synced_datetime for incremental sync.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Only this organisation's tables." },
          starred: { type: "boolean", description: "true for only the tables the user has starred." },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200." },
          last_synced_datetime: { type: "string", description: "Only tables changed after this ISO 8601 time." },
        },
      },
      handler: (p) => get("/custom_tables", p),
    },

    {
      name: "makerble_get_custom_table",
      description:
        "Read a Custom Table (a saved column layout for the Contacts list): its definition, and one page of its " +
        "rows as Manage Contacts shows them — a row per Contact (Beneficiary) the user may see, ordered by Contact " +
        "id, with one value per heading in headers. Use it as evidence for a report or to answer questions about " +
        "Contacts' attendance, survey answers or progress. Narrow the Contacts with project_ids or album_ids. " +
        "Returns { table, rows: { page, page_size, page_count, total_count, headers, data } }; each data row has " +
        "contact_id, contact_name and values. Fields hidden from the user read as restricted. A table the user " +
        "can't see returns not found.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Custom Table's id (from makerble_list_custom_tables)." },
          project_ids: { type: "array", items: { type: "number" }, description: "Only Contacts in any of these Projects." },
          album_ids: { type: "array", items: { type: "number" }, description: "Only Contacts in the Projects of these Albums." },
          page: { type: "number", description: "Page of Contacts, default 1." },
          per_page: { type: "number", description: "Contacts per page, default 10, max 200." },
        },
        required: ["id"],
      },
      handler: async ({ id, ...params }) => {
        const [table, rows] = await Promise.all([get(`/custom_tables/${id}`), get(`/custom_tables/${id}/rows`, params)]);
        return { table, rows };
      },
    },

    {
      name: "makerble_list_custom_table_columns",
      description:
        "List every column a Custom Table (a saved column layout for the Contacts list) can have in an " +
        "organisation, grouped as the Create a table form groups them: basic Contact fields (name, date of birth, " +
        "date joined…), Bio Form questions, Survey Questions and Progress Trackers (first and most recent answers " +
        "and totals; trackers are Indicators in the API), other information about a Contact (stories, cases, " +
        "projects), survey questions with a column per named wave, and relationships. Fields hidden from the user " +
        "are left out. Call this before makerble_create_custom_table or makerble_update_custom_table and copy each " +
        "chosen column unchanged into columns; only display_name (the heading) may be edited.",
      inputSchema: {
        type: "object",
        properties: { charity_id: { type: "number", description: "The organisation's id." } },
        required: ["charity_id"],
      },
      handler: (p) => get("/custom_tables/available_columns", p),
    },

    {
      name: "makerble_create_custom_table",
      description:
        "Create a Custom Table (a saved column layout for the Contacts list on Manage Contacts), as Manage " +
        "Contacts › Custom tables › Create a table does. It shows on Manage Contacts straight away. Returns the table.\n" +
        "Workflow: (1) makerble_list_custom_tables to check the organisation doesn't already have one like it; " +
        "(2) makerble_list_custom_table_columns for the organisation; (3) pick the columns the user asked for, in the " +
        "order they want, copying each column object unchanged (you may change display_name); (4) call this tool; " +
        "(5) optionally makerble_get_custom_table to show the first rows. A column the organisation doesn't offer, or " +
        "one hidden from the user, is refused with an error naming it.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation the table belongs to." },
          name: { type: "string", description: "The table's title." },
          columns: {
            type: "array",
            description: "Columns from makerble_list_custom_table_columns, in display order.",
            items: {
              type: "object",
              properties: {
                class_name: { type: "string" },
                field_name: { type: "string" },
                field_id: { type: "string" },
                display_name: { type: "string", description: "The column heading." },
              },
              required: ["class_name", "field_name"],
            },
          },
          owner: {
            type: "string",
            enum: ["User", "Charity"],
            description: "User (default): only the creator sees it. Charity: shared with colleagues, as visibility says.",
          },
          visibility: {
            type: "string",
            enum: ["charity_colleagues", "individual_list", "specific_teams"],
            description:
              "For a Charity table: every colleague (organisation editors only; the default when owner is Charity), " +
              "only the colleagues in individual_list, or only the Teams in team_ids. A Team table is seen by the " +
              "teams' members and leaders, its creator and organisation editors.",
          },
          individual_list: { type: "array", items: { type: "number" }, description: "User ids who see an individual_list table." },
          team_ids: {
            type: "array",
            items: { type: "number" },
            description:
              "Team ids (from makerble_list_teams) who see a specific_teams table; at least one. Organisation editors " +
              "may choose any of the organisation's teams; anyone else only teams they lead or belong to.",
          },
        },
        required: ["charity_id", "name"],
      },
      handler: (p) => post("/custom_tables", { custom_table: p }),
    },

    {
      name: "makerble_update_custom_table",
      description:
        "Change a Custom Table (a saved column layout for the Contacts list): its name, columns, owner or who sees " +
        "it. Only what you send changes; columns replaces all the columns, so send the full list (start from the " +
        "table's current columns from makerble_get_custom_table and add or remove). New columns come from " +
        "makerble_list_custom_table_columns. Only the table's creator, or an organisation editor for a shared table, " +
        "may change it (can_edit in makerble_list_custom_tables). Changes to the name or columns of a synced table are " +
        "overwritten the next time its Contact Form, Signup Page or a linked survey changes, so create a separate table " +
        "for a layout that should last. saved_filter_ids sets the saved contact filters " +
        "(makerble_list_saved_filters) offered as preset views in the table's Table menu: choose among filters you " +
        "can edit (can_edit); filters you can't edit keep their link, and [] removes every one you can edit. Returns the table.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Custom Table's id." },
          name: { type: "string" },
          columns: {
            type: "array",
            items: {
              type: "object",
              properties: {
                class_name: { type: "string" },
                field_name: { type: "string" },
                field_id: { type: "string" },
                display_name: { type: "string" },
              },
              required: ["class_name", "field_name"],
            },
          },
          owner: { type: "string", enum: ["User", "Charity"] },
          visibility: {
            type: "string",
            enum: ["charity_colleagues", "individual_list", "specific_teams"],
            description: "As in makerble_create_custom_table. charity_colleagues is for organisation editors only.",
          },
          individual_list: { type: "array", items: { type: "number" } },
          team_ids: {
            type: "array",
            items: { type: "number" },
            description: "The Teams who see a specific_teams table (from makerble_list_teams); replaces the current ones.",
          },
          saved_filter_ids: {
            type: "array",
            items: { type: "number" },
            description: "Saved contact filters (makerble_list_saved_filters) to offer as preset views of this table. Only filters you can edit; others keep their link.",
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...attributes }) => patch(`/custom_tables/${id}`, { custom_table: attributes }),
    },

    {
      name: "makerble_star_custom_table",
      description:
        "Star or unstar a Custom Table (a saved column layout for the Contacts list) for the signed-in user. A starred " +
        "table is listed under Starred tables in their Table menu on Manage Contacts. Tables shared with the whole " +
        "organisation and tables generated from a form are in that menu only once starred. Stars are personal: nobody " +
        "else's change, and anyone who can see a table can star it. Use it when the user wants a table within easy reach, " +
        "or out of their menu. Find the id and whether it is starred with makerble_list_custom_tables. Returns the table.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Custom Table's id (from makerble_list_custom_tables)." },
          starred: { type: "boolean", description: "true to star it, false to take the star off." },
        },
        required: ["id", "starred"],
      },
      handler: ({ id, starred }) => (starred ? put(`/custom_tables/${id}/star`) : del(`/custom_tables/${id}/star`)),
    },

    {
      name: "makerble_list_albums",
      description:
        "List the Albums (Portfolios; Bundles in the API) the user can work with: those they made, manage or are an " +
        "Album Analyst of, and their organisations' Albums. An Album groups Projects so their results can be seen " +
        "together. Returns each Album's id, name, owner (owner_type Charity for an organisation's Album, User for a " +
        "personal one), managers, Album Analysts, project_ids and target type. Paginated; use last_synced_datetime " +
        "for incremental sync.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200." },
          last_synced_datetime: { type: "string", description: "Only Albums changed after this ISO 8601 time." },
        },
      },
      handler: (p) => get("/albums", p),
    },

    {
      name: "makerble_get_album",
      description:
        "Get one Album (Portfolio) by id: its settings, managers (manager_ids), Album Analysts (analyst_ids), " +
        "project_ids, and pending_project_ids (Projects from another organisation invited to join, until their " +
        "managers accept). microsite is the Project Template (id and name) every Project in the Album was made with, as " +
        "for an Album of partner organisations, or null. An Album the user can't see returns not found.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Album's id." } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/albums/${id}`),
    },

    {
      name: "makerble_create_album",
      description:
        "Make an Album (Portfolio), as the Make an Album form does. Its owner is an organisation the user is an " +
        "editor of (owner_type Charity with owner_id) or the user themself (owner_type User, a personal Album). The " +
        "user becomes its manager. Projects in project_ids join straight away when they belong to the organisation " +
        "or the user; another organisation's Project is invited instead and shows in pending_project_ids. Returns the Album.\n" +
        "Workflow: (1) Look before you make: call makerble_list_albums and check the organisation doesn't already " +
        "have this Album; suggest using or editing an existing one instead of a near-duplicate. " +
        "(2) makerble_list_projects for the Project ids. (3) makerble_create_album. " +
        "(4) makerble_update_album for its description, managers and Album Analysts, and makerble_set_album_targets for its targets.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "The Album's name." },
          owner_type: { type: "string", enum: ["Charity", "User"], description: "Charity for an organisation's Album, User for a personal one." },
          owner_id: { type: "number", description: "The organisation (Charity) id when owner_type is Charity." },
          project_ids: { type: "array", items: { type: "number" }, description: "Projects to put in the Album." },
        },
        required: ["name", "owner_type"],
      },
      handler: (body) => post("/albums", body),
    },

    {
      name: "makerble_update_album",
      description:
        "Change an Album's (Portfolio's) settings, as its Edit Album and Album Edit pages do. Only the Album's managers " +
        "may. Only what you send changes. manager_ids and analyst_ids replace the Album's managers and Album Analysts " +
        "(the Album's maker always stays a manager). To add or remove Projects use makerble_add_projects_to_album and " +
        "makerble_remove_projects_from_album. Returns the Album.\n" +
        "Before changing anything, show the user the Album's current values (makerble_get_album) and what you will " +
        "change, and only go ahead when they agree.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Album's id." },
          name: { type: "string" },
          description: { type: "string" },
          owner_type: { type: "string", enum: ["Charity", "User"] },
          owner_id: { type: "number", description: "The organisation (Charity) id when owner_type is Charity." },
          manager_ids: { type: "array", items: { type: "number" }, description: "Replaces the Album's managers, by user id." },
          analyst_ids: { type: "array", items: { type: "number" }, description: "Replaces the Album Analysts, by user id. [] removes them all." },
          automatically_create_survey_progress_board: { type: "boolean", description: "Give each Survey on the Album's Projects a progress board." },
          default_results_template_id: {
            type: ["number", "null"],
            description: "The Impact Framework the Album's Progress Panel opens on (one of the organisation's); null for All metrics.",
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/albums/${id}`, body),
    },

    {
      name: "makerble_add_projects_to_album",
      description:
        "Add Projects to an Album (Portfolio), keeping the ones already in it. Only the Album's managers may. A Project " +
        "from another organisation is invited instead and shows in pending_project_ids until its managers accept. " +
        "Returns the Album.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Album's id." },
          project_ids: { type: "array", items: { type: "number" }, description: "Projects to add." },
        },
        required: ["id", "project_ids"],
      },
      handler: ({ id, project_ids }) => post(`/albums/${id}/projects`, { project_ids }),
    },

    {
      name: "makerble_remove_projects_from_album",
      description:
        "Take Projects out of an Album (Portfolio). The Projects themselves don't change. Only the Album's managers may. " +
        "Returns the Album. Confirm with the user before removing.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Album's id." },
          project_ids: { type: "array", items: { type: "number" }, description: "Projects to remove." },
        },
        required: ["id", "project_ids"],
      },
      handler: ({ id, project_ids }) => del(`/albums/${id}/projects`, { project_ids }),
    },

    {
      name: "makerble_get_album_targets",
      description:
        "Get an Album's (Portfolio's) targets, as its Set Targets page shows them. target_type automatic_target means " +
        "the Album adds up its Projects' targets from year_start_date; manual_target means it has its own: a one-off " +
        "target on each Activity and Outcome metric on the Album (metrics: Change or Indicator), on each Cohort, " +
        "Workflow and Formula Tracker and filtered version (trackers), and deadline targets (deadlines). Requires " +
        "rights to edit the Album's targets. Use before makerble_set_album_targets to show the user the current values.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Album's id." } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/albums/${id}/targets`),
    },

    {
      name: "makerble_get_album_project_contributions",
      description:
        "See how much each Project in an Album (Portfolio; Bundle in the API) contributed to the Album's results, as the " +
        "Album page's Project Contributions views show. For each Activity or Outcome metric (Change or Indicator) on the " +
        "Album it returns the progress across the Album (total), the Album's target and the percentage reached, then for " +
        "each open Project its sub-total and contribution_percentage (its share of the total). Projects are listed in " +
        "natural order of name with the colour set on their Edit Project page. timeframe: all_time (default; also gives " +
        "each Project's own all-time target, or target_unavailable when that Project sets the metric's targets by " +
        "deadline), period (between two of the Album's Target Deadlines; empty when the Album has no deadline targets) " +
        "or year_to_date (one year from the Album's Year Start). The response lists the periods or years in timeframes; pass " +
        "one's end_date to see it, otherwise the current one is shown. Use it to answer 'which project delivered most of " +
        "X?' or to compare projects' contributions to an Album's targets. Metrics are paged (per_page up to 200). " +
        "Find Album ids with makerble_list_albums.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Album's id." },
          timeframe: { type: "string", enum: ["all_time", "period", "year_to_date"], description: "Default all_time." },
          end_date: { type: "string", description: "YYYY-MM-DD: the last day of a period or year listed in timeframes." },
          page: { type: "number", description: "Page of metrics, from 1." },
          per_page: { type: "number", description: "Metrics per page (default 10, max 200)." },
        },
        required: ["id"],
      },
      handler: ({ id, timeframe, end_date, page, per_page }) =>
        get(`/albums/${id}/project_contributions`, { timeframe, end_date, page, per_page }),
    },

    {
      name: "makerble_set_album_targets",
      description:
        "Set an Album's (Portfolio's) targets, as its Set Targets page does. Only metrics and trackers already on the " +
        "Album (see makerble_get_album_targets) can be given a target; anything else is refused and nothing is saved. " +
        "Metric, tracker and deadline targets are only saved while the Album uses manual targets (target_type " +
        "manual_target). deadlines, when sent, replaces all the Album's deadline targets; send [] to clear them. " +
        "Returns the targets.\n" +
        "Before changing anything, show the user the current targets and what you will change, and only go ahead when they agree.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Album's id." },
          target_type: { type: "string", enum: ["manual_target", "automatic_target"] },
          year_start_date: { type: "string", description: "The day the Album's target year starts, YYYY-MM-DD." },
          metrics: {
            type: "array",
            description: "One-off targets on the Album's Activity (Change) and Outcome (Indicator) metrics.",
            items: {
              type: "object",
              properties: {
                metric_type: { type: "string", enum: ["Change", "Indicator"] },
                metric_id: { type: "number" },
                target: { type: "number", description: "A whole number, 0 or more." },
              },
              required: ["metric_type", "metric_id", "target"],
            },
          },
          trackers: {
            type: "array",
            description: "One-off targets on the Album's trackers.",
            items: {
              type: "object",
              properties: {
                tracker_type: { type: "string", enum: ["CohortTracker", "WorkflowTracker", "FormulaTracker", "FilteredMetric"] },
                tracker_id: { type: "number" },
                target: { type: "number", description: "A whole number, 0 or more; a percentage (0-100) for a percentage tracker." },
              },
              required: ["tracker_type", "tracker_id", "target"],
            },
          },
          deadlines: {
            type: "array",
            description: "Deadline targets: what to reach by a date, for a metric or tracker on the Album. Replaces them all.",
            items: {
              type: "object",
              properties: {
                metric_type: { type: "string", description: "Change, Indicator, CohortTracker, WorkflowTracker, FormulaTracker or FilteredMetric." },
                metric_id: { type: "number" },
                date: { type: "string", description: "YYYY-MM-DD." },
                number: { type: "number" },
              },
              required: ["metric_type", "metric_id", "date", "number"],
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/albums/${id}/targets`, body),
    },

    {
      name: "makerble_add_users_to_project",
      description:
        "Add users to a Project with a role. Roles: editor (Manager), reporter (Changemaker), observer (Analyst). " +
        "A user can hold multiple roles simultaneously.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          editor_ids: { type: "array", items: { type: "number" } },
          reporter_ids: { type: "array", items: { type: "number" } },
          observer_ids: { type: "array", items: { type: "number" } },
        },
        required: ["project_id"],
      },
      handler: ({ project_id, editor_ids, reporter_ids, observer_ids }) =>
        post("/projects/add_colleague.json", {
          role_data: [{
            project_id,
            ...(editor_ids   ? { editor_ids }   : {}),
            ...(reporter_ids ? { reporter_ids } : {}),
            ...(observer_ids ? { observer_ids } : {}),
          }],
        }),
    },

    {
      name: "makerble_list_label_outcomes",
      description:
        "List the Outcomes a Label (Story Label) evidences. Stories and survey responses with a Label show under the " +
        "Outcomes it evidences on a Project's Results Canvas, so linking Labels to Outcomes puts qualitative evidence " +
        "next to the numbers. Returns { page, page_size, page_count, total_count, label_id, data: [{ id, title, " +
        "project_count, editable }] }; editable is false for an Outcome you can't edit, whose link you can't remove. " +
        "Errors: 404 for a Label that isn't one of your organisations'.",
      inputSchema: {
        type: "object",
        properties: {
          label_id: { type: "number", description: "The Label, from makerble_list_labels" },
          page: { type: "number" },
          per_page: { type: "number" },
        },
        required: ["label_id"],
      },
      handler: ({ label_id, ...params }) => get(`/labels/${label_id}/outcomes`, params),
    },

    {
      name: "makerble_set_label_outcomes",
      description:
        "Set which Outcomes a Label (Story Label) evidences. outcome_ids replaces the links you may change: pass every " +
        "Outcome the Label should evidence, or [] to unlink them all. Links to Outcomes you can't edit are kept. You can " +
        "only link Outcomes you can edit (find them with makerble_list_outcomes). Linking from the Outcome side " +
        "(makerble_set_outcome_labels) edits the same links. " +
        "Workflow for qualitative evidence: (1) makerble_list_labels; (2) makerble_list_outcomes; (3) this tool. " +
        "Returns the same as makerble_list_label_outcomes. " +
        "Errors: 404 for a Label that isn't one of your organisations'; 422 for an Outcome you can't edit.",
      inputSchema: {
        type: "object",
        properties: {
          label_id: { type: "number", description: "The Label, from makerble_list_labels" },
          outcome_ids: { type: "array", items: { type: "number" }, description: "Every Outcome the Label should evidence" },
        },
        required: ["label_id", "outcome_ids"],
      },
      handler: ({ label_id, outcome_ids }) => put(`/labels/${label_id}/outcomes`, { outcome_ids: outcome_ids.length ? outcome_ids : [""] }),
    },

    {
      name: "makerble_list_outcome_labels",
      description:
        "List the Labels (Story Labels) that evidence an Outcome. Only your organisations' Labels are listed; other " +
        "organisations' Labels on the same Outcome are counted in other_label_count. " +
        "Returns { page, page_size, page_count, total_count, outcome_id, editable, other_label_count, data: [Label] }, " +
        "where editable says whether you may change the Outcome's Labels. Errors: 404 for an Outcome you can't see.",
      inputSchema: {
        type: "object",
        properties: {
          outcome_id: { type: "number", description: "The Outcome, from makerble_list_outcomes" },
          page: { type: "number" },
          per_page: { type: "number" },
        },
        required: ["outcome_id"],
      },
      handler: ({ outcome_id, ...params }) => get(`/outcomes/${outcome_id}/labels`, params),
    },

    {
      name: "makerble_set_outcome_labels",
      description:
        "Set which of your organisations' Labels (Story Labels) evidence an Outcome. label_ids replaces them: pass every " +
        "Label that should evidence the Outcome, or [] to unlink them all. Other organisations' Labels are kept. You must " +
        "be able to edit the Outcome. Returns the same as makerble_list_outcome_labels. " +
        "Errors: 403 for an Outcome you can't edit; 404 for one you can't see; 422 for a Label that isn't your organisations'.",
      inputSchema: {
        type: "object",
        properties: {
          outcome_id: { type: "number", description: "The Outcome, from makerble_list_outcomes" },
          label_ids: { type: "array", items: { type: "number" }, description: "Every Label that should evidence the Outcome" },
        },
        required: ["outcome_id", "label_ids"],
      },
      handler: ({ outcome_id, label_ids }) => put(`/outcomes/${outcome_id}/labels`, { label_ids: label_ids.length ? label_ids : [""] }),
    },

    {
      name: "makerble_get_project_results",
      description:
        "Get the figures shown on Projects' Results Canvas (the Results panel on a Project page): one entry per " +
        "tracker, calculated by Makerble. Use this to answer 'how much did we do?' questions (sessions delivered, " +
        "people reached, achievements, answers to a choice question, totals and averages) instead of counting " +
        "Stories yourself. " +
        "\nTracker types (front-end name, API backend type in brackets): Activity tracker (Change of Activity type) " +
        "and Engagement tracker (Change of Participation type) give times_recorded and contacts; Achievement tracker " +
        "(Indicator of Binary type) gives times_recorded and contacts_achieved; Choice tracker (Indicator of Scale " +
        "type) gives answers: a count and distinct contacts per answer (Sub Ratio); Numerical tracker (Indicator of " +
        "Value type) gives total, contacts and average_per_contact. " +
        "\ntimes_recorded counts records, including headcounts and the same Contact recorded more than once, so it " +
        "is NOT a number of people. contacts / contacts_achieved count distinct Contacts (Beneficiaries) tagged, " +
        "each person once: use those for 'how many people'. anonymous_count is what was recorded with no Contact " +
        "tagged. target, target_deadline and percent_of_target appear when the Project has a target: target " +
        "deadlines dated in the timeframe are added up, otherwise the Project's own target is used. " +
        "\nlabel_results lists each Label (Story Label) that evidences one of the Projects' Outcomes: label_id, " +
        "label_name, outcome_id, outcome_name, story_count (Stories and survey responses with the Label dated in the " +
        "timeframe) and target (the Label's deadline targets dated in it). " +
        "\nWorkflow: (1) makerble_list_projects → project_ids (omit to cover every Project you can view). " +
        "(2) Call this tool with start_date / end_date for the period (omit both for all time); Stories count by " +
        "their date. (3) group_by 'month' for a trend or 'project' to compare Projects; each tracker then has a " +
        "groups array, with zero rows for months with nothing recorded. " +
        "(4) To see only the metrics in one Impact Framework (Template), as 'Metrics included' does on the Results " +
        "Canvas, pass template_id. A Project's default Impact Framework is default_results_template_id from " +
        "makerble_get_project; null there means All metrics. The Impact Framework must be the user's own or belong to " +
        "the Organisation of every Project requested. " +
        "Only Projects you can view (Editor, Reporter or Observer of the Project or its organisation) are included. " +
        "Returns page, page_size, page_count, total_count, start_date, end_date, project_ids and data (the trackers).",
      inputSchema: {
        type: "object",
        properties: {
          project_ids: { type: "array", items: { type: "number" }, description: "Project IDs. Defaults to every Project you can view" },
          start_date: { type: "string", description: "First Story date to include, YYYY-MM-DD" },
          end_date: { type: "string", description: "Last Story date to include, YYYY-MM-DD" },
          tracker_types: {
            type: "array",
            items: { type: "string", enum: ["activity", "engagement", "achievement", "choice", "numerical"] },
            description: "Tracker types to include. Defaults to all",
          },
          group_by: { type: "string", enum: ["project", "month"], description: "Split each tracker's figures. Default: one total" },
          template_id: {
            type: "number",
            description: "Impact Framework (Template) ID: return only its trackers. Omit for every tracker",
          },
          page: { type: "number" },
          per_page: { type: "number", description: "Trackers per page. Default 10, max 200" },
        },
      },
      handler: (p) => get("/project_results", p),
    },

    {
      name: "makerble_get_distance_travelled",
      description:
        "Get distance travelled on Choice trackers (Indicators of Scale type that have a success direction): for each " +
        "tracker, how many Contacts (Beneficiaries) improved, stayed the same (no_change) or worsened between their " +
        "first and latest answer. Use this for change-over-time evidence such as '68% of young people reported " +
        "improved confidence', instead of comparing answers yourself. The figures follow the same rules as the " +
        "Progress Board's Success Direction Summary and the distance travelled Contact Filter: answers are ordered by " +
        "their Story's date, one answer per Story, and answers saved with no Contact tagged are left out. " +
        "\nsuccess_direction_meaning says which answer is the best. Contacts with only one answer in the dates are " +
        "not judged: they are counted in not_judged, and every percent is of judged_contacts only, so say so when you " +
        "quote one. contacts_answered is everyone who answered at least once. answers is a before/after table: for " +
        "each answer, how many judged Contacts gave it first and how many gave it last, suitable for a chart. " +
        "Trackers with no success direction are left out; when you choose them with tracker_ids, skipped_trackers says " +
        "which and why. " +
        "\nWorkflow: (1) makerble_list_projects → project_ids (omit to cover every Project you can view). " +
        "(2) Optionally makerble_get_project_results with tracker_types ['choice'] to find Choice tracker IDs. " +
        "(3) Call this tool with start_date / end_date for the period (omit both for all time). " +
        "Only Projects you can view (Editor, Reporter or Observer of the Project or its organisation) are included. " +
        "Returns page, page_size, page_count, total_count, start_date, end_date, project_ids and data (the trackers).",
      inputSchema: {
        type: "object",
        properties: {
          project_ids: { type: "array", items: { type: "number" }, description: "Project IDs. Defaults to every Project you can view" },
          tracker_ids: {
            type: "array",
            items: { type: "number" },
            description: "Choice tracker (Indicator) IDs. Defaults to every Choice tracker with a success direction on the Projects",
          },
          start_date: { type: "string", description: "First Story date to include, YYYY-MM-DD" },
          end_date: { type: "string", description: "Last Story date to include, YYYY-MM-DD" },
          page: { type: "number" },
          per_page: { type: "number", description: "Trackers per page. Default 10, max 200" },
        },
      },
      handler: (p) => get("/distance_travelled", p),
    },

    {
      name: "makerble_get_sessions_and_attendance",
      description:
        "Get delivery figures from Scheduling: how many Events (sessions) Projects ran, the hours delivered and how " +
        "well they were attended, calculated by Makerble with the same rules as the Event Attendance page. Use this " +
        "for 'how many sessions did we run?', 'how many hours did we deliver?' and 'what was attendance like?' " +
        "instead of counting Events or Stories yourself. " +
        "\nEvents count when their start falls between start_date and end_date. totals has: events_scheduled (every " +
        "Event in the dates), events_held (those that have already started), hours_delivered (start to end of the " +
        "Events held), invited_contacts (distinct Contacts (Beneficiaries) added to the Events as guests), " +
        "attending_contacts (distinct Contacts with attendance recorded on an Event's attendance form, invited or not) " +
        "and attendance_rates: one entry per Engagement tracker (Change of Participation type) on the Events' " +
        "attendance forms. Its attendance_rate is attendances (attendance records) divided by invitations (each time a " +
        "Contact was added to an Event), as the Event Attendance page's 'Total across all guests' row shows it. It " +
        "counts records, not distinct Events, so it can be above 100% when an Event has duplicate attendance Stories. " +
        "It is null when nobody was invited. " +
        "Deleted Contacts are left out. Makerble does not record cancelled Events. " +
        "\nWorkflow: (1) makerble_list_projects → project_ids (omit to cover every Project you can view). " +
        "(2) Call this tool with start_date / end_date for the period (omit both for all time). " +
        "(3) group_by 'month' for a trend (every month in the dates, with zero rows for months with no Events), " +
        "'project' to compare Projects, or 'event_format' to compare Event formats (Event Categories); data then " +
        "holds one row per group, each with the same figures as totals. " +
        "Only Projects you can view (Editor, Reporter or Observer of the Project or its organisation) are included. " +
        "Returns start_date, end_date, project_ids, group_by, totals, and page, page_size, page_count, total_count " +
        "and data (the groups; empty without group_by).",
      inputSchema: {
        type: "object",
        properties: {
          project_ids: { type: "array", items: { type: "number" }, description: "Project IDs. Defaults to every Project you can view" },
          start_date: { type: "string", description: "First Event start date to include, YYYY-MM-DD" },
          end_date: { type: "string", description: "Last Event start date to include, YYYY-MM-DD" },
          group_by: {
            type: "string",
            enum: ["project", "event_format", "month"],
            description: "Split the figures into groups. Default: totals only",
          },
          page: { type: "number" },
          per_page: { type: "number", description: "Groups per page. Default 10, max 200" },
        },
      },
      handler: (p) => get("/sessions_and_attendance", p),
    },

    // ── Users ─────────────────────────────────────────────────────────────────
    {
      name: "makerble_list_users",
      description: "List all Users accessible to the authenticated user.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/users", p),
    },

    {
      name: "makerble_get_notification_settings",
      description:
        "Get the signed-in user's own email notification settings, as on the Notifications tab of User Settings in " +
        "Makerble: which emails they get, e.g. when a guest at one of their events cancels (event_guest_cancelled), " +
        "when someone tags them, or when an event is deleted from a project they manage. Only the user's own " +
        "settings; there is no way to read a colleague's. Returns { data: [{ key, label, enabled }] }, where label is " +
        "the wording on the Notifications tab. Use the keys with makerble_update_notification_settings.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/users/notification_settings"),
    },

    {
      name: "makerble_update_notification_settings",
      description:
        "Turn the signed-in user's own email notifications on or off, as ticking or unticking them on the " +
        "Notifications tab of User Settings does. Only the settings sent change. For example, " +
        "{ event_guest_cancelled: false } stops the email they get when a guest at an event where they are an Event " +
        "Manager or Worker cancels. Get the keys from makerble_get_notification_settings. An unknown key or a value " +
        "that isn't true or false returns 422 with errors, and nothing changes. Returns all their settings, after the " +
        "change, as makerble_get_notification_settings does.",
      inputSchema: {
        type: "object",
        properties: {
          settings: {
            type: "object",
            additionalProperties: { type: "boolean" },
            description: "Setting keys and true (send these emails) or false (don't), e.g. { \"event_guest_cancelled\": false }",
          },
        },
        required: ["settings"],
      },
      handler: ({ settings }) => patch("/users/notification_settings", { settings }),
    },

    {
      name: "makerble_get_user",
      description: "Get a single User by ID.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/users/${id}`),
    },

    {
      name: "makerble_create_user",
      description:
        "Create a new Makerble user. Requires an auth_code API key from api-key-request@makerble.com. " +
        "Password: 8+ chars, 1 number, 1 special char, 1 capital letter.",
      inputSchema: {
        type: "object",
        properties: {
          auth_code: { type: "string" },
          email: { type: "string" },
          first_name: { type: "string" },
          last_name: { type: "string" },
          password: { type: "string" },
          charity_id: { type: "number" },
          charity_controlled: { type: "boolean", default: false },
          disable_email_notification: { type: "boolean", default: false },
        },
        required: ["auth_code", "email", "first_name", "last_name", "password", "charity_id"],
      },
      handler: ({ auth_code, email, first_name, last_name, password, charity_id,
        charity_controlled = false, disable_email_notification = false }) =>
        post("/users", {
          auth_code,
          user: { email, first_name, last_name, password, password_confirmation: password },
          charity_id,
          charity_controlled: String(charity_controlled),
          disable_email_notification: String(disable_email_notification),
        }),
    },

    {
      name: "makerble_resend_invitation",
      description:
        "Send a new invitation email to a colleague (user) who was invited to an Organisation but hasn't yet " +
        "set their password. Manage Colleagues shows them as 'Invited, not yet accepted'. Makerble never emails " +
        "a password: the invitation has a link where they set their own, and the new link stops the earlier one " +
        "working. Use it when someone says they lost or never got their invitation, or that its link has " +
        "expired (links last 14 days). Only an Organisation Admin of an Organisation the person is a colleague " +
        "in can do this. Find their user ID with makerble_list_users. Pass organisation_id to choose which " +
        "Organisation the invitation is for; without it, the first one they share with you is used. An address " +
        "can be sent at most 3 new links an hour. Returns {id, email, organisation_id, invitation_status: " +
        "'sent', message}; it never returns the link or its token. Errors: 404 for someone outside your " +
        "Organisations, 403 if you aren't an Organisation Admin there, 422 if they've already set their " +
        "password, 429 after 3 sends in an hour.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The user ID of the person who was invited" },
          organisation_id: {
            type: "number",
            description: "Optional. The Organisation (Charity) to invite them into",
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => post(`/users/${id}/resend_invitation`, body),
    },

    // ── Contacts (Beneficiaries) ───────────────────────────────────────────────
    {
      name: "makerble_list_contacts",
      description:
        "List all Contacts (Beneficiaries). Filter by charity_id or project_id. " +
        "Response includes custom fields from the Contact Bio Form. " +
        "Field Visibility (Settings → Field Visibility) can hide a field from you: such a custom field comes back with restricted: true and value: null, and a hidden built-in field (dob, mobile, email, address) comes back null and is named in restricted_fields. Restricted means you may not see the answer, not that it is blank; never guess it or ask the user to reveal it.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
          charity_id: { type: "number" },
          project_id: { type: "number" },
        },
      },
      handler: (p) => get("/beneficiaries", p),
    },

    {
      name: "makerble_list_project_contacts",
      description:
        "List which Contacts (Beneficiaries) belong to which Projects. Use this to find everyone in a set of " +
        "projects, e.g. to count the contacts a report covers before looking up their details or stories. " +
        "Returns the paginated envelope {page, page_size, page_count, total_count, data}; each item is a " +
        "Project–Contact link with project_id and beneficiary_id (the Contact's ID). A contact in several of " +
        "the given projects appears once per project. Only projects the signed-in user can see are included. " +
        "Use makerble_get_contact for a contact's details.",
      inputSchema: {
        type: "object",
        properties: {
          project_ids: {
            type: "array",
            items: { type: "number" },
            description: "Only include these projects. Omit for every project the user can see.",
          },
          page: { type: "number" },
          per_page: { type: "number" },
          last_sync_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/project_beneficiaries", p),
    },

    {
      name: "makerble_add_contacts_to_project",
      description:
        "Add existing Contacts (Beneficiaries) to a Project, optionally with a status (Beneficiary State, e.g. " +
        "Enrolled or Waiting List). This is the same as 'Assign Contacts to projects' on the Contacts page in " +
        "Makerble: each Contact added gets an entry on their activity timeline and the Project's team is notified. " +
        "It does not create Contacts: use makerble_create_contact for a new person. " +
        "It keeps the Contacts in the Projects they are already in: to move them out of one Project into another, or " +
        "to change their status in a Project they are in, use makerble_move_contacts_through_projects. If a request " +
        "could mean either ('put Sam on Employability' when Sam is in Youth Mentoring), ask whether Sam should stay " +
        "in the current Project before calling either tool. " +
        "A Project's preferences can restrict a status to chosen Teams and workspaces (state_permissions in " +
        "makerble_get_project_settings); if the user may not give the status, nothing is added and a 403 explains why. " +
        "\nWhen to use: before makerble_create_survey_links with beneficiary_ids, when the Contacts aren't in the " +
        "Survey Campaign's Project yet (that call fails with 'not in the project' otherwise). Contacts created from " +
        "an email address by makerble_create_survey_links join the organisation but not the Project. " +
        "\nWorkflow: (1) makerble_get_project → beneficiary_states, if you want a status other than the default " +
        "(Enrolled, or the Project's first status if Enrolled is switched off). (2) Call this tool. " +
        "\nContacts already in the Project are left as they are: their status is not changed, and they are returned " +
        "with already_in_project: true. At most 200 beneficiary_ids per call. Nothing is added if any Contact is " +
        "refused. The Project must be open (not closed) and in the Contacts' organisation. " +
        "Requires an Organisation Editor, Reporter or Observer, or a Project Editor (or Reporter, if the " +
        "organisation allows it) of a Project the Contact is in. " +
        "Returns { data: [{ id, project_id, beneficiary_id, beneficiary_state_id, already_in_project, created_at, " +
        "updated_at }] }, one entry per Contact. Errors: 404 for a Project you can't see; 403 naming the Contacts " +
        "you may not move; 422 with beneficiary_ids_not_found for ids that aren't Contacts of the Project's " +
        "organisation, or for an unknown status, a closed Project, no ids or more than 200.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The Project to add the Contacts to" },
          beneficiary_ids: {
            type: "array",
            items: { type: "number" },
            description: "Contact (Beneficiary) IDs from the Project's organisation, at most 200",
          },
          beneficiary_state_id: {
            type: "number",
            description: "Optional Contact status (Beneficiary State) ID from makerble_get_project's beneficiary_states",
          },
        },
        required: ["project_id", "beneficiary_ids"],
      },
      handler: (body) => post("/project_beneficiaries", body),
    },

    {
      name: "makerble_move_contacts_through_projects",
      description:
        "Move many Contacts (Beneficiaries) through Projects at once: add them to a Project, change their status " +
        "in it (Beneficiary State, e.g. Enrolled, Waiting List, Alumni, Declined), or remove them from it. This is " +
        "'Move through projects' for the Contacts selected on the Manage Contacts page in Makerble. Each change is " +
        "made as if the Contact were moved one at a time from their profile: it appears in their History and the " +
        "Project's team is notified. " +
        "A Project's preferences can restrict a status to chosen Teams and workspaces (state_permissions in " +
        "makerble_get_project_settings). If the user may not give a chosen status, or may give no status in a Project " +
        "they would remove Contacts from, the whole move is refused with a 403 and nobody is moved. " +
        "\nChoose the Contacts in one of two ways: beneficiary_ids (at most 500), or everyone matching filter_data " +
        "(the Manage Contacts filters, e.g. { project_ids: ['572'], beneficiary_state_ids: ['1'] }) minus " +
        "excluded_ids; project_id is a shortcut for 'Contacts in this Project'. With neither, every Contact you can " +
        "see in the organisation is chosen, so be specific. " +
        "\nchanges lists one entry per Project: { project_id, state }, where state is a status id switched on for " +
        "that Project (makerble_get_project → beneficiary_states) or 'remove'. " +
        "\nWhat to send for each request: " +
        "(a) ADD to another Project, keeping the ones they are in: one change, the new Project and its status. " +
        "(b) MOVE out of one Project into another: two changes, { old Project, state: 'remove', must_be_in_project: " +
        "true } and { new Project, status }. For each Contact both happen or neither does, and a Contact who isn't in " +
        "the old Project is skipped (skip_counts.not_in_project). " +
        "(c) CHANGE STATUS in a Project they are in: one change with must_be_in_project: true, so nobody is added to " +
        "the Project by mistake. " +
        "If you can't tell (a) from (b), ask the user; don't guess. If they want a record kept in the old Project, " +
        "offer to add them to the new one and set their status in the old one to, say, Alumni, instead of removing them. " +
        "\nIf the change happened before today, send effective_date with the status: charts and reports count the " +
        "Contact from that date. " +
        "\nSend include_results: true with beneficiary_ids to be told what happened to each Contact, and tell the user " +
        "about any that were skipped or not found. " +
        "\nWorkflow to move named Contacts: (1) makerble_list_contacts (or makerble_list_project_contacts) to find " +
        "their ids; (2) makerble_get_project for the target Project's beneficiary_states; (3) call this tool. " +
        "\nSkip rules: Contacts you only have Headline Only Access to are skipped (skip_counts.headline_only), and " +
        "so are Contacts you may not move between Projects (skip_counts.not_allowed): Organisation Editors, Reporters " +
        "and Observers may move any Contact, other users only Contacts they may edit. A Contact already in the chosen " +
        "status, or not in a Project they'd be removed from, is left as they are. Projects must be open and in the " +
        "organisation. " +
        "\nUp to 50 Contacts change straight away and the reply has status 'completed' and the counts. More than 50 " +
        "run in the background: the reply has status 'pending' and an id; call makerble_get_contacts_move_progress " +
        "with that id until status is 'completed' or 'failed'. " +
        "Returns { id, status, total_count, processed_count, changed_count, skip_counts, background, summary }, and " +
        "with include_results also results: [{ beneficiary_id, outcome, reason }], where outcome is changed, unchanged " +
        "(already as asked), skipped (see reason), pending (not reached yet) or not_found. " +
        "Errors: 404 for an organisation you aren't in; 422 for an effective_date in the future, no changes, a closed Project, a status the Project " +
        "hasn't switched on, more than 500 beneficiary_ids, or a missing charity_id when you belong to several " +
        "organisations.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: {
            type: "number",
            description: "The organisation whose Contacts to move. Optional if you belong to only one organisation.",
          },
          beneficiary_ids: {
            type: "array",
            items: { type: "number" },
            description: "Contact (Beneficiary) IDs to move, at most 500. Leave out to use filter_data instead.",
          },
          filter_data: {
            type: "object",
            description: "Manage Contacts filters choosing the Contacts, e.g. { project_ids: ['572'] }. Used when beneficiary_ids is left out.",
          },
          project_id: {
            type: "number",
            description: "Shortcut for filter_data: choose the Contacts in this Project",
          },
          excluded_ids: {
            type: "array",
            items: { type: "number" },
            description: "Contact IDs matching the filters to leave out",
          },
          changes: {
            type: "array",
            description: "One change per Project",
            items: {
              type: "object",
              properties: {
                project_id: { type: "number", description: "The Project" },
                state: {
                  type: "string",
                  description: "A status (Beneficiary State) id switched on for the Project, e.g. '3', or 'remove'",
                },
                effective_date: {
                  type: "string",
                  description: "Optional. The day the status took effect (YYYY-MM-DD), today or earlier. Left out, it is now. Not allowed with 'remove'",
                },
                must_be_in_project: {
                  type: "boolean",
                  description: "Optional. true skips Contacts who aren't in this Project, making none of the changes to them. Use it on the Project they are leaving, and when changing a status",
                },
              },
              required: ["project_id", "state"],
            },
          },
          include_results: {
            type: "boolean",
            description: "Optional. true adds results, what happened to each Contact. Needs beneficiary_ids",
          },
        },
        required: ["changes"],
      },
      handler: (body) => post("/beneficiaries/bulk_project_moves", body),
    },

    {
      name: "makerble_get_contacts_move_progress",
      description:
        "Check a move started with makerble_move_contacts_through_projects that is running in the background " +
        "(more than 50 Contacts). Only the user who started it can see it. " +
        "Returns { id, status, total_count, processed_count, changed_count, skip_counts, background, summary }: " +
        "status is 'pending', 'running', 'completed' or 'failed'; processed_count of total_count Contacts have been " +
        "reached so far; summary is the finished message once it has finished. Wait a few seconds between calls. " +
        "Send include_results: true, once it has finished, to be told what happened to each Contact (only for a move " +
        "started with beneficiary_ids).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The id makerble_move_contacts_through_projects returned" },
          include_results: { type: "boolean", description: "Optional. true adds results: [{ beneficiary_id, outcome, reason }]" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => get(`/beneficiaries/bulk_project_moves/${id}`, p),
    },

    {
      name: "makerble_label_contacts",
      description:
        "Add or remove a label on many Contacts (Beneficiaries) at once, or change their Type, as Add or remove " +
        "does on the Manage Contacts page for the Contacts ticked there. label_kind says which: " +
        "'group' for Groups (Contact Groups, e.g. \"Girls' football\"); 'flag' for Flags (Contact Flags, e.g. " +
        "\"Safeguarding concern\"); 'audience' for Audiences (Contact Roles, e.g. Volunteers); 'skill_required' " +
        "for what a Contact needs a specialist in (Specialisms (Skills), e.g. Eating disorders; API: Skills " +
        "Required); 'type' for the Contact Type (Person, " +
        "Organisation, Object, Animal). Each change is made as on one Contact's own screen. " +
        "\nFor group, flag, audience and skill_required: add_ids are labels to give every chosen Contact and " +
        "remove_ids labels to take off every one; give at least one, and never the same id in both. Find the ids " +
        "with makerble_list_groups, makerble_list_flags, makerble_list_audiences or makerble_list_specialisms. A Contact " +
        "who already has a label being added, or lacks one being removed, is left as they are. Audiences being " +
        "added start on start_date (default today); removing an Audience ends it today rather than deleting it. " +
        "\nFor type: beneficiary_type_id is the Type to change every chosen Contact to (makerble_list_contact_types). " +
        "Bio fields that only show for one Type stay saved but are hidden. " +
        "\nChoose the Contacts in one of two ways: beneficiary_ids (at most 500), or everyone matching filter_data " +
        "(the Manage Contacts filters, e.g. { project_ids: ['572'] }) minus excluded_ids; project_id is a shortcut " +
        "for 'Contacts in this Project'. With neither, every Contact you can see in the organisation is chosen, so " +
        "be specific. " +
        "\nWorkflow to put named Contacts in a Group: (1) makerble_list_groups to find the Group's id; " +
        "(2) makerble_list_contacts to find the Contacts' ids; (3) call this tool with label_kind 'group'. " +
        "\nSkip rules (counted in skip_counts): headline_only (you only have Headline Only Access); not_allowed " +
        "(Groups and Type: you may not edit the Contact); raised_by_someone_else (only the person who raised a Flag " +
        "may remove it); not_allowed_to_end (you may not end that Audience); not_allowed_to_remove (only " +
        "Organisation Editors may remove a specialist need). A skipped Contact is left unchanged. For skill_required, " +
        "needs are added as importance 'essential' unless you pass 'desirable', and only needs added by hand are " +
        "added or removed: a need a Contact has from a form answer (see makerble_link_specialism_to_answers) stays. " +
        "\nUp to 50 Contacts change straight away and the reply has status 'completed' and the counts. More than 50 " +
        "run in the background: the reply has status 'pending' and an id; call makerble_get_bulk_action_progress " +
        "with that id until status is 'completed' or 'failed'. " +
        "Returns { id, status, total_count, processed_count, changed_count, skip_counts, background, summary }. " +
        "Errors: 404 for an organisation you aren't in; 422 for nothing to change, an id that isn't one of the " +
        "organisation's labels you may use, a bad start_date, more than 500 beneficiary_ids, or a missing " +
        "charity_id when you belong to several organisations.",
      inputSchema: {
        type: "object",
        properties: {
          label_kind: {
            type: "string",
            enum: ["group", "flag", "audience", "skill_required", "type"],
            description: "Which kind of label: 'group' (Groups), 'flag' (Flags), 'audience' (Audiences), 'skill_required' (what Contacts need a specialist in) or 'type' (Contact Type)",
          },
          charity_id: {
            type: "number",
            description: "The organisation whose Contacts to change. Optional if you belong to only one organisation.",
          },
          add_ids: {
            type: "array",
            items: { type: "number" },
            description: "Labels to give every chosen Contact, e.g. Group ids from makerble_list_groups",
          },
          remove_ids: {
            type: "array",
            items: { type: "number" },
            description: "Labels to take off every chosen Contact",
          },
          importance: {
            type: "string",
            enum: ["essential", "desirable"],
            description: "label_kind 'skill_required' only: how much the Contacts need the Specialisms being added. Default essential.",
          },
          start_date: {
            type: "string",
            description: "label_kind 'audience' only: when the Audiences being added start, e.g. '2026-11-01'. Default today.",
          },
          beneficiary_type_id: {
            type: "number",
            description: "label_kind 'type' only: the Contact Type to change every chosen Contact to",
          },
          beneficiary_ids: {
            type: "array",
            items: { type: "number" },
            description: "Contact (Beneficiary) IDs to change, at most 500. Leave out to use filter_data instead.",
          },
          filter_data: {
            type: "object",
            description: "Manage Contacts filters choosing the Contacts, e.g. { project_ids: ['572'] }. Used when beneficiary_ids is left out.",
          },
          project_id: {
            type: "number",
            description: "Shortcut for filter_data: choose the Contacts in this Project",
          },
          excluded_ids: {
            type: "array",
            items: { type: "number" },
            description: "Contact IDs matching the filters to leave out",
          },
        },
        required: ["label_kind"],
      },
      handler: ({ label_kind, ...body }) => {
        const paths = {
          group: "/beneficiaries/bulk_groups",
          flag: "/beneficiaries/bulk_flags",
          audience: "/beneficiaries/bulk_audiences",
          skill_required: "/beneficiaries/bulk_required_skills",
          type: "/beneficiaries/bulk_type",
        };
        if (!paths[label_kind]) {
          throw new McpError(ErrorCode.InvalidParams, `Unknown label_kind '${label_kind}'. Use one of: ${Object.keys(paths).join(", ")}.`);
        }
        return post(paths[label_kind], body);
      },
    },

    {
      name: "makerble_list_groups",
      description:
        "List an organisation's Groups (Contact Groups): the labels Contacts (Beneficiaries) are sorted into, e.g. " +
        "\"Girls' football\". These are the Groups the Edit Contact page offers. Use an id with " +
        "makerble_label_contacts (label_kind 'group'). Any member of the organisation can list them. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, title, created_at, updated_at }] }, by title.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/groups", p),
    },

    {
      name: "makerble_list_flags",
      description:
        "List the Flags (Contact Flags) you may raise on Contacts (Beneficiaries) in an organisation, e.g. " +
        "\"Safeguarding concern\". A Flag restricted to Teams is listed only if you are in one of them. Use an id " +
        "with makerble_label_contacts (label_kind 'flag'). " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, name, color, created_at, updated_at }] }, by name.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/flags", p),
    },

    {
      name: "makerble_create_flag",
      description:
        "Create a Flag (Contact Flag), e.g. \"Safeguarding concern\", that colleagues can raise on Contacts (Beneficiaries) in an " +
        "organisation. Call makerble_list_flags first and reuse one that fits. Only an Organisation Admin can create one, and " +
        "only while the organisation has Contact Flags turned on (otherwise 403). Everyone in the organisation can use it " +
        "unless you give restricted_team_ids (ids from makerble_list_teams): then only members of those Teams can, so you " +
        "won't see it in makerble_list_flags unless you are in one. It isn't on any Contact until you raise it with " +
        "makerble_label_contacts (label_kind 'flag'). Invalid details return 422 with errors. " +
        "Returns the Flag: id, name, color, restricted_team_ids, created_at and updated_at.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          name: { type: "string" },
          color: { type: "string", description: "Hex colour, e.g. '#C2185B'" },
          restricted_team_ids: { type: "array", items: { type: "number" }, description: "Only these Teams of the organisation may use the Flag. Leave out for everyone" },
        },
        required: ["name", "color"],
      },
      handler: (body) => post("/flags", body),
    },

    {
      name: "makerble_list_labels",
      description:
        "List the Labels (Story Labels) of your organisations. Organisations use Labels to code Stories and survey " +
        "responses by theme for qualitative analysis, e.g. \"Housing\" or \"Improved confidence\". These are the Labels " +
        "the Label popup on a Story offers. Use an id with makerble_label_story or makerble_list_label_stories. " +
        "Check here before makerble_create_label so you don't create a duplicate. " +
        "privacy is who may open the Label's page: 'only_charity_colleagues' or 'everyone'. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, name, color, charity_id, user_id, privacy, " +
        "created_at, updated_at }] }, by name.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Only this organisation's Labels. Leave out for all your organisations." },
          search: { type: "string", description: "Part of a Label's name, case-insensitive" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/labels", p),
    },

    {
      name: "makerble_create_label",
      description:
        "Create a Label (Story Label) for one of your organisations, to code Stories and survey responses by theme. " +
        "Workflow for setting up a coding frame: (1) makerble_list_labels to see what exists; (2) this tool for each " +
        "missing theme; (3) makerble_label_story to apply them. " +
        "Returns the Label { id, name, color, charity_id, user_id, privacy, created_at, updated_at }. " +
        "Errors: 403 for an organisation you aren't in; 422 for a blank name, a name over 255 characters, a colour " +
        "that isn't #rrggbb or an unknown privacy.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation (Charity) that owns the Label" },
          name: { type: "string", description: "The theme, e.g. \"Housing\"" },
          color: { type: "string", description: "Hex colour such as #36ac9a. Default #3595d5." },
          privacy: {
            type: "string",
            enum: ["only_charity_colleagues", "everyone"],
            description: "Who may open the Label's page. Default only_charity_colleagues.",
          },
        },
        required: ["charity_id", "name"],
      },
      handler: (p) => post("/labels", p),
    },

    {
      name: "makerble_update_label",
      description:
        "Rename a Label (Story Label), change its colour or privacy, or move it to another of your organisations. " +
        "Only the fields you send change. Returns the Label as makerble_create_label does. " +
        "Errors: 404 for a Label that isn't one of your organisations'; 403 for moving it to an organisation you " +
        "aren't in; 422 for invalid values.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Label, from makerble_list_labels" },
          name: { type: "string" },
          color: { type: "string", description: "Hex colour such as #36ac9a" },
          privacy: { type: "string", enum: ["only_charity_colleagues", "everyone"] },
          charity_id: { type: "number", description: "Move the Label to this organisation" },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/labels/${id}`, body),
    },

    {
      name: "makerble_label_story",
      description:
        "Add Labels (Story Labels) to a Story or survey response, or take them off. Use it to code a Story by theme " +
        "after reading it with makerble_get_story; find Label ids with makerble_list_labels. Adding a Label the Story " +
        "already has, or removing one it hasn't got, changes nothing. You can only label Stories you can see and use " +
        "your own organisations' Labels. " +
        "Returns { story_id, label_ids }: the Labels of your organisations now on the Story. " +
        "Errors: 404 for a Story you can't see or a Label that isn't one of your organisations'.",
      inputSchema: {
        type: "object",
        properties: {
          story_id: { type: "number", description: "The Story (or survey response)" },
          add_label_ids: { type: "array", items: { type: "number" }, description: "Labels to add" },
          remove_label_ids: { type: "array", items: { type: "number" }, description: "Labels to take off" },
        },
        required: ["story_id"],
      },
      handler: async ({ story_id, add_label_ids = [], remove_label_ids = [] }) => {
        if (!add_label_ids.length && !remove_label_ids.length) {
          throw new McpError(ErrorCode.InvalidParams, "Give add_label_ids or remove_label_ids.");
        }
        const path = `/stories/${story_id}/labels`;
        let result;
        for (const label_id of add_label_ids) result = await post(path, { label_id });
        for (const label_id of remove_label_ids) result = await del(path, { label_id });
        return { story_id: result.story_id, label_ids: result.label_ids };
      },
    },

    {
      name: "makerble_list_label_stories",
      description:
        "List the Stories and survey responses with a Label (Story Label) that you can see, newest first: the Label " +
        "page's Find labelled stories, as ids and dates only. Read one with makerble_get_story. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, actual_created_at, created_at, labelled_at }] }. " +
        "Errors: 404 for a Label that isn't one of your organisations'.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Label, from makerble_list_labels" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
        },
        required: ["id"],
      },
      handler: ({ id, ...params }) => get(`/labels/${id}/stories`, params),
    },

    {
      name: "makerble_search_stories",
      description:
        "Search the text of Stories (case notes, survey responses and other records) and their written answers to " +
        "Survey questions, and get back a short snippet of each match. Use it to find a quote or an example as evidence, " +
        "e.g. for a funder report, instead of reading Stories one by one. Search by query (keywords or a phrase; it matches " +
        "word forms, so \"confident\" also finds \"confidence\"), by label_ids (Labels, also called Story Labels, are the " +
        "organisation's own coding of what a Story shows, e.g. \"Found work\"; they find Stories that don't use your " +
        "keyword), or by outcome_id (Stories carrying any Label linked to that Outcome). Give at least one of the three; " +
        "combine them to narrow. Optionally limit to projects, a date range or one Survey (story_category_id). " +
        "With a query, results are ordered by relevance; without one, newest first. Contacts' names in snippets are " +
        "replaced with \"[name]\". " +
        "Workflow: (1) makerble_list_story_label_counts to see which Labels are used in the projects and dates you care " +
        "about; (2) this tool with those label_ids, adding a query to narrow; (3) makerble_get_story for the full Story. " +
        "Returns { page, page_size, page_count, total_count, total_count_capped, ignored_label_ids, data: [{ story_id, " +
        "story_category, project, created_at, labels, snippet }] }. total_count stops at 1000 (total_count_capped is then " +
        "true): narrow the search. Label ids from another organisation are ignored and listed in ignored_label_ids. " +
        "Errors: 422 when none of query, label_ids or outcome_id is given, or a date isn't YYYY-MM-DD.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords or a phrase to search for" },
          label_ids: { type: "array", items: { type: "number" }, description: "Only Stories carrying any of these Labels" },
          outcome_id: { type: "number", description: "Only Stories carrying a Label linked to this Outcome (from makerble_list_outcomes)" },
          project_ids: { type: "array", items: { type: "number" }, description: "Only these projects. Leave out for every project you can see." },
          story_category_id: { type: "number", description: "Only Stories of this Survey (Story Category)" },
          start_date: { type: "string", description: "Earliest Story date, YYYY-MM-DD" },
          end_date: { type: "string", description: "Latest Story date, YYYY-MM-DD" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 25" },
        },
      },
      handler: (p) => get("/stories/search", p),
    },

    {
      name: "makerble_list_story_label_counts",
      description:
        "List the Labels (Story Labels) carried by the Stories in some projects and dates, with how many Stories carry " +
        "each and the Outcomes each Label is linked to. Labels no Story there carries are left out. Use it before " +
        "makerble_search_stories to choose label_ids, or to see how often each theme was recorded. " +
        "Returns { data: [{ id, name, stories_in_scope, outcomes: [{ id, title }] }] }, by name.",
      inputSchema: {
        type: "object",
        properties: {
          project_ids: { type: "array", items: { type: "number" }, description: "Only these projects. Leave out for every project you can see." },
          start_date: { type: "string", description: "Earliest Story date, YYYY-MM-DD" },
          end_date: { type: "string", description: "Latest Story date, YYYY-MM-DD" },
        },
      },
      handler: (p) => get("/stories/search_labels", p),
    },

    {
      name: "makerble_list_specialisms",
      description:
        "List an organisation's Specialisms (Skills), e.g. \"Eating disorders\". Colleagues (Users) have Specialisms, " +
        "and Contacts (Beneficiaries) need a specialist in some of them (Skills Required), so Makerble can suggest the " +
        "right colleague for a Contact. Use an id with makerble_label_contacts (label_kind 'skill_required') to record " +
        "what Contacts need, with makerble_set_colleague_specialisms for what a colleague specialises in, or with " +
        "makerble_link_specialism_to_answers. Each one lists linked_answers: the Contact form answers that make a " +
        "Contact need it automatically. Any member of the organisation can list them. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, name, created_at, updated_at, " +
        "linked_answers: [{ ratio_set_id, sub_ratio_ids, importance }] }] }, by name.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/skills", p),
    },

    {
      name: "makerble_create_specialism",
      description:
        "Create a Specialism (called a skill in the API), e.g. \"Eating disorders\", for an organisation. Call " +
        "makerble_list_specialisms first and reuse one that fits. Only an Organisation Admin can create one (others get " +
        "403). Then give it to colleagues with makerble_set_colleague_specialisms, record which Contacts need it with " +
        "makerble_label_contacts (label_kind 'skill_required'), or link it to Contact form answers with " +
        "makerble_link_specialism_to_answers. Invalid details return 422 with errors. " +
        "Returns the Specialism: id, name, linked_answers (empty at first), created_at and updated_at.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          name: { type: "string" },
        },
        required: ["name"],
      },
      handler: (body) => post("/skills", body),
    },

    {
      name: "makerble_set_colleague_specialisms",
      description:
        "Read or change a colleague's (User's) Specialisms (Skills) in one organisation, as the Specialisms box on " +
        "their profile does. A colleague in several organisations has separate Specialisms in each. Pass add_skill_ids " +
        "and/or remove_skill_ids to change them (ids from makerble_list_specialisms; another organisation's are " +
        "ignored); pass neither to just read them. Any member of the organisation can read them; only the colleague " +
        "themselves, a Team Leader of one of their Teams in that organisation, or an Organisation Editor can change " +
        "them. The organisation must have Specialisms turned on. " +
        "Workflow to record that a colleague specialises in something: (1) makerble_list_specialisms for its id; " +
        "(2) makerble_list_users for the colleague's id; (3) this tool with add_skill_ids. " +
        "Returns { user_id, charity_id, can_change, data: [{ id, name }] } after any change. " +
        "Errors: 403 if you may not change them; 404 for an organisation you aren't in, a colleague who isn't in it, " +
        "or Specialisms turned off.",
      inputSchema: {
        type: "object",
        properties: {
          user_id: { type: "number", description: "The colleague's User ID" },
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          add_skill_ids: { type: "array", items: { type: "number" }, description: "Specialisms to add" },
          remove_skill_ids: { type: "array", items: { type: "number" }, description: "Specialisms to remove" },
        },
        required: ["user_id"],
      },
      handler: async ({ user_id, charity_id, add_skill_ids, remove_skill_ids }) => {
        const path = `/users/${user_id}/specialisms`;
        let result;
        if (add_skill_ids?.length) result = await post(path, { charity_id, skill_ids: add_skill_ids });
        if (remove_skill_ids?.length) result = await del(path, { charity_id, skill_ids: remove_skill_ids });
        return result ?? get(path, { charity_id });
      },
    },

    {
      name: "makerble_link_specialism_to_answers",
      description:
        "Link a Specialism (Skill) to answers in the organisation's Contact forms, or unlink them, as \"Contacts who " +
        "need this specialism\" on the Specialism's edit page does. Every Contact (Beneficiary) whose form records a " +
        "linked answer then needs a specialist in it, Essential or Desirable as you say, and stops needing it when the " +
        "answer changes, so staff don't have to record each Contact's needs by hand. Example: link \"Eating " +
        "disorders\" to \"Presenting issue = Anorexia\". A question is a dropdown (Ratio Set) on one of the " +
        "organisation's Contact forms (Beneficiary Categories) and its answers are Sub Ratios. " +
        "Workflow: (1) makerble_list_specialisms for the Specialism's id; (2) find the question's ratio_set_id among " +
        "the Contact form fields, and its answers' ids (sub_ratio_ids); (3) call this tool. To unlink, pass " +
        "unlink: true with the sub_ratio_ids. Linking an answer that is already linked changes its importance. " +
        "Contacts are updated in the background, which can take a few minutes for a large organisation; the user " +
        "gets a Makerble notification when it's done. Only Organisation Editors can do this. " +
        "Returns { id, name, linked_answers: [{ ratio_set_id, sub_ratio_ids, importance }] }. " +
        "Errors: 403 if you aren't an Organisation Editor; 404 for another organisation's Specialism; 422 for a " +
        "question that isn't on the organisation's Contact forms, no answers, or a bad importance.",
      inputSchema: {
        type: "object",
        properties: {
          skill_id: { type: "number", description: "The Specialism (Skill)" },
          ratio_set_id: { type: "number", description: "The dropdown question on a Contact form, e.g. Presenting issue. Needed to link." },
          sub_ratio_ids: { type: "array", items: { type: "number" }, description: "Its answers to link or unlink, e.g. Anorexia" },
          importance: { type: "string", enum: ["essential", "desirable"], description: "How much Contacts matched this way need it. Default essential." },
          unlink: { type: "boolean", description: "true to unlink the sub_ratio_ids instead of linking them" },
        },
        required: ["skill_id", "sub_ratio_ids"],
      },
      handler: ({ skill_id, ratio_set_id, sub_ratio_ids, importance, unlink }) => {
        const path = `/skills/${skill_id}/linked_answers`;
        if (unlink) return del(path, { sub_ratio_ids });
        return post(path, { ratio_set_id, sub_ratio_ids, importance });
      },
    },

    {
      name: "makerble_list_saved_filters",
      description:
        "List the Saved Filters (FilterHistory) for Contacts (Beneficiaries), Events and Cases that you can see: your " +
        "own, the ones colleagues have shared, and the ones shared with a team you belong to. A contacts filter can be " +
        "a preset view on one or more Custom Tables (custom_list_view_ids): it is listed under each of them in the " +
        "Table menu on Manage Contacts, and opens with that table's columns. custom_list_view_id and " +
        "custom_list_view_name are its first table (the name is null when you can't see it). visibility is only_me, colleagues or " +
        "specific_teams (then team_ids lists the teams). These are the filters on a project's Workflow > Saved filters tab. " +
        "project_ids are the projects named in a filter's criteria; it can be added to a project's toolbar only for " +
        "one of those, and only when can_add_shortcut is true. To add one, call makerble_get_saved_filter for its " +
        "views and projects, then makerble_add_saved_filter_shortcut. " +
        "can_edit is true when you can change or delete it with makerble_save_filter or makerble_delete_saved_filter. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, name, type, organisation_id, shared, " +
        "visibility, team_ids, custom_list_view_ids, custom_list_view_id, custom_list_view_name, project_ids, can_add_shortcut, can_edit, " +
        "who_can_edit, editor_ids, created_at, updated_at }] }, by name. With type projects it lists saved Project " +
        "Filters instead: the filters a Workspace assembler (Project Automation) uses to choose its Projects.",
      inputSchema: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["contacts", "events", "cases", "projects"],
            description: "Only Saved Filters of this kind. Without it, contacts, events and cases filters are listed; pass projects for saved Project Filters.",
          },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/saved_filters", p),
    },

    {
      name: "makerble_get_saved_filter",
      description:
        "Get one Saved Filter (FilterHistory) with what you need to add it to a project's toolbar: shortcut_views, " +
        "the views of its app a shortcut can open (e.g. Contacts > Overview, Events > Calendar, or one of your Custom " +
        "tables), each { key, label, group }, and shortcut_projects, the projects you may add it to, each { id, name }. " +
        "shortcut_projects is empty when can_add_shortcut is false. Pass a key and a project id to " +
        "makerble_add_saved_filter_shortcut. Also returns criteria, the filter settings in the shape the page's " +
        "filters send them; read it before changing them with makerble_save_filter. For a contacts filter, " +
        "custom_list_view_ids are the Custom Tables it is a preset view on.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Saved Filter's id, from makerble_list_saved_filters." },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/saved_filters/${id}`),
    },

    {
      name: "makerble_add_saved_filter_shortcut",
      description:
        "Add a Saved Filter to a project's toolbar (Workflow) as a shortcut, as the Saved Filter's Add to workflow " +
        "button does. Clicking the shortcut opens the chosen view with the filter applied. The shortcut goes first on " +
        "the toolbar. Steps: 1) makerble_list_saved_filters to find the filter; 2) makerble_get_saved_filter for its " +
        "shortcut_views and shortcut_projects; 3) this tool with one of each. You must be an Organisation Admin or an " +
        "Editor of the project. Colleagues who can't see the Saved Filter don't see its shortcut. " +
        "Returns { id, name, project_id, saved_filter_id, view_key, created_at, updated_at }.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Saved Filter's id." },
          project_id: { type: "number", description: "One of the Saved Filter's shortcut_projects." },
          view_key: { type: "string", description: "One of the Saved Filter's shortcut_views keys, e.g. contacts_overview." },
          name: { type: "string", description: "The shortcut's label on the toolbar. Defaults to the Saved Filter's name." },
        },
        required: ["id", "project_id", "view_key"],
      },
      handler: ({ id, ...body }) => post(`/saved_filters/${id}/shortcuts`, body),
    },

    {
      name: "makerble_save_filter",
      description:
        "Save a set of filter criteria for Contacts (Beneficiaries), Events or Cases as a Saved Filter (FilterHistory), " +
        "as the Save the filter button on those pages does, or change one. People can then apply it in one click from " +
        "the page's Saved Filters list, or add it to a project's toolbar with makerble_add_saved_filter_shortcut. " +
        "Without id it creates a filter: name and type are required, and organisation_id too if you belong to more " +
        "than one organisation (charity). With id it changes only the fields you send; type and organisation_id can't " +
        "change, and you need can_edit (makerble_list_saved_filters). " +
        "criteria are the page's filter settings, e.g. for cases { project_ids: [\"42\"], owner_ids: [\"7\"], " +
        "date_created_from: \"01/01/2026 - 31/03/2026\", close_cases: false }. Copy the shape from an existing " +
        "filter's criteria (makerble_get_saved_filter); sending criteria replaces them all. Items later deleted are " +
        "ignored when the filter is applied. " +
        "By default only you can use it (visibility only_me) and only you can edit it. visibility colleagues lets " +
        "everyone in the organisation use it; specific_teams lets the teams in team_ids use it (Organisation Admins " +
        "may pick any of the organisation's teams, everyone else only teams they belong to; find teams with " +
        "makerble_list_teams). For a contacts filter, custom_list_view_ids makes it a preset view on those Custom Tables " +
        "(makerble_list_custom_tables): it is listed under each in the Table menu on Manage Contacts. Each must be a " +
        "table you can see; [] removes every table you can see. Tables a colleague linked that you can't see are " +
        "always kept. custom_list_view_id is the older single-table form (null for none); custom_list_view_ids wins " +
        "if both are sent. Colleagues who can't see a table get the default columns. Everyone in editor_ids must be in the " +
        "filter's organisation. Returns the Saved Filter as makerble_get_saved_filter does; if something is wrong, the " +
        "error lists every problem. " +
        "type projects saves a Project Filter, which a Workspace assembler (Project Automation) uses to pick the " +
        "Projects it sets up. Its criteria can name only the organisation's Project Categories, Dropdown (Ratio Set) " +
        "answers and Custom Fields, from makerble_list_project_filter_fields: { project_category_ids: [\"3\"], " +
        "sub_ratio_ids: [\"41\"], custom_field_value_hash: { \"9\": \"Lottery\" } }. A Project matches when it is in " +
        "one of the Project Categories, has every answer listed, and matches each Custom Field (text to find, " +
        "{ min, max } for a number, { from, to } for a date).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "A Saved Filter to change. Leave out to create one." },
          name: { type: "string", description: "What people see in the Saved Filters list." },
          type: { type: "string", enum: ["contacts", "events", "cases", "projects"], description: "What it filters. Creating only." },
          organisation_id: { type: "number", description: "The organisation (charity) it belongs to. Creating only; needed if you are in several." },
          criteria: { type: "object", description: "The filter settings, in the shape the page's filters send them." },
          shared: { type: "boolean", description: "Older form of visibility: true is colleagues, false is only_me. visibility wins if both are sent." },
          visibility: {
            type: "string",
            enum: ["only_me", "colleagues", "specific_teams"],
            description: "Who can see and use it. specific_teams needs team_ids.",
          },
          team_ids: { type: "array", items: { type: "number" }, description: "The teams that can use it, when visibility is specific_teams. At least one." },
          custom_list_view_ids: {
            type: "array",
            items: { type: "number" },
            description: "Contacts filters only: the Custom Tables (CustomListView) it is a preset view on. Replaces the tables you can see.",
          },
          custom_list_view_id: {
            type: ["number", "null"],
            description: "Older form of custom_list_view_ids: a single Custom Table, or null for none.",
          },
          who_can_edit: {
            type: "string",
            enum: ["individuals", "organisation_admins"],
            description: "individuals: the people in editor_ids. organisation_admins: the organisation's Organisation Admins. The owner can always edit it.",
          },
          editor_ids: { type: "array", items: { type: "number" }, description: "User ids who can edit it, when who_can_edit is individuals. Defaults to you." },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/saved_filters/${id}`, body) : post("/saved_filters", body)),
    },

    {
      name: "makerble_list_project_filter_fields",
      description:
        "List what a saved Project Filter in one organisation (charity) can name: its Project Categories, and the " +
        "Dropdown questions (Ratio Sets, with their answers) and other Custom Fields asked on them, as the Filter " +
        "Projects panel on the Projects page offers them. Use the ids in makerble_save_filter with type projects, for " +
        "example to make the filter a Workspace assembler (Project Automation) needs: project_category_ids, " +
        "sub_ratio_ids (answer ids) and custom_field_value_hash (keyed by Custom Field id). " +
        "Returns { organisation_id, project_categories: [{ id, name }], ratio_sets: [{ id, name, answers: [{ id, name }] }], " +
        "custom_fields: [{ id, name, data_type }] }.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The organisation (charity). Needed only if you are in several." },
        },
      },
      handler: (p) => get("/project_filter_fields", p),
    },

    {
      name: "makerble_delete_saved_filter",
      description:
        "Delete a Saved Filter (FilterHistory) for Contacts, Events or Cases, and any shortcuts to it on project " +
        "toolbars, as Delete in its edit popup does. You need can_edit (makerble_list_saved_filters). Returns nothing " +
        "on success.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Saved Filter's id, from makerble_list_saved_filters." },
        },
        required: ["id"],
      },
      handler: ({ id }) => del(`/saved_filters/${id}`),
    },

    {
      name: "makerble_get_bulk_action_progress",
      description:
        "Check a change to many Contacts that is running in the background (more than 50 Contacts), e.g. one " +
        "started with makerble_label_contacts. Only the user who started it can see it. " +
        "Returns { id, action_name, status, total_count, processed_count, changed_count, skip_counts, background, " +
        "summary }: status is 'pending', 'running', 'completed' or 'failed'; processed_count of total_count Contacts " +
        "have been reached so far; summary is the finished message once it has finished. Wait a few seconds " +
        "between calls.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The id the bulk change returned" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/beneficiaries/bulk_actions/${id}`),
    },

    {
      name: "makerble_get_contact",
      description:
        "Get a single Contact (Beneficiary) by ID, including all custom fields. " +
        "Each custom field has field_class and field_id, which name the field itself for makerble_update_contact_bio_fields. " +
        "Opening a Contact this way is recorded in its Access Log (the audit trail of who viewed it), " +
        "under your name and marked as via MCP, so use makerble_list_contacts when you only need to find or scan Contacts. " +
        "Field Visibility (Settings → Field Visibility) can hide a field from you: such a custom field comes back with restricted: true and value: null, and a hidden built-in field (dob, mobile, email, address) comes back null and is named in restricted_fields. Restricted means you may not see the answer, not that it is blank; never guess it or ask the user to reveal it. " +
        "weekly_availability is the Contact's Weekly availability: the most recently saved answer to any Weekly availability field on their Contact Forms, " +
        "as times ([{day, from, to}], in the organisation's timezone) with source_form_id (the Contact Form it came from), source_field_id and answered_at, " +
        "or null if they have none. Use it to suggest appointment times. When Field Visibility hides that field from you, times is null and restricted is true. " +
        "required_skills is what the Contact needs a specialist in (Specialisms, API: Skills Required): [{id, skill_id, name, importance: 'essential'|'desirable', " +
        "source: 'manual' (added by hand) | 'form_answer' (from an answer in their Contact form; goes when the answer changes)}]. One Specialism can appear twice, once from each source.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/beneficiaries/${id}`),
    },

    {
      name: "makerble_update_contact_bio_fields",
      description:
        "Change a Contact's (Beneficiary's) answers to Bio fields: the fields on their Contact Forms (Beneficiary Categories), " +
        "such as School, Gender or Date of birth. Use it to correct or fill in a few answers without re-sending the whole Contact. " +
        "Each field is { field_class, field_id, value }: " +
        "field_class \"CustomField\" (a text, number, date, time or telephone field) with the field's id and a string value; " +
        "\"RatioSet\" (a Dropdown) with the Dropdown's id and value as an array of answer (SubRatio) ids, [] to clear it; " +
        "or \"BeneficiaryColumn\" with field_id \"date_of_birth\" (YYYY-MM-DD) or \"address\" and a string value. " +
        "Dates may be YYYY-MM-DD and times HH:MM (24-hour). A blank string clears an answer, except on a mandatory field. " +
        "Workflow: 1) makerble_get_contact: each of its custom_fields has field_class and field_id, which are exactly " +
        "what this tool takes (its id is the field's place on a form, not the field: don't send that); " +
        "for a field the Contact hasn't answered yet, makerble_list_contact_bio_form_fields gives the field id; " +
        "2) makerble_list_answer_choices (ratio_set_ids: the Dropdown's field_id) for Dropdown answer ids; " +
        "3) call this tool with up to 50 fields. " +
        "Every field is checked before anything is saved, so one refused field leaves the Contact unchanged. A field is refused when: " +
        "you can't edit the Contact (Charity Editors, and Project Editors or Changemakers on one of its projects as the organisation allows); " +
        "Field Visibility hides it from you; it isn't on any of the Contact's own forms; it is a file, signature, weekly availability " +
        "or extended table field, or an email the organisation messages Contacts through (change those on the Contact's Edit Bio page); " +
        "a mandatory field is left empty; or a Dropdown answer isn't one of its choices. " +
        "Returns {data: [{field_class, field_id, value}]}, value being what the field now shows (Dropdown answers joined with ', '), " +
        "or {errors: [...]} explaining what was refused.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Contact (Beneficiary) ID." },
          fields: {
            type: "array",
            minItems: 1,
            maxItems: 50,
            description: "The answers to change.",
            items: {
              type: "object",
              properties: {
                field_class: { type: "string", enum: ["CustomField", "RatioSet", "BeneficiaryColumn"] },
                field_id: {
                  type: ["number", "string"],
                  description: "The CustomField or RatioSet (Dropdown) id, or \"date_of_birth\" / \"address\" for a BeneficiaryColumn.",
                },
                value: {
                  type: ["string", "array"],
                  items: { type: "number" },
                  description: "A string, or for a Dropdown an array of answer (SubRatio) ids.",
                },
              },
              required: ["field_class", "field_id", "value"],
            },
          },
        },
        required: ["id", "fields"],
      },
      handler: ({ id, fields }) => patch(`/beneficiaries/${id}/bio_fields`, { fields }),
    },

    // ── Versions (audit trail) ─────────────────────────────────────────────────
    {
      name: "makerble_list_versions",
      description:
        "List the Versions (audit trail) of one record: every time it was created or edited, " +
        "who did it and when, newest first. Use this to answer 'who changed this Contact or Story, and when?'. " +
        "record_type is \"Contact\" (a Contact, API: Beneficiary; find its ID with makerble_list_contacts) or " +
        "\"Story\" (a Story or Survey Response; find its ID with makerble_list_stories). " +
        "A Story is named \"[story ID] <survey> in <project> by <user> on <date happened>\". " +
        "Only Charity Editors (any Contact or Story in the organisation) and Project Editors (Contacts in their projects, and " +
        "Stories in their projects that they may read: a Story shared only with specific individuals is hidden unless they are one) " +
        "can see Versions; anything else returns not-found. A deleted record's Versions stay listed, with record.deleted true. " +
        "Returns {page, page_size, page_count, total_count, record: {record_type, record_id, charity_id, name, deleted}, " +
        "data: [{id, event, action (Created/Edited/Destroyed), user_id, user_name (\"System\" for background jobs such as CSV imports), created_at}]}. " +
        "One Save can write several Versions a fraction of a second apart. " +
        "To compare Versions side by side (the Version History page), pass include_fields: true: each Version then also has " +
        "fields: [{key, label, value, state, changed}], one per field of the record, where value is the field's display value, " +
        "state is \"value\", \"blank\" (the field existed but was empty), \"absent\" (the field didn't exist yet or had been " +
        "removed, e.g. a survey question taken off the survey) or \"restricted\" (Field Visibility hides it from you; value is null), " +
        "and changed is true when the value differs from the Version saved just before. " +
        "To see what the record looked like in a Version, call makerble_get_version with its id.",
      inputSchema: {
        type: "object",
        properties: {
          record_type: {
            type: "string",
            enum: ["Contact", "Story"],
            description: "\"Contact\" (Beneficiary) or \"Story\" (a Story or Survey Response).",
          },
          record_id: { type: "number", description: "The Contact (Beneficiary) ID or the Story ID." },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200." },
          last_sync_datetime: { type: "string", description: "Only Versions created after this ISO 8601 datetime." },
          include_fields: {
            type: "boolean",
            description: "Add each Version's labelled fields, compared with the Version before (see description). Default false.",
          },
        },
        required: ["record_type", "record_id"],
      },
      handler: (p) => get("/versions", p),
    },

    {
      name: "makerble_list_access_logs",
      description:
        "List the Access Logs (audit trail of views) of one record: who opened it, when, and how many times, newest first. " +
        "Use this to answer 'who has looked at this Contact, and when?'. Changes are in makerble_list_versions instead. " +
        "Views by the same colleague less than 30 minutes apart are one entry with a view_count. " +
        "Entries older than the organisation's retention period (3 to 12 months, set on Organisation Preferences) are rolled up into " +
        "one entry per colleague per month with monthly_summary: true, first_viewed_at and last_viewed_at spanning that month. " +
        "source is \"web\" (opened in Makerble), \"api\" (fetched through the API) or \"mcp\" (fetched through this MCP server, " +
        "for example by makerble_get_contact). record_type is \"Contact\" (find its ID with makerble_list_contacts) or " +
        "\"Story\" (a Story or Survey Response; find its ID with makerble_list_stories). " +
        "Same permissions as makerble_list_versions; anything else returns not-found. " +
        "Returns {page, page_size, page_count, total_count, record: {record_type, record_id, charity_id, name, deleted}, " +
        "data: [{id, action (\"Viewed ×N\"), view_count, source, user_id, user_name, first_viewed_at, last_viewed_at, monthly_summary}]}.",
      inputSchema: {
        type: "object",
        properties: {
          record_type: {
            type: "string",
            enum: ["Contact", "Story"],
            description: "\"Contact\" (Beneficiary) or \"Story\" (a Story or Survey Response).",
          },
          record_id: { type: "number", description: "The Contact (Beneficiary) ID or the Story ID." },
          from: { type: "string", description: "Only entries on or after this date (YYYY-MM-DD)." },
          to: { type: "string", description: "Only entries on or before this date (YYYY-MM-DD)." },
          user_id: { type: "number", description: "Only this colleague's views (a user ID from makerble_list_users)." },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200." },
          last_synced_datetime: { type: "string", description: "Only entries last viewed after this ISO 8601 datetime." },
        },
        required: ["record_type", "record_id"],
      },
      handler: (p) => get("/access_logs", p),
    },

    {
      name: "makerble_list_audit_trail",
      description:
        "List an organisation's Audit Trail: the latest changes (Versions: Created, Edited, Destroyed) and views " +
        "(Access Logs: Viewed) across all its Contacts (Beneficiaries) and Stories (including Survey Responses), newest first. " +
        "Use this to answer organisation-wide questions such as 'what has Jane done this week?', 'who has viewed or changed " +
        "records today?' or 'which Contacts were deleted recently?'. For one record's full history use makerble_list_versions " +
        "(changes) or makerble_list_access_logs (views, including older monthly summaries) instead. " +
        "Views by the same colleague less than 30 minutes apart are one entry with a view_count. Only views within the " +
        "organisation's retention period are listed here; older ones are monthly summaries on makerble_list_access_logs. " +
        "Get the organisation (charity) ID from makerble_get_organisation and colleague IDs from makerble_list_users. " +
        "Only Charity Editors (everything in the organisation) and Project Editors (Contacts and Stories in their projects) " +
        "can see it; anything else returns not-found. " +
        "Returns {page, page_size, page_count, total_count, data: [{entry_type (\"version\" or \"access_log\"), id, " +
        "action (\"Created\", \"Edited\", \"Destroyed\" or \"Viewed\"), record_type (\"Contact\" or \"Story\"), " +
        "record_id, record_name, occurred_at, user_id, who, view_count, source}]}. " +
        "For an entry_type \"version\" entry, id is a Version ID for makerble_get_version. source is \"web\", \"api\" or " +
        "\"mcp\" for views, null for changes.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation (Charity) ID." },
          actions: {
            type: "string",
            description:
              "Comma-separated types of action to include, from created, edited, destroyed, viewed. Default: all of them.",
          },
          user_id: { type: "number", description: "Only this colleague's actions (a user ID from makerble_list_users)." },
          record_type: {
            type: "string",
            enum: ["Contact", "Story"],
            description: "Only Contacts, or only Stories (including Survey Responses).",
          },
          record_id: { type: "number", description: "Only this record (needs record_type)." },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200." },
          last_synced_datetime: { type: "string", description: "Only entries after this ISO 8601 datetime." },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/audit_trail", p),
    },

    {
      name: "makerble_get_version",
      description:
        "Get one Version (audit-trail entry) by ID, including full_object: a complete snapshot of every field " +
        "of the record as it was saved at that moment (not just the fields that changed). " +
        "For a Story, full_object is {schema_version, story (the Story's own fields), privacy_settings, contact_ids, " +
        "outcome_ids, label_ids, media, answers: [{kind, field_id, label, contact_id, sub_ratio_id, sub_ratio_label, value}]}, " +
        "so a survey question keeps the label it had then. " +
        "Also returns fields: [{key, label, value, state, changed}], the record's fields labelled as the Version History page " +
        "shows them: state is \"value\", \"blank\", \"absent\" (not a field of the record at that time) or \"restricted\", " +
        "and changed is true when the value differs from the Version saved just before this one. " +
        "Use fields to see what changed; use full_object for the raw snapshot. " +
        "For a Contact, fields Field Visibility hides from you are null in full_object and named in restricted_fields. " +
        "Get Version IDs from makerble_list_versions. Same permissions as makerble_list_versions.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Version ID." } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/versions/${id}`),
    },

    {
      name: "makerble_create_contact",
      description:
        "Create a new Contact (Beneficiary). Required: name, owner_id. " +
        "Call makerble_list_contact_bio_form_fields first to get custom field IDs. " +
        "Call makerble_list_contact_types to get beneficiary_type_id (1=Person, 2=Object, 3=Organisation, 4=Animal). " +
        "Setting a field Field Visibility hides from you is refused with 422 and errors naming the field: leave it out and tell the user someone who can see it must fill it in. " +
        "A Weekly availability field (type weekly_availability) takes a list of days and times: [{\"day\": \"monday\", \"from\": \"15:30\", \"to\": \"18:00\"}], days monday to sunday, times HH:MM in 15-minute steps in the organisation's timezone, To after From. Overlapping times on a day are joined when saved. An answer it can't read is refused with 422 and errors saying why.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          owner_id: { type: "number" },
          date_of_birth: { type: "string", description: "Format: DD-MM-YYYY" },
          address: { type: "string" },
          latitude: { type: "string" },
          longitude: { type: "string" },
          beneficiary_type_id: { type: "number", default: 1 },
          project_ids: { type: "array", items: { type: "number" } },
          beneficiary_category_ids: { type: "array", items: { type: "number" } },
          custom_fields: {
            type: "object",
            description: "Dictionary of custom_field_id (string key) to value. A weekly_availability field's value is a list of {day, from, to}.",
          },
        },
        required: ["name", "owner_id"],
      },
      handler: ({ name, owner_id, date_of_birth, address, latitude, longitude,
        beneficiary_type_id = 1, project_ids, beneficiary_category_ids, custom_fields }) =>
        post("/beneficiaries", {
          beneficiary: {
            name, owner_id, beneficiary_type_id,
            ...(date_of_birth ? { date_of_birth } : {}),
            ...(address  ? { address }  : {}),
            ...(latitude ? { latitude } : {}),
            ...(longitude ? { longitude } : {}),
          },
          ...(project_ids              ? { project_ids }              : {}),
          ...(beneficiary_category_ids ? { beneficiary_category_ids } : {}),
          ...(custom_fields            ? { custom_fields }            : {}),
        }),
    },

    {
      name: "makerble_get_contact_impact_box",
      description:
        "Get the Progress Trackers (Impact Box) data — aggregated metric progress per Contact.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/beneficiaries/impact_box_data", p),
    },

    {
      name: "makerble_get_contact_summary",
      description:
        "Get the AI summary (made by SummaryMaker) of one Contact (Beneficiary): three sections, " +
        "'Who', 'Progress' and 'Watch for', written from the Contact's bio and the Stories (Survey Responses / Updates) " +
        "that the signed-in user is allowed to see. Use it for a quick picture of a Contact before a session or meeting. " +
        "Every sentence lists its sources: bio=true if it came from the bio, and story_ids for the Stories it came from " +
        "(fetch one with makerble_get_story to check the detail). " +
        "\nstatus: 'ready' = the summary is current; 'stale' = an older summary is returned and new_story_count Stories " +
        "have been added since; 'pending' = SummaryMaker is writing it (summary may be null or the previous version), " +
        "so wait about 10 seconds and call again; 'failed' = it could not be made, call again with update=true; " +
        "'empty' = there is nothing to summarise yet. " +
        "\nSet update=true to make a fresh summary (like the 'Update summary' button), e.g. when status is 'stale'. " +
        "Only works for organisations that have turned on SummaryMaker in their preferences (403 otherwise).",
      inputSchema: {
        type: "object",
        properties: {
          contact_id: { type: "number", description: "Contact (Beneficiary) ID" },
          update: {
            type: "boolean",
            description: "true to regenerate the summary from the latest bio and Stories",
            default: false,
          },
        },
        required: ["contact_id"],
      },
      handler: ({ contact_id, update }) =>
        update
          ? post(`/beneficiaries/${contact_id}/summary`, {})
          : get(`/beneficiaries/${contact_id}/summary`),
    },

    // ── Contact Bio Forms (Beneficiary Categories) ────────────────────────────
    {
      name: "makerble_list_contact_bio_forms",
      description:
        "List all Contact Bio Forms (Beneficiary Categories) — the schemas defining fields for creating Contacts.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/beneficiary_categories", p),
    },

    {
      name: "makerble_get_contact_bio_form",
      description: "Get a single Contact Bio Form (Beneficiary Category) by ID.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/beneficiary_categories/${id}`),
    },

    {
      name: "makerble_list_contact_bio_form_fields",
      description:
        "List custom field definitions for Contact Bio Forms. " +
        "Filter by beneficiary_category_ids. Use field IDs when creating a contact. " +
        "field_data_type says what kind of answer a field takes. A Weekly availability field (type weekly_availability) takes a list of days and times: [{\"day\": \"monday\", \"from\": \"15:30\", \"to\": \"18:00\"}], days monday to sunday, times HH:MM in 15-minute steps in the organisation's timezone, To after From. Overlapping times on a day are joined when saved.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          beneficiary_category_ids: { type: "array", items: { type: "number" } },
        },
      },
      handler: ({ beneficiary_category_ids, ...p }) =>
        get("/custom_fields", { ...p, ...(beneficiary_category_ids ? { beneficiary_category_ids } : {}) }),
    },

    {
      name: "makerble_list_contact_types",
      description:
        "List the four Contact Types: Person (1), Object (2), Organisation (3), Animal (4). " +
        "Use the ID as beneficiary_type_id when creating a contact.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/beneficiary_types"),
    },

    // ── Stories ───────────────────────────────────────────────────────────────
    {
      name: "makerble_list_stories",
      description:
        "List all Stories visible to the authenticated user. " +
        "Returns up to 200 Stories per page; page through larger sets with page. " +
        "Timestamps: actual_created_at=Date Posted, created_at=Date Happened, updated_at=Date Edited.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200. Above 200 returns an error." },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/stories", p),
    },

    {
      name: "makerble_get_story",
      description:
        "Get a single Story by ID with full detail — custom fields, beneficiary tags, case links, " +
        "indicator responses, change values, and verdict scores. " +
        "Opening a Story this way is recorded in its Access Log (the audit trail of who viewed it), " +
        "under your name and marked as via MCP, so use makerble_list_stories when you only need to find or scan Stories.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/stories/${id}`),
    },

    {
      name: "makerble_get_story_survey_responses",
      description:
        "Get Stories with full named survey response data — indicator names, change names, custom field values. " +
        "Ideal for reporting. Filter by story_category_id, project_ids, start_date, end_date.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          story_category_id: { type: "number" },
          project_ids: { type: "array", items: { type: "number" } },
          start_date: { type: "string", description: "YYYY-MM-DD" },
          end_date: { type: "string", description: "YYYY-MM-DD" },
        },
      },
      handler: ({ project_ids, ...p }) =>
        get("/stories/story_category_response", { ...p, ...(project_ids ? { project_ids } : {}) }),
    },

    // ── Media Gallery ─────────────────────────────────────────────────────────
    {
      name: "makerble_list_media",
      description:
        "List the files in the Media Gallery: every photo, video, audio file and document attached to " +
        "Stories (Survey Responses / Updates) and to Contacts' bios (Beneficiary profiles) in one organisation " +
        "(Charity). Only files from Stories and Contacts the user is already allowed to view are returned. " +
        "Use it to find photos for a newsletter, social post, funder update or Impact Report, or to see what " +
        "files exist for a Contact or Story. Requires charity_id: read it from a Project in " +
        "makerble_list_projects (each Project belongs to one organisation). Filters combine with AND: kind (photo, video, " +
        "audio, document), search (matches the start of words in the file name, Story title, Contact name and " +
        "caption), source (stories, contacts or both) and sort (newest or oldest by upload date). " +
        "Returns {page, page_size, page_count, total_count, kind_counts, data}; each item has kind, file_name, " +
        "content_type, file_size, caption, source_type (story or contact), source_id (Story id or Contact id, " +
        "for makerble_get_story / makerble_get_contact), source_title, project_id, project_name, uploaded_at " +
        "and thumbnail_url (photos only). kind_counts gives the number of files of each kind for the same " +
        "filters, ignoring kind. Story and Contact filters combine with AND, as on a Progress Board.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Organisation (Charity) id" },
          kind: { type: "string", enum: ["photo", "video", "audio", "document"] },
          search: { type: "string", description: "Words to match in file name, Story title, Contact name or caption" },
          source: {
            type: "array",
            items: { type: "string", enum: ["stories", "contacts"] },
            description: "Which files to include: Story files, Contact bio files, or both (default both)",
          },
          sort: { type: "string", enum: ["newest", "oldest"], description: "Default newest" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, maximum 200" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only files indexed or changed after this time" },
          story_filters: {
            type: "object",
            description:
              "Timeline (Story) Filters, as on the homepage. Keys (arrays of ids unless noted): project_ids, " +
              "story_category_ids (Surveys), bundle_ids (Albums), beneficiary_ids (Contacts tagged in the Story), " +
              "label_ids, outcome_ids, change_ids (Engagement), indicator_ids, user_ids (Authors), charity_ids, " +
              "created_at_from (Date Happened range, \"YYYY/MM/DD - YYYY/MM/DD\"). Story files must match them. " +
              "Contact bio files: project_ids matches the Contact's Project memberships; any other key means the " +
              "Contact must appear in at least one matching Story.",
            additionalProperties: true,
          },
          contact_filters: {
            type: "object",
            description:
              "Contact Filters, as on Manage Contacts. Common keys (arrays of ids): project_ids, group_ids, " +
              "beneficiary_types (Contact types: 1 Person, 2 Object, 3 Organisation, 4 Animal), " +
              "beneficiary_state_ids, created_by_ids, bundle_ids. Contact bio files must match them, and Story " +
              "files must involve at least one matching Contact.",
            additionalProperties: true,
          },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/media_items", p),
    },

    {
      name: "makerble_get_media",
      description:
        "Get one file from the Media Gallery by its id (from makerble_list_media), with a download link. " +
        "Use it when the user wants to download, open or share a specific photo, video, audio file or document " +
        "attached to a Story (Survey Response / Update) or a Contact's bio (Beneficiary profile). Permissions are " +
        "checked again: the user must still be able to view the Story or Contact. Returns the same fields as " +
        "makerble_list_media plus field_name (where the file sits: \"Profile picture\", \"<field> (file field)\", " +
        "\"Story attachment\" or \"Contact attachment\"), download_url (a signed link that downloads the file) and " +
        "download_url_expires_in (seconds, usually 300). The link expires quickly: call this tool again for a fresh " +
        "one rather than storing it.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "Media item id from makerble_list_media" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/media_items/${id}`),
    },

    {
      name: "makerble_create_story",
      description:
        "Create a new Story (Survey Response / Update). " +
        "Supports zero, one, or multiple contacts: beneficiary_ids [] records a project-level update about no Contact. " +
        "For stories linked to Cases, include case_ids (single contact only). " +
        "Manual Headcount (numbers without naming Contacts, e.g. '12 people came'): story_changes [{change_id, number}] " +
        "for how many took part in an activity, story_indicator_anonymous for how many gave each Metric answer. " +
        "\nWorkflow: (1) makerble_get_survey → see fields/indicators/outcome_ids. " +
        "(2) makerble_list_answer_choices with ratio_set_ids → get sub_ratio_ids for scale questions. " +
        "(3) Submit here. " +
        "\nRules: story_group='change_created', story_format='old'. " +
        "date_happened=YYYY-MM-DD (the activity date). " +
        "Binary indicators: binray_indicator_value='on' if ticked, omit the record if not. " +
        "Activity changes: only in story_changes, NOT story_change_beneficiaries.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          story_category_id: { type: "number" },
          text: { type: "string", description: "Narrative text. Supports Markdown." },
          date_happened: { type: "string", description: "Activity date YYYY-MM-DD" },
          beneficiary_ids: { type: "array", items: { type: "number" } },
          case_ids: { type: "array", items: { type: "number" } },
          story_privacy: {
            type: "string",
            enum: ["only_charity_colleagues", "public", "specific_individuals_only"],
            default: "only_charity_colleagues",
          },
          story_changes: {
            type: "array",
            description: "Manual Headcount per activity (Change): how many people took part, [{change_id, number}]. " +
              "Works with or without beneficiary_ids.",
            items: {
              type: "object",
              properties: {
                change_id: { type: "number" },
                number: { type: "number" },
              },
            },
          },
          story_change_beneficiaries: {
            type: "array",
            description: "Per-contact participation records (Participation Changes only): [{change_id, beneficiary_id}]",
            items: {
              type: "object",
              properties: {
                change_id: { type: "number" },
                beneficiary_id: { type: "number" },
              },
            },
          },
          story_indicator_beneficiaries: {
            type: "array",
            description:
              "Per-contact indicator responses. Each: {indicator_id, indicator_type, outcome_id, beneficiary_id, " +
              "sub_ratio_id (scale), binray_indicator_value='on' (binary), number (value)}",
            items: {
              type: "object",
              properties: {
                indicator_id: { type: "number" },
                indicator_type: { type: "string", enum: ["scale", "binary", "value"] },
                outcome_id: { type: "number" },
                beneficiary_id: { type: "number" },
                sub_ratio_id: { type: "number" },
                binray_indicator_value: { type: "string", enum: ["on"] },
                number: { type: "number" },
              },
            },
          },
          story_indicator_anonymous: {
            type: "array",
            description:
              "Manual Headcount per Metric (Indicator) answer, without naming Contacts. Each: {indicator_id, " +
              "indicator_type, number (how many people), sub_ratio_id (scale: the answer they gave), value (value: the value they gave)}",
            items: {
              type: "object",
              properties: {
                indicator_id: { type: "number" },
                indicator_type: { type: "string", enum: ["scale", "binary", "value"] },
                number: { type: "number" },
                sub_ratio_id: { type: "number" },
                value: { type: "number" },
              },
              required: ["indicator_id", "indicator_type", "number"],
            },
          },
          custom_fields: {
            type: "object",
            description: "Survey field values: {custom_field_id: value}",
          },
        },
        required: ["project_id", "story_category_id"],
      },
      handler: ({ project_id, story_category_id, text, date_happened, beneficiary_ids,
        case_ids, story_privacy = "only_charity_colleagues", story_changes,
        story_change_beneficiaries, story_indicator_beneficiaries, story_indicator_anonymous, custom_fields }) =>
        post("/stories", {
          story: {
            story_group: "change_created",
            story_format: "old",
            display_as: "survey_questions_view",
            project_id,
            story_category_id,
            source_of_story: "api",
            ...(text          ? { text }                      : {}),
            ...(date_happened ? { created_at: date_happened } : {}),
          },
          story_privacy,
          individual_list: [],
          beneficiary_ids:               beneficiary_ids               || [],
          case_ids:                       case_ids                       || [],
          story_changes:                  story_changes                  || [],
          story_change_beneficiaries:     story_change_beneficiaries     || [],
          story_indicator_beneficiaries:  story_indicator_beneficiaries  || [],
          story_indicator_anonymous:      story_indicator_anonymous      || [],
          custom_fields:                  custom_fields                  || {},
        }),
    },

    {
      name: "makerble_create_draft_story",
      description:
        "Save an Answer In Progress (draft Story): a partly completed survey response that a colleague " +
        "reviews, finishes and publishes in Makerble. Use this instead of makerble_create_story when a person " +
        "should check the response before it becomes a published Story, e.g. notes you've summarised from a " +
        "meeting or call. It shows on the organisation's Answers In Progress page. " +
        "\nWorkflow: (1) makerble_list_projects → project_id. (2) makerble_list_surveys or makerble_get_survey → " +
        "story_category_id (the Survey). (3) Optionally makerble_list_contacts → beneficiary_ids to tag. (4) Save here. " +
        "\nReturns draft_story_id. A 403 'Permission denied.' means the signed-in user can't record Stories in that " +
        "Project: they must be a Project editor, reporter or observer, an organisation editor or reporter, or a " +
        "worker or manager of the given Event (event_id must belong to the Project).",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "Project the response belongs to" },
          story_category_id: { type: "number", description: "Survey (Story Category) being answered" },
          text: { type: "string", description: "Narrative text of the response. Supports Markdown." },
          event_id: { type: "number", description: "Optional Event this response is for; must belong to project_id" },
          beneficiary_ids: {
            type: "array",
            items: { type: "number" },
            description: "Contact (Beneficiary) IDs to tag",
          },
          story_privacy: {
            type: "string",
            enum: ["only_charity_colleagues", "public", "specific_individuals_only"],
            default: "only_charity_colleagues",
          },
          custom_fields: {
            type: "object",
            description: "Survey field values: {custom_field_id: value}",
          },
        },
        required: ["project_id", "story_category_id", "text"],
      },
      handler: ({ project_id, story_category_id, text, event_id, beneficiary_ids,
        story_privacy = "only_charity_colleagues", custom_fields }) =>
        post("/draft_stories", {
          story: {
            project_id,
            story_category_id,
            text,
            source_of_story: "api",
            ...(event_id ? { event_id } : {}),
          },
          beneficiaries: beneficiary_ids || [],
          story_privacy,
          ...(custom_fields ? { custom_fields } : {}),
        }),
    },

    // ── Surveys (Story Categories) ─────────────────────────────────────────────
    {
      name: "makerble_list_surveys",
      description: "List all Surveys (Story Categories) visible to the authenticated user.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/story_categories", p),
    },

    {
      name: "makerble_get_survey",
      description:
        "Get a single Survey (Story Category) with full detail: current_fields (ordered questions with " +
        "field_class_name, outcome_id, indicator_type), scale_indicator_choices (choice config per indicator), " +
        "and verdict_data (scoring bands), plus contact_mode: 'one_contact' (About One Contact: each response is " +
        "about one person) or 'several_contacts' (Several Or No Contacts: staff record answers for a group, e.g. " +
        "attendance), which is how the survey is shown when someone tries it on a toolkit page. Always call this " +
        "before creating a story.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/story_categories/${id}`),
    },

    {
      name: "makerble_get_survey_verdict_scores",
      description:
        "Get verdict scoring results for a Survey Campaign — total points per contact per submission, grouped by beneficiary.",
      inputSchema: {
        type: "object",
        properties: {
          story_category_id: { type: "number" },
          project_id: { type: "number" },
          page: { type: "number" },
          per_page: { type: "number" },
        },
        required: ["story_category_id", "project_id"],
      },
      handler: ({ story_category_id, ...p }) =>
        get(`/story_categories/${story_category_id}/verdicts`, p),
    },

    {
      name: "makerble_get_survey_itemised_totals",
      description:
        "Compare one Survey's (Story Category's) results side by side across Projects or Albums (Bundles): its " +
        "Itemised totals. Returns one table per tracker in the Survey, in question order, plus Verdict tables when " +
        "the Survey has Verdicts on, with a row per Project (or per Album, adding up its Projects) that uses the " +
        "Survey and that you may view. Table kinds: activity (Activity change: amount), engagement (Participation " +
        "change: amount), achievement (Achievement tracker / binary indicator: Yes and Not ticked answers with " +
        "percentages), choice (Choice tracker / scale indicator: answers per choice with percentages), numerical " +
        "(Numerical tracker / value indicator: sum and mean average, with unit), verdicts, verdicts_across_intervals " +
        "and change_in_verdicts_across_intervals (per Shared Interval / wave). An answer is one Contact's response " +
        "in one Story. Each table has columns [{key, title}], optional column_groups and unit, and rows " +
        "[{id, name, values, percentages?}] where values line up with columns. Paginated by table." +
        "\nUse it when asked to compare a survey's results between projects or albums. Workflow: (1) makerble_list_surveys " +
        "or makerble_get_survey → story_category_id. (2) Optionally makerble_list_projects or makerble_list_albums → " +
        "project_ids or album_ids; leave both out for every Project you may view that uses the Survey. (3) Call this " +
        "tool, optionally filtered by Date happened, Date posted (YYYY-MM-DD), label_ids, Contact group_ids, and scope " +
        "('earliest' or 'latest' counts only each Contact's earliest or latest response).",
      inputSchema: {
        type: "object",
        properties: {
          story_category_id: { type: "number", description: "The Survey (Story Category) id." },
          project_ids: { type: "array", items: { type: "number" }, description: "Projects to show, a row each. Leave out for all you may view." },
          album_ids: { type: "array", items: { type: "number" }, description: "Albums (Bundles) to show, a row each adding up its Projects. Overrides project_ids." },
          date_happened_from: { type: "string", description: "YYYY-MM-DD: only Stories that happened on or after this date." },
          date_happened_to: { type: "string", description: "YYYY-MM-DD: only Stories that happened on or before this date." },
          date_posted_from: { type: "string", description: "YYYY-MM-DD: only Stories posted on or after this date." },
          date_posted_to: { type: "string", description: "YYYY-MM-DD: only Stories posted on or before this date." },
          label_ids: { type: "array", items: { type: "number" }, description: "Only Stories with one of these Labels." },
          group_ids: { type: "array", items: { type: "number" }, description: "Only answers from Contacts in one of these Contact Groups." },
          scope: { type: "string", enum: ["all", "earliest", "latest"], description: "Which responses from each Contact count (default all)." },
          page: { type: "number" },
          per_page: { type: "number", description: "Tables per page (default 10, max 200)." },
        },
        required: ["story_category_id"],
      },
      handler: ({ story_category_id, ...p }) =>
        get(`/story_categories/${story_category_id}/itemised_totals`, p),
    },

    {
      name: "makerble_list_survey_campaigns",
      description:
        "List all Survey Campaigns (Project Story Categories) — Surveys deployed to specific Projects. " +
        "Each has force_interval ('Force colleagues to select an interval'): when true and the campaign has " +
        "Waves, survey links, stories and automations for it must name a Wave (interval).",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/project_story_categories", p),
    },

    {
      name: "makerble_list_survey_waves",
      description:
        "List the Waves of a Survey Campaign (Project Story Category). A Wave is a named round of a " +
        "longitudinal survey (e.g. Baseline, Midline, Exit). Use this to find the send_survey_wave_id " +
        "to pass to makerble_create_survey_links when the Survey Campaign uses Waves. " +
        "Returns an empty list when it doesn't. Get project_story_category_id from makerble_list_survey_campaigns.",
      inputSchema: {
        type: "object",
        properties: {
          project_story_category_id: { type: "number", description: "The Survey Campaign (Project Story Category) ID" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
        },
        required: ["project_story_category_id"],
      },
      handler: ({ project_story_category_id, ...p }) =>
        get(`/project_story_categories/${project_story_category_id}/survey_waves`, p),
    },

    {
      name: "makerble_update_survey_campaign_settings",
      description:
        "Change a Survey Campaign's (Project Story Category's) settings, as its Settings page does. " +
        "force_interval is 'Force colleagues to select an interval': when true and the campaign has intervals " +
        "(Waves), every story, survey invitation, shared link and automation for it must name an interval. " +
        "New Survey Campaigns start with it on. allow_sign_out_story is the public link: true lets anyone with the " +
        "link answer without signing in, false turns it off. While it is on, the response gives the address as " +
        "public_link. If the campaign requires an interval, add send_survey_wave_id=<id> to its query (ids from " +
        "makerble_list_survey_waves). Only turn it on when the user asks for a public link. Send at least one setting. Needs Project Editor (Project Manager) or Organisation Editor " +
        "access. Get project_story_category_id from makerble_list_survey_campaigns. Returns the updated campaign.",
      inputSchema: {
        type: "object",
        properties: {
          project_story_category_id: { type: "number", description: "The Survey Campaign (Project Story Category) ID" },
          force_interval: { type: "boolean", description: "Force colleagues to select an interval" },
          allow_sign_out_story: { type: "boolean", description: "Let anyone with the public link answer without signing in" },
        },
        required: ["project_story_category_id"],
      },
      handler: ({ project_story_category_id, force_interval, allow_sign_out_story }) =>
        patch(`/project_story_categories/${project_story_category_id}`, { force_interval, allow_sign_out_story }),
    },

    {
      name: "makerble_add_sample_responses",
      description:
        "Add six made-up responses to a Survey Campaign (a Survey used on a Project) that nobody has answered, so the " +
        "user can see what its results will look like. They are labelled as samples, count in totals until they are " +
        "removed, notify nobody, and are removed when the first real response arrives. Refused (422, with the reason) " +
        "once there are real responses, or when the Survey has no questions they can answer. Calling it again while " +
        "there are samples adds no more. Needs Project Editor (Project Manager) or Organisation Editor access. Get " +
        "project_story_category_id from makerble_list_survey_campaigns. Returns {project_story_category_id, sample_responses}.",
      inputSchema: {
        type: "object",
        properties: {
          project_story_category_id: { type: "number", description: "The Survey Campaign (Project Story Category) ID" },
        },
        required: ["project_story_category_id"],
      },
      handler: ({ project_story_category_id }) => post(`/project_story_categories/${project_story_category_id}/sample_responses`, {}),
    },

    {
      name: "makerble_remove_sample_responses",
      description:
        "Remove the sample responses that makerble_add_sample_responses or the Collect responses page added to a Survey " +
        "Campaign. Real responses are never touched. Needs Project Editor (Project Manager) or Organisation Editor " +
        "access. Returns {project_story_category_id, sample_responses: 0}.",
      inputSchema: {
        type: "object",
        properties: {
          project_story_category_id: { type: "number", description: "The Survey Campaign (Project Story Category) ID" },
        },
        required: ["project_story_category_id"],
      },
      handler: ({ project_story_category_id }) => del(`/project_story_categories/${project_story_category_id}/sample_responses`),
    },

    {
      name: "makerble_remove_survey_from_project",
      description:
        "Remove a Survey from a Project: delete its Survey Campaign (Project Story Category), as Remove from project " +
        "does in the Actions menu of a Survey Campaign page. The Survey itself stays in the organisation's library and " +
        "can be added to the Project again; the Progress Board created automatically for that Survey on that Project " +
        "(\"<Survey> on <Project>\") is deleted too.\n" +
        "It is refused (422, with the reason in error) while anything in the Project depends on the campaign: survey " +
        "responses (Stories) recorded with it in that Project, saved draft responses, Events in the Project that use it, " +
        "Survey Invitations sent for it, or it being the Project's default survey. The campaign can then only be " +
        "deactivated, which this tool doesn't do.\n" +
        "Who may do it: a Project Editor (Manager) of the Project or an Organisation Editor (Admin); others get 403.\n" +
        "Workflow: find the campaign with makerble_list_survey_campaigns (project_id and story_category_id identify it), " +
        "confirm with the user which Survey and Project, then call this. Returns {id, project_id, story_category_id, removed}.",
      inputSchema: {
        type: "object",
        properties: {
          project_story_category_id: { type: "number", description: "The Survey Campaign (Project Story Category) ID" },
        },
        required: ["project_story_category_id"],
      },
      handler: ({ project_story_category_id }) => del(`/project_story_categories/${project_story_category_id}`),
    },

    {
      name: "makerble_list_progress_boards",
      description:
        "List the Progress Boards the user sees on the Manage Progress Boards page: boards they made, are a Board Admin " +
        "or Colleague of, or were granted. Each has archived (archived boards are hidden from the board's members until " +
        "reopened), automated_by / automated_by_id (\"Project\" for the boards generated for each Survey on a Project, " +
        "\"<Survey> on <Project>\"), and can_archive / can_delete: whether this user may archive or reopen it (its Board " +
        "Admins and the person who made it) and delete it (Board Admins who are Organisation Editors).\n" +
        "status filters by open, archived or all (the default). Use it to find progress_board_ids for " +
        "makerble_manage_progress_boards.",
      inputSchema: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["open", "archived", "all"], description: "Which boards to list. Default all." },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/progress_boards", p),
    },

    {
      name: "makerble_manage_progress_boards",
      description:
        "Archive, reopen or delete several Progress Boards at once, as the Archive, Reopen and Delete buttons do for the " +
        "boards ticked in the Rows view of the Manage Progress Boards page. Archiving (what users may call closing) hides " +
        "a board until it is reopened, and keeps it archived if its Project is later reopened. Delete is permanent and " +
        "cannot be undone.\n" +
        "Each board is changed only if the user may: archive and reopen need a Board Admin or the board's creator; delete " +
        "needs a Board Admin who is an Organisation Editor. Boards they may not change, or can't see, are skipped and " +
        "listed in skipped with the reason; the rest still change. At most 100 boards at a time.\n" +
        "Workflow: find the boards with makerble_list_progress_boards (can_archive and can_delete say what is allowed), " +
        "show the user the exact boards, and for delete warn that it cannot be undone and wait for them to confirm. " +
        "Returns {action, updated_ids, skipped: [{id, name, reason}], message}.",
      inputSchema: {
        type: "object",
        properties: {
          bulk_action: { type: "string", enum: ["archive", "reopen", "delete"], description: "What to do to the boards." },
          progress_board_ids: {
            type: "array",
            items: { type: "number" },
            minItems: 1,
            maxItems: 100,
            description: "The Progress Boards to change, at most 100.",
          },
        },
        required: ["bulk_action", "progress_board_ids"],
      },
      handler: (body) => post("/progress_boards/bulk_action", body),
    },

    {
      name: "makerble_create_survey_links",
      description:
        "Generate personal survey links (Survey Invitation links / survey tokens) for Contacts (Beneficiaries) " +
        "in a Survey Campaign (Project Story Category). THIS DOES NOT SEND ANYTHING: no email or SMS goes out. " +
        "It returns one URL per Contact, which you can share yourself or open to fill in the survey on the " +
        "Contact's behalf (e.g. during a phone interview). Each response submitted through the link is recorded " +
        "against that Contact. " +
        "\nWorkflow: (1) makerble_list_survey_campaigns → project_story_category_id. " +
        "(2) If you only need an existing link, call makerble_list_survey_links with beneficiary_id first and reuse it. " +
        "(3) If the Survey Campaign uses Waves, makerble_list_survey_waves → send_survey_wave_id. " +
        "(4) Call this tool. " +
        "\nRecipients: beneficiary_ids must be Contacts already in the Survey Campaign's Project. emails can be any " +
        "address: it is matched to an existing Contact of the organisation, or a new Contact is created. " +
        "A Contact created from an email joins the organisation but NOT the Survey Campaign's Project, so to pass " +
        "their id in beneficiary_ids later, first call makerble_add_contacts_to_project (or reuse their existing " +
        "link from makerble_list_survey_links). " +
        "At most 200 beneficiary_ids + emails per call. " +
        "\nlink_expiry: 'use_once' (default) — the link stops working after one response; " +
        "'evergreen' — the link stays active for repeat responses. " +
        "Requires Project Editor or Organisation Editor access. " +
        "Returns send_survey_id and data: [{beneficiary_id, email, survey_token, survey_url, link_expiry, " +
        "is_anonymised, send_survey_wave_id, expired, created_at}]. " +
        "A 422 for refused Contacts lists them in invalid_beneficiary_ids, split into beneficiary_ids_not_in_project " +
        "(in the organisation but not the Project: add them with makerble_add_contacts_to_project, then retry) and " +
        "beneficiary_ids_not_found (not Contacts of the organisation).",
      inputSchema: {
        type: "object",
        properties: {
          project_story_category_id: { type: "number", description: "The Survey Campaign (Project Story Category) ID" },
          beneficiary_ids: { type: "array", items: { type: "number" }, description: "Contact IDs in the Survey Campaign's Project" },
          emails: { type: "array", items: { type: "string" }, description: "Email addresses; matched to or creating Contacts. Nothing is emailed." },
          send_survey_wave_id: {
            type: "number",
            description: "Wave ID from makerble_list_survey_waves. Required when the Survey Campaign has force_interval true and has Waves; otherwise the call is refused with 'Select an interval for this survey.'",
          },
          link_expiry: { type: "string", enum: ["use_once", "evergreen"], default: "use_once" },
          is_anonymised: { type: "boolean", default: false, description: "Record responses anonymously" },
        },
        required: ["project_story_category_id"],
      },
      handler: ({ project_story_category_id, ...body }) =>
        post(`/project_story_categories/${project_story_category_id}/survey_links`, body),
    },

    {
      name: "makerble_list_survey_links",
      description:
        "List existing personal survey links (Survey Invitation links / survey tokens) for a Survey Campaign " +
        "(Project Story Category). Use it to find a Contact's (Beneficiary's) existing link and reuse it instead " +
        "of generating a new one with makerble_create_survey_links. Check `expired`: a 'use_once' link that has " +
        "already been answered is expired and no longer works. " +
        "Also use it to see who has started a survey response but not finished it (the 'Surveys in progress' " +
        "column on the Response Rates tab): `responses_in_progress` lists the unfinished responses the Contact " +
        "saved with Finish Later on that link, newest first, as [{send_survey_wave_id, last_updated_at}]; it is " +
        "empty when there are none. Unfinished responses are kept for 30 days after they were last updated, and " +
        "an unfinished response is not a completed survey. Pass in_progress: true to list only links with one. " +
        "Filter by beneficiary_id and/or send_survey_wave_id. Requires Project Editor or Organisation Editor access. " +
        "Returns {page, page_size, page_count, total_count, data: [{beneficiary_id, email, survey_token, survey_url, " +
        "link_expiry, is_anonymised, send_survey_wave_id, expired, created_at, responses_in_progress}]}.",
      inputSchema: {
        type: "object",
        properties: {
          project_story_category_id: { type: "number", description: "The Survey Campaign (Project Story Category) ID" },
          beneficiary_id: { type: "number", description: "Only this Contact's links" },
          send_survey_wave_id: { type: "number", description: "Only links for this Wave" },
          in_progress: { type: "boolean", description: "true: only links where the Contact has started a response but not finished it" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_sync_datetime: { type: "string", description: "Only links changed after this ISO 8601 time (saving an unfinished response doesn't change the link)" },
        },
        required: ["project_story_category_id"],
      },
      handler: ({ project_story_category_id, ...p }) =>
        get(`/project_story_categories/${project_story_category_id}/survey_links`, p),
    },

    // ── Cases ──────────────────────────────────────────────────────────────────
    {
      name: "makerble_list_cases",
      description:
        "List all Cases. Each Case belongs to one Contact (Beneficiary) and one Project. " +
        "To find Cases by their answers to Case Form questions (custom field definitions), as the " +
        "filters on the Manage Cases page do: call makerble_list_case_filter_fields first for the " +
        "question IDs and each question's filter_format, then pass custom_field_definition_hash. " +
        "A Case must match every question given.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string" },
          custom_field_definition_hash: {
            type: "object",
            description:
              "Answers to filter by, keyed by question ID, in the question's filter_format: " +
              "text → \"theft\" (answer contains it, ignoring case); number_range → {min, max}; " +
              "date_range / time_range / datetime_range → {from, to} (e.g. \"2025-01-31\", \"09:00\", " +
              "\"2025-01-31T14:00\"), both ends included and either optional; choice_ids → [choice IDs]; " +
              "yes_no → [\"yes\"] (ticked) or [\"no\"] (not ticked or unanswered); " +
              "has_files_no_files → [\"has_files\"] or [\"no_files\"]; album_ids → [Album IDs].",
          },
        },
      },
      handler: (p) => get("/cases", p),
    },

    {
      name: "makerble_list_case_filter_fields",
      description:
        "List the Case Form questions (custom field definitions) that Cases can be filtered by: the " +
        "questions on the Case Forms of the organisations whose Cases the user can see, each once, " +
        "alphabetically. Returns each question's id, name, field_type, filter_format and, for select " +
        "questions, its answer choices [{id, name}]. Use the id and filter_format to build " +
        "custom_field_definition_hash for makerble_list_cases.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
        },
      },
      handler: (p) => get("/cases/filter_fields", p),
    },

    {
      name: "makerble_create_case",
      description:
        "Create a new Case for a Contact within a Project. " +
        "Call makerble_list_case_forms first to discover custom field IDs.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          beneficiary_id: { type: "number" },
          title: { type: "string" },
          case_owner_id: { type: "number" },
          case_worker_ids: { type: "array", items: { type: "number" } },
          custom_field_categories_definition: {
            type: "object",
            description: "Case form field values: {field_definition_id: value}",
          },
        },
        required: ["project_id", "beneficiary_id"],
      },
      handler: ({ project_id, beneficiary_id, title, case_owner_id,
        case_worker_ids, custom_field_categories_definition }) =>
        post("/cases", {
          case: { ...(title ? { title } : {}) },
          project_id,
          beneficiary_id,
          ...(case_owner_id                    ? { case_owner_id }                    : {}),
          ...(case_worker_ids                  ? { case_worker_ids }                  : {}),
          ...(custom_field_categories_definition ? { custom_field_categories_definition } : {}),
        }),
    },

    {
      name: "makerble_update_case",
      description:
        "Edit an existing Case, including reassigning it. Changes only what you send, and changes nothing " +
        "if anything sent is wrong. To reassign a Case, send case_owner_id alone; to reassign several, " +
        "find them with makerble_list_cases (each has its owner_id) and call this once for each. " +
        "To close or reopen a Case, use makerble_close_case. Newly assigned colleagues are emailed, so " +
        "check with the user before changing who a Case is assigned to. The Case Owner and the project's and " +
        "organisation's editors can change a Case; a Case Worker who isn't one of those can't. Returns the Case.",
      inputSchema: {
        type: "object",
        properties: {
          case_id: { type: "number", description: "From makerble_list_cases" },
          title: { type: "string" },
          description: { type: "string" },
          case_owner_id: {
            type: "number",
            description: "User ID of the new Case Owner, a colleague in the Case's project or an editor in its organisation (makerble_list_users)",
          },
          case_worker_ids: {
            type: "array",
            items: { type: "number" },
            description: "User IDs of all the Case Workers. This replaces the current ones, so include those who stay.",
          },
          custom_field_categories_definition: {
            type: "object",
            description:
              "Answers to change: {question ID: answer}, where a question ID is a cfcds ID from makerble_list_case_forms. " +
              "Answers left out stay as they are; null removes one. A select question takes the ID of one of its choices.",
          },
        },
        required: ["case_id"],
      },
      handler: ({ case_id, title, description, ...body }) =>
        patch(`/cases/${case_id}`, {
          ...body,
          ...(title !== undefined || description !== undefined ? { case: { title, description } } : {}),
        }),
    },

    {
      name: "makerble_close_case",
      description:
        "Close a Case, or reopen a closed one with reopen: true. Records who did it and when in the Case's " +
        "history, which Workflow Trackers count. There is no field for the outcome of a Case: to record one, " +
        "answer a Case Form question with makerble_update_case first. If the project requires a survey " +
        "before its Cases are closed, the Case stays open and the error names the surveys. Returns the Case.",
      inputSchema: {
        type: "object",
        properties: {
          case_id: { type: "number", description: "From makerble_list_cases" },
          reopen: { type: "boolean", description: "true to reopen a closed Case. Default false." },
        },
        required: ["case_id"],
      },
      handler: ({ case_id, reopen }) => post(`/cases/${case_id}/${reopen ? "reopen" : "close"}`, {}),
    },

    {
      name: "makerble_list_case_forms",
      description:
        "List all Case Forms (Custom Field Categories) — field schemas for creating Cases.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/custom_field_categories", p),
    },

    {
      name: "makerble_create_case_form",
      description:
        "Create a Case Form (Custom Field Category): the questions an organisation answers on each Case, e.g. 'Debt " +
        "advice'. Only for casework; a form that records a person's details is a Contact Form " +
        "(makerble_create_contact_form). First call makerble_list_case_filter_fields and reuse the questions that fit, so " +
        "their answers add up across forms. For a new question answered from a set of choices, look for a List with " +
        "makerble_search_library and pass its list_id: its choices are copied. The user must be an Organisation Admin " +
        "(otherwise 404). Nothing is created unless everything is. If a new question has the same or a near-identical name " +
        "to one the organisation has, or the form's name is taken, you get a 409 error listing the duplicates: reuse them, or " +
        "call again with force: true only if none fits. force doesn't allow a repeated form name. Returns data: the form's id, " +
        "name and fields in order. To open Cases with it, a project also needs Cases turned on in its Project Preferences.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it" },
          name: { type: "string", description: "The form's name, e.g. 'Debt advice'" },
          project_ids: { type: "array", items: { type: "number" }, description: "The projects whose Cases use it. Leave out for every project" },
          questions: {
            type: "array",
            description: "The questions in order, at most 50. Each has exactly one of custom_field_definition_id or new_question",
            items: {
              type: "object",
              properties: {
                custom_field_definition_id: { type: "number", description: "Reuse this question: an id from makerble_list_case_filter_fields" },
                new_question: {
                  type: "object",
                  properties: {
                    name: { type: "string", description: "A short label, e.g. 'Total debt'" },
                    field_type: {
                      type: "string",
                      enum: ["string", "text", "boolean", "integer", "float", "date", "time", "datetime", "ratio_set", "media", "section", "email_address"],
                      description: "string is a short answer, text a long one, ratio_set a choice from a List, media a file, section a heading",
                    },
                    choices: { type: "array", items: { type: "string" }, description: "ratio_set only: at least 2 choices, in order" },
                    list_id: { type: "number", description: "ratio_set only: copy the choices of this List instead" },
                  },
                  required: ["name", "field_type"],
                },
              },
            },
          },
          force: { type: "boolean", description: "True to create new questions even though near-identical ones exist (see the 409 response)" },
        },
        required: ["organisation_id", "name", "questions"],
      },
      handler: (p) => post("/case_forms", p),
    },

    // ── Teams ─────────────────────────────────────────────────────────────────
    {
      name: "makerble_list_teams",
      description:
        "List an Organisation's Teams. A Team groups colleagues (users) across Projects; on screen its people " +
        "are 'Managers' (team leaders) and 'Members'. Returns each Team's id, name, colour, manager_ids and " +
        "member_ids (user IDs), and its project auto-add settings: auto_add_to_projects (true when someone " +
        "who joins the Team is added to projects), auto_add_project_ids, auto_add_filter_ids (saved Projects " +
        "page filters whose matching open projects they're added to) and the project role a new manager " +
        "(auto_add_manager_role) and a new member (auto_add_member_role) gets: 'editor' = Project Manager, " +
        "'reporter' = Changemaker, 'observer' = Analyst. Anyone in the Organisation can see its Teams.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only Teams changed after this ISO 8601 time" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/teams", p),
    },

    {
      name: "makerble_set_team_projects",
      description:
        "Choose which projects a Team automatically adds the people who join it to, and with which project " +
        "role (the 'Automatically add managers and members to projects' toggle on the Create/Edit Team popup). " +
        "Only an Organisation Admin of the Team's Organisation can do this. Send only the fields to change. " +
        "People are added only at the moment they join the Team: this doesn't add the Team's current people " +
        "to anything, and someone later removed from one of the projects isn't added back. People who " +
        "already have a role on a project keep it. Workflow: (1) makerble_list_teams to find the Team; " +
        "(2) makerble_list_projects for project IDs (open projects of the same Organisation only), and/or " +
        "makerble_get_automation_options with kind 'project' for saved_filters (saved Projects page filters " +
        "the user can use); (3) call this with auto_add_to_projects true and the IDs. Roles: 'editor' = " +
        "Project Manager, 'reporter' = Changemaker, 'observer' = Analyst (defaults: managers editor, " +
        "members reporter). Returns the updated Team; an invalid ID or role returns errors by field.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Team ID" },
          auto_add_to_projects: { type: "boolean", description: "Turn adding people to projects on or off" },
          auto_add_project_ids: { type: "array", items: { type: "number" }, description: "Projects to add people to (replaces the list)" },
          auto_add_filter_ids: { type: "array", items: { type: "number" }, description: "Saved project filters whose matching projects people are added to (replaces the list)" },
          auto_add_manager_role: { type: "string", enum: ["editor", "reporter", "observer"], description: "Project role for a new Team manager" },
          auto_add_member_role: { type: "string", enum: ["editor", "reporter", "observer"], description: "Project role for a new Team member" },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/teams/${id}`, body),
    },

    {
      name: "makerble_add_team_members",
      description:
        "Add colleagues (users) to a Team as Members or Managers, as the Create/Edit Team popup and the Teams " +
        "tab of 'Invite a colleague' do. The Team's other people are left as they are, and someone already in " +
        "the Team in that role is skipped. Only an Organisation Admin of the Team's Organisation can do this, and " +
        "everyone added must already be a colleague in the Organisation: find their user IDs with " +
        "makerble_list_users first. When the Team has auto_add_to_projects on (see makerble_list_teams and " +
        "makerble_set_team_projects), the people who join are added in the background to its projects, with " +
        "the Team's project role for a Manager or a Member. Returns the updated Team.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Team ID" },
          user_ids: { type: "array", items: { type: "number" }, description: "Colleagues to add" },
          role: { type: "string", enum: ["member", "manager"], description: "Add them as Members or as Managers" },
        },
        required: ["id", "user_ids", "role"],
      },
      handler: ({ id, ...body }) => post(`/teams/${id}/members`, body),
    },

    // ── Checklists ────────────────────────────────────────────────────────────
    {
      name: "makerble_list_checklists",
      description:
        "List an Organisation's Checklists. A Checklist is an ordered list of actions the Organisation " +
        "expects to be done for each Contact (beneficiary), e.g. 'give them a Role', 'complete the Alpha " +
        "Contact Form', 'invite them to an induction event'. Returns each Checklist's id, name, description " +
        "and actions_count. Organisation editors and reporters, and its Project Managers, see all of them; a " +
        "Project reporter or observer sees only those added to their Projects (the same ones as their Checklist tabs " +
        "on Today › Focus). " +
        "With project_id, lists only the Checklists added to that Project, as its profile page's Checklist panel does; " +
        "with album_id, only those added to that Album's (Bundle's) Projects.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          project_id: { type: "number", description: "Optional: only the Checklists added to this Project of the Organisation" },
          album_id: { type: "number", description: "Optional: only the Checklists added to this Album's (Bundle's) Projects" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/checklists", p),
    },

    {
      name: "makerble_get_checklist",
      description:
        "Get one Checklist by ID: its ordered actions (action_type, title, description and criteria, " +
        "which say what counts as done, due_within_days: the deadline, in days after the Checklist is added " +
        "to a Contact, null for none, and who is responsible: owner_kind, owner_user_id, owner_team_id, " +
        "owner_relationship_side and a readable owner_description, stage_id and video_url, the step's video or null), " +
        "its stages (Participant Journey stages: " +
        "id, name, icon, position and colour, in order), the Projects that offer it with their assignment_mode " +
        "('manual': colleagues may add it to Contacts by hand; 'automatic': every Contact in the Project " +
        "gets it) and how many Contacts have it.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/checklists/${id}`),
    },

    {
      name: "makerble_get_checklist_summary",
      description:
        "Get the Checklist Summary for one Checklist: an oversight table showing, for each project (Workspace) " +
        "you oversee that uses the Checklist, who manages it, its other colleagues, and how far its Contacts have got " +
        "through each step. Use it to answer questions like 'which projects are behind on the Intake checklist?' or " +
        "'who is responsible for the project with the lowest consent-form completion?'. A Checklist is a list of steps " +
        "(actions) an organisation expects to be done for each Contact (Beneficiary), e.g. 'Consent form', 'Enrol'. " +
        "Only Organisation Admins, Team Leaders, Album Editors and Project Editors can use this; others get 403. " +
        "With album_id it covers that Album's (Bundle's) Projects instead, for anyone who can see the Album, as the " +
        "Summary tab of the Checklist panel on the Album's profile page does; a Checklist none of them uses is not found. " +
        "Workflow: 1) find the checklist_id with makerble_list_checklists (or from a Checklist the user names); " +
        "2) call this tool; 3) to rank projects by a step, pass sort 'step_<n>' (n = the step number from the steps list) " +
        "and direction 'asc' to find the furthest behind. " +
        "Returns {checklist_id, checklist_name, sort, direction, steps: [{id, number, action_type, title}], page, page_size, " +
        "page_count, total_count, data: [{project_id, project_name, managed_by: [names of Project Managers], " +
        "workspace_colleagues: [names of reporters and observers], contacts_count (Contacts in the project with this " +
        "Checklist), steps: [{action_id, number, done_count, percent}]}]}. Only Contacts the user may see are counted.",
      inputSchema: {
        type: "object",
        properties: {
          checklist_id: { type: "number", description: "ID of the Checklist to summarise" },
          album_id: { type: "number", description: "Optional: summarise only this Album's (Bundle's) Projects that use the Checklist" },
          sort: {
            type: "string",
            description: "Column to sort projects by: 'project' (default, by name), 'managed_by', 'colleagues', or 'step_<number>' to sort by the share of Contacts who have done that step (1 = first step)",
          },
          direction: { type: "string", enum: ["asc", "desc"], description: "Sort direction; default asc" },
          page: { type: "number", description: "Page number, starting at 1" },
          per_page: { type: "number", description: "Projects per page (default 10, max 200)" },
        },
        required: ["checklist_id"],
      },
      handler: ({ checklist_id, ...p }) => get(`/checklists/${checklist_id}/summary`, p),
    },

    {
      name: "makerble_get_checklist_progress",
      description:
        "See where the Contacts on a Checklist have got to: the pipeline shown in the Progress section of the " +
        "Checklist's profile page. For each action, in order, returns completed_count (Contacts who have done it), " +
        "furthest_count (Contacts for whom it is the furthest action done) and waiting_count (Contacts for whom it " +
        "is the first action not done, so someone who did steps 1 and 3 is waiting on step 2), each with the first " +
        "list_limit (30) Contacts as {beneficiary_id, name}. Also returns contacts_count and complete_count (every " +
        "action done). Only Contacts the user can see are counted. Use it to answer 'who is stuck on which step' or " +
        "'how many have finished intake'. Each Contact in a waiting list also has days_waiting (since the Checklist " +
        "was added or the previous action was done), overdue (the action is past its due date), skipped_a_step (a " +
        "colleague logged starting a later action first) and responsible (who is responsible for that action). Also " +
        "returns overdue_count and complete (the first Contacts with every action done). Pass project_id to count only " +
        "Contacts in one of the Projects the Checklist is added to (see makerble_get_checklist's projects), and " +
        "responsible to count only Contacts whose waiting action a person or Team is responsible for. Pass album_id " +
        "to count only Contacts in an Album's (Bundle's) Projects; project_id must then be one of them.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "Checklist ID" },
          project_id: { type: "number", description: "Optional: only Contacts in this Project, which must be one the Checklist is added to" },
          album_id: { type: "number", description: "Optional: only the Contacts in this Album's (Bundle's) Projects, as the Checklist panel on the Album's profile page counts them" },
          responsible: {
            type: "string",
            description: "Optional: 'me' (the signed-in user, directly or through one of their Teams), 'user:<user id>' " +
              "or 'team:<team id>'. Only Contacts whose waiting action they are responsible for are counted.",
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...params }) => get(`/checklists/${id}/progress`, params),
    },

    {
      name: "makerble_list_checklist_progress_contacts",
      description:
        "List EVERY Contact behind one of a Checklist's progress counts, a page at a time. " +
        "makerble_get_checklist_progress gives the counts but only the first list_limit (30) Contacts of each list; " +
        "use this for the rest, e.g. to name everyone waiting on a step. Choose the list with list: " +
        "'completed', 'furthest' or 'waiting' (the Table's lists for the action action_id: who has done it, for whom it " +
        "is the furthest action done, who is waiting on it), 'board' (the Board column for action_id: those waiting on " +
        "it, longest waiting first) or 'complete' (everyone with every action done; no action_id). Get action ids from " +
        "makerble_get_checklist_progress's actions. Returns {page, page_size, page_count, total_count, data}, each " +
        "Contact {beneficiary_id, name, actions_done}; in the waiting and board lists each also has days_waiting, " +
        "overdue, skipped_a_step and responsible. Takes the same project_id, album_id and responsible filters as " +
        "makerble_get_checklist_progress. Only Contacts the user can see are counted.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "Checklist ID" },
          list: { type: "string", enum: ["completed", "furthest", "waiting", "board", "complete"], description: "Which list" },
          action_id: { type: "number", description: "The action whose list it is. Required for every list but 'complete'" },
          project_id: { type: "number", description: "Optional: only Contacts in this Project, which must be one the Checklist is added to" },
          album_id: { type: "number", description: "Optional: only the Contacts in this Album's (Bundle's) Projects, as the Checklist panel on the Album's profile page counts them" },
          responsible: { type: "string", description: "Optional: 'me', 'user:<user id>' or 'team:<team id>'" },
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Contacts per page (default 10, max 200)" },
        },
        required: ["id", "list"],
      },
      handler: ({ id, ...params }) => get(`/checklists/${id}/progress/contacts`, params),
    },

    {
      name: "makerble_get_checklist_journey",
      description:
        "See a Checklist as its Participant Journey: the Journey view on the Checklist's profile page, which shows " +
        "the steps left to right, grouped into stages (e.g. Sign up → Arrange support → Provide support → Monitor " +
        "progress → Achieve the goal). Returns columns in order: each stage with its stage_id, name, icon and colour, " +
        "and its steps (action_id, number, title, action_type and action_name, which is 'Not set yet' while no action " +
        "type is chosen). A Checklist without stages has one column per step, named 'Step 1', 'Step 2' and so on, with " +
        "a null stage_id. Each step also has done_count (Contacts who have done it) and waiting_count (Contacts for whom " +
        "it is the first step not done), out of contacts_count, counting only Contacts the user can see. Use it to " +
        "describe or present an Organisation's participant journey; for who is waiting where, use " +
        "makerble_get_checklist_progress. To add or change stages, use makerble_update_checklist. With project_id " +
        "(one of the Projects the Checklist is added to), counts only that Project's Contacts, as the Checklist panel " +
        "on the Project's profile page does; with album_id, only the Contacts in that Album's (Bundle's) Projects.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "Checklist ID" },
          project_id: { type: "number", description: "Optional: count only the Contacts in this Project (one the Checklist is added to)" },
          album_id: { type: "number", description: "Optional: only the Contacts in this Album's (Bundle's) Projects, as the Checklist panel on the Album's profile page counts them" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => get(`/checklists/${id}/journey`, p),
    },

    {
      name: "makerble_sketch_checklist",
      description:
        "Draft a participant journey Checklist from what an Organisation has already set up in one of its Projects " +
        "('Sketched from your setup' on the Checklists page). Nothing is saved. Without project_id it picks the running " +
        "Project with the most Contacts (beneficiaries) that has at least two of: an active Signup Page, a Contact Form " +
        "(other than the Organisation's default), a Waiting List or Alumni status, and a Survey (Story Category); with " +
        "project_id it drafts from that Project. The draft uses the five Participant Journey stages, leaving out any " +
        "with nothing found: Sign up (one 'Complete a form' step per Signup Page), Arrange support (the Contact Forms, " +
        "then Waiting List → Enrolled), Provide support (each Survey's first Wave, and 'Invite to an event' for the " +
        "Project's Event Formats), Monitor progress (later Waves) and Achieve the goal (Move to Alumni). Every step " +
        "already says what counts as done. Returns project_id, project_name, name ('<Project> journey'), summary (one " +
        "sentence on what was found) and checklist: {name, stages, actions} in exactly the shape " +
        "makerble_create_checklist takes. All are null when no Project has enough to draft from. Requires someone " +
        "who can create Checklists for the Organisation." +
        "\nWorkflow: (1) makerble_sketch_checklist. (2) Show the user the stages and steps and adjust them as asked " +
        "(rename, remove, add). (3) makerble_create_checklist with charity_id and the checklist's name, stages and actions.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          project_id: { type: "number", description: "Optional: draft from this Project instead of the one Makerble would choose" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/checklists/sketch", p),
    },

    {
      name: "makerble_list_checklist_action_types",
      description:
        "List the actions a Checklist can contain (e.g. add_role 'Add to an audience' = add a Role (Audience), complete_survey 'Complete a " +
        "survey', invite_to_event 'Invite to an event') and, for each, the criteria_keys that say what " +
        "counts as done. Call this before makerble_create_checklist. Criteria values are strings: IDs " +
        "(beneficiary_role_ids, skill_ids, group_ids, flag_ids, beneficiary_category_ids = Contact Forms, " +
        "custom_field_category_ids = Custom Forms for contacts, case_form_ids, label_ids) or pairs: " +
        "relationship_sides '<relationship_category_id>:parent|child', project_states " +
        "'<project_id>:<beneficiary_state_id>', project_event_categories '<project_id>:<event_category_id>', " +
        "survey_waves, one of '<project_story_category_id (Survey Campaign)>:<send_survey_wave_id, or 0 for a " +
        "campaign without Waves>' (that campaign in its Project), 'survey:<story_category_id (Survey)>' (that " +
        "Survey in any Project) or 'shared:<story_category_id>:<send_survey_wave_id of a Shared Wave>' (that " +
        "Shared Interval of the Survey in any Project). With many Projects, prefer a Survey or Shared Interval " +
        "over listing every campaign. The two 'for a relative' types take relatives: [{relationship_side, " +
        "beneficiary_category_ids or survey_waves}], where the side is the relative's own (e.g. the Son). " +
        "Instead of specific values, criteria {any: true} counts any record of the kind ('Any [noun]' on " +
        "the Create Checklist page, named by any_name, e.g. 'Any relationship'). Criteria with nothing " +
        "chosen are 'Not set yet': the action is saved but can't be done until something is chosen. " +
        "Action types with no criteria_keys are done by any record of the kind (e.g. create_task).",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/checklists/action_types"),
    },

    {
      name: "makerble_create_checklist",
      description:
        "Create a Checklist for an Organisation. Requires an Organisation editor or reporter. Each action " +
        "needs an action_type and, unless that type has no criteria_keys, criteria: specific values, or " +
        "{any: true} for any record of the kind (see makerble_list_checklist_action_types). An action " +
        "with no criteria is saved as 'Not set yet' and can't be done until they are set. Actions keep the order given." +
        " Each action may name who is responsible for it (owner_kind); leave it out for nobody in particular." +
        " Each action may have a deadline (due_within_days); leave it out for none." +
        " To map a participant journey, group the actions into stages (Participant Journey stages, each a name and an " +
        "icon): list the stages with a key of your choosing and give each action the stage_key of its stage. Stages keep " +
        "the order given and each stage's actions sit together. An action may leave out action_type to be saved as 'Not " +
        "set yet', e.g. when sketching a journey before deciding how each step is recorded; it can't be done until a type " +
        "is chosen." +
        "\nWorkflow: (1) makerble_list_checklist_action_types. (2) Find IDs with makerble_list_projects, " +
        "makerble_list_surveys, makerble_list_survey_campaigns, makerble_list_survey_waves, " +
        "makerble_list_contact_bio_forms etc., and owners with makerble_get_checklist_owner_options and " +
        "makerble_list_users. (3) makerble_create_checklist. (4) makerble_set_checklist_project to offer " +
        "it in Projects, by hand or automatically.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          name: { type: "string" },
          description: { type: "string" },
          stages: {
            type: "array",
            description: "Optional Participant Journey stages, in order. Actions join one with stage_key",
            items: {
              type: "object",
              properties: {
                key: { type: "string", description: "Any short label unique in this request, e.g. 'signup', named by actions' stage_key" },
                name: { type: "string", description: "e.g. 'Sign up', 'Arrange support'" },
                icon: { type: "string", enum: ["clipboard", "calendar", "people", "chart", "flag", "message", "home", "heart", "school", "book"], description: "The stage's icon (default clipboard)" },
              },
              required: ["key", "name"],
            },
          },
          actions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                action_type: { type: "string", description: "e.g. add_role, complete_survey, create_task. Leave it out for 'Not set yet'" },
                stage_key: { type: "string", description: "Optional: the key of the stage this action belongs to" },
                title: { type: "string", description: "Shown on the Contact profile, e.g. 'Give them a Role'" },
                description: { type: "string" },
                criteria: { type: "object", description: "What counts as done, keyed by the type's criteria_keys, or {any: true} for any record of the kind" },
                due_within_days: {
                  type: "integer",
                  minimum: 0,
                  maximum: 3650,
                  description: "'Due within N days of the checklist being added': the action is due this many days after the " +
                    "Checklist is added to a Contact (0 = the same day). Leave it out for no deadline",
                },
                only_this_project: {
                  type: "boolean",
                  description: "'Only count records in this project': for project_scopable types (surveys, events, labelled stories, cases, " +
                    "project states), count only records made in the Project the Checklist was added to the Contact through",
                },
                allow_manual_completion: {
                  type: "boolean",
                  description: "'Allow colleagues to tick this off by hand with a note' (default false), for offline steps such as a " +
                    "phone call or a paper form. See makerble_mark_contact_checklist_action_done",
                },
                video_url: {
                  type: "string",
                  description: "'Video (optional)': a web link (https://) to a video about this step, e.g. for self-paced training. " +
                    "On the Checklist's page, Watch the journey shows each step as a card with its video: YouTube, Vimeo, Loom and " +
                    "Google Drive links play in the card; other links (SharePoint, Slack) open in a new tab",
                },
                if_earlier_steps_not_done: {
                  type: "string",
                  enum: ["remind", "ask_reason"],
                  description: "'If earlier steps aren't done': what a colleague sees when they start this action for a Contact " +
                    "before the actions above it on the Checklist are done. 'remind' (default) shows a reminder they can dismiss; " +
                    "'ask_reason' ('Warn and ask for a reason to skip') makes them give a reason, which is logged",
                },
                owner_kind: {
                  type: "string",
                  enum: ["none", "adder", "user", "team", "relationship"],
                  description: "Who is responsible for this action (optional, default 'none'). See makerble_get_checklist_owner_options.",
                },
                owner_user_id: { type: "number", description: "For owner_kind 'user': a colleague's User ID (makerble_list_users)" },
                owner_team_id: { type: "number", description: "For owner_kind 'team': one of the Organisation's Team IDs" },
                owner_relationship_side: {
                  type: "string",
                  description: "For owner_kind 'relationship': '<relationship_category_id>:parent|child', the colleague's own side",
                },
              },
              required: ["title"],
            },
          },
        },
        required: ["charity_id", "name"],
      },
      handler: ({ charity_id, ...checklist }) => post("/checklists", { charity_id, checklist }),
    },

    {
      name: "makerble_update_checklist",
      description:
        "Update a Checklist's name, description or actions. Requires an Organisation editor or reporter. " +
        "To change an action send its id with the new fields; to remove one send {id, _destroy: true}; " +
        "actions without an id are added. Get the current actions with makerble_get_checklist first." +
        " Stages (Participant Journey stages) work the same way: send an existing stage's id to rename it, change its " +
        "icon or move it (position), {id, _destroy: true} to remove it, and a new stage with a key. An action joins a " +
        "stage with stage_key: a new stage's key, or an existing stage's id as a string; an empty stage_key takes it out " +
        "of its stage. A stage left without actions is removed.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number" },
          name: { type: "string" },
          description: { type: "string" },
          stages: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number", description: "An existing stage's ID" },
                key: { type: "string", description: "For a new stage: any short label unique in this request, named by actions' stage_key" },
                _destroy: { type: "boolean" },
                name: { type: "string" },
                icon: { type: "string", enum: ["clipboard", "calendar", "people", "chart", "flag", "message", "home", "heart", "school", "book"] },
                position: { type: "number" },
              },
            },
          },
          actions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number" },
                _destroy: { type: "boolean" },
                action_type: { type: "string", description: "Empty for 'Not set yet'" },
                stage_key: { type: "string", description: "A new stage's key, or an existing stage's id as a string; empty for no stage" },
                position: { type: "number" },
                title: { type: "string" },
                description: { type: "string" },
                criteria: { type: "object", description: "What counts as done, keyed by the type's criteria_keys, or {any: true} for any record of the kind" },
                due_within_days: {
                  type: ["integer", "null"],
                  minimum: 0,
                  maximum: 3650,
                  description: "Days after the Checklist is added to a Contact that the action is due; null removes the deadline",
                },
                only_this_project: { type: "boolean", description: "'Only count records in this project' (project_scopable types only)" },
                allow_manual_completion: {
                  type: "boolean",
                  description: "'Allow colleagues to tick this off by hand with a note'. Left as it is when not sent",
                },
                video_url: {
                  type: "string",
                  description: "'Video (optional)': a web link (https://) to a video about this step, shown in Watch the journey. " +
                    "An empty string removes it. Left as it is when not sent",
                },
                if_earlier_steps_not_done: {
                  type: "string",
                  enum: ["remind", "ask_reason"],
                  description: "'If earlier steps aren't done': 'remind' or 'ask_reason' (ask for a reason to skip). Left as it is when not sent",
                },
                owner_kind: {
                  type: "string",
                  enum: ["none", "adder", "user", "team", "relationship"],
                  description: "Who is responsible for this action (optional, default 'none'). See makerble_get_checklist_owner_options.",
                },
                owner_user_id: { type: "number", description: "For owner_kind 'user': a colleague's User ID (makerble_list_users)" },
                owner_team_id: { type: "number", description: "For owner_kind 'team': one of the Organisation's Team IDs" },
                owner_relationship_side: {
                  type: "string",
                  description: "For owner_kind 'relationship': '<relationship_category_id>:parent|child', the colleague's own side",
                },
              },
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...checklist }) => patch(`/checklists/${id}`, { checklist }),
    },

    {
      name: "makerble_set_checklist_project",
      description:
        "Set how a Project offers a Checklist (the Add to Projects popup). mode 'manual': colleagues may " +
        "add it to the Project's Contacts by hand. 'automatic': every Contact now in the Project gets it " +
        "(in the background) and so does every Contact who later joins or is created in it. 'none': stop " +
        "offering it; Contacts who already have it keep it. For an automatic one, on_leave says what happens " +
        "when a Contact leaves the Project, moves to a closed status in it (Alumni or Declined) or is archived: " +
        "'keep' (the default) or 'remove_if_incomplete', which takes it off them unless every action is done. " +
        "A Checklist removed that way keeps the Contact's progress and comes back when they rejoin. You can " +
        "send on_leave on its own to change only that. Requires an Organisation editor or the Project's " +
        "Project Manager. Returns {project_id, assignment_mode, on_leave}.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Checklist ID" },
          project_id: { type: "number" },
          mode: { type: "string", enum: ["none", "manual", "automatic"] },
          on_leave: {
            type: "string",
            enum: ["keep", "remove_if_incomplete"],
            description: "Only for mode 'automatic': what happens when a Contact leaves the Project",
          },
        },
        required: ["id", "project_id"],
      },
      handler: ({ id, project_id, mode, on_leave }) =>
        patch(`/checklists/${id}/projects/${project_id}`, {
          ...(mode !== undefined && { mode }),
          ...(on_leave !== undefined && { on_leave }),
        }),
    },

    {
      name: "makerble_get_contact_checklists",
      description:
        "Get a Contact's (beneficiary's) Checklists, as on the Checklists box of their profile page: for " +
        "each, done_count of actions_count and every action with done true/false. A done action has a " +
        "completion saying when it was done (completed_at: when the record that did it was made, e.g. the " +
        "survey's date), by whom (completed_by_user_id, completed_by_name; null when unknown), how " +
        "(completion_method: detected, or manual when a colleague ticked it off by hand) and with what record (proof_type and proof_id, e.g. Story " +
        "123; proof_deleted true once that record was deleted). A done action stays done. Actions are " +
        "ticked in the background a few seconds after the record is saved, so re-check shortly after " +
        "creating a story or role. Each action has a deadline when its Checklist sets one: due_on (the date, " +
        "the day the Checklist was added to the Contact plus the action's due_within_days; null for none), " +
        "done_late (done after due_on) and overdue (not done and due_on has passed). Use overdue to find " +
        "the steps that need chasing. allow_manual_completion says whether an action can be ticked off by " +
        "hand (makerble_mark_contact_checklist_action_done). Each action also says who is responsible " +
        "for it for this Contact: owner_kind etc., owner_overridden (true when changed for this Contact " +
        "only), owner_description (e.g. 'Safeguarding Team'), responsible_user_ids (only colleagues who " +
        "can see the Contact) and owner_warning when nobody responsible can see them. Use it to see what " +
        "still needs doing for a Contact, and by whom. Only Contacts you can see are returned.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
          page: { type: "number" },
          per_page: { type: "number" },
        },
        required: ["beneficiary_id"],
      },
      handler: ({ beneficiary_id, ...p }) => get(`/beneficiaries/${beneficiary_id}/checklists`, p),
    },

    {
      name: "makerble_get_contact_next_step",
      description:
        "Get what to do next for a Contact (beneficiary), as on the Next step card of their profile: the first " +
        "action not yet done on each of their Checklists, the most pressing first (overdue, then the earliest " +
        "due_on, then by checklist name). data[0] is the next step. Each step gives the checklist " +
        "(checklist_id, checklist_name), its place in it (number of total, e.g. step 4 of 6), the action " +
        "(action_id, action_type, action_name e.g. 'Invite to an event', title, description), its deadline " +
        "(due_on, overdue), if_earlier_steps_not_done ('remind', or 'ask_reason' when a colleague must give a " +
        "reason to skip it) and who is responsible (owner_description, responsible_user_ids). others_count is " +
        "how many other checklists are waiting; all_done is true when every action on the Contact's " +
        "checklists is done. Use it to tell a colleague what to do next for a Contact; to see every action, " +
        "use makerble_get_contact_checklists. Only Contacts you can see are returned.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
        },
        required: ["beneficiary_id"],
      },
      handler: ({ beneficiary_id }) => get(`/beneficiaries/${beneficiary_id}/checklists/next_step`),
    },

    {
      name: "makerble_get_focus",
      description:
        "Get what needs the signed-in user next, as on their Focus page (Today › Focus): one list from every " +
        "source they haven't switched off, most overdue first. Today the only source is Checklist Actions " +
        "(type 'checklist_actions'): for each Contact (beneficiary) and Checklist, the first step not yet done, " +
        "when the user is responsible for it. Each item has id, type, title (the step), contact {id, name}, " +
        "context (e.g. 'Checklist Action · Intake · step 2 of 5', plus who is responsible when it isn't the user), " +
        "url, due_on, due_text (e.g. '15 days overdue', 'Due today', 'No due date'), section ('overdue', 'today', " +
        "'this_week' for the next 7 days, or 'later' for later or undated) and action {label, url, method}. The " +
        "response also gives counts (all, and per type), sections [{key, label, count}], sources [{key, label, " +
        "shown}] and teams (true when the user is in a Team, so scope='teams' is available). Use it to answer " +
        "'what should I do next?' or 'what's overdue for me?'; then use makerble_get_contact_next_step or " +
        "makerble_get_contact_checklists for a Contact's detail. Only Contacts the user can see are included, " +
        "and there is no view of everyone's work: use a Checklist's progress for that.",
      inputSchema: {
        type: "object",
        properties: {
          scope: {
            type: "string",
            enum: ["me", "teams"],
            description: "'me' (default): what the user is responsible for. 'teams': also what their Teams are responsible for.",
          },
          type: { type: "string", description: "Only items of this type, e.g. 'checklist_actions'." },
          section: { type: "string", enum: ["overdue", "today", "this_week", "later"], description: "Only items in this section." },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
        },
      },
      handler: (params) => get("/focus", params),
    },

    {
      name: "makerble_set_focus_sources",
      description:
        "Choose which sources the signed-in user's Focus page (Today › Focus) shows, as its ⚙ 'What Focus shows " +
        "you' panel does. Pass the keys to show; every other source is switched off. Keys come from the sources " +
        "list of makerble_get_focus (today only 'checklist_actions', labelled Checklist Actions). Saved for this " +
        "user only; their email and web notification settings are unchanged. Returns sources [{key, label, shown}].",
      inputSchema: {
        type: "object",
        properties: {
          shown_sources: { type: "array", items: { type: "string" }, description: "The source keys to show; [] for none" },
        },
        required: ["shown_sources"],
      },
      handler: ({ shown_sources }) => patch("/focus/settings", { shown_sources }),
    },

    {
      name: "makerble_get_start_page",
      description:
        "Get the signed-in user's start page: the Today page they land on after signing in and whenever they " +
        "click Home or the Makerble logo, chosen under Personal Settings › Preferences › Start page. Returns " +
        "start_page (the key of their choice; 'newsfeed' when they've never chosen) and options [{key, label, " +
        "description}], the pages they can choose: 'newsfeed' (Newsfeed, formerly My Home, the default), 'focus' " +
        "(Focus, their next steps across Checklists), 'snapshot' (Snapshot, their organisation's headline numbers) " +
        "and 'autopilot' (Autopilot, only offered when Autopilot is on for one of their organisations). Use it " +
        "before makerble_set_start_page to see which pages can be chosen.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/start_page"),
    },

    {
      name: "makerble_set_start_page",
      description:
        "Set the signed-in user's start page, as Personal Settings › Preferences › Start page does: the Today " +
        "page they land on after signing in and when they click Home or the Makerble logo. start_page must be " +
        "the key of one of the options makerble_get_start_page returns ('newsfeed', 'focus', 'snapshot' or " +
        "'autopilot'); a page not offered to this user is refused. Saved for this user only. If Focus is chosen " +
        "but they can neither see nor create a Checklist, Home takes them to Newsfeed with a note saying why. " +
        "Returns start_page and options, as makerble_get_start_page does.",
      inputSchema: {
        type: "object",
        properties: {
          start_page: { type: "string", enum: ["newsfeed", "focus", "snapshot", "autopilot"], description: "The start page's key" },
        },
        required: ["start_page"],
      },
      handler: ({ start_page }) => patch("/start_page", { start_page }),
    },

    {
      name: "makerble_list_training_tours",
      description:
        "List the guided tours a user can take in Makerble, as on Helpdesk › Training materials. kind 'picked' lists " +
        "the Welcome Tours picked for the signed-in user in one organisation (Charity): its default tour and the tour " +
        "of each of their teams there, each with team (null for the organisation-wide tour), stop_count and status " +
        "('not_started', 'started' or 'finished'); organisation_id is required. kind 'all' lists every feature tour " +
        "(short tours introducing one feature), each with stop_count and status 'ready_to_watch', 'started' (begun but " +
        "not finished) or 'completed'; status narrows the list to one of those. Returns the paginated envelope " +
        "{page, page_size, page_count, total_count, data}. Use makerble_start_training_tour to start or restart one.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["picked", "all"], description: "'picked' for Welcome Tours picked for the user, 'all' for every feature tour" },
          organisation_id: { type: "integer", description: "The organisation (Charity) id; required for kind 'picked'" },
          status: { type: "string", enum: ["ready_to_watch", "started", "completed"], description: "kind 'all' only: list only the tours with this status" },
          page: { type: "integer", description: "Page number (default 1)" },
          per_page: { type: "integer", description: "Results per page (default 10, max 200)" },
        },
        required: ["kind"],
      },
      handler: ({ kind, organisation_id, status, page, per_page }) =>
        kind === "picked"
          ? get(`/organisations/${organisation_id}/picked_tours`, { page, per_page })
          : get("/training_tours", { status, page, per_page }),
    },

    {
      name: "makerble_start_training_tour",
      description:
        "Start a guided tour for the signed-in user from its first stop, as the buttons on Helpdesk › Training " +
        "materials do, even one they have finished: it runs in their browser the next time they open a Makerble page. " +
        "kind 'picked' restarts a Welcome Tour picked for them (needs organisation_id; a tour not picked for them is " +
        "refused); kind 'all' starts a feature tour. Get ids from makerble_list_training_tours. Returns {id, status: " +
        "'started', url}, where url is the page the tour's first stop opens (null when it starts on any page).",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["picked", "all"], description: "'picked' for a Welcome Tour, 'all' for a feature tour" },
          id: { type: "integer", description: "The tour's id" },
          organisation_id: { type: "integer", description: "The organisation (Charity) id; required for kind 'picked'" },
        },
        required: ["kind", "id"],
      },
      handler: ({ kind, id, organisation_id }) =>
        kind === "picked"
          ? post(`/organisations/${organisation_id}/picked_tours/${id}/restart`)
          : post(`/training_tours/${id}/start`),
    },

    {
      name: "makerble_get_my_apps_menu",
      description:
        "Get whether the My Apps button shows in the signed-in user's top menu, as chosen under Personal " +
        "Settings › Preferences › Show My Apps in the top menu. Colleagues who joined before the setting existed " +
        "have it on; new colleagues start with it off, since the Project Toolbar and sidebar reach the same pages. " +
        "Returns {offered, shown}: offered is false for Contacts with a login (beneficiaries who sign in) and Survey " +
        "Portal users, who have no My Apps menu. Use it before makerble_set_my_apps_menu.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/my_apps_menu"),
    },

    {
      name: "makerble_set_my_apps_menu",
      description:
        "Show or hide the My Apps button in the signed-in user's top menu, as Personal Settings › Preferences › " +
        "Show My Apps in the top menu does, e.g. when they want a tidier top menu. Saved for this user only; it " +
        "takes effect the next time a page loads in full. Refused for Contacts with a login and Survey Portal " +
        "users, who have no My Apps menu. Returns {offered, shown}, as makerble_get_my_apps_menu does.",
      inputSchema: {
        type: "object",
        properties: {
          shown: { type: "boolean", description: "true to show My Apps in the top menu, false to hide it" },
        },
        required: ["shown"],
      },
      handler: ({ shown }) => patch("/my_apps_menu", { shown }),
    },

    {
      name: "makerble_check_contact_checklist_step",
      description:
        "Before doing a Checklist action for a Contact (beneficiary), check whether its earlier steps on the same " +
        "Checklist are done (the 'soft gate'). Returns gated (true when earlier steps aren't done), missing (each " +
        "{action_id, number, action_type, title, required_first}) and reason_required (true when a missing step is " +
        "set to 'Warn and ask for a reason to skip', shown to colleagues as Required first). Nothing is blocked: " +
        "workflow: (1) call this; (2) if gated, tell the user which steps are missing and suggest doing the first " +
        "one instead; (3) if they still want to go ahead, call makerble_skip_contact_checklist_steps, with a reason " +
        "when reason_required is true; (4) then do the action. Get checklist_id and action_id from " +
        "makerble_get_contact_next_step or makerble_get_contact_checklists.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
          checklist_id: { type: "number" },
          action_id: { type: "number", description: "The Checklist action about to be done" },
        },
        required: ["beneficiary_id", "checklist_id", "action_id"],
      },
      handler: ({ beneficiary_id, checklist_id, action_id }) =>
        get(`/beneficiaries/${beneficiary_id}/checklists/${checklist_id}/actions/${action_id}/gate`),
    },

    {
      name: "makerble_skip_contact_checklist_steps",
      description:
        "Record that a Checklist action is being done for a Contact before its earlier steps are done (going past " +
        "the soft gate found with makerble_check_contact_checklist_step). Saves who, when, which steps were skipped " +
        "and the reason, and puts it on the Contact's timeline as a story. A reason is required when a missing step " +
        "is Required first (reason_required). Needs edit access to the Contact. Returns the skip: " +
        "{id, checklist_action_id, skipped_actions: [{id, title, required_first}], reason, user_id, story_id, created_at}.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
          checklist_id: { type: "number" },
          action_id: { type: "number", description: "The Checklist action being done early" },
          reason: { type: "string", description: "Why it is being done before the earlier steps (max 2000 characters)" },
        },
        required: ["beneficiary_id", "checklist_id", "action_id"],
      },
      handler: ({ beneficiary_id, checklist_id, action_id, reason }) =>
        post(`/beneficiaries/${beneficiary_id}/checklists/${checklist_id}/actions/${action_id}/skips`, { reason }),
    },

    {
      name: "makerble_list_checklist_skips",
      description:
        "List the times colleagues did a Checklist's actions before the earlier steps were done (skipped steps, the " +
        "exceptions shown on the Checklist's Board), newest first: who (user_id, user_name), for which Contact " +
        "(beneficiary_id), which action (checklist_action_id, action_title), which steps were skipped and the reason. " +
        "Only Contacts you can see are included. Use it to spot where a process isn't being followed.",
      inputSchema: {
        type: "object",
        properties: {
          checklist_id: { type: "number" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only skips saved after this (ISO 8601)" },
        },
        required: ["checklist_id"],
      },
      handler: ({ checklist_id, ...p }) => get(`/checklists/${checklist_id}/skips`, p),
    },

    {
      name: "makerble_add_checklist_to_contact",
      description:
        "Add a Checklist to a Contact by hand (Add a Checklist on their profile page). Only Checklists that " +
        "one of the Contact's Projects lets you add are allowed, plus, for an Organisation Admin, one that was " +
        "removed from the Contact while one of their Projects adds it automatically; call with list_available: true to get them " +
        "first (returns [{id, name, projects: [{id, name}]}] and adds nothing). A Checklist is added through " +
        "one of its projects: when it lists more than one, pass the chosen project_id (actions set to 'Only " +
        "count records in this project' then count only that Project's records). Adding one that was removed " +
        "from the Contact earlier (makerble_remove_checklist_from_contact) restores the actions they had done.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
          checklist_id: { type: "number" },
          project_id: { type: "number", description: "The Project to add it through; required when the Checklist lists several projects" },
          list_available: { type: "boolean", description: "Only list the Checklists that can be added" },
        },
        required: ["beneficiary_id"],
      },
      handler: ({ beneficiary_id, checklist_id, project_id, list_available }) =>
        list_available || !checklist_id
          ? get(`/beneficiaries/${beneficiary_id}/checklists/available`)
          : post(`/beneficiaries/${beneficiary_id}/checklists`, project_id ? { checklist_id, project_id } : { checklist_id }),
    },

    {
      name: "makerble_remove_checklist_from_contact",
      description:
        "Remove a Checklist from one Contact (beneficiary), as 'Remove from this contact' in the ⋯ menu of a " +
        "Checklist on their profile's Checklists box does: for one added by mistake or no longer relevant. It " +
        "disappears from the Contact's Checklists, the Checklist's progress and their Focus items, and the " +
        "removal is recorded on the Contact's History. Their progress is kept: adding the Checklist again " +
        "(makerble_add_checklist_to_contact) restores the actions they had done. A Project that adds the " +
        "Checklist automatically won't add it back. Allowed for Organisation Admins, and for colleagues who " +
        "could add that Checklist to the Contact by hand; anyone else gets 403. Returns {checklist_id, " +
        "beneficiary_id, removed_at, removed_by_user_id}." +
        "\nWorkflow: (1) makerble_get_contact_checklists to find the checklist_id and show the user how many " +
        "actions are done (done_count of actions_count). (2) Confirm with the user. (3) this tool.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
          checklist_id: { type: "number", description: "The Checklist ID, from makerble_get_contact_checklists" },
        },
        required: ["beneficiary_id", "checklist_id"],
      },
      handler: ({ beneficiary_id, checklist_id }) => del(`/beneficiaries/${beneficiary_id}/checklists/${checklist_id}`),
    },

    {
      name: "makerble_get_checklist_owner_options",
      description:
        "List the choices for who is responsible for a Checklist action (the 'Who is responsible?' " +
        "dropdown): owner kinds ('none' nobody in particular; 'adder' the colleague who added the Checklist " +
        "to the Contact, or the Project's Project Managers when a Project added it automatically; 'user' a " +
        "specific colleague, from makerble_list_users; 'team' anyone in one of the Organisation's Teams who " +
        "can see the Contact; 'relationship' any colleague with a given kind of Relationship with the " +
        "Contact, e.g. their Therapist), the Organisation's Teams [{id, name}] and its relationship sides " +
        "[{owner_relationship_side, name}]. Use the values with makerble_create_checklist, " +
        "makerble_update_checklist or makerble_set_contact_checklist_action_owner.",
      inputSchema: {
        type: "object",
        properties: { charity_id: { type: "number", description: "The Organisation (Charity) ID" } },
        required: ["charity_id"],
      },
      handler: ({ charity_id }) => get("/checklists/owner_options", { charity_id }),
    },

    {
      name: "makerble_set_contact_checklist_action_owner",
      description:
        "Change who is responsible for one action of a Contact's (beneficiary's) Checklist, for that " +
        "Contact only (the Change link on their profile's Checklists box); other Contacts keep the " +
        "Checklist's default. Send use_checklist_default: true to undo the change. Requires edit access to " +
        "the Contact. Returns the action's owner fields, responsible_user_ids and owner_warning." +
        "\nWorkflow: (1) makerble_get_contact_checklists for the checklist_id and action id. (2) " +
        "makerble_get_checklist_owner_options (and makerble_list_users for a colleague). (3) this tool.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
          checklist_id: { type: "number" },
          action_id: { type: "number", description: "The Checklist action's id" },
          use_checklist_default: { type: "boolean", description: "Go back to the Checklist's own owner for this action" },
          owner_kind: { type: "string", enum: ["none", "adder", "user", "team", "relationship"] },
          owner_user_id: { type: "number" },
          owner_team_id: { type: "number" },
          owner_relationship_side: { type: "string", description: "'<relationship_category_id>:parent|child'" },
        },
        required: ["beneficiary_id", "checklist_id", "action_id"],
      },
      handler: async ({ beneficiary_id, checklist_id, action_id, use_checklist_default, ...owner }) => {
        const path = `/beneficiaries/${beneficiary_id}/checklists/${checklist_id}/actions/${action_id}/owner`;
        return use_checklist_default ? del(path) : patch(path, owner);
      },
    },

    {
      name: "makerble_mark_contact_checklist_action_done",
      description:
        "Tick off by hand one action of a Contact's (beneficiary's) Checklist, for a step that leaves no " +
        "record Makerble can detect: a phone call, a home visit, a paper consent form (the 'Mark as done…' " +
        "link on their profile's Checklists box). Only actions whose Checklist allows it can be ticked off " +
        "this way: allow_manual_completion true in makerble_get_contact_checklists. The note is saved as a " +
        "Story on the Contact's timeline, which becomes the action's proof; completion_method is then " +
        "'manual'. completed_on is the date it happened (YYYY-MM-DD, today or earlier). When the Contact is " +
        "in more than one Project you can record stories in and the Checklist wasn't added through one of " +
        "them, give project_id to say which Project the Story goes in. Requires edit access to the Contact. " +
        "Send undo: true to take it back: only the colleague who marked it, or an Organisation Admin, can; " +
        "the Story stays on the timeline. Attaching an evidence file isn't possible here; use the API " +
        "directly (multipart) or the profile page for that. Returns {checklist_id, action_id, done, completion}." +
        "\nWorkflow: (1) makerble_get_contact_checklists for the checklist_id and an action id with " +
        "allow_manual_completion true and done false. (2) this tool.",
      inputSchema: {
        type: "object",
        properties: {
          beneficiary_id: { type: "number", description: "The Contact ID" },
          checklist_id: { type: "number" },
          action_id: { type: "number", description: "The Checklist action's id" },
          completed_on: { type: "string", description: "Date it happened, YYYY-MM-DD; today or earlier" },
          note: { type: "string", description: "What happened. Required unless undo is true" },
          project_id: { type: "number", description: "The Project to record the note's Story in, when there is a choice" },
          undo: { type: "boolean", description: "Take back a tick made by hand instead" },
        },
        required: ["beneficiary_id", "checklist_id", "action_id"],
      },
      handler: ({ beneficiary_id, checklist_id, action_id, undo, ...completion }) => {
        const path = `/beneficiaries/${beneficiary_id}/checklists/${checklist_id}/actions/${action_id}/completion`;
        return undo ? del(path) : post(path, completion);
      },
    },

    // ── Cohort Trackers ───────────────────────────────────────────────────────
    {
      name: "makerble_list_cohort_trackers",
      description:
        "List an Organisation's Cohort Trackers. A Cohort Tracker is a metric that counts the Contacts " +
        "(beneficiaries) in a Project or Album who meet a set of Contact Filter criteria, e.g. " +
        "'Children attending 75%+'. Returns each tracker's name, membership ('ever_enrolled' or " +
        "'currently_enrolled') and criteria. Only an Organisation's editors and reporters, and its " +
        "project managers, can see them.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_sync_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/cohort_trackers", p),
    },

    {
      name: "makerble_get_cohort_tracker",
      description:
        "Get one Cohort Tracker by ID, with where it is used (usage: projects, albums, templates) and " +
        "names_projects_or_albums, which is true when its criteria point at specific Projects or Albums " +
        "(so it counts against those same ones wherever it is placed).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/cohort_trackers/${id}`),
    },

    {
      name: "makerble_preview_cohort_tracker",
      description:
        "Check Cohort Tracker criteria before saving them: returns how many of the Organisation's Contacts " +
        "currently meet them (before the tracker is placed on a Project or Album), the criteria as they " +
        "would be stored, and names_projects_or_albums. criteria take any key the Contacts page's " +
        "Filters sidebar sends (the Contact Filters format); keys no filter reads are dropped. These keys " +
        "follow the Project or Album the tracker is placed on and the reporting period: project_ids " +
        "(+ project_ids_narrow: 'true' " +
        "to require all), bundle_ids (Albums), narrow_bundle_ids, projects_states_hash ({project_id: " +
        "beneficiary_state_id}), project_beneficiary_states ({project_id: {state_id: {enabled: 'true', " +
        "added_from_date: 'dd/mm/yyyy - dd/mm/yyyy', removed_from_date}}}), project_story_category_ids " +
        "(Survey Campaigns completed) with project_story_category_filter_data, attendance_rate " +
        "({change_id, from, to}), same_day_rate (Same-day rate: {change_id, qualifying_change_ids, " +
        "match: 'all'|'any', from, to, event_scope / qualifying_event_scope: 'all'|'filtered' with " +
        "event_filter_params / qualifying_event_filter_params}: on the days change_id was recorded for a " +
        "Contact at an event, the % of those days the qualifying Engagement Trackers were also recorded " +
        "for them at an event on the same date, e.g. all 4 meals on every class day = from '100', to '100'), " +
        "distance_travelled (Distance Travelled Direction: {trackers: [{indicator_id, directions: " +
        "['improved'|'no_change'|'worsened'|'reached_top']}], match: 'any'|'all'|'at_least', match_count, " +
        "same_project, story_category_ids, responses_between}; compares each Contact's first and latest answer to each Choice Tracker, reached_top = " +
        "latest answer is the best on the scale; match says how many trackers a Contact must meet, default any, " +
        "e.g. improved in at least 2 of 3 goals = match 'at_least', match_count 2; with denominator " +
        "'enough_data' the % is out of Contacts with two responses on that many trackers; optional " +
        "story_category_ids (Survey ids) compares only answers given in those Surveys, e.g. when teachers and " +
        "parents fill in different versions of the same survey; optional responses_between " +
        "('dd/mm/yyyy - dd/mm/yyyy', either end may be blank) compares only answers dated in that range, " +
        "narrowing a Cohort Tracker's reporting period), " +
        "indicator_comparisons ({indicator_id: " +
        "{response: 'any'|'latest', op, sub_ratio_ids, values}}) and indicator_sub_ratios_hash " +
        "({indicator_id: [sub_ratio_id]}). The Contacts page's other sections apply to Contacts' current " +
        "details, e.g. group_ids, beneficiary_types, age_from / age_to ({year, month, day}), " +
        "date_of_birth_from ('yyyy/mm/dd - yyyy/mm/dd'), created_by_ids, case_owner_ids, open_cases, " +
        "custom_field_value_hash, changes_hash, indicators_hash, event_ids and flag_hash. " +
        "Use makerble_list_projects, makerble_list_indicators and " +
        "makerble_list_answer_choices to find the IDs.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          criteria: { type: "object", description: "Contact Filter criteria, see the description" },
          membership: { type: "string", enum: ["ever_enrolled", "currently_enrolled"] },
        },
        required: ["charity_id"],
      },
      handler: ({ charity_id, criteria, membership }) =>
        post("/cohort_trackers/preview", {
          charity_id,
          cohort_tracker: { ...(criteria ? { criteria } : {}), ...(membership ? { membership } : {}) },
        }),
    },

    {
      name: "makerble_create_cohort_tracker",
      description:
        "Create a Cohort Tracker: a metric counting the Contacts in a Project or Album who meet criteria. " +
        "Every tracker counts only members of the Project or Album it is placed on: membership " +
        "'ever_enrolled' (default: anyone whose status History shows them Enrolled at any time) or " +
        "'currently_enrolled' (their current Project State). criteria add further conditions (see " +
        "makerble_preview_cohort_tracker for the keys). Requires an editor or reporter of the Organisation." +
        "\nWorkflow: (1) makerble_preview_cohort_tracker to check the criteria and the count. " +
        "(2) makerble_create_cohort_tracker. (3) makerble_add_cohort_tracker_to_project to place it in " +
        "a column of a Project's Impact Scorecard, optionally with a target. Albums pick it up from " +
        "their Projects automatically. To show the result as a percentage (e.g. '68% Children attending " +
        "75%+', shown with '34 of 50 contacts in this project'), set result_type 'percentage' and a denominator; " +
        "for a percentage of some of the members (e.g. of the girls), use denominator 'filtered' with denominator_criteria.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          name: { type: "string", description: "Shown next to the result, e.g. 'Children attending 75%+'" },
          description: { type: "string" },
          membership: { type: "string", enum: ["ever_enrolled", "currently_enrolled"] },
          criteria: { type: "object", description: "Contact Filter criteria" },
          result_type: {
            type: "string",
            enum: ["number", "percentage"],
            description: "'number' (default): a number of Contacts. 'percentage': a percentage of the denominator",
          },
          denominator: {
            type: "string",
            enum: ["members", "enough_data", "filtered"],
            description:
              "For a percentage, what it is out of: 'members' (default: Contacts in this Project / Album), " +
              "'enough_data' (Contacts with enough data: invited to an event for Attendance Rate, two or more " +
              "Choice Tracker responses for Distance Travelled, an answer for an answer-based criterion), or " +
              "'filtered' (members who also meet denominator_criteria, e.g. 'of the girls in this project'). " +
              "'enough_data' is recommended for improvement or attendance, so Contacts without data don't lower it",
          },
          denominator_criteria: {
            type: "object",
            description:
              "Required when denominator is 'filtered': Contact Filter criteria, the same keys as criteria " +
              "(check them with makerble_preview_cohort_tracker), for the Contacts the percentage is out of. " +
              "Ignored and cleared for any other denominator",
          },
        },
        required: ["charity_id", "name"],
      },
      handler: ({ charity_id, ...cohort_tracker }) =>
        post("/cohort_trackers", { cohort_tracker: { charity_id, ...cohort_tracker } }),
    },

    {
      name: "makerble_update_cohort_tracker",
      description:
        "Update a Cohort Tracker's name, description, membership, criteria, result_type, denominator or " +
        "denominator_criteria. Only " +
        "the fields sent change. Changes apply everywhere it is used (see makerble_get_cohort_tracker usage). " +
        "Requires an Organisation editor, or the reporter who created it. Switching result_type between " +
        "'number' and 'percentage' CLEARS all the tracker's targets on every Project and Album, so the API " +
        "refuses it with an error naming how many targets would go unless confirm_clear_targets is true. Ask " +
        "the user before confirming.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number" },
          name: { type: "string" },
          description: { type: "string" },
          membership: { type: "string", enum: ["ever_enrolled", "currently_enrolled"] },
          criteria: { type: "object", description: "Replaces the stored criteria" },
          result_type: {
            type: "string",
            enum: ["number", "percentage"],
            description: "'number' (default): a number of Contacts. 'percentage': a percentage of the denominator",
          },
          denominator: {
            type: "string",
            enum: ["members", "enough_data", "filtered"],
            description:
              "For a percentage, what it is out of: 'members' (default: Contacts in this Project / Album), " +
              "'enough_data' (Contacts with enough data: invited to an event for Attendance Rate, two or more " +
              "Choice Tracker responses for Distance Travelled, an answer for an answer-based criterion), or " +
              "'filtered' (members who also meet denominator_criteria, e.g. 'of the girls in this project'). " +
              "'enough_data' is recommended for improvement or attendance, so Contacts without data don't lower it",
          },
          denominator_criteria: {
            type: "object",
            description:
              "Required when denominator is 'filtered': Contact Filter criteria, the same keys as criteria " +
              "(check them with makerble_preview_cohort_tracker), for the Contacts the percentage is out of. " +
              "Ignored and cleared for any other denominator",
          },
          confirm_clear_targets: {
            type: "boolean",
            description: "Confirms clearing the tracker's targets when result_type changes",
          },
        },
        required: ["id"],
      },
      handler: ({ id, confirm_clear_targets, ...cohort_tracker }) =>
        patch(`/cohort_trackers/${id}`, {
          cohort_tracker,
          ...(confirm_clear_targets !== undefined ? { confirm_clear_targets } : {}),
        }),
    },

    {
      name: "makerble_delete_cohort_tracker",
      description:
        "Delete a Cohort Tracker. Refused while it is used on any Project, Album or Scorecard Template; " +
        "remove it from those first.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: async ({ id }) => {
        await del(`/cohort_trackers/${id}`);
        return { deleted: true, id };
      },
    },

    {
      name: "makerble_add_cohort_tracker_to_project",
      description:
        "Place a Cohort Tracker in a column of a Project's Impact Scorecard (Edit Project Metrics), " +
        "optionally with a one-off target (a number of Contacts to reach). Columns: activities, " +
        "engagement, potential (short-term outcomes), behaviour (medium-term), growth (long-term). " +
        "The tracker and Project must belong to the same Organisation, and you need rights to edit the " +
        "Project's metrics. Returns the column and target.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Cohort Tracker ID" },
          project_id: { type: "number" },
          column: { type: "string", enum: ["activities", "engagement", "potential", "behaviour", "growth"] },
          target: { type: "number", description: "Optional one-off target" },
        },
        required: ["id", "project_id", "column"],
      },
      handler: ({ id, project_id, column, target }) =>
        post(`/cohort_trackers/${id}/projects/${project_id}`, { column, ...(target !== undefined ? { target } : {}) }),
    },

    {
      name: "makerble_get_cohort_tracker_targets",
      description:
        "Get a Cohort Tracker's targets on a Project or an Album (its Set Targets page): the one-off " +
        "target and any deadline targets ([{date, number}]). Pass project_id or album_id. For an Album, " +
        "album_target_type says whether the Album uses manual targets (where Cohort Tracker targets are set) " +
        "or automatic ones. Requires rights to edit that Project's or Album's targets.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Cohort Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id }) =>
        get(album_id ? `/cohort_trackers/${id}/albums/${album_id}` : `/cohort_trackers/${id}/projects/${project_id}`),
    },

    {
      name: "makerble_set_cohort_tracker_targets",
      description:
        "Set a Cohort Tracker's targets on a Project or an Album (Set Targets): target is the one-off number " +
        "of Contacts to reach; deadlines is a list of {date: 'YYYY-MM-DD', number} that REPLACES this " +
        "tracker's deadline targets there ([] clears them). A target is a level to reach, not a total that " +
        "adds up across periods, and an Album's is never the sum of its Projects'. Pass project_id or " +
        "album_id; the tracker must already be on that Project (makerble_add_cohort_tracker_to_project) or " +
        "on one of the Album's Projects. Requires rights to edit that Project's or Album's targets. For a " +
        "percentage tracker (result_type 'percentage') the target and each deadline number are a whole " +
        "percentage from 0 to 100.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Cohort Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
          target: { type: "number", description: "One-off target: a number of Contacts, or 0-100 for a percentage tracker" },
          deadlines: {
            type: "array",
            description: "Deadline targets, replacing any already set for this tracker",
            items: {
              type: "object",
              properties: { date: { type: "string" }, number: { type: "number" } },
              required: ["date", "number"],
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id, ...targets }) =>
        patch(album_id ? `/cohort_trackers/${id}/albums/${album_id}` : `/cohort_trackers/${id}/projects/${project_id}`, targets),
    },

    {
      name: "makerble_get_cohort_tracker_results",
      description:
        "Get a Cohort Tracker's result on a Project's or an Album's (Bundle's) Results Canvas, and the Contacts " +
        "(Beneficiaries) behind it. The result is a count of distinct Contacts who meet the tracker's membership " +
        "setting and all its criteria, counting only stories, events and survey responses saved in that Project " +
        "(or the Album's Projects) and dated in the window. On an Album a Contact is counted once, however many of " +
        "its Projects they are on, so an Album's result is never the sum of its Projects'. Results are worked out " +
        "afresh for each window: a Year to Date result is NOT the sum of period results. timeframe is 'period' " +
        "(the day after the previous Target Deadline up to the deadline), 'year_to_date' (the start of the " +
        "Project's year up to the deadline) or 'all_time' (default). as_of is the deadline the window ends on " +
        "(YYYY-MM-DD); without it the window ends at the next Target Deadline, or today when there is none. " +
        "Returns count, eligible_count (Contacts the criteria could judge), target ({number, date}: the deadline " +
        "target on the window's last day, else the one-off target, or null), starts_on, ends_on, and a paginated " +
        "list of Contacts (data: [{id, name, qualifying_value}], alphabetically). qualifying_value is the value " +
        "that qualified the Contact where there is one, named by qualifying_value_label (e.g. 'Attendance rate', " +
        "a percentage). A Contact you may not read is listed as {restricted: true} with no details. For a " +
        "percentage tracker (result_type 'percentage') it also returns denominator ('members' or 'enough_data'), " +
        "denominator_count and percentage (a whole number, or null when denominator_count is 0, shown as '–'); " +
        "the cohort is always within the denominator, and cohort 'not_in' lists the Contacts in the " +
        "denominator who are not in the cohort (the popup's Not in cohort tab). Pass " +
        "project_id or album_id; the tracker must be on that Project, or on one of the Album's Projects. Find " +
        "trackers with makerble_list_cohort_trackers.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Cohort Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
          timeframe: { type: "string", enum: ["period", "year_to_date", "all_time"], description: "Default all_time" },
          as_of: { type: "string", description: "The deadline the window ends on, YYYY-MM-DD" },
          page: { type: "number" },
          per_page: { type: "number", description: "Contacts per page, default 10, max 200" },
          cohort: {
            type: "string",
            enum: ["in", "not_in"],
            description: "Which Contacts to list: 'in' (default) the cohort; 'not_in', for a percentage, the rest of the denominator",
          },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id, ...params }) =>
        get(album_id ? `/cohort_trackers/${id}/albums/${album_id}/results` : `/cohort_trackers/${id}/projects/${project_id}/results`, params),
    },

    {
      name: "makerble_remove_cohort_tracker_from_project",
      description: "Remove a Cohort Tracker from a Project's Impact Scorecard, and its Albums if no other Project in them uses it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Cohort Tracker ID" },
          project_id: { type: "number" },
        },
        required: ["id", "project_id"],
      },
      handler: async ({ id, project_id }) => {
        await del(`/cohort_trackers/${id}/projects/${project_id}`);
        return { removed: true, id, project_id };
      },
    },

    // ── Workflow Trackers ─────────────────────────────────────────────────────
    {
      name: "makerble_list_workflow_trackers",
      description:
        "List an Organisation's Workflow Trackers. A Workflow Tracker is a metric that counts records " +
        "Makerble's own features create, rather than Contacts tagged in updates. Its source says what it " +
        "counts: 'signpostings' (Signpostings made from a Project), 'internal_referrals' (Contacts in a " +
        "Project added to another of the Organisation's Projects), 'cases_created' (Cases created on a " +
        "Project), 'cases_closed' (each time one of those Cases is closed), 'cases_open' (the Cases open " +
        "at the end of each timeframe) or 'time_spent' (hours logged in Timesheets, unit 'hours'). count_mode is 'items' (each signposting, referral, Case or closing; " +
        "result_kind 'additive', adds up across periods, except cases_open which is always 'snapshot') or " +
        "'contacts' (each Contact once; result_kind 'snapshot'). Only an Organisation's editors and reporters, and its project managers, " +
        "can see them.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/workflow_trackers", p),
    },

    {
      name: "makerble_get_workflow_tracker",
      description:
        "Get one Workflow Tracker by ID: its source, count_mode, result_kind, settings and where it is used " +
        "(usage: projects, albums, templates).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/workflow_trackers/${id}`),
    },

    {
      name: "makerble_preview_workflow_tracker",
      description:
        "Check what a Workflow Tracker would count before saving it: returns its result on one of the " +
        "Organisation's Projects for the current period (ending at the Project's next deadline, or today), " +
        "Year to Date and All-time, and the latest records it counts that you may see (Contact name, who " +
        "they were signposted to, which Project they were referred to or the Case's title, and when); " +
        "hidden_count says how many more are counted but hidden from you, e.g. confidential Cases. Takes the same source, " +
        "count_mode and settings as makerble_create_workflow_tracker.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          project_id: { type: "number", description: "The Project to preview the result on" },
          source: { type: "string", enum: ["signpostings", "internal_referrals", "cases_created", "cases_closed", "cases_open", "time_spent"] },
          count_mode: { type: "string", enum: ["items", "contacts"] },
          settings: { type: "object", description: "See makerble_create_workflow_tracker" },
        },
        required: ["charity_id", "project_id", "source"],
      },
      handler: ({ charity_id, project_id, ...workflow_tracker }) =>
        post("/workflow_trackers/preview", { charity_id, project_id, workflow_tracker }),
    },

    {
      name: "makerble_create_workflow_tracker",
      description:
        "Create a Workflow Tracker: a metric counting records Makerble creates as a team works. source: " +
        "'signpostings' counts Signpostings made from the Project (or an Album's Projects) it is placed on; " +
        "one signposting counts once whether it names the Organisation signposted to, the Person, or both, " +
        "and signpostings saved without a Project are not counted anywhere. 'internal_referrals' counts " +
        "Contacts in the Project who are added to another of the Organisation's Projects, dated by the " +
        "Status in Projects history; settings choose which Projects count: {destinations: 'any'} (any " +
        "other Project), {destinations: 'only', project_ids: [...]} or {destinations: 'except', " +
        "project_ids: [...]} (default 'except' with none listed). Cases (the Cases App) linked to the " +
        "Project, or to any of an Album's Projects, each counted once: 'cases_created' counts the Cases " +
        "created; 'cases_closed' counts each time one is closed (a Case closed, reopened and closed again " +
        "counts twice, or once per Contact); 'cases_open' counts the Cases open at the end of each " +
        "timeframe, a snapshot. For these three, settings {case_form_id: n} counts only the Cases created " +
        "with that Case Form (IDs from makerble_list_case_forms); leave it out for any Case Form. " +
        "Confidential Cases are counted but only listed to people who can see them. count_mode 'items' " +
        "(default) counts each signposting, referral, Case or closing and adds up across periods (except " +
        "cases_open); 'contacts' counts each Contact once and is a snapshot. 'time_spent' adds up the hours " +
        "logged in Timesheets on the Project (or an Album's Projects, each entry once), to 1 decimal place: Task " +
        "and Update (Story) Timesheets are dated by their Update, or by when the Task was done, and Event " +
        "Timesheets by when the Event started, so time logged later lands in the period the work happened; " +
        "Timesheets on draft Updates aren't counted. It always counts 'items' and its unit is 'hours'. Its " +
        "settings: kinds (any of 'updates_and_tasks', 'event_staff' for Event Workers and Event Managers, " +
        "'event_guests' for Contacts at Events; default the first two), and optionally only some colleagues' " +
        "time: user_ids (makerble_list_users) and/or roles ('editor': Organisation Admins and Project " +
        "Managers, 'reporter': Changemakers, 'observer': Observers), which leave Event guests' time as it is. " +
        "Use it in a Formula Tracker for e.g. hours per flagged child (Time spent ÷ a Cohort Tracker). " +
        "Requires an editor or reporter of the Organisation." +
        "\nWorkflow: (1) makerble_list_projects for Project IDs. (2) makerble_preview_workflow_tracker to " +
        "check the count. (3) makerble_create_workflow_tracker. (4) makerble_add_workflow_tracker_to_project " +
        "to place it in a column of a Project's Impact Scorecard, optionally with a target. Albums pick it " +
        "up from their Projects automatically.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          name: { type: "string", description: "Shown next to the result, e.g. 'Signpostings made'" },
          description: { type: "string" },
          source: { type: "string", enum: ["signpostings", "internal_referrals", "cases_created", "cases_closed", "cases_open", "time_spent"] },
          count_mode: { type: "string", enum: ["items", "contacts"] },
          settings: {
            type: "object",
            description:
              "internal_referrals: {destinations: 'any'|'only'|'except', project_ids: [number]}; " +
              "cases_created, cases_closed, cases_open: {case_form_id: number} (optional); " +
              "time_spent: {kinds: ['updates_and_tasks'|'event_staff'|'event_guests'], user_ids: [number], " +
              "roles: ['editor'|'reporter'|'observer']} (all optional); signpostings: none",
          },
        },
        required: ["charity_id", "name", "source"],
      },
      handler: ({ charity_id, ...workflow_tracker }) =>
        post("/workflow_trackers", { workflow_tracker: { charity_id, ...workflow_tracker } }),
    },

    {
      name: "makerble_update_workflow_tracker",
      description:
        "Update a Workflow Tracker's name, description, source, count_mode or settings. Only the fields sent " +
        "change. Changes apply everywhere it is used (see makerble_get_workflow_tracker usage). Requires an " +
        "Organisation editor, or the reporter who created it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number" },
          name: { type: "string" },
          description: { type: "string" },
          source: { type: "string", enum: ["signpostings", "internal_referrals", "cases_created", "cases_closed", "cases_open", "time_spent"] },
          count_mode: { type: "string", enum: ["items", "contacts"] },
          settings: { type: "object", description: "Replaces the stored settings" },
        },
        required: ["id"],
      },
      handler: ({ id, ...workflow_tracker }) => patch(`/workflow_trackers/${id}`, { workflow_tracker }),
    },

    {
      name: "makerble_delete_workflow_tracker",
      description:
        "Delete a Workflow Tracker. Refused while it is used on any Project, Album or Scorecard Template; " +
        "remove it from those first.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: async ({ id }) => {
        await del(`/workflow_trackers/${id}`);
        return { deleted: true, id };
      },
    },

    {
      name: "makerble_add_workflow_tracker_to_project",
      description:
        "Place a Workflow Tracker in a column of a Project's Impact Scorecard (Edit Project Metrics), " +
        "optionally with a one-off target. Columns: activities, engagement, potential (short-term " +
        "outcomes), behaviour (medium-term), growth (long-term). The tracker and Project must belong to " +
        "the same Organisation, and you need rights to edit the Project's metrics.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Workflow Tracker ID" },
          project_id: { type: "number" },
          column: { type: "string", enum: ["activities", "engagement", "potential", "behaviour", "growth"] },
          target: { type: "number", description: "Optional one-off target" },
        },
        required: ["id", "project_id", "column"],
      },
      handler: ({ id, project_id, column, target }) =>
        post(`/workflow_trackers/${id}/projects/${project_id}`, { column, ...(target !== undefined ? { target } : {}) }),
    },

    {
      name: "makerble_get_workflow_tracker_targets",
      description:
        "Get a Workflow Tracker's targets on a Project or an Album (its Set Targets page): the one-off " +
        "target and any deadline targets ([{date, number}]). Pass project_id or album_id. Requires rights to " +
        "edit that Project's or Album's targets.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Workflow Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id }) =>
        get(album_id ? `/workflow_trackers/${id}/albums/${album_id}` : `/workflow_trackers/${id}/projects/${project_id}`),
    },

    {
      name: "makerble_set_workflow_tracker_targets",
      description:
        "Set a Workflow Tracker's targets on a Project or an Album (Set Targets): target is the one-off " +
        "number; deadlines is a list of {date: 'YYYY-MM-DD', number} that REPLACES this tracker's deadline " +
        "targets there ([] clears them). A tracker counting items adds its targets up across deadlines; one " +
        "counting each Contact once (a snapshot) uses each deadline's target on its own. An Album's target " +
        "is never the sum of its Projects'. The tracker must already be on that Project or one of the " +
        "Album's Projects. Requires rights to edit that Project's or Album's targets.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Workflow Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
          target: { type: "number", description: "One-off target" },
          deadlines: {
            type: "array",
            description: "Deadline targets, replacing any already set for this tracker",
            items: {
              type: "object",
              properties: { date: { type: "string" }, number: { type: "number" } },
              required: ["date", "number"],
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id, ...targets }) =>
        patch(album_id ? `/workflow_trackers/${id}/albums/${album_id}` : `/workflow_trackers/${id}/projects/${project_id}`, targets),
    },

    {
      name: "makerble_get_workflow_tracker_results",
      description:
        "Get a Workflow Tracker's result on a Project's or an Album's (Bundle's) Results Canvas, and the items " +
        "behind it (e.g. each signposting: the Contact (Beneficiary), who they were signposted to and when; each " +
        "internal referral: the Contact, the Project they were added to and when; each Case: the Contact, the Case's " +
        "title and case_id, and when it was created, closed or last opened; each Time spent entry: whose time it is " +
        "(user_id, user_name, or the Contact for an Event guest's), its hours, the Update, Task or Event it was " +
        "logged on (story_id, task_id or event_id) and that item's date; number is then hours). On an Album the item or " +
        "Contact is counted once across its open Projects, so an Album's result is never the sum of its " +
        "Projects'. result_kind 'additive' (counting each item) adds up across periods; 'snapshot' (counting each " +
        "Contact once, or the Cases open) is worked out for the window on its own, read as_of its last day (or today while that is " +
        "still to come). timeframe is 'period' (the day after the previous Target Deadline up to the deadline), " +
        "'year_to_date' (the start of the Project's year up to the deadline) or 'all_time' (default). as_of is " +
        "the deadline the window ends on (YYYY-MM-DD); without it the window ends at the next Target Deadline, " +
        "or today when there is none, as on the Results Canvas. Returns number, target (the deadline targets in " +
        "the window, added up, or for a snapshot the one at its end; else the one-off target; or null), " +
        "starts_on, ends_on, and a paginated list of items, newest first (data: [{contact_id, contact_name, " +
        "detail, project_id, case_id, happened_at}]; total_count counts every item, whatever the count mode). Items you " +
        "may not see (a Contact you can't read, a referral to a Project you can't see, or a confidential Case) are counted in " +
        "hidden_count for that page but never listed. Pass project_id or album_id; the tracker must be on that " +
        "Project, or one of the Album's Projects. Requires rights to see that Results Canvas. Find trackers " +
        "with makerble_list_workflow_trackers.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Workflow Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
          timeframe: { type: "string", enum: ["period", "year_to_date", "all_time"], description: "Default all_time" },
          as_of: { type: "string", description: "The deadline the window ends on, YYYY-MM-DD" },
          page: { type: "number" },
          per_page: { type: "number", description: "Items per page, default 10, max 200" },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id, ...params }) =>
        get(album_id ? `/workflow_trackers/${id}/albums/${album_id}/results` : `/workflow_trackers/${id}/projects/${project_id}/results`, params),
    },

    {
      name: "makerble_remove_workflow_tracker_from_project",
      description: "Remove a Workflow Tracker from a Project's Impact Scorecard, and its Albums if no other Project in them uses it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Workflow Tracker ID" },
          project_id: { type: "number" },
        },
        required: ["id", "project_id"],
      },
      handler: async ({ id, project_id }) => {
        await del(`/workflow_trackers/${id}/projects/${project_id}`);
        return { removed: true, id, project_id };
      },
    },

    // ── Formula Trackers (CP-8514) ─────────────────────────────────────────────
    {
      name: "makerble_list_formula_trackers",
      description:
        "List an Organisation's Formula Trackers. A Formula Tracker is a metric worked out from the " +
        "Organisation's other trackers with + − × ÷, numbers and brackets, e.g. Referrals completed = " +
        "External referrals + Internal referrals, or % of children receiving support = Children supported ÷ " +
        "Children enrolled × 100. Each has its formula as tokens (expression), formula_text (the formula in " +
        "words), display_format ('number' or 'percentage'), decimal_places, unit_label and result_kind: " +
        "'additive' (only + and − of trackers that add up; adds up across periods) or 'snapshot' (each " +
        "timeframe worked out from its own totals). Only an Organisation's editors and reporters, and its " +
        "project managers, can see them. To see which Formula Trackers depend on a metric (for example " +
        "before changing or archiving it), pass metric_type and metric_id: only the Formula Trackers whose " +
        "formula uses that metric, or a filtered version of it, are returned. A metric the Organisation's " +
        "formulas can't use gives a not-found error.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          metric_type: {
            type: "string",
            enum: ["Change", "Indicator", "CohortTracker", "WorkflowTracker", "FilteredMetric", "FormulaTracker"],
            description:
              "With metric_id: the kind of metric. Change = Activity or Engagement tracker, Indicator = " +
              "Achievement or Numerical tracker, FilteredMetric = a filtered version of a metric.",
          },
          metric_id: { type: "number", description: "With metric_type: the metric's ID" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/formula_trackers", p),
    },

    {
      name: "makerble_get_formula_tracker",
      description:
        "Get one Formula Tracker by ID: its formula (expression tokens and formula_text), display settings, " +
        "result_kind, where it is used (usage: projects, albums, templates) and warnings about its formula.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/formula_trackers/${id}`),
    },

    {
      name: "makerble_list_formula_tracker_operands",
      description:
        "List the trackers a Formula Tracker can use, by name: the Organisation's Activity and Engagement " +
        "trackers (type 'Change'), Achievement and Numerical trackers (type 'Indicator'; Choice trackers " +
        "aren't listed), Cohort Trackers ('CohortTracker'), Workflow Trackers ('WorkflowTracker'), filtered " +
        "versions ('FilteredMetric') and other Formula Trackers ('FormulaTracker'). Each has the type and id " +
        "to put in a tracker token, its front-end type_name (e.g. 'Engagement tracker'), its unit and whether " +
        "it adds up across periods (result_kind). Use this before makerble_create_formula_tracker.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/formula_trackers/operands", p),
    },

    {
      name: "makerble_preview_formula_tracker",
      description:
        "Check a formula before saving it: returns its result on one of the Organisation's Projects for the " +
        "current period (ending at the Project's next deadline, or today), Year to Date and All-time (null " +
        "where it divides by 0), each tracker's own result, result_kind, and warnings worth checking (a " +
        "tracker used twice is counted twice; a Numerical tracker added to a count; trackers with different " +
        "units added together; dividing by a tracker that could be 0). A formula with errors (e.g. it ends " +
        "with an operator, or brackets don't match) is refused with errors and warnings. Takes the same " +
        "expression as makerble_create_formula_tracker; pass formula_tracker_id when editing one.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          project_id: { type: "number", description: "The Project to preview the result on" },
          formula_tracker_id: { type: "number", description: "The Formula Tracker being edited, if any" },
          expression: { type: "array", description: "See makerble_create_formula_tracker", items: { type: "object" } },
          display_format: { type: "string", enum: ["number", "percentage"] },
        },
        required: ["charity_id", "project_id", "expression"],
      },
      handler: ({ charity_id, project_id, formula_tracker_id, ...formula_tracker }) =>
        post("/formula_trackers/preview", { charity_id, project_id, formula_tracker_id, formula_tracker }),
    },

    {
      name: "makerble_create_formula_tracker",
      description:
        "Create a Formula Tracker (Create a metric > Formula Tracker): a metric worked out from the " +
        "Organisation's other trackers. expression is the formula as an ordered list of tokens: " +
        "{kind: 'tracker', type, id} (type and id from makerble_list_formula_tracker_operands), " +
        "{kind: 'operator', value: '+' | '-' | '*' | '/'}, {kind: 'number', value: 100}, {kind: 'open'} " +
        "and {kind: 'close'} (brackets). × and ÷ are worked out before + and −, brackets first. Examples: " +
        "A + B is [{kind:'tracker',type:'Change',id:1},{kind:'operator',value:'+'},{kind:'tracker',type:'WorkflowTracker',id:2}]; " +
        "a percentage A ÷ B × 100 adds {kind:'operator',value:'/'}, B, {kind:'operator',value:'*'}, " +
        "{kind:'number',value:100} with display_format 'percentage'. For each timeframe each tracker's result " +
        "is worked out first, then the formula, so a Year to Date percentage is Year to Date numerator ÷ Year " +
        "to Date denominator. Dividing by 0 gives no result. Refused when the formula is empty, starts or ends " +
        "with an operator, has two operators or values in a row, unmatched or empty brackets, uses another " +
        "Organisation's tracker, or uses itself. Requires an editor or reporter of the Organisation." +
        "\nWorkflow: (1) makerble_list_formula_tracker_operands for the trackers. (2) makerble_list_projects " +
        "for a Project ID. (3) makerble_preview_formula_tracker to check the result and warnings. " +
        "(4) makerble_create_formula_tracker. (5) makerble_add_formula_tracker_to_project to place it in a " +
        "column of a Project's Impact Scorecard, optionally with a target. Albums pick it up automatically.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          name: { type: "string", description: "Shown next to the result, e.g. 'Referrals completed'" },
          description: { type: "string" },
          expression: {
            type: "array",
            description: "The formula's tokens, in order",
            items: {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["tracker", "operator", "number", "open", "close"] },
                type: { type: "string", enum: ["Change", "Indicator", "CohortTracker", "WorkflowTracker", "FilteredMetric", "FormulaTracker"] },
                id: { type: "number" },
                value: { description: "operator: + - * /; number: the number" },
              },
              required: ["kind"],
            },
          },
          display_format: { type: "string", enum: ["number", "percentage"], description: "Show result as (default number)" },
          decimal_places: { type: "number", description: "0 to 3, default 0" },
          unit_label: { type: "string", description: "Optional, e.g. 'h per child'" },
        },
        required: ["charity_id", "name", "expression"],
      },
      handler: ({ charity_id, ...formula_tracker }) =>
        post("/formula_trackers", { formula_tracker: { charity_id, ...formula_tracker } }),
    },

    {
      name: "makerble_update_formula_tracker",
      description:
        "Update a Formula Tracker's name, description, expression (replaces the whole formula), " +
        "display_format, decimal_places or unit_label. Only the fields sent change. Changes apply everywhere " +
        "it is used (see makerble_get_formula_tracker usage). Requires an Organisation editor, or the " +
        "reporter who created it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number" },
          name: { type: "string" },
          description: { type: "string" },
          expression: { type: "array", description: "See makerble_create_formula_tracker", items: { type: "object" } },
          display_format: { type: "string", enum: ["number", "percentage"] },
          decimal_places: { type: "number" },
          unit_label: { type: "string" },
        },
        required: ["id"],
      },
      handler: ({ id, ...formula_tracker }) => patch(`/formula_trackers/${id}`, { formula_tracker }),
    },

    {
      name: "makerble_delete_formula_tracker",
      description:
        "Delete a Formula Tracker. Refused while it is used on any Project, Album or Scorecard Template; " +
        "remove it from those first.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: async ({ id }) => {
        await del(`/formula_trackers/${id}`);
        return { deleted: true, id };
      },
    },

    {
      name: "makerble_add_formula_tracker_to_project",
      description:
        "Place a Formula Tracker in a column of a Project's Impact Scorecard (Edit Project Metrics), " +
        "optionally with a one-off target (a whole percentage, 0 to 100, for a percentage tracker). Columns: " +
        "activities, engagement, potential (short-term outcomes), behaviour (medium-term), growth (long-term). " +
        "The tracker and Project must belong to the same Organisation, and you need rights to edit the " +
        "Project's metrics.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Formula Tracker ID" },
          project_id: { type: "number" },
          column: { type: "string", enum: ["activities", "engagement", "potential", "behaviour", "growth"] },
          target: { type: "number", description: "Optional one-off target" },
        },
        required: ["id", "project_id", "column"],
      },
      handler: ({ id, project_id, column, target }) =>
        post(`/formula_trackers/${id}/projects/${project_id}`, { column, ...(target !== undefined ? { target } : {}) }),
    },

    {
      name: "makerble_get_formula_tracker_targets",
      description:
        "Get a Formula Tracker's targets on a Project or an Album (its Set Targets page): the one-off " +
        "target and any deadline targets ([{date, number}]). Pass project_id or album_id. Requires rights to " +
        "edit that Project's or Album's targets.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Formula Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id }) =>
        get(album_id ? `/formula_trackers/${id}/albums/${album_id}` : `/formula_trackers/${id}/projects/${project_id}`),
    },

    {
      name: "makerble_set_formula_tracker_targets",
      description:
        "Set a Formula Tracker's targets on a Project or an Album (Set Targets): target is the one-off " +
        "number; deadlines is a list of {date: 'YYYY-MM-DD', number} that REPLACES this tracker's deadline " +
        "targets there ([] clears them). An additive tracker adds its targets up across deadlines; a snapshot " +
        "uses each deadline's target on its own. A percentage tracker's targets are whole percentages from 0 " +
        "to 100. An Album's target is never the sum of its Projects'. The tracker must already be on that " +
        "Project or one of the Album's Projects. Requires rights to edit that Project's or Album's targets.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Formula Tracker ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
          target: { type: "number", description: "One-off target" },
          deadlines: {
            type: "array",
            description: "Deadline targets, replacing any already set for this tracker",
            items: {
              type: "object",
              properties: { date: { type: "string" }, number: { type: "number" } },
              required: ["date", "number"],
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id, ...targets }) =>
        patch(album_id ? `/formula_trackers/${id}/albums/${album_id}` : `/formula_trackers/${id}/projects/${project_id}`, targets),
    },

    {
      name: "makerble_remove_formula_tracker_from_project",
      description: "Remove a Formula Tracker from a Project's Impact Scorecard, and its Albums if no other Project in them uses it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Formula Tracker ID" },
          project_id: { type: "number" },
        },
        required: ["id", "project_id"],
      },
      handler: async ({ id, project_id }) => {
        await del(`/formula_trackers/${id}/projects/${project_id}`);
        return { removed: true, id, project_id };
      },
    },

    // ── Filtered versions of metrics (CP-8438) ─────────────────────────────────
    {
      name: "makerble_list_filtered_metrics",
      description:
        "List the filtered versions of metrics on a Project's or Album's Results Canvas. A filtered version " +
        "counts a standard metric (a Change: Activity or Engagement tracker; or an Indicator: Choice, " +
        "Achievement or Numerical tracker) again for only some responses and Contacts, e.g. 'Session " +
        "attendances — Female, under 21'. It counts attendances (or answers), not Contacts: use a Cohort " +
        "Tracker to count Contacts. Each item gives parent_type and parent_id (the metric it filters), " +
        "outcome_id (an Indicator's version sits under that Outcome), response_criteria and " +
        "contact_criteria. Pass project_id or album_id; an Album shows every filtered version on its " +
        "Projects. Paginated.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
          page: { type: "number" },
          per_page: { type: "number" },
        },
      },
      handler: ({ project_id, album_id, page, per_page }) =>
        get(album_id ? `/albums/${album_id}/filtered_metrics` : `/projects/${project_id}/filtered_metrics`, { page, per_page }),
    },

    {
      name: "makerble_preview_filtered_metric",
      description:
        "Check a filtered version's filters before adding it: returns count (how many of the metric's " +
        "tagged responses on the Project currently pass the filters, e.g. attendances) and total (how " +
        "many there are with no filters). Takes the same parent_type, parent_id, response_criteria and " +
        "contact_criteria as makerble_create_filtered_metric.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          parent_type: { type: "string", enum: ["Change", "Indicator"] },
          parent_id: { type: "number" },
          response_criteria: { type: "object", description: "See makerble_create_filtered_metric" },
          contact_criteria: { type: "object", description: "See makerble_create_filtered_metric" },
        },
        required: ["project_id", "parent_type", "parent_id"],
      },
      handler: ({ project_id, ...filtered_metric }) =>
        post(`/projects/${project_id}/filtered_metrics/preview`, { filtered_metric }),
    },

    {
      name: "makerble_create_filtered_metric",
      description:
        "Add a filtered version of a metric to a Project (Edit Project Metrics > Add filtered version). " +
        "It becomes its own row on the Results Canvas and Set Targets, and appears on the Project's Albums. " +
        "Workflow: 1) makerble_get_project_results to see the Project's trackers and their IDs; the metric must already be on " +
        "the Project (a Change in a column, or an Indicator under one of its Outcomes). 2) Build the " +
        "filters. response_criteria (about the response/story the metric was recorded in) takes: " +
        "story_category_ids (Surveys), wave_ids (Intervals, e.g. Baseline; see makerble_list_survey_waves), " +
        "date_range ('dd/mm/yyyy - dd/mm/yyyy', the Date Happened; either end optional), label_ids and " +
        "author_ids (User IDs). contact_criteria (about the Contacts tagged in it) takes any key the Contacts " +
        "Filters sidebar sends, as for makerble_preview_cohort_tracker: e.g. sub_ratio_ids (a select Bio " +
        "field option such as Gender), age_from / age_to ({year, month, day}; age is worked out at the date " +
        "of each response), custom_field_value_hash, bundle_ids (Contacts also in a Project of these " +
        "Albums), project_ids. Other Bio fields use the Contact's current value; answer-based and attendance " +
        "criteria are judged at the end of each reporting period. 3) Optionally check with " +
        "makerble_preview_filtered_metric. 4) Create, with a display_name such as 'Session attendances — " +
        "Female, under 21'. A Change's version goes in its parent's column unless column is given; an " +
        "Indicator's goes under its parent's Outcome. Requires rights to edit the Project's metrics.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          parent_type: { type: "string", enum: ["Change", "Indicator"], description: "The kind of metric being filtered" },
          parent_id: { type: "number", description: "The Change or Indicator ID" },
          display_name: { type: "string" },
          column: {
            type: "string",
            enum: ["activities", "engagement", "potential", "behaviour", "growth"],
            description: "Changes only; defaults to the parent's column",
          },
          response_criteria: { type: "object", description: "Response Filters, see the description" },
          contact_criteria: { type: "object", description: "Contact Filters, see the description" },
        },
        required: ["project_id", "parent_type", "parent_id", "display_name"],
      },
      handler: ({ project_id, ...filtered_metric }) =>
        post(`/projects/${project_id}/filtered_metrics`, { filtered_metric }),
    },

    {
      name: "makerble_update_filtered_metric",
      description:
        "Rename a filtered version or replace its filters. response_criteria and contact_criteria, when " +
        "given, replace the stored ones ({} clears them). The metric it filters can't be changed. The " +
        "change applies on every Project and Scorecard Template it is on. Requires rights to edit the " +
        "Project's metrics.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          id: { type: "number", description: "The filtered version's ID" },
          display_name: { type: "string" },
          response_criteria: { type: "object" },
          contact_criteria: { type: "object" },
        },
        required: ["project_id", "id"],
      },
      handler: ({ project_id, id, ...filtered_metric }) =>
        patch(`/projects/${project_id}/filtered_metrics/${id}`, { filtered_metric }),
    },

    {
      name: "makerble_remove_filtered_metric",
      description:
        "Remove a filtered version from a Project (and its Albums). It is deleted once it is on no other " +
        "Project or Scorecard Template.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          id: { type: "number", description: "The filtered version's ID" },
        },
        required: ["project_id", "id"],
      },
      handler: async ({ project_id, id }) => {
        await del(`/projects/${project_id}/filtered_metrics/${id}`);
        return { removed: true, id, project_id };
      },
    },

    {
      name: "makerble_get_filtered_metric_results",
      description:
        "Get a filtered version's result on a Project or Album, as the Results Canvas shows it: number " +
        "(count of matching attendances or answers; a Numerical tracker's total) and unit, for a timeframe " +
        "ending at as_of. timeframe: period (since the previous Target Deadline), year_to_date (since the " +
        "Year Start) or all_time (default). as_of defaults to the next Target Deadline, or today. " +
        "Requires the right to see that Project's or Album's results.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The filtered version's ID" },
          project_id: { type: "number" },
          album_id: { type: "number", description: "The Album (Bundle) ID" },
          timeframe: { type: "string", enum: ["period", "year_to_date", "all_time"] },
          as_of: { type: "string", description: "YYYY-MM-DD" },
        },
        required: ["id"],
      },
      handler: ({ id, project_id, album_id, timeframe, as_of }) =>
        get(album_id ? `/albums/${album_id}/filtered_metrics/${id}/results` : `/projects/${project_id}/filtered_metrics/${id}/results`,
            { timeframe, as_of }),
    },

    // ── Progress maps (CP-9368) ───────────────────────────────────────────────
    {
      name: "makerble_get_map_settings",
      description:
        "Get how a metric's progress map (My Apps > Maps) is coloured and grouped: colours ('default' or " +
        "'custom'), the thresholds in use (ordered bands of {from, to, colour}; an area whose total falls in " +
        "a band is filled with its colour), the aggregation level the map opens at (Wards, Districts, " +
        "Counties, Regions, Countries or Continents; null means it opens at Wards, or at the shape type " +
        "of the updates), the levels allowed, and the colour of the boundary lines. The settings belong " +
        "to the metric and apply to its map wherever it is shown. Name the map as the Maps page does: a " +
        "Project or Album (Bundle), and the metric: metric_type 'Indicator' (a Progress Tracker) or " +
        "'Change' (an Engagement), which must have results on that Project's or Album's updates. " +
        "Requires the right to see the Project's or Album's results.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The Project the map is drawn from" },
          album_id: { type: "number", description: "Or the Album (Bundle) the map is drawn from" },
          metric_type: { type: "string", enum: ["Indicator", "Change"] },
          metric_id: { type: "number" },
        },
        required: ["metric_type", "metric_id"],
      },
      handler: (p) => get("/maps/settings", p),
    },

    {
      name: "makerble_set_map_thresholds",
      description:
        "Set a metric's progress map colours (My Apps > Maps > Metric Map Colours) and/or the aggregation " +
        "level the map opens at. thresholds replaces the custom bands and switches the map to them: an " +
        "ordered list of {from, to, colour} with whole numbers, each band starting one after the previous " +
        "ends (no gaps or overlaps, e.g. 0-9, 10-99, 100-999), at most 20 bands, colours as hex (#ffa300). " +
        "Each colour needs at least 3:1 contrast with the black boundary lines, so avoid dark colours; " +
        "pale-to-strong ramps of one hue read best. colours: 'default' switches back to Makerble's default " +
        "bands (the custom ones are kept). aggregation_level: Wards, Districts, Counties, Regions, " +
        "Countries or Continents. Anything left out is unchanged. Typical workflow: call " +
        "makerble_get_map_settings to see the current bands and the metric's totals scale, then set bands " +
        "that spread the expected totals. The change applies to the metric's map everywhere in the " +
        "organisation. Requires being an editor or reporter of the organisation or of the Project. " +
        "Returns the saved settings, or errors explaining what to fix.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The Project the map is drawn from" },
          album_id: { type: "number", description: "Or the Album (Bundle) the map is drawn from" },
          metric_type: { type: "string", enum: ["Indicator", "Change"] },
          metric_id: { type: "number" },
          colours: { type: "string", enum: ["default", "custom"] },
          thresholds: {
            type: "array",
            items: {
              type: "object",
              properties: {
                from: { type: "number" },
                to: { type: "number" },
                colour: { type: "string", description: "Hex, e.g. #ffa300" },
              },
              required: ["from", "to", "colour"],
            },
          },
          aggregation_level: {
            type: "string",
            enum: ["Wards", "Districts", "Counties", "Regions", "Countries", "Continents"],
          },
        },
        required: ["metric_type", "metric_id"],
      },
      handler: (p) => put("/maps/settings", p),
    },

    // ── Metrics ────────────────────────────────────────────────────────────────
    {
      name: "makerble_list_changes",
      description:
        "List all Changes (Activity & Participation custom KPIs). " +
        "Activity = col 1 of Progress Panel; Participation = col 2.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/changes", p),
    },

    {
      name: "makerble_create_engagement_tracker",
      description:
        "Call makerble_list_changes or makerble_search_library first and reuse a tracker that fits; only create " +
        "what's missing. Creates an Engagement Tracker (a participation Change; also called an Attendance " +
        "tracker): a yes/no record of whether a Contact took part, e.g. 'Attended the weekly session'. It is " +
        "made the same way as on the Create Metric page: hidden from other organisations and editable only by " +
        "the owning organisation's Organisation Editors. organisation_id must be an organisation (Charity) the " +
        "user belongs to; leave it out to make the user the owner. If the user's organisation or library " +
        "already has a tracker with the same or a near-identical name, nothing is created and you get a 409 " +
        "error listing the duplicates (id, type, name, owner): reuse one, or call again with force: true only " +
        "if none fits. Returns the new tracker: id, name, icon, stage_id, activity (false), participation " +
        "(true), owner_type, owner_id. To put it in a Survey, pass its id as activity_tracker_id in a question " +
        "of makerble_create_survey or makerble_update_survey.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "The Engagement Tracker's name, e.g. 'Attended the weekly session'" },
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it: one the user belongs to. Leave out to make the user the owner" },
          force: { type: "boolean", description: "True to create it even though a near-identical one exists (see the 409 response)" },
        },
        required: ["name"],
      },
      handler: ({ name, organisation_id, force }) =>
        post("/engagement_trackers", { name, owner_id: organisation_id, force }),
    },

    {
      name: "makerble_list_indicators",
      description:
        "List the Indicators (scale/binary/value) the signed-in user can see: their own, and those of every organisation where they are an editor, reporter or observer. Linked to Outcomes. Progress Panel cols 3–5. " +
        "The Indicator library shared by all organisations (the public library) is left out unless include_public_library is true, the same as the Indicator search in the Makerble app. " +
        "Set it when looking for an existing Indicator to reuse rather than listing the organisation's own.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
          include_public_library: {
            type: "boolean",
            description:
              "Also return public-library Indicators from other organisations. Default false.",
          },
        },
      },
      handler: (p) => get("/indicators", p),
    },

    {
      name: "makerble_get_indicator",
      description:
        "Get a single Indicator by ID with full detail. Returns not-found for an Indicator the signed-in user cannot see. " +
        "A public-library Indicator owned by another organisation is only returned when include_public_library is true.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number" },
          include_public_library: {
            type: "boolean",
            description:
              "Allow a public-library Indicator from another organisation to be returned. Default false.",
          },
        },
        required: ["id"],
      },
      handler: ({ id, include_public_library }) =>
        get(`/indicators/${id}`, { include_public_library }),
    },

    {
      name: "makerble_list_outcomes",
      description:
        "List the Outcomes the signed-in user can see: their own, those of every organisation where they are an editor, reporter or observer, and those used by one of their Projects. " +
        "Each has a stage (short/medium/long-term) placing it in Progress Panel cols 3–5. " +
        "The Outcome library shared by all organisations (the public library) is left out unless include_public_library is true. " +
        "Set it when looking for an existing Outcome to reuse rather than listing the organisation's own.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
          include_public_library: {
            type: "boolean",
            description:
              "Also return public-library Outcomes from other organisations. Default false.",
          },
        },
      },
      handler: (p) => get("/outcomes", p),
    },

    {
      name: "makerble_get_outcome",
      description:
        "Get a single Outcome by ID. Returns not-found for an Outcome the signed-in user cannot see. " +
        "A public-library Outcome owned by another organisation is only returned when include_public_library is true.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number" },
          include_public_library: {
            type: "boolean",
            description:
              "Allow a public-library Outcome from another organisation to be returned. Default false.",
          },
        },
        required: ["id"],
      },
      handler: ({ id, include_public_library }) =>
        get(`/outcomes/${id}`, { include_public_library }),
    },

    {
      name: "makerble_copy_metric",
      description:
        "Copy a metric: an Output (API: Change), an Outcome or an Indicator (Progress Tracker). " +
        "Use it when someone wants a new metric that starts from an existing one, e.g. the same indicator with different wording. " +
        "The copy is called \"Copy of <original name>\" (numbered, e.g. \"Copy of X (2)\", if that name is taken), has the same owner, " +
        "settings, survey question wording and levels, and is not added to any Project, Survey (Story Category) or Impact Framework. " +
        "A copied Indicator keeps the original's Outcomes; a copied Outcome keeps the original's Indicators. " +
        "Only someone who can edit the original may copy it. Returns { id, metric_class, name, owner_type, owner_id, copied_from_id }. " +
        "To rename the copy afterwards, edit it in Makerble (Edit Metric).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "ID of the metric to copy." },
          metric_class: {
            type: "string",
            enum: ["Change", "Indicator", "Outcome"],
            description: "What kind of metric it is: Change (an Output), Indicator or Outcome.",
          },
        },
        required: ["id", "metric_class"],
      },
      handler: ({ id, metric_class }) => post(`/metrics/${id}/copy`, { metric_class }),
    },

    {
      name: "makerble_list_outcome_indicators",
      description:
        "List all Outcome–Indicator pairings. Use to find the outcome_id to supply when creating story indicator responses.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/outcome_indicators", p),
    },

    // ── Add metric to (CP-559) ───────────────────────────────────────────────
    // project_id / bundle_id say whose results a Progress Board card shows. DELETE takes no body,
    // so they go in the query string for every call.
    {
      name: "makerble_list_metric_destinations",
      description:
        "Where a metric can be added: the options of the Add metric to popup in the Makerble app. " +
        "A metric is a Change (activity or participation KPI), an Outcome or an Indicator; a Cohort Tracker or Workflow Tracker (metric_type cohort_tracker / workflow_tracker) " +
        "can also be added, to 'projects' and 'impact_frameworks' only: each item then has column, the Impact Scorecard column it is in (null if it isn't there). " +
        "Without destination, returns the destination types offered for the metric, e.g. " +
        "[{key: 'projects', label: 'Projects'}, {key: 'impact_frameworks', label: 'Impact Frameworks'}, {key: 'surveys', label: 'Surveys'}, {key: 'collections', label: 'Collections'}]. " +
        "An Indicator also gets 'outcomes' (Outcomes it can be added to, i.e. made a child of) when you can edit an Outcome; " +
        "an Outcome you can edit gets 'indicators' (Indicators to make it the parent of). " +
        "A Collection is a curated set of metrics, surveys and other resources that people can browse and reuse. " +
        "An Impact Framework (Template) is a reusable set of metrics that can be applied to several Projects. " +
        "An Indicator is never added to a Project or Impact Framework directly, only through one of its Outcomes, so it has neither option (it can go in a Collection). " +
        "With destination (e.g. 'projects'), returns a page of the places of that type you can add the metric to, each with " +
        "added: true if the metric is already there. For projects, these are the open Projects whose metrics you can edit, " +
        "with their Organisation; for impact_frameworks, the Impact Frameworks you created (only their creator can edit them); for surveys, the Surveys (Story Categories) you can edit, with their owner; for collections, your own Collections and those of Organisations you are an editor of, with their owner; for outcomes, the Outcomes you can edit; " +
        "for indicators, the Indicators you can see (your own, your Organisations' and the public library), with their indicator_type. " +
        "for progress_boards, the open Progress Boards you created or are a Board Admin of, with board_type 'managed' or 'basic'. " +
        "Progress Boards are only offered for a Change or an Indicator (a board has no Outcome card), and only when you pass project_id (a Project) or bundle_id (an Album, the API's Bundle) whose results the board's card will show. " +
        "Pass q to search outcomes or indicators by name. Each item has removable: false when it can't be removed here: a Survey that already asks the metric, " +
        "or an Outcome/Indicator link that stories have already used. Use before makerble_add_metric_to or makerble_remove_metric_from to find the target_id.",
      inputSchema: {
        type: "object",
        properties: {
          metric_type: { type: "string", enum: ["change", "outcome", "indicator", "cohort_tracker", "workflow_tracker"] },
          metric_id: { type: "number" },
          destination: { type: "string", description: "A key from the list of destination types: 'projects', 'impact_frameworks', 'surveys', 'collections', 'outcomes', 'indicators' or 'progress_boards'" },
          project_id: { type: "number", description: "For progress_boards: the Project whose results the card shows" },
          bundle_id: { type: "number", description: "For progress_boards: the Album (Bundle) whose results the card shows, instead of a Project" },
          q: { type: "string", description: "Search by name (outcomes and indicators only)" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
        },
        required: ["metric_type", "metric_id"],
      },
      handler: ({ metric_type, metric_id, destination, ...params }) =>
        get(`/metrics/${metric_type}/${metric_id}/destinations${destination ? `/${destination}` : ""}`, params),
    },

    {
      name: "makerble_add_metric_to",
      description:
        "Add a metric (Change, Outcome or Indicator) to a Project, an Impact Framework or a Collection, the same as the Add metric to popup in the Makerble app. " +
        "On a Project (destination 'projects') it goes in the Impact Scorecard column of its own stage, after the " +
        "metrics already there, as on Edit Project Metrics; it is also added to the Project's Default Survey and, if the Organisation uses one, its " +
        "default Progress Board. Requires rights to edit the Project's metrics. On an Impact Framework (destination 'impact_frameworks') it goes in " +
        "its own stage, which is added to the framework if missing; you must have created the framework. In a Collection (destination 'collections', " +
        "which also takes an Indicator) it goes at the end; you must own the Collection or edit the Organisation that owns it. " +
        "On a Survey (destination 'surveys', a Story Category) it becomes the last, optional question; a scale Indicator is Single Choice, " +
        "and an Outcome adds each of its Indicators (as a grid when they share answer choices); you must be able to edit the Survey. " +
        "With destination 'outcomes' (metric_type indicator) or 'indicators' (metric_type outcome), it makes the Outcome a parent of the Indicator; " +
        "you must be able to edit the Outcome. " +
        "A Cohort or Workflow Tracker goes on a Project (only its own Organisation's) or an Impact Framework in the column you pass: " +
        "'activities', 'engagement' (the default), 'potential', 'behaviour' or 'growth'. " +
        "On a Progress Board (destination 'progress_boards', a Change or an Indicator only, with project_id or bundle_id) it becomes the board's last card, showing that Project's or Album's results; " +
        "you must have created the board or be one of its Board Admins. Leave out target_id to create a new Managed Progress Board " +
        "named \"<your name>'s Progress Board\" for the Project's Organisation with the card on it; this returns {added: true, data: {id, name}}. " +
        "An Outcome added to a Project or Impact Framework brings all of its Indicators (Metrics) unless you pass indicator_ids: " +
        "then only those Indicators of the Outcome are added, and Indicators added to the Outcome later don't join that Project. " +
        "Use makerble_list_outcome_indicators to see the Outcome's Indicators; scale Indicators that share a List make the Outcome's " +
        "spider plot, so pick at least 3 of them together. An id that isn't an Indicator of the Outcome you can see is refused and nothing is added. " +
        "Workflow: (1) makerble_list_metric_destinations with destination 'projects' to find the Project's id (target_id) " +
        "(or the Impact Framework's id) and check it isn't already added. (2) makerble_add_metric_to. Returns {added: true}.",
      inputSchema: {
        type: "object",
        properties: {
          metric_type: { type: "string", enum: ["change", "outcome", "indicator", "cohort_tracker", "workflow_tracker"] },
          metric_id: { type: "number" },
          destination: { type: "string", enum: ["projects", "impact_frameworks", "surveys", "collections", "outcomes", "indicators", "progress_boards"] },
          target_id: { type: "number", description: "The id of the Project (or other destination) to add it to. Leave out only for progress_boards, to create a new board" },
          column: { type: "string", enum: ["activities", "engagement", "potential", "behaviour", "growth"], description: "For a Cohort or Workflow Tracker: the Impact Scorecard column to put it in (default engagement)" },
          project_id: { type: "number", description: "For progress_boards: the Project whose results the card shows" },
          bundle_id: { type: "number", description: "For progress_boards: the Album (Bundle) whose results the card shows, instead of a Project" },
          indicator_ids: {
            type: "array",
            items: { type: "number" },
            description: "For an Outcome added to projects or impact_frameworks: only these of its Indicators (Metrics). Leave out to add all of them",
          },
        },
        required: ["metric_type", "metric_id", "destination"],
      },
      handler: ({ metric_type, metric_id, destination, target_id, project_id, bundle_id, column, indicator_ids }) =>
        post(metricDestinationPath(metric_type, metric_id, destination, target_id, { project_id, bundle_id, column }),
          indicator_ids ? { indicator_ids } : null),
    },

    {
      name: "makerble_remove_metric_from",
      description:
        "Remove a metric from a Project, an Impact Framework, a Collection or a Progress Board, the same as removing it in the Add metric to popup. " +
        "For a Progress Board, pass the same project_id or bundle_id as when adding: only that Project's or Album's card is removed. " +
        "A Survey's questions can't be removed this way (edit the Survey instead). For outcomes/indicators, it unlinks the Indicator from the Outcome, which is refused once stories have recorded the Indicator under that Outcome. " +
        "Requires the same rights as adding it. Stories already recorded against the metric are kept. Returns {added: false}.",
      inputSchema: {
        type: "object",
        properties: {
          metric_type: { type: "string", enum: ["change", "outcome", "indicator", "cohort_tracker", "workflow_tracker"] },
          metric_id: { type: "number" },
          destination: { type: "string", enum: ["projects", "impact_frameworks", "surveys", "collections", "outcomes", "indicators", "progress_boards"] },
          target_id: { type: "number", description: "The id of the Project (or other destination) to remove it from" },
          project_id: { type: "number", description: "For progress_boards: the Project whose card to remove" },
          bundle_id: { type: "number", description: "For progress_boards: the Album (Bundle) whose card to remove" },
        },
        required: ["metric_type", "metric_id", "destination", "target_id"],
      },
      handler: ({ metric_type, metric_id, destination, target_id, project_id, bundle_id }) =>
        del(metricDestinationPath(metric_type, metric_id, destination, target_id, { project_id, bundle_id })),
    },

    // ── Story metric sub-resources ─────────────────────────────────────────────
    {
      name: "makerble_list_story_changes",
      description:
        "List Story Changes — per-story metric totals. Filter by story_id.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          story_id: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/story_changes", p),
    },

    {
      name: "makerble_list_story_indicator_beneficiaries",
      description:
        "List Story Indicator Beneficiary records — per-contact indicator responses. Filter by story_id.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          story_id: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/story_indicator_beneficiaries", p),
    },

    // ── Dropdowns (Ratio Sets / Sub Ratios) ────────────────────────────────────
    {
      name: "makerble_list_dropdown_fields",
      description:
        "List all Dropdown/List fields (Ratio Sets). Type 'identity' = Contact Bio Forms; 'progress' = Scale Indicators. " +
        "To find a Dropdown, pass search: it matches the Dropdown's name, its answer choices (Sub Ratios), and the places it is used " +
        "(Contact Bio Forms, Project Templates and Event Forms in your organisations, choice trackers (Scale Indicators) built on it, " +
        "and the Surveys (Story Categories) those trackers are in), ignoring case. Returns the same paginated list, narrowed.",
      inputSchema: {
        type: "object",
        properties: {
          search: { type: "string", description: "Text to look for in the Dropdown's name, answer choices or places used" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/ratio_sets", p),
    },

    {
      name: "makerble_list_answer_choices",
      description:
        "List answer choices (Sub Ratios) within Dropdown/List fields. " +
        "Filter by ratio_set_ids. Use returned IDs as sub_ratio_id in story indicator responses.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          ratio_set_ids: { type: "array", items: { type: "number" } },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: ({ ratio_set_ids, ...p }) =>
        get("/sub_ratios", { ...p, ...(ratio_set_ids ? { ratio_set_ids } : {}) }),
    },

    {
      name: "makerble_get_dropdown_records_populated",
      description:
        "See which records hold answers from a Dropdown field (a Ratio Set, also called a List), before deleting " +
        "or replacing it. Use the id from makerble_list_dropdown_fields. Returns title, deletable (true once the " +
        "Dropdown is in no form and no record holds its answers, as Manage Dropdowns' Delete requires) and records: " +
        "for each record type (Contacts, Stories, Projects, Events, Surveys, Ideas), organisations (id, name and " +
        "count of those records in each organisation the user is an Organisation Admin of) and external_usage, true " +
        "if records in other organisations hold its answers (not counted). Counts only, no records. Shown as " +
        "'Records populated' in a Dropdown's Actions on Manage Dropdowns.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Dropdown's (Ratio Set's) id" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/ratio_sets/${id}/records_populated`),
    },

    // ── Signup Pages / Offline Collector ────────────────────────────────────────
    {
      name: "makerble_list_signup_pages",
      description:
        "List the Signup Pages (Referral Link Details in the API) the user can see: public forms people fill in " +
        "to sign themselves (and their family) up, which create Contacts (Beneficiaries) in a Project. Organisation " +
        "Editors see all their organisation's Signup Pages; Project Editors, Reporters and Observers see those that " +
        "collect into their Projects. Returns what the Manage Sign-up Pages table shows: id, name, organisation, " +
        "type (fixed: each person is an individual, A, B, C, in a fixed order; flexible: people are added per " +
        "audience (Beneficiary Role), in any number and order), status and active, public_link, emails_enabled, " +
        "created_by/at and last_updated_by/updated_at, and individuals: for each individual or audience, its label, " +
        "audience, Contact Form (Beneficiary Category), project, project status (Beneficiary State), surveys " +
        "(Story Categories) with any wave, and send_emails (whether a confirmation email goes to that person). " +
        "Includes deactivated Signup Pages. Use makerble_get_signup_page_offline_definition for one Signup Page's " +
        "fields and full Send Emails settings. To find a Signup Page by name, pass search (part of the name, any " +
        "case), as the search box on Manage Signup Pages does. Paginated; use last_synced_datetime for incremental sync.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Only this organisation's Signup Pages." },
          search: { type: "string", description: "Only Signup Pages whose name contains this text, in any case." },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200." },
          last_synced_datetime: { type: "string", description: "Only Signup Pages changed after this ISO 8601 time." },
        },
      },
      handler: (p) => get("/referral_link_details", p),
    },

    {
      name: "makerble_list_relationship_categories",
      description:
        "List an organisation's Relationship Categories: the kinds of relationship Contacts (Beneficiaries) can have " +
        "with each other, each with two sides, e.g. School & Pupil or Mother & Son (parent_title and child_title). " +
        "Use an id with makerble_create_signup_page (fixed) or makerble_create_permitted_relationship. Any member of the " +
        "organisation can list them. counts_as_household says whether Contacts linked by the category are counted as " +
        "one household (family), e.g. Parent & Child or Partner & Partner. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, parent_title, child_title, counts_as_household, created_at, updated_at }] }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/relationship_categories", p),
    },

    {
      name: "makerble_create_relationship_category",
      description:
        "Create a Relationship Category: a kind of relationship Contacts (Beneficiaries) can have with each other, " +
        "with two sides, e.g. Parent & Child or Client & Emergency Contact (parent_title and child_title). This is " +
        "'New Relationship Type' on the organisation's Relationship Types page. " +
        "\nWhen it's needed: a fixed Signup Page (makerble_create_signup_page, type fixed) that signs up several " +
        "people at once (e.g. a child and their parent) connects them with a Relationship Category, so the " +
        "organisation must have one first. Flexible Signup Pages also need audiences (Contact Roles) and permitted " +
        "relationships. " +
        "\nAlways call makerble_list_relationship_categories first and reuse a category that already fits. The same " +
        "pair of titles can't exist twice in an organisation, whatever their case: the API then answers 422 with " +
        "errors ['Already exists'] and existing_id, the id of the one already there; use that id instead. " +
        "\nSet counts_as_household to true for a family relationship (e.g. Parent & Child, Partner & Partner): " +
        "Contacts linked by it, directly or through other Contacts, are then counted as one household. " +
        "\nOnly organisation editors (Organisation Admins) may create them; anyone else gets 403. " +
        "Returns the category: { id, parent_title, child_title, counts_as_household, created_at, updated_at }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          parent_title: { type: "string", description: "The first side, e.g. Parent" },
          child_title: { type: "string", description: "The second side, e.g. Child" },
          counts_as_household: { type: "boolean", description: "Whether Contacts linked by this category count as one household. Defaults to false." },
        },
        required: ["parent_title", "child_title"],
      },
      handler: (p) => post("/relationship_categories", p),
    },

    {
      name: "makerble_update_relationship_category",
      description:
        "Change a Relationship Category: its titles (parent_title, child_title) or whether it counts as a household " +
        "(counts_as_household). This is 'Edit' on the organisation's Relationship Types page. " +
        "\nUse it to mark the family relationships an organisation uses (e.g. Parent & Child, Partner & Partner) so " +
        "that Contacts linked by them, directly or through other Contacts, are counted as one household. Households " +
        "are recalculated in the background within a few minutes. Get the id from makerble_list_relationship_categories. " +
        "\nOnly organisation editors (Organisation Admins) may change them; anyone else gets 403. Renaming to a pair of " +
        "titles that already exists answers 422. " +
        "Returns the category: { id, parent_title, child_title, counts_as_household, created_at, updated_at }.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Relationship Category" },
          parent_title: { type: "string", description: "The new first side, e.g. Parent" },
          child_title: { type: "string", description: "The new second side, e.g. Child" },
          counts_as_household: { type: "boolean", description: "Whether Contacts linked by this category count as one household" },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/relationship_categories/${id}`, body),
    },

    {
      name: "makerble_list_audiences",
      description:
        "List an organisation's audiences (Contact Roles; Beneficiary Roles), e.g. Participant, Parent or Volunteer, " +
        "as on its Audiences page, by name. Each lists the Contact Types (Beneficiary Types: Person, Organisation, ...) " +
        "it is for. A flexible Signup Page (makerble_create_signup_page, type flexible) signs people up as audiences, " +
        "and a permitted relationship (makerble_list_permitted_relationships) says which audiences may be on each side " +
        "of a Relationship Category. Any member of the organisation can list them. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, name, color, contact_types: [{ id, name }], " +
        "created_at, updated_at }] }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/audiences", p),
    },

    {
      name: "makerble_create_audience",
      description:
        "Create an audience (Contact Role; Beneficiary Role), e.g. Participant or Parent: the role a Contact " +
        "(Beneficiary) has in the organisation. This is 'New Audience' on the Audiences page. " +
        "\nWhen it's needed: a flexible Signup Page signs each person up as an audience, and needs a permitted " +
        "relationship between them. Order for a flexible Signup Page: (1) a Relationship Category " +
        "(makerble_list_relationship_categories / makerble_create_relationship_category); (2) the audiences on each " +
        "side (this tool); (3) a permitted relationship between them (makerble_create_permitted_relationship); " +
        "(4) makerble_create_signup_page. " +
        "\nAlways call makerble_list_audiences first and reuse one that fits: names aren't unique, so creating " +
        "'Parent' twice makes two audiences. color is one of the approved colours (the first, #f96d67, if left out): " +
        "#f96d67 #f31208 #bc1204 #f92915 #f26f21 #ff6800 #e59200 #ffa300 #62a837 #71c240 #2b800e #36ac9a #2e9283 " +
        "#226c61 #225f85 #2e85bc #3596d6 #063262 #ac3898 #6c235f #620a4d #8c1b6d #d07db7 #a81e6a #e82a92 #8e0132. " +
        "contact_type_id links it to a Contact Type (Beneficiary Type, e.g. Person or Organisation; " +
        "makerble_list_contact_types); Person if left out. " +
        "\nOnly organisation editors (Organisation Admins) may create them; anyone else gets 403. " +
        "Returns the audience: { id, name, color, contact_types: [{ id, name }], created_at, updated_at }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          name: { type: "string", description: "e.g. Participant" },
          color: { type: "string", description: "One of the approved colours, e.g. #ac3898. Optional." },
          contact_type_id: { type: "number", description: "The Contact Type (Beneficiary Type) it is for. Optional; Person if left out." },
        },
        required: ["name"],
      },
      handler: (p) => post("/audiences", p),
    },

    {
      name: "makerble_list_permitted_relationships",
      description:
        "List an organisation's permitted relationships (Role-holder Relationships), as on its Role-holder " +
        "Relationships page: for a Relationship Category (e.g. Parent & Child), which audience (Contact Role; " +
        "Beneficiary Role) may be on its parent side and which on its child side, and which of the category's titles " +
        "each may hold. A flexible Signup Page can only sign people up as audiences that have one. " +
        "relationship_category_id narrows it to one category. Only organisation editors (Organisation Admins) can list " +
        "them; anyone else gets 403. " +
        "Returns { page, page_size, page_count, total_count, data: [{ id, relationship_category: { id, parent_title, " +
        "child_title }, parent_audience: { id, name }, child_audience: { id, name }, parent_audience_titles, " +
        "child_audience_titles, created_at, updated_at }] }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          relationship_category_id: { type: "number", description: "Only those for this Relationship Category" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/permitted_relationships", p),
    },

    {
      name: "makerble_create_permitted_relationship",
      description:
        "Create a permitted relationship (Role-holder Relationship): say which audience (Contact Role; Beneficiary " +
        "Role) may be on each side of a Relationship Category, e.g. Parent on the parent side of Parent & Child and " +
        "Participant on the child side. This is 'New Role-holder Relationship' on the Role-holder Relationships page. " +
        "\nWhen it's needed: a flexible Signup Page (makerble_create_signup_page, type flexible) can only sign people " +
        "up as audiences with a permitted relationship between them. Order: (1) a Relationship Category " +
        "(makerble_list_relationship_categories / makerble_create_relationship_category); (2) the two audiences " +
        "(makerble_list_audiences / makerble_create_audience); (3) this tool; (4) makerble_create_signup_page. " +
        "\nAlways call makerble_list_permitted_relationships first (with relationship_category_id) and reuse one " +
        "that fits. By default the parent audience holds the category's parent_title and the child audience its " +
        "child_title; parent_audience_titles / child_audience_titles choose others, from the category's two titles " +
        "only (e.g. ['Brother', 'Sister'] for an audience that may be either side). " +
        "\nThe category and both audiences must be the organisation's own (404 otherwise). Only organisation " +
        "editors (Organisation Admins) may create them; anyone else gets 403. " +
        "Returns the permitted relationship, in the same shape as makerble_list_permitted_relationships.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          relationship_category_id: { type: "number", description: "The Relationship Category" },
          parent_audience_id: { type: "number", description: "The audience on the category's parent side (Audience A)" },
          child_audience_id: { type: "number", description: "The audience on the category's child side (Audience B)" },
          parent_audience_titles: { type: "array", items: { type: "string" }, description: "Optional: which of the category's titles the parent audience may hold" },
          child_audience_titles: { type: "array", items: { type: "string" }, description: "Optional: which of the category's titles the child audience may hold" },
        },
        required: ["relationship_category_id", "parent_audience_id", "child_audience_id"],
      },
      handler: (p) => post("/permitted_relationships", p),
    },

    {
      name: "makerble_create_signup_page",
      description:
        "Make a Signup Page (Referral Link Detail in the API): a public form people fill in to sign themselves, and " +
        "often their family, up; each person becomes a Contact (Beneficiary) in a Project. Makes it as the New Signup " +
        "Page screen does, active unless active is false, and returns it with its public_link. Only Organisation " +
        "Editors can. There are two types. FIXED (type: fixed): Individual A is the person signing up (project_id, " +
        "beneficiary_state_id = project status (Beneficiary State), contact_form_id = Contact Form (Beneficiary " +
        "Category), surveys); each entry in individuals adds Individual B, C, ... in that order, related to Individual A " +
        "through a Relationship Category (relationship is its parent or child title, e.g. \"Child\"). Prerequisite: the " +
        "organisation has at least one Relationship Category. FLEXIBLE (type: flexible): each entry in audiences is an " +
        "audience (Beneficiary Role) respondents can add any number of people as, in any order (e.g. several children). " +
        "Prerequisite: each audience is a role with a permitted relationship (role-holder relationship) in the " +
        "organisation. Every Project, Contact Form, Relationship Category and audience must be the organisation's, and " +
        "each survey (Story Category) one its Project collects, with an optional wave_id of that survey; otherwise the " +
        "422 errors name each problem. Workflow: (1) makerble_list_signup_pages to check the organisation doesn't " +
        "already have this Signup Page. (2) makerble_list_projects, makerble_list_contact_bio_forms and " +
        "makerble_list_surveys for the ids. (3) makerble_create_signup_page. (4) Optionally " +
        "makerble_set_signup_page_emails for its confirmation emails. Set allow_finish_later: true when people will " +
        "need to save a long Signup Page part-way through: they then get a Save & Finish Later button and a resume link " +
        "(unfinished forms are deleted 30 days after they were last saved).",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation" },
          name: { type: "string" },
          type: { type: "string", enum: ["fixed", "flexible"] },
          active: { type: "boolean", description: "Default true" },
          project_id: { type: "number", description: "Individual A's Project (fixed); for flexible, defaults to the first audience's" },
          beneficiary_state_id: { type: "number", description: "Project status people are added with, e.g. Enrolled or Waiting List" },
          contact_form_id: { type: "number", description: "Individual A's Contact Form (Beneficiary Category)" },
          surveys: {
            type: "array",
            description: "Surveys the Project collects, each with an optional wave",
            items: { type: "object", properties: { id: { type: "number" }, wave_id: { type: "number" } }, required: ["id"] },
          },
          description: { type: "string" },
          thank_you_message: { type: "string" },
          allow_finish_later: { type: "boolean", description: "Default false. Let people save the Signup Page part-way through and finish it later from a resume link (Allow people to save this form and finish it later)" },
          individuals: {
            type: "array",
            description: "Fixed only: Individual B, C, ... in order",
            items: {
              type: "object",
              properties: {
                relationship_category_id: { type: "number" },
                relationship: { type: "string", description: "The Relationship Category's parent or child title for this individual" },
                project_id: { type: "number" },
                beneficiary_state_id: { type: "number" },
                contact_form_id: { type: "number" },
                surveys: { type: "array", items: { type: "object", properties: { id: { type: "number" }, wave_id: { type: "number" } } } },
              },
            },
          },
          audiences: {
            type: "array",
            description: "Flexible only: one per audience (Beneficiary Role)",
            items: {
              type: "object",
              properties: {
                beneficiary_role_id: { type: "number" },
                project_id: { type: "number" },
                beneficiary_state_id: { type: "number" },
                contact_form_id: { type: "number" },
                surveys: { type: "array", items: { type: "object", properties: { id: { type: "number" }, wave_id: { type: "number" } } } },
              },
            },
          },
        },
        required: ["charity_id", "name", "type"],
      },
      handler: (body) => post("/referral_link_details", body),
    },

    {
      name: "makerble_get_signup_page",
      description:
        "Get one Signup Page (Referral Link Detail in the API) with every setting makerble_update_signup_page can " +
        "change. Returns what makerble_list_signup_pages does (name, type, active, public_link, and individuals, each " +
        "with its label, Contact Form, project, project status and surveys) plus description (the introduction at the " +
        "top), thank_you_message, allow_finish_later, allow_referrer, referrer, see_summary, display_project_image, " +
        "hide_add_another, delete_abandoned_contacts, after_signup_url, deactivated_url and event_guests. Use it before " +
        "changing a Signup Page. For the questions people answer, use makerble_get_signup_page_offline_definition.",
      inputSchema: {
        type: "object",
        properties: {
          signup_page_id: { type: "number", description: "The Signup Page (Referral Link Detail) ID" },
        },
        required: ["signup_page_id"],
      },
      handler: ({ signup_page_id }) => get(`/referral_link_details/${signup_page_id}`),
    },

    {
      name: "makerble_update_signup_page",
      description:
        "Change a Signup Page (Referral Link Detail in the API), as the Edit Signup Page screen does. The page is " +
        "public, so changes show straight away to anyone with its link. Send only what should change: settings and " +
        "people left out stay as they are. Only Organisation Editors can. Workflow: (1) makerble_list_signup_pages to " +
        "find it. (2) makerble_get_signup_page to see its type, settings and people's labels. (3) This tool. " +
        "FIXED pages: Individual A is the page itself, so change their project_id, beneficiary_state_id (project " +
        "status), contact_form_id and surveys at the top level; the other people are in individuals. FLEXIBLE pages: " +
        "everyone is in audiences, and those top-level fields are refused. In individuals or audiences, an entry with a " +
        "label changes that person, one without a label adds someone and one with remove: true takes that person off " +
        "(confirm with the user first). The type can't be changed. Every project, Contact Form, Relationship Category and audience must be the " +
        "organisation's, and each survey one its project collects. Everything is saved or nothing is, and 422 errors " +
        "name each problem. Returns the Signup Page as makerble_get_signup_page does. For confirmation emails use " +
        "makerble_set_signup_page_emails.",
      inputSchema: {
        type: "object",
        properties: {
          signup_page_id: { type: "number", description: "The Signup Page (Referral Link Detail) ID" },
          name: { type: "string" },
          active: { type: "boolean", description: "Switch the Signup Page on or off" },
          description: { type: ["string", "null"], description: "The introduction at the top of the page" },
          thank_you_message: { type: ["string", "null"] },
          project_id: { type: "number", description: "Fixed only: Individual A's Project" },
          beneficiary_state_id: { type: "number", description: "Fixed only: the project status Individual A is added with" },
          contact_form_id: { type: "number", description: "Fixed only: Individual A's Contact Form (Beneficiary Category)" },
          surveys: { type: "array", description: "Replaces the current surveys. [] for none", items: { type: "object", properties: { id: { type: "number" }, wave_id: { type: "number" } }, required: ["id"] } },
          allow_finish_later: { type: "boolean", description: "Let people save it part-way through and finish it later" },
          allow_referrer: { type: "boolean", description: "Allow the referrer to be stored" },
          referrer: { type: ["string", "null"], description: "Fixed only: the label of the person who is the referrer, or null" },
          see_summary: { type: "boolean", description: "Show people a summary of their answers at the end" },
          display_project_image: { type: "boolean", description: "Fixed only: show the Project's image at the top" },
          hide_add_another: { type: "boolean", description: "Fixed only: hide the Add another button on the thank-you page" },
          delete_abandoned_contacts: { type: "boolean", description: "Delete the contacts when someone doesn't finish the page's surveys" },
          after_signup_url: { type: ["string", "null"], description: "Web page people go to after signing up; null for the standard thank-you page" },
          deactivated_url: { type: ["string", "null"], description: "Web page people go to when the page is deactivated; null for the standard one" },
          event_guests: { type: "array", items: { type: "string" }, description: "Labels of the people added as guests when the page is used for an event. Replaces the list" },
          individuals: {
            type: "array",
            description: "Fixed only: people to change, add or remove",
            items: {
              type: "object",
              properties: {
                label: { type: "string", description: "The person to change, as makerble_get_signup_page returns it, e.g. \"Individual B\". Leave out to add someone" },
                remove: { type: "boolean", description: "Take this person off the Signup Page" },
                relationship_category_id: { type: "number" },
                relationship: { type: "string", description: "The Relationship Category's parent or child title for this individual" },
                project_id: { type: "number" },
                beneficiary_state_id: { type: "number" },
                contact_form_id: { type: "number" },
                surveys: { type: "array", description: "Replaces the current surveys. [] for none", items: { type: "object", properties: { id: { type: "number" }, wave_id: { type: "number" } }, required: ["id"] } },
              },
            },
          },
          audiences: {
            type: "array",
            description: "Flexible only: audiences to change, add or remove",
            items: {
              type: "object",
              properties: {
                label: { type: "string", description: "The person to change, as makerble_get_signup_page returns it, e.g. \"Individual B\". Leave out to add someone" },
                remove: { type: "boolean", description: "Take this person off the Signup Page" },
                beneficiary_role_id: { type: "number" },
                project_id: { type: "number" },
                beneficiary_state_id: { type: "number" },
                contact_form_id: { type: "number" },
                surveys: { type: "array", description: "Replaces the current surveys. [] for none", items: { type: "object", properties: { id: { type: "number" }, wave_id: { type: "number" } }, required: ["id"] } },
              },
            },
          },
        },
        required: ["signup_page_id"],
      },
      handler: ({ signup_page_id, ...body }) => patch(`/referral_link_details/${signup_page_id}`, body),
    },

    {
      name: "makerble_get_signup_page_offline_definition",
      description:
        "Get the Form Definition for a Signup Page (Referral Link Detail) — its contact form " +
        "and survey fields, skip logic, branding, and settings, in the same JSON shape the " +
        "Offline Collector app uses. Useful for inspecting or testing a Signup Page's offline " +
        "form before it goes out to field workers. Uses your own Makerble credentials, and only " +
        "works for Signup Pages belonging to an organisation you have access to. Does not include " +
        "the offline submission bearer token — that's only issued to the offline device itself. " +
        "When any Send Emails email is switched on, it also returns send_emails: for each individual " +
        "(or audience) whether its confirmation email is on and, if so, the subject_line, message_body, " +
        "merge_tags (the {{Field name}} personalisation tags, each with the Contact Form field's id and " +
        "field_type, or null if no field matches), recipient_fields (the email fields it is sent to) and " +
        "included_individuals (whose submitted details are added); and the same for additional_recipients " +
        "(fixed email addresses, whose emails aren't personalised). Without send_emails, no email is on.",
      inputSchema: {
        type: "object",
        properties: {
          signup_page_id: { type: "number", description: "The Signup Page (Referral Link Detail) ID" },
        },
        required: ["signup_page_id"],
      },
      handler: ({ signup_page_id }) => get(`/referral_link_details/${signup_page_id}/definition`),
    },

    {
      name: "makerble_set_signup_page_emails",
      description:
        "Set the Send Emails settings of a Signup Page (Referral Link Detail): the confirmation email each person " +
        "who is signed up receives once the Signup Page is completed, and an email to Additional Recipients (fixed " +
        "addresses such as the office). Saves what the Send Emails screen saves. Only Organisation Editors can do this, " +
        "and the organisation must have email messaging switched on in Preferences (otherwise a 422 says so). " +
        "Workflow: (1) makerble_get_signup_page_offline_definition to see the individuals' labels (\"Individual A\", " +
        "\"Individual B\", or a flexible Signup Page's audience person names), each Contact Form's fields, and any " +
        "current send_emails. (2) Pick each individual's email field(s) (fields of type email_address) for " +
        "recipient_field_ids. (3) Call this tool. Personalise subject_line and message_body (HTML) with {{Field name}} " +
        "merge tags naming the individual's Contact Form fields, e.g. {{name}}; Additional Recipients' emails aren't " +
        "personalised. included_individuals adds those individuals' submitted answers to the email. Individuals you " +
        "leave out keep their settings; enabled: false switches an email off. Everything is saved or nothing is. " +
        "Returns send_emails as the definition shows it.",
      inputSchema: {
        type: "object",
        properties: {
          signup_page_id: { type: "number", description: "The Signup Page (Referral Link Detail) ID" },
          individuals: {
            type: "array",
            description: "Confirmation emails to the people signed up, one per individual or audience",
            items: {
              type: "object",
              properties: {
                label: { type: "string", description: "The individual's label from the definition, e.g. \"Individual A\"" },
                enabled: { type: "boolean" },
                subject_line: { type: "string", description: "May contain {{Field name}} merge tags" },
                message_body: { type: "string", description: "HTML. May contain {{Field name}} merge tags" },
                recipient_field_ids: { type: "array", items: { type: "number" }, description: "Email fields on this individual's Contact Form to send to" },
                include_submission_details: { type: "boolean", description: "Add the submitted answers of included_individuals" },
                included_individuals: { type: "array", items: { type: "string" }, description: "Labels of the individuals whose answers are added" },
              },
              required: ["label"],
            },
          },
          additional_recipients: {
            type: "object",
            description: "The email to fixed addresses, e.g. the organisation's office",
            properties: {
              enabled: { type: "boolean" },
              recipients: { type: "array", items: { type: "string" }, description: "Email addresses" },
              subject_line: { type: "string" },
              message_body: { type: "string", description: "HTML" },
              include_submission_details: { type: "boolean" },
              included_individuals: { type: "array", items: { type: "string" } },
            },
          },
        },
        required: ["signup_page_id"],
      },
      handler: ({ signup_page_id, ...body }) => put(`/referral_link_details/${signup_page_id}/email_settings`, body),
    },

    {
      name: "makerble_sync_offline_signup_submission",
      description:
        "Submit a completed offline Signup Page response — the same call an Offline Collector " +
        "device makes once it regains connectivity. Mainly useful for testing the offline flow " +
        "end-to-end (e.g. simulating a field worker's submission). Requires a submission_token " +
        "(the submission_credential.token from an offline Form Definition fetch), not your own " +
        "Makerble login. idempotency_key should be a fresh UUID per submission — retrying the " +
        "same key returns the original result rather than creating duplicates. Use `primary` + " +
        "`related_people` for a structured Signup Page, or `roles` for a personalised one — " +
        "never both. Every answer object is keyed by field id from the Form Definition, not name.",
      inputSchema: {
        type: "object",
        properties: {
          submission_token: { type: "string", description: "submission_credential.token from the offline Form Definition" },
          idempotency_key: { type: "string", description: "A fresh UUID v4, generated once per completed submission" },
          definition_version: { type: "string", description: "The definition_version the cached Form Definition was fetched with" },
          primary: {
            type: "object",
            description: "For a structured Signup Page: the primary person's answers",
            properties: {
              contact_form_answers: { type: "object", description: "Keyed by field id" },
              survey_answers: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    story_category_id: { type: "number" },
                    answers: { type: "object", description: "Keyed by field id" },
                  },
                },
              },
            },
          },
          related_people: {
            type: "array",
            description: "For a structured Signup Page: additional related people, each identified by referral_link_relationship_detail_id",
            items: {
              type: "object",
              properties: {
                referral_link_relationship_detail_id: { type: "number" },
                contact_form_answers: { type: "object" },
                survey_answers: { type: "array", items: { type: "object" } },
              },
            },
          },
          roles: {
            type: "array",
            description: "For a personalised Signup Page instead of primary/related_people — one entry per person, identified by referral_link_beneficiary_role_detail_id",
            items: {
              type: "object",
              properties: {
                referral_link_beneficiary_role_detail_id: { type: "number" },
                contact_form_answers: { type: "object" },
                survey_answers: { type: "array", items: { type: "object" } },
              },
            },
          },
        },
        required: ["submission_token", "idempotency_key", "definition_version"],
      },
      handler: ({ submission_token, ...body }) =>
        postBearer("/referral_submissions", body, submission_token),
    },

    // ── Framework Sets (CP-8774) ───────────────────────────────────────────────
    {
      name: "makerble_list_framework_sets",
      description:
        "List the Framework Sets an Organisation can use. A Framework Set groups Impact Frameworks " +
        "(called templates in the API) into one thing an Organisation reports its contribution towards, " +
        "e.g. 'UN Sustainable Development Goals' holds the 17 SDG Impact Frameworks; others are TOMs, a " +
        "funder's outcomes framework or the Organisation's own strategy. Each set names its two levels " +
        "(e.g. Goal › Target): level 1 is an Impact Framework, level 2 an Outcome inside it. Returns live " +
        "sets available to the Organisation (every-organisation sets, its Networks' sets and its own) and " +
        "the drafts the user can edit, with availability (platform | network | charity), the frameworks " +
        "in order (template_id, name, short_code, colours) and value_source.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID; the user must belong to it" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/framework_sets", p),
    },

    {
      name: "makerble_get_framework_set",
      description:
        "Get one Framework Set by ID: its levels, who can use it, its Impact Frameworks in order " +
        "(template_id, name, position, short_code, colour, text_colour) and, when value_source is " +
        "'set_values', the Financial Value it defines for each Outcome (financial_values).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/framework_sets/${id}`),
    },

    {
      name: "makerble_create_framework_set",
      description:
        "Create a Framework Set from Impact Frameworks (templates). availability decides who can use it: " +
        "'charity' (only the Organisation in charity_id; needs an Organisation admin), 'network' (every " +
        "Organisation in network_id; needs that Network's admin) or 'platform' (every Organisation; " +
        "System Access users only). frameworks is the ordered list of existing Impact Frameworks; " +
        "new_frameworks names new, empty Impact Frameworks to create and add at the end (e.g. one per " +
        "Objective). value_source is 'organisation_values' (each Organisation's own Financial Values, the " +
        "default) or 'set_values' (values defined in the set per Outcome, and optionally per Outcome's own " +
        "Indicator, set later with makerble_update_framework_set). level3_singular/plural name each " +
        "Outcome's own Indicators, e.g. 'Measure' for the TOM System. status 'draft' hides it from people " +
        "who can't edit it.\n" +
        "Workflow: (1) makerble_list_framework_sets to avoid duplicating an existing set. " +
        "(2) makerble_create_framework_set. (3) Link the Organisation's own Indicators to the set's " +
        "Outcomes so its Stories count towards them.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation the user is acting for" },
          name: { type: "string" },
          availability: { type: "string", enum: ["platform", "network", "charity"] },
          network_id: { type: "number", description: "Required when availability is 'network'" },
          level1_singular: { type: "string", description: "e.g. Goal" },
          level1_plural: { type: "string", description: "e.g. goals" },
          level2_singular: { type: "string", description: "e.g. Target" },
          level2_plural: { type: "string", description: "e.g. targets" },
          level3_singular: { type: "string", description: "e.g. Measure (default Indicator)" },
          level3_plural: { type: "string", description: "e.g. measures (default indicators)" },
          value_source: { type: "string", enum: ["organisation_values", "set_values"] },
          version_label: { type: "string", description: "e.g. '2025 review'" },
          supersedes_id: { type: "number", description: "The Framework Set this version replaces" },
          status: { type: "string", enum: ["draft", "live"] },
          frameworks: {
            type: "array",
            description: "Impact Frameworks in order",
            items: {
              type: "object",
              properties: {
                template_id: { type: "number" },
                short_code: { type: "string", description: "e.g. '4' or 'O1'" },
                colour: { type: "string", description: "Hex colour, e.g. '#C5192D'" },
                text_colour: { type: "string", description: "Hex colour, e.g. '#FFFFFF'" },
              },
              required: ["template_id"],
            },
          },
          new_frameworks: { type: "array", items: { type: "string" }, description: "Names of new Impact Frameworks" },
        },
        required: ["charity_id", "name", "availability"],
      },
      handler: (p) => post("/framework_sets", p),
    },

    {
      name: "makerble_update_framework_set",
      description:
        "Update a Framework Set the user can edit. Only the fields sent change, except that frameworks " +
        "(when sent) replaces the whole ordered list and financial_values (when sent) replaces the " +
        "Financial Values chosen for the set. financial_values are used when value_source is " +
        "'set_values'. Give a row an indicator_id to value one of the Outcome's own Indicators (e.g. a " +
        "TOMs Measure); a Story counting as that Indicator then uses its value instead of the Outcome's. " +
        "Find Outcome IDs with makerble_list_outcomes, an Outcome's own Indicators with " +
        "makerble_list_outcome_indicators, and Financial Values the Organisation can use in Makerble.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number" },
          charity_id: { type: "number", description: "The Organisation the user is acting for" },
          name: { type: "string" },
          availability: { type: "string", enum: ["platform", "network", "charity"] },
          network_id: { type: "number" },
          level1_singular: { type: "string" },
          level1_plural: { type: "string" },
          level2_singular: { type: "string" },
          level2_plural: { type: "string" },
          level3_singular: { type: "string" },
          level3_plural: { type: "string" },
          value_source: { type: "string", enum: ["organisation_values", "set_values"] },
          version_label: { type: "string" },
          supersedes_id: { type: "number" },
          status: { type: "string", enum: ["draft", "live"] },
          frameworks: {
            type: "array",
            items: {
              type: "object",
              properties: {
                template_id: { type: "number" },
                short_code: { type: "string" },
                colour: { type: "string" },
                text_colour: { type: "string" },
              },
              required: ["template_id"],
            },
          },
          new_frameworks: { type: "array", items: { type: "string" } },
          financial_values: {
            type: "array",
            items: {
              type: "object",
              properties: {
                outcome_id: { type: "number" },
                indicator_id: {
                  type: "number",
                  description: "Optional: one of the Outcome's own Indicators; omit for the Outcome's own value",
                },
                financial_value_id: { type: "number" },
              },
              required: ["outcome_id", "financial_value_id"],
            },
          },
        },
        required: ["id", "charity_id"],
      },
      handler: ({ id, ...body }) => patch(`/framework_sets/${id}`, body),
    },

    // ── Linked indicators (CP-8774) ───────────────────────────────────────────
    {
      name: "makerble_list_framework_links",
      description:
        "List an Organisation's Linked indicators. A Linked indicator is one of the Organisation's own " +
        "Indicators (progress trackers) linked to an Outcome inside a Framework Set, e.g. its 'Bootcamp " +
        "completions' Indicator linked to SDG Target 4.4. Every Story recorded against that Indicator " +
        "then counts towards the Outcome, in every project (all_projects: true) or only the projects " +
        "in project_ids. Returns indicator_name, outcome_title, framework_indicator_id and " +
        "framework_indicator_name (which of the Outcome's own Indicators it counts as, if any), project_ids " +
        "and all_projects.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID; the user must belong to it" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/framework_links", p),
    },

    {
      name: "makerble_link_indicator_to_framework",
      description:
        "Link one of an Organisation's Indicators to an Outcome (e.g. an SDG Target) in a Framework Set the " +
        "Organisation can use, so its Stories count towards that Outcome. The Indicator must be one the " +
        "Organisation owns or uses in its projects. Leave project_ids empty to count it in every project, " +
        "or list the projects it should count in; linking again with more projects adds them. Optionally " +
        "give framework_indicator_id: which of the Outcome's own Indicators the Organisation's Indicator " +
        "counts as (e.g. the TOMs Measure 'NT1: Local direct employees (FTE)' under a TOMs Outcome). In a " +
        "set with its own Financial Values, Stories are then valued at that Indicator's value. It can't be " +
        "changed on an existing link: remove the link first. Requires an Organisation admin.\n" +
        "Workflow: (1) makerble_list_framework_sets to choose a set. (2) makerble_get_framework_set for its " +
        "Impact Frameworks (template_id), then find the Outcome ID inside the right framework, e.g. with " +
        "makerble_list_outcomes. (3) Optionally makerble_list_outcome_indicators for that Outcome's own " +
        "Indicators. (4) makerble_list_indicators for the Organisation's Indicator. " +
        "(5) makerble_link_indicator_to_framework.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          indicator_id: { type: "number" },
          outcome_id: { type: "number", description: "An Outcome in one of the set's Impact Frameworks" },
          framework_indicator_id: {
            type: "number",
            description: "Optional: one of the Outcome's own Indicators that this Indicator counts as",
          },
          project_ids: { type: "array", items: { type: "number" }, description: "Empty or omitted: every project" },
        },
        required: ["charity_id", "indicator_id", "outcome_id"],
      },
      handler: (p) => post("/framework_links", p),
    },

    {
      name: "makerble_unlink_indicator",
      description:
        "Remove one of an Organisation's Linked indicators (by its id from makerble_list_framework_links). " +
        "Stories recorded against the Indicator stop counting towards that Outcome. Requires an " +
        "Organisation admin.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Linked indicator ID" },
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
        },
        required: ["id", "charity_id"],
      },
      handler: async ({ id, charity_id }) => {
        await del(`/framework_links/${id}?charity_id=${encodeURIComponent(charity_id)}`);
        return { deleted: true, id };
      },
    },

    {
      name: "makerble_explore_financial_values",
      description:
        "Search the Financial Values you may use, or read one in full. A Financial Value is a published money value " +
        "for an outcome, e.g. \"Moving into work: £1,234 a year\" from HACT, that a project puts against its Metrics " +
        "(Changes and Indicators) on its Financial Value calculator to show the value its work creates. Its amount is " +
        "per person, in the currency of its country. You see your own, your organisations', those shared with you " +
        "and those shared with everyone: the same ones the calculator lets you choose. Check here before " +
        "makerble_create_financial_value so you don't create a duplicate.\n" +
        "With id, returns that Financial Value. Otherwise returns { page, page_size, page_count, total_count, data: [{ id, " +
        "name, code, amount, currency, year, country, category { id, name } (its Methodology), sources [{ id, name }], " +
        "publisher, short_description, calculation_description, verified, owner_type ('Organisation' or 'User'), " +
        "owner_id, privacy, project_ids, formula, localised, national_amount, created_at, updated_at }] }, by name. " +
        "A localised Financial Value (localised: true) depends on where the work happens or the industry: its formula " +
        "names factors from makerble_list_regions_and_industries, e.g. (industry.gva_multiplier - 1) * region.regional_gva, " +
        "and each project values it with its own Region and Industry (see makerble_get_project_settings); " +
        "national_amount (the same as amount) applies where no Region or Industry is set. privacy is who may use it: " +
        "only_project_colleagues (only in project_ids), only_charity_colleagues, charity_plus_network or everyone. " +
        "verified means Makerble has checked it. Errors: 404 for one you may not use.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "Read this Financial Value. Leave out to search." },
          search: { type: "string", description: "Part of the name or code, case-insensitive, e.g. \"employment\"" },
          category_id: { type: "number", description: "Only this Methodology (Financial Value Category)" },
          source_id: { type: "number", description: "Only those from this Source, e.g. HACT" },
          country_id: { type: "number", description: "Only those for this country" },
          verified: { type: "boolean", description: "true for only those Makerble has checked, false for only unchecked ones" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
          last_synced_datetime: { type: "string", description: "Only those changed since this time (ISO 8601)" },
        },
      },
      handler: ({ id, ...params }) => (id ? get(`/financial_values/${id}`) : get("/financial_values", params)),
    },

    {
      name: "makerble_create_financial_value",
      description:
        "Create a Financial Value: a published money value per person for an outcome, e.g. \"Moving into work: " +
        "£1,234 a year\", that a project can put against its Metrics with makerble_set_project_financial_values. " +
        "Search makerble_explore_financial_values first: if a suitable one exists, use it instead. Its amount is in the " +
        "currency of its country. category, sources and country are names that must already exist in Makerble; if " +
        "one doesn't match, nothing is made and the error says which, so ask the user for the right name. It belongs " +
        "to the organisation you name (one you are an Organisation Admin of), or to you if you name none. privacy " +
        "says who may use it; give project_ids only for 'Project colleagues only'. " +
        "Returns the new Financial Value, as makerble_explore_financial_values does. Errors: 403 for an organisation " +
        "you can't edit; 422 with errors for anything else, and existing_id when its owner already has a Financial " +
        "Value with this name.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "What it values, e.g. \"Moving into work\"" },
          amount: { type: "number", description: "The value per person, a number with no currency symbol, e.g. 1234.5" },
          year: { type: "number", description: "The year the value applies to, e.g. 2023" },
          country: { type: "string", description: "The country it applies to, by name, e.g. \"United Kingdom\". Sets its currency." },
          privacy: {
            type: "string",
            enum: ["Project colleagues only", "Organisation colleagues only", "Network & organisation colleagues only", "Everyone"],
            description: "Who may use it",
          },
          organisation_id: { type: "number", description: "The organisation that will own it. Leave out to make it your own." },
          project_ids: { type: "array", items: { type: "number" }, description: "Project colleagues only: the projects whose colleagues may use it" },
          code: { type: "string", description: "A reference code of letters and numbers only, e.g. \"HACT123\"" },
          category: { type: "string", description: "The name of its Methodology (Financial Value Category)" },
          sources: { type: "array", items: { type: "string" }, description: "Names of the Sources it comes from, e.g. \"HACT\"" },
          publisher: { type: "string", description: "The web address of the source" },
          short_description: { type: "string", description: "One or two sentences on what it values" },
          calculation_description: { type: "string", description: "How the value was calculated; simple HTML allowed" },
          formula: {
            type: "string",
            description: "Only for a localised Financial Value, whose amount depends on the Region or Industry: arithmetic " +
              "(numbers, + - * / and brackets) over factors named dimension.key, e.g. \"region.median_wage\" or " +
              "\"(industry.gva_multiplier - 1) * region.regional_gva\". List the factors with makerble_list_regions_and_industries. " +
              "amount is then the national amount, used where no Region or Industry is set.",
          },
        },
        required: ["name", "amount", "year", "country", "privacy"],
      },
      handler: (p) => post("/financial_values", p),
    },

    {
      name: "makerble_set_project_financial_values",
      description:
        "See or change which Financial Values a project puts against its Metrics on its Financial Value calculator " +
        "(project, More Options, Financial Values), and the financial value its work has created. Each Metric " +
        "(a Change or an Indicator the project tracks or records in its Stories) can have several Financial Values; " +
        "the project's financial value is each Metric's result times the amounts of its Financial Values, as on the " +
        "Financial Calculator tile, added up separately for each currency. Only a Project Manager or Organisation " +
        "Admin of the project may use this.\n" +
        "attach puts Financial Values against Metrics (it also turns on the project's Financial Calculator); detach " +
        "takes them off by attachment id. Leave both out to just read. Attaching one that is already there only " +
        "changes its colour. A Financial Value shared with Project colleagues only can only be used in its projects.\n" +
        "Workflow: (1) makerble_get_project or makerble_list_indicators for the project's Metric ids; " +
        "(2) makerble_explore_financial_values (or makerble_create_financial_value); (3) this tool.\n" +
        "Returns { project_id, financial_calculator_enabled, totals: [{ currency, symbol, amount }], page, page_size, " +
        "page_count, total_count, data: [{ id (the attachment id), metric_type, metric_id, metric_name, color, " +
        "financial_value { id, name, amount, currency }, quantity (the Metric's result), sub_total, created_at }] }, " +
        "plus errors[] for any attach or detach that was refused. Errors: 403 if you can't use the calculator; 404 " +
        "for a project outside your organisations.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The project" },
          attach: {
            type: "array",
            description: "Financial Values to put against Metrics",
            items: {
              type: "object",
              properties: {
                metric_type: { type: "string", enum: ["Change", "Indicator"] },
                metric_id: { type: "number" },
                financial_value_id: { type: "number", description: "From makerble_explore_financial_values" },
                color: { type: "string", description: "Optional hex colour for the Metric's slice, e.g. \"#36ac9a\"" },
              },
              required: ["metric_type", "metric_id", "financial_value_id"],
            },
          },
          detach: { type: "array", items: { type: "number" }, description: "Attachment ids (data[].id) to take off" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
        },
        required: ["project_id"],
      },
      handler: async ({ project_id, attach = [], detach = [], page, per_page }) => {
        const path = `/projects/${project_id}/financial_values`;
        const errors = [];
        for (const item of attach) {
          try {
            await post(path, item);
          } catch (error) {
            errors.push({ attach: item, error: error.message });
          }
        }
        for (const id of detach) {
          try {
            await del(`${path}/${id}`);
          } catch (error) {
            errors.push({ detach: id, error: error.message });
          }
        }
        const result = await get(path, { page, per_page });
        return errors.length ? { ...result, errors } : result;
      },
    },

    {
      name: "makerble_get_framework_contribution",
      description:
        "Get an Organisation's contribution to a Framework Set (e.g. the UN Sustainable Development Goals): " +
        "the figures on its Contribution page. A Story counts towards an Outcome (e.g. SDG Target 4.4) when it " +
        "records a value against an Indicator inside that Outcome as a Core indicator, or against one of the " +
        "Organisation's Linked indicators (see makerble_list_framework_links) in a project the link covers. " +
        "Use it to answer 'which SDGs does our work contribute to?' for the whole Organisation, one project " +
        "or one Album (bundle_id), over a period.\n" +
        "Returns summary { frameworks_contributed, frameworks_total, stories, reached (distinct Contacts), " +
        "entries, financial_value } with each Story, Contact and entry counted once for the whole set, and " +
        "frameworks[] (each Impact Framework, e.g. an SDG Goal, with its stories and the outcomes[] it has a " +
        "contribution to, each with indicators[] and their membership core/linked, stories, reached and " +
        "financial_value). Framework and Outcome figures overlap, so never add them up into a total; use " +
        "summary instead. Never add figures across different Framework Sets.\n" +
        "Workflow: makerble_list_framework_sets to choose the set, then this tool.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Framework Set ID" },
          charity_id: { type: "number", description: "The Organisation (Charity) ID; the user must belong to it" },
          project_id: { type: "number", description: "Only count Stories in this project" },
          bundle_id: { type: "number", description: "Only count Stories in the projects of this Album (Bundle)" },
          period: {
            type: "string",
            enum: ["all_time", "last_12_months", "financial_year", "custom"],
            description: "Default all_time. financial_year starts on 5 April. custom uses from and to.",
          },
          from: { type: "string", description: "First day of a custom period (YYYY-MM-DD)" },
          to: { type: "string", description: "Last day of a custom period (YYYY-MM-DD)" },
        },
        required: ["id", "charity_id"],
      },
      handler: ({ id, ...params }) => get(`/framework_sets/${id}/contribution`, params),
    },

    {
      name: "makerble_migrate_framework_links",
      description:
        "Copy an Organisation's Linked indicators onto a new version of a Framework Set. A version is a set " +
        "whose supersedes_id names the set it replaces (e.g. 'SDGs 2025 review' replacing 'SDGs'). Each link " +
        "on the old version is carried across wherever the new version has the same Outcome, or one with " +
        "the same title, keeping its project scope. The old links stay, so past reports don't change. " +
        "Returns carried[] and not_carried[] (links with no matching Outcome, to re-link by hand with " +
        "makerble_link_indicator_to_framework). Requires an Organisation admin.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The new version's Framework Set ID" },
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
        },
        required: ["id", "charity_id"],
      },
      handler: ({ id, charity_id }) => post(`/framework_sets/${id}/migrate_links`, { charity_id }),
    },

    // ── Event Formats ──────────────────────────────────────────────────────────
    // ── Events ─────────────────────────────────────────────────────────────────
    {
      name: "makerble_list_events",
      description:
        "List the events the user can see, soonest first — the same events as Makerble's Manage Events " +
        "page. An event is a session, class, appointment or other gathering run within a Project. A recurring " +
        "series of events starts with a 'master' event followed by its 'subsequent' events; one-off events " +
        "have event_type 'one-off'. Organisation Admins see every event in their organisation; other users see " +
        "the events of projects they edit and events they are an Event Manager or Event Worker at. " +
        "Filters: charity_id (one organisation), project_id, event_category_id (Event Format, e.g. Workshops — " +
        "find ids with makerble_list_event_formats), event_type, start_date / end_date (YYYY-MM-DD; the event " +
        "starts between them), master_event_id (every event in one recurring series), and form_field_filters: " +
        "the answers on the event's Event Creation Form (its custom fields and Dropdowns), e.g. every event whose " +
        "Activity Dropdown is Archery. Call makerble_list_event_filter_fields first for the filter keys, then pass " +
        "an object of key => value: text for a Text / Email Address field (contains, ignoring case), digits for a " +
        "Telephone field, 'yes' or 'no' for a Tickbox / Attachment / Signature field, <key>_from and/or <key>_to " +
        "for a Number, Date (YYYY-MM-DD) or Time (HH:MM) range, and a list of answer choice ids for a Dropdown " +
        "(the event matches if it has any of them). Several keys must all match. sort orders the whole list by " +
        "those fields: a sort_key from makerble_list_event_filter_fields followed by asc or desc, several " +
        "comma-separated; blank answers come last. Each item returns id, " +
        "name, start_datetime, end_datetime, timezone, location, event_type, master_event_id, project {id, name}, " +
        "event_category {id, name} (the Event Format), guests_count (guests are Contacts), managers_count and " +
        "workers_count. Use makerble_get_event for an event's full details. " +
        "Paginated: returns { page, page_size, page_count, total_count, data }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Only this Organisation's (Charity's) events" },
          project_id: { type: "number", description: "Only this Project's events" },
          event_category_id: { type: "number", description: "Only events of this Event Format (event_category)" },
          event_type: { type: "string", enum: ["one-off", "master", "subsequent"], description: "master = first event of a recurring series; subsequent = the rest of the series" },
          start_date: { type: "string", description: "Only events starting on or after this date (YYYY-MM-DD)" },
          end_date: { type: "string", description: "Only events starting on or before this date (YYYY-MM-DD)" },
          master_event_id: { type: "number", description: "Only the events of the recurring series this master event starts" },
          form_field_filters: {
            type: "object",
            description:
              "Event Creation Form answers to match, keyed by the filter_keys of makerble_list_event_filter_fields, " +
              "e.g. { \"custom_field_12\": \"archery\", \"custom_field_15_from\": 5, \"ratio_set_7\": [31, 32] }",
            additionalProperties: {
              oneOf: [{ type: "string" }, { type: "number" }, { type: "array", items: { type: "number" } }],
            },
          },
          sort: { type: "string", description: "e.g. 'custom_field_12 desc' or 'ratio_set_7 asc, custom_field_15 desc'. Default: soonest first" },
          page: { type: "number" },
          per_page: { type: "number", description: "Events per page. Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only events changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/events", p),
    },

    {
      name: "makerble_list_event_filter_fields",
      description:
        "List the fields events can be filtered and sorted by with makerble_list_events: the custom fields and " +
        "Dropdowns (ratio sets) on the Event Creation Forms of the user's organisations' Event Formats " +
        "(event categories) — the 'Event Creation Form fields' section of the Filter Events panel on Makerble's " +
        "Manage Events page. Use it when someone wants to find events by what was recorded about them, e.g. 'all " +
        "the archery sessions' or 'events for ages 5 to 10'. Each item returns key, id, name, data_type (text, " +
        "email_address, telephone, number, date, time, tickbox, file (Attachment), signature or dropdown), " +
        "filter_keys (the keys to use in form_field_filters; a Number, Date or Time field has <key>_from and " +
        "<key>_to), filter_hint (what value to send) and sort_key (for sort). A Dropdown's filter takes answer " +
        "choice (sub ratio) ids: pass dropdown_id with that item's id, and optionally query with part of a " +
        "name, to list its answer choices [{id, name}] alphabetically instead. " +
        "Paginated: returns { page, page_size, page_count, total_count, data }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Only this Organisation's (Charity's) Event Creation Forms" },
          dropdown_id: { type: "number", description: "List this Dropdown's answer choices instead of the fields" },
          query: { type: "string", description: "With dropdown_id: only answer choices whose name contains this" },
          page: { type: "number" },
          per_page: { type: "number", description: "Items per page. Default 10, max 200" },
        },
      },
      handler: ({ dropdown_id, ...p }) =>
        dropdown_id ? get(`/event_filter_fields/${dropdown_id}/choices`, p) : get("/event_filter_fields", p),
    },

    {
      name: "makerble_get_event",
      description:
        "Get one event's full details, as shown on its event page and Edit Event page in Makerble. Returns the " +
        "fields from makerble_list_events plus: can_edit and can_delete (whether this user may change or delete " +
        "it); for a master event (the first of a recurring series) recurring_schedule {rule, description} such as " +
        "'Weekly on Tuesdays', recurring_end_date and series_events_count; custom_fields [{id, name, value}] and " +
        "dropdowns [{id, name, answer_choices: [{id, name}]}] from its Event Format (Dropdown = ratio set, answer " +
        "choice = sub ratio); signup_page {id, name} (the Signup Page / referral link detail people register " +
        "through); self_check_in {survey, wave} (the Survey / story category guests answer when they check " +
        "themselves in, also called Kiosk); capacity (guest and worker limits, whether sign-up continues once " +
        "the event is full, the Guest Status ids (event states) new sign-ups get, messages, timesheet settings); " +
        "listing (whether it appears in Events Catalogues, location, description, image); and links " +
        "{self_check_in, signup, signup_and_self_check_in} — web addresses to share with guests, null when the " +
        "event has no such page. event_surveys lists its event surveys (CP-9015): { id, survey_id, survey_name, timing, " +
        "source ('category' from its Event Format or 'event' added to this event), scheduled_send_at, sent_count, " +
        "responded_count }. A user who can't see the event gets 403; another organisation's event, 404.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/events/${id}`),
    },

    {
      name: "makerble_list_project_event_formats",
      description:
        "List the Event Formats (event_category in the API) a user can create events with in one Project — " +
        "the formats Makerble's Create Event form offers for that Project. An Event Format is a template for " +
        "events, e.g. Workshops or Drop-in Sessions. This is also how to find out whether the user may create " +
        "events in the Project: if they can't (the Project has events turned off, or they aren't an " +
        "Organisation Admin, a Project Manager, or a Project Reporter / Observer chosen as an Event Creator), " +
        "it returns 403. Each item returns id, name and is_default. First step of creating an event: pick a " +
        "format here, then call makerble_get_event_form with its id. " +
        "Paginated: returns { page, page_size, page_count, total_count, data }.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The Project the event will belong to" },
          page: { type: "number" },
          per_page: { type: "number", description: "Event Formats per page. Default 10, max 200" },
        },
        required: ["project_id"],
      },
      handler: ({ project_id, ...p }) => get(`/projects/${project_id}/event_categories`, p),
    },

    {
      name: "makerble_get_event_form",
      description:
        "Get everything Makerble's Create Event (or Edit Event) form offers once an Event Format is chosen in a " +
        "Project, so you know what to ask the user and which ids to send when creating or editing the event. " +
        "Returns: fields — the format's fields in order, each with name, kind ('event_attribute' for name / " +
        "start_datetime / end_datetime, 'custom_field', or 'dropdown'), field_id (the custom field or Dropdown " +
        "id), data_type (e.g. text, number, date, tickbox, ward, datetime, dropdown), mandatory, " +
        "validation_hint (the rule a custom field's answer must follow) and, for a Dropdown (ratio set), " +
        "dropdown {choice: single_choice | unlimited_choice | limited_choice, choice_limit, options: [{id, " +
        "name}]} (options are answer choices / sub ratios); self_check_in {enabled, surveys, waves} — whether " +
        "the format has Self Check-in (Kiosk) and the Project's Surveys (story categories; send their " +
        "project_story_category_id) and their Waves (send the wave's id as wave_id) to choose from; signup_pages [{id, " +
        "name}] — the Project's Signup Pages (referral link details) people can register through; " +
        "guest_statuses [{id, name}] — the Guest Statuses (event states) a Signup Page can put people into, " +
        "in order, the first being the default; event_roles {enabled, guests, event_managers_and_workers}. " +
        "Workflow: makerble_list_project_event_formats → this tool → create the event. Pass event_id to get " +
        "the Edit Event form for an existing event. Returns 403 if the user can't create events in the " +
        "Project (or can't edit the event), 404 if the Event Format isn't available in the Project.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The Project the event belongs to" },
          event_category_id: { type: "number", description: "The chosen Event Format id, from makerble_list_project_event_formats" },
          event_id: { type: "number", description: "Only when editing: the event being edited" },
        },
        required: ["project_id", "event_category_id"],
      },
      handler: ({ project_id, ...p }) => get(`/projects/${project_id}/event_form`, p),
    },

    {
      name: "makerble_create_event",
      description:
        "Create an event — a session, class, appointment or other gathering — in a Project, as Makerble's " +
        "Create Event form does. Workflow: (1) find a Project (makerble_list_projects); (2) list the Event " +
        "Formats you can use there with makerble_list_project_event_formats (a 403 means the user can't create " +
        "events in that Project); (3) get the form for the chosen format with makerble_get_event_form; (4) ask " +
        "the user for the mandatory fields and any choices, then call this tool with the ids the form returned. " +
        "For a recurring series pass recurring_schedule and recurring_end_date: Makerble creates the master " +
        "event (the first of the series) and every subsequent event up to that date. The user becomes the Event " +
        "Manager unless manager_ids is given. Every id is checked against the form, and all problems come back " +
        "together as a 422 { errors: [...] } — fix them and try again. Returns the new event as makerble_get_event " +
        "does. Not supported: an event image, and adding guests (Contacts) — add guests separately.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The Project the event belongs to" },
          event_category_id: { type: "number", description: "The Event Format (event category), from makerble_list_project_event_formats" },
          name: { type: "string" },
          start_datetime: { type: "string", description: "ISO 8601, e.g. 2030-01-08T18:00. Without an offset it is a local time in timezone" },
          end_datetime: { type: "string", description: "ISO 8601, after start_datetime" },
          timezone: { type: "string", description: "IANA time zone name, e.g. Europe/London. Defaults to the user's. Daylight saving is handled by Makerble" },
          location: { type: "string" },
          custom_fields: { type: "object", description: "Custom field id => value, using field_id from makerble_get_event_form. Dates YYYY-MM-DD, times HH:MM, tickboxes true/false" },
          dropdowns: { type: "object", description: "Dropdown (ratio set) id => array of answer choice (sub ratio) ids, within the Dropdown's choice rule" },
          manager_ids: { type: "array", items: { type: "number" }, description: "Event Managers (user ids of colleagues in the Project or organisation). At least one" },
          worker_ids: { type: "array", items: { type: "number" }, description: "Event Workers (user ids of colleagues in the Project or organisation)" },
          signup_page_id: { type: ["number", "null"], description: "A Signup Page (referral link detail) from the form's signup_pages, or null for none" },
          guest_status_for_signup_id: { type: "number", description: "Guest Status (event state) for people who sign up while there is space; from the form's guest_statuses" },
          self_check_in: { type: ["object", "null"], description: "{ project_story_category_id, wave_id } from the form's self_check_in surveys and waves, or null for none. Only when the Event Format has Self Check-in on" },
          capacity: { type: "object", description: "{ guests: 'fixed'|'unlimited', max_guests, allow_signup_after_full, guest_status_after_full_id, confirmation_message_after_full, thank_you_message, workers: 'fixed'|'unlimited', max_workers, timesheets_for_workers, timesheets_for_guests }. For a waiting list (guests 'fixed' and allow_signup_after_full true), guest_status_after_full_id is required: the Guest Status for people who sign up once the event is full. It must be one of the Event Format's Guest Statuses other than its default_guest_status_id (from makerble_get_event_format), or the event is refused." },
          listing: { type: "object", description: "{ listing_enabled, description (HTML) } — the public event listing for Events Catalogues. Needs a Signup Page" },
          recurring_schedule: {
            type: "object",
            description: "For a recurring series: { frequency: 'daily'|'weekly'|'monthly'|'yearly', interval (default 1), days_of_week: ['tuesday', ...] for weekly, days_of_month: [1, 15, -1 for last] for monthly }",
          },
          recurring_end_date: { type: "string", description: "YYYY-MM-DD, the last day of the series. Required with recurring_schedule" },
        },
        required: ["project_id", "event_category_id", "name", "start_datetime", "end_datetime"],
      },
      handler: (p) => post("/events", p),
    },

    {
      name: "makerble_update_event",
      description:
        "Change an event, as Makerble's Edit Event page does. Only the fields you pass change; Dropdowns you " +
        "don't mention keep their answers. Get valid ids from makerble_get_event_form with event_id. For a " +
        "master event (the first of a recurring series), pass apply_to: 'all_events_in_series' to apply the " +
        "change to every event in the series (the default, 'this_event', changes only this one). Locked, as on " +
        "the Edit Event page: the Project, a series' time zone, and a master event's start and end times. " +
        "To change a series' Recurring Schedule or Recurring End Date, use makerble_change_event_series. " +
        "Returns the event as makerble_get_event does; problems come back together as a 422 { errors: [...] }. Needs " +
        "permission to edit the event (403 otherwise).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          event_category_id: { type: "number", description: "A different Event Format, from makerble_list_project_event_formats" },
          name: { type: "string" },
          start_datetime: { type: "string", description: "ISO 8601, e.g. 2030-01-08T18:00. Without an offset it is a local time in timezone" },
          end_datetime: { type: "string", description: "ISO 8601, after start_datetime" },
          timezone: { type: "string", description: "IANA time zone name, e.g. Europe/London. Defaults to the user's. Daylight saving is handled by Makerble" },
          location: { type: "string" },
          custom_fields: { type: "object", description: "Custom field id => value, using field_id from makerble_get_event_form. Dates YYYY-MM-DD, times HH:MM, tickboxes true/false" },
          dropdowns: { type: "object", description: "Dropdown (ratio set) id => array of answer choice (sub ratio) ids, within the Dropdown's choice rule" },
          manager_ids: { type: "array", items: { type: "number" }, description: "Event Managers (user ids of colleagues in the Project or organisation). At least one" },
          worker_ids: { type: "array", items: { type: "number" }, description: "Event Workers (user ids of colleagues in the Project or organisation)" },
          signup_page_id: { type: ["number", "null"], description: "A Signup Page (referral link detail) from the form's signup_pages, or null for none" },
          guest_status_for_signup_id: { type: "number", description: "Guest Status (event state) for people who sign up while there is space; from the form's guest_statuses" },
          self_check_in: { type: ["object", "null"], description: "{ project_story_category_id, wave_id } from the form's self_check_in surveys and waves, or null for none. Only when the Event Format has Self Check-in on" },
          capacity: { type: "object", description: "{ guests: 'fixed'|'unlimited', max_guests, allow_signup_after_full, guest_status_after_full_id, confirmation_message_after_full, thank_you_message, workers: 'fixed'|'unlimited', max_workers, timesheets_for_workers, timesheets_for_guests }. For a waiting list (guests 'fixed' and allow_signup_after_full true), guest_status_after_full_id is required: the Guest Status for people who sign up once the event is full. It must be one of the Event Format's Guest Statuses other than its default_guest_status_id (from makerble_get_event_format), or the event is refused." },
          listing: { type: "object", description: "{ listing_enabled, description (HTML) } — the public event listing for Events Catalogues. Needs a Signup Page" },
          apply_to: { type: "string", enum: ["this_event", "all_events_in_series"], description: "For a master event: also change every event in its series" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => patch(`/events/${id}`, p),
    },

    {
      name: "makerble_preview_event_series_change",
      description:
        "Preview what a new Recurring Schedule or Recurring End Date would do to a recurring series of " +
        "events, without changing anything, as Makerble's Edit Event Series page shows before saving. Pass the " +
        "id of the master event (the first event of the series; event_type 'master' in makerble_get_event). " +
        "Leave out recurring_schedule or recurring_end_date to keep its current value. Returns " +
        "recurring_schedule (with a plain-English description), recurring_end_date, required_dates (every " +
        "date the new schedule needs, with event_id of the event already on it, or exists: false for one that " +
        "would be created) and no_longer_fitting_events (events that don't fit the new schedule, with " +
        "has_stories and has_timesheets). Step 1 of 2: show the user the no_longer_fitting_events, warn " +
        "them about any with Stories or timesheets, ask which to keep and which to delete, then call " +
        "makerble_change_event_series. Needs permission to edit the event (403 otherwise).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The master event's id" },
          recurring_schedule: { type: "object", description: "{ frequency: 'daily'|'weekly'|'monthly'|'yearly', interval (every N; default 1), days_of_week (weekly: e.g. ['tuesday']), days_of_month (monthly: e.g. [1, -1], -1 is the last day) }" },
          recurring_end_date: { type: "string", description: "New Recurring End Date, YYYY-MM-DD" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => post(`/events/${id}/series_schedule_preview`, p),
    },

    {
      name: "makerble_change_event_series",
      description:
        "Change a recurring series' Recurring Schedule and/or Recurring End Date, as Makerble's Edit Event " +
        "Series page does. Step 2 of 2: call makerble_preview_event_series_change first with the same " +
        "values. Every event in its no_longer_fitting_events must be listed in keep_event_ids or " +
        "delete_event_ids (ask the user; deleting an event also deletes what is recorded against it), or " +
        "nothing changes and you get a 422. Events for the new dates are created, and the series is " +
        "renumbered in date order. Pass the master event's id. Returns the master event as makerble_get_event " +
        "does. Needs permission to edit the event (403 otherwise).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The master event's id" },
          recurring_schedule: { type: "object", description: "{ frequency: 'daily'|'weekly'|'monthly'|'yearly', interval (every N; default 1), days_of_week (weekly: e.g. ['tuesday']), days_of_month (monthly: e.g. [1, -1], -1 is the last day) }" },
          recurring_end_date: { type: "string", description: "New Recurring End Date, YYYY-MM-DD" },
          keep_event_ids: { type: "array", items: { type: "number" }, description: "Events that no longer fit, to keep" },
          delete_event_ids: { type: "array", items: { type: "number" }, description: "Events that no longer fit, to delete" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => patch(`/events/${id}`, p),
    },

    {
      name: "makerble_delete_event",
      description:
        "Delete an event, as Makerble's Delete Event does. Deleting a master event (the first event of a " +
        "recurring series) deletes the whole series. For a later event in a series, delete_option chooses " +
        "what goes: 'this_event' (default), 'current_and_upcoming_series_events', or 'all_series_events'. " +
        "Deleting an event also deletes what is recorded against it, so confirm with the user first, naming " +
        "the events. Returns { deleted_event_ids }. Needs permission to edit the event (403 otherwise).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          delete_option: { type: "string", enum: ["this_event", "current_and_upcoming_series_events", "all_series_events"] },
        },
        required: ["id"],
      },
      handler: ({ id, delete_option }) => del(`/events/${id}${query({ delete_option })}`),
    },

    {
      name: "makerble_list_event_guests",
      description:
        "List an event's guests (Contacts / beneficiaries), by name, with each one's Guest Status (event state) " +
        "and, when the Event Format has Event Roles turned on, Event Role. Returns { page, page_size, " +
        "page_count, total_count, data: [{ contact_id, name, guest_status: {id, name}, event_role: {id, name} " +
        "or null, added_at, updated_at }] }. Anyone who can open the event page can see them. To find one " +
        "guest, pass search: part of their name or Contact ID; it searches every page, not only the one returned.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          search: { type: "string", description: "Part of a guest's name or Contact ID (the prefix and leading zeros of a Contact ID are ignored)" },
          page: { type: "number" },
          per_page: { type: "number", description: "Guests per page. Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only guests added or changed after this ISO 8601 time" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => get(`/events/${id}/guests`, p),
    },

    {
      name: "makerble_create_register",
      description:
        "Start a Register: the page for taking attendance across a recurring series of sessions, with a row for each " +
        "participant and a column for each session. Use it when someone wants to 'set up a register' or 'take " +
        "attendance every week'; use makerble_create_event for a one-off event or to control the event's other " +
        "settings. It creates the series (named '<name> - session'), turns on events and Registers in the Project and " +
        "uses the organisation's Sessions Event Format, adding it to the Project if needed (only an Organisation Admin " +
        "can add it), or making it with an attendance survey if the organisation has none. Without project_id it goes in the Project made with the organisation, usually called Our Work. " +
        "Next steps: add participants (Contacts) with makerble_add_event_guests, then fill it in with " +
        "makerble_get_event_register and makerble_update_register_cell. A register can have up to 200 sessions. " +
        "Returns the first event of the series as makerble_get_event does; its id is the master_event_id. Problems " +
        "come back as a 422 { errors: [...] }; a 403 means the user can't start a register there.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "What the register is for, e.g. Youth club" },
          start_datetime: { type: "string", description: "When the first session starts. ISO 8601, e.g. 2030-01-08T18:00. Without an offset it is a local time in timezone" },
          end_datetime: { type: "string", description: "When the first session ends. ISO 8601, after start_datetime" },
          timezone: { type: "string", description: "IANA time zone name, e.g. Europe/London. Defaults to the user's" },
          recurring_schedule: {
            type: "object",
            description: "{ frequency: 'daily'|'weekly'|'monthly'|'yearly', interval (default 1), days_of_week: ['tuesday', ...] for weekly, days_of_month: [1, 15, -1 for last] for monthly }",
          },
          recurring_end_date: { type: "string", description: "YYYY-MM-DD, the last day of the series" },
          project_id: { type: "number", description: "The Project to keep it in, one the user edits (makerble_list_projects). Leave out for the Project made with the organisation" },
          charity_id: { type: "number", description: "Without project_id: which organisation, for someone who administers several. Defaults to the newest" },
        },
        required: ["name", "start_datetime", "end_datetime", "recurring_schedule", "recurring_end_date"],
      },
      handler: (p) => post("/registers", p),
    },

    {
      name: "makerble_list_registers",
      description:
        "List the Registers of the recurring event series the signed-in user staffs: each series in which they are " +
        "an Event Worker or Event Manager of an event starting today or later, soonest next event first, as the " +
        "Registers tab of the Events tile on My Homepage shows them. Use it to answer 'which registers do I need to " +
        "fill in?' and to find a series' master_event_id for makerble_get_event_register. Returns { page, page_size, " +
        "page_count, total_count, data: [{ master_event_id, name (the series name), project: {id, name}, " +
        "next_event: {id, name, start_datetime} }] }.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Series per page. Default 10, max 200" },
        },
      },
      handler: (p) => get(`/registers`, p),
    },

    {
      name: "makerble_get_event_register",
      description:
        "Get the Register of a recurring event series: the attendance grid a teacher would use, with a row per " +
        "guest (Contact / beneficiary) invited to any event in the series and, for every event in the series in " +
        "date order, that guest's answers to the attendance Survey (Story Category) set on the Event Format. Pass " +
        "the id of any event in the series (the master event or a subsequent event); a one-off event has no " +
        "register (404). Use it to answer questions like 'who attended the last three Ruby Training sessions?' or " +
        "'how late was Ann each week?'. Returns { master_event_id, name (the series name, without the event's " +
        "number), schedule, project: {id, name}, survey: {id, name} or null when the Event Format has no " +
        "attendance Survey, columns: [{ current_field_id, name, type (scale, binary, value, participation or " +
        "custom_field), compulsory }], events: [{ id, name, start_datetime, full (at its guest capacity), totals: " +
        "[{ current_field_id, name, total }] for Activity metrics, which are counted once per event rather than " +
        "per guest }], page, page_size, page_count, total_count, data: [{ contact_id, name, events: [{ event_id, " +
        "in_event (whether the guest is invited to that event), story_id (the guest's latest attendance Story for " +
        "it, or null), answers: { current_field_id: value or null } }] }] }. Guests are in alphabetical order, a " +
        "page at a time. Anyone who can open the event page can read it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The id of any event in the series" },
          page: { type: "number" },
          per_page: { type: "number", description: "Guests per page. Default 10, max 200" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => get(`/events/${id}/register`, p),
    },

    {
      name: "makerble_update_register_cell",
      description:
        "Save one answer on the Register of a recurring event series: one guest's (Contact's) answer to one " +
        "question of the attendance Survey (Story Category) for one event, as the pencil in a Register cell does. " +
        "Use makerble_get_event_register first to find the event ids, contact ids and question ids (columns[]." +
        "current_field_id, and events[].totals[].current_field_id for Activity metrics) and each question's type. " +
        "The answer goes in the guest's latest attendance Story for that event; if they have none, they are added " +
        "to the event's latest Story, or a Story is created. Only that one answer changes, and compulsory questions " +
        "may be left unanswered. value by type: scale = an array of answer choice (sub-ratio) ids, e.g. [12] " +
        "(makerble_list_answer_choices lists them; the Survey may allow only one); binary or participation = true " +
        "or false; value = a number of 0 or more; custom_field = text, a date as YYYY-MM-DD or a time as HH:MM; an " +
        "empty value clears the answer. For an Activity metric (counted once per event) leave out contact_id and " +
        "send the event's total as a whole number. The contact must already be a guest at the event " +
        "(makerble_add_event_guests adds one). Event Workers and Event Managers of the event, its Project Managers " +
        "and Organisation Admins may save answers. Returns { event_id, contact_id, current_field_id, story_id, answer }.\n" +
        "Before saving, tell the user which guest, event and question you will change and the new answer.",
      inputSchema: {
        type: "object",
        properties: {
          event_id: { type: "number", description: "The event the answer is for" },
          contact_id: { type: "number", description: "The guest (Contact id); leave out for an Activity metric total" },
          current_field_id: { type: "number", description: "The question, from makerble_get_event_register's columns" },
          value: {
            description: "The answer: sub-ratio ids, true/false, a number, text, YYYY-MM-DD or HH:MM. Empty clears it.",
            anyOf: [{ type: "array", items: { type: "number" } }, { type: "boolean" }, { type: "number" }, { type: "string" }],
          },
        },
        required: ["event_id", "current_field_id", "value"],
      },
      handler: ({ event_id, ...body }) => patch(`/events/${event_id}/register/cells`, body),
    },

    {
      name: "makerble_add_event_guests",
      description:
        "Add Contacts (beneficiaries) as guests of an event, as the event page's Add Guests does. Only Contacts " +
        "in the event's Project can be added (find them with makerble_list_project_contacts). Contacts already " +
        "on the event are left as they are. guest_status_id is a Guest Status (event state) from " +
        "makerble_get_event_form's guest_statuses (default: the first); each Contact must meet that Guest " +
        "Status's requirements, or the request is refused with 422 naming the requirement. event_role_id is " +
        "one of the form's event_roles.guests. A fixed guest limit is respected. For an event in a recurring " +
        "series, apply_to 'this_and_upcoming_events' also adds them to the later events. Returns { event_id, " +
        "guests_count }; every problem comes back together as 422 { errors }.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          contact_ids: { type: "array", items: { type: "number" }, description: "Contact (beneficiary) ids" },
          guest_status_id: { type: "number", description: "Guest Status (event state) id" },
          event_role_id: { type: "number", description: "Event Role id for guests" },
          apply_to: { type: "string", enum: ["this_event", "this_and_upcoming_events"] },
        },
        required: ["id", "contact_ids"],
      },
      handler: ({ id, ...p }) => post(`/events/${id}/guests`, p),
    },

    {
      name: "makerble_update_event_guest",
      description:
        "Change one guest's Guest Status (event state), e.g. from Registered to Attended, and/or Event Role on " +
        "an event. The Contact must meet the new Guest Status's requirements (422 otherwise). Pass " +
        "event_role_id: null to clear the role; leave it out to keep it. Returns { event_id, guests_count }.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          contact_id: { type: "number", description: "The guest's Contact (beneficiary) id" },
          guest_status_id: { type: "number", description: "Guest Status (event state) id from makerble_get_event_form" },
          event_role_id: { type: ["number", "null"], description: "Event Role id for guests, or null to clear it" },
        },
        required: ["id", "contact_id"],
      },
      handler: ({ id, contact_id, ...p }) => patch(`/events/${id}/guests/${contact_id}`, p),
    },

    {
      name: "makerble_get_event_guest_calendar_links",
      description:
        "Get the links a guest (Contact) uses to add an event to their own calendar, the same ones their Personal " +
        "Portal and the 'Add to Calendar' email give them: google_calendar_url, outlook_url (Outlook.com) and " +
        "office365_url (Microsoft 365) each open a new, filled-in calendar event to save; ics_url is the event as an " +
        ".ics file for Apple Calendar or any other calendar app; cancel_url is the page where the guest can cancel " +
        "their booking, or null when the event's Event Format (event category) doesn't let guests cancel. Use it when " +
        "a colleague wants to send a guest a way to put the event in their calendar. The ics_url and cancel_url work " +
        "without signing in and belong to that one guest, so only give them to that guest. Anyone who can open the " +
        "event page can call it; a Contact who isn't a guest of the event returns 404. Find guests with " +
        "makerble_list_event_guests. Returns { event_id, contact_id, google_calendar_url, outlook_url, office365_url, " +
        "ics_url, cancel_url }.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          contact_id: { type: "number", description: "The guest's Contact (beneficiary) id" },
        },
        required: ["id", "contact_id"],
      },
      handler: ({ id, contact_id }) => get(`/events/${id}/guests/${contact_id}/calendar_links`),
    },

    {
      name: "makerble_remove_event_guest",
      description:
        "Remove a Contact (beneficiary) from an event's guests. For an event in a recurring series, apply_to " +
        "'this_and_upcoming_events' also removes them from the later events. Returns { event_id, guests_count }.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          contact_id: { type: "number", description: "The guest's Contact (beneficiary) id" },
          apply_to: { type: "string", enum: ["this_event", "this_and_upcoming_events"] },
        },
        required: ["id", "contact_id"],
      },
      handler: ({ id, contact_id, apply_to }) => del(`/events/${id}/guests/${contact_id}${query({ apply_to })}`),
    },

    {
      name: "makerble_add_event_survey",
      description:
        "Add a Survey (Story Category) to one event as an event survey: a survey sent to the event's guests (Contacts) " +
        "and tracked for that event on its own, such as a mid-event pulse check or post-event feedback. New events " +
        "already copy their Event Format's default event surveys; this adds one to this event only. The Survey must be " +
        "used in the event's Project. timing says when it is meant to go: 'during_event', 'one_day_after' or " +
        "'after_event'. Anyone who can edit the event can add one. See an event's event surveys, with their ids, in " +
        "makerble_get_event's event_surveys. Returns the event survey: { id, survey_id, survey_name, timing, source, " +
        "scheduled_send_at, sent_count, responded_count }. 422 { errors } for a Survey outside the Project, an unknown timing or a repeat.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          survey_id: { type: "number", description: "Survey (Story Category) id used in the event's Project" },
          timing: { type: "string", enum: ["during_event", "one_day_after", "after_event"] },
        },
        required: ["id", "survey_id", "timing"],
      },
      handler: ({ id, ...body }) => post(`/events/${id}/event_surveys`, body),
    },

    {
      name: "makerble_remove_event_survey",
      description:
        "Remove an event survey from one event (copied from its Event Format or added to the event). Anyone who can " +
        "edit the event can remove one. Invitations already sent stay. Returns nothing (204).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          event_survey_id: { type: "number", description: "From makerble_get_event's event_surveys" },
        },
        required: ["id", "event_survey_id"],
      },
      handler: ({ id, event_survey_id }) => del(`/events/${id}/event_surveys/${event_survey_id}`),
    },

    {
      name: "makerble_send_event_survey",
      description:
        "Send an event survey to an event's guests (Contacts), each by their own survey link, as Send on the event " +
        "page's Event surveys panel does. Responses are linked to this event survey, separately from Self Check-in. " +
        "Guests: all, or only those with the given guest_status_ids (Guest Statuses, e.g. Attended, from " +
        "makerble_get_event_form) or event_role_ids. A guest is skipped, and counted, when they were already sent this " +
        "event survey (already_sent), aren't in the event's Project (not_in_project), or have no email address, or no " +
        "mobile number for SMS (no_email_address / no_mobile_number). channel 'sms' needs SMS turned on for the " +
        "organisation. send_at 'now' (default) sends straight away and returns 201 { send_survey_id, event_survey_id, " +
        "sent_count, skipped }. send_at 'event_end' instead schedules it for when the event ends and returns 202 " +
        "{ event_survey_id, scheduled_send_at }: the guests are worked out then, so guests added during the event are " +
        "included; cancel it with makerble_cancel_scheduled_event_survey. Only someone who can send surveys for the " +
        "Project can send (403 otherwise). 422 { errors, skipped } when none of the chosen guests can be sent it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          event_survey_id: { type: "number", description: "From makerble_get_event's event_surveys" },
          send_at: { type: "string", enum: ["now", "event_end"] },
          channel: { type: "string", enum: ["email", "sms"] },
          guest_status_ids: { type: "array", items: { type: "number" }, description: "Only guests with these Guest Statuses" },
          event_role_ids: { type: "array", items: { type: "number" }, description: "Only guests with these Event Roles" },
          is_anonymised: { type: "boolean", description: "Responses aren't linked to the Contact" },
          email_message: { type: "string", description: "An extra message for the email" },
          sms_message: { type: "string", description: "An extra message for the SMS" },
        },
        required: ["id", "event_survey_id"],
      },
      handler: ({ id, event_survey_id, ...body }) => post(`/events/${id}/event_surveys/${event_survey_id}/send`, body),
    },

    {
      name: "makerble_cancel_scheduled_event_survey",
      description:
        "Cancel an event survey's send scheduled for when its event ends (makerble_send_event_survey with send_at " +
        "'event_end'). Only someone who can send surveys for the event's Project can cancel it. Returns nothing (204).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          event_survey_id: { type: "number", description: "From makerble_get_event's event_surveys" },
        },
        required: ["id", "event_survey_id"],
      },
      handler: ({ id, event_survey_id }) => del(`/events/${id}/event_surveys/${event_survey_id}/scheduled_send`),
    },

    {
      name: "makerble_list_event_survey_responses",
      description:
        "List the responses to one event survey (a Survey / Story Category sent to an event's guests, from " +
        "makerble_get_event's event_surveys), newest first, as the event survey's Results page shows them. Each " +
        "response is a Story (an Update in Makerble) made through the survey link a guest (Contact) was sent; drafts " +
        "and Self Check-in answers are left out. Returns { page, page_size, page_count, total_count, data: " +
        "[{ story_id, submitted_at, anonymised, contact_id, contact_name }] }. contact_id and contact_name are null " +
        "when the invitation was anonymised. For how many guests were sent it and how many responded, read " +
        "sent_count and responded_count in makerble_get_event's event_surveys. Anyone who can open the event page " +
        "can list them (403 otherwise; another organisation's event, or a survey not on this event, 404).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          event_survey_id: { type: "number", description: "From makerble_get_event's event_surveys" },
          page: { type: "number" },
          per_page: { type: "number", description: "Responses per page. Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only responses changed after it" },
        },
        required: ["id", "event_survey_id"],
      },
      handler: ({ id, event_survey_id, ...p }) => get(`/events/${id}/event_surveys/${event_survey_id}/responses`, p),
    },

    {
      name: "makerble_list_event_staff",
      description:
        "List an event's Event Managers and Event Workers (users), by name. Returns { page, page_size, " +
        "page_count, total_count, data: [{ user_id, name, roles: ['manager' and/or 'worker'], event_role: " +
        "{id, name} or null }] }. Anyone who can open the event page can see them.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          page: { type: "number" },
          per_page: { type: "number", description: "Staff per page. Default 10, max 200" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => get(`/events/${id}/staff`, p),
    },

    {
      name: "makerble_add_event_staff",
      description:
        "Add colleagues as Event Managers or Event Workers of an event, as the Edit Event form does. They must " +
        "be colleagues in the event's Project or organisation (find their user ids with makerble_list_users), and a fixed " +
        "worker limit is respected. event_role_id is one of the form's event_roles.event_managers_and_workers, " +
        "set on this event. For a master event (first of a recurring series), apply_to " +
        "'all_events_in_series' adds them to the whole series. Returns the event as makerble_get_event does. " +
        "Needs permission to edit the event (403 otherwise).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          user_ids: { type: "array", items: { type: "number" } },
          role: { type: "string", enum: ["manager", "worker"] },
          event_role_id: { type: "number", description: "Event Role id for Event Managers and Workers" },
          apply_to: { type: "string", enum: ["this_event", "all_events_in_series"] },
        },
        required: ["id", "user_ids", "role"],
      },
      handler: ({ id, ...p }) => post(`/events/${id}/staff`, p),
    },

    {
      name: "makerble_update_event_staff_role",
      description:
        "Set or clear (event_role_id: null) the Event Role of one of an event's Event Managers or Workers. " +
        "Returns the event as makerble_get_event does. Needs permission to edit the event.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          user_id: { type: "number" },
          event_role_id: { type: ["number", "null"], description: "Event Role id for Event Managers and Workers, or null" },
        },
        required: ["id", "user_id", "event_role_id"],
      },
      handler: ({ id, user_id, ...p }) => patch(`/events/${id}/staff/${user_id}`, p),
    },

    {
      name: "makerble_remove_event_staff",
      description:
        "Remove a user from an event's Event Managers and/or Workers (pass role to remove only one). At least " +
        "one Event Manager must remain (422 otherwise). For a master event, apply_to 'all_events_in_series' " +
        "removes them from the whole series. Returns the event as makerble_get_event does.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The event id" },
          user_id: { type: "number" },
          role: { type: "string", enum: ["manager", "worker"] },
          apply_to: { type: "string", enum: ["this_event", "all_events_in_series"] },
        },
        required: ["id", "user_id"],
      },
      handler: ({ id, user_id, role, apply_to }) => del(`/events/${id}/staff/${user_id}${query({ role, apply_to })}`),
    },

    {
      name: "makerble_list_event_formats",
      description:
        "List the Event Formats (called Event Category / event_category in the API) of the " +
        "organisations the user is an Organisation Admin of. An Event Format is a template for events " +
        "— e.g. Workshops, Classes, Meetings — managed on an organisation's Manage Event Formats page. " +
        "Only Organisation Admins can see this list: anyone else gets 403 'Only an Organisation Admin " +
        "can list Event Formats.' Pass charity_id to list one organisation's formats. " +
        "Each item returns id, name, is_default (one of the formats every organisation starts with), " +
        "is_organisation_default (the organisation's chosen default format, added to a Project whenever events are turned on there), " +
        "charity_id, events_count (events using it), projects_count (projects it is added to), " +
        "can_delete and delete_blocked_reason (why it can't be deleted yet, or null). Use it to find the " +
        "id for makerble_get_event_format, makerble_update_event_format and makerble_delete_event_format, and to tell " +
        "the user beforehand whether deletion will work. " +
        "Paginated: returns { page, page_size, page_count, total_count, data }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Only this Organisation's (Charity's) Event Formats" },
          page: { type: "number" },
          per_page: { type: "number", description: "Event Formats per page. Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only Event Formats changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/event_categories", p),
    },

    {
      name: "makerble_get_event_format",
      description:
        "Get one Event Format (called Event Category / event_category in the API) with all its settings. " +
        "An Event Format is a template for events — e.g. Workshops, Classes, Meetings, Therapy sessions — " +
        "managed on an organisation's Manage Event Formats page. Only an Organisation Admin of its " +
        "organisation can read it (others get 403; another organisation's returns 404). Find the id with " +
        "makerble_list_event_formats. Use it to check whether a format is a one-to-one or group appointment " +
        "and how long its appointments last. " +
        "Returns the Event Format: id, name, is_default, is_organisation_default, charity_id, attendance_form_id (the attendance Survey), its Guest Statuses, Event Role and guest settings, project_ids, the appointment settings appointment_type, default_length_minutes, preparation_minutes and debrief_minutes, and the Add to Calendar email settings send_add_to_calendar_email, allow_guests_to_cancel and cancellation_guest_status_id, and default_guest_status_id (the Guest Status new guests start with). It also returns activity_tracker_id, event_fields, booking_form_field_ids, guest_information_field_ids and show_guest_age.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Format (event_category) id" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/event_categories/${id}`),
    },

    {
      name: "makerble_create_event_format",
      description:
        "Create an Event Format (called Event Category / event_category in the API): a template for an " +
        "organisation's events, as Create Event Format on the Manage Event Formats page. Only an Organisation " +
        "Admin of charity_id can create one (others get 403). Give it a name and the organisation's Guest " +
        "Statuses its events use (guest_status_ids, in order). To make it an appointment, set appointment_type " +
        "('one_to_one' or 'group'), and optionally default_length_minutes and the preparation and debrief time " +
        "a colleague needs either side. Leave out guest_status_ids to give it the organisation's Invited then Cancelled " +
        "Guest Statuses. To email guests an 'Add to Calendar' confirmation when they are added to its events, set " +
        "send_add_to_calendar_email; to let them cancel from that email, also set allow_guests_to_cancel and " +
        "cancellation_guest_status_id (one of its Guest Statuses, usually Cancelled). " +
        "default_guest_status_id is the Guest Status a guest starts with when they're added to an event without one " +
        "being chosen; leave it out to use Invited, or the first Guest Status when the format doesn't use Invited. " +
        "To use it in a Project afterwards, add it to the Project in Makerble. " +
        "It can also set the Activity Tracker that counts its events, the fields on its form for creating an event, its Guest " +
        "Booking Form and the guest information shown: find field ids with makerble_list_event_format_field_options, and Guest " +
        "Statuses with makerble_list_guest_statuses. " +
        "Invalid settings return 422 with errors listing each problem. " +
        "Returns the Event Format: id, name, is_default, is_organisation_default, charity_id, attendance_form_id (the attendance Survey), its Guest Statuses, Event Role and guest settings, project_ids, the appointment settings appointment_type, default_length_minutes, preparation_minutes and debrief_minutes, and the Add to Calendar email settings send_add_to_calendar_email, allow_guests_to_cancel and cancellation_guest_status_id, and default_guest_status_id (the Guest Status new guests start with). It also returns activity_tracker_id, event_fields, booking_form_field_ids, guest_information_field_ids and show_guest_age.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) the Event Format belongs to" },
          name: { type: "string", description: "Name, e.g. 'Therapy session' or 'Drop-in'" },
          guest_status_ids: { type: "array", items: { type: "number" }, description: "The organisation's Guest Statuses (event states) its events use, in order" },
          survey_kiosk_enabled: { type: "boolean", description: "Self Check-in at its events" },
          attendance_form_id: { type: "number", description: "The Survey (Story Category) used to record attendance at its events" },
          appointment_type: {
            type: ["string", "null"],
            enum: ["one_to_one", "group", null],
            description: "Whether events of this format are appointments: 'one_to_one' (one guest each, e.g. a therapy session), 'group', or null for Not an appointment",
          },
          default_length_minutes: { type: ["number", "null"], description: "How long an event of this format usually lasts, in minutes, in 5-minute steps up to 1440. Makerble's Create Event page sets the end time from it. null for none" },
          preparation_minutes: { type: "number", description: "Preparation time a colleague needs before each appointment, in minutes (0-1440). Blank or 0 for none" },
          debrief_minutes: { type: "number", description: "Debrief time a colleague needs after each appointment, in minutes (0-1440). Blank or 0 for none" },
          send_add_to_calendar_email: { type: "boolean", description: "Email each guest (Contact) added to an event of this format, confirming the booking with links to add it to Google Calendar or their own calendar. The organisation must have email messaging turned on (422 otherwise)" },
          allow_guests_to_cancel: { type: "boolean", description: "Add a link to that email that lets the guest cancel. Only kept while send_add_to_calendar_email is true" },
          cancellation_guest_status_id: { type: ["number", "null"], description: "The Guest Status (event state) a guest who cancels is moved to, usually the organisation's 'Cancelled'. Required when allow_guests_to_cancel is true, and must be one of this Event Format's Guest Statuses" },
          default_guest_status_id: { type: "number", description: "The Guest Status (event state) a guest (Contact) starts with when they're added to an event of this format without one being chosen, e.g. the organisation's 'Invited'. Must be one of this Event Format's Guest Statuses, and not the cancellation Guest Status while guests can cancel" },
          ...EVENT_FORMAT_TRACKER_AND_FIELDS,
        },
        required: ["charity_id", "name"],
      },
      handler: (body) => post("/event_categories", body),
    },

    {
      name: "makerble_update_event_format",
      description:
        "Edit an Event Format (called Event Category / event_category in the API), as Edit on the Manage " +
        "Event Formats page. Only the settings you send change. Only an Organisation Admin of its organisation " +
        "can edit it (others get 403; another organisation's returns 404). Use it to rename a format, change " +
        "its Guest Statuses, or set whether it is a one-to-one or group appointment (appointment_type; null " +
        "for Not an appointment), its default length, and the preparation and debrief time either side, or turn " +
        "on the 'Add to Calendar' email to guests and whether they can cancel from it. Remove the cancellation " +
        "Guest Status from guest_status_ids only after setting allow_guests_to_cancel to false. " +
        "Set default_guest_status_id to change the Guest Status new guests start with; if you leave it out it stays " +
        "as it is while it's still one of the format's Guest Statuses. " +
        "Set is_organisation_default to true to make this the organisation's default Event Format, as Make default on the " +
        "Manage Event Formats page does: Makerble adds the default to a Project whenever events are turned on there (on " +
        "Project Preferences, by adding the Events app, or by a Project Automation), so the Project's staff can create events " +
        "straight away. It moves from any other format (an organisation has at most one); false stops this being the default. " +
        "It can also set the Activity Tracker that counts its events, the fields on its form for creating an event, its Guest " +
        "Booking Form and the guest information shown: find field ids with makerble_list_event_format_field_options, and Guest " +
        "Statuses with makerble_list_guest_statuses. " +
        "Invalid settings return 422 with errors, e.g. a default length not in 5-minute steps. " +
        "Returns the Event Format: id, name, is_default, is_organisation_default, charity_id, attendance_form_id (the attendance Survey), its Guest Statuses, Event Role and guest settings, project_ids, the appointment settings appointment_type, default_length_minutes, preparation_minutes and debrief_minutes, and the Add to Calendar email settings send_add_to_calendar_email, allow_guests_to_cancel and cancellation_guest_status_id, and default_guest_status_id (the Guest Status new guests start with). Its event_surveys are the default event surveys that new events of this format copy (CP-9015). It also returns activity_tracker_id, event_fields, booking_form_field_ids, guest_information_field_ids and show_guest_age.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Format (event_category) id, from makerble_list_event_formats" },
          name: { type: "string" },
          guest_status_ids: { type: "array", items: { type: "number" }, description: "The organisation's Guest Statuses (event states) its events use, in order" },
          survey_kiosk_enabled: { type: "boolean", description: "Self Check-in at its events" },
          attendance_form_id: { type: "number", description: "The Survey (Story Category) used to record attendance at its events" },
          appointment_type: {
            type: ["string", "null"],
            enum: ["one_to_one", "group", null],
            description: "Whether events of this format are appointments: 'one_to_one' (one guest each, e.g. a therapy session), 'group', or null for Not an appointment",
          },
          default_length_minutes: { type: ["number", "null"], description: "How long an event of this format usually lasts, in minutes, in 5-minute steps up to 1440. Makerble's Create Event page sets the end time from it. null for none" },
          preparation_minutes: { type: "number", description: "Preparation time a colleague needs before each appointment, in minutes (0-1440). Blank or 0 for none" },
          debrief_minutes: { type: "number", description: "Debrief time a colleague needs after each appointment, in minutes (0-1440). Blank or 0 for none" },
          send_add_to_calendar_email: { type: "boolean", description: "Email each guest (Contact) added to an event of this format, confirming the booking with links to add it to Google Calendar or their own calendar. The organisation must have email messaging turned on (422 otherwise)" },
          allow_guests_to_cancel: { type: "boolean", description: "Add a link to that email that lets the guest cancel. Only kept while send_add_to_calendar_email is true" },
          cancellation_guest_status_id: { type: ["number", "null"], description: "The Guest Status (event state) a guest who cancels is moved to, usually the organisation's 'Cancelled'. Required when allow_guests_to_cancel is true, and must be one of this Event Format's Guest Statuses" },
          default_guest_status_id: { type: "number", description: "The Guest Status (event state) a guest (Contact) starts with when they're added to an event of this format without one being chosen, e.g. the organisation's 'Invited'. Must be one of this Event Format's Guest Statuses, and not the cancellation Guest Status while guests can cancel" },
          ...EVENT_FORMAT_TRACKER_AND_FIELDS,
          is_organisation_default: { type: "boolean", description: "true makes this the organisation's default Event Format, added to a Project whenever events are turned on there (moving it from any other format); false stops it being the default" },
          event_surveys: {
            type: "array",
            description: "The Event Format's default event surveys, replacing its list (send [] to clear it; leave it out to change nothing). Each is { survey_id, timing }: a Survey (Story Category) used in one of the format's Projects, and when to send it: 'during_event', 'one_day_after' or 'after_event'. New events of this format copy them; existing events don't change.",
            items: {
              type: "object",
              properties: {
                survey_id: { type: "number" },
                timing: { type: "string", enum: ["during_event", "one_day_after", "after_event"] },
              },
              required: ["survey_id", "timing"],
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/event_categories/${id}`, body),
    },

    {
      name: "makerble_list_event_format_field_options",
      description:
        "List the fields an organisation's Event Formats (Event Categories in the API) can use, by name, with the ids that " +
        "makerble_create_event_format and makerble_update_event_format take. Say which part of the format they are for with " +
        "used_for: 'event_fields' (the form for creating an event: custom fields and Dropdowns), 'booking_form' (the Guest " +
        "Booking Form: custom fields) or 'guest_information' (Bio Form fields shown beside each guest). Ids are not " +
        "interchangeable between them. Only an Organisation Admin of charity_id can list them (others get 403). To add a field " +
        "that doesn't exist yet, create it with makerble_create_field first. " +
        "Paginated: returns { page, page_size, page_count, total_count, data }, each with field_class, id, name and field_data_type.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity)" },
          used_for: { type: "string", enum: ["event_fields", "booking_form", "guest_information"] },
          search: { type: "string", description: "Only fields whose name contains this" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
        },
        required: ["charity_id", "used_for"],
      },
      handler: (p) => get("/event_categories/field_options", p),
    },

    {
      name: "makerble_list_guest_statuses",
      description:
        "List the Guest Statuses (called event states in the API) of the organisations the user is an Organisation Admin of, " +
        "e.g. Invited, Attended, Cancelled. A Guest Status says where a guest (Contact) stands with an event, and each Event " +
        "Format chooses which ones its events use. Use it to find ids for guest_status_ids on makerble_create_event_format and " +
        "makerble_update_event_format, and to check whether a status exists before creating one. Anyone who isn't an " +
        "Organisation Admin gets 403. " +
        "Paginated: returns { page, page_size, page_count, total_count, data }, each with id, name, color and charity_id.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "Only this Organisation's (Charity's) Guest Statuses" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "ISO 8601: only those changed since then" },
        },
      },
      handler: (p) => get("/guest_statuses", p),
    },

    {
      name: "makerble_create_guest_status",
      description:
        "Create a Guest Status (called event state in the API) for an organisation, e.g. 'Arrived late'. Call " +
        "makerble_list_guest_statuses first and reuse one that fits. Only an Organisation Admin of charity_id can create one " +
        "(others get 403). It isn't used by any event until you add its id to an Event Format's guest_status_ids with " +
        "makerble_update_event_format; send the format's existing ids too, because that list is replaced. " +
        "Invalid details return 422 with errors. Returns the Guest Status: id, name, color and charity_id.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) it belongs to" },
          name: { type: "string" },
          color: { type: "string", description: "Hex colour, e.g. '#A5D6A7'. Left out, it gets a random light one" },
        },
        required: ["charity_id", "name"],
      },
      handler: (body) => post("/guest_statuses", body),
    },

    {
      name: "makerble_list_event_roles",
      description:
        "List an organisation's Event Roles, e.g. \"Lead facilitator\": the role a guest or member of staff has at an event. " +
        "An event only accepts the roles its Event Format offers; makerble_get_event_form lists those. Any member of the " +
        "organisation can list them. Returns { page, page_size, page_count, total_count, data: [{ id, name, charity_id, created_at, " +
        "updated_at }] }, by name.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string" },
        },
      },
      handler: (p) => get("/event_roles", p),
    },

    {
      name: "makerble_create_event_role",
      description:
        "Create an Event Role, e.g. \"Lead facilitator\", that guests and staff can have at an organisation's events. Call " +
        "makerble_list_event_roles first and reuse one that fits. Only an Organisation Admin can create one (others get 403). " +
        "An event accepts it as event_role_id only once its Event Format offers it (makerble_get_event_form lists the roles " +
        "an event accepts). Invalid details return 422 with errors. Returns the Event Role: id, name, charity_id, created_at and updated_at.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The organisation. Optional if you belong to only one organisation." },
          name: { type: "string" },
        },
        required: ["name"],
      },
      handler: (body) => post("/event_roles", body),
    },

    {
      name: "makerble_delete_event_format",
      description:
        "Permanently delete an Event Format (called Event Category / event_category in the API). " +
        "An Event Format is a template for events — e.g. Workshops, Classes, Meetings — managed on an " +
        "organisation's Manage Event Formats page. Only an Organisation Admin of the organisation that " +
        "owns the Event Format can delete it. Deletion is refused (with the reason in the error) while " +
        "the Event Format still has any events, or is still added to any project: the user must first " +
        "delete or move those events, or remove the Event Format from those projects, in Makerble. " +
        "Default formats (Appointments, Classes, Conferences, Gatherings, Meetings, Other Events, " +
        "Sessions, Workshops) can be deleted under the same rules. Find the id with makerble_list_event_formats, " +
        "which also says whether the Event Format can be deleted and why not, and confirm with the user " +
        "before calling, because this cannot be undone. " +
        "Returns { id, message } on success.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Format (event_category) id" },
        },
        required: ["id"],
      },
      handler: ({ id }) => del(`/event_categories/${id}`),
    },

    {
      name: "makerble_add_event_format_to_project",
      description:
        "Add an Event Format (Event Category) to a Project, so the Project's events can use it. This also turns events " +
        "on for the Project. Only an Organisation Admin of the format's organisation can, and only for that " +
        "organisation's Projects. Adding one that is already added does nothing. Returns { event_category_id, " +
        "project_id, status } with status added or already_added.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Format (event_category) id" },
          project_id: { type: "number" },
        },
        required: ["id", "project_id"],
      },
      handler: ({ id, project_id }) => post(`/event_categories/${id}/projects`, { project_id }),
    },

    {
      name: "makerble_remove_event_format_from_project",
      description:
        "Take an Event Format (Event Category) off a Project, so new events in the Project can't use it. Events that " +
        "already use it keep it. Only an Organisation Admin of the format's organisation can. Returns { event_category_id, " +
        "project_id, status: removed }.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Format (event_category) id" },
          project_id: { type: "number" },
        },
        required: ["id", "project_id"],
      },
      handler: ({ id, project_id }) => del(`/event_categories/${id}/projects/${project_id}`),
    },

    // ── Event Catalogues ──────────────────────────────────────────────────────
    {
      name: "makerble_list_event_catalogues",
      description:
        "List an Organisation's (Charity's) Event Catalogues. An Event Catalogue is a public page listing the " +
        "organisation's upcoming events that people can book onto (it can be shared as a link or embedded on a " +
        "website), and Contacts can see it on their Contacts' Portal if their project allows it. Each item returns id, " +
        "name, filters (project_ids, event_category_ids for Event Formats, user_ids, beneficiary_ids, event_types, " +
        "date_from; empty lists mean no filter) and public_url. Only events that haven't started, have a Signup Page " +
        "and have their listing turned on ever appear. Check here before making a new catalogue. Paginated: returns " +
        "{ page, page_size, page_count, total_count, data }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) id" },
          page: { type: "number" },
          per_page: { type: "number", description: "Catalogues per page. Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only catalogues changed after this ISO 8601 time" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/event_catalogues", p),
    },

    {
      name: "makerble_get_event_catalogue",
      description:
        "Read one Event Catalogue, with upcoming_events_count: how many events its public page shows now. If that is " +
        "0, the events it should show probably lack a Signup Page or have their listing turned off (fix with " +
        "makerble_update_event: signup_page_id and listing.listing_enabled).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Event Catalogue id" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/event_catalogues/${id}`),
    },

    {
      name: "makerble_create_event_catalogue",
      description:
        "Make an Event Catalogue: a public page listing an organisation's upcoming events that people can book onto. " +
        "Organisation Admins and Project Managers can. Narrow it with filters (project_ids, event_category_ids for " +
        "Event Formats); with no filters it lists every bookable event in the organisation. Returns the catalogue with " +
        "its public_url to share. To let a project's Contacts see it on their Contacts' Portal, use " +
        "makerble_update_event_catalogue_access.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity)" },
          name: { type: "string", description: "e.g. 'Drop-ins'" },
          filters: {
            type: "object",
            properties: {
              project_ids: { type: "array", items: { type: "number" } },
              event_category_ids: { type: "array", items: { type: "number" }, description: "Event Formats" },
            },
          },
        },
        required: ["charity_id", "name"],
      },
      handler: (p) => post("/event_catalogues", p),
    },

    {
      name: "makerble_update_event_catalogue",
      description:
        "Rename an Event Catalogue or change which events it lists. filters, when given, replaces all its filters, so " +
        "give every one it should keep (read them with makerble_get_event_catalogue). Its public_url stays the same. " +
        "Organisation Admins and Project Managers can.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Catalogue id" },
          name: { type: "string" },
          filters: {
            type: "object",
            properties: {
              project_ids: { type: "array", items: { type: "number" } },
              event_category_ids: { type: "array", items: { type: "number" } },
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => patch(`/event_catalogues/${id}`, p),
    },

    {
      name: "makerble_get_event_catalogue_access",
      description:
        "Who in a Project can see an Event Catalogue on their Contacts' Portal: mode every_enrolled (every Contact " +
        "currently Enrolled in the Project) or specific (only the Contacts in contact_ids).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Catalogue id" },
          project_id: { type: "number" },
        },
        required: ["id", "project_id"],
      },
      handler: ({ id, project_id }) => get(`/event_catalogues/${id}/projects/${project_id}/access`),
    },

    {
      name: "makerble_update_event_catalogue_access",
      description:
        "Change who in a Project can see an Event Catalogue on their Contacts' Portal, where Contacts book onto events. " +
        "mode every_enrolled lets every Contact enrolled in the Project see it (and drops any ticked Contacts); mode " +
        "specific lets only ticked Contacts see it: tick them with add_contact_ids (Contacts in the Project, from " +
        "makerble_list_project_contacts) and untick with remove_contact_ids. Only the Project's Project Managers and " +
        "Organisation Admins can. Confirm with the user first: it decides what Contacts see.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Event Catalogue id" },
          project_id: { type: "number" },
          mode: { type: "string", enum: ["every_enrolled", "specific"] },
          add_contact_ids: { type: "array", items: { type: "number" } },
          remove_contact_ids: { type: "array", items: { type: "number" } },
        },
        required: ["id", "project_id"],
      },
      handler: ({ id, project_id, ...p }) => patch(`/event_catalogues/${id}/projects/${project_id}/access`, p),
    },

    // ── Contacts' Portal ──────────────────────────────────────────────────────
    {
      name: "makerble_list_portal_links",
      description:
        "List a Project's Contacts who can use the Contacts' Portal: their own page where they see the Event " +
        "Catalogues their Project lets them see and book onto events. Only Contacts who can see at least one Event " +
        "Catalogue are listed (to add one, use makerble_update_event_catalogue_access). Returns each Contact's " +
        "contact_id, name, link_status (active; deactivated; or none, meaning never sent), last_sent_at, " +
        "last_sent_channel, and can_email / can_sms (whether they can be sent their link that way). The link itself is " +
        "never returned, because it signs the Contact in. Project Managers, Reporters and Organisation Admins can.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
        },
        required: ["project_id"],
      },
      handler: ({ project_id, ...p }) => get(`/projects/${project_id}/portal_links${query(p)}`),
    },

    {
      name: "makerble_send_portal_links",
      description:
        "Send Contacts their own link to the Contacts' Portal by email or SMS, as the Send button on a Project's Portal " +
        "Links page does. To give a Contact Portal access: first make sure they can see an Event Catalogue " +
        "(makerble_list_portal_links lists those who can; otherwise tick them with " +
        "makerble_update_event_catalogue_access), then send the link with this tool. Every Contact must be in the " +
        "Project and able to see an Event Catalogue, or nothing is sent and the error says why. Contacts with no email " +
        "address (or mobile number, for SMS) are skipped and named in skipped. Only the Project's Project Managers " +
        "and Organisation Admins can. This messages the Contacts: confirm with the user first.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          contact_ids: { type: "array", items: { type: "number" } },
          channel: { type: "string", enum: ["email", "sms"] },
        },
        required: ["project_id", "contact_ids", "channel"],
      },
      handler: ({ project_id, ...p }) => post(`/projects/${project_id}/portal_links/send`, p),
    },

    // ── Tasks (CP-8845) ──────────────────────────────────────────────────────
    {
      name: "makerble_list_tasks",
      description:
        "List tasks (to-dos and reminders) the signed-in user can see on their Tasks page: those they created, " +
        "were assigned or share as part of a group. With no filters it is that whole page, newest first, so for " +
        "'my tasks' leave assignee_id out and send done false. Every filter sent must match. Returns each task's " +
        "id, name, description, deadline, done, url (a link that opens the task in Makerble, to give the user), " +
        "source_story_id (the story it was made from, null if there is none or the user can't see it), creator, Contact (Beneficiary), organisation (Charity), assignees, " +
        "Projects, Cases, Surveys (Story Categories), Metrics (Indicators), Activity Trackers (Changes) and " +
        "Outcomes, in the paginated envelope. The Tasks page marks a task as due this week when it is due today or in " +
        "the next 7 days, so for 'this week' send those two dates. Use it to find a task's id for makerble_update_task.",
      inputSchema: {
        type: "object",
        properties: {
          search: { type: "string", description: "Words in the name or description" },
          done: { type: "boolean", description: "true for done tasks, false for those still to do" },
          deadline_from: { type: "string", description: "Due on or after this date (YYYY-MM-DD)" },
          deadline_to: { type: "string", description: "Due on or before this date (YYYY-MM-DD), that whole day included" },
          assignee_id: { type: "number", description: "Tasks assigned to this colleague (User) by name. A task assigned to a group names nobody" },
          assignee_setting: { type: "string", enum: TASK_ASSIGNEE_SETTINGS, description: "Who the task is for" },
          share_setting: { type: "string", enum: TASK_SHARE_SETTINGS, description: "Who else its details are shared with" },
          created_by: { type: "number", description: "Tasks this User created" },
          charity_id: { type: "number", description: "The Organisation (Charity)" },
          beneficiary_id: { type: "number", description: "Tasks about this Contact (Beneficiary)" },
          project_id: { type: "number", description: "Tasks in this Project (workspace)" },
          case_id: { type: "number" },
          survey_id: { type: "number", description: "Tasks about this Survey (Story Category)" },
          indicator_id: { type: "number", description: "Tasks about this Metric (Indicator)" },
          change_id: { type: "number", description: "Tasks about this Activity Tracker (Change)" },
          outcome_id: { type: "number" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only tasks changed since then" },
        },
      },
      handler: (params) => get("/tasks", params),
    },
    {
      name: "makerble_create_task",
      description:
        "Create a task (a to-do or reminder). Only name is required. Without assignee_ids it is the signed-in user's " +
        "own. Assigning it to a colleague puts it on their Tasks page and may notify them, so confirm with the user " +
        "first. Look ids up and never guess them: Contacts with makerble_list_contacts, colleagues with " +
        "makerble_list_users, Projects with makerble_list_projects. If several people match a name, ask which one. " +
        "Returns the task, with url, a link that opens it in Makerble.",
      inputSchema: { type: "object", properties: TASK_FIELDS, required: ["name"] },
      handler: (task) => post("/tasks", { task }),
    },
    {
      name: "makerble_update_task",
      description:
        "Change a task, mark it done (done true) or undo that (done false). Find its id with makerble_list_tasks; if " +
        "several could be the one meant, ask which. Send only what changes. A list replaces the one the task has, so " +
        "include those to keep, and [] empties it. Confirm with the user before changing or completing a task that " +
        "is assigned to someone else. Returns the task, with url, a link that opens it. 404 means the user can't see it.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The task's ID, from makerble_list_tasks" }, ...TASK_FIELDS },
        required: ["id"],
      },
      handler: ({ id, ...task }) => patch(`/tasks/${id}`, { task }),
    },

    // ── Calendar Feeds ────────────────────────────────────────────────────────
    {
      name: "makerble_list_calendar_feeds",
      description:
        "List an Organisation's (Charity's) Calendar Feeds that the user can see. A Calendar Feed is a private " +
        "subscription link (feed_url) that a calendar app such as Google Calendar, Outlook or Apple Calendar " +
        "subscribes to, so the organisation's events appear there and stay up to date. Each feed shows the " +
        "events the person who made it can see, narrowed by its filters, from the last 12 months to the next 24. " +
        "Each item returns id, name, charity_id, feed_url (give this to the user to subscribe), expired, " +
        "filter_params (project_ids, event_category_ids, user_ids, beneficiary_ids, event_types), " +
        "created_by_name and updated_by_name. Check here before making a new feed, to reuse one that already " +
        "covers what the user wants. Paginated: returns { page, page_size, page_count, total_count, data }.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) id" },
          page: { type: "number" },
          per_page: { type: "number", description: "Calendar Feeds per page. Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only Calendar Feeds changed after this ISO 8601 time" },
        },
        required: ["charity_id"],
      },
      handler: ({ charity_id, ...p }) => get("/calendar_feeds", { charity_id, ...p }),
    },

    {
      name: "makerble_create_calendar_feed",
      description:
        "Make a Calendar Feed: a private subscription link that puts an Organisation's (Charity's) events into " +
        "a calendar app (Google Calendar, Outlook, Apple Calendar) and keeps them up to date. The feed contains " +
        "the events the user can see, from the last 12 months to the next 24, narrowed by any filters given: " +
        "only some Projects, Event Formats (Event Categories), staff (Event Managers and Workers, by user id) " +
        "or guests (Contacts / Beneficiaries, by id). With no filters it contains every event the user can see. " +
        "Find ids with makerble_list_projects, makerble_list_project_event_formats, makerble_list_users and " +
        "makerble_list_contacts. Returns the feed with its feed_url. To subscribe, the user pastes feed_url " +
        "into their calendar app (in Google Calendar: Other calendars > From URL; in Outlook: Add calendar > " +
        "Subscribe from web). Tell the user to keep the link private: anyone who has it can read the events, " +
        "including guests' names.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) the feed is for" },
          name: { type: "string", description: "A name for the feed, e.g. 'Youth Mentoring drop-ins'" },
          project_ids: { type: "array", items: { type: "number" }, description: "Only events of these Projects" },
          event_category_ids: { type: "array", items: { type: "number" }, description: "Only events of these Event Formats" },
          user_ids: { type: "array", items: { type: "number" }, description: "Only events these users are Event Managers or Workers of" },
          beneficiary_ids: { type: "array", items: { type: "number" }, description: "Only events these Contacts are guests of" },
        },
        required: ["charity_id", "name"],
      },
      handler: ({ charity_id, name, ...filters }) =>
        post("/calendar_feeds", { calendar_feed: { charity_id, name, filter_params: feedFilters(filters) } }),
    },

    {
      name: "makerble_update_calendar_feed",
      description:
        "Rename a Calendar Feed or change which events it contains. Only the person who made the feed, or an " +
        "Organisation Admin, can change it. Give name to rename it. Give any of the filters to replace the " +
        "feed's filters as a whole: filters you leave out are cleared, so pass every filter the feed should " +
        "keep (read them first with makerble_list_calendar_feeds). The feed_url stays the same, so calendars " +
        "already subscribed pick up the change. Returns the updated feed.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Calendar Feed id, from makerble_list_calendar_feeds" },
          name: { type: "string" },
          project_ids: { type: "array", items: { type: "number" } },
          event_category_ids: { type: "array", items: { type: "number" } },
          user_ids: { type: "array", items: { type: "number" } },
          beneficiary_ids: { type: "array", items: { type: "number" } },
        },
        required: ["id"],
      },
      handler: ({ id, name, ...filters }) => {
        const calendar_feed = {};
        if (name !== undefined) calendar_feed.name = name;
        if (Object.values(filters).some((v) => v !== undefined)) calendar_feed.filter_params = feedFilters(filters);
        return patch(`/calendar_feeds/${id}`, { calendar_feed });
      },
    },

    {
      name: "makerble_delete_calendar_feed",
      description:
        "Delete a Calendar Feed. Its feed_url stops working, so calendar apps subscribed to it stop receiving " +
        "events. Only the person who made the feed, or an Organisation Admin, can delete it. Confirm with the " +
        "user before calling. Returns nothing on success.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Calendar Feed id, from makerble_list_calendar_feeds" } },
        required: ["id"],
      },
      handler: ({ id }) => del(`/calendar_feeds/${id}`),
    },

    // ── API keys ──────────────────────────────────────────────────────────────
    {
      name: "makerble_list_api_keys",
      description:
        "List an Organisation's (Charity's) API keys, including revoked ones. An API key lets a custom " +
        "integration the Organisation builds (a reporting tool, a data warehouse sync, a CRM link) call the " +
        "Makerble API for that Organisation only, acting as one colleague (user) chosen when the key was " +
        "created, with exactly that colleague's access. Calls made with an Organisation's API keys count " +
        "towards its monthly API usage. Returns each key's name, secret_hint (the start of the key, " +
        "e.g. mk_live_Ab12, to recognise it by), user_id (the colleague it acts as), created_by_id, " +
        "last_used_at, revoked_at and active (false once revoked). The key itself is never returned here. " +
        "Only the Organisation's admins (Organisation Admins) can use the API key tools.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only keys changed after this ISO 8601 time" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/api_keys", p),
    },

    {
      name: "makerble_create_api_key",
      description:
        "Create an API key for a custom integration an Organisation builds. Use it when someone wants another " +
        "system to call the Makerble API for their Organisation, instead of sharing a person's own login. " +
        "The key acts as user_id, who must be a colleague in the Organisation (find one with " +
        "makerble_list_users), and can see and do only what they can, in this Organisation only. Ask the " +
        "user which colleague it should act as and what it is for (the name). The response includes " +
        "`secret` (mk_live_…): it is shown only this once, so give it to the user straight away and tell " +
        "them to store it safely, e.g. in a password manager, because anyone who has it can use Makerble as " +
        "that colleague. The integration sends it as the header Authorization: Bearer mk_live_…. If the " +
        "colleague later leaves the Organisation, the key stops working until they are added back.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          name: { type: "string", description: "What the key is for, e.g. 'Finance dashboard'" },
          user_id: { type: "number", description: "The colleague (user) the key acts as" },
        },
        required: ["charity_id", "name", "user_id"],
      },
      handler: ({ charity_id, ...api_key }) => post("/api_keys", { charity_id, api_key }),
    },

    {
      name: "makerble_revoke_api_key",
      description:
        "Revoke an Organisation's API key, e.g. when an integration is retired or the key may have leaked. " +
        "Anything using the key stops working at once, and this cannot be undone, so confirm with the user " +
        "first. The key stays listed by makerble_list_api_keys with active: false. To replace a key, create " +
        "a new one with makerble_create_api_key, update the integration, then revoke the old one.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The API key ID" } },
        required: ["id"],
      },
      handler: ({ id }) => del(`/api_keys/${id}`),
    },

    // ── Announcements (CP-9007, CP-9058) ──────────────────────────────────────
    {
      name: "makerble_list_announcements",
      description:
        "List Announcements, newest first. An Announcement is a popup that each signed-in user in its audience " +
        "sees once, between its start and end dates. Two kinds: Makerble's own \"What's new in Makerble\" popups " +
        "(scope_type null, e.g. \"Projects are now Workspaces\"), written by Makerble staff; and an Organisation's, " +
        "Workspace's or Team's announcements (scope_type Charity, Project or Team, with scope_id), written by the " +
        "people who look after it for the colleagues there. System Access users (Makerble staff) see every one. " +
        "Anyone else sees only those for places where they hold the role: an Organisation Admin sees their " +
        "Organisation's and its Workspaces' and Teams'; a Workspace editor (Project Editor) that Workspace's; a " +
        "Team leader that Team's. Someone who can make announcements nowhere gets 403. Give scope_type and " +
        "scope_id to list one place's. Returns each one's scope_type, scope_id, title (headline), body (message), " +
        "visual_type (name_change, vimeo or none), name_changes, audience, starts_on, ends_on, status (draft or " +
        "scheduled), current_status (draft, scheduled, live or ended), seen_count (people who have seen it), " +
        "seen_counts_by_source ({popup, whats_new}: how many first saw it in the popup and how many by opening it " +
        "in Wishlist › What's new) and learn_more_click_count.",
      inputSchema: {
        type: "object",
        properties: {
          scope_type: {
            type: "string",
            enum: ["Charity", "Project", "Team"],
            description: "With scope_id, only this place's: Charity (Organisation), Project (Workspace) or Team",
          },
          scope_id: { type: "number", description: "The Organisation, Workspace or Team ID" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only announcements changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/announcements", p),
    },

    {
      name: "makerble_get_announcement",
      description:
        "Get one Announcement (a popup: Makerble's own, or an Organisation's, Workspace's or Team's, see " +
        "scope_type and scope_id) by id, with how many people have seen it (seen_count; seen_counts_by_source " +
        "splits it into {popup, whats_new}: first seen in the popup, or by opening it in Wishlist › What's new) " +
        "and clicked its \"Learn more\" link (learn_more_click_count). System Access users can get any; anyone else only one " +
        "for a place where they are an Organisation Admin, Workspace editor or Team leader, otherwise 403.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Announcement ID" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/announcements/${id}`),
    },

    {
      name: "makerble_save_announcement",
      description:
        "Create or update an Announcement: a popup each signed-in user in its audience sees once, between its " +
        "start and end dates. Without id it creates one; with id it changes only the fields you send.\n\n" +
        "Whose announcement: to announce to the colleagues of an Organisation, a Workspace (Project) or a Team, " +
        "give scope_type (Charity, Project or Team) and scope_id when creating. Its audience is then always the " +
        "colleagues there (an Organisation's colleagues; a Workspace's editors, reporters and observers; a Team's " +
        "members and leaders; never Contacts with a login), so leave audience out. Each colleague sees at most one " +
        "of these a day, after any of Makerble's own. The user must be an Organisation Admin of that Organisation " +
        "(or of the Workspace's or Team's Organisation), an editor of that Workspace, or a leader of that Team; " +
        "otherwise 403. Find the ID with makerble_list_projects or makerble_list_teams. Without scope_type, it is " +
        "one of Makerble's own \"What's new in Makerble\" popups, which only System Access users (Makerble staff) " +
        "can make. An announcement never moves to another place, so scope_type and scope_id are ignored on " +
        "update.\n\n" +
        "Writing rules: title (the headline, up to 90 characters) is in sentence case and says plainly what " +
        "changed, e.g. \"Surveys now have a Duplicate button\". body (the message, up to 280 characters) says what " +
        "the person needs to do, which is often nothing, e.g. \"Nothing has moved. Only the names have changed.\" " +
        "Use Makerble's on-screen words (Contacts, Surveys, Workspaces), never database names.\n\n" +
        "Visual: for a feature with an Intro animation, use visual_type intro_animation with intro_key set to the " +
        "key of the feature's Intro (guidance panel), e.g. checklists. This is the default for a feature: the popup " +
        "plays the Intro's storyboard as it is when shown, so the two stay in step (the Intro must have an animation; " +
        "if it later loses it, the popup shows no visual). Only when the Intro's animation doesn't fit, for example " +
        "when just one part of a feature is new, use visual_type storyboard with a storyboard of the announcement's " +
        "own, in the same format and rules as an Intro's ({archetype, loop_seconds, alt, steps}); one that breaks the " +
        "rules is refused with 422 naming the problem. Both animations are for Makerble's own only. " +
        "For a rename, set visual_type to name_change and give 1 to 3 name_changes " +
        "[{old_name, new_name}], played as an animation in that order. For a video, set visual_type to vimeo " +
        "and vimeo_url (https://vimeo.com/<id>, or https://vimeo.com/<id>/<hash> for an unlisted video). " +
        "For a picture of the feature, such as a screenshot or illustration, set visual_type to image, give image " +
        "as {filename, data} with the file's contents in base64 (a PNG, JPG, GIF or WebP file of up to 5 MB), and " +
        "image_alt saying what the picture shows for screen reader users (required, up to 250 characters). The " +
        "popup shows it whole, never cropped. On update, leave image out to keep the saved one; changing " +
        "visual_type away from image removes it. The response's image_url links to the saved image. " +
        "Otherwise use none. The name change animation is for Makerble's own only. learn_more_url is optional: " +
        "for Makerble's own it must be a page in the Makerble User Guide " +
        "(https://makerble.atlassian.net/wiki/spaces/MCPD/...); for a place's it can be any https page.\n\n" +
        "Workflow: save it as a draft first (status draft, the default for a new one), which nobody sees, and " +
        "show the user the draft. Only set status to scheduled, with starts_on and ends_on, once they agree " +
        "(or use makerble_schedule_announcement to pick the next free days for one of Makerble's own), " +
        "because a scheduled announcement with today's date shows to people straight away. To end one early, " +
        "set ends_on to today. Editing a live one doesn't show it again to people who have already seen it.\n\n" +
        "Targeting (Makerble's own only, System Access users): roles narrows who sees it to people holding at least " +
        "one of the listed roles, in place of audience. Contacts with a login (active_participant) and Survey " +
        "Portal users (survey_portal_user) are left out unless you list their role. audience_rules narrows it " +
        "further by behaviour, as JSON over named facts: each rule is exactly one of {fact, params}, {all: [rules]}, " +
        "{any: [rules]} or {not: rule}. For example, only people whose organisation hasn't set up Distance " +
        "Travelled in any of their organisations: {\"all\": [{\"fact\": \"distance_travelled_not_set_up\"}]}. " +
        "Call makerble_list_announcement_facts first for the facts and their params; an unknown fact or param is " +
        "refused with 422, naming the rule. Send roles [] or audience_rules {} to clear them.\n\n" +
        "Pages (Makerble's own only, System Access users): page_keys limits it to some pages, so a feature is " +
        "announced where it lives, e.g. [\"contacts\"] for a Contacts feature shows it only when someone opens " +
        "Manage Contacts, including when they move there from another page without reloading. A page key is the " +
        "key of the page's Intro (guidance panel), such as contacts, events, checklists, surveys, tasks or " +
        "custom_tables; pages without an Intro can't be chosen. An unknown key is refused with 422, listing the " +
        "keys available. Send page_keys [] to show it on any page again (the default).\n\n" +
        "Button (Makerble's own only): for a feature announcement, set button_deep_link to the feature's page from " +
        "makerble_list_deep_links (usually its manage page, e.g. checklists, or its create page, e.g. create_contact) " +
        "and give button_label a label that says where it goes, e.g. \"Explore Checklists\". The button then closes the " +
        "popup and opens that page in the person's own organisation; for someone who can't open it, it only closes the " +
        "popup. Send null to clear it. The response's button_click_count says how many people clicked through.\n\n" +
        "Clicking the visual (Makerble's own only): set visual_deep_link to the feature's create link from " +
        "makerble_list_deep_links by default (e.g. create_event_catalogue), so clicking the animation, video or image " +
        "opens the feature. Left empty, the visual follows button_deep_link, then the launch's deep_link.\n\n" +
        "Feature tour (Makerble's own only): feature_tour_id links a feature tour (from makerble_list_feature_tours). " +
        "While that tour is live, the popup's button says \"Take the tour\" instead of button_label and starts the " +
        "tour on its first page. Send null to clear it.\n\n" +
        "Feature launch (Makerble's own only): feature_launch_id says which feature launch (from " +
        "makerble_list_feature_launches) the announcement is for. Wherever the announcement leaves body, " +
        "learn_more_url, button_deep_link or feature_tour_id empty, the popup and What's new use the launch's " +
        "short_description, user_guide_url, deep_link and feature_tour_id, so body can be left empty while the " +
        "launch has a short_description. Send null to clear it.\n\n" +
        "Placement (Makerble's own only): placement during_build shows it on the screen a new organisation sees while " +
        "Makerble builds its first workspaces after the onboarding journey, instead of in the popup. \"During build\" " +
        "announcements never pop up and aren't listed in What's new: while live, they take turns on that screen in " +
        "priority order (1 first), each for display_seconds (3 to 120, default 10), until the build finishes. Use them " +
        "for short tips a new organisation can read while it waits. The default placement is popup.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Announcement to update. Leave out to create a new one." },
          scope_type: {
            type: "string",
            enum: ["Charity", "Project", "Team"],
            description: "When creating: whose announcement, an Organisation (Charity), Workspace (Project) or Team. Leave out for Makerble's own.",
          },
          scope_id: { type: "number", description: "When creating, with scope_type: the Organisation, Workspace or Team ID" },
          title: { type: "string", description: "Headline, sentence case, up to 90 characters" },
          body: { type: ["string", "null"], description: "Message, up to 280 characters. May be empty for an announcement whose feature launch has a short_description" },
          visual_type: { type: "string", enum: ["name_change", "vimeo", "image", "intro_animation", "storyboard", "none"] },
          name_changes: {
            type: "array",
            description: "For name_change: 1 to 3 renames, in the order they play",
            items: {
              type: "object",
              properties: { old_name: { type: "string" }, new_name: { type: "string" } },
              required: ["old_name", "new_name"],
            },
          },
          vimeo_url: { type: "string", description: "For vimeo: the Vimeo link" },
          image: {
            type: "object",
            description:
              "For image: the picture, as {filename, data} with data the file's contents in base64. A PNG, JPG, GIF " +
              "or WebP file of up to 5 MB. Leave out on update to keep the saved image.",
            properties: {
              filename: { type: "string", description: "The file's name, e.g. duplicate-survey.png" },
              data: { type: "string", description: "The file's contents in base64" },
            },
            required: ["filename", "data"],
          },
          intro_key: {
            type: "string",
            description: "For intro_animation (Makerble's own only): the key of the Intro whose animation it plays, e.g. checklists",
          },
          storyboard: {
            type: "object",
            description:
              "For storyboard (Makerble's own only): the announcement's own animation, {archetype, loop_seconds, alt, " +
              "steps}, with the same rules as an Intro's storyboard, including illustration storyboards (CP-9348), which " +
              "an announcement plays without their crop. Use only when the Intro's animation doesn't fit.",
          },
          image_alt: {
            type: "string",
            description: "For image, required: what the picture shows, read out by screen readers. Up to 250 characters.",
          },
          learn_more_url: {
            type: "string",
            description: "Optional. A Makerble User Guide page for Makerble's own; any https page for a place's",
          },
          button_label: { type: "string", description: "Up to 24 characters; defaults to \"Got it\"" },
          audience: {
            type: "string",
            enum: ["everyone", "colleagues", "administrators"],
            description:
              "Makerble's own only. everyone: every signed-in user. colleagues: everyone except Contacts with a " +
              "login. administrators: Organisation Admins. Ignored for a place's announcement, and when roles has any.",
          },
          roles: {
            type: "array",
            items: {
              type: "string",
              enum: ["organisation_admin", "editor", "reporter", "observer", "team_leader", "active_participant", "survey_portal_user"],
            },
            description:
              "Makerble's own only. Show it only to people holding one of these roles, in place of audience: " +
              "organisation_admin (Organisation Admin), editor (Workspace editor), reporter, observer, team_leader, " +
              "active_participant (Contact with a login), survey_portal_user. Empty or left out: audience decides.",
          },
          audience_rules: {
            type: "object",
            description:
              "Makerble's own only. Behaviour rules over named facts from makerble_list_announcement_facts, e.g. " +
              "{\"all\": [{\"fact\": \"distance_travelled_not_set_up\", \"params\": {\"across\": \"all_organisations\"}}]}. " +
              "{} for none.",
          },
          page_keys: {
            type: "array",
            items: { type: "string" },
            description:
              "Makerble's own only. The pages it shows on, by each page's Intro key, e.g. [\"contacts\"] for Manage " +
              "Contacts. Empty or left out when creating: any page. Sent, it replaces the list.",
          },
          button_deep_link: {
            type: ["string", "null"],
            description:
              "Makerble's own only. The deep link the button opens (a name from makerble_list_deep_links); null for a " +
              "button that only closes the popup",
          },
          visual_deep_link: {
            type: ["string", "null"],
            description:
              "Makerble's own only. The deep link that clicking the animation, video or image opens (a name from " +
              "makerble_list_deep_links), usually the feature's create link; null to follow the button's",
          },
          feature_tour_id: {
            type: ["number", "null"],
            description: "Makerble's own only. The feature tour its button starts with \"Take the tour\" while the tour is live; null to clear",
          },
          feature_launch_id: {
            type: ["number", "null"],
            description: "Makerble's own only. The feature launch it announces; its message, links and tour fill any left empty here. null to clear",
          },
          placement: {
            type: "string",
            enum: ["popup", "during_build"],
            description: "Makerble's own only. popup (the default) or during_build: on the building screen after the onboarding journey",
          },
          priority: { type: "number", description: "For during_build: the order they show in, 1 first (default 1)" },
          display_seconds: { type: "number", description: "For during_build: seconds it shows before the next, 3 to 120 (default 10)" },
          starts_on: { type: "string", description: "First day it shows (YYYY-MM-DD); needed to schedule" },
          ends_on: { type: "string", description: "Last day it shows (YYYY-MM-DD); needed to schedule" },
          status: { type: "string", enum: ["draft", "scheduled"], description: "draft (nobody sees it) or scheduled" },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/announcements/${id}`, body) : post("/announcements", body)),
    },

    {
      name: "makerble_list_deep_links",
      description:
        "List Makerble's deep links: the pages a link can open in the signed-in person's own organisation, such as " +
        "Manage Checklists (checklists) or Create a contact (create_contact). Each has its name, a readable label in " +
        "on-screen words, its group (Contacts, Events, Surveys, ...) and the role the person needs: user (anyone signed " +
        "in), member (an Editor, Reporter or Observer of the organisation or one of its Workspaces) or editor (an Editor " +
        "of the organisation). A record link opens one record, such as the first Contact the person can see.\n\n" +
        "When to use: to choose where an Announcement's button goes (button_deep_link in makerble_save_announcement), " +
        "usually the feature's manage page, or its create page. The same names work as " +
        "https://www.makerble.com/deeplink/<name> in the User Guide. The list only changes with a release. Only System " +
        "Access users (Makerble staff) can use it; anyone else gets 403.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/deep_links"),
    },

    {
      name: "makerble_list_announcement_facts",
      description:
        "List the named facts an Announcement's audience_rules can use to target people by behaviour, such as " +
        "distance_travelled_not_set_up (the person's organisation hasn't set up Distance Travelled) or " +
        "has_not_added_a_story (they haven't added a story yet). Each fact has a key (what a rule names), a " +
        "description, a label and its params with the values they accept and their default. A fact about a " +
        "person's organisations takes across: for someone in several organisations, whether it must hold for any " +
        "one of them (any_organisation, the default), every one (all_organisations) or the oldest one they belong " +
        "to (first_organisation).\n\n" +
        "When to use: before setting audience_rules with makerble_save_announcement, to see which facts exist. " +
        "Facts are written in Makerble's code, so the list only changes with a release. Only System Access users " +
        "(Makerble staff) can use it; anyone else gets 403.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/announcements/facts"),
    },

    {
      name: "makerble_schedule_announcement",
      description:
        "Schedule one of Makerble's own \"What's new in Makerble\" Announcements on the next free days. Each " +
        "person sees at most one of Makerble's announcements a day, so announcements whose dates overlap take " +
        "turns and the later ones wait. This sets the start date to the first day, from today, on which no other " +
        "Makerble announcement starts, keeps the announcement's own length (14 days if it has no dates yet), and " +
        "sets its status to scheduled. Any dates it had are replaced.\n\n" +
        "When to use: once the feature an announcement describes is live on production, to schedule its draft " +
        "(made earlier with makerble_save_announcement). Don't use it before the feature is live: a scheduled " +
        "announcement whose start date is today shows to people straight away. To choose the dates yourself, use " +
        "makerble_save_announcement with status scheduled, starts_on and ends_on instead.\n\n" +
        "Only System Access users (Makerble staff) can use it (otherwise 403), and only for Makerble's own " +
        "announcements: an Organisation's, Workspace's or Team's gets 422. Returns the Announcement with its new " +
        "starts_on, ends_on and status.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Announcement to schedule (from makerble_list_announcements)" },
        },
        required: ["id"],
      },
      handler: ({ id }) => patch(`/announcements/${id}`, { schedule_on_next_free_days: true }),
    },

    {
      name: "makerble_list_whats_new",
      description:
        "List the signed-in user's Wishlist › What's new (the gift icon): the \"What's new in Makerble\" " +
        "Announcements that have gone live for them, and scheduled ones still to start that they can read early, " +
        "most recently written first (not by start date), with whether they have seen each one. Use it " +
        "when someone asks what's new in Makerble, what they have missed, or about a recent feature. Only " +
        "Makerble's own announcements for an audience the user is in are listed, never an Organisation's, " +
        "Workspace's or Team's. Listing them doesn't mark them seen; the user still gets an unseen one in the " +
        "popup. Each has id, title (headline), body (message), starts_on, section (new_since_joined: it started " +
        "on or after the day the user's account was made; before_joined), visual_type, image_url, vimeo_url, " +
        "learn_more_url (a Makerble User Guide page), includes_tour and feature_tour_id (its button starts that " +
        "feature tour), asked_for (it answered one of the user's own requests in Wishlist › Your wishlist), " +
        "seen and seen_at.",
      inputSchema: {
        type: "object",
        properties: {
          section: {
            type: "string",
            enum: ["new_since_joined", "before_joined"],
            description: "Only this section. Leave out for both, newest first",
          },
          filter: {
            type: "string",
            enum: ["unread", "read"],
            description:
              "unread: only the ones the user hasn't opened yet (What's new › Unread), e.g. to tell them what they've " +
              "missed. read: only the ones they have opened (What's new › Read). Leave out for both",
          },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only announcements changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/whats_new", p),
    },

    {
      name: "makerble_list_wishes",
      description:
        "List the signed-in user's own Wishlist: the feature requests and feedback they have sent Makerble " +
        "from the gift icon (Wishlist › Your wishlist), newest first. Use it when someone asks what they've " +
        "asked Makerble for, or what happened to a request. Only the user's own are ever returned, never a " +
        "colleague's. Each has kind (feature_request or feedback), body (what they wrote), status (where it is, " +
        "in the words they see: \"Received\", \"We are looking at this\", \"Estimate sent to your bill payer\", " +
        "\"Being built\", \"Shipped\"; feedback reads \"Read by the Makerble team\"), helpdesk_key (the Helpdesk " +
        "ticket a feature request became, e.g. MC-2501, once it exists) and announcement_id (the Announcement " +
        "that answered it, if any).",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only items changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/wishes", p),
    },

    {
      name: "makerble_create_wish",
      description:
        "Send Makerble a feature request or feedback for the signed-in user, as Wishlist › Your wishlist " +
        "(the gift icon) does. kind feature_request goes to Makerble's Helpdesk and shows as \"Received\" " +
        "straight away; if it needs custom work, Makerble sends an estimate to the organisation's bill payer, " +
        "not to the user. kind feedback stays in Makerble and is read by the Makerble team.\n\n" +
        "Workflow: write body in the user's own words, describing what they'd like Makerble to do and why. " +
        "Never include names or details of the people the organisation supports (its Contacts). Show the user " +
        "the text and get their agreement before sending, because it goes to Makerble's team. If the user " +
        "belongs to more than one organisation, ask which one it's about and pass its charity_id.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["feature_request", "feedback"] },
          body: { type: "string", description: "What they'd like, up to 2,000 characters. No details of people they support." },
          charity_id: {
            type: "number",
            description: "Which of the user's organisations it's about. Needed only if they belong to more than one.",
          },
        },
        required: ["kind", "body"],
      },
      handler: (body) => post("/wishes", body),
    },

    {
      name: "makerble_raise_helpdesk_ticket",
      description:
        "Raise a ticket with the Makerble support team (the Helpdesk) for the signed-in user, as the Raise a " +
        "ticket button in Makerble's AI Autopilot does. Use it when the user has a problem in Makerble you " +
        "can't solve (usually a bug), or asks you to report something. The ticket is raised on the user's " +
        "behalf: it appears under their name and they get the Helpdesk's emails. Returns the ticket's key " +
        "(e.g. MC-321) and url, its page in the Help Centre; give both to the user. A 503 means the Helpdesk " +
        "couldn't be reached and nothing was raised: say so and suggest trying again later.\n\n" +
        "Workflow: pick the type, then write summary (one line) and what_happened (what the user was trying " +
        "to do, what they expected, what happened instead, any error message, and what has been tried). " +
        "Never include names or details of the people the organisation supports (its Contacts). Show the " +
        "user the ticket and get their agreement before raising it. For a feature request, " +
        "makerble_create_wish is usually better, as it also appears in the user's Wishlist. If the user " +
        "belongs to more than one organisation, ask which one it's about and pass its charity_id.",
      inputSchema: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["bug", "technical_support", "feature", "other"],
            description:
              "bug (Report a bug: something is broken), technical_support (help using Makerble or with their " +
              "account), feature (Suggest a new feature) or other (Other questions)",
          },
          summary: { type: "string", description: "One line saying what the problem is, up to 120 characters" },
          what_happened: {
            type: "string",
            description: "What happened, for the support team, up to 5,000 characters. No details of people they support.",
          },
          charity_id: {
            type: "number",
            description: "Which of the user's organisations it's about. Needed only if they belong to more than one.",
          },
        },
        required: ["type", "summary", "what_happened"],
      },
      handler: (body) => post("/helpdesk_tickets", body),
    },

    {
      name: "makerble_list_coming_soon",
      description:
        "List what Makerble has committed to building next, as Wishlist › Coming soon shows it (the API calls " +
        "these Roadmap items): building_now items first, then up_next, each in order, with no dates. Use it " +
        "when someone asks whether a feature is planned. Anyone can read the published items. Makerble staff " +
        "(System Access) also see unpublished ones, and stale is true for any unchanged for 60 days. Returns " +
        "each item's title, body (description), stage, stage_label, position and published.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only items changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/roadmap_items", p),
    },

    {
      name: "makerble_save_coming_soon_item",
      description:
        "Create or update an item in Wishlist › Coming soon (a Roadmap item): something Makerble has " +
        "committed to building. Without id it creates one at the end of its stage; with id it changes only " +
        "the fields you send, and moving it to another stage puts it at the end of that stage. Only users " +
        "with System Access (Makerble staff) can use this; anyone else gets 403.\n\n" +
        "Writing rules: title (up to 90 characters) names the feature in customer language, e.g. " +
        "\"Formula Trackers\". body (up to 280 characters) says what it will let people do, e.g. \"Add metrics " +
        "together to show a combined result.\" Never give dates. Use Makerble's on-screen words (Contacts, " +
        "Surveys, Workspaces), never database names.\n\n" +
        "Workflow: create it with published false first, which only Makerble staff see, and show the user. Set " +
        "published to true once they agree, because a published item shows to every Makerble user.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The item to update. Leave out to create a new one." },
          title: { type: "string", description: "Up to 90 characters, customer language" },
          body: { type: "string", description: "What it will let people do, up to 280 characters, no dates" },
          stage: { type: "string", enum: ["building_now", "up_next"], description: "Building now or Up next" },
          published: { type: "boolean", description: "Whether every Makerble user sees it in Coming soon" },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/roadmap_items/${id}`, body) : post("/roadmap_items", body)),
    },

    // ── Welcome Tours (CP-9049) ──────────────────────────────────────────────
    {
      name: "makerble_list_tours",
      description:
        "List Welcome Tours. A Welcome Tour is the guided tour of Makerble's own pages that a new colleague is " +
        "offered after adding their name and photo on their welcome journey: each stop dims the page except one " +
        "area (e.g. the Spaces menu, or the Contacts table) and shows a card, and either waits for Next or asks " +
        "them to click something (action: click). A tour belongs to an Organisation and, optionally, one of its " +
        "Teams; team_id null means the Organisation's default tour, for people whose teams have none. Only a live " +
        "tour is shown to people. mode required is shown as Mandatory: people can put it off with \"I'll do this " +
        "later\" up to later_limit times, then must finish it. Makerble staff (System Access) see every tour; an " +
        "Organisation Admin sees their own Organisation's tours; anyone else gets 403. Returns each tour with its " +
        "stops in order.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "Only this Organisation's tours" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only tours changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/tours", p),
    },

    {
      name: "makerble_get_tour",
      description:
        "Get one Welcome Tour by id, with its settings and its stops in order (group, title, text, what to click, " +
        "the text shown after the click, and whether a click stop can be skipped), and watch_checklist_ids, the " +
        "Checklists that Watch the journey shows straight after the tour. Makerble staff, or an " +
        "Organisation Admin of its Organisation.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Welcome Tour ID" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/tours/${id}`),
    },

    {
      name: "makerble_save_tour",
      description:
        "Create or update a Welcome Tour, or change an Organisation's welcome journey settings.\n\n" +
        "Organisation Admins can change what their Welcome journey settings page changes on their own " +
        "Organisation's tours: mode (required = Mandatory, optional = people can skip or end it), start_skippable " +
        "(\"People can skip the tour when it is first offered\"), later_limit (how many times someone can choose " +
        "\"I'll do this later\", 1 to 10), and in stops, each named by id or stop_key: included (whether the tour " +
        "shows the stop; an unticked stop keeps its wording), body (its wording, up to 280 characters of plain " +
        "text; empty uses Makerble's default_body) and skippable (stops that ask for a click). A stop_key the tour " +
        "doesn't have yet adds that stop. The Essentials stops (navbar_spaces, navbar_user) are always included. " +
        "watch_checklist_ids chooses up to 2 Checklists (ids from makerble_list_checklists) for Watch the journey, " +
        "the step of the welcome journey straight after the tour that walks a new colleague through each " +
        "Checklist's steps; a person sees only those on their own workspaces (projects), and [] falls back to up " +
        "to 2 Checklists on their workspaces, most recently updated first. More than 2 is refused. " +
        "Only the fields sent change. They can also set photo_skippable (\"People can skip adding a profile " +
        "picture\") and watch_skippable (\"People can skip Watch the journey\") for the whole Organisation, with " +
        "organisation_id and no id.\n\n" +
        "Makerble staff (System Access) can change everything: without id it creates a tour (name and " +
        "organisation_id needed; it starts as a draft nobody sees), with id it changes only the fields sent. " +
        "Each stop's stop_key is the key of one of the stops Makerble knows: call makerble_list_tour_stops to see " +
        "them all, grouped by feature (Contacts, Events, Checklists, Registers, Reports and more), with the page " +
        "each opens and its default wording. A stop with _destroy: true is removed. Each Team, and the default, can have one live tour.\n\n" +
        "Workflow: get the tour first, change what the user asked for, and save. Make a tour live only once the " +
        "user agrees, because live tours are offered to people straight away.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Welcome Tour to update. Leave out to create one (staff only)." },
          organisation_id: { type: "number", description: "The Organisation, when creating a tour or setting photo_skippable or watch_skippable" },
          photo_skippable: { type: "boolean", description: "Whether people joining the Organisation can skip adding a profile picture" },
          watch_skippable: { type: "boolean", description: "Whether people joining the Organisation can skip Watch the journey, the Checklists shown after the tour" },
          name: { type: "string" },
          team_id: { type: ["number", "null"], description: "The Team it is for; null for the Organisation's default" },
          mode: { type: "string", enum: ["required", "optional"] },
          status: { type: "string", enum: ["draft", "live"] },
          start_skippable: { type: "boolean" },
          later_limit: { type: "number", description: "1 to 10" },
          watch_checklist_ids: {
            type: "array",
            items: { type: "number" },
            maxItems: 2,
            description: "Up to 2 Checklist ids, in order, for Watch the journey after the tour; [] to clear",
          },
          stops: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number" },
                position: { type: "number" },
                group_name: { type: "string" },
                stop_key: { type: "string", description: "Names the stop instead of id; adds it if the tour doesn't have it" },
                title: { type: "string" },
                body: { type: "string", description: "The stop's wording; empty uses Makerble's default_body" },
                included: { type: "boolean", description: "Whether the tour shows this stop" },
                action_text: { type: "string" },
                after_text: { type: "string" },
                skippable: { type: "boolean" },
                _destroy: { type: "boolean" },
              },
            },
          },
        },
      },
      handler: async ({ id, photo_skippable, watch_skippable, ...body }) => {
        if ((photo_skippable !== undefined || watch_skippable !== undefined) && !id) {
          return patch(`/organisations/${body.organisation_id}/welcome_journey_settings`, { photo_skippable, watch_skippable });
        }
        return id ? patch(`/tours/${id}`, body) : post("/tours", body);
      },
    },

    // ── Feature tours (CP-9155) ──────────────────────────────────────────────
    {
      name: "makerble_list_feature_tours",
      description:
        "List feature tours (CP-9155). A feature tour is a short guided tour that introduces one feature to people " +
        "who already use Makerble, unlike a Welcome Tour, which is a new colleague's first tour. It belongs to no " +
        "Organisation: Makerble staff write it once. A live tour with a page_key is offered by \"Take the tour\" on " +
        "that page's Intro (the Show/Hide Guidance panel at the top of a Manage page, e.g. page_key contacts); each " +
        "Intro has at most one live tour. status is draft, amends_needed (a draft that came back from review) or " +
        "live; only a live tour is shown to anyone. auto_prompt offers it once, the first time someone opens its page. Each " +
        "stop is one of the stops Welcome Tours use (stop_key) and shows Makerble's default_title and default_body " +
        "unless it has its own title or body. Makerble staff (System Access) only; anyone else gets 403. Returns " +
        "each tour with its stops in order, and its launch_url: a link that starts the tour from its first stop " +
        "for whoever opens it, while the tour is live. Put launch_url in a user guide article, an email, an " +
        "announcement or a chat reply to let someone take the tour.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only feature tours changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/feature_tours", p),
    },

    {
      name: "makerble_list_tour_stops",
      description:
        "List the stops Makerble knows (CP-9252): the building blocks of every Welcome Tour and feature tour. Each " +
        "stop focuses on one part of one Makerble page, such as the Filters button on Contacts (Beneficiaries in " +
        "the API). Use a stop's key as the stop_key of a stop in makerble_save_feature_tour or makerble_save_tour.\n\n" +
        "Stops come grouped by feature (group_name: Essentials, Contacts, Events, Checklists, Results Canvas, " +
        "Snapshot, Reports, Registers, Event Catalogues, Personal Portals, Media Gallery and more; Other for a stop " +
        "with no group), in the order a tour should visit them. For each stop it returns: key; label (which part of " +
        "which page); page (the page it opens, e.g. \"Contacts (contacts)\" or \"The first Checklist the person can " +
        "see\"); action and action_label (whether it waits for Next or for a click); default_title and default_body " +
        "(Makerble's wording, shown unless the tour's stop has its own); empty (the wording shown instead to someone " +
        "who can open the page but has nothing on it yet, or null if the stop is skipped for them); and shown_to " +
        "(who sees it, e.g. \"Only for Organisation Editors\"); and feature_tour_count and welcome_tour_count (how many " +
        "tours use it). A stop the person can't use is skipped when the tour runs.\n\n" +
        "Send group_name to list one feature's stops, e.g. Registers. The list changes only when Makerble releases " +
        "new stops. Makerble staff (System Access) only; anyone else gets 403.",
      inputSchema: {
        type: "object",
        properties: {
          group_name: { type: "string", description: "Only the stops in this feature group, e.g. Registers" },
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200; there are fewer than 50 stops, so 200 lists them all at once" },
        },
      },
      handler: (p) => get("/tour_stops", p),
    },

    {
      name: "makerble_update_tour_stop",
      description:
        "Change Makerble's default title and text for one tour stop (CP-9252), as Site Overview › Tour Stops does. " +
        "A tour stop is one step of a Welcome Tour or feature tour, focused on one part of one Makerble page. Every " +
        "tour stop that has no wording of its own shows the new default straight away, in every tour that uses " +
        "it, so check feature_tour_count and welcome_tour_count from makerble_list_tour_stops and confirm with the " +
        "user first.\n\n" +
        "Only the fields sent change. Sending a field empty, or the same as Makerble's original wording, goes back " +
        "to the original. Returns the stop as makerble_list_tour_stops lists it. Marketing and Admin users " +
        "(Makerble staff) only; Support users and anyone else get 403. To change the wording in one tour only, set " +
        "that stop's title or body with makerble_save_feature_tour or makerble_save_tour instead.",
      inputSchema: {
        type: "object",
        properties: {
          key: { type: "string", description: "The stop's key, from makerble_list_tour_stops, e.g. contacts_table" },
          default_title: { type: "string", description: "Up to 120 characters; empty goes back to Makerble's original" },
          default_body: { type: "string", description: "Up to 600 characters; empty goes back to Makerble's original" },
        },
        required: ["key"],
      },
      handler: ({ key, ...body }) => patch(`/tour_stops/${encodeURIComponent(key)}`, body),
    },

    {
      name: "makerble_get_feature_tour",
      description:
        "Get one feature tour by id, with its key, name, status, page_key (the Intro that offers it), auto_prompt, " +
        "launch_url (a link that starts the tour for whoever opens it, while it is live) " +
        "and its stops in order, each with its own title and body (null means Makerble's default_title and " +
        "default_body are shown) and whether it waits for Next or a click (action). Makerble staff only.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The feature tour ID, from makerble_list_feature_tours" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/feature_tours/${id}`),
    },

    {
      name: "makerble_get_feature_tour_funnel",
      description:
        "See how people get on with a feature tour (CP-9255): the same numbers as its Funnel page in Site Overview › " +
        "Feature Tours. Returns totals (started: everyone who has taken it; completed; in_progress; ended_early) and, " +
        "for each stop in order, how many people reached it, completed it, skipped it themselves (skipped_by_user) or " +
        "had it skipped because they couldn't use it (skipped_by_system), counting each person once per stop and " +
        "event. Stop counts start on counts_since, the day they were first recorded (null before anyone has taken a " +
        "step); the totals cover everyone. Use it after a tour goes live to find the stop where people drop out or " +
        "where many are skipped by the system (a stop that needs data or a permission most people lack). Makerble " +
        "staff (System Access) only; anyone else gets 403.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The feature tour ID, from makerble_list_feature_tours" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/feature_tours/${id}/funnel`),
    },

    {
      name: "makerble_save_feature_tour",
      description:
        "Create or update a feature tour, the short tour that introduces one feature to people already using " +
        "Makerble. Makerble staff (System Access) only.\n\n" +
        "Without id it creates one: key (unique, lowercase words joined by underscores, e.g. contacts_filters) and " +
        "name are needed, and it starts as a draft nobody sees. With id it changes only the fields sent. page_key is " +
        "the page whose Intro offers it with \"Take the tour\" (e.g. contacts, events; null for none, so it starts " +
        "only from an announcement; to choose the tour from the Intro's side, use feature_tour_id in " +
        "makerble_update_guidance_panel). status is draft or amends_needed (nobody sees it; amends_needed marks a " +
        "draft that came back from review) or live. auto_prompt offers it once on someone's first visit to that page. Each stop's " +
        "stop_key is the key of one of the stops Makerble knows, the same stops Welcome Tours use: call " +
        "makerble_list_tour_stops for them all, grouped by feature, with the page each opens, whether it waits for " +
        "Next or a click, its default wording and who it is shown to. A tour about one feature usually takes every " +
        "stop in that feature's group, in the order listed. Leave a stop's title or body empty to show " +
        "Makerble's default. A stop with id changes it, a stop without id adds one, and _destroy: true removes it. " +
        "A tour can't be live without a stop, and only one live tour can use each page_key.\n\n" +
        "Workflow: list or get the tour first, call makerble_list_tour_stops (with group_name for one feature) to " +
        "choose its stops, change what the user asked for, and save. Make a tour live only once the user agrees, " +
        "because a live tour is offered to people straight away.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The feature tour to update. Leave out to create one." },
          key: { type: "string", description: "Unique, lowercase words joined by underscores" },
          name: { type: "string" },
          status: { type: "string", enum: ["draft", "amends_needed", "live"] },
          page_key: { type: ["string", "null"], description: "The key of the page whose Intro offers the tour, e.g. contacts; null for none" },
          auto_prompt: { type: "boolean", description: "Offer the tour once, the first time someone opens its page" },
          stops: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number", description: "Changes this stop; leave out to add one" },
                position: { type: "number" },
                stop_key: { type: "string" },
                title: { type: "string", description: "Up to 120 characters; empty uses Makerble's default_title" },
                body: { type: "string", description: "Up to 600 characters; empty uses Makerble's default_body" },
                _destroy: { type: "boolean" },
              },
            },
          },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/feature_tours/${id}`, body) : post("/feature_tours", body)),
    },

    {
      name: "makerble_delete_feature_tour",
      description:
        "Delete a feature tour, its stops and everyone's progress through it. Makerble staff only. Check with the " +
        "user first; to stop offering a tour without losing it, set its status to draft with " +
        "makerble_save_feature_tour instead.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The feature tour ID" } },
        required: ["id"],
      },
      handler: ({ id }) => del(`/feature_tours/${id}`),
    },

    // ── Feature launches (CP-9271) ───────────────────────────────────────────
    {
      name: "makerble_list_feature_launches",
      description:
        "List feature launches (CP-9271): one record per Makerble feature holding its launch content, kept by " +
        "Makerble staff in Site Overview › Feature launches. Each has the feature's name as people see it in " +
        "Makerble (e.g. Registers), its tier (minor, standard or major), the short_description its announcements " +
        "show, a longer email_description for the feature launch emails, its links (user_guide_url, blog_url, " +
        "deep_link, feature_tour_id, intro_key), its email visual (gif, still_frame, image or none) and which of " +
        "its links the email shows (email_primary_link as the main button, email_text_links as up to two text " +
        "links), its Jira keys, released_on and the ids of the announcements for it. Use search to find a launch " +
        "by name before creating one, so a feature never gets two. Makerble staff (System Access) only; anyone " +
        "else gets 403.",
      inputSchema: {
        type: "object",
        properties: {
          search: { type: "string", description: "Only launches whose name contains this text, ignoring case" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only feature launches changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/feature_launches", p),
    },

    {
      name: "makerble_get_feature_launch",
      description:
        "Get one feature launch by id: its name, tier, short and email descriptions, links, email visual (with the " +
        "uploaded image's, GIF's and still frame's addresses once there are any), email links, Jira keys, " +
        "video_url (an MP4 of the feature's animation, once one is made with makerble_save_feature_launch's " +
        "make_video), " +
        "released_on and the ids of the announcements for it. Makerble staff only.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The feature launch ID, from makerble_list_feature_launches" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/feature_launches/${id}`),
    },

    {
      name: "makerble_save_feature_launch",
      description:
        "Create or update a feature launch, the record that holds a Makerble feature's launch content for its " +
        "announcements and the feature launch emails. Makerble staff (System Access) only.\n\n" +
        "Without id it creates one: name is needed and must be unique, ignoring case. With id it changes only the " +
        "fields sent; send null or an empty string to clear one, and jira_keys or email_text_links replace the " +
        "whole list. Write descriptions in the words people see in Makerble (Contacts, Surveys, organisation), in " +
        "sentence case. short_description is the announcement message (up to 280 characters). email_description " +
        "is 2 to 4 sentences, up to 600 characters: what it is, why it matters and how to start. user_guide_url " +
        "must be a Makerble User Guide page (https://makerble.atlassian.net/wiki/spaces/MCPD/...), blog_url any " +
        "https address, and deep_link a name from makerble_list_deep_links. email_visual is gif or still_frame " +
        "(made from the feature's animation), image (send email_image as { filename, data } with the data in " +
        "base64: a PNG, JPG, GIF or WebP up to 5 MB) or none, and every visual but none needs email_visual_alt. " +
        "email_primary_link and each of email_text_links is deep_link, tour, user_guide or blog, and the launch " +
        "must have that link; text links are up to two, not repeating the main button.\n\n" +
        "Workflow: search makerble_list_feature_launches by name first and update the launch if it exists. To link " +
        "an announcement to it, set feature_launch_id with makerble_save_announcement. When a blog post is " +
        "published, set blog_url and add blog to email_text_links if there is room.\n\n" +
        "Video: send make_video: true to make an MP4 of the feature's animation (the one its email GIF is made " +
        "from: its Intro's, or else its newest announcement's) for Vimeo, the website and social posts: 1920 by " +
        "1080 (or an illustration storyboard's crop at 1920 wide), 30 frames a second, the finished picture's " +
        "hold and then one loop. It is made in the background and takes a few minutes. The response's notices " +
        "says whether it is being made or why it can't be (no animation); check video_url with " +
        "makerble_get_feature_launch afterwards. Making it again replaces the last one.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The feature launch to update. Leave out to create one." },
          name: { type: "string", description: "The feature's name as people see it in Makerble, up to 80 characters; unique" },
          tier: { type: "string", enum: ["minor", "standard", "major"] },
          short_description: { type: ["string", "null"], description: "The announcement message, up to 280 characters" },
          email_description: { type: ["string", "null"], description: "2 to 4 sentences, up to 600 characters" },
          user_guide_url: { type: ["string", "null"], description: "A page in the Makerble User Guide" },
          blog_url: { type: ["string", "null"], description: "The blog post, an https address" },
          deep_link: { type: ["string", "null"], description: "A deep link name, from makerble_list_deep_links" },
          feature_tour_id: { type: ["number", "null"], description: "The feature tour, from makerble_list_feature_tours" },
          intro_key: { type: ["string", "null"], description: "The key of the feature's Intro, from makerble_list_guidance_panels" },
          email_visual: { type: "string", enum: ["gif", "still_frame", "image", "none"] },
          email_visual_alt: { type: ["string", "null"], description: "What the visual shows, up to 250 characters" },
          email_image: {
            type: "object",
            description: "For an image visual: the file as base64",
            properties: { filename: { type: "string" }, data: { type: "string", description: "The file's contents in base64" } },
            required: ["filename", "data"],
          },
          email_primary_link: { type: ["string", "null"], enum: ["deep_link", "tour", "user_guide", "blog", null] },
          email_text_links: {
            type: "array",
            maxItems: 2,
            items: { type: "string", enum: ["deep_link", "tour", "user_guide", "blog"] },
          },
          jira_keys: { type: "array", items: { type: "string" }, description: "Jira keys such as CP-9271" },
          released_on: { type: ["string", "null"], description: "The day it reached production (YYYY-MM-DD)" },
          make_video: { type: "boolean", description: "true to make an MP4 of the feature's animation in the background" },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/feature_launches/${id}`, body) : post("/feature_launches", body)),
    },

    {
      name: "makerble_preview_feature_launch_email",
      description:
        "See the feature launch email (the email that tells people about new Makerble features) for up to 10 " +
        "feature launches, as one person would get it, or send yourself a test of it. Makerble staff (System " +
        "Access) only.\n\n" +
        "Each feature launch shows its name, email visual, email description, a main button and up to two text " +
        "links. Links into Makerble (a deep link such as \"Open Registers\", and Take the tour) show only for a " +
        "user whose account can open them; everyone else gets the User Guide and blog links. So send user_email to " +
        "see it as that Makerble user gets it, or leave it out to see it as someone without a Makerble account.\n\n" +
        "Returns the subject, who it would go to, and the html and plain-text versions. With send_test: true it " +
        "instead emails it to you, and only you, with a subject starting [Test], and returns where it went.\n\n" +
        "Workflow: find the launches with makerble_list_feature_launches, preview first to check the links each " +
        "person gets, then send a test.",
      inputSchema: {
        type: "object",
        properties: {
          feature_launch_ids: {
            type: "array",
            minItems: 1,
            maxItems: 10,
            items: { type: "number" },
            description: "The feature launches to show, in this order, from makerble_list_feature_launches",
          },
          user_email: { type: "string", description: "See it as this Makerble user gets it. Leave out for someone without an account" },
          intro: { type: "string", description: "An opening paragraph, shown before the feature launches" },
          subject: { type: "string", description: "The subject. Leave out to name the features" },
          send_test: { type: "boolean", description: "true to email it to yourself instead of returning it" },
        },
        required: ["feature_launch_ids"],
      },
      handler: ({ send_test, ...body }) =>
        post(send_test ? "/feature_launches/email_test" : "/feature_launches/email_preview", body),
    },

    {
      name: "makerble_get_weekly_email",
      description:
        "Get one week's weekly email of feature announcements: the email Makerble sends its users each week about " +
        "new features (Site Overview › Weekly email). Makerble staff (System Access) only.\n\n" +
        "A week runs Monday to Sunday. Its email is filled automatically with the feature launches of Makerble's " +
        "own announcements that start that week, and staff can add, remove and reorder them, write a subject and an " +
        "opening paragraph, pause it, and approve it. Each person gets only the items whose announcement they are in " +
        "the audience of; Contacts with a login, Survey Portal users and people who turned it off get nothing, and a " +
        "week with no items sends nothing.\n\n" +
        "Leave week out for the coming week's email (this week's until it has been sent, then next week's), or send " +
        "any date in another week. Returns week_starts_on, status (open or sent), editable, paused, subject, intro, " +
        "send_at (when it goes automatically), waiting_for_approval (true while it needs makerble_approve_weekly_email), " +
        "items (feature_launch_id, name, position, source), sent_at, recipients_count, and setting (how it is sent).",
      inputSchema: {
        type: "object",
        properties: {
          week: { type: "string", description: "Any date in the week, as YYYY-MM-DD. Leave out for the coming week" },
        },
      },
      handler: (p) => get("/weekly_feature_email", p),
    },

    {
      name: "makerble_list_weekly_emails",
      description:
        "List every week's weekly email of feature announcements, newest week first, with each one's items, status, " +
        "when it was sent and to how many people. Makerble staff only. Use makerble_get_weekly_email for one week.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Results per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/weekly_feature_emails", p),
    },

    {
      name: "makerble_update_weekly_email",
      description:
        "Change one week's weekly email of feature announcements: its items (feature launches) and their order, its " +
        "subject, its opening paragraph, or pause it. Makerble staff only. Only what you send changes.\n\n" +
        "feature_launch_ids is the WHOLE list of items, in order (up to 10): launches left out are removed, and stay " +
        "removed when the week fills again from new announcements; new ones are added. A week that has been sent, " +
        "or is over, can't change. paused: true stops it sending until you send paused: false.\n\n" +
        "Workflow to prepare the coming week's email: makerble_get_weekly_email to see what filled it, " +
        "makerble_list_feature_launches to find other launches, this tool to set the items and intro, " +
        "makerble_preview_weekly_email to check it as a few different users get it, then makerble_approve_weekly_email " +
        "if the setting is Send once approved. Returns the week's email after the change.",
      inputSchema: {
        type: "object",
        properties: {
          week: { type: "string", description: "Any date in the week, as YYYY-MM-DD. Leave out for the coming week" },
          feature_launch_ids: {
            type: "array",
            maxItems: 10,
            items: { type: "number" },
            description: "Every item, in order, from makerble_list_feature_launches. Send [] to remove them all",
          },
          subject: { type: "string", description: "The subject. Send an empty string to name the features" },
          intro: { type: "string", description: "An opening paragraph, up to 1000 characters" },
          paused: { type: "boolean", description: "true to stop it sending, false to resume it" },
        },
      },
      handler: (body) => patch("/weekly_feature_email", body),
    },

    {
      name: "makerble_preview_weekly_email",
      description:
        "See one week's weekly email of feature announcements as one Makerble user would get it, sending nothing: " +
        "only the items whose announcement they are in the audience of, with their name and unsubscribe link. " +
        "Makerble staff only. Leave user_email out to see your own.\n\n" +
        "Returns to, gets_email, and either subject, feature_launch_ids (their items), html and text, or, when they " +
        "would get nothing, left_out saying why (they turned it off, a Contact with a login or Survey Portal user, " +
        "unconfirmed, or in the audience of none of the week's items).",
      inputSchema: {
        type: "object",
        properties: {
          week: { type: "string", description: "Any date in the week, as YYYY-MM-DD. Leave out for the coming week" },
          user_email: { type: "string", description: "See it as this Makerble user gets it. Leave out for your own" },
        },
      },
      handler: (body) => post("/weekly_feature_email/preview", body),
    },

    {
      name: "makerble_approve_weekly_email",
      description:
        "Approve and send one week's weekly email of feature announcements: records that you approved it, resumes " +
        "it if paused, and sends it to everyone who gets it STRAIGHT AWAY. This emails real users and can't be " +
        "undone, so preview it first and only do this when a person has asked you to send it. Makerble staff only. " +
        "A week with no items, or one already sent, is refused. Returns the week's email, now sent.",
      inputSchema: {
        type: "object",
        properties: {
          week: { type: "string", description: "Any date in the week, as YYYY-MM-DD. Leave out for the coming week" },
        },
      },
      handler: (body) => post("/weekly_feature_email/approve", body),
    },

    {
      name: "makerble_set_weekly_email_sending",
      description:
        "Change how the weekly email of feature announcements is sent, for every week. send_mode 'automatic' (Send " +
        "automatically) sends each week's email on its day and hour unless it is paused; 'approval' (Send once " +
        "approved) waits for makerble_approve_weekly_email. send_day is 1 (Monday) to 7 (Sunday) and send_hour 0 to " +
        "23, in UK time. Only what you send changes. Makerble staff only. Returns the setting.",
      inputSchema: {
        type: "object",
        properties: {
          send_mode: { type: "string", enum: ["automatic", "approval"] },
          send_day: { type: "number", description: "1 (Monday) to 7 (Sunday)" },
          send_hour: { type: "number", description: "0 to 23, UK time" },
        },
      },
      handler: (body) => patch("/weekly_feature_email/setting", body),
    },

    {
      name: "makerble_list_training_materials",
      description:
        "List an Organisation's Training materials (CP-9130), as on the Training materials page under Helpdesk: links " +
        "to the organisation's own training documents and videos (crib sheets in Google Docs, Word Online, SharePoint, " +
        "Loom and so on), each shown to the whole Organisation or to chosen Teams and Workspaces (Projects). Returns " +
        "only what the signed-in user may see: an Organisation Admin sees them all, anyone else sees those for " +
        "everyone, for their Teams and for Workspaces they have a role on, and those they own. Each has id, name, url, description, " +
        "material_type (document or video), all_organisation, team_ids, project_ids, owner_name (who to ask about it), " +
        "reviewed_at and, where the user may change it, review_due (last reviewed over 12 months ago). Use it to point " +
        "someone to the right guide, e.g. 'how do I add a new school?'. Pass project_id for one Workspace's training.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          project_id: { type: "number", description: "Only the materials linked to this Workspace (Project)" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only those changed since, ISO 8601" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...params }) => get(`/organisations/${organisation_id}/training_materials`, params),
    },

    {
      name: "makerble_create_training_material",
      description:
        "Add a Training material (CP-9130) to an Organisation: a name and an https link to one of its own training " +
        "documents or videos, and who it is for: all_organisation true, and/or team_ids (from the Organisation's Teams) " +
        "and project_ids (Workspaces). At least one is required. Makerble stores only the link, so remind the user to " +
        "share the document with the same people, or they will see a request-access page. An Organisation Admin, a " +
        "Team Leader or a Project Editor (or Makerble staff) can add one. owner_id (the person colleagues should ask) " +
        "defaults to the user and must be an Organisation Admin, Team Leader or Project Editor. Returns the material, with its id.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          name: { type: "string", description: "e.g. 'How to add a new school'" },
          url: { type: "string", description: "The document's link, starting https://" },
          description: { type: "string", description: "Optional: one or two lines saying who it is for" },
          material_type: { type: "string", enum: ["document", "video"], description: "Default document" },
          all_organisation: { type: "boolean", description: "For everyone in the Organisation" },
          team_ids: { type: "array", items: { type: "number" }, description: "Teams it is for" },
          project_ids: { type: "array", items: { type: "number" }, description: "Workspaces (Projects) it is for" },
          owner_id: { type: "number", description: "Who to ask about it; an Organisation Admin, Team Leader or Project Editor (a User id)" },
        },
        required: ["organisation_id", "name", "url"],
      },
      handler: ({ organisation_id, ...body }) => post(`/organisations/${organisation_id}/training_materials`, body),
    },

    {
      name: "makerble_update_training_material",
      description:
        "Change, mark as reviewed or remove one of an Organisation's Training materials (CP-9130). Send only the " +
        "fields to change; team_ids and project_ids replace who it is linked to (moving a guide from one Team to " +
        "another takes it away from the first Team's members). mark_as_reviewed true sets its last reviewed date to " +
        "now, clearing Review due. remove true deletes it from Makerble (the document itself is untouched); confirm " +
        "with the user first. An Organisation Admin (or Makerble staff) can change any of them; a Team Leader or " +
        "Project Editor only those they own. Get ids from makerble_list_training_materials.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          id: { type: "number", description: "The Training material ID" },
          name: { type: "string" },
          url: { type: "string", description: "Starting https://" },
          description: { type: "string" },
          material_type: { type: "string", enum: ["document", "video"] },
          all_organisation: { type: "boolean" },
          team_ids: { type: "array", items: { type: "number" } },
          project_ids: { type: "array", items: { type: "number" } },
          owner_id: { type: "number" },
          mark_as_reviewed: { type: "boolean", description: "Set its last reviewed date to now" },
          remove: { type: "boolean", description: "Delete it from Makerble instead of changing it" },
        },
        required: ["organisation_id", "id"],
      },
      handler: async ({ organisation_id, id, remove, ...body }) => {
        const path = `/organisations/${organisation_id}/training_materials/${id}`;
        if (!remove) return patch(path, body);
        await del(path);
        return { removed: true, id };
      },
    },

    {
      name: "makerble_list_unavailability",
      description:
        "List when a colleague (User) can't work for an Organisation (Charity) (CP-7456): annual leave, sick leave, " +
        "training or other, as on the Staff availability page and the colleague's Unavailability page. Each range has " +
        "from_date, to_date, all_day, from_time and to_time (part days) in the Organisation's timezone, reason_type, a " +
        "readable summary such as '3/12/2026 13:00–17:30 · Training', and private_note only when the signed-in user is " +
        "that colleague or an Organisation Admin (Charity Editor). Anyone can list their own; Team Leaders can list their " +
        "Team, Project Editors the colleagues in their Project, and Organisation Admins everyone. Use it before booking " +
        "staff onto events, or to answer 'who is off next week?'. A colleague in several Organisations has separate " +
        "unavailability in each, so organisation_id is required.",
      inputSchema: {
        type: "object",
        properties: {
          user_id: { type: "number", description: "The colleague (User) ID" },
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, max 200" },
          last_synced_datetime: { type: "string", description: "Only those changed since, ISO 8601" },
        },
        required: ["user_id", "organisation_id"],
      },
      handler: ({ user_id, organisation_id, ...params }) =>
        get(`/users/${user_id}/unavailabilities`, { charity_id: organisation_id, ...params }),
    },

    {
      name: "makerble_get_colleague_capacity",
      description:
        "Get a colleague's (User's) capacity caps in one Organisation (Charity), and how much they have taken on, " +
        "as in the Edit capacity popup on the Staff Availability page (CP-9146, CP-9386). There are two kinds of cap; " +
        "null means no limit, and a colleague is fully booked on a day when they reach either.\n\n" +
        "Sessions: every event in the Organisation where the colleague is an Event Worker, group sessions and " +
        "appointments alike. Capped by max_sessions_per_day and max_sessions_per_week.\n" +
        "Appointments: events whose Event Format (event category) has the Appointment type (appointment_type " +
        "one_to_one; see makerble_get_event_format). An appointment is with one Contact and can have more than one " +
        "staff member: it counts once for each of its Event Workers. Group sessions are not appointments. Capped by " +
        "max_per_day and max_per_week, and by max_one_to_one_contacts (Contacts with an upcoming appointment with them).\n\n" +
        "usage gives sessions_today, sessions_this_week, appointments_today, appointments_this_week and " +
        "ongoing_one_to_one_contacts, in the Organisation's time zone (weeks run Monday to Sunday). " +
        "Use it to tell whether a colleague is fully booked before assigning them to an event or a new Contact. " +
        "Anyone who sees the colleague on Staff Availability can read this: the colleague themselves, their Team " +
        "Leaders, Project Editors of their Projects and Organisation Admins (Charity Editors). can_edit says whether " +
        "the signed-in user may change the caps with makerble_set_colleague_capacity. 403 if they can't see the " +
        "colleague, 404 for an Organisation they aren't in. " +
        "Returns { user_id, charity_id, max_sessions_per_day, max_sessions_per_week, max_per_day, max_per_week, " +
        "max_one_to_one_contacts, can_edit, usage }.",
      inputSchema: {
        type: "object",
        properties: {
          user_id: { type: "number", description: "The colleague (User) ID" },
          organisation_id: { type: "number", description: "The Organisation (Charity) ID. A colleague has separate caps in each Organisation" },
        },
        required: ["user_id", "organisation_id"],
      },
      handler: ({ user_id, organisation_id }) => get(`/users/${user_id}/capacity`, { charity_id: organisation_id }),
    },

    {
      name: "makerble_set_colleague_capacity",
      description:
        "Set a colleague's (User's) capacity caps in one Organisation (Charity), as Edit capacity on the Staff " +
        "Availability page does (CP-9146, CP-9386). Session caps, max_sessions_per_day and max_sessions_per_week, " +
        "count every event the colleague is an Event Worker on, group or appointment. Appointment caps, max_per_day " +
        "and max_per_week, count only events whose Event Format has the Appointment type (one_to_one), once for each " +
        "Event Worker; max_one_to_one_contacts caps the Contacts with an upcoming appointment with them. For example, " +
        "6 sessions a day and 4 appointments a day lets a colleague run 2 group sessions and 4 appointments. Only the " +
        "caps you send change; send null to " +
        "remove a limit. Whole numbers from 0 to 1000. Only an Organisation Admin (Charity Editor), or a Team Leader " +
        "of a Team the colleague is in, may set them; a colleague can't set their own (403). Invalid values return 422 " +
        "with errors. Returns the same as makerble_get_colleague_capacity.",
      inputSchema: {
        type: "object",
        properties: {
          user_id: { type: "number", description: "The colleague (User) ID" },
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          max_sessions_per_day: { type: ["number", "null"], description: "Maximum sessions (any event they are an Event Worker on) a day, or null for no limit" },
          max_sessions_per_week: { type: ["number", "null"], description: "Maximum sessions (any event they are an Event Worker on) a week, or null for no limit" },
          max_per_day: { type: ["number", "null"], description: "Maximum appointments a day, or null for no limit" },
          max_per_week: { type: ["number", "null"], description: "Maximum appointments a week, or null for no limit" },
          max_one_to_one_contacts: { type: ["number", "null"], description: "Maximum ongoing Contacts with appointments, or null for no limit" },
        },
        required: ["user_id", "organisation_id"],
      },
      handler: ({ user_id, organisation_id, ...caps }) => patch(`/users/${user_id}/capacity?charity_id=${organisation_id}`, caps),
    },

    {
      name: "makerble_get_colleague_free_slots",
      description:
        "Find when a colleague (User) is free for an appointment of an Event Format (event category) in one " +
        "Organisation (Charity) (CP-9147). A start time is free when the appointment, padded by the Event Format's " +
        "preparation and debrief times, fits inside the colleague's availability on the Staff Availability page " +
        "(respecting its Event Format and Project restrictions), overlaps none of their unavailability (leave, " +
        "sickness, training; see makerble_list_unavailability) and none of their Event Worker assignments (each padded " +
        "by its own Event Format's preparation and debrief times), and is on a day and in a week below their session " +
        "caps and, for an appointment Event Format, their appointment caps (see makerble_get_colleague_capacity). A " +
        "colleague at their limit of appointment Contacts has no free appointment slots at all. Starts fall on the quarter hour, in the Organisation's time zone. The Event Format " +
        "needs a Default length (422 without one; see makerble_get_event_format).\n\n" +
        "By default it returns single free slots from today for 8 weeks. Pass weekly_sessions to plan a recurring " +
        "appointment: each weekly time (e.g. Mondays 10:00) is returned once, from the first date on which every one " +
        "of the sessions is free. Any member of the Organisation can see a colleague's slot times; the capacity block " +
        "(caps, ongoing one-to-one Contacts, at_one_to_one_limit) is null unless the signed-in user sees the colleague " +
        "on Staff Availability. 404 for an Organisation the user isn't in, or a colleague, Event Format or Project not " +
        "in it. Paged: { page, page_size, page_count, total_count, data: [{ starts_at, ends_at, date, weekday, " +
        "start_time, end_time, summary, sessions? }] }, plus the window, time_zone and the Event Format's length, " +
        "preparation_minutes and debrief_minutes.",
      inputSchema: {
        type: "object",
        properties: {
          user_id: { type: "number", description: "The colleague (User) ID" },
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          event_format_id: { type: "number", description: "The Event Format (event category) ID, from makerble_list_event_formats" },
          project_id: { type: "number", description: "Optional. The Project the appointment is for: availability restricted to other Projects is left out" },
          from: { type: "string", description: "Optional. First date, YYYY-MM-DD. Default today" },
          to: { type: "string", description: "Optional. Last date, YYYY-MM-DD, at most 26 weeks after from. Default 8 weeks after from" },
          weekly_sessions: { type: "number", description: "Optional. Return weekly series of this many sessions (1 to 52) instead of single slots" },
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Results per page (default 10, max 200)" },
        },
        required: ["user_id", "organisation_id", "event_format_id"],
      },
      handler: ({ user_id, organisation_id, event_format_id, ...params }) =>
        get(`/users/${user_id}/free_slots`, { charity_id: organisation_id, event_category_id: event_format_id, ...params }),
    },

    {
      name: "makerble_suggest_staff_for_contact",
      description:
        "Suggest which colleagues (users) could take on a Contact (Beneficiary) for one-to-one appointments of an " +
        "Event Format (Event Category), ranked by Specialisms (Skills) and earliest free weekly slot. Use before " +
        "booking a recurring appointment with makerble_create_event (CP-9147).\n\n" +
        "Workflow: (1) find the Contact (makerble_list_contacts); (2) find the Project they are in " +
        "(makerble_list_projects); (3) find a one-to-one Event Format there (makerble_list_project_event_formats, then " +
        "makerble_get_event_format: appointment_type must be one_to_one, else 422); (4) call this tool; (5) show the " +
        "user the suggestions with their reasons and, once they choose, create the recurring event with " +
        "makerble_create_event, the colleague as an Event Worker and the Contact as a guest, starting at the " +
        "suggestion's first_slot.starts_at with a weekly recurring_schedule.\n\n" +
        "Candidates are the Project's colleagues. A colleague with a free series of 6 weekly sessions starting in the " +
        "next 8 weeks (see makerble_get_colleague_free_slots) is a suggestion; one without is in fully_booked, with " +
        "free_from, the date they free up if it is within 16 weeks. Suggestions are ranked by: having every Essential " +
        "need as a Specialism (colleagues missing one still appear, lower down); then the number of Desirable needs " +
        "matched; then the earliest series inside the Contact's Weekly availability (or any series, when that isn't " +
        "recorded: contact_availability_note says so); then the fewest ongoing one-to-one Contacts relative to their " +
        "cap. Each suggestion gives its reasons: specialisms_summary (e.g. \"Eating disorders ✓ (essential) · Music ✗ " +
        "(desirable)\"), first_slot.summary (e.g. \"Mondays 10:00–11:00 from 24 Nov\"), inside_contact_availability, " +
        "and load.summary (e.g. \"9 of 12 one-to-one Contacts\"). Each fully booked colleague has a summary such as " +
        "\"Sarah Jones: fully booked until 8 Dec\". So you can tell the user, for example, \"Sarah would be ideal but " +
        "is full until 8 Dec; Claire can start next week\".\n\n" +
        "The signed-in user must be able to see the Contact's profile (404 otherwise) and the Project's events, as an " +
        "Organisation Admin (Charity Editor) or a Project Editor (403 otherwise). load and at_one_to_one_limit are null " +
        "for colleagues the user doesn't see on Staff Availability. 422 if the Contact isn't in the Project. " +
        "Returns { beneficiary_id, project_id, event_category_id, sessions, weeks, contact_availability_note, " +
        "suggestions: [{ rank, user, has_all_essential, specialisms, specialisms_summary, load, first_slot, " +
        "inside_contact_availability }], fully_booked: [{ user, has_all_essential, specialisms, specialisms_summary, " +
        "load, free_from, summary, at_one_to_one_limit }] }.",
      inputSchema: {
        type: "object",
        properties: {
          contact_id: { type: "number", description: "The Contact (Beneficiary) ID" },
          project_id: { type: "number", description: "The Project (in the Contact's Organisation) the appointments are for; the Contact must be in it" },
          event_format_id: { type: "number", description: "A one-to-one Event Format (event category) ID with a Default length" },
        },
        required: ["contact_id", "project_id", "event_format_id"],
      },
      handler: ({ contact_id, project_id, event_format_id }) =>
        get(`/beneficiaries/${contact_id}/staff_suggestions`, { project_id, event_category_id: event_format_id }),
    },

    {
      name: "makerble_set_unavailability",
      description:
        "Record, change or remove when a colleague (User) can't work for an Organisation (Charity) (CP-7456). Makerble " +
        "won't then assign them to events automatically at those times, and warns anyone assigning them by hand. " +
        "To record: give from_date and to_date (YYYY-MM-DD) and reason_type; for part of a day set all_day false and " +
        "give from_time and to_time (HH:MM), in the Organisation's timezone. To change one: pass its id (from " +
        "makerble_list_unavailability) and only the fields to change. To remove: pass id and remove true. The same " +
        "people as for listing may do this; private_note (up to 150 characters, health information for sick leave) is " +
        "only for the colleague themselves and Organisation Admins.\n\n" +
        "Workflow when the colleague is already on the rota: the reply lists conflicting_events, the upcoming events " +
        "they are an Event Worker on during the range, each with editable (whether the signed-in user may change it) and " +
        "unassigned. Each event's Event Managers are emailed either way. Show the user the list and ask which events to " +
        "take the colleague off; then call again with the same id and unassign_event_ids (only editable events are " +
        "changed), or pass unassign_event_ids in the first call if the user has already said.",
      inputSchema: {
        type: "object",
        properties: {
          user_id: { type: "number", description: "The colleague (User) ID" },
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          id: { type: "number", description: "The range to change or remove; leave out to record a new one" },
          from_date: { type: "string", description: "YYYY-MM-DD" },
          to_date: { type: "string", description: "YYYY-MM-DD" },
          all_day: { type: "boolean", description: "Default true. False for part of a day, with from_time and to_time" },
          from_time: { type: "string", description: "HH:MM, for part of a day" },
          to_time: { type: "string", description: "HH:MM, for part of a day" },
          reason_type: { type: "string", enum: ["annual_leave", "sick_leave", "training", "other"] },
          private_note: { type: "string", description: "Optional, up to 150 characters" },
          unassign_event_ids: {
            type: "array",
            items: { type: "number" },
            description: "Events from conflicting_events to take the colleague off",
          },
          remove: { type: "boolean", description: "Remove the range given by id instead of changing it" },
        },
        required: ["user_id", "organisation_id"],
      },
      handler: async ({ user_id, organisation_id, id, remove, ...body }) => {
        const base = `/users/${user_id}/unavailabilities`;
        if (remove) {
          if (!id) throw new McpError(ErrorCode.InvalidParams, "Pass the id of the range to remove");
          await del(`${base}/${id}?charity_id=${organisation_id}`);
          return { removed: true, id };
        }
        const payload = { charity_id: organisation_id, ...body };
        return id ? patch(`${base}/${id}`, payload) : post(base, payload);
      },
    },

    {
      name: "makerble_list_tour_progress",
      description:
        "See who has finished a Welcome Tour (CP-9053), as the Who has finished page does: the colleagues in the " +
        "tour's Team (everyone in the Organisation for its default tour), by name, each with their team, status " +
        "(not_started, in_progress, deferred = chose \"I'll do this later\", completed or skipped), tour (as the " +
        "page shows it, e.g. \"Paused at stop 3 of 7\"), later_used (e.g. \"1 of 3\"), last_active_at and " +
        "reminded_at. summary gives the page's tiles: finished, part_way, not_started and average_minutes (which " +
        "counts only tours finished without \"I'll do this later\"). Only colleagues are listed, never Contacts " +
        "(Beneficiaries) or active participants. Paginated. Use it to answer \"who hasn't finished the tour?\", " +
        "then makerble_send_tour_reminder to nudge them. An Organisation Admin of the tour's Organisation, or " +
        "Makerble staff.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Welcome Tour ID, from makerble_list_tours" },
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => get(`/tours/${id}/progress`, p),
    },

    {
      name: "makerble_send_tour_reminder",
      description:
        "Remind a colleague to finish their Welcome Tour: emails them a link that opens the tour at the stop " +
        "they reached, as Send a reminder on the Who has finished page does. Each person can be reminded once " +
        "every 7 days; a second reminder sooner is refused with a message saying when the next one can be sent, " +
        "as is someone who has finished or isn't a colleague in the Organisation. Returns reminded_at and " +
        "next_reminder_from. Find who hasn't finished with makerble_list_tour_progress first, and check with the " +
        "user before emailing people. An Organisation Admin of the tour's Organisation, or Makerble staff.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Welcome Tour ID" },
          user_id: { type: "number", description: "The colleague to remind, from makerble_list_tour_progress" },
        },
        required: ["id", "user_id"],
      },
      handler: ({ id, user_id }) => post(`/tours/${id}/reminders`, { user_id }),
    },

    // ── Capabilities (CP-9543) ──────────────────────────────────────────────
    {
      name: "makerble_list_capabilities",
      description:
        "List capabilities (CP-9543), kept by Makerble staff in Site Overview › Platform Content › Capabilities. " +
        "A capability names one piece of Makerble functionality once (e.g. Contacts, Events, Area of work) and " +
        "links everything about it: its pages (paths where people create, manage and view it), its Intro " +
        "(intro_key), promotional and monochrome icons, menu-apps (with the main one), Features, Feature Tours, " +
        "Feature Launches and, through those launches, their announcements, its own social posts, its Makerble User " +
        "Guide articles (each in a category such as create or manage), its deep links (each with its url), and the " +
        "visual assets (AppCards image, GIF and Vimeo videos, App Usage animations and titled Vimeo Videos), the " +
        "Create menu item whose button it overrides (with that button's headline, description and imagery), the module " +
        "and text of its card on a Customisations page (module_key and customisation_description), and the " +
        "LLM tools, API v2 endpoints and MCP tools that work with it. has and missing say which completeness " +
        "checks it passes: intro, tour, user_guide, deep_links, appcards, api and mcp. Use search to find a capability by " +
        "name, and missing to find the ones that lack something (e.g. missing: user_guide). Use this when " +
        "preparing launch material or a user guide, to find a feature's links and articles in one place. " +
        "Makerble staff (System Access) only; anyone else gets 403.",
      inputSchema: {
        type: "object",
        properties: {
          search: { type: "string", description: "Only capabilities whose name contains this text, ignoring case" },
          missing: {
            type: "string",
            enum: ["intro", "tour", "user_guide", "deep_links", "appcards", "api", "mcp"],
            description: "Only capabilities that fail this completeness check",
          },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only capabilities changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/capabilities", p),
    },

    {
      name: "makerble_list_new_organisations",
      description:
        "List the organisations created recently on Makerble (CP-9540), oldest first, each with the person who " +
        "created it (its creator): first name, last name, email and whether they are Makerble staff (in_house). Use " +
        "this to welcome new organisations, e.g. to draft an email offering a walkthrough call to each creator. " +
        "Each organisation also has its description, its website (from its organisation details, if given), its " +
        "stage on the Pipeline in Site Overview, and possible_duplicate_of_ids: older organisations with the same " +
        "name, ignoring case and spaces. By default it lists organisations created in the last 7 days and at least " +
        "30 minutes ago, so nobody is contacted while still setting up; created_after and min_age_minutes change " +
        "that. Skip organisations whose creator is in_house (usually demos) or that are possible duplicates. " +
        "Makerble staff (System Access) only; anyone else gets 403.",
      inputSchema: {
        type: "object",
        properties: {
          created_after: {
            type: "string",
            description: "Only organisations created after this ISO 8601 date and time, at most 30 days ago (default 7 days ago)",
          },
          min_age_minutes: {
            type: "number",
            description: "Only organisations created at least this many minutes ago, 0 to 1440 (default 30)",
          },
          page: { type: "number" },
          per_page: { type: "number", description: "Records per page, 1 to 200 (default 10)" },
        },
      },
      handler: (p) => get("/new_organisations", p),
    },

    {
      name: "makerble_get_capability",
      description:
        "Get one capability by id: its name, icons' addresses, pages, Intro, menu-app ids (and the main one), " +
        "Feature, Feature Tour and Feature Launch ids, the announcement ids of its launches, its social post ids, " +
        "its User Guide articles and deep links (each with category, title or name, and url), its AppCards files and " +
        "videos, App Usage animations, Videos, Create menu button, its LLM tools, API endpoints and MCP tools, and which completeness checks it has and is missing. Makerble staff only.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The capability ID, from makerble_list_capabilities" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/capabilities/${id}`),
    },

    {
      name: "makerble_save_capability",
      description:
        "Create or update a capability: the record that names one piece of Makerble functionality and links " +
        "everything about it. Makerble staff (System Access) only.\n\n" +
        "Without id it creates one: name is needed and must be unique, ignoring case. With id it changes only the " +
        "fields sent. A list of ids or names (menu_app_ids, feature_ids, feature_tour_ids, feature_launch_ids, " +
        "llm_tools, api_endpoints, mcp_tools) replaces the whole list; send [] to clear it. pages, " +
        "user_guide_articles and deep_links work row by row: a row without id is added, a row with id is changed, " +
        "and { id, _destroy: true } removes it; rows not sent are kept.\n\n" +
        "Rules: main_menu_app_id must be one of its menu_app_ids (needed only when it has several). intro_key is an " +
        "Intro from makerble_list_guidance_panels, and an Intro belongs to one capability at most. A page's kind is " +
        "create (a page, a popup or an option within another flow: say which in note), manage (the index page) or " +
        "view. A User Guide article's url is https and its category is create, edit, manage, view, add_to, " +
        "close_reopen or delete. A deep link's name comes from makerble_list_deep_links, at most once each, with " +
        "category create, manage or view. llm_tools are class names of Makerble's own agent tools (e.g. " +
        "GetBeneficiaryDetails), api_endpoints are API v2 routes written \"VERB /api/v2/path\" (e.g. \"GET " +
        "/api/v2/beneficiaries\"), and mcp_tools are names like makerble_create_event; unknown ones are refused " +
        "with an error naming them. Icons are SVG, PNG or WebP up to 500 KB, sent as { filename, data } with the " +
        "data in base64.\n\n" +
        "Visual assets: appcards_image (PNG, JPG, WebP or SVG up to 5 MB) and appcards_gif (a GIF up to 15 MB) are " +
        "sent the same way; the four appcards_*_url fields and each video's vimeo_url are Vimeo links " +
        "(https://vimeo.com/<id>, https://vimeo.com/<id>/<hash> or https://player.vimeo.com/video/<id>?h=<hash>). " +
        "app_usage_animations are names of existing CSS animations (e.g. checklists_journey). videos work row by " +
        "row like pages.\n\n" +
        "Create menu button: create_menu_item_id is a Create menu item's id (e.g. contact, event, survey), or " +
        "use-a-template, create-a-register or explore, which are only on the Start tab a new organisation sees; one " +
        "capability per item. create_menu_headline and create_menu_description replace the button's own text (null " +
        "keeps it). create_menu_imagery is what the menu's explainer shows: \"appcards:<video>\" (zero_loop_colour, " +
        "zero_loop_white, looping_colour or looping_white) for one of its AppCards videos, \"animation:<name>\" " +
        "for one of its app_usage_animations, or \"video:<id>\" for one of its saved videos; null shows its Intro. " +
        "Save a new video first, then set create_menu_imagery to it. Its promotional icon becomes the button's icon " +
        "and the icon on its Intro.\n\n" +
        "Immersive view (the larger, visual version of the Create menu): immersive_icon is the button's 3D icon (SVG, " +
        "PNG or WebP up to 2 MB, transparent background, sent like the other icons), immersive_title says what someone " +
        "is about to do (e.g. \"Create a form\" for Contact bio form) and immersive_descriptions is a list of up to 6 " +
        "short messages shown as bullet points; sending it replaces the whole list. An empty one falls back to the " +
        "button's Create menu icon, name or description.\n\n" +
        "Customisations page (where an organisation changes how Makerble is set up): module_key is the module the " +
        "capability belongs to, which chooses its page and its card's colour: spaces, crm, scheduling, surveys, impact " +
        "or admin. customisation_description is the short text on its card. null clears either.\n\n" +
        "Workflow: search makerble_list_capabilities by name first and update the capability if it exists.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The capability to update. Leave out to create one." },
          name: { type: "string", description: "The functionality's name as people see it in Makerble, up to 80 characters; unique" },
          intro_key: { type: ["string", "null"], description: "Its Intro's key, from makerble_list_guidance_panels" },
          main_menu_app_id: { type: ["number", "null"], description: "Which of its menu-apps is main" },
          promotional_icon: {
            type: "object",
            description: "The multicolour icon used in the Create menu and on the Intro, as base64",
            properties: { filename: { type: "string" }, data: { type: "string", description: "The file's contents in base64" } },
            required: ["filename", "data"],
          },
          monochrome_icon: {
            type: "object",
            description: "The icon used on a Sub Menu, as base64",
            properties: { filename: { type: "string" }, data: { type: "string", description: "The file's contents in base64" } },
            required: ["filename", "data"],
          },
          remove_promotional_icon: { type: "boolean" },
          remove_monochrome_icon: { type: "boolean" },
          pages: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number" },
                kind: { type: "string", enum: ["create", "manage", "view"] },
                path: { type: "string", description: "e.g. /beneficiaries" },
                note: { type: "string" },
                position: { type: "number" },
                _destroy: { type: "boolean" },
              },
            },
          },
          menu_app_ids: { type: "array", items: { type: "number" } },
          feature_ids: { type: "array", items: { type: "number" } },
          feature_tour_ids: { type: "array", items: { type: "number" }, description: "From makerble_list_feature_tours" },
          feature_launch_ids: { type: "array", items: { type: "number" }, description: "From makerble_list_feature_launches" },
          user_guide_articles: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number" },
                category: { type: "string", enum: ["create", "edit", "manage", "view", "add_to", "close_reopen", "delete"] },
                title: { type: "string" },
                url: { type: "string" },
                position: { type: "number" },
                _destroy: { type: "boolean" },
              },
            },
          },
          deep_links: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number" },
                category: { type: "string", enum: ["create", "manage", "view"] },
                name: { type: "string", description: "From makerble_list_deep_links" },
                position: { type: "number" },
                _destroy: { type: "boolean" },
              },
            },
          },
          llm_tools: { type: "array", items: { type: "string" } },
          api_endpoints: { type: "array", items: { type: "string" } },
          mcp_tools: { type: "array", items: { type: "string" } },
          appcards_image: {
            type: "object",
            description: "The AppCards static image, as base64",
            properties: { filename: { type: "string" }, data: { type: "string", description: "The file's contents in base64" } },
            required: ["filename", "data"],
          },
          appcards_gif: {
            type: "object",
            description: "The AppCards zero loop colour GIF, as base64",
            properties: { filename: { type: "string" }, data: { type: "string", description: "The file's contents in base64" } },
            required: ["filename", "data"],
          },
          remove_appcards_image: { type: "boolean" },
          remove_appcards_gif: { type: "boolean" },
          appcards_zero_loop_colour_url: { type: ["string", "null"], description: "Vimeo link" },
          appcards_zero_loop_white_url: { type: ["string", "null"], description: "Vimeo link" },
          appcards_looping_colour_url: { type: ["string", "null"], description: "Vimeo link" },
          appcards_looping_white_url: { type: ["string", "null"], description: "Vimeo link" },
          app_usage_animations: { type: "array", items: { type: "string" }, description: "e.g. checklists_journey" },
          videos: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number" },
                title: { type: "string", description: "Up to 200 characters" },
                vimeo_url: { type: "string" },
                position: { type: "number" },
                _destroy: { type: "boolean" },
              },
            },
          },
          create_menu_item_id: { type: ["string", "null"], description: "A Create menu item's id, e.g. contact" },
          create_menu_headline: { type: ["string", "null"], description: "Up to 150 characters" },
          create_menu_description: { type: ["string", "null"], description: "Up to 600 characters" },
          create_menu_imagery: { type: ["string", "null"], description: "appcards:<video>, animation:<name> or video:<id>" },
          immersive_icon: {
            type: "object",
            description: "The 3D icon for the Create menu's Immersive view, as base64",
            properties: { filename: { type: "string" }, data: { type: "string", description: "The file's contents in base64" } },
            required: ["filename", "data"],
          },
          remove_immersive_icon: { type: "boolean" },
          immersive_title: { type: ["string", "null"], description: "Up to 60 characters, e.g. Create a form" },
          immersive_descriptions: {
            type: "array",
            items: { type: "string" },
            description: "Up to 6 messages of up to 200 characters each, in order",
          },
          module_key: {
            type: ["string", "null"],
            enum: ["spaces", "crm", "scheduling", "surveys", "impact", "admin", null],
            description: "The module whose Customisations page its card is on",
          },
          customisation_description: { type: ["string", "null"], description: "Up to 300 characters: the text on its Customisations page card" },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/capabilities/${id}`, body) : post("/capabilities", body)),
    },

    // ── Social posts (CP-9437) ──────────────────────────────────────────────
    {
      name: "makerble_list_social_posts",
      description:
        "List social posts (CP-9437): posts for Makerble's own LinkedIn company page, Instagram and X, reviewed by " +
        "Makerble staff in Site Overview › Social posts. Each is about one of Makerble's feature launches " +
        "(makerble_list_feature_launches; at most one per channel for each launch) or a capability " +
        "(makerble_list_capabilities), never an organisation's data. Each has its channel (linkedin, instagram or x), copy (body), media (the launch's " +
        "still_frame, gif or video, an uploaded image, or none) with media_url and alt text, link_url, planned_at " +
        "and status: draft, approved, scheduled, published or failed. Posts come by planned time, those without " +
        "one last. Narrow them with feature_launch_id, capability_id, channel, status or week (any date in the week; weeks start " +
        "on Monday). Send id to get one post. Makerble staff (System Access) only; anyone else gets 403.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "One social post to get. Leave out to list them." },
          feature_launch_id: { type: "number", description: "Only this feature launch's posts, from makerble_list_feature_launches" },
          capability_id: { type: "number", description: "Only the posts about this capability, from makerble_list_capabilities" },
          channel: { type: "string", enum: ["linkedin", "instagram", "x"] },
          status: { type: "string", enum: ["draft", "approved", "scheduled", "published", "failed"] },
          week: { type: "string", description: "Only posts planned in the week holding this date (YYYY-MM-DD)" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only posts changed after this ISO 8601 time" },
        },
      },
      handler: ({ id, ...p }) => (id ? get(`/social_posts/${id}`) : get("/social_posts", p)),
    },

    {
      name: "makerble_save_social_post",
      description:
        "Create or update a draft social post about a feature launch or a capability, for Makerble's LinkedIn " +
        "company page, " +
        "Instagram or X. Makerble staff (System Access) only. This only ever writes drafts: it never approves, " +
        "schedules or publishes, so a person reviews every post in Site Overview › Social posts.\n\n" +
        "Without id it creates one: channel and body are needed, with either feature_launch_id or capability_id " +
        "(not both). A launch can have one post per channel; a capability can have several. A capability's post " +
        "can use media image or none only. With id it changes only the fields sent (send null or an empty string to clear one); the " +
        "channel never changes, and changing an approved post sends it back to draft. A published post can't be " +
        "changed.\n\n" +
        "Channel rules: x is at most 280 characters, counting a link as 23 after a space. instagram is for Major " +
        "feature launches only, needs media, is at most 2,200 characters, and because a caption's link isn't " +
        "clickable, a post with a link must say the setting's wording, \"link in bio\" unless changed " +
        "(makerble_set_social_post_settings). linkedin is at most 3,000 characters with an image or GIF, not a " +
        "video. Minor and Standard launches get a LinkedIn and an X post if wanted; Major launches get all three.\n\n" +
        "media is still_frame, gif or video (the launch must already have it: see makerble_get_feature_launch), " +
        "image (send image as { filename, data } with the data in base64: a PNG, JPG, GIF or WebP up to 5 MB) or " +
        "none; every media but none needs media_alt. Leave out planned_at and it is 10:00 UK time on the start " +
        "date of the launch's first announcement; leave out link_url and it is the blog post for a Major launch, " +
        "otherwise the launch's deep link.\n\n" +
        "Workflow: get the launch with makerble_get_feature_launch and write each channel's copy from its " +
        "short_description and email_description, in the words people see in Makerble (Contacts, Surveys, " +
        "organisation). Check makerble_list_social_posts with feature_launch_id first and update a channel's post " +
        "if it exists.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The social post to update. Leave out to create one." },
          feature_launch_id: { type: "number", description: "For a new post: the feature launch, from makerble_list_feature_launches" },
          capability_id: { type: "number", description: "For a new post instead of feature_launch_id: the capability, from makerble_list_capabilities" },
          channel: { type: "string", enum: ["linkedin", "instagram", "x"], description: "For a new post only" },
          body: { type: "string", description: "The post's copy, within the channel's limit" },
          media: { type: "string", enum: ["none", "still_frame", "gif", "video", "image"] },
          media_alt: { type: ["string", "null"], description: "What the media shows, for screen readers, up to 250 characters" },
          image: {
            type: "object",
            description: "For media: image, the file as base64",
            properties: { filename: { type: "string" }, data: { type: "string", description: "The file's contents in base64" } },
            required: ["filename", "data"],
          },
          link_url: { type: ["string", "null"], description: "An https address" },
          planned_at: { type: ["string", "null"], description: "When it should go out, ISO 8601" },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/social_posts/${id}`, body) : post("/social_posts", body)),
    },

    {
      name: "makerble_approve_social_post",
      description:
        "Approve a draft social post, or send an approved or failed one back to draft, as the Approve and Send " +
        "back to draft buttons in Site Overview › Social posts do. Makerble staff (System Access) only. These " +
        "posts go out from Makerble's public company profiles, so only approve when the person you are helping " +
        "has read the post and asked you to approve it. Approving needs the post to pass its channel's rules and " +
        "to have a planned_at. With the setting Publish once approved (the default) only approved posts are " +
        "published. Returns the post with its new status, or errors saying why it can't change.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The social post, from makerble_list_social_posts" },
          decision: { type: "string", enum: ["approve", "send_back"], description: "approve, or send_back to draft" },
        },
        required: ["id", "decision"],
      },
      handler: ({ id, decision }) => post(`/social_posts/${id}/${decision === "send_back" ? "send_back" : "approve"}`),
    },

    {
      name: "makerble_set_social_post_settings",
      description:
        "Get or change how Makerble's social posts are published, as at the top of Site Overview › Social posts. " +
        "publish_mode once_approved (the default) publishes only approved posts; automatically publishes drafts " +
        "too when their planned time comes. instagram_link_wording is what an Instagram post with a link must say " +
        "(\"link in bio\" to start with). Send no fields to just read them. Makerble staff (System Access) only; " +
        "only change them when the person you are helping asks.",
      inputSchema: {
        type: "object",
        properties: {
          publish_mode: { type: "string", enum: ["once_approved", "automatically"] },
          instagram_link_wording: { type: "string", description: "Up to 60 characters" },
        },
      },
      handler: (p) => (Object.keys(p).length ? patch("/social_post_settings", p) : get("/social_post_settings")),
    },

    // ── Autopilot next steps (CP-9446) ────────────────────────────────────────
    {
      name: "makerble_list_autopilot_next_steps",
      description:
        "List the Autopilot next steps, and what their settings may hold. When someone saves a draft that " +
        "Autopilot (Makerble's in-app AI assistant) made, Autopilot suggests up to three next steps under its " +
        "reply, for example \"Create a Signup Page\" after a Contact Form (Bio Form) is saved, or \"Send it " +
        "automatically\" after a Survey (Story Category). These settings decide which next steps are offered; " +
        "the AI never chooses them. Each next step has: after (the kind of draft it follows: contact_form, " +
        "survey, event or checklist), suggest (the key of the Intro (Guidance Panel) of the feature it suggests, " +
        "see makerble_list_guidance_panels), maker (the Autopilot maker that builds it, e.g. FormMaker), label " +
        "(the button), ask (the message the button sends to Autopilot; {name} and {id} are the saved draft's, " +
        "and {id} is required), why (the reason Autopilot is given with the message; the user doesn't see it), " +
        "conditions (named checks that must all pass, each for one kind of draft), position (lower is offered " +
        "first) and active. Returns { next_steps: the paginated list, options: { after, makers, conditions by " +
        "kind } }. Only Makerble staff with System Access at Admin level can use the next-step tools; anyone " +
        "else gets 403. The same settings are in Site Overview › AI Agents › Autopilot next steps.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200" },
          last_synced_datetime: { type: "string", description: "Only next steps changed after this ISO 8601 time" },
        },
      },
      handler: async (p) => ({
        next_steps: await get("/autopilot_next_steps", p),
        options: await get("/autopilot_next_steps/options"),
      }),
    },

    {
      name: "makerble_save_autopilot_next_step",
      description:
        "Create or change an Autopilot next step: a suggestion Autopilot offers after someone saves a draft it " +
        "made (see makerble_list_autopilot_next_steps for what each setting means and the allowed values). Give " +
        "id to change one, leaving out any setting that stays the same; leave id out to create one, giving " +
        "after, suggest, maker, label, ask and why. Every change is kept as a version, attributed to you. " +
        "Workflow: list the next steps first, check the options, then save. Setting active to false stops " +
        "Autopilot offering it straight away without deleting it, so prefer that to deleting. Returns the next " +
        "step, or { errors } explaining what to fix. System Access at Admin level only.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The next step to change. Leave out to create one." },
          after: { type: "string", enum: ["contact_form", "survey", "event", "checklist"] },
          suggest: { type: "string", description: "The key of the Intro of the suggested feature, e.g. sign_up_pages" },
          maker: { type: "string", description: "One of options.makers, e.g. FormMaker" },
          label: { type: "string", description: "The button, up to 40 characters, e.g. Create a Signup Page" },
          ask: { type: "string", description: "Up to 500 characters; must include {id}, may include {name}" },
          why: { type: "string", description: "Up to 500 characters: why this is a good next step" },
          conditions: { type: "array", items: { type: "string" }, description: "Names from options.conditions for this after; [] for none" },
          position: { type: "number" },
          active: { type: "boolean" },
        },
      },
      handler: ({ id, ...autopilot_next_step }) =>
        id
          ? patch(`/autopilot_next_steps/${id}`, { autopilot_next_step })
          : post("/autopilot_next_steps", { autopilot_next_step }),
    },

    {
      name: "makerble_delete_autopilot_next_step",
      description:
        "Delete an Autopilot next step, so Autopilot stops offering it. Its history is kept. To stop offering one " +
        "for now, set active to false with makerble_save_autopilot_next_step instead. Confirm with the user " +
        "first. System Access at Admin level only.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => del(`/autopilot_next_steps/${id}`),
    },

    // ── Autopilot welcome messages (CP-9537) ──────────────────────────────────
    {
      name: "makerble_list_autopilot_welcome_messages",
      description:
        "List the Autopilot welcome messages: the headline and byline at the top of the New Chat page of " +
        "Autopilot (Makerble's in-app AI assistant), for example \"What would you like to get done?\" over " +
        "\"Ask a question, create something new, or get more from your work on Makerble.\" Each person sees one " +
        "of the messages that are on (active), and it stays the same for them all day; with none on, everyone " +
        "sees the default above. {time_of_day} in either line shows as \"this morning\", \"this afternoon\" or " +
        "\"this evening\" in the reader's own time. Each message has headline (up to 120 characters), byline (up " +
        "to 200, optional), position (the order in Site Overview) and active. Returns the paginated list. Only " +
        "Makerble staff with System Access at Marketing or Admin level can use the welcome message tools; anyone " +
        "else gets 403. The same settings are in Site Overview › AI Agents › Autopilot welcome messages.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200" },
          last_synced_datetime: { type: "string", description: "Only messages changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/autopilot_welcome_messages", p),
    },

    {
      name: "makerble_save_autopilot_welcome_message",
      description:
        "Create or change an Autopilot welcome message: a headline and byline for the Autopilot New Chat page " +
        "(see makerble_list_autopilot_welcome_messages). Give id to change one, leaving out any setting that " +
        "stays the same; leave id out to create one, giving at least headline. {time_of_day} is the only token " +
        "allowed, e.g. \"What would you like to get done {time_of_day}?\"; write it where \"this morning\" would " +
        "read naturally. Set active to false to stop showing it without deleting it, or change position to " +
        "reorder. Every change is kept as a version, attributed to you. Returns the message, or { errors } " +
        "explaining what to fix. System Access at Marketing or Admin level only.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The message to change. Leave out to create one." },
          headline: { type: "string", description: "Up to 120 characters" },
          byline: { type: "string", description: "Up to 200 characters; an empty string for none" },
          position: { type: "number" },
          active: { type: "boolean" },
        },
      },
      handler: ({ id, ...autopilot_welcome_message }) =>
        id
          ? patch(`/autopilot_welcome_messages/${id}`, { autopilot_welcome_message })
          : post("/autopilot_welcome_messages", { autopilot_welcome_message }),
    },

    {
      name: "makerble_delete_autopilot_welcome_message",
      description:
        "Delete an Autopilot welcome message, so the New Chat page stops showing it. Its history is kept. To " +
        "stop showing one for now, set active to false with makerble_save_autopilot_welcome_message instead. " +
        "Confirm with the user first. System Access at Marketing or Admin level only.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => del(`/autopilot_welcome_messages/${id}`),
    },

    // ── Autopilot example prompts (CP-9537) ───────────────────────────────────
    {
      name: "makerble_list_autopilot_example_prompts",
      description:
        "List the Autopilot example prompts, and what their settings may hold. These are the suggested " +
        "questions Autopilot (Makerble's in-app AI assistant) offers as buttons on its New Chat page and in an " +
        "empty chat window, for example \"Find quiet participants\", which sends \"Which participants haven't " +
        "attended an event recently?\". Each person is offered up to three (four in the chat window) of the " +
        "prompts that are on (active) and aimed at them, the same ones all day. Each prompt has: name (the " +
        "button, up to 80 characters), prompt (the message it sends, up to 1000), context (notes for whoever " +
        "edits it), category (find_out, create or improve, or null), user_roles (role keys; a prompt with roles " +
        "is shown only to people who hold at least one of them in their organisation, and none means everyone), " +
        "component_ids (Components such as Events; an organisation with a contract or order sees the prompt only " +
        "if one of them is in its contracts or orders, and none means any organisation), attachment_kinds " +
        "(spreadsheet, document for a PDF or Word file, or image; a prompt with any is offered above the chat box " +
        "once someone attaches that kind of file, up to two at a time, instead of in a new chat), maker (for an " +
        "attached file, the maker it asks for, e.g. ImportMaker; it is offered only to people who can use that " +
        "maker, and on its own when the chat has just named it, or null), position (the order), " +
        "active and usage_count (chats started from it). Returns { example_prompts: the paginated list, options: " +
        "{ categories, user_roles (each a key and its name in Makerble), components (id and name), attachment_kinds, makers } }. Only " +
        "Makerble staff with System Access at Marketing or Admin level, using their own token, can use the " +
        "example prompt tools; anyone else, and an API key, gets 403. The same settings are in Site Overview › " +
        "AI Agents › Autopilot example prompts.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200" },
          last_synced_datetime: { type: "string", description: "Only prompts changed after this ISO 8601 time" },
        },
      },
      handler: async (p) => ({
        example_prompts: await get("/autopilot_example_prompts", p),
        options: await get("/autopilot_example_prompts/options"),
      }),
    },

    {
      name: "makerble_save_autopilot_example_prompt",
      description:
        "Create or change an Autopilot example prompt: a suggested question on the Autopilot New Chat page " +
        "(see makerble_list_autopilot_example_prompts for what each setting means and the allowed values). Give " +
        "id to change one, leaving out any setting that stays the same; leave id out to create one, giving at " +
        "least name and prompt. Workflow: list the prompts first, check the options for valid user_roles and " +
        "component_ids, then save. user_roles: [] or component_ids: [] aims it at everyone again; leaving them " +
        "out keeps them as they are. To offer a prompt when a file is attached, give attachment_kinds (and maker, if " +
        "it asks for one); attachment_kinds: [] puts it back among the new chat prompts. Set active to false to stop offering it without deleting it, or change " +
        "position to reorder. Every change is kept as a version, attributed to you. Returns the prompt, or " +
        "{ errors } explaining what to fix. System Access at Marketing or Admin level only.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The prompt to change. Leave out to create one." },
          name: { type: "string", description: "The button, up to 80 characters, e.g. Find quiet participants" },
          prompt: { type: "string", description: "What the button sends to Autopilot, up to 1000 characters" },
          context: { type: "string", description: "Notes for whoever edits the prompt; not shown to users" },
          category: { type: "string", enum: ["find_out", "create", "improve", ""], description: "Find out, Create or Improve; an empty string for none" },
          user_roles: { type: "array", items: { type: "string" }, description: "Keys from options.user_roles; [] for everyone" },
          component_ids: { type: "array", items: { type: "number" }, description: "IDs from options.components; [] for any organisation" },
          attachment_kinds: { type: "array", items: { type: "string", enum: ["spreadsheet", "document", "image"] }, description: "Offer it when this kind of file is attached, instead of in a new chat; [] for a new chat" },
          maker: { type: "string", description: "For an attached file, the maker it asks for, from options.makers, e.g. ImportMaker; an empty string for none" },
          position: { type: "number" },
          active: { type: "boolean" },
        },
      },
      handler: ({ id, ...autopilot_example_prompt }) =>
        id
          ? patch(`/autopilot_example_prompts/${id}`, { autopilot_example_prompt })
          : post("/autopilot_example_prompts", { autopilot_example_prompt }),
    },

    {
      name: "makerble_delete_autopilot_example_prompt",
      description:
        "Delete an Autopilot example prompt, so Autopilot stops offering it straight away. Chats started from it " +
        "are kept. To stop offering one for now, set active to false with makerble_save_autopilot_example_prompt " +
        "instead. Confirm with the user first. System Access at Marketing or Admin level only.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number" } },
        required: ["id"],
      },
      handler: ({ id }) => del(`/autopilot_example_prompts/${id}`),
    },

    // ── Autopilot maker cards (CP-9537) ───────────────────────────────────────
    {
      name: "makerble_list_autopilot_maker_cards",
      description:
        "List the Autopilot Maker Cards, and what their settings may hold. Autopilot is Makerble's in-app AI " +
        "assistant; its New Chat page shows a card for each maker it can hand over to (SurveyMaker, SpaceMaker " +
        "and so on), four at a time with arrows to page through the rest. Each person sees the cards for the " +
        "makers they may use that are aimed at them. A card only hides or shows a suggestion: it never changes " +
        "who may use a maker. Each card has: name and maker_name (the maker, set in Makerble, not here), " +
        "user_description (one sentence under the name, up to 120 characters), icon (a Font Awesome 4 icon name " +
        "without the fa- prefix, e.g. list-alt), icon_image_url (an uploaded icon shown instead of icon, or null), " +
        "starter_prompt (the message the card sends to Autopilot; the maker's name when empty), menu_module (a " +
        "Create menu section key; the card takes that section's colour, given as menu_tint), user_roles (role " +
        "keys; a card with roles is shown only to people who hold at least one of them in their organisation, and " +
        "none means everyone) and component_ids (Components such as Events; an organisation with a contract or " +
        "order sees the card only if one of them is in its contracts or orders, and none means any " +
        "organisation). Cards are in name order. Returns { maker_cards: the paginated list, options: " +
        "{ menu_modules (key, label and tint of each Create menu section), user_roles (each a key and its name in " +
        "Makerble), components (id and name) } }. Only Makerble staff with System Access at Marketing or Admin " +
        "level, using their own token, can use the maker card tools; anyone else, and an API key, gets 403. The " +
        "same settings are in Site Overview › AI Agents › Autopilot maker cards.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200" },
          last_synced_datetime: { type: "string", description: "Only cards changed after this ISO 8601 time" },
        },
      },
      handler: async (p) => ({
        maker_cards: await get("/autopilot_maker_cards", p),
        options: await get("/autopilot_maker_cards/options"),
      }),
    },

    {
      name: "makerble_update_autopilot_maker_card",
      description:
        "Change an Autopilot Maker Card: how a maker's card on the Autopilot New Chat page looks and who it is " +
        "shown to (see makerble_list_autopilot_maker_cards for what each setting means and the allowed values). " +
        "Cards can't be created or deleted here: there is one for each maker. Workflow: list the cards first to " +
        "find the id, check the options for valid menu_module, user_roles and component_ids, then update. Give " +
        "only the settings that change; a blank user_description, icon, starter_prompt or menu_module clears it. " +
        "user_roles: [] or component_ids: [] aims the card at everyone again; leaving them out keeps them as they " +
        "are. Aiming a card hides or shows the suggestion only: it never changes who may use the maker. This tool " +
        "can't upload an icon image; that is done in Site Overview › AI Agents › Autopilot maker cards. It can " +
        "remove one with remove_icon_image: true, so the Font Awesome icon shows again. Every change is kept as a " +
        "version, attributed to you. Returns the card, or { errors } explaining what to fix. System Access at " +
        "Marketing or Admin level only.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The card to change, from makerble_list_autopilot_maker_cards" },
          user_description: { type: "string", description: "One sentence under the maker's name, up to 120 characters" },
          icon: { type: "string", description: "A Font Awesome 4 icon name without the fa- prefix, e.g. list-alt" },
          starter_prompt: { type: "string", description: "What the card sends to Autopilot; empty for the maker's name" },
          menu_module: { type: "string", description: "A key from options.menu_modules; sets the card's colour" },
          user_roles: { type: "array", items: { type: "string" }, description: "Keys from options.user_roles; [] for everyone" },
          component_ids: { type: "array", items: { type: "number" }, description: "IDs from options.components; [] for any organisation" },
          remove_icon_image: { type: "boolean", description: "true removes the uploaded icon image" },
        },
        required: ["id"],
      },
      handler: ({ id, ...autopilot_maker_card }) =>
        patch(`/autopilot_maker_cards/${id}`, { autopilot_maker_card }),
    },

    // ── Guidance Panels ───────────────────────────────────────────────────────
    {
      name: "makerble_list_guidance_panels",
      description:
        "List the Guidance Panels. A Guidance Panel is the Show/Hide Guidance introduction at the top of a " +
        "Manage page in Makerble (for example Manage Events or Manage Contact Groups): an eyebrow (e.g. " +
        "\"Makerble® Events\"), a one-line headline, 2 to 5 points that each start with a short bold lead, the " +
        "sentence shown instead of the page's main button to people who can't use it (staff_text), a " +
        "\"Learn more\" link to the page's article in the Makerble User Guide, and an optional Vimeo video. " +
        "Panels are the same for every Organisation. Returns each panel's key (use it with " +
        "makerble_get_guidance_panel and makerble_update_guidance_panel), page_name, module (the sidebar " +
        "section: spaces, crm, scheduling, surveys, impact or settings), the wording, vimeo_url, storyboard " +
        "(the animation drawn when there is no video, or null), visual (what shows beside the text now: vimeo, " +
        "storyboard, animation, image or none), feature_tour_id and feature_tour_name (the feature tour its " +
        "\"Take the tour\" offers: the live one, otherwise the one most recently updated; null for none), " +
        "icon_url (the uploaded icon shown beside the eyebrow in place of the coloured square, or null), " +
        "updated_at and updated_by. Only " +
        "Makerble staff with System Access can use the Guidance Panel tools; anyone else gets 403.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200; there are about 45 panels" },
          last_synced_datetime: { type: "string", description: "Only panels changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/guidance_panels", p),
    },

    {
      name: "makerble_list_illustrations",
      description:
        "List the flat illustrations an Intro or announcement animation can play (CP-9348): drawings of a " +
        "feature's screens, in Makerble's purple, blue and navy, that an illustration storyboard animates (see " +
        "makerble_update_guidance_panel). They are added to Makerble by developers, not through the API. Returns " +
        "each illustration's name (use it as the storyboard's illustration, or a scene step's), view_box ([x, y, " +
        "width, height], the units a crop is given in), and parts: each part's name, which steps target, and its " +
        "kind: field (type and swap fill it in), scroll (a scroll step scrolls it) or part. Only Makerble staff " +
        "with System Access can use it; anyone else gets 403.",
      inputSchema: {
        type: "object",
        properties: {
          page: { type: "number" },
          per_page: { type: "number", description: "Up to 200" },
        },
      },
      handler: (p) => get("/guidance_panels/illustrations", p),
    },

    {
      name: "makerble_get_guidance_panel",
      description:
        "Get one Guidance Panel (the Show/Hide Guidance introduction at the top of a Manage page) by its key, " +
        "e.g. events or contact_groups, with its last 10 versions, newest first: who changed it, when, which " +
        "parts changed (changed) and each changed field's value before and after (changes). Read a panel " +
        "with this before changing it with makerble_update_guidance_panel, and use the versions to see or " +
        "explain earlier wording.",
      inputSchema: {
        type: "object",
        properties: { key: { type: "string", description: "The panel's key, from makerble_list_guidance_panels" } },
        required: ["key"],
      },
      handler: ({ key }) => get(`/guidance_panels/${encodeURIComponent(key)}`),
    },

    {
      name: "makerble_update_guidance_panel",
      description:
        "Change a Guidance Panel's wording, video, animation storyboard or feature tour: the Show/Hide Guidance introduction " +
        "(shown as the page's \"Intro\") at the top of a " +
        "Manage page. The page shows the change from its next load, and the change is kept as a version " +
        "attributed to the user. Send only the fields to change; points replaces the whole list in the order " +
        "given.\n\n" +
        "Before rewriting a panel: (1) read it with makerble_get_guidance_panel; (2) read its user_guide_url " +
        "article, so the wording matches what the feature actually does; (3) keep the panel's purpose.\n\n" +
        "Writing rules: use Makerble's on-screen terms (Contacts, not beneficiaries; organisation, not " +
        "charity; Surveys; Signup Pages; Bio Forms), plain UK English and the second person. The headline " +
        "states the benefit to the reader in one line of at most 80 characters, with no full stop. Give 2 to 5 " +
        "points, each with a lead of 2 to 5 words (shown in bold, up to 40 characters) and text that finishes " +
        "the sentence (up to 200 characters). staff_text (up to 300 characters) tells someone who can't use the " +
        "page's main action who can, e.g. \"Ask an Administrator in your organisation to create Events.\" " +
        "user_guide_url must be a page in the Makerble User Guide " +
        "(https://makerble.atlassian.net/wiki/spaces/MCPD/...).\n\n" +
        "vimeo_url must be empty (to go back to the page's own image or animation) or one of " +
        "https://vimeo.com/<id>, https://vimeo.com/<id>/<hash> for an unlisted video, or " +
        "https://player.vimeo.com/video/<id>?h=<hash>.\n\n" +
        "storyboard is the Intro's animation, drawn in the page's module colour from Makerble building " +
        "blocks whenever there is no Vimeo link (a video always wins). Send null to remove it. It is an object: " +
        "archetype (assemble: the parts of a page of the feature come together; flow: a short walkthrough of " +
        "using it; journey: one piece of data travels from page to page by itself, e.g. a tick on a Register " +
        "turning up on the contact's profile timeline; concept: a metaphor for the idea, which Matt must approve " +
        "before it is saved), loop_seconds (4 to 20), alt (10 to 250 characters describing what the animation " +
        "shows, read by screen readers) and 1 to 24 steps played in order. Step types: appear (puts a block on " +
        "the stage: block is one of top_bar, sidebar_item, table_row, card, button, field, chip, avatar, " +
        "chart_bar, cell (a tickable Register cell), timeline_item, calendar_event or icon; optional id that later " +
        "steps target, lowercase letters, digits and underscores; optional text up to 40 characters; a chart_bar " +
        "needs value 0 to 100 and a calendar_event value 1 (Monday) to 5 (Friday); an avatar, table_row, card or " +
        "timeline_item may have face 1 to 5, one of the Makerble avatars, so people are faces, not initials; " +
        "an icon block needs icon, one of pin, map, calendar, clock, document, chart, people, home, envelope, " +
        "phone, star or heart, drawn in the module colour beside its text, for a concept's metaphor), " +
        "move_cursor, click, highlight and check (each with target, the id of a block on the stage), type " +
        "(target is a field, text is what is typed), swap (replaces the target's text with text), cut (clears " +
        "the stage for the next scene; earlier blocks can't be targeted after it), frame (must be a scene's " +
        "first step: draws the scene as a simplified page, captioned with text or the page's usual name; frame " +
        "is register, profile, table, web_page, calendar or compare), carry (target is a block on the stage, to " +
        "is the id of a block that appears after the next cut: at that cut the carried block stays in flight, " +
        "then flies onto the to block, the only way anything outlives a cut) and zoom (scales in on target for " +
        "two beats, then back out). A Journey has two or three framed scenes, carries its hero (the tick, the " +
        "booking) from one to the next, uses the same face for the same person in every scene, holds the payoff " +
        "with check and highlight rather than zoom (the frames read without it), and runs 10 to 12 seconds; " +
        "people who turn off motion see only its last scene. Use the feature's real button and page " +
        "names in sentence case. A chip, card or row shows a tick box only if a check step ticks it, so " +
        "chips work as plain labels. Up to 8,000 characters of JSON.\n\n" +
        "Illustration storyboards (CP-9348) play a feature's flat illustration instead of blocks, following the " +
        "visitor through the feature: set illustration to the name of one from makerble_list_illustrations, and " +
        "steps work on its named parts. appear takes part and an optional motion (fade, rise, lift (the default) or " +
        "pop); parts that no appear step names are there from the start. move_cursor (with optional seconds, 0.2 to " +
        "3), click, highlight and zoom take target, a part on the stage. type and swap take target, a part of kind " +
        "field, and text. scroll takes target, a part of kind scroll, to (0 the top, 1 the bottom) and optional " +
        "seconds (0.2 to 10). scene starts a new scene with another illustration: {type: scene, illustration, " +
        "transition: cut, fade (the default) or slide}; a slide also needs moving, a part both illustrations have " +
        "(e.g. content), which slides out left and in from the right while everything else, like the page header, " +
        "stays put. Optional top-level keys: hold_seconds (2 to 8, how long the finished picture holds; default 2.5), " +
        "camera (push: a slow 2.5% zoom across each loop), and crop ([x, y, width, height] inside the first " +
        "illustration's view_box: what the small Intro panel shows; announcements play it uncropped). Any storyboard " +
        "may time its steps with at (seconds from the start of the loop, to one decimal place, in order, on every " +
        "step or on none). Illustration storyboards allow loop_seconds up to 40, 40 steps and 12,000 characters. " +
        "Cursor, typing and the slide are drawn by the player, so tell the story in steps: e.g. the page rises, " +
        "cards lift in one by one, the cursor clicks one, the next page fades in and scrolls, Book now is clicked, " +
        "the page slides to the form, the form types itself in and the confirmation pops in.\n\n" +
        "End card (CP-9349): any storyboard may end on a call to action with the top-level key end_card: {headline: " +
        "\"Make your events bookable\", button: \"+ Create an Event Catalogue\"}. The headline must start with \"Make " +
        "your\" (Make your [thing] [adjective]), the button is the feature's create button wording, and each is up to 40 " +
        "characters. The player adds \"on Makerble\" itself, shows the card once loop_seconds is up and holds it for " +
        "hold_seconds (default 3) before the loop restarts. Give every new feature's animation one.\n\n" +
        "visual_deep_link is where clicking the Intro's animation, video or image goes: a name from " +
        "makerble_list_deep_links. Set it to the feature's create link by default (e.g. create_event_catalogue), so " +
        "clicking the picture does what its end card says. For someone who can't open that page the visual isn't a link. " +
        "Send null to clear it.\n\n" +
        "feature_tour_id chooses the feature tour (from makerble_list_feature_tours) that the Intro's \"Take the " +
        "tour\" offers, or null for none. It points that tour's page_key at this Intro and unlinks any other " +
        "tour that pointed here; the response's notices names it (e.g. \"Checklists is no longer offered " +
        "here.\"). Only a live tour is shown. It is refused when the chosen tour is live and another live tour " +
        "is already on this Intro: send null first to take that one off, with the user's agreement.\n\n" +
        "remove_icon: true takes away the Intro's uploaded icon (icon_url), so the coloured square shows again. " +
        "Uploading an icon needs a file, which this tool can't send: ask a Makerble staff member to upload it in " +
        "Site Overview › App Intros.\n\n" +
        "A broken rule returns 422 with every message in errors, and nothing is changed: " +
        "fix them and try again. Show the user the new wording before saving it unless they asked you to go " +
        "ahead.",
      inputSchema: {
        type: "object",
        properties: {
          key: { type: "string", description: "The panel's key, e.g. events" },
          eyebrow: { type: "string", description: "e.g. \"Makerble® Events\"" },
          headline: { type: "string", description: "One line, at most 80 characters" },
          points: {
            type: "array",
            minItems: 2,
            maxItems: 5,
            description: "2 to 5 points, in order",
            items: {
              type: "object",
              properties: {
                lead: { type: "string", description: "Shown in bold, 2 to 5 words, up to 40 characters" },
                text: { type: "string", description: "Finishes the sentence, up to 200 characters" },
              },
              required: ["lead", "text"],
            },
          },
          staff_text: { type: "string", description: "Shown instead of the main action to people who can't use it" },
          user_guide_url: { type: "string", description: "A page in the Makerble User Guide (MCPD space)" },
          vimeo_url: { type: "string", description: "A Vimeo link, or an empty string to remove the video" },
          remove_icon: { type: "boolean", description: "true takes away the Intro's uploaded icon" },
          visual_deep_link: {
            type: ["string", "null"],
            description:
              "The deep link that clicking the animation, video or image opens (a name from makerble_list_deep_links), " +
              "usually the feature's create link; null for none",
          },
          storyboard: {
            type: ["object", "null"],
            description: "The Intro's animation (see the rules above), or null to remove it",
            properties: {
              archetype: { type: "string", enum: ["assemble", "flow", "journey", "concept"] },
              loop_seconds: { type: "integer", minimum: 4, maximum: 40, description: "Up to 20 for blocks, 40 for an illustration" },
              alt: { type: "string", description: "What the animation shows, 10 to 250 characters" },
              illustration: { type: "string", description: "For an illustration storyboard: its first illustration, from makerble_list_illustrations" },
              hold_seconds: { type: "number", minimum: 2, maximum: 8, description: "How long the finished picture holds; default 2.5, or 3 with an end_card" },
              end_card: {
                type: "object",
                description: "The call to action the animation ends on",
                properties: {
                  headline: { type: "string", maxLength: 40, description: "Starts with \"Make your\", e.g. Make your events bookable" },
                  button: { type: "string", maxLength: 40, description: "The feature's create button wording" },
                },
                required: ["headline", "button"],
              },
              camera: { type: "string", enum: ["push"], description: "Illustrations only: a slow zoom in across each loop" },
              crop: {
                type: "array",
                items: { type: "number" },
                minItems: 4,
                maxItems: 4,
                description: "Illustrations only: [x, y, width, height] of the first illustration, shown in the small Intro panel",
              },
              steps: {
                type: "array",
                minItems: 1,
                maxItems: 40,
                items: {
                  type: "object",
                  properties: {
                    type: {
                      type: "string",
                      enum: ["appear", "move_cursor", "click", "type", "highlight", "check", "swap", "cut", "frame", "carry", "zoom", "scroll", "scene"],
                    },
                    block: {
                      type: "string",
                      enum: [
                        "top_bar", "sidebar_item", "table_row", "card", "button", "field", "chip", "avatar", "chart_bar",
                        "cell", "timeline_item", "calendar_event", "icon",
                      ],
                    },
                    id: { type: "string" },
                    target: { type: "string" },
                    text: { type: "string" },
                    value: { type: "integer", minimum: 0, maximum: 100, description: "chart_bar 0 to 100; calendar_event weekday 1 to 5" },
                    face: { type: "integer", minimum: 1, maximum: 5, description: "One of the Makerble avatars" },
                    icon: {
                      type: "string",
                      enum: ["pin", "map", "calendar", "clock", "document", "chart", "people", "home", "envelope", "phone", "star", "heart"],
                      description: "For an icon block (required there, and only there): the icon it shows",
                    },
                    frame: { type: "string", enum: ["register", "profile", "table", "web_page", "calendar", "compare"] },
                    to: {
                      type: ["string", "number"],
                      description: "For carry: the id of the block it lands on after the next cut. For scroll: 0 (the top) to 1 (the bottom)",
                    },
                    at: { type: "number", minimum: 0, description: "Seconds from the start of the loop, on every step or none" },
                    part: { type: "string", description: "Illustrations: for appear, the part that appears" },
                    motion: { type: "string", enum: ["fade", "rise", "lift", "pop"], description: "Illustrations: how an appearing part arrives" },
                    seconds: { type: "number", description: "Illustrations: how long move_cursor (0.2 to 3) or scroll (0.2 to 10) takes" },
                    illustration: { type: "string", description: "For scene: the next scene's illustration" },
                    transition: { type: "string", enum: ["cut", "fade", "slide"], description: "For scene; default fade" },
                    moving: { type: "string", description: "For a slide: the part that slides, in both illustrations" },
                  },
                  required: ["type"],
                },
              },
            },
            required: ["archetype", "loop_seconds", "alt", "steps"],
          },
          feature_tour_id: {
            type: ["number", "null"],
            description: "The feature tour this Intro offers with \"Take the tour\", from makerble_list_feature_tours; null for none",
          },
        },
        required: ["key"],
      },
      handler: ({ key, ...guidance_panel }) =>
        patch(`/guidance_panels/${encodeURIComponent(key)}`, { guidance_panel }),
    },

    // ── Eventbrite ────────────────────────────────────────────────────────────
    {
      name: "makerble_get_eventbrite_connection",
      description:
        "See whether an Organisation (Charity) is connected to Eventbrite, the ticketing site, and whether " +
        "the connection still works. Makerble's Eventbrite integration brings Eventbrite events, ticket " +
        "holders and check-ins into Makerble as Events, Contacts (beneficiaries) and attendance Stories. " +
        "Returns status: not_connected, choosing_organisation (signed in, but the Eventbrite sign-in belongs " +
        "to several Eventbrite organisations and one must be chosen; see available_organizations and " +
        "makerble_choose_eventbrite_organization), active, or reconnect_required (Eventbrite no longer " +
        "accepts the sign-in). Also returns the chosen eventbrite_organization, who connected it, " +
        "last_checked_at, last_error, and page_url. Set test: true to check the connection with Eventbrite " +
        "now (test_succeeded says whether it worked). Signing in to Eventbrite needs a browser, so to connect " +
        "or reconnect, give the user page_url: the Connect > Eventbrite page in Makerble, where they press " +
        "'Connect Eventbrite'. Only the Organisation's admins can use the Eventbrite tools.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          test: { type: "boolean", description: "Check the connection with Eventbrite now" },
        },
        required: ["charity_id"],
      },
      handler: ({ charity_id, test }) =>
        test ? post("/eventbrite_connection/test", { charity_id }) : get("/eventbrite_connection", { charity_id }),
    },

    {
      name: "makerble_choose_eventbrite_organization",
      description:
        "Choose which Eventbrite organisation an Organisation's Eventbrite connection uses, when " +
        "makerble_get_eventbrite_connection reports status choosing_organisation. The ID must be one of its " +
        "available_organizations. Returns the connection, now active.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          eventbrite_organization_id: { type: "string", description: "An id from available_organizations" },
        },
        required: ["charity_id", "eventbrite_organization_id"],
      },
      handler: ({ charity_id, eventbrite_organization_id }) =>
        patch("/eventbrite_connection", { charity_id, eventbrite_connection: { eventbrite_organization_id } }),
    },

    {
      name: "makerble_disconnect_eventbrite",
      description:
        "Disconnect an Organisation from Eventbrite. Makerble stops bringing in changes from Eventbrite; " +
        "Events, Contacts and Stories already brought in stay, with their links to Eventbrite. Reconnecting " +
        "needs the user to sign in to Eventbrite again on the page_url page, so confirm with the user first.",
      inputSchema: {
        type: "object",
        properties: { charity_id: { type: "number", description: "The Organisation (Charity) ID" } },
        required: ["charity_id"],
      },
      handler: async ({ charity_id }) => {
        await del("/eventbrite_connection", { charity_id });
        return { disconnected: true, charity_id };
      },
    },

    {
      name: "makerble_sync_eventbrite_now",
      description:
        "Bring the latest from an Organisation's Eventbrite account into Makerble now, instead of waiting for the " +
        "catch-up every 3 hours (changes normally arrive within seconds by webhook). It runs in the background; " +
        "makerble_get_eventbrite_connection shows syncing: true until it finishes and then last_synced_at. Check " +
        "makerble_list_eventbrite_sync_log afterwards for what came in.",
      inputSchema: {
        type: "object",
        properties: { charity_id: { type: "number", description: "The Organisation (Charity) ID" } },
        required: ["charity_id"],
      },
      handler: ({ charity_id }) => post("/eventbrite_connection/sync", { charity_id }),
    },

    {
      name: "makerble_list_eventbrite_sync_log",
      description:
        "The Eventbrite sync log, newest first, kept 90 days: what Makerble brought in from Eventbrite, updated, " +
        "skipped or removed, and why. Each entry has outcome (imported, updated, skipped, removed, needs_review, " +
        "error), object_type (event, attendee = ticket holder, check_in, connection), message, the Eventbrite " +
        "eventbrite_id and eventbrite_url, and record: the Makerble record it concerns ({type: Contact, Event or " +
        "Story, id}). needs_review means a ticket holder's email matched existing Contacts unclearly; the Contacts " +
        "are on the Suggested Merges list (makerble_list_suggested_merges, source eventbrite).",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only entries after this ISO 8601 time" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/eventbrite_connection/sync_log", p),
    },

    {
      name: "makerble_update_eventbrite_settings",
      description:
        "Choose what an Organisation brings in from Eventbrite. project_id is the Workspace (Project) new Events " +
        "are created in, and event_category_id one of its Event formats (Event Categories; list them with the " +
        "Event format tools). import_mode is all_upcoming (every upcoming Eventbrite event, new ones included) " +
        "or selected (only events picked with makerble_choose_eventbrite_events, drafts included). contact_project_id is the " +
        "Workspace new Contacts (beneficiaries) from ticket holders go into (leave out to use each Event's " +
        "Workspace); beneficiary_category_id their Contact Bio Form (Beneficiary Category), which must be one the " +
        "Workspace for new Contacts uses for creating Contacts (set in the Workspace's Preferences). change_id is " +
        "the engagement tracker and story_category_id the Event attendance survey (Story Category), which must be a " +
        "survey running on the Workspace for new Events; together they record Eventbrite check-ins as attendance " +
        "Stories. Only send the settings to change. Saving starts a sync. Nothing comes in from Eventbrite until " +
        "project_id and event_category_id are set.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          project_id: { type: "number" },
          event_category_id: { type: "number" },
          import_mode: { type: "string", enum: ["all_upcoming", "selected"] },
          contact_project_id: { type: "number" },
          beneficiary_category_id: { type: "number", description: "A Contact Bio Form (Beneficiary Category) ID" },
          change_id: { type: "number", description: "An engagement tracker (participation Change) ID" },
          story_category_id: { type: "number", description: "The Event attendance survey (Story Category) ID" },
        },
        required: ["charity_id"],
      },
      handler: ({ charity_id, ...eventbrite_connection }) =>
        patch("/eventbrite_connection/settings", { charity_id, eventbrite_connection }),
    },

    {
      name: "makerble_list_eventbrite_events",
      description:
        "List the upcoming events in an Organisation's Eventbrite organisation, to choose which to bring into " +
        "Makerble. Each has the Eventbrite id, name, start (local time), status (live, started, ended, canceled, " +
        "draft), url, selected (whether it is or would be brought in) and makerble_event_id (the Makerble Event " +
        "it came in as, or null).",
      inputSchema: {
        type: "object",
        properties: { charity_id: { type: "number", description: "The Organisation (Charity) ID" } },
        required: ["charity_id"],
      },
      handler: ({ charity_id }) => get("/eventbrite_connection/events", { charity_id }),
    },

    {
      name: "makerble_choose_eventbrite_events",
      description:
        "Pick the Eventbrite events to bring into Makerble, by their Eventbrite ids from " +
        "makerble_list_eventbrite_events. This switches import_mode to selected, so only these come in (new " +
        "Eventbrite events no longer come in automatically). Events already brought in stay.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          eventbrite_event_ids: { type: "array", items: { type: "string" } },
        },
        required: ["charity_id", "eventbrite_event_ids"],
      },
      handler: (p) => put("/eventbrite_connection/events", p),
    },

    {
      name: "makerble_get_eventbrite_field_mapping",
      description:
        "Read which Makerble field each Eventbrite field is copied into. object_type event maps Eventbrite event " +
        "fields onto the Makerble Event (and the Event format's custom fields); object_type attendee maps ticket " +
        "holder fields and order form question answers (keys answer:<question>) onto the Contact (and the " +
        "Contact type's custom fields and Dropdowns). Returns mappings, eventbrite_fields (each with " +
        "compatible_makerble_fields) and makerble_fields. Set refresh: true (attendee only) to re-read the " +
        "order form questions from Eventbrite first.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          object_type: { type: "string", enum: ["event", "attendee"] },
          refresh: { type: "boolean" },
        },
        required: ["charity_id", "object_type"],
      },
      handler: ({ charity_id, object_type, refresh }) =>
        refresh && object_type === "attendee"
          ? post("/eventbrite_connection/refresh_questions", { charity_id })
          : get(`/eventbrite_connection/mappings/${object_type}`, { charity_id }),
    },

    {
      name: "makerble_set_eventbrite_field_mapping",
      description:
        "Replace an Eventbrite field mapping (read it first with makerble_get_eventbrite_field_mapping). Each " +
        "pair copies one eventbrite_field into one makerble_field; only compatible types pair up, a field can be " +
        "in only one pair, and paused: true stops copying it for now. Eventbrite fields left out are not copied. " +
        "For events Eventbrite's value replaces the Makerble one; for Contacts only blank fields are filled in.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          object_type: { type: "string", enum: ["event", "attendee"] },
          mappings: {
            type: "array",
            items: {
              type: "object",
              properties: {
                eventbrite_field: { type: "string" },
                makerble_field: { type: "string" },
                paused: { type: "boolean" },
              },
              required: ["eventbrite_field", "makerble_field"],
            },
          },
        },
        required: ["charity_id", "object_type", "mappings"],
      },
      handler: ({ charity_id, object_type, mappings }) =>
        put(`/eventbrite_connection/mappings/${object_type}`, { charity_id, mappings }),
    },

    // ── Webhooks ──────────────────────────────────────────────────────────────
    {
      name: "makerble_list_webhook_endpoints",
      description:
        "List an Organisation's (Charity's) webhook endpoints. A webhook endpoint is an HTTPS URL in " +
        "another system (a CRM such as Dynamics or Salesforce, Zapier, a data warehouse) that Makerble " +
        "sends a signed JSON POST to whenever a Contact (beneficiary), Story or Project is created, " +
        "updated or deleted, a Contact is merged, restored, added to or removed from a Project, or an " +
        "import finishes. Returns each endpoint's url, description, event_types, active " +
        "(false = paused), disabled_at (set when Makerble switched it off after repeated failed " +
        "deliveries), failure_count and last_success_at. Secrets are never returned here. Only the " +
        "Organisation's admins can use the webhook tools, and only once an admin has ticked 'Turn on " +
        "Webhooks' in the Organisation's Settings (Preferences) page in Makerble (otherwise the API answers " +
        "'Webhooks are not turned on for this organisation'; tell the user an admin can turn them on there).",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number" },
          last_synced_datetime: { type: "string", description: "Only endpoints changed after this ISO 8601 time" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/webhook_endpoints", p),
    },

    {
      name: "makerble_create_webhook_endpoint",
      description:
        "Register a webhook endpoint for an Organisation, so Makerble starts sending it events. " +
        "Events: contact.created, contact.updated (includes changed_fields; a changed dropdown answer is " +
        "listed as custom_fields.<dropdown title>), contact.deleted (ids only, no personal data), " +
        "contact.merged (kept_contact_id and merged_contact_ids; no contact.deleted is sent for a merged " +
        "Contact), contact.restored, story.created, story.updated, story.deleted, project.created, " +
        "project.updated, project.deleted, project.contact_added and project.contact_removed (a Contact " +
        "joins or leaves a Project), import.completed (one event per finished spreadsheet import " +
        "instead of one per row). Leave event_types out to send every event. The url must be HTTPS and " +
        "reachable from the internet. An Organisation can have at most 10 endpoints. The response includes " +
        "`secret` (whsec_…), which the receiving system needs to verify the X-Makerble-Signature header: " +
        "it is shown only this once, so give it to the user straight away and tell them to store it safely. " +
        "Then call makerble_send_test_webhook to check the receiver works.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          url: { type: "string", description: "HTTPS URL of the receiver" },
          description: { type: "string", description: "What the endpoint is for, e.g. 'Dynamics sync'" },
          event_types: {
            type: "array",
            items: {
              type: "string",
              enum: WEBHOOK_EVENTS,
            },
          },
        },
        required: ["charity_id", "url"],
      },
      handler: (webhook_endpoint) => post("/webhook_endpoints", { webhook_endpoint }),
    },

    {
      name: "makerble_update_webhook_endpoint",
      description:
        "Change a webhook endpoint: its url, description or event_types, or pause it (active: false) and " +
        "resume it (active: true). Resuming also turns back on an endpoint that Makerble switched off after " +
        "repeated failed deliveries (disabled_at set), and resets its failure_count; check the receiver " +
        "works first with makerble_send_test_webhook. Changes made while an endpoint was paused or " +
        "switched off are not sent afterwards. Only send the fields to change.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The webhook endpoint ID" },
          url: { type: "string" },
          description: { type: "string" },
          event_types: {
            type: "array",
            description: "The full list of events to send. A webhook made before an event existed doesn't " +
              "receive it until it is added here.",
            items: { type: "string", enum: WEBHOOK_EVENTS },
          },
          active: { type: "boolean" },
        },
        required: ["id"],
      },
      handler: ({ id, ...webhook_endpoint }) => patch(`/webhook_endpoints/${id}`, { webhook_endpoint }),
    },

    {
      name: "makerble_delete_webhook_endpoint",
      description:
        "Delete a webhook endpoint and its delivery log. Makerble stops sending to it at once. This " +
        "cannot be undone, so confirm with the user first; to stop sending for a while, pause it with " +
        "makerble_update_webhook_endpoint (active: false) instead.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The webhook endpoint ID" } },
        required: ["id"],
      },
      handler: async ({ id }) => {
        await del(`/webhook_endpoints/${id}`);
        return { deleted: true, id };
      },
    },

    {
      name: "makerble_rotate_webhook_secret",
      description:
        "Replace a webhook endpoint's signing secret, e.g. if it may have leaked. Returns the endpoint " +
        "with the new `secret`, shown only this once. Deliveries are signed with the new secret straight " +
        "away, so the receiving system must be updated with it before it rejects them.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The webhook endpoint ID" } },
        required: ["id"],
      },
      handler: ({ id }) => post(`/webhook_endpoints/${id}/rotate_secret`),
    },

    {
      name: "makerble_send_test_webhook",
      description:
        "Send a test event (event: webhook.test, data: { test: true, message }) to a webhook endpoint to check the " +
        "receiver accepts it. It is queued and sent within a few seconds; returns the queued delivery. " +
        "Call makerble_list_webhook_deliveries afterwards to see whether it succeeded and the HTTP " +
        "response_code the receiver returned.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The webhook endpoint ID" } },
        required: ["id"],
      },
      handler: ({ id }) => post(`/webhook_endpoints/${id}/test`),
    },

    {
      name: "makerble_list_webhook_deliveries",
      description:
        "A webhook endpoint's delivery log, newest first, kept for 30 days: each delivery's event, the " +
        "record it is about (resource_type Beneficiary = Contact, Story or Project, and resource_id), " +
        "status (pending, succeeded or failed), attempts, the receiver's last response_code, " +
        "occurred_at and next_attempt_at. Failed deliveries are retried about 9 times over 25 hours. " +
        "event_id is the `id` the receiver saw. Payloads are not included.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The webhook endpoint ID" },
          page: { type: "number" },
          per_page: { type: "number" },
        },
        required: ["id"],
      },
      handler: ({ id, ...p }) => get(`/webhook_endpoints/${id}/deliveries`, p),
    },

    {
      name: "makerble_replay_webhook_delivery",
      description:
        "Send a delivery from the log again, e.g. one that failed while the receiver was down. It keeps " +
        "the same event id, so a receiver that already processed it can ignore it. The payload shows the " +
        "record as it is now, not as it was when the event happened.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The webhook endpoint ID" },
          delivery_id: { type: "number", description: "The delivery's id from makerble_list_webhook_deliveries" },
        },
        required: ["id", "delivery_id"],
      },
      handler: ({ id, delivery_id }) => post(`/webhook_endpoints/${id}/deliveries/${delivery_id}/replay`),
    },

    {
      name: "makerble_search_library",
      description:
        "Search the library of reusable building blocks before making a new one: Surveys, Metrics, Activity " +
        "trackers, Outcomes, Lists of answer choices, Units, Fields, Contact Forms, Case Forms, Impact " +
        "Frameworks, Toolkits, Project Types and Ideas. Look here first and reuse what exists: results recorded " +
        "against a copy of a Metric don't add up with results recorded against the original. Every word of the " +
        "query must match a name or description; Surveys also match on their question wording, Lists on their " +
        "choices and Metrics on their default question (so 'safe at home' finds a Survey asking 'How safe do " +
        "you feel at home?'). source is 'organisation' (default, the user's own organisation's library), " +
        "'public' (the public library shared by every organisation) or 'both'. Returns up to per_page results " +
        "of each type, each with id, type, name, a one-line description and owner ('your organisation', " +
        "'public library' or 'Makerble'); Metrics also have metric_type (scale, value or binary) and choices, " +
        "Lists have choices. Then use makerble_get_library_item to read an item in full, and " +
        "makerble_get_where_used before changing one.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "What you are looking for, e.g. 'confidence', 'agree disagree'" },
          item_types: {
            type: "array",
            items: { type: "string" },
            description: "Types to search (default every type), any of: survey (Survey, a Story Category), metric (Metric, an Indicator), activity_tracker (Activity or Attendance tracker, a Change), outcome, list (List of answer choices, a Ratio Set), unit, field (Field, a Custom Field), contact_form (Contact Form, a Beneficiary Category), case_form (Case Form, a Custom Field Category), impact_framework (Impact Framework, a Template), toolkit (Toolkit, a Collection), project_type, idea (Idea, a Tip)",
          },
          source: { type: "string", enum: ["organisation", "public", "both"] },
          page: { type: "number" },
          per_page: { type: "number", description: "Results per type (default 10, max 200)" },
        },
        required: ["query"],
      },
      handler: (p) => get("/library/search", p),
    },

    {
      name: "makerble_get_library_item",
      description:
        "Read one library item in full, to reuse it or copy it. Use the type and id from " +
        "makerble_search_library. A Survey returns its questions in order, each with the Metric, List, Field or " +
        "Activity tracker behind it, plus section titles, its Shared Intervals (intervals) and, on a question " +
        "reworded or hidden in them, by_interval entries {interval, respondent, question or hide}, and its Display " +
        "If (display_if: [{question, answers}]) and Skip To (skip_to: [{answers, question}]) rules by question " +
        "number, its Question Grids (question_grids: [{outcome_id, heading, questions}]), its scoring " +
        "({questions, verdicts: [{name, from, to}]}, when it is scored) and outcomes: each Outcome its Metrics are in, " +
        "as {id, name, catch_all, other_metric_count, warning}. other_metric_count is how many other Metrics that " +
        "Outcome adds to every Project using the Survey; warning is true when that is more than 5, or when the " +
        "Outcome is a catch-all (e.g. 'Becoming Able') holding any other Metric. A Metric returns metric_type, default_question, unit, " +
        "list with choices, success_direction and Outcomes. A List returns its choices in order. A Contact Form " +
        "returns fields and built_in_questions (name, date_of_birth, address, photo), each with its position in the " +
        "whole form: sort both by position to copy it in order. A Case Form returns its fields in order. An Impact Framework returns its Outcomes, Activity trackers " +
        "and Metrics by stage. A Toolkit returns the Surveys, Forms, Frameworks, Metrics and Ideas in it. " +
        "Returns 404 for anything the user may not see.",
      inputSchema: {
        type: "object",
        properties: {
          item_type: { type: "string", description: "The item's type, one of: survey (Survey, a Story Category), metric (Metric, an Indicator), activity_tracker (Activity or Attendance tracker, a Change), outcome, list (List of answer choices, a Ratio Set), unit, field (Field, a Custom Field), contact_form (Contact Form, a Beneficiary Category), case_form (Case Form, a Custom Field Category), impact_framework (Impact Framework, a Template), toolkit (Toolkit, a Collection), project_type, idea (Idea, a Tip)" },
          id: { type: "number" },
        },
        required: ["item_type", "id"],
      },
      handler: ({ item_type, id }) => get(`/library/${encodeURIComponent(item_type)}/${id}`),
    },

    {
      name: "makerble_get_where_used",
      description:
        "See where a library item is used before changing it. Use the type and id from " +
        "makerble_search_library. Returns projects (id and name of up to 50 projects the user can see that use " +
        "it) and other_projects_count, records_count and last_used_at (survey responses for a Survey; recorded " +
        "values for a Metric, Activity tracker, Outcome or List; Contacts for a Contact Form; Cases for a Case " +
        "Form), contained_in (the Surveys, Contact Forms, Outcomes, Impact Frameworks, Metrics or Toolkits that " +
        "include it) and in_use, true if any of these is above zero. Don't change an item that is in_use unless " +
        "the user created it for this task; make a new one instead. With project_id, also returns in_project " +
        "{id, name, records_count, last_used_at}: how many of those records are in that one Project, e.g. the results " +
        "a Metric has there before taking it off the Project with makerble_remove_project_metrics. Counts only, no records.",
      inputSchema: {
        type: "object",
        properties: {
          item_type: { type: "string", description: "The item's type, one of: survey (Survey, a Story Category), metric (Metric, an Indicator), activity_tracker (Activity or Attendance tracker, a Change), outcome, list (List of answer choices, a Ratio Set), unit, field (Field, a Custom Field), contact_form (Contact Form, a Beneficiary Category), case_form (Case Form, a Custom Field Category), impact_framework (Impact Framework, a Template), toolkit (Toolkit, a Collection), project_type, idea (Idea, a Tip)" },
          id: { type: "number" },
          project_id: { type: "number", description: "Optional: also count the records in this one Project" },
        },
        required: ["item_type", "id"],
      },
      handler: ({ item_type, id, project_id }) =>
        get(`/library/${encodeURIComponent(item_type)}/${id}/usage`, project_id ? { project_id } : null),
    },

    // ─── Tidying a Project's Impact Framework (CP-9372) ────────────────────────

    {
      name: "makerble_remove_project_metrics",
      description:
        "Take Metrics (Indicators) off a Project, the same as Remove Metric on the Project's Set Targets page. Use it to " +
        "tidy a bloated Impact Framework: first call makerble_get_where_used with item_type 'metric' and project_id for " +
        "each Metric, and only remove Metrics the user agrees to, telling them how many results (in_project.records_count) " +
        "each has. Each Outcome on the Project that adds a removed Metric is narrowed to the Metrics it still adds, and an " +
        "Outcome left with none is taken off the Project. Recorded results are kept, and putting a Metric back shows them " +
        "again. Requires rights to edit the Project's metrics (not a Project Reporter). Returns {removed: [Metric names], " +
        "outcomes_removed: [Outcome titles]}; 404 for a Project outside the user's organisations or a Metric not on it.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          indicator_ids: { type: "array", items: { type: "number" }, description: "The Metrics (Indicators) to take off the Project" },
        },
        required: ["project_id", "indicator_ids"],
      },
      handler: ({ project_id, indicator_ids }) => post(`/projects/${project_id}/remove_indicators`, { indicator_ids }),
    },

    {
      name: "makerble_split_outcome",
      description:
        "Split an oversized or catch-all Outcome on one Project into 2 to 10 smaller Outcomes, the way Edit Project " +
        "Metrics swaps one Outcome for others. The new Outcomes are made in the organisation's library and linked to the " +
        "same Metrics (Indicators), not copies, so the Project's past results and targets keep counting. Every Metric the " +
        "Outcome adds on the Project must go in exactly one part; get them with makerble_get_project_targets or " +
        "makerble_list_outcome_indicators. The big Outcome itself is left unchanged in the library and on other Projects. " +
        "Each part's title must be new to the organisation; stage is an outcome stage (default: the big Outcome's). " +
        "Requires rights to edit the Project's metrics. Returns 201 {data: [{id, title}]} for the new Outcomes; 422 with " +
        "{error} saying what to fix.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          outcome_id: { type: "number", description: "The Outcome to split, on the Project" },
          parts: {
            type: "array",
            description: "The new Outcomes",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: { type: "string" },
                stage: { type: "string", enum: ["Short-term outcomes", "Medium-term outcomes", "Long-term outcomes"] },
                indicator_ids: { type: "array", items: { type: "number" } },
              },
              required: ["title", "indicator_ids"],
            },
          },
        },
        required: ["project_id", "outcome_id", "parts"],
      },
      handler: ({ project_id, ...body }) => post(`/projects/${project_id}/split_outcome`, body),
    },

    {
      name: "makerble_move_framework_entry",
      description:
        "Move an Outcome or an Activity tracker (Change) to another stage of a Project's Impact Framework (project_id) " +
        "or of an Impact Framework (Template, framework_id), as dragging it on Edit Theory of Change does. An Outcome goes " +
        "in Short-term, Medium-term or Long-term outcomes; an Activity tracker in Activity outputs or Participation " +
        "outputs. Results don't change. Before moving it in an Impact Framework, check makerble_get_where_used: one in use " +
        "by Projects is shared, so ask the user first. Requires rights to edit the framework. Returns {moved, before, after} " +
        "(the old and new stage names).",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number", description: "The Project whose own Impact Framework to change" },
          framework_id: { type: "number", description: "Or the Impact Framework (Template) to change" },
          outcome_id: { type: "number" },
          activity_tracker_id: { type: "number", description: "An Activity tracker (Change) instead of an Outcome" },
          stage: { type: "string", enum: ["Activity outputs", "Participation outputs", "Short-term outcomes", "Medium-term outcomes", "Long-term outcomes"] },
        },
        required: ["stage"],
      },
      handler: ({ project_id, framework_id, ...body }) =>
        post(framework_id ? `/impact_frameworks/${framework_id}/move_entry` : `/projects/${project_id}/move_entry`, body),
    },

    // ── Create library building blocks (CP-8888) ──────────────────────────────
    {
      name: "makerble_create_list",
      description:
        "Call makerble_search_library first and reuse what fits; only create what's missing. Creates a List " +
        "(a Ratio Set): the answer choices for a multiple-choice question or a scale Metric, e.g. 'Agree - " +
        "Disagree' with choices Strongly agree, Agree, Neutral, Disagree, Strongly disagree. The choices keep " +
        "the order you give, at most 50. The List stays private to the organisation. If the organisation or " +
        "the public library already has one with the same or a near-identical name (ignoring case, spacing " +
        "and punctuation), nothing is created and you get a 409 error listing the duplicates (id, type, name, " +
        "owner): reuse one of them, or call again with force: true only if none fits. Returns data: the new " +
        "List as makerble_get_library_item shows it (id, type 'list', name, owner, choices with their ids) " +
        "and approved.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it: one the user is an editor of" },
          name: { type: "string", description: "The List's name, e.g. 'Agree - Disagree'" },
          choices: { type: "array", items: { type: "string" }, description: "The answer choices in order, each different" },
          force: { type: "boolean", description: "True to create it even though a near-identical one exists (see the 409 response)" },
        },
        required: ["organisation_id", "name", "choices"],
      },
      handler: (p) => post("/lists", p),
    },

    {
      name: "makerble_create_unit",
      description:
        "Call makerble_search_library first and reuse what fits; only create what's missing. Creates a Unit: " +
        "the unit of measure shown beside a number answer, e.g. 'hours', 'km' or '\u00a3'. Units are shared by " +
        "every organisation, so only Makerble staff may create one (anyone else gets 403); everyone else " +
        "should reuse an existing Unit. A Unit that already exists is never changed. If the organisation or " +
        "the public library already has one with the same or a near-identical name (ignoring case, spacing " +
        "and punctuation), nothing is created and you get a 409 error listing the duplicates (id, type, name, " +
        "owner): reuse one of them, or call again with force: true only if none fits. Returns data: the new " +
        "Unit (id, type 'unit', name, owner 'Makerble', alignment) and approved (true: every organisation can " +
        "use it).",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "The Unit as it appears beside the number, e.g. 'hours'" },
          alignment: { type: "string", enum: ["left", "right"], description: "Which side of the number it goes: left (e.g. £10) or right (e.g. 10 hours)" },
          force: { type: "boolean", description: "True to create it even though a near-identical one exists (see the 409 response)" },
        },
        required: ["name", "alignment"],
      },
      handler: (p) => post("/units", p),
    },

    {
      name: "makerble_create_field",
      description:
        "Call makerble_search_library first and reuse what fits; only create what's missing. Creates a Field " +
        "(a Custom Field): a question with a free answer rather than a Metric, e.g. 'Date of birth' (date), " +
        "'Postcode' (text) or 'Number of children' (number), for use on a Survey or Contact Form. A " +
        "section_title Field is a heading, with section_text shown under it. A video, audio or picture Field " +
        "is a Video, Audio or Picture question on a Survey (Story Category): an Attachment (file) Field that " +
        "asks for that kind of media, which the person answering can record or take there and then with their " +
        "camera or microphone, or attach from their device. It is returned with field_type 'file' and " +
        "capture_type 'video', 'audio' or 'picture'. If the organisation or the " +
        "public library already has one with the same or a near-identical name (ignoring case, spacing and " +
        "punctuation), nothing is created and you get a 409 error listing the duplicates (id, type, name, " +
        "owner): reuse one of them, or call again with force: true only if none fits. Returns data: the new " +
        "Field (id, type 'field', name, owner, field_type, and capture_type for a video, audio or picture Field; " +
        "a section_title Field has only id, type and name) " +
        "and approved (always false: Fields are not shared in the public library).",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it: one the user is an editor of" },
          field_name: { type: "string", description: "The question as people see it, e.g. 'Date of birth'" },
          field_data_type: { type: "string", enum: ["text", "number", "date", "time", "file", "video", "audio", "picture", "section_title", "email_address", "telephone", "signature"], description: "The kind of answer. file is an Attachment for any file; video, audio and picture ask for that kind of media and let the person record or take it in the survey. A Weekly availability Field can only be made as part of a Contact Form (makerble_create_contact_form), not here" },
          section_text: { type: "string", description: "For a section_title Field only: the text shown under the heading" },
          private: { type: "boolean", description: "True if only the organisation's staff may see the answers" },
          force: { type: "boolean", description: "True to create it even though a near-identical one exists (see the 409 response)" },
        },
        required: ["organisation_id", "field_name", "field_data_type"],
      },
      handler: (p) => post("/fields", p),
    },

    {
      name: "makerble_create_outcome",
      description:
        "Call makerble_search_library first and reuse what fits; only create what's missing. Creates an " +
        "Outcome: a change an organisation wants to see in the people it works with, e.g. 'Improved " +
        "confidence'. Metrics (Indicators) measure progress towards it. An Outcome you create stays " +
        "unapproved and private to the organisation unless you are Makerble staff; approved, private and " +
        "is_default are honoured for Makerble staff only and ignored for everyone else. If the organisation " +
        "or the public library already has one with the same or a near-identical name (ignoring case, spacing " +
        "and punctuation), nothing is created and you get a 409 error listing the duplicates (id, type, name, " +
        "owner): reuse one of them, or call again with force: true only if none fits. Returns data: the new " +
        "Outcome as makerble_get_library_item shows it (id, type 'outcome', name, owner, description) and " +
        "approved.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it: one the user is an editor of" },
          title: { type: "string", description: "The Outcome, e.g. 'Improved confidence'" },
          stage: { type: "string", enum: ["Short-term outcomes", "Medium-term outcomes", "Long-term outcomes"], description: "When the change is expected" },
          description: { type: "string", description: "What the Outcome means" },
          instruction: { type: "string", description: "Guidance for staff recording it" },
          department: { type: "string", description: "Optional cause area (Department) name, e.g. 'Health'" },
          approved: { type: "boolean", description: "Makerble staff only: approve it for the public library" },
          private: { type: "boolean", description: "Makerble staff only: false to share it in the public library" },
          is_default: { type: "boolean", description: "Makerble staff only: offer it by default to every organisation" },
          force: { type: "boolean", description: "True to create it even though a near-identical one exists (see the 409 response)" },
        },
        required: ["organisation_id", "title", "stage"],
      },
      handler: (p) => post("/outcomes", p),
    },

    {
      name: "makerble_create_survey",
      description:
        "Call makerble_search_library first and reuse what fits; only create what's missing. Creates a Survey " +
        "(a Story Category) with all its questions in one call, in the order given (at most 50). Each " +
        "question either reuses an item by id (metric_id for a Metric / Indicator, field_id for a Field / " +
        "Custom Field, activity_tracker_id for an Activity tracker / Change) or defines a new one: new_metric " +
        "(name, metric_type scale, value or binary, default_question; a scale Metric also needs list_id for " +
        "an existing List / Ratio Set or list {name, choices} for a new one; outcome_id for the Outcome it measures; optional unit_id, success_direction) or new_field (field_name, field_data_type; section_title makes a heading). Prefer " +
        "reusing a Metric and List: results recorded against a copy don't add up with the original. Typical " +
        "workflow: search the library for each question's Metric, List or Field, then call this once with the " +
        "reused ids and only the missing items defined inline. Nothing is created unless everything is: an " +
        "invalid question creates nothing and the error names it (e.g. 'Question 3: ...'). If a new Metric, " +
        "List or Field has the same or a near-identical name (ignoring case, spacing and punctuation) to one " +
        "in the organisation or the public library, nothing is created and you get a 409 error listing the " +
        "duplicates with the question number each belongs to: reuse them, or call again with force: true only " +
        "if none fits. The Survey stays visible only to the organisation unless you are Makerble staff and " +
        "send approved: true. " +
        "\nSurveys answered more than once (e.g. at the start and end of a programme): keep ONE Survey with the " +
        "same Metrics and give its Shared Intervals in intervals, e.g. ['Baseline', 'Endpoint'], so Distance " +
        "Travelled works; never make a second Survey with new Metrics for the end. A question can then be reworded " +
        "or hidden in an Interval with by_interval (Adjust When), e.g. {interval: 'Endpoint', question: 'How " +
        "confident do you feel now, after the course?'}, or for one kind of respondent (participant, colleague, " +
        "observer, public); leave out interval for every Interval and respondent for everyone. Where two entries " +
        "cover the same Interval and respondent, the one naming more wins; two naming the same amount are " +
        "refused. only_in_intervals shows a question only in those Intervals (e.g. course satisfaction only at " +
        "Endpoint). Projects the Survey is added to later use its Intervals. " +
        "\nQuestions that only apply after a certain answer: display_if {question, answers} shows a question only " +
        "when an earlier question (by number, counting section headings) is answered with one of answers. skip_to [{answers, question}] on a question jumps forward past the questions " +
        "in between to a later question that isn't mandatory; each answer in one entry only. The question whose " +
        "answer decides must be a scale Metric (one with a List): for yes/no use a scale Metric on a Yes - No List, " +
        "not a binary Metric. A Survey can't skip to its end: end it with an optional question to skip to. " +
        "\nQuestion Grids: several statements on one scale (e.g. Agree - Disagree) shown as one table. Give " +
        "question_grids [{outcome_id, questions}]: the Outcome they all measure first (its title is the grid's " +
        "heading) and their numbers. Every scale question of that Outcome in the Survey must be in the grid and use " +
        "the same List; grid questions can't have display_if or skip_to. " +
        "\nScoring and Verdicts (a score with bands such as Low / Medium / High): give each new scale Metric points " +
        "for every answer on its List ({Never: 0, Sometimes: 1, Often: 2}), then scoring {questions, verdicts: " +
        "[{name, from, to, description}]}: the questions whose points add up and the bands, lowest first. Only new " +
        "Metrics can be given points (a reused Metric's points are shared by every Survey using it, so score a reused " +
        "Metric only if it already has points). The bands must cover every possible total with no gaps or overlaps. " +
        "Look for a published instrument with makerble_explore_surveys first. " +
        "\nChoosing an Outcome: every Project using the Survey gets all the Metrics in its questions' Outcomes, so " +
        "don't put a new Metric in a catch-all Outcome or one holding many Metrics this Survey doesn't ask about; " +
        "make a right-sized Outcome with makerble_create_outcome instead. Check outcomes[].warning in the result. " +
        "\nReturns data: the Survey as makerble_get_library_item shows it (id, type 'survey', name, owner, " +
        "intervals, question_grids with each grid's heading, scoring, outcomes with each one's other_metric_count and " +
        "warning, questions in order with the item behind each and any by_interval, display_if and skip_to) and approved.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it: one the user is an editor of" },
          name: { type: "string", description: "The Survey's name, e.g. 'Job readiness check-in'" },
          description: { type: "string", description: "What the Survey is for" },
          intro_message: { type: "string", description: "Shown to people before they start" },
          departments: { type: "array", items: { type: "string" }, description: "Cause area (Department) names, e.g. ['Health']" },
          causes: { type: "array", items: { type: "string" }, description: "Cause names, for the Explore filters" },
          sub_causes: { type: "array", items: { type: "string" }, description: "Sub Cause names" },
          intervals: {
            type: "array",
            items: { type: "string" },
            description: "The Survey's Shared Intervals in order, when it is answered more than once, e.g. ['Baseline', 'Midpoint', 'Endpoint'] (at most 10)",
          },
          questions: {
            type: "array",
            description: "The questions in order. Each has exactly one of metric_id, field_id, activity_tracker_id, new_metric or new_field",
            items: surveyQuestion,
          },
          scoring: {
            type: "object",
            description: "A scored Survey (Verdicts): the questions whose points add up, and the bands of totals",
            properties: {
              questions: { type: "array", items: { type: "number" }, description: "The numbers of the scale questions to add up" },
              verdicts: {
                type: "array",
                description: "The bands, lowest first, covering every possible total with no gaps or overlaps",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string", description: "e.g. 'Low'" },
                    from: { type: "number" },
                    to: { type: "number" },
                    description: { type: "string", description: "What this band means, shown with it" },
                  },
                  required: ["name", "from", "to"],
                },
              },
              exclude_incomplete_responses: { type: "boolean", description: "True to score only responses that answer every scored question" },
            },
            required: ["questions", "verdicts"],
          },
          question_grids: {
            type: "array",
            description: "Question Grids: scale questions measuring one Outcome first and sharing one List, shown as one table headed by the Outcome's title",
            items: {
              type: "object",
              properties: {
                outcome_id: { type: "number", description: "The Outcome the grid's questions all measure first; its title is the grid's heading" },
                questions: { type: "array", items: { type: "number" }, description: "The question numbers in the grid: every scale question of that Outcome, at least two" },
              },
              required: ["outcome_id", "questions"],
            },
          },
          approved: { type: "boolean", description: "Makerble staff only: show the Survey to every organisation and approve its new Metrics and Lists" },
          force: { type: "boolean", description: "True to create new items even though near-identical ones exist (see the 409 response)" },
        },
        required: ["organisation_id", "name", "questions"],
      },
      handler: (p) => post("/surveys", p),
    },

    {
      name: "makerble_add_survey_to_projects",
      description:
        "Add a Survey (Story Category) to Projects, as the 'Add survey to project(s)' popup on a Survey's page does, " +
        "so people in those Projects can answer it and its results show there. Use it to put an existing Survey to " +
        "work (one from makerble_search_library or makerble_list_surveys) or one you have just made with " +
        "makerble_create_survey. The Survey must be one the user can see in their library (their organisation's or " +
        "the public library), and the user must manage each Project or be an Admin of its organisation. A closed " +
        "Project, or one whose Project Category doesn't allow other Surveys, can't take it. Every Project is " +
        "checked first, so if one is refused (404 or 422, naming it) none is added. A Project that already uses " +
        "the Survey is left as it is. When the Survey has Shared Intervals (shared waves) in a Project's own " +
        "organisation, shared waves are turned on automatically for that Project's survey campaign, including " +
        "one that already used the Survey, so answers are recorded against those Intervals. Returns data: " +
        "survey_id, added_project_ids and existing_project_ids (those that already used it).",
      inputSchema: {
        type: "object",
        properties: {
          survey_id: { type: "number", description: "The Survey's (Story Category's) id" },
          project_ids: { type: "array", items: { type: "number" }, description: "The Projects to add it to" },
        },
        required: ["survey_id", "project_ids"],
      },
      handler: ({ survey_id, project_ids }) => post(`/surveys/${survey_id}/projects`, { project_ids }),
    },

    {
      name: "makerble_add_survey_to_project_templates",
      description:
        "Add a Survey (Story Category) to Project Templates (Project Categories), so every Project made from each " +
        "Project Template gets it: the Projects it already covers straight away, and new Projects made from it " +
        "later. This is what adding a Survey on a Project Template's settings page does. Use it instead of " +
        "makerble_add_survey_to_projects when a Survey is always meant for a particular type of project. Get the " +
        "Project Template ids from makerble_get_project_form (its project_categories), and the Survey from " +
        "makerble_search_library, makerble_list_surveys or makerble_create_survey. The Survey must be one the user " +
        "can see in their library, and the user must be an Admin of each Project Template's organisation. Every " +
        "Project Template is checked first, so if one is refused (404 naming it) none is changed. A Project " +
        "Template that already has the Survey is left as it is, and its Projects still get it. When a Project " +
        "Template covers more than 50 Projects they get the Survey within a few minutes rather than at once. " +
        "Returns data: survey_id, added_project_category_ids and existing_project_category_ids (those that already had it).",
      inputSchema: {
        type: "object",
        properties: {
          survey_id: { type: "number", description: "The Survey's (Story Category's) id" },
          project_category_ids: {
            type: "array",
            items: { type: "number" },
            description: "The Project Templates (Project Categories) to add it to",
          },
        },
        required: ["survey_id", "project_category_ids"],
      },
      handler: ({ survey_id, project_category_ids }) =>
        post(`/surveys/${survey_id}/project_categories`, { project_category_ids }),
    },

    {
      name: "makerble_update_survey",
      description:
        "Changes an existing Survey (a Story Category): its name, description and intro message, its look, its " +
        "scoring, its intervals and its questions. Use it after makerble_create_survey or makerble_get_library_item, when the user wants a " +
        "Survey their organisation owns reworded, renamed, or with questions added, removed, replaced or " +
        "reordered. Question numbers are as makerble_get_library_item lists the questions, starting at 1, and " +
        "each change applies to the questions as the changes before it left them. A new question takes the " +
        "same format as in makerble_create_survey: reuse a Metric, Field or Activity tracker by id, or define " +
        "new_metric or new_field (search the library first). Removing a question deletes it from the Survey, " +
        "not the Metric or Field behind it. No question changes are kept unless every one can be made. " +
        "Everything except the question changes is saved first, so it stays changed if the question changes " +
        "are then refused, and the question numbers in scoring are those before the changes. " +
        "\nset_rules changes how an existing question behaves and keeps the question and its answers. Give number and " +
        "question with any of: display_if (Hide Unless: show it only after one of these answers to an earlier " +
        "question) or skip_to (Jump To: go to a later question after one of these answers), each a list, where an " +
        "empty list removes the rules of that kind; once_per_contact; and by_interval with only_in_intervals (Adjust " +
        "When), which together replace how the question is reworded or hidden in the Survey's shared intervals, an " +
        "empty by_interval going back to the usual question everywhere. Numbers inside the rules are those the " +
        "questions have after all the changes. " +
        "\nTo reword a " +
        "question that reuses a Metric, use makerble_update_metric only if the organisation owns the Metric " +
        "and nothing else should change; otherwise replace the question with a new Metric. Errors: 404 for a " +
        "Survey the user can't see, 403 for one they may not edit (e.g. another organisation's public Survey), " +
        "422 with the reason (e.g. 'Change 2: there is no question 5', a name the organisation already has, or " +
        "a new item with the same name as one they could reuse; send force: true only if none fits). Returns " +
        "data: the Survey as makerble_get_library_item shows it, with its questions in their new order and outcomes " +
        "saying how many other Metrics each Outcome adds to Projects using it (warning: true means choose a smaller Outcome).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Survey (Story Category) id" },
          name: { type: "string", description: "A new name" },
          description: { type: "string", description: "A new description" },
          intro_message: { type: "string", description: "A new intro message, shown to people before they start" },
          intervals: {
            type: "array",
            description: "The Survey's intervals in order, e.g. ['Baseline', 'Endline'], for comparing answers over time. This is the whole list: an interval left out is deleted, with the changes made to questions in it, unless responses are recorded against it. To rename one and keep its responses, give {name: 'Endline', previous_name: 'After'}. An empty list makes it a one-off Survey. All the organisation's Projects using the Survey share them",
            items: {
              anyOf: [
                { type: "string" },
                { type: "object", properties: { name: { type: "string" }, previous_name: { type: "string", description: "The interval's current name, to rename it" } }, required: ["name"] },
              ],
            },
          },
          scoring: {
            type: "object",
            description: "Score each response by adding up the points of the questions given, and name each range of totals with a verdict. Replaces the Survey's current scoring and verdicts. Only scale questions whose answers all have points can be scored, and the verdicts must cover every possible total without gaps or overlaps. Send {enabled: false} on its own to stop scoring; the scoring is kept for another time",
            properties: {
              enabled: { type: "boolean" },
              questions: { type: "array", items: { type: "number" }, description: "The questions' numbers, as makerble_get_library_item lists them, from 1" },
              verdicts: {
                type: "array",
                items: {
                  type: "object",
                  properties: { name: { type: "string" }, from: { type: "number" }, to: { type: "number" }, description: { type: "string" } },
                  required: ["name", "from", "to"],
                },
              },
              exclude_incomplete_responses: { type: "boolean", description: "True to score only responses that answer every scored question" },
            },
          },
          look: {
            type: "object",
            description: "How the Survey looks to people answering it (Look and feel). Send only what should change; an empty string clears a colour, size or font. Colours are like #2D3E58 and sizes are 8 to 72. The colours, sizes and font only show with design_choice_type 'custom'",
            properties: {
              question_choice_type: { type: "string", enum: ["scrolling", "immersive"], description: "All questions on one page, or one at a time" },
              design_choice_type: { type: "string", enum: ["classic", "custom"] },
              display_project_name: { type: "boolean", description: "Show the Project's name to people answering" },
              transparent_question_canvas: { type: "string", enum: ["transparent", "false"] },
              background_colour: { type: "string" },
              question_canvas_colour: { type: "string" },
              text_box_colour: { type: "string" },
              question_font_colour: { type: "string" },
              answer_choices_font_colour: { type: "string" },
              section_font_colour: { type: "string" },
              button_font: { type: "string" },
              button_font_color: { type: "string" },
              button_background_color: { type: "string" },
              button_border_color: { type: "string" },
              question_font_size: { type: ["number", "string"] },
              answer_choices_font_size: { type: ["number", "string"] },
              section_font_size: { type: ["number", "string"] },
            },
          },
          changes: {
            type: "array",
            description: "Question changes, in order",
            items: {
              type: "object",
              properties: {
                action: { type: "string", enum: ["add", "remove", "replace", "move", "set_rules"] },
                number: { type: "number", description: "The question number: where to add (optional, default the end), or which to remove, replace, move or set rules for" },
                to: { type: "number", description: "move only: the number it moves to" },
                question: { ...surveyQuestion, description: "add and replace: the new question. set_rules: only display_if, skip_to, once_per_contact, by_interval and only_in_intervals" },
              },
              required: ["action"],
            },
          },
          force: { type: "boolean", description: "True to create new items in changes even though near-identical ones exist" },
        },
        required: ["id"],
      },
      handler: async ({ id, changes, force, ...details }) => {
        let result;
        if (Object.keys(details).length) result = await patch(`/surveys/${id}`, details);
        if (changes?.length) result = await patch(`/surveys/${id}/questions`, { changes, force });
        return result ?? { error: "Give name, description, intro_message, intervals, scoring, look or changes" };
      },
    },

    {
      name: "makerble_update_metric",
      description:
        "Renames a Metric (an Indicator) or rewords its question, the default question people see when it is " +
        "asked in a Survey. Nothing else about the Metric changes. Only for a Metric the user's organisation " +
        "owns: results already recorded stay against it, so only reword it when the meaning stays the same, " +
        "and prefer a new Metric (makerble_update_survey with a replace change) when a Survey reuses a Metric " +
        "that other Projects or Surveys use. Errors: 404 for a Metric the user can't see, 403 for one they may " +
        "not edit, 422 when neither name nor default_question is given. Returns data: the Metric as " +
        "makerble_get_library_item shows it.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Metric (Indicator) id" },
          name: { type: "string", description: "A new name" },
          default_question: { type: "string", description: "New question wording, e.g. 'How confident do you feel about getting a job?'" },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/indicators/${id}`, body),
    },

    {
      name: "makerble_update_list",
      description:
        "Renames a List (a Ratio Set: the answer choices of a scale Metric or a dropdown) or changes its " +
        "choices. Choices keep their place: the first choice sent renames the first choice, and so on; extra " +
        "choices are added at the end, and saved choices past the last one sent are removed. Every Metric and " +
        "Survey using the List sees the change, so check where it is used first (makerble_get_where_used) and " +
        "prefer a new List (makerble_create_list) when other Surveys use it. Errors: 404 for a List the user " +
        "can't see, 403 for one they may not edit, 422 for no choices or nothing to change. Returns data: the " +
        "List as makerble_get_library_item shows it, with its choices.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The List (Ratio Set) id" },
          name: { type: "string", description: "A new name" },
          choices: { type: "array", items: { type: "string" }, description: "Every choice, in order, e.g. ['Very', 'A bit', 'Not at all']" },
        },
        required: ["id"],
      },
      handler: ({ id, ...body }) => patch(`/lists/${id}`, body),
    },

    {
      name: "makerble_create_contact_form",
      description:
        "Call makerble_search_library first and reuse what fits; only create what's missing. Creates a " +
        "Contact Form (a Beneficiary Category) with all its fields in one call, in the order given (at most " +
        "50): the form an organisation fills in about each Contact of one kind, e.g. 'Young person " +
        "registration'. Each field either reuses an item by id (field_id for a Field / Custom Field, list_id " +
        "for a List / Ratio Set of answer choices) or defines a new one: new_field (field_name, " +
        "field_data_type; section_title makes a heading) or new_list (name, choices), or asks for a detail Makerble " +
        "keeps on every Contact: built_in (name, date_of_birth, address or photo). A form only asks for these when " +
        "it has the question, so start any form people fill in about themselves, such as one for a Signup Page, " +
        "with built_in: name; otherwise their Contact is saved without their name. Never make a new_field for a " +
        "name, date of birth, address or photo of the Contact. Only organisations that " +
        "use Contact Forms can have one (otherwise 403). Nothing is created unless everything is: an invalid " +
        "field creates nothing and the error names it ('Question 2: ...'). If a new Field or List has the " +
        "same or a near-identical name to one in the organisation or the public library, nothing is created " +
        "and you get a 409 error listing the duplicates with the question number each belongs to: reuse them, " +
        "or call again with force: true only if none fits. Only the organisation uses the form unless you are " +
        "Makerble staff and send approved: true. Returns data: the form as makerble_get_library_item shows it " +
        "(id, type 'contact_form', name, owner, built_in_questions, fields in order) and approved.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it: one the user is an editor of" },
          name: { type: "string", description: "The form's name, e.g. 'Young person registration'" },
          department: { type: "string", enum: ["Personal", "Professional", "Public Impact"], description: "Which area of a Contact's life it covers" },
          contact_role: { type: "string", description: "What the Contacts are to the organisation, e.g. 'Participant', 'Student', 'Client'" },
          contact_type: { type: "string", description: "'Person' (default), 'Organisation', 'Animal' or 'Object'" },
          questions: {
            type: "array",
            description: "The questions in order. Each has exactly one of built_in, field_id, list_id, new_field or new_list",
            items: {
              type: "object",
              properties: {
                built_in: { type: "string", enum: ["name", "date_of_birth", "address", "photo"], description: "Ask for this detail Makerble keeps on every Contact, saved to the Contact itself. Each can be asked once; name is always mandatory" },
                field_id: { type: "number", description: "Reuse this Field (Custom Field)" },
                list_id: { type: "number", description: "Reuse this List (Ratio Set) of answer choices" },
                new_field: {
                  type: "object",
                  properties: {
                    field_name: { type: "string" },
                    field_data_type: { type: "string", enum: ["text", "number", "date", "time", "file", "section_title", "email_address", "telephone", "signature", "weekly_availability"], description: "weekly_availability asks for the days and times a Contact can usually attend (Contact Forms only)" },
                    section_text: { type: "string", description: "section_title only: the text under the heading" },
                    private: { type: "boolean", description: "True if only the organisation's staff may see the answers" },
                  },
                  required: ["field_name", "field_data_type"],
                },
                new_list: {
                  type: "object",
                  properties: { name: { type: "string" }, choices: { type: "array", items: { type: "string" } } },
                  required: ["name", "choices"],
                },
                is_mandatory: { type: "boolean" },
                choice: { type: "string", enum: ["single_choice", "unlimited_choice", "limited_choice"], description: "Lists: how many answers may be picked (default single_choice)" },
                choice_value: { type: "number", description: "With limited_choice: how many" },
                layout: { type: "string", enum: ["compact", "expanded"], description: "Lists: chosen for you if left out" },
                external_description: { type: "string", description: "Help text shown to the person filling it in" },
              },
            },
          },
          approved: { type: "boolean", description: "Makerble staff only: let every organisation use the form, and approve its new Lists" },
          force: { type: "boolean", description: "True to create new items even though near-identical ones exist (see the 409 response)" },
        },
        required: ["organisation_id", "name", "department", "contact_role", "questions"],
      },
      handler: (p) => post("/contact_forms", p),
    },

    {
      name: "makerble_add_contact_form_to_projects",
      description:
        "Add a Contact Form (Beneficiary Category) to projects, as the 'Add form to project' popup on a Contact " +
        "Form's page does, so staff in those projects use it when they add or edit Contacts. Use it to put a form " +
        "to work: one the organisation already has (from makerble_search_library or makerble_get_library_item) " +
        "or one you have just made with makerble_create_contact_form. use says how each project uses it: 'full' " +
        "(the default) to create new Contacts and edit existing ones, 'create' to create new Contacts only (e.g. " +
        "a Referral form), or 'edit' to edit existing Contacts only (e.g. an intake assessment staff fill in " +
        "later). Organisation Admins and Project Managers may then edit what it holds. Only the project's " +
        "Contact Form settings change. Each project must belong to the form's organisation, and the user must " +
        "be able to change its Project Preferences (an Organisation Admin, or the project's manager). Every " +
        "project is checked first, so if one is refused (404 or 422, naming it) none is changed. A project that " +
        "already uses the form that way is left as it is. Returns data: contact_form_id, use, added_project_ids " +
        "and existing_project_ids (those that already used it).",
      inputSchema: {
        type: "object",
        properties: {
          contact_form_id: { type: "number", description: "The Contact Form's (Beneficiary Category's) id" },
          project_ids: { type: "array", items: { type: "number" }, description: "The projects to add it to" },
          use: { type: "string", enum: ["full", "create", "edit"], description: "How the projects use it (default full)" },
        },
        required: ["contact_form_id", "project_ids"],
      },
      handler: ({ contact_form_id, ...body }) => post(`/contact_forms/${contact_form_id}/projects`, body),
    },

    {
      name: "makerble_create_impact_framework",
      description:
        "Call makerble_search_library first and reuse what fits; only create what's missing. Creates an " +
        "Impact Framework (a Template): an organisation's theory of change, from the activities it delivers " +
        "to the outcomes it wants, in one call. Give its entries in order, each with its stage and exactly " +
        "one item: activity_tracker_id or new_activity_tracker {name, category (a cause area such as " +
        "'Education' or 'Health'), description} for an Activity or Attendance tracker (a Change) in 'Activity " +
        "outputs' or 'Participation outputs'; or outcome_id or new_outcome {title, description} for an " +
        "Outcome in 'Short-term outcomes', 'Medium-term outcomes' or 'Long-term outcomes'. An Outcome entry " +
        "can also have new_metrics: Metrics (Indicators) measuring it, each {name, metric_type scale, value " +
        "or binary, default_question; a scale Metric needs list_id or list {name, choices}}. An Outcome entry " +
        "can also have indicator_ids, existing Metrics: for a reused Outcome, the framework takes only those of " +
        "its Metrics (plus its new_metrics) instead of all of them, so projects using it aren't filled with " +
        "Metrics they don't need; for a new Outcome, those Metrics are linked to it as they are, not copied. " +
        "Each must be a Metric you can see, and for a reused Outcome one of its own (404 otherwise). " +
        "An entry can instead be a KPI tracker, in any of the five stages: cohort_tracker_id or new_cohort_tracker " +
        "{name, description, criteria (Contact Filters, as makerble_create_cohort_tracker takes them), membership, " +
        "result_type number or percentage, denominator members, enough_data or filtered} for a Cohort Tracker " +
        "(counts contacts who meet criteria, e.g. 'Children attending 80% or more'); workflow_tracker_id or " +
        "new_workflow_tracker {name, description, source, count_mode, settings, conditions, contact_criteria} for a " +
        "Workflow Tracker (counts referrals, signposting, cases or time spent); or formula_tracker_id or " +
        "new_formula_tracker {name, description, expression, display_format number or percentage, decimal_places, " +
        "unit_label} for a Formula Tracker (sums, differences, percentages and rates of other trackers). A reused " +
        "tracker must be the organisation's own (404 otherwise). A new Formula Tracker's expression is a list of " +
        "tokens, as makerble_create_formula_tracker takes them; a token can also be {kind: 'tracker', entry: 2} to " +
        "use another entry of this draft, so 'Total referrals = external + internal' or a percentage of two new " +
        "trackers is made in one call. A formula that uses itself, directly or through other entries, is refused. " +
        "Criteria use the Contacts page's Filters keys, and a key no filter reads is refused (422) rather than " +
        "making a tracker that counts every Contact: 'attended 80% of sessions or more' is {attendance_rate: " +
        "{change_id: '412', from: '80', to: '100'}}; 'attended at least 10 sessions' is {changes_hash: {'412': " +
        "{min: '10'}}} (times recorded on Activity or Attendance tracker 412). " +
        "To add filtered versions (a standard metric for a subgroup, counting records rather than contacts, e.g. " +
        "'Session attendances by girls under 16'), give project_id and filtered_versions: the framework is added to " +
        "that project, then each filtered version {entry (an Activity tracker entry, or with new_metric the nth new " +
        "Metric of an Outcome entry) or parent_type Change or Indicator and parent_id, display_name, " +
        "response_criteria, contact_criteria, column} is made there. At most 50 entries, new Metrics and filtered " +
        "versions together. Nothing is created unless everything is: an invalid entry creates " +
        "nothing and the error names it ('Entry 2: ...'). If a new tracker, Outcome, Metric or List has the " +
        "same or a near-identical name to one in the organisation or the public library, nothing is created " +
        "and you get a 409 error listing the duplicates with the entry number each belongs to: reuse them, or " +
        "call again with force: true only if none fits. It stays private to the organisation unless you are " +
        "Makerble staff and send approved: true. Returns data: the framework as makerble_get_library_item " +
        "shows it (id, type 'impact_framework', name, owner, stages each with outcomes, activity_trackers, " +
        "metrics, cohort_trackers, workflow_trackers and formula_trackers) and approved.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The id of the organisation (Charity) that will own it: one the user is an editor of" },
          name: { type: "string", description: "The Impact Framework's name, e.g. 'Youth employment'" },
          description: { type: "string", description: "What the Impact Framework is for" },
          color: { type: "string", description: "Optional colour as a hex code, e.g. '#2a9d8f'" },
          causes: { type: "array", items: { type: "string" }, description: "Cause names, e.g. ['Education']" },
          department: { type: "string", description: "Optional cause area (Department) name" },
          entries: {
            type: "array",
            description: "In order. Each has a stage and exactly one of activity_tracker_id, new_activity_tracker, outcome_id, new_outcome, " +
              "cohort_tracker_id, new_cohort_tracker, workflow_tracker_id, new_workflow_tracker, formula_tracker_id or new_formula_tracker",
            items: {
              type: "object",
              properties: {
                stage: { type: "string", enum: ["Activity outputs", "Participation outputs", "Short-term outcomes", "Medium-term outcomes", "Long-term outcomes"] },
                activity_tracker_id: { type: "number", description: "Reuse this Activity or Attendance tracker (Change)" },
                new_activity_tracker: {
                  type: "object",
                  properties: {
                    name: { type: "string", description: "What is counted, e.g. 'Workshops delivered'" },
                    category: { type: "string", description: "The cause area it belongs to, e.g. 'Education', 'Health', 'Poverty'" },
                    description: { type: "string" },
                    instruction: { type: "string", description: "Guidance for staff recording it" },
                  },
                  required: ["name", "category"],
                },
                outcome_id: { type: "number", description: "Reuse this Outcome" },
                new_outcome: {
                  type: "object",
                  properties: { title: { type: "string" }, description: { type: "string" }, instruction: { type: "string" } },
                  required: ["title"],
                },
                new_metrics: {
                  type: "array",
                  description: "Outcome entries only: new Metrics (Indicators) measuring this Outcome",
                  items: {
                    type: "object",
                    properties: {
                      name: { type: "string" },
                      metric_type: { type: "string", enum: ["scale", "value", "binary"] },
                      default_question: { type: "string" },
                      list_id: { type: "number", description: "Scale only: an existing List (Ratio Set)" },
                      list: {
                        type: "object",
                        description: "Scale only: a new List instead of list_id",
                        properties: { name: { type: "string" }, choices: { type: "array", items: { type: "string" } } },
                        required: ["name", "choices"],
                      },
                      unit_id: { type: "number", description: "Value only (optional)" },
                      success_direction: { type: "string", enum: ["top to bottom", "bottom to top", "none"] },
                      description: { type: "string" },
                    },
                    required: ["name", "metric_type", "default_question"],
                  },
                },
                indicator_ids: {
                  type: "array",
                  items: { type: "number" },
                  description: "Outcome entries only: existing Metrics (Indicators). For outcome_id, only these of its Metrics are taken; for new_outcome, they are linked to it",
                },
                cohort_tracker_id: { type: "number", description: "Reuse this Cohort Tracker of the organisation" },
                new_cohort_tracker: {
                  type: "object",
                  description: "A new Cohort Tracker: counts the contacts who meet criteria",
                  properties: {
                    name: { type: "string", description: "e.g. 'Children attending 80% or more'" },
                    description: { type: "string" },
                    criteria: { type: "object", description: "Contact Filters criteria, as makerble_create_cohort_tracker takes them" },
                    membership: { type: "string", description: "Which members of the project or album count, as makerble_create_cohort_tracker takes it" },
                    result_type: { type: "string", enum: ["number", "percentage"] },
                    denominator: { type: "string", enum: ["members", "enough_data", "filtered"], description: "Percentage only: what it is out of. Prefer enough_data (Contacts with enough data) when measuring improvement or attendance" },
                    denominator_criteria: { type: "object", description: "denominator filtered only: Contact Filters criteria for the contacts it is out of" },
                  },
                  required: ["name"],
                },
                workflow_tracker_id: { type: "number", description: "Reuse this Workflow Tracker of the organisation" },
                new_workflow_tracker: {
                  type: "object",
                  description: "A new Workflow Tracker: counts records such as referrals, signposting, cases or time spent",
                  properties: {
                    name: { type: "string", description: "e.g. 'Referrals completed'" },
                    description: { type: "string" },
                    source: { type: "string", description: "What it counts, as makerble_create_workflow_tracker takes it, e.g. 'signpostings' or 'internal_referrals'" },
                    count_mode: { type: "string", enum: ["items", "contacts"] },
                    settings: { type: "object", description: "The source's settings, as makerble_create_workflow_tracker takes them" },
                    conditions: { type: "array", items: { type: "object" }, description: "Several sources, each {source, count_mode, settings}, instead of source" },
                    contact_criteria: { type: "object", description: "Only count contacts who meet these Contact Filters criteria" },
                  },
                  required: ["name"],
                },
                formula_tracker_id: { type: "number", description: "Reuse this Formula Tracker of the organisation" },
                new_formula_tracker: {
                  type: "object",
                  description: "A new Formula Tracker: worked out from other trackers with + - * / and numbers",
                  properties: {
                    name: { type: "string", description: "e.g. 'Total referrals'" },
                    description: { type: "string" },
                    expression: {
                      type: "array",
                      description: "Tokens in order: {kind: 'tracker', type, id} for one of the organisation's trackers, {kind: 'tracker', entry} for another entry of this draft by its number, {kind: 'operator', value: '+', '-', '*' or '/'}, {kind: 'number', value}, {kind: 'open'} and {kind: 'close'}",
                      items: { type: "object" },
                    },
                    display_format: { type: "string", enum: ["number", "percentage"] },
                    decimal_places: { type: "number", description: "0 to 3" },
                    unit_label: { type: "string", description: "e.g. 'h per child'" },
                  },
                  required: ["name", "expression"],
                },
              },
              required: ["stage"],
            },
          },
          project_id: { type: "number", description: "With filtered_versions: the organisation's project to add the framework and its filtered versions to" },
          filtered_versions: {
            type: "array",
            description: "Filtered versions to make on project_id once the framework is added to it: a metric for a subgroup, counting records, e.g. 'Session attendances by girls under 16'",
            items: {
              type: "object",
              properties: {
                entry: { type: "number", description: "The entry number of an Activity tracker in this draft, or with new_metric of an Outcome entry" },
                new_metric: { type: "number", description: "With entry: the nth (from 1) of that Outcome entry's new_metrics" },
                parent_type: { type: "string", enum: ["Change", "Indicator"], description: "Instead of entry: an existing metric that will be on the project" },
                parent_id: { type: "number" },
                display_name: { type: "string", description: "e.g. 'Session attendances — girls under 16'" },
                response_criteria: { type: "object", description: "Filter responses by, as makerble_create_filtered_metric takes it" },
                contact_criteria: { type: "object", description: "Contact Filters criteria for the contacts whose records count" },
                column: { type: "string", enum: ["activities", "engagement", "potential", "behaviour", "growth"], description: "Optional column for an Activity tracker's filtered version" },
              },
              required: ["display_name"],
            },
          },
          approved: { type: "boolean", description: "Makerble staff only: share it in the public library and approve its new items" },
          force: { type: "boolean", description: "True to create new items even though near-identical ones exist (see the 409 response)" },
        },
        required: ["organisation_id", "name", "entries"],
      },
      handler: (p) => post("/impact_frameworks", p),
    },

    {
      name: "makerble_copy_impact_framework",
      description:
        "Copies an Impact Framework (a Template, the organisation's theory of change) so it can be adapted " +
        "without changing the original. Use it when the user wants a framework like one they already have, " +
        "or wants to start from an ImpactStore framework or from a project's own Theory of Change. The copy is " +
        "named 'Copy of <name>' and keeps the original's stages, its metrics (Activity and Attendance trackers " +
        "(Changes), Outcomes and the trackers placed on it), causes, description and colour, but none of its " +
        "projects: it is not added to any project. It belongs to the user, private and unapproved, in the " +
        "original's organisation if the user belongs to it, otherwise among the user's own frameworks. The " +
        "user may copy their own frameworks, any framework of an organisation they belong to, a Theory of " +
        "Change of a project they edit, and approved ImpactStore frameworks; anything else answers 404. " +
        "Returns data: the copy as makerble_get_library_item shows it (id, type 'impact_framework', name, owner, " +
        "stages). To add metrics to the copy or remove them, use the copy's id with the Impact Framework tools.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The id of the Impact Framework (Template) to copy" },
        },
        required: ["id"],
      },
      handler: (p) => post(`/impact_frameworks/${p.id}/copy`, {}),
    },

    {
      name: "makerble_add_impact_framework",
      description:
        "Adds an Impact Framework's (a Template's) metrics to Projects and to other Impact Frameworks, as the " +
        "'Add to projects' page and the 'Add metrics from another project or framework' box on Edit metrics do. " +
        "Use it when the user wants a framework's metrics (Activity and Attendance trackers (Changes), Outcomes and " +
        "the trackers placed on it) on a Project, or merged into another framework. Adding to a Project adds the " +
        "metrics to that Project's own Theory of Change (its default framework); adding to a framework " +
        "(framework_ids) adds them to that framework. The framework itself is not copied: each metric goes into " +
        "the same stage, a metric already there in that stage is skipped, and Makerble records that the framework " +
        "was added, by whom and when (see makerble_list_impact_framework_additions). Adding the same framework again " +
        "only adds metrics it has gained since. The user must be able to edit each Project's or framework's metrics; " +
        "a Project or framework they can't edit, or that doesn't exist, is listed in refused and the rest are still " +
        "added. Give project_ids, framework_ids or both. Returns data: impact_framework_id, added (each with " +
        "receiving_framework_id and project_id, null for a framework that isn't a Project's) and refused (each with " +
        "project_id or framework_id and error: forbidden, not-found or same_framework).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The id of the Impact Framework (Template) whose metrics to add" },
          project_ids: { type: "array", items: { type: "number" }, description: "Projects to add the metrics to" },
          framework_ids: {
            type: "array",
            items: { type: "number" },
            description: "Other Impact Frameworks (Templates) to add the metrics to",
          },
        },
        required: ["id"],
      },
      handler: ({ id, project_ids, framework_ids }) =>
        post(`/impact_frameworks/${id}/additions`, { project_ids, framework_ids }),
    },

    {
      name: "makerble_list_impact_framework_additions",
      description:
        "Lists where an Impact Framework (a Template) has been added: the Projects and other Impact Frameworks its " +
        "metrics were added to, by whom and when. Use it to answer 'which projects use this framework?', or before " +
        "changing a framework, to see which Projects and frameworks the change might need copying to. Only " +
        "Projects and frameworks of the user's organisations, and frameworks the user made, are listed. Returns " +
        "the {page, page_size, page_count, total_count, data} envelope; each item has id, impact_framework_id, " +
        "receiving_framework {id, name}, project {id, name} (null when the receiving framework isn't a Project's " +
        "Theory of Change), added_by {id, name} (null for additions made before Makerble recorded who added them), " +
        "added_at and updated_at.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The id of the Impact Framework (Template)" },
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Results per page (default 10, max 200)" },
          last_synced_datetime: {
            type: "string",
            description: "ISO 8601 datetime; only additions changed after it are listed",
          },
        },
        required: ["id"],
      },
      handler: ({ id, ...params }) => get(`/impact_frameworks/${id}/additions`, params),
    },

    {
      name: "makerble_list_missing_framework_metrics",
      description:
        "Lists the metrics of an Impact Framework (a Template, the organisation's theory of change) that a project's or an " +
        "album's Results Canvas can't show, because they aren't used on the project, or aren't used on one or more of the " +
        "album's (Bundle's) open projects. When the Results Canvas is viewed through an Impact Framework (its Metrics dropdown), " +
        "it only shows the framework's metrics that are already on the project, so use this to explain why a framework metric " +
        "is missing from the canvas, or to find what to add after metrics were added to the framework. " +
        "A metric here is an Activity or Attendance tracker (metric_type 'Change') or an Outcome (metric_type 'Outcome'); " +
        "an Outcome brings its Indicators with it. Give project_id or album_id. The project must be one the user can open, " +
        "the album one they can view, and the framework one the canvas's Metrics dropdown offers them (their organisation's " +
        "or their own); anything else answers 404. " +
        "Returns {impact_framework: {id, name}, project_id, album_id, page, page_size, page_count, total_count, data: [{metric_type, " +
        "metric_id, name, stage, stage_id, projects: [{id, name, can_add}]}]}, in the framework's column order, where projects are " +
        "the ones lacking the metric and can_add says whether the user may add it there. " +
        "Workflow to add them: for each metric and each project with can_add true, call makerble_add_metric_to with " +
        "metric_type 'change' or 'outcome', metric_id, destination 'projects' and target_id the project's id.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The id of the Impact Framework (Template)" },
          project_id: { type: "number", description: "The project whose Results Canvas to check" },
          album_id: { type: "number", description: "The album (Bundle) whose Results Canvas to check, instead of a project" },
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Metrics per page (default 10, max 200)" },
        },
        required: ["id"],
      },
      handler: ({ id, ...params }) => get(`/impact_frameworks/${id}/missing_metrics`, params),
    },

    // ── Measurement Plan (CP-7987) ─────────────────────────────────────────────
    {
      name: "makerble_get_measurement_plan",
      description:
        "Reads a Measurement Plan: for each metric of an Impact Framework (a Template, an organisation's theory of change), " +
        "why it is measured, how it is collected, how often and (on a project) who measures it. It is what the Measurement plan view " +
        "of a framework page, or of a project's Results Canvas, shows. Pass impact_framework_id for an Impact Framework, or " +
        "project_id for a project's Theory of Change (the framework that holds the project's own metrics); exactly one of them. " +
        "Use it to answer 'how do we measure X?', to find which metrics still have no method or frequency, or before " +
        "makerble_update_measurement_plan to get each metric's metric.type and metric.id. You must be able to view the framework, " +
        "or be on the project or in its organisation; anything else answers 404. " +
        "Returns {impact_framework: {id, name, project_id (null for a framework), can_edit (whether you may change the plan)}, " +
        "page, page_size, page_count, total_count, data}. data is the rows in the framework's order, stage by stage, with an " +
        "Outcome's Indicators together under it. Each row has metric {type: Change (an Activity or Attendance tracker), Indicator, " +
        "CohortTracker, WorkflowTracker or FormulaTracker, id, name}, stage {id, name} (the Impact Scorecard column), " +
        "outcome {id, title} (the Outcome an Indicator is measured under; null otherwise), kind (count, achievement, scale, " +
        "quantity, indicator or tracker), description (why it is measured; the metric's own description until the plan gives " +
        "one), frequency (every_occasion, start_and_end, start, end, weekly, monthly, quarterly, yearly, custom or null), " +
        "custom_frequency, methods [{type: survey, timeline (posts on a Contact's timeline or the Newsfeed), event_register, " +
        "spreadsheet (an import) or integration, survey: {id, name} for a Survey (Story Category), else null}] and " +
        "assignees [{id, name}] (who measures it; always empty on a framework, whose colleagues are assigned on each project) and " +
        "requirements [{id, reference, wording, label (e.g. 'Comic Relief KPI 3'), requirement_set {id, name, recipient}}]: the funder " +
        "reporting requirements (Requirements in Reporting requirements) the metric answers, from organisations whose reporting " +
        "requirements you may read. Many metrics answer none, which is normal. They are read-only here; change them with the " +
        "Requirement Sets tools. Use them to answer 'which of our metrics answer Comic Relief's KPIs?'. " +
        "frequency and methods are empty until someone plans them.",
      inputSchema: {
        type: "object",
        properties: {
          impact_framework_id: { type: "number", description: "The Impact Framework (Template) whose plan to read. Give this or project_id" },
          project_id: { type: "number", description: "The project whose Theory of Change plan to read, instead of impact_framework_id" },
          page: { type: "number", description: "Page number (default 1)" },
          per_page: { type: "number", description: "Rows per page (default 10, max 200)" },
        },
      },
      handler: ({ impact_framework_id, project_id, ...params }) =>
        get(measurementPlanPath({ impact_framework_id, project_id }), params),
    },

    {
      name: "makerble_update_measurement_plan",
      description:
        "Changes the Measurement Plan for one metric of an Impact Framework (a Template) or of a project's Theory of Change: " +
        "why it is measured (description), how often (frequency, with custom_frequency when it is custom), how it is collected " +
        "(methods) and, on a project only, who measures it (assignee_user_ids). Pass impact_framework_id or project_id (exactly one), " +
        "plus metric_type and metric_id as makerble_get_measurement_plan shows them in metric.type and metric.id. Give only the parts " +
        "to change; the others stay as they are. Everything given is saved, or nothing is. " +
        "methods replaces the metric's methods: survey_ids are Surveys (Story Categories) that already ask about the metric and are " +
        "yours, your organisation's, the project's or already chosen; types are any of timeline (posts on a Contact's timeline or the " +
        "Newsfeed), event_register, spreadsheet (an import) and integration. A tracker (CohortTracker, WorkflowTracker, FormulaTracker) " +
        "can't be asked in a Survey. assignee_user_ids replaces who measures the metric, from the project's editors and reporters. " +
        "Careful: a reporter assigned or unassigned here is also assigned or unassigned on the project's Assign Metrics page, so an " +
        "unassigned reporter can no longer record that metric. On an Impact Framework, assignee_user_ids is refused, because " +
        "colleagues are assigned on each project's plan. " +
        "Permissions: on a framework, its creator or an Organisation Editor of its organisation; on a project, a Project Editor or an " +
        "Organisation Editor. Someone who can read the plan but not edit it gets a 403 error (check can_edit first); a framework, " +
        "project or metric you can't see is a 404; invalid input is a 422 with error saying why. " +
        "Workflow: (1) makerble_get_measurement_plan to list the plan and pick the metric. (2) To collect the metric with a Survey, " +
        "the Survey must already ask about it: if it doesn't, call makerble_add_metric_to with destination 'surveys' and the Survey's " +
        "id as target_id first (find it with makerble_list_metric_destinations, destination 'surveys'). (3) makerble_update_measurement_plan " +
        "with methods {survey_ids, types} and any other changes. Returns {impact_framework: {id, name, project_id, can_edit}, " +
        "data: the metric's row as it now stands}, in the same shape as a row of makerble_get_measurement_plan.",
      inputSchema: {
        type: "object",
        properties: {
          impact_framework_id: { type: "number", description: "The Impact Framework (Template) whose plan to change. Give this or project_id" },
          project_id: { type: "number", description: "The project whose Theory of Change plan to change, instead of impact_framework_id" },
          metric_type: { type: "string", enum: ["Change", "Indicator", "CohortTracker", "WorkflowTracker", "FormulaTracker"], description: "The row's metric.type" },
          metric_id: { type: "number", description: "The row's metric.id" },
          description: { type: "string", description: "Why the metric is measured (at most 2000 characters). An empty string clears it" },
          frequency: {
            type: "string",
            enum: ["every_occasion", "start_and_end", "start", "end", "weekly", "monthly", "quarterly", "yearly", "custom", ""],
            description: "How often it is measured. An empty string clears it",
          },
          custom_frequency: { type: "string", description: "The frequency in your own words, e.g. 'After each term'. Required when frequency is custom" },
          methods: {
            type: "object",
            description: "Replaces how the metric is collected. Give both lists: a list left out is emptied",
            properties: {
              survey_ids: { type: "array", items: { type: "number" }, description: "Surveys (Story Categories) that already ask about the metric" },
              types: {
                type: "array",
                items: { type: "string", enum: ["timeline", "event_register", "spreadsheet", "integration"] },
                description: "The other ways it is collected",
              },
            },
          },
          assignee_user_ids: {
            type: "array",
            items: { type: "number" },
            description: "Project only: replaces who measures the metric, from the project's editors and reporters. An empty array unassigns everyone",
          },
        },
        required: ["metric_type", "metric_id"],
      },
      handler: ({ impact_framework_id, project_id, ...body }) =>
        patch(measurementPlanPath({ impact_framework_id, project_id }), body),
    },

    {
      name: "makerble_search_impact_store",
      description:
        "Search the Makerble ImpactStore (the Explore pages) for a ready-made, well-tested Survey (Story " +
        "Category), Contact Form (Beneficiary Category), Case Form (Custom Form for cases), Impact Framework " +
        "(Template), Report Template, Toolkit (Collection) or Project Type published for any organisation to " +
        "reuse. Use it before making one of these from scratch: " +
        "reusing an ImpactStore item is faster, usually better, and lets organisations compare results. Only " +
        "published items are searched, and withdrawn ones never appear. Pass the key words of what the user " +
        "wants (e.g. 'wellbeing young people'), not a whole sentence: items matching more of the words come " +
        "first and items matching none are left out. Optionally narrow by item_type and by cause (a cause or " +
        "subcause name from the Explore page, e.g. 'Health' or 'Mental health'). Returns the {page, page_size, " +
        "page_count, total_count, data} envelope; each item has id, type, type_label, name, a one-line " +
        "description, causes, used_by_count (how many organisations use it), explore_url (its Explore page, to " +
        "show the user; null for a Project Type) and matched_words (how many of your words it matched; an item matching only one of " +
        "several words is probably not a good match). Typical workflow: search with per_page 3, show the user " +
        "the good matches with their explore_url, and if they want one, read it in full with " +
        "makerble_get_library_item using the same type and id (Report Templates excepted).",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "The key words of what the user wants, e.g. 'wellbeing survey young people'" },
          item_type: {
            type: "string",
            enum: ["survey", "contact_form", "case_form", "impact_framework", "report_template", "toolkit", "project_type"],
            description: "Only this kind of item (default every kind): survey (Survey), contact_form (Contact Form), case_form (Case Form), impact_framework (Impact Framework), report_template (Report Template), toolkit (Toolkit), project_type (Project Type)",
          },
          cause: { type: "string", description: "Only items tagged with this cause or subcause, e.g. 'Mental health'" },
          page: { type: "number" },
          per_page: { type: "number", description: "Results per page (default 10, max 200); 3 is enough to offer the user a choice" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only items updated after this time" },
        },
        required: ["query"],
      },
      handler: (p) => get("/impact_store/search", p),
    },

    // ── Explore Surveys (CP-8869) ─────────────────────────────────────────────
    {
      name: "makerble_explore_surveys",
      description:
        "Find a ready-made Survey (Story Category) in the Makerble ImpactStore: the Surveys other organisations " +
        "and Makerble have published for everyone, as the Explore Surveys page lists them. Use it when the user " +
        "wants a validated scale or a tried-and-tested questionnaire, e.g. 'a wellbeing survey for children' or " +
        "'a short feedback form for an event'. Filter by theme (mental_health_and_wellbeing, " +
        "children_and_young_people, employment_and_skills, community_and_culture, health, organisational), " +
        "audience, i.e. who answers it (children_under_16, young_people_16_to_25, adults, staff_and_volunteers), " +
        "time to complete (under_5, 5_to_15, over_15 minutes) and feature (validated: an industry-recognised " +
        "scale; verdicts: classifies each respondent automatically; repeats: meant to be asked at intervals). " +
        "Several options in one filter match any of them; different filters must all match. Returns a page of " +
        "Surveys, each with id, name, description, shared_by, question_count, estimated_minutes, themes, " +
        "audiences, contact_mode (one_contact: each response is About One Contact; several_contacts: Several Or " +
        "No Contacts, recorded for a group), libraries_count (how many organisations use it), yours and " +
        "added_to_a_project, plus facets: " +
        "each filter option with how many Surveys it would return. Then call makerble_get_explore_survey to read " +
        "a Survey's sections and questions before suggesting it. To search every kind of ImpactStore item by " +
        "words at once, use makerble_search_impact_store; to search the user's own organisation's Surveys, use " +
        "makerble_search_library.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the Survey's name or description, e.g. 'wellbeing'" },
          theme: { type: "array", items: { type: "string", enum: ["mental_health_and_wellbeing", "children_and_young_people", "employment_and_skills", "community_and_culture", "health", "organisational"] } },
          audience: { type: "array", items: { type: "string", enum: ["children_under_16", "young_people_16_to_25", "adults", "staff_and_volunteers"] }, description: "Who answers it" },
          time: { type: "array", items: { type: "string", enum: ["under_5", "5_to_15", "over_15"] }, description: "Time to complete, in minutes" },
          feature: { type: "array", items: { type: "string", enum: ["validated", "verdicts", "repeats"] } },
          sort: { type: "string", enum: ["added", "new", "az"], description: "added (most organisations using it first, the default), new or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Surveys per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/surveys", p),
    },

    {
      name: "makerble_get_explore_survey",
      description:
        "Preview one ImpactStore Survey (Story Category) from makerble_explore_surveys, as its Preview panel on " +
        "Explore Surveys shows it: the same fields plus sections, each with its title (null for questions before " +
        "the first section header) and its question titles in order. Use it to check a Survey asks what the " +
        "user needs before suggesting they add it to a project, which they do in Makerble with Add to a project " +
        "on Explore Surveys. Returns 404 for a Survey that isn't published to the ImpactStore.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Survey's id from makerble_explore_surveys" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/explore/surveys/${id}`),
    },

    // ── Explore Report Templates (CP-8870) ────────────────────────────────────
    {
      name: "makerble_explore_report_templates",
      description:
        "Find a ready-made Report Template in the Makerble ImpactStore: the question sets for funder reports, " +
        "trustee updates, contract monitoring returns and other reports that organisations and Makerble have " +
        "published for everyone, as the Explore Report Templates page lists them. Use it when the user has a " +
        "report to write and wants a template rather than starting from scratch, e.g. 'an end of grant report " +
        "for a funder' or 'a quarterly update for our trustees'. Filter by recipient, i.e. who it's for (funder, " +
        "trustees, local_authority: a commissioner or contract, corporate_partner, internal), theme " +
        "(children_and_young_people, community, employment, governance, health_and_wellbeing, volunteering) and " +
        "output, the answer formats its questions ask for (narrative, number, chart, table). Several options in one " +
        "filter match any of them; different filters must all match. Returns a page of Report Templates, each " +
        "with id, slug, name, description, recipient, theme, question_count, answer_formats, shared_by, " +
        "libraries_count (how many organisations have it in their library), yours and in_your_library, plus " +
        "facets: each filter option with how many Report Templates it would return. Then call " +
        "makerble_get_explore_report_template to read its questions before suggesting it.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the name or description, or who it's for or its theme, e.g. 'end of grant'" },
          recipient: { type: "array", items: { type: "string", enum: ["funder", "trustees", "local_authority", "corporate_partner", "internal"] }, description: "Who it's for" },
          theme: { type: "array", items: { type: "string", enum: ["children_and_young_people", "community", "employment", "governance", "health_and_wellbeing", "volunteering"] } },
          output: { type: "array", items: { type: "string", enum: ["narrative", "number", "chart", "table"] }, description: "Answer formats any of its questions ask for" },
          sort: { type: "string", enum: ["added", "new", "az"], description: "added (in the most organisations' libraries first, the default), new or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Report Templates per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/report_templates", p),
    },

    {
      name: "makerble_get_explore_report_template",
      description:
        "Preview one ImpactStore Report Template from makerble_explore_report_templates, as its Preview panel on " +
        "Explore Report Templates shows it: the same fields plus questions, each with its title and the answer " +
        "formats it asks for (narrative, number, chart, table), in order. Use it to check a template asks what the " +
        "user's funder or board needs before suggesting it. The user adds it to their organisation's library " +
        "in Makerble with Add to your library on Explore Report Templates. Returns 404 for a Report Template " +
        "that isn't in the ImpactStore.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Report Template's id from makerble_explore_report_templates" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/explore/report_templates/${id}`),
    },

    // ── Report Templates and Report answers (CP-9390) ─────────────────────────
    {
      name: "makerble_list_report_templates",
      description:
        "List the Report Templates an organisation can use in Makerble ReportMaker: its own and those in its " +
        "library. A Report Template is the list of questions a report (to a funder, trustees, a commissioner) " +
        "has to answer. Use it to find a template's id before reading or changing it, or before writing a " +
        "Report's answers. Returns the list envelope {page, page_size, page_count, total_count, data}; each " +
        "template has id, charity_id, name, description, recipient_type, theme, created_for_report_id (set when " +
        "ReportMaker saved the template for one Report, so the next report to the same recipient can reuse it; " +
        "Manage Report Templates shows those only under its Made for a single report filter), updated_at and questions, each " +
        "with id, question_title, guidance_notes, nuance, position, expected_output_types (narrative, number, " +
        "chart, table, makerble_data) and output_settings (see makerble_save_report_template). Requires someone who can see " +
        "Report Templates in the Organisation (charity).",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (charity) ID" },
          made_for_single_report: {
            type: "boolean",
            description: "true for only the templates made for a single report, false to leave them out. Leave it out for every template",
          },
          page: { type: "number" },
          per_page: { type: "number", description: "Templates per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only templates changed after it" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/report_templates", p),
    },

    {
      name: "makerble_get_report_template",
      description:
        "Read one Report Template with its questions, in order, each with its Expected Outputs and their " +
        "output_settings: a Narrative's word_limit, writing_style (how it should be written) and example_answer " +
        "(a past answer to copy the style of, never its facts; only for the Organisation's own templates), a Table's columns, row_mode and fixed_row_labels, and, when " +
        "the answer comes from the organisation's own data (makerble_data), its preset (what it shows), display " +
        "and settings. Without makerble_data, whoever writes the answer decides where it comes from. Use it " +
        "to see what a Report must answer, and in what shape, before writing its answers with " +
        "makerble_update_report_answer. Returns 404 for a template the user can't see.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Report Template ID" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/report_templates/${id}`),
    },

    {
      name: "makerble_save_report_template",
      description:
        "Create a Report Template, or change one (pass id), the same as the Create/Edit Report Template page. " +
        "Each question has a question_title, optional guidance_notes (what the recipient asked for) and nuance " +
        "(things to bear in mind), and expected_output_types: any of narrative, number, chart, table and " +
        "makerble_data. Decide each question in the order the form asks. (1) Where should the answer come from? " +
        "To let ReportMaker, or whoever writes the answer, choose, leave makerble_data out and list any of " +
        "narrative, number, chart and table. To choose the source yourself, include makerble_data: figures each " +
        "Report fills from its own data (its timeframe, projects and albums, and Exclusive Focus) instead of " +
        "someone typing them in. (2) What to show: the preset. Metrics: key_figures (Totals), target_vs_actual " +
        "(Against target) or distance_travelled (Change over time). Contacts: contact_breakdown (Breakdown by a " +
        "field). Events: sessions_and_attendance (Sessions, hours and attendance). A Custom Table: custom_table (one " +
        "row per Contact in the Report, with custom_table: its id from makerble_list_custom_tables). (3) How should it be " +
        "displayed? One display the preset allows. makerble_list_report_data_presets gives each preset's " +
        "settings, displays and answer shapes. The source itself isn't stored: it follows from the preset. Set " +
        "output_settings.makerble_data: {preset, display, and the preset's settings}, e.g. {preset: " +
        "'target_vs_actual', display: 'table', metrics: ['Change:12', {type: 'CohortTracker', id: 4}]}. Metrics " +
        "(trackers) are 'Type:id' with type Change, Indicator, CohortTracker, WorkflowTracker, FilteredMetric " +
        "or FormulaTracker. For a group of people, e.g. 'young women in work', choose a filtered version " +
        "(FilteredMetric) or a Cohort Tracker that already has that filter: a Report's Exclusive Focus can't " +
        "give Cohort, Workflow or Formula Tracker figures. Pair makerble_data with narrative when the " +
        "recipient also wants commentary. To say exactly what the answer is written from, set output_settings.sources " +
        "to metrics, Survey questions and Bio form fields found with makerble_search_report_sources, e.g. sources: " +
        "['Indicator:7', 'SurveyQuestion:31']. ReportMaker then takes figures only from those (and from " +
        "makerble_data, if set) and quotes from the chosen Survey questions first; anything they don't answer is " +
        "listed as a data gap. Leave sources out to let ReportMaker choose. " +
        "output_settings holds each output's settings: word_limit (a whole number) for a narrative the " +
        "recipient limits, e.g. 'max 250 words'; writing_style for how a narrative should be written ('How should " +
        "it be written?' on the form), e.g. 'Start with the headline number, then one quote. Avoid jargon.'; " +
        "example_answer for a past answer the user liked, only ever text the user gave you; and for a table, table: {columns: [{heading, type: text|number}], " +
        "row_mode: reporter_adds|fixed, fixed_row_labels: [...]}. Use a table for KPIs against targets, results " +
        "per pilot or a logic model. With row_mode fixed, every Report has one row per label and the first " +
        "column holds the labels. Questions are saved in the order given. When changing a template, give each " +
        "existing question's id (from makerble_get_report_template) or it is added as a new question, and " +
        "{id, _destroy: true} removes one; sending questions only adds or changes those listed. Returns the " +
        "saved template; a problem comes back as errors, e.g. 'Question 1: Table needs at least one column'. " +
        "Creating requires someone who can see Report Templates in the Organisation; changing requires its " +
        "creator or an Organisation Admin, and is refused once the template is approved for the ImpactStore.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Report Template to change; leave out to create one" },
          charity_id: { type: "number", description: "The Organisation (charity) ID, when creating" },
          name: { type: "string" },
          description: { type: "string", description: "Who the report is for and when it's used" },
          recipient_type: { type: "string", enum: ["funder", "trustees", "local_authority", "corporate_partner", "internal"] },
          theme: { type: "string", enum: ["children_and_young_people", "community", "employment", "governance", "health_and_wellbeing", "volunteering"] },
          questions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number", description: "An existing question's ID, to change it" },
                question_title: { type: "string" },
                guidance_notes: { type: "string" },
                nuance: { type: "string" },
                expected_output_types: { type: "array", items: { type: "string", enum: ["narrative", "number", "chart", "table", "makerble_data"] } },
                output_settings: {
                  type: "object",
                  properties: {
                    word_limit: { type: "number", description: "Narrative word limit; leave out for none" },
                    writing_style: { type: "string", description: "How a Narrative should be written, up to 2,000 characters. Shared with the template" },
                    example_answer: { type: "string", description: "A past answer whose style ReportMaker copies, not its facts, up to 10,000 characters. Never shown to another Organisation" },
                    table: {
                      type: "object",
                      properties: {
                        columns: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: { heading: { type: "string" }, type: { type: "string", enum: ["text", "number"] } },
                            required: ["heading"],
                          },
                        },
                        row_mode: { type: "string", enum: ["reporter_adds", "fixed"], description: "Default reporter_adds" },
                        fixed_row_labels: { type: "array", items: { type: "string" }, description: "One per row, for row_mode fixed" },
                      },
                    },
                    sources: {
                      type: "array",
                      description: "What the answer is written from: 'Type:id' or {type, id}, from makerble_search_report_sources. Replaces the current list; leave out to let ReportMaker choose",
                      items: { anyOf: [{ type: "string" }, { type: "object", properties: { type: { type: "string" }, id: { type: "number" } } }] },
                    },
                    makerble_data: {
                      type: "object",
                      description: "What to show from the organisation's own data and how to display it, for makerble_data. See makerble_list_report_data_presets for each preset's settings.",
                      properties: {
                        preset: { type: "string", enum: ["target_vs_actual", "key_figures", "contact_breakdown", "distance_travelled", "sessions_and_attendance", "custom_table"] },
                        display: { type: "string", enum: ["table", "bar_chart", "pie_chart", "line_chart", "figures"], description: "One the preset allows; default its first" },
                        metrics: {
                          type: "array",
                          description: "Target vs actual (1 to 20) and Key figures (1 to 6): metrics as 'Type:id' or {type, id}",
                          items: { anyOf: [{ type: "string" }, { type: "object", properties: { type: { type: "string" }, id: { type: "number" } } }] },
                        },
                        thresholds: {
                          type: "object",
                          description: "Target vs actual: % of target for On track (default 100) and Close (default 75)",
                          properties: { on_track: { type: "number" }, close: { type: "number" } },
                        },
                        breakdown_by: { type: "string", description: "Contact breakdown: 'age_band' or a Bio form Dropdown field's ID" },
                        second_breakdown_by: { type: "string", description: "Contact breakdown: optional second field to split by" },
                        tracker_id: { type: "number", description: "Distance travelled: a Choice metric (Indicator) with a success direction" },
                        group_by: { type: "string", enum: ["total", "month"], description: "Sessions and attendance: default total" },
                        custom_table: { type: "number", description: "Custom table: the ID of a Custom Table of this Organisation that you can see. If only its creator can see it, other people may not be able to refresh the Report" },
                        show_contact_names: { type: "boolean", description: "Custom table: whether Reports show the Contacts' names. Default true; each Report can change its own" },
                      },
                    },
                  },
                },
                _destroy: { type: "boolean", description: "true with id removes the question" },
              },
            },
          },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/report_templates/${id}`, body) : post("/report_templates", body)),
    },

    // ── Reporting Cycles: a series of reports owed to one recipient (CP-8227) ──
    {
      name: "makerble_list_reporting_cycles",
      description:
        "List Reporting Cycles in Makerble ReportMaker. A Reporting Cycle is a series of reports owed to one " +
        "recipient (e.g. 'quarterly to Comic Relief'), each Deadline saying which Report Template, which projects " +
        "and albums, which timeframe and when it is due. Use it to check whether a cycle already exists before " +
        "setting one up, or to find a cycle's id. A Charity Editor (Organisation Admin) sees every cycle of the " +
        "Organisation; anyone else sees only the cycles they are an Editor or Reporter of. Returns the list envelope " +
        "{page, page_size, page_count, total_count, data}; each cycle has id, charity_id, name, recipient, editor_ids, " +
        "reporter_ids, deadline_count, next_deadline {id, name, submission_deadline} and updated_at. Use " +
        "makerble_get_reporting_cycle for its Deadlines.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (charity) ID; leave out for every Organisation the user belongs to" },
          q: { type: "string", description: "Words in the name or the recipient" },
          page: { type: "number" },
          per_page: { type: "number", description: "Cycles per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only cycles changed after it" },
        },
      },
      handler: (p) => get("/reporting_cycles", p),
    },

    {
      name: "makerble_get_reporting_cycle",
      description:
        "Read one Reporting Cycle: its name, recipient, reporting_guidance, nuance, editors and reporters " +
        "({id, name}), and its deadlines in due order. Each Deadline (the report owed) has id, name, report_template " +
        "{id, name}, timeframe_from, timeframe_to, submission_deadline, projects and albums (its Work to include, " +
        "each {id, name}), exclusive_focus_filter_data (the Contact filters the report is limited to), " +
        "reporting_guidance, nuance, editors and reporters. Use the Deadline ids to change or remove Deadlines with " +
        "makerble_save_reporting_cycle. Returns 404 for a cycle the user can't see.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Reporting Cycle ID" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/reporting_cycles/${id}`),
    },

    {
      name: "makerble_save_reporting_cycle",
      description:
        "Create a Reporting Cycle, or change one (pass id), the same as the Create/Edit Reporting Cycle page. A " +
        "Reporting Cycle is a series of reports owed to one recipient, each Deadline saying which Report Template " +
        "(from makerble_list_report_templates), which projects and albums (project_ids, album_ids), which timeframe " +
        "(timeframe_from to timeframe_to, YYYY-MM-DD) and when it is due (submission_deadline). Give every Deadline " +
        "explicit dates: for 'quarterly' write out each quarter. editor_ids and reporter_ids are user ids of " +
        "colleagues in the Organisation (makerble_list_users); when given they replace the current list, and when " +
        "left out they stay as they are. When changing a cycle, give an existing Deadline's id (from " +
        "makerble_get_reporting_cycle) to change it, or it is added as a new Deadline, and {id, _destroy: true} " +
        "removes one; Deadlines not listed are kept. Every id must belong to the Organisation: people from " +
        "elsewhere, another Organisation's projects or albums, or a Report Template it can't use are refused. " +
        "Returns the saved cycle as makerble_get_reporting_cycle does; a problem comes back as errors, e.g. " +
        "'Deadline \"Q1\": Timeframe from must be on or before timeframe to'. Creating requires a Charity Editor " +
        "(Organisation Admin); changing requires a Charity Editor or an Editor of the cycle. Deleting is only on " +
        "the Reporting Cycle's page.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Reporting Cycle to change; leave out to create one" },
          charity_id: { type: "number", description: "The Organisation (charity) ID, when creating" },
          name: { type: "string", description: "e.g. 'Comic Relief 2027'" },
          recipient: { type: "string", description: "Who the reports go to, e.g. 'Comic Relief'" },
          reporting_guidance: { type: "string", description: "What the recipient asks every report to cover" },
          nuance: { type: "string", description: "What the people writing the reports should bear in mind" },
          editor_ids: { type: "array", items: { type: "number" }, description: "Colleagues who may change the cycle" },
          reporter_ids: { type: "array", items: { type: "number" }, description: "Colleagues who contribute to its reports" },
          deadlines: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number", description: "An existing Deadline's ID, to change or remove it" },
                name: { type: "string", description: "e.g. 'Q1 2027 report'" },
                report_template_id: { type: "number" },
                timeframe_from: { type: "string", description: "YYYY-MM-DD, the first day the report covers" },
                timeframe_to: { type: "string", description: "YYYY-MM-DD, on or after timeframe_from" },
                submission_deadline: { type: "string", description: "YYYY-MM-DD, when the report is due" },
                project_ids: { type: "array", items: { type: "number" }, description: "Work to include: projects" },
                album_ids: { type: "array", items: { type: "number" }, description: "Work to include: albums" },
                exclusive_focus_filter_data: { type: "object", description: "Exclusive Focus: the Contact filters the report is limited to" },
                reporting_guidance: { type: "string" },
                nuance: { type: "string" },
                editor_ids: { type: "array", items: { type: "number" } },
                reporter_ids: { type: "array", items: { type: "number" } },
                _destroy: { type: "boolean", description: "true with id removes the Deadline" },
              },
            },
          },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/reporting_cycles/${id}`, body) : post("/reporting_cycles", body)),
    },

    // ── Requirement Sets: a funder's reporting requirements (CP-9404) ───────────
    {
      name: "makerble_list_requirement_sets",
      description:
        "List Requirement Sets: a funder's reporting requirements for a programme, and the metrics that answer " +
        "each. A Requirement Set belongs to one recipient (the funder, e.g. 'Comic Relief') and covers one or " +
        "more albums (programmes, i.e. groups of projects) and/or projects. Each Requirement is one thing the " +
        "funder asks for, e.g. 'KPI 3: number of young people completing the programme', linked to the metrics " +
        "(trackers) that answer it; a Requirement with no metrics is 'Not covered'. Use it before writing a " +
        "report or building a framework, to recall what a funder asked for and which metrics already answer it. " +
        "Two ways to call it: with charity_id (optionally filtered by recipient, project_id or album_id) it " +
        "returns the list envelope {page, page_size, page_count, total_count, data}; with report_id it returns " +
        "the sets that apply to that Report (by its recipient and its projects and albums) as {recipient, " +
        "match, conflicting, requirement_sets}, where match is exact (scoped to exactly the report's work), " +
        "narrowest (the narrowest set containing it), candidates (sets only partly overlapping; ask which " +
        "applies) or none, and conflicting: true means two sets qualify equally, so show both and ask rather " +
        "than picking. Each set has id, name, recipient, source_name, source_url, project_ids, album_ids, " +
        "requirements_count, covered_count and requirements (id, reference, wording, answer_shape, " +
        "answer_format, answer_preset, recommended_source, word_limit, covered, metrics [{type, id, name}]). " +
        "Requires someone who can see Report Templates in the Organisation (charity).",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (charity) ID; required unless report_id is given" },
          report_id: { type: "number", description: "A Report's ID: return the sets that apply to it instead of a list" },
          recipient: { type: "string", description: "Only sets for this recipient (case and surrounding spaces ignored)" },
          project_id: { type: "number", description: "Only sets covering this project, directly or through an album" },
          album_id: { type: "number", description: "Only sets covering this album" },
          page: { type: "number" },
          per_page: { type: "number", description: "Sets per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only sets changed after it" },
        },
      },
      handler: ({ report_id, ...params }) => (report_id ? get(`/reports/${report_id}/requirements`) : get("/requirement_sets", params)),
    },

    {
      name: "makerble_get_requirement_set",
      description:
        "Read one Requirement Set: a funder's reporting requirements for a programme (albums and/or projects), " +
        "in order, each with the metrics (trackers) that answer it, or covered: false when none does yet. Use " +
        "it to see which requirements still need a metric, or to get requirement ids before changing them with " +
        "makerble_save_requirement_set. Returns 404 for a set the user can't see.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Requirement Set ID" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/requirement_sets/${id}`),
    },

    {
      name: "makerble_save_requirement_set",
      description:
        "Create a Requirement Set (a funder's reporting requirements for a programme, and the metrics that " +
        "answer each), change one (pass id), or delete one (id and delete: true). Use it when a funder's grant " +
        "agreement, monitoring form or guidance lists what they want reported, so the requirements are kept " +
        "and can be found again for every report to that funder. Workflow: (1) find the albums or projects the " +
        "funding covers (makerble_list_albums, makerble_list_projects); (2) for each requirement, find a metric " +
        "that answers it (makerble_list_indicators, makerble_list_cohort_trackers, makerble_list_filtered_metrics, " +
        "and so on). For a group of people, e.g. 'young women in work', link a filtered version (FilteredMetric) " +
        "or a Cohort Tracker that already has that filter, not a broader metric. Leave metrics empty when none " +
        "exists yet: the requirement then shows as 'Not covered'. (3) Save. The scope is project_ids and/or " +
        "album_ids (at least one), all the organisation's and ones the user can view; giving either replaces " +
        "the whole scope. requirements, when given, is the full list in order: give an existing requirement's " +
        "id (from makerble_get_requirement_set) to keep and change it, and any left out are removed. metrics on " +
        "a requirement, when given, replaces its links: [{type, id}] with type Change, Indicator, CohortTracker, " +
        "WorkflowTracker, FormulaTracker or FilteredMetric, all the organisation's. answer_shape is one of count, " +
        "sum, average, ratio (e.g. % of target), share_meeting_threshold (share of Contacts meeting a " +
        "condition), change_over_time, breakdown or quote. Returns the saved set; a problem comes back as " +
        "errors, e.g. \"KPI 2: Answer shape is not included in the list\". Creating requires someone who can see " +
        "Report Templates in the Organisation; changing or deleting requires its creator or an Organisation Admin.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Requirement Set to change or delete; leave out to create one" },
          delete: { type: "boolean", description: "true with id deletes the set and its requirements" },
          charity_id: { type: "number", description: "The Organisation (charity) ID, when creating" },
          name: { type: "string", description: "e.g. 'Comic Relief 2027 grant'" },
          recipient: { type: "string", description: "Who the requirements are for, e.g. 'Comic Relief'; reports to this recipient find the set" },
          source_name: { type: "string", description: "The document the requirements came from, e.g. 'Grant agreement'" },
          source_url: { type: "string", description: "Link to the original document (http or https)" },
          reporting_cycle_id: { type: "number", description: "Optional Reporting Cycle these requirements belong to" },
          project_ids: { type: "array", items: { type: "number" } },
          album_ids: { type: "array", items: { type: "number" } },
          requirements: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "number", description: "An existing requirement's ID, to keep and change it" },
                reference: { type: "string", description: "The funder's reference, e.g. 'KPI 3'" },
                wording: { type: "string", description: "The funder's own words" },
                answer_shape: { type: "string", enum: ["count", "sum", "average", "ratio", "share_meeting_threshold", "change_over_time", "breakdown", "quote"] },
                answer_format: { type: "string", enum: ["narrative", "number", "table", "makerble_data"] },
                answer_preset: { type: "string", enum: ["target_vs_actual", "key_figures", "contact_breakdown", "distance_travelled", "sessions_and_attendance"], description: "What to show from the organisation's own data, for makerble_data" },
                recommended_source: {
                  type: "object",
                  description:
                    "Where the answer comes from: kind is preset (figures filled from the organisation's own data), tracker (an existing tracker in a data " +
                    "block), new_tracker (a tracker still to be made), tool (a ReportMaker read tool) or stories (worked out from " +
                    "Stories, the last resort), e.g. {kind: 'tracker', key: 'CohortTracker', label: \"From the Cohort Tracker 'Attending 80% or more'\"}",
                },
                word_limit: { type: "number", description: "The funder's word limit, if any" },
                metrics: {
                  type: "array",
                  items: { type: "object", properties: { type: { type: "string" }, id: { type: "number" } }, required: ["type", "id"] },
                },
              },
              required: ["wording"],
            },
          },
        },
      },
      handler: ({ id, delete: remove, ...body }) => {
        if (id && remove) return del(`/requirement_sets/${id}`);
        return id ? patch(`/requirement_sets/${id}`, body) : post("/requirement_sets", body);
      },
    },

    // ── Reports: list, read, create and have ReportMaker write them (CP-8558) ───
    {
      name: "makerble_list_reports",
      description:
        "List Reports: the reports an Organisation writes for a funder, trustees or a commissioner, as Manage Reports " +
        "shows them. A Report is made from a Report Template (its questions) and may belong to a Reporting Cycle (a " +
        "series of reports owed to one recipient) and to one of its Deadlines. Use it to find a Report's id, or to check " +
        "whether one already exists before creating it. An Organisation Admin sees every Report of the Organisation; " +
        "anyone else sees only the Reports they are an Editor or Reporter of. Returns the list envelope {page, page_size, " +
        "page_count, total_count, data}; each Report has id, charity_id, name, recipient, writer ('self': people write it; " +
        "'report_maker': Makerble ReportMaker writes the first draft), state {id, name} (e.g. To Do, In Progress), " +
        "report_template, reporting_cycle and deadline (each {id, name}, the last two null when there is none), " +
        "timeframe_from, timeframe_to, submission_deadline, editor_ids, reporter_ids, created_at and updated_at. Use " +
        "makerble_get_report for the answers.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (charity) ID; leave out for every Organisation the user belongs to" },
          reporting_cycle_id: { type: "number", description: "Only the Reports of this Reporting Cycle" },
          q: { type: "string", description: "Words in the name or the recipient" },
          page: { type: "number" },
          per_page: { type: "number", description: "Reports per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only Reports that changed after it, or whose answers did" },
        },
      },
      handler: (p) => get("/reports", p),
    },

    {
      name: "makerble_get_report",
      description:
        "Read one Report with every answer. Besides what makerble_list_reports gives, it has reporting_guidance, nuance, " +
        "projects and albums (the work it covers), exclusive_focus_filter_data (the Contact filters it is limited to), " +
        "editors and reporters ({id, name}), report_maker and answers. answers has one entry per question of the Report " +
        "Template, in order, with the fields makerble_list_report_answers describes, plus source_story_ids (the stories " +
        "ReportMaker drew on; read one with makerble_get_story) and chart_image_urls (links that work for an hour; read the " +
        "Report again for new ones). report_maker says how far ReportMaker has got: writing, stalled (no progress for 30 " +
        "minutes; start it again), in_progress, written and failed (numbers of answers). While writing is true, wait a " +
        "minute and call this again. data_gaps lists what ReportMaker couldn't find in the data: tell the user. " +
        "Returns 404 for a Report the user can't see.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Report ID, from makerble_list_reports" } },
        required: ["id"],
      },
      handler: ({ id }) => get(`/reports/${id}`),
    },

    {
      name: "makerble_create_report",
      description:
        "Create a Report, as the Create a Report page does, from a Report Template (report_template_id, from " +
        "makerble_list_report_templates) or from a Deadline of a Reporting Cycle (deadline_id, from " +
        "makerble_get_reporting_cycle). A Deadline's name, template, timeframe, projects, albums, guidance and people are " +
        "copied, and anything else you send replaces what was copied. Without a Deadline, give a name, a " +
        "report_template_id, the timeframe, and the projects or albums it covers. writer 'report_maker' has Makerble " +
        "ReportMaker, the AI report writer, start on the first draft straight away; 'self' (the default) leaves every answer " +
        "for people, or you with makerble_update_report_answer, to write.\n\n" +
        "Workflow for a report written by ReportMaker: 1. makerble_list_reports, to check it doesn't exist yet. 2. This " +
        "tool with writer 'report_maker' (or, for a Report that exists, makerble_write_report_with_reportmaker). 3. " +
        "makerble_get_report about once a minute until report_maker.writing is false; each answer's ai_status is then " +
        "'written' or 'failed'. A question that only shows figures (makerble_data) has nothing to write and stays " +
        "'not_requested'. 4. Go through the answers and data_gaps with the user, and use makerble_rewrite_report_answer for " +
        "any to improve. ReportMaker is AI and can make mistakes, so ask the user to check it before it is submitted.\n\n" +
        "Every id must belong to the Organisation. Requires an Organisation Admin; otherwise 404. Returns the Report as " +
        "makerble_get_report does; a problem comes back as errors.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (charity) ID" },
          deadline_id: { type: "number", description: "A Reporting Cycle's Deadline to copy the details from" },
          report_template_id: { type: "number", description: "The Report Template; needed unless the Deadline has one" },
          name: { type: "string", description: "e.g. 'Q1 2027 report'; needed without a Deadline" },
          writer: { type: "string", enum: ["self", "report_maker"], description: "Who writes the first draft (default self)" },
          recipient: { type: "string", description: "Who it is for, e.g. 'Comic Relief'. Left out: the Reporting Cycle's" },
          reporting_cycle_id: { type: "number", description: "The Reporting Cycle it belongs to; not needed with a Deadline" },
          timeframe_from: { type: "string", description: "YYYY-MM-DD, the first day it covers" },
          timeframe_to: { type: "string", description: "YYYY-MM-DD, on or after timeframe_from" },
          submission_deadline: { type: "string", description: "YYYY-MM-DD, when it is due" },
          project_ids: { type: "array", items: { type: "number" }, description: "Work to include: projects" },
          album_ids: { type: "array", items: { type: "number" }, description: "Work to include: albums (groups of projects)" },
          reporting_guidance: { type: "string", description: "What the recipient asks the report to cover" },
          nuance: { type: "string", description: "What the writer should bear in mind" },
          editor_ids: { type: "array", items: { type: "number" }, description: "Colleagues (user ids) who may change the Report and start ReportMaker" },
          reporter_ids: { type: "array", items: { type: "number" }, description: "Colleagues (user ids) who may write its answers" },
          exclusive_focus_filter_data: { type: "object", description: "Exclusive Focus: the Contact filters the Report is limited to" },
        },
        required: ["charity_id"],
      },
      handler: (body) => post("/reports", body),
    },

    {
      name: "makerble_write_report_with_reportmaker",
      description:
        "Have Makerble ReportMaker, the AI report writer, write every answer of a Report that already exists. It writes " +
        "from the Organisation's own data in the background, a few minutes for a whole Report. Answers already there, " +
        "including ones people wrote or edited, are replaced, so ask the user first if any are filled in; to redo one " +
        "answer use makerble_rewrite_report_answer. Then call makerble_get_report about once a minute until " +
        "report_maker.writing is false. When report_maker.stalled is true, this carries on with the answers still waiting. " +
        "Requires an Organisation Admin or an Editor of the Report; a Reporter gets 403. Returns the Report; 422 when " +
        "ReportMaker is still writing it.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "number", description: "The Report ID" } },
        required: ["id"],
      },
      handler: ({ id }) => post(`/reports/${id}/report_maker`, {}),
    },

    {
      name: "makerble_rewrite_report_answer",
      description:
        "Have Makerble ReportMaker write one answer of a Report again, leaving the others alone. With a brief it writes " +
        "from that (Rewrite); without one it uses its last brief again (Try Again). The brief replaces the last one " +
        "rather than adding to it, so read the last with makerble_list_report_answer_runs, change what the user wants " +
        "changed and send the whole of it. The current answer is replaced once the new one is written: call " +
        "makerble_get_report_answer until ai_status is 'written' or 'failed'. Requires an Editor or Reporter of the " +
        "Report, or an Organisation Admin. Returns the answer, queued; 422 when it is already being written, hasn't been " +
        "written yet (use makerble_write_report_with_reportmaker) or the brief is over 20,000 characters.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number", description: "The Report ID" },
          question_id: { type: "number", description: "The answer's question_id, from makerble_get_report" },
          brief: { type: "string", description: "The whole prompt to write from, up to 20,000 characters. Leave out to try again" },
        },
        required: ["report_id", "question_id"],
      },
      handler: ({ report_id, question_id, ...body }) => post(`/reports/${report_id}/contents/${question_id}/rewrite`, body),
    },

    {
      name: "makerble_list_report_answer_runs",
      description:
        "List each time ReportMaker has written one answer of a Report, oldest first (Refine the Prompt on Write the " +
        "Content). Use it to read the last brief before makerble_rewrite_report_answer, or to see why an answer failed. " +
        "Returns the list envelope; each run has id, trigger ('initial' or 'rewrite'), status (running, succeeded or " +
        "failed), brief, triggered_by {id, name}, model_used, created_at, started_at and finished_at. For an Organisation " +
        "Admin or an Editor of the Report it also has output (what ReportMaker returned, before anyone edited it), " +
        "error_message, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens and cost.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number", description: "The Report ID" },
          question_id: { type: "number", description: "The answer's question_id, from makerble_get_report" },
          page: { type: "number" },
          per_page: { type: "number", description: "Runs per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601; only runs that changed after it" },
        },
        required: ["report_id", "question_id"],
      },
      handler: ({ report_id, question_id, ...params }) => get(`/reports/${report_id}/contents/${question_id}/agent_runs`, params),
    },

    {
      name: "makerble_list_report_answers",
      description:
        "List a Report's answers (Report Contents), one per question of its Report Template, answered or not, " +
        "in the template's order. Use it to see what has been written and what is still empty. Each answer has " +
        "question_id, question_title, expected_output_types, output_settings, narrative_content (HTML), " +
        "number_content, word_count, words_over_limit (null when within the word limit), table_columns, " +
        "table_rows, table_changed_in_template, ai_status (whether Makerble ReportMaker is writing it) and " +
        "data_gaps, sources (what this Report's answer is written from; empty when ReportMaker chooses), " +
        "sources_changed_at (when they were changed for this Report) and commentary_outdated (the Narrative was " +
        "written against older data or other sources). A question whose answer comes from the organisation's own data (makerble_data) also has data_status (empty, queued, filling, filled " +
        "or failed), data_block (its frozen figures: columns, rows, notes, missing_metrics and chart, or error), " +
        "data_taken_at, data_scope, data_scope_changed (the Report's timeframe, projects or focus changed since " +
        "the figures were taken), data_settings (this Report's own metrics) and written_against_data_at (the " +
        "figures the Narrative was written against). Quote a block's figures exactly; don't work them out " +
        "again. Returns the list envelope. Returns 404 for a Report the user can't see.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number", description: "The Report ID, from makerble_list_reports" },
          page: { type: "number" },
          per_page: { type: "number", description: "Answers per page (default 10, max 200)" },
        },
        required: ["report_id"],
      },
      handler: ({ report_id, ...params }) => get(`/reports/${report_id}/contents`, params),
    },

    {
      name: "makerble_get_report_answer",
      description:
        "Read a Report's answer to one question (a Report Content), with the same fields as " +
        "makerble_list_report_answers. For a Custom Table, data_block has its columns and total_contacts; read the " +
        "rows with makerble_list_report_table_rows.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number" },
          question_id: { type: "number", description: "The Report Template question's ID" },
        },
        required: ["report_id", "question_id"],
      },
      handler: ({ report_id, question_id }) => get(`/reports/${report_id}/contents/${question_id}`),
    },

    {
      name: "makerble_update_report_answer",
      description:
        "Write a Report's answer to one question (a Report Content), as Write the Content does: " +
        "narrative_content (HTML, e.g. '<div>We supported 40 families.</div>'), number_content, and for a " +
        "question expecting a table, table_rows: one array of cells per row, in the order of the template's " +
        "columns. table_rows replaces the whole table. Cells beyond the columns are dropped, empty rows are " +
        "dropped, a cell in a Number column must be a number, and with fixed rows the first cell of each row is " +
        "the template's label whatever you send. Follow a narrative's writing_style, and its example_answer for style only, never its facts. Keep a narrative within its word_limit: words_over_limit in " +
        "the reply says how far over it is. show_contact_names shows or hides the Contacts' names in the Custom Table " +
        "this Report shows, straight away and for this Report only, on screen, in exports and in the API. Workflow: makerble_get_report_template (or " +
        "makerble_list_report_answers) to see each question's columns and limits, then this tool per question. " +
        "Requires a Report Editor, a Report Reporter or an Organisation Admin.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number" },
          question_id: { type: "number", description: "The Report Template question's ID" },
          narrative_content: { type: "string" },
          number_content: { type: "number" },
          show_contact_names: { type: "boolean", description: "Only for a question that shows a Custom Table" },
          table_rows: { type: "array", items: { type: "array", items: { type: ["string", "number", "null"] } } },
        },
        required: ["report_id", "question_id"],
      },
      handler: ({ report_id, question_id, ...body }) => patch(`/reports/${report_id}/contents/${question_id}`, body),
    },

    // ── Report figures filled from the organisation's data (CP-9391, CP-9640) ──
    {
      name: "makerble_list_report_data_presets",
      description:
        "List what a Report Template question (makerble_data) can show from the organisation's own data, by source. " +
        "Metrics: Key figures (Totals on the form), Target vs actual (Against target) and Distance travelled " +
        "(Change over time: improved, same, worse on a Choice metric). Contacts: Contact breakdown (Breakdown by " +
        "a field: age band or a Dropdown). Events: Sessions and attendance. Custom Table: one row per Contact, with no answer shapes " +
        "because it lists people rather than giving a figure. Each preset has its settings, the displays it allows, an " +
        "'answers questions like' description, and answer_shapes from the shared list (count, sum, average, " +
        "ratio, share_meeting_threshold, change_over_time, breakdown, quote). Use the answer shapes to match a " +
        "funder's requirement to a preset, then the description to choose between presets that match, before " +
        "makerble_save_report_template. Returns the list envelope plus answer_shapes, the full shape list.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/report_data_presets"),
    },

    {
      name: "makerble_refresh_report_data",
      description:
        "Fill or refresh the figures an answer takes from the organisation's own data (Fill from data / Refresh from data on Write the " +
        "Content). The figures are taken in the background from the Report's timeframe, projects and albums, and " +
        "Exclusive Focus, and stay frozen until refreshed again, so ask before refreshing a Report that may " +
        "already have been sent. Answers 202 with the answer in data_status queued; read it again with " +
        "makerble_get_report_answer until data_status is filled (or failed, with data_block.error). Pass metrics " +
        "('Type:id') to choose this Report's own metrics when its template names metrics the organisation " +
        "doesn't have (data_block.missing_metrics); the template is left as it is. Requires a Report Editor, a " +
        "Report Reporter or an Organisation Admin.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number" },
          question_id: { type: "number", description: "The Report Template question whose answer comes from the organisation's own data (makerble_data)" },
          metrics: { type: "array", items: { type: "string" }, description: "Optional: this Report's own metrics, e.g. ['Change:12']" },
        },
        required: ["report_id", "question_id"],
      },
      handler: ({ report_id, question_id, ...body }) => post(`/reports/${report_id}/contents/${question_id}/refresh_data`, body),
    },

    // ── What a Report answer is written from (CP-9642) ───────────────────────
    {
      name: "makerble_search_report_sources",
      description:
        "Search for what a report question can be answered from in Makerble: the organisation's metrics (trackers), " +
        "Survey questions and Bio form fields. Use it before setting sources with makerble_save_report_template (for " +
        "every Report made from the template) or makerble_change_report_answer_sources (for one Report). Give " +
        "charity_id for a template, or report_id for a Report you can edit. Returns the list envelope {page, " +
        "page_size, page_count, total_count, data}; each source has type (Change, Indicator, CohortTracker, " +
        "WorkflowTracker, FormulaTracker, FilteredMetric, SurveyQuestion or BioField), id, name and detail (what it " +
        "is, e.g. 'Numerical tracker' or 'Exit survey'). Fields hidden from the user are left out. Returns 404 " +
        "for an organisation or Report the user can't use.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (charity) ID, unless report_id is given" },
          report_id: { type: "number", description: "A Report ID, to search on behalf of its organisation" },
          query: { type: "string", description: "Part of the source's name; leave out to list them all" },
          page: { type: "number" },
          per_page: { type: "number", description: "Sources per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/report_sources", p),
    },

    {
      name: "makerble_change_report_answer_sources",
      description:
        "Change what one Report's answer to a question is written from (Change sources on Write the Content). It " +
        "changes this Report only: its Report Template and other Reports stay as they are. Send only what should " +
        "change. sources replaces the list ReportMaker writes from; [] lets ReportMaker choose again, unless the " +
        "template's question needs at least one. For a question that shows figures (makerble_data), send metrics " +
        "(Totals, Against target), breakdown_by and second_breakdown_by (Breakdown by a field) or tracker_id " +
        "(Change over time), or custom_table for a Custom Table. Changing those fills the figures again in the background: read the answer with " +
        "makerble_get_report_answer until data_status is filled. An existing Narrative is kept and marked " +
        "commentary_outdated, so offer to rewrite it. Use it when a template copied from another organisation names " +
        "sources this one doesn't have. Find sources with makerble_search_report_sources. Returns the answer; a " +
        "source of another organisation, or one the user can't see, comes back in errors. Requires a Report " +
        "Editor, a Report Reporter or an Organisation Admin.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number" },
          question_id: { type: "number", description: "The Report Template question's ID" },
          sources: {
            type: "array",
            description: "'Type:id' or {type, id}, e.g. ['SurveyQuestion:31']",
            items: { anyOf: [{ type: "string" }, { type: "object", properties: { type: { type: "string" }, id: { type: "number" } } }] },
          },
          metrics: { type: "array", items: { type: "string" }, description: "The metrics whose figures are shown, e.g. ['Change:12']" },
          breakdown_by: { type: "string", description: "'age_band' or a Bio form Dropdown field's ID" },
          second_breakdown_by: { type: "string", description: "A second field to split by; an empty string removes it" },
          tracker_id: { type: "number", description: "A Choice metric (Indicator) with a success direction" },
          custom_table: { type: "number", description: "The ID of another Custom Table, from makerble_list_custom_tables" },
        },
        required: ["report_id", "question_id"],
      },
      handler: ({ report_id, question_id, ...body }) => patch(`/reports/${report_id}/contents/${question_id}/sources`, body),
    },

    // ── The rows of a Custom Table shown in a Report (CP-9643) ────────────────
    {
      name: "makerble_list_report_table_rows",
      description:
        "Read the rows of the Custom Table that a Report shows (one row per Contact, or beneficiary), a page at a time, " +
        "as they were when the Report's data was taken. Use it for a question whose data_block has preset " +
        "custom_table; for a Custom Table's current values use makerble_get_custom_table instead. Returns {page, page_size, " +
        "page_count, total_count, headers, data}: each row has contact_id and values, in the order of headers. " +
        "total_count is every Contact in the table, so read all the pages before stating a total or an average. " +
        "Columns showing Contacts' names are left out when the Report hides them. Empty until the data has been " +
        "taken (makerble_refresh_report_data). The rows are personal data: only repeat what the user needs. " +
        "Requires someone who can read the Report.",
      inputSchema: {
        type: "object",
        properties: {
          report_id: { type: "number" },
          question_id: { type: "number", description: "The Report Template question that shows the Custom Table" },
          page: { type: "number" },
          per_page: { type: "number", description: "Rows per page (default 10, max 200)" },
        },
        required: ["report_id", "question_id"],
      },
      handler: ({ report_id, question_id, ...params }) => get(`/reports/${report_id}/contents/${question_id}/rows`, params),
    },

    // ── Explore Dropdowns (CP-8870) ───────────────────────────────────────────
    {
      name: "makerble_explore_dropdowns",
      description:
        "Find a ready-made Dropdown (an answer-choice list, Ratio Set) in the Makerble ImpactStore: the scales " +
        "and category lists other organisations and Makerble have shared, as the Explore Dropdowns page lists " +
        "them. Use it before creating a list of answer choices, so the user's data lines up with other " +
        "organisations', e.g. 'a 5-point agreement scale' or 'standard ethnicity categories'. Filter by " +
        "designed_for (surveys_and_trackers, or forms: bio, event and project forms), choices, the number of " +
        "answer choices (up_to_10, 11_to_100, over_100) and theme (scales, demographics). Several options in one " +
        "filter match any of them; different filters must all match. Returns a page of Dropdowns, each with id, " +
        "title, choice_count, designed_for, themes, shared_by, used_in_count (how many surveys, trackers and forms " +
        "use it) and yours, plus facets: each filter option with how many Dropdowns it would return. Then call " +
        "makerble_get_explore_dropdown to read its answer choices. The user copies one into their organisation " +
        "in Makerble with Add to organisation on Explore Dropdowns.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the Dropdown's title or any answer choice, e.g. 'ethnicity'" },
          designed_for: { type: "array", items: { type: "string", enum: ["surveys_and_trackers", "forms"] } },
          choices: { type: "array", items: { type: "string", enum: ["up_to_10", "11_to_100", "over_100"] }, description: "Number of answer choices" },
          theme: { type: "array", items: { type: "string", enum: ["scales", "demographics"] } },
          chip: { type: "string", enum: ["Scales", "Demographics", "Equality monitoring"], description: "One of the page's Popular chips" },
          sort: { type: "string", enum: ["added", "new", "az"], description: "added (used in the most surveys, trackers and forms first, the default), new or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Dropdowns per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/dropdowns", p),
    },

    {
      name: "makerble_get_explore_dropdown",
      description:
        "Read one ImpactStore Dropdown (Ratio Set) from makerble_explore_dropdowns: the same fields plus every " +
        "answer choice, in order. Use it to check the choices suit the user's survey, tracker or form before " +
        "suggesting it. Returns 404 for a Dropdown that isn't shared to the ImpactStore and approved.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Dropdown's id from makerble_explore_dropdowns" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/explore/dropdowns/${id}`),
    },

    // ── Explore Forms (CP-8871) ───────────────────────────────────────────────
    {
      name: "makerble_explore_forms",
      description:
        "Find a ready-made form in the Makerble ImpactStore: the Contact Forms (bio forms, Beneficiary " +
        "Categories), Case Forms, Custom Forms for Contacts (both Custom Field Categories), Event Forms (Event " +
        "Categories) and Project Forms (Project Categories) other organisations and Makerble have published and " +
        "Makerble has approved, as the Explore Forms page lists them. Use it before building a form from scratch, " +
        "e.g. 'a referral form' or 'an equality monitoring form'. Filter by type (contact_form, case_form, " +
        "custom_contact_form, event_form, project_form), theme (referral_and_intake, equality_monitoring, " +
        "safeguarding, events, project_information), fields, the number of fields (up_to_10, 11_to_25, over_25), " +
        "and includes (consent: a consent question; standard_dropdowns: dropdowns from the ImpactStore; address: " +
        "an address or postcode field). Several options in one filter match any of them; different filters must " +
        "all match. Returns a page of forms, each with id (a key such as 'case-5', naming its type and number), " +
        "name, type, field_count, uses_standard_dropdowns, themes, shared_by, used_by_count (how many " +
        "organisations use it), yours and public_url (Contact Forms and Case Forms only), plus facets: each filter " +
        "option with how many forms it would return. Then call makerble_get_explore_form to read its fields. The " +
        "user adds one to their organisation in Makerble with Add to organisation on Explore Forms.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the form's name (or a Contact Form's description), e.g. 'referral'" },
          type: { type: "array", items: { type: "string", enum: ["contact_form", "case_form", "custom_contact_form", "event_form", "project_form"] }, description: "Type of form" },
          theme: { type: "array", items: { type: "string", enum: ["referral_and_intake", "equality_monitoring", "safeguarding", "events", "project_information"] } },
          fields: { type: "array", items: { type: "string", enum: ["up_to_10", "11_to_25", "over_25"] }, description: "Number of fields" },
          includes: { type: "array", items: { type: "string", enum: ["consent", "standard_dropdowns", "address"] }, description: "What the form includes" },
          chip: { type: "string", enum: ["Referral", "Equality monitoring", "Safeguarding", "Registration"], description: "One of the page's Popular chips" },
          sort: { type: "string", enum: ["added", "new", "az"], description: "added (used by the most organisations first, the default), new or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Forms per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/forms", p),
    },

    {
      name: "makerble_get_explore_form",
      description:
        "Read one ImpactStore form from makerble_explore_forms: the same fields plus the name of every field it " +
        "asks, in order (built-in fields and section headings are left out). Use it to check a form suits the " +
        "user before suggesting it. Returns 404 for a form that isn't published to the ImpactStore and approved.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "The form's id from makerble_explore_forms, e.g. 'case-5'" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/explore/forms/${encodeURIComponent(id)}`),
    },

    // ── Checklist Templates (CP-8908) ─────────────────────────────────────────
    // A Checklist Template is a ready-made Checklist without an organisation's own content. Each step
    // carries a hint for what counts as done, matched to the using organisation's content when it is used.
    {
      name: "makerble_explore_checklist_templates",
      description:
        "Find a ready-made Checklist Template in the Makerble ImpactStore, as the Explore Checklist Templates page " +
        "lists them. A Checklist Template is a ready-made Checklist (a participant journey: the steps every Contact " +
        "should go through, e.g. referral, safeguarding checks, enrolment, moving on to alumni) without an " +
        "organisation's own content. Each step carries a hint for what counts as done, such as 'a baseline wellbeing " +
        "survey', which is matched to the user's own Surveys, forms, roles and statuses when they use it. Filter by " +
        "designed_for (young_people, adults, families, volunteers, everyone), journey_part (referral, enrolment, " +
        "safeguarding, exit_and_alumni), shape (with_stages, without_stages) and shared_by (makerble, others). " +
        "Several options in one filter match any of them; different filters must all match. Returns a page of " +
        "templates, each with id, name, description, steps_count, stages_count, designed_for, journey_part, " +
        "shared_by, used_by (how many organisations have made a Checklist from it), published_at and yours (it " +
        "belongs to one of the user's organisations), plus facets. Then call makerble_get_explore_checklist_template " +
        "to see its steps and hints, and makerble_use_checklist_template to set it up for the user.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the template's name, description, or its steps' titles and hints, e.g. 'safeguarding'" },
          designed_for: { type: "array", items: { type: "string", enum: ["young_people", "adults", "families", "volunteers", "everyone"] } },
          journey_part: { type: "array", items: { type: "string", enum: ["referral", "enrolment", "safeguarding", "exit_and_alumni"] }, description: "Part of the journey" },
          shape: { type: "array", items: { type: "string", enum: ["with_stages", "without_stages"] } },
          shared_by: { type: "array", items: { type: "string", enum: ["makerble", "others"] } },
          chip: { type: "string", enum: ["Referral", "Safeguarding", "Enrolment", "Volunteers", "Bursary"], description: "One of the page's Popular chips" },
          sort: { type: "string", enum: ["used", "new", "az", "steps"], description: "used (most used first, the default), new, az or steps (fewest steps first)" },
          page: { type: "number" },
          per_page: { type: "number", description: "Templates per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/checklist_templates", p),
    },

    {
      name: "makerble_get_explore_checklist_template",
      description:
        "Read one ImpactStore Checklist Template from makerble_explore_checklist_templates, as its preview shows it: " +
        "the same fields plus its stages (name, icon) and steps (title, action type, and the hint for what counts as " +
        "done, where the step needs one). Use it to check a template suits the user before suggesting it. Returns 404 " +
        "for a template that isn't shared to the ImpactStore and approved.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The template's id from makerble_explore_checklist_templates" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/explore/checklist_templates/${id}`),
    },

    {
      name: "makerble_list_checklist_templates",
      description:
        "List the user's organisations' own Checklist Templates (My Checklist Templates, the Templates tab of Manage " +
        "Checklists), shared or not. A Checklist Template is a ready-made Checklist without the organisation's own " +
        "content; each step carries a hint for what counts as done. Returns each template's id, name, designed_for, " +
        "journey_part, sharing (organisation: only the organisation can use it; waiting_for_approval: published to " +
        "the ImpactStore and waiting for Makerble to approve it; published: listed in the ImpactStore), " +
        "saved_from_checklist, steps_count, stages_count, hints_needed and hints_set, used_by_checklists and " +
        "used_by_organisations. Pass charity_id to list one organisation's.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "One of the user's organisations" },
          page: { type: "number" },
          per_page: { type: "number", description: "Templates per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "Only templates changed after this ISO 8601 time" },
        },
      },
      handler: (p) => get("/checklist_templates", p),
    },

    {
      name: "makerble_save_checklist_template",
      description:
        "Save one of the organisation's Checklists as a Checklist Template, or change a saved template's name, " +
        "Designed for, part of the journey and hints, publish it to the Makerble ImpactStore or stop sharing it. " +
        "Only Organisation Admins can. To save a Checklist, pass checklist_id (from makerble_list_checklists). To " +
        "change a template, pass id (from makerble_list_checklist_templates). hints maps step ids to a short hint " +
        "for what counts as done: on saving, the Checklist's step (action) ids; on changing, the template's step " +
        "ids (from the template's steps). Write each hint in plain front-end words another organisation would " +
        "recognise, such as 'a baseline wellbeing survey' or 'a caregiver relationship', never a model or " +
        "database name. Steps left out of hints start from the names of what the Checklist counted. Named " +
        "colleagues and Teams responsible for a step are saved as nobody in particular. share: 'organisation' " +
        "keeps it to the organisation (or stops sharing it), 'impact_store' publishes it: it then waits for " +
        "Makerble's approval before other organisations can see it, and it needs a hint on every step that needs " +
        "one (otherwise the response is 422 with errors and missing_hint_step_ids). " +
        "In a Toolkit (Collection) that holds this template, a survey, form or story label step can also count one " +
        "of the Toolkit's own Surveys (Story Categories), Contact Forms (Beneficiary Categories) or story Labels as " +
        "done, so installing the Toolkit sets that step up with no mapping. To choose them, change the template " +
        "with toolkit_id and toolkit_items: template step id -> \"<type>:<id>\" (e.g. \"StoryCategory:12\", " +
        "\"BeneficiaryCategory:5\", \"Label:7\"), or \"\" to go back to the hint alone. Use the Toolkit's items " +
        "from makerble_get_toolkit and the steps' toolkit_item_kind (StoryCategory, BeneficiaryCategory or Label; " +
        "null for a step that can't point at one). Keep each step's hint too: it is used when the item isn't " +
        "installed. Needs a user who can edit both the Toolkit and the template. Returns the template with its " +
        "stages and steps, each step with its toolkit_item ({type, id, name} or null).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "A saved template to change" },
          checklist_id: { type: "number", description: "A Checklist to save as a new template" },
          name: { type: "string" },
          description: { type: "string" },
          designed_for: { type: "string", enum: ["young_people", "adults", "families", "volunteers", "everyone"] },
          journey_part: { type: "string", enum: ["referral", "enrolment", "safeguarding", "exit_and_alumni"], description: "Part of the journey" },
          hints: { type: "object", additionalProperties: { type: "string" }, description: "Step id → hint" },
          share: { type: "string", enum: ["organisation", "impact_store"], description: "Who can use it" },
          toolkit_id: { type: "number", description: "When changing a template: the Toolkit whose own items toolkit_items picks from" },
          toolkit_items: {
            type: "object",
            additionalProperties: { type: "string" },
            description: "Template step id -> \"<type>:<id>\" of one of the Toolkit's items, or \"\" for the hint alone (needs toolkit_id)",
          },
        },
      },
      handler: ({ id, ...body }) => {
        if (body.toolkit_items && !(id && body.toolkit_id)) {
          throw new McpError(ErrorCode.InvalidParams, "toolkit_items needs id (the template) and toolkit_id (the Toolkit).");
        }
        if (id) return patch(`/checklist_templates/${id}`, body);
        if (!body.checklist_id) {
          throw new McpError(ErrorCode.InvalidParams, "Pass checklist_id to save a Checklist as a template, or id to change one.");
        }
        return post("/checklist_templates", body);
      },
    },

    {
      name: "makerble_use_checklist_template",
      description:
        "Set up a Checklist from a Checklist Template, from the ImpactStore (makerble_explore_checklist_templates) or " +
        "the organisation's own (makerble_list_checklist_templates). It takes two calls. First call it WITHOUT " +
        "mapping: it returns, for each step, the hint, the organisation's options (each with an id and name), the " +
        "suggested match, what the original Checklist used (for the organisation's own template), whether a new one " +
        "can be created, and the default choice (suggested, original, leave or none). Show the person this mapping " +
        "and ask them to confirm or change each step. Then call it WITH mapping to create the Checklist: one entry " +
        "per step, { step_id, item_id } with an option id (or 'original'), { step_id, create: '<name>' } to create a " +
        "new role, specialist need, group or story label, or { step_id, leave: true } to set it up later. Steps left " +
        "out take their default. Never choose 'Any' for a step on the person's behalf, and when nothing fits, leave " +
        "the step for later rather than guess: it shows as Needs setting up and doesn't tick off until someone " +
        "chooses what counts. charity_id picks which of the user's organisations it is for. Returns the new " +
        "Checklist and the steps that still need setting up.\n" +
        "Installing a Toolkit (Collection) that holds checklists: first install the Toolkit (Explore Toolkits, or " +
        "makerble_set_up_area_of_work), then call this for each of the Toolkit's checklist_templates " +
        "(makerble_get_toolkit) with toolkit_id. Steps that point at the Toolkit's own Surveys, Contact Forms and " +
        "story Labels then default to 'toolkit', the copies the install added (shown as Installed with this " +
        "Toolkit, with the item's name under toolkit); keep item_id 'toolkit' for them. A step whose Toolkit item " +
        "wasn't installed falls back to its hint and is mapped as usual. Any template in a Toolkit the user can see " +
        "can be used this way, even one that isn't published to the ImpactStore.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The template's id" },
          charity_id: { type: "number", description: "The organisation using it (default: the template's own, else the user's first)" },
          toolkit_id: { type: "number", description: "When installing a Toolkit: the Toolkit holding this template" },
          name: { type: "string", description: "The new Checklist's name (default: the template's)" },
          mapping: {
            type: "array",
            description: "Omit to get the suggested mapping; give it to create the Checklist",
            items: {
              type: "object",
              properties: {
                step_id: { type: "number" },
                item_id: { type: "string", description: "An option id from the mapping, 'original', or 'toolkit' (with toolkit_id)" },
                create: { type: "string", description: "Name of a new role, specialist need, group or story label" },
                leave: { type: "boolean", description: "Set this step up later" },
              },
              required: ["step_id"],
            },
          },
        },
        required: ["id"],
      },
      handler: ({ id, charity_id, toolkit_id, name, mapping }) => {
        if (!mapping) {
          const params = Object.fromEntries(Object.entries({ charity_id, toolkit_id }).filter(([, value]) => value));
          return get(`/checklist_templates/${id}/mapping`, Object.keys(params).length ? params : null);
        }
        return post(`/checklist_templates/${id}/use`, { charity_id, toolkit_id, name, mapping });
      },
    },

    // ── Explore Impact Frameworks (CP-8870) ───────────────────────────────────
    {
      name: "makerble_explore_impact_frameworks",
      description:
        "Find a ready-made Impact Framework (Template) in the Makerble ImpactStore: sets of outcomes and progress " +
        "trackers across the stages of change, shared for everyone by Makerble and other organisations, as the " +
        "Explore Impact Frameworks page lists them. Use it when the user wants to decide what to measure, e.g. " +
        "'outcomes for a youth employability programme' or 'the SDG 4 framework'. Filter by theme, by set (a " +
        "platform-wide Framework Set's id from the facets, such as the UN Sustainable Development Goals, or 'none' " +
        "for frameworks in no set) and by size, the number of outcomes (up_to_5, 6_to_10, over_10). Several " +
        "options in one filter match any of them; different filters must all match. Returns a page of Impact " +
        "Frameworks, each with id, name, description, themes, framework_sets (with each set's short code, e.g. " +
        "'SDG 4'), outcome_count, progress_tracker_count, shared_by, libraries_count (how many organisations use " +
        "it on a project) and yours, plus facets: each filter option with how many it would return. Then call " +
        "makerble_get_explore_impact_framework to read its outcomes before suggesting it. The user adds one to " +
        "projects in Makerble with Add to projects on Explore Impact Frameworks.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the Impact Framework's name or description, e.g. 'inclusion'" },
          theme: { type: "array", items: { type: "string", enum: ["mental_health_and_wellbeing", "children_and_young_people", "employment_and_skills", "community_and_culture", "health", "organisational", "global_goals", "inclusion", "education_and_training", "leadership"] } },
          set: { type: "array", items: { type: "string" }, description: "Framework Set ids from the facets, or 'none'" },
          size: { type: "array", items: { type: "string", enum: ["up_to_5", "6_to_10", "over_10"] }, description: "Number of outcomes" },
          chip: { type: "string", enum: ["SDGs", "Inclusion", "Employment", "Wellbeing"], description: "One of the page's Popular chips" },
          sort: { type: "string", enum: ["added", "new", "az"], description: "added (on the most organisations' projects first, the default), new or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Impact Frameworks per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/impact_frameworks", p),
    },

    {
      name: "makerble_get_explore_impact_framework",
      description:
        "Preview one ImpactStore Impact Framework (Template) from makerble_explore_impact_frameworks, as its " +
        "Preview panel shows it: the same fields plus stages, each stage of change (Activities, Engagement, " +
        "Ability, Behaviour or Effect) with the outcomes and progress trackers in it. Use it to check the " +
        "framework measures what the user's programme sets out to change before suggesting it. Returns 404 " +
        "for an Impact Framework that isn't public and approved.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Impact Framework's id from makerble_explore_impact_frameworks" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/explore/impact_frameworks/${id}`),
    },

    // ── Explore Ideas (CP-8870) ───────────────────────────────────────────────
    {
      name: "makerble_create_idea",
      description:
        "Create an Idea (a Tip): a short piece of practical advice staff save so their colleagues can reuse it, such as how " +
        "to run a CV clinic or what to do when people stop coming. Look for one that already covers it first " +
        "(makerble_search_library with idea, then makerble_explore_ideas). Write it as the advice itself: the problem, how to " +
        "spot it and what to do, in 150 to 400 words. Never include a Contact's name or details that would identify them: " +
        "every colleague can read it. Tag it to the Metrics (metric_ids), Outcomes (outcome_ids) and Activity trackers " +
        "(activity_tracker_ids) it helps with, found with makerble_search_library, so it appears where people work on them. " +
        "causes and sub_causes (each under one of the causes) are names exactly as Makerble lists them. You can make one for " +
        "any organisation you belong to. Colleagues in the organisation can see it straight away and nobody else can, unless " +
        "you are Makerble staff and send approved: true. A title the organisation already uses returns a 409 error: choose " +
        "another. So does a near-identical title to an Idea you could reuse, listed in duplicates: reuse it, or send force: " +
        "true if it doesn't fit. An id you can't see returns a 404 error naming it, and nothing is created. Returns data: the " +
        "Idea's id, type, name, owner, description and approved.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The organisation (Charity) that will own it; you must belong to it" },
          title: { type: "string", description: "What it helps with, at most 255 characters, e.g. 'Running a CV clinic that people come back to'" },
          description: {
            type: "string",
            description: "The advice. Plain text: a blank line between paragraphs, and '- ' or '1. ' at the start of a list line. Simple HTML also works; markdown headings and bold don't",
          },
          metric_ids: { type: "array", items: { type: "number" } },
          outcome_ids: { type: "array", items: { type: "number" } },
          activity_tracker_ids: { type: "array", items: { type: "number" } },
          causes: { type: "array", items: { type: "string" } },
          sub_causes: { type: "array", items: { type: "string" } },
          approved: { type: "boolean", description: "Makerble staff only: share it with everyone on Explore Ideas" },
          force: { type: "boolean", description: "Create it although Ideas with near-identical titles exist" },
        },
        required: ["organisation_id", "title", "description"],
      },
      handler: (p) => post("/ideas", p),
    },

    {
      name: "makerble_explore_ideas",
      description:
        "Find Ideas (Tips) in the Makerble ImpactStore: short write-ups of an approach other organisations have " +
        "tried, what happened and what they would change, as the Explore Ideas page lists them. Use it when the " +
        "user wants to learn from others' practice, e.g. 'ideas for measuring community cohesion' or 'what have " +
        "my colleagues shared?'. Filter by shared_by, relative to the user (anyone, colleagues: colleagues in " +
        "their organisations and projects, following: people they follow, me), theme, audience (public_impact, " +
        "personal, professional) and person (user ids of colleagues or people they follow; others are ignored). " +
        "Several options in one filter match any of them; different filters must all match. Returns a page of " +
        "Ideas, each with id, title, themes, reading_minutes, shared_by, saved_count (how many collections it is " +
        "saved to) and yours, plus facets: each filter option with how many Ideas it would return. Then call " +
        "makerble_get_explore_idea to read one. The user saves one in Makerble with Save idea on Explore Ideas.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the Idea's title or text, e.g. 'cohesion'" },
          shared_by: { type: "array", items: { type: "string", enum: ["anyone", "colleagues", "following", "me"] } },
          theme: { type: "array", items: { type: "string", enum: ["mental_health_and_wellbeing", "children_and_young_people", "employment_and_skills", "community_and_culture", "health", "organisational", "global_goals", "inclusion", "education_and_training", "leadership"] } },
          audience: { type: "array", items: { type: "string", enum: ["public_impact", "personal", "professional"] } },
          person: { type: "array", items: { type: "string" }, description: "User ids of colleagues or people the user follows" },
          chip: { type: "string", enum: ["Community", "Young people", "Training", "Leadership"], description: "One of the page's Popular chips" },
          sort: { type: "string", enum: ["added", "new", "az"], description: "added (saved to the most collections first, the default), new or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Ideas per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/ideas", p),
    },

    {
      name: "makerble_get_explore_idea",
      description:
        "Read one Idea (Tip) from makerble_explore_ideas: the same fields plus its full text, without formatting. " +
        "Use it to summarise what another organisation tried before suggesting the user saves or follows it. " +
        "Returns 404 for an Idea that isn't approved and shared with everyone.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Idea's id from makerble_explore_ideas" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/explore/ideas/${id}`),
    },

    // ── Makerble Experts (CP-5839, CP-8999, CP-9000) ───────────────────────────────────
    {
      name: "makerble_list_experts",
      description:
        "Find a Makerble Expert who could help the user's organisation, as the Explore Experts page lists them. A " +
        "Makerble Expert is a consultancy or freelancer the Makerble team has reviewed and listed in the Makerble " +
        "ImpactStore to help organisations with impact measurement, evaluation, integrations and setting up " +
        "Makerble. Use it when the user asks who could help them, e.g. 'an evaluator who knows the Youth " +
        "Employability Toolkit' or 'someone to set up Makerble for us'. Filter by service (theory_of_change, " +
        "choosing_measures, survey_design, setup_and_migration, integrations, independent_evaluation, interviews, " +
        "analysis_and_reporting, staff_training), level (certified: Makerble Certified Implementer, whose people " +
        "have completed Makerble's implementation training; expert: Makerble Expert), toolkit (Toolkit ids, e.g. " +
        "from makerble_list_toolkits) and works ('remotely', or 'in_person_<region>' keys listed in the facets). " +
        "Several options in one filter match any of them; different filters must all match. The default sort, " +
        "match, puts first the Experts who know a Toolkit the user's organisation uses, then the most recently " +
        "active; active and az are the others. Returns a page of Experts, each with id, name, level, headline, " +
        "how_they_work, services, toolkits, matching_toolkit (a Toolkit they know that the user's organisation " +
        "uses, or null), taking_introductions (false while Paused) and profile_url (the Expert profile page to " +
        "share with the user), plus facets: each filter option with how many Experts it would return. Then call " +
        "makerble_get_expert for one Expert's full profile. There are no ratings and no paid placement. To ask " +
        "one for an introduction, use makerble_request_expert_introduction.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the Expert's name, headline or bio, e.g. 'evaluation'" },
          service: {
            type: "array",
            items: {
              type: "string",
              enum: ["theory_of_change", "choosing_measures", "survey_design", "setup_and_migration", "integrations",
                     "independent_evaluation", "interviews", "analysis_and_reporting", "staff_training"],
            },
          },
          level: { type: "array", items: { type: "string", enum: ["certified", "expert"] } },
          toolkit: { type: "array", items: { type: "string" }, description: "Toolkit ids the Expert knows, e.g. ['5']" },
          works: { type: "array", items: { type: "string" }, description: "'remotely', or 'in_person_<region>' keys from the facets" },
          chip: { type: "string", enum: ["Evaluation", "Makerble setup", "Theory of Change", "IT and integrations"], description: "One of the page's Popular chips" },
          sort: { type: "string", enum: ["match", "active", "az"], description: "match (best match for the user's organisation, the default), active (most recently active) or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Experts per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/experts", p),
    },

    {
      name: "makerble_get_expert",
      description:
        "Read a Makerble Expert's public profile. A Makerble Expert is a consultancy or freelancer the Makerble " +
        "team has reviewed and listed in the Makerble ImpactStore to help organisations with impact measurement, " +
        "evaluation and setting up Makerble. Use it when the user asks who could help them, or what a particular " +
        "Expert offers, before suggesting they request an introduction in Makerble. Returns the Expert's " +
        "organisation name, level ('Certified Implementer' when one of its people holds a current Makerble " +
        "implementation certification, otherwise 'Makerble Expert'), headline, bio, how_they_work (remotely, in " +
        "person in named places, or both), services with descriptions in the Expert's own words, certified_people " +
        "(name and certified_until), their newest Ideas (Tips; read one with makerble_get_explore_idea), the " +
        "Toolkits they know (read one with makerble_get_toolkit), website, typical_project_size, reviewed_on (when " +
        "the Makerble team listed them), profile_url (the Expert profile page to share with the user) and " +
        "taking_introductions (false while the Expert is Paused). Returns 404 for an Expert that is Removed, " +
        "Declined or not yet listed.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "The Expert's id, e.g. '12', or the id with the organisation's name from a profile URL, e.g. '12-ellison-associates'" },
        },
        required: ["id"],
      },
      handler: ({ id }) => get(`/experts/${encodeURIComponent(id)}`),
    },

    // ── Your Makerble Expert listing (CP-9001) ────────────────────────────────
    {
      name: "makerble_get_expert_listing",
      description:
        "Read the user's own organisation's Makerble Expert listing, as Organisation Settings › Makerble Expert " +
        "shows it. A Makerble Expert is a consultancy or freelancer the Makerble team has listed in the Makerble " +
        "ImpactStore to help other organisations; this tool is for the Expert themselves, not for someone looking " +
        "for one (use makerble_list_experts for that). Use it when an Expert asks how their listing is doing. " +
        "Returns status (listed, or paused while not taking new introductions), taking_introductions, " +
        "certified_implementers (their people whose Certified Implementer certification is current, with " +
        "certified_until) and stats: profile_views (organisations that looked at their public profile in the last " +
        "30 days), introductions (received since listed), work_won (introductions they set to Won) and " +
        "ideas_suggested (times their Ideas were suggested on a contact profile). Then use " +
        "makerble_list_received_introductions or makerble_list_expert_ideas for the detail. Only an Organisation " +
        "Admin of an organisation that is Listed or Paused can use it; otherwise 403, or 404 if the organisation " +
        "isn't listed.",
      inputSchema: {
        type: "object",
        properties: { organisation_id: { type: "number", description: "The Organisation (Charity) ID whose Makerble Expert listing this is" } },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id }) => get(`/organisations/${organisation_id}/expert_listing`),
    },

    {
      name: "makerble_list_received_introductions",
      description:
        "List the introductions the user's organisation has received as a Makerble Expert, newest first, as the " +
        "Introductions tab of Organisation Settings › Makerble Expert shows them. Each has the requesting " +
        "organisation, the service they need help with and their message, timescale and budget, came_from (where " +
        "the request was made: Explore Experts, Your profile, Toolkit page, Setup milestone, or the title of one " +
        "of the Expert's Ideas), setup_summary (the requester's Toolkits and number of projects, or null when they " +
        "chose not to share it) and status (new, in_conversation, won, not_a_fit). Use it when an Expert asks who " +
        "has asked them for help, or before setting a status with makerble_update_received_introduction. " +
        "Paginated. Only an Organisation Admin of an organisation that is Listed or Paused can use it.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID whose Makerble Expert listing this is" },
          page: { type: "number" },
          per_page: { type: "number", description: "Introductions per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "Only introductions changed after this ISO 8601 time" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...params }) => get(`/organisations/${organisation_id}/expert_listing/introductions`, params),
    },

    {
      name: "makerble_update_received_introduction",
      description:
        "Set the status of an introduction the user's organisation received as a Makerble Expert, as the status " +
        "dropdown on the Introductions tab of Organisation Settings › Makerble Expert does: new, in_conversation, " +
        "won or not_a_fit. Use it when the Expert says how a request has moved on, e.g. 'we won the Northside " +
        "work'. Find the introduction's id with makerble_list_received_introductions first. Work won in the " +
        "listing's stats counts the ones set to won. Returns the introduction. An introduction made to another " +
        "Expert is a 404.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID whose Makerble Expert listing this is" },
          id: { type: "number", description: "The introduction's id" },
          status: { type: "string", enum: ["new", "in_conversation", "won", "not_a_fit"] },
        },
        required: ["organisation_id", "id", "status"],
      },
      handler: ({ organisation_id, id, status }) => patch(`/organisations/${organisation_id}/expert_listing/introductions/${id}`, { status }),
    },

    {
      name: "makerble_list_expert_ideas",
      description:
        "List the Ideas (Tips) the user's organisation has posted as a Makerble Expert, newest first, with how far " +
        "each reached, as the Ideas tab of Organisation Settings › Makerble Expert shows them: " +
        "suggested_on_contact_profiles (how many contact profiles it was suggested on), saved_by (people who saved " +
        "it to their Favourites) and introductions (requests that named it). Use it when an Expert asks which of " +
        "their Ideas are working. Paginated. Only an Organisation Admin of an organisation that is Listed or " +
        "Paused can use it.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID whose Makerble Expert listing this is" },
          page: { type: "number" },
          per_page: { type: "number", description: "Ideas per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "Only Ideas changed after this ISO 8601 time" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...params }) => get(`/organisations/${organisation_id}/expert_listing/ideas`, params),
    },

    {
      name: "makerble_set_expert_introductions_paused",
      description:
        "Pause or resume new introductions to the user's organisation as a Makerble Expert, as the 'Pause new " +
        "introductions (for example while you are fully booked)' tickbox on Organisation Settings › Makerble " +
        "Expert does. paused: true sets the listing to Paused: the public profile stays visible but no one can " +
        "request a new introduction. paused: false lists it again. Confirm with the user before pausing. Returns " +
        "the listing, as makerble_get_expert_listing does.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID whose Makerble Expert listing this is" },
          paused: { type: "boolean", description: "true to pause new introductions, false to take them again" },
        },
        required: ["organisation_id", "paused"],
      },
      handler: ({ organisation_id, paused }) => patch(`/organisations/${organisation_id}/expert_listing`, { paused }),
    },

    {
      name: "makerble_get_expert_listing_profile",
      description:
        "Read the words and choices behind the user's own organisation's public Makerble Expert profile, as Edit " +
        "profile on Organisation Settings › Makerble Expert shows them: headline, bio, services (service keys), " +
        "service_descriptions (a line in the Expert's own words for each service, keyed by service), toolkit_ids " +
        "(Toolkits they know; names from makerble_list_toolkits), regions (places they work in person), " +
        "works_remotely, website and typical_project_size. Use it before makerble_update_expert_listing_profile, so " +
        "you change only what the user asked. To see the profile as others see it, use makerble_get_expert. Only an " +
        "Organisation Admin of an organisation that is Listed or Paused can use it.",
      inputSchema: {
        type: "object",
        properties: { organisation_id: { type: "number", description: "The Organisation (Charity) ID whose Makerble Expert listing this is" } },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id }) => get(`/organisations/${organisation_id}/expert_listing/profile`),
    },

    {
      name: "makerble_update_expert_listing_profile",
      description:
        "Edit the user's own organisation's public Makerble Expert profile, as Edit profile on Organisation " +
        "Settings › Makerble Expert does. Send only what should change; everything else is kept. Read the current " +
        "values with makerble_get_expert_listing_profile first, and when changing services send the full list. At " +
        "least one service is needed; a description (up to 140 characters) is kept only for a service in the list. " +
        "Toolkits not listed in the ImpactStore are left out. Show the user the new wording and confirm before " +
        "saving: it appears on their public profile and in Explore Experts. Returns the profile as saved, or errors " +
        "saying what to fix. The listing's status can't be changed here (see makerble_set_expert_introductions_paused).",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID whose Makerble Expert listing this is" },
          headline: { type: "string", description: "One line about who they help, up to 120 characters" },
          bio: { type: "string", description: "About the Expert, up to 600 characters" },
          services: { type: "array", items: { type: "string", enum: ["theory_of_change", "choosing_measures", "survey_design", "setup_and_migration", "integrations",
                       "independent_evaluation", "interviews", "analysis_and_reporting", "staff_training"] } },
          service_descriptions: { type: "object", additionalProperties: { type: "string" }, description: "Service key => a line in their own words, e.g. { staff_training: 'Half-day sessions' }" },
          toolkit_ids: { type: "array", items: { type: "number" }, description: "Toolkits they know (the full list)" },
          regions: { type: "array", items: { type: "string" }, description: "Places they work in person, e.g. ['Bath', 'Bristol']" },
          works_remotely: { type: "boolean" },
          website: { type: "string", description: "Starting http:// or https://" },
          typical_project_size: { type: "string", description: "e.g. '£5k to £20k'" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...body }) => patch(`/organisations/${organisation_id}/expert_listing/profile`, body),
    },

    {
      name: "makerble_request_expert_introduction",
      description:
        "Request an introduction to a Makerble Expert for the user's organisation, as Send Request does in the " +
        "Request an Introduction panel on Explore Experts. A Makerble Expert is a consultancy or freelancer the " +
        "Makerble team has reviewed and listed to help organisations with impact measurement, evaluation and " +
        "setting up Makerble. Makerble emails the Expert with the user in copy and the Makerble team in blind " +
        "copy, and the Expert then contacts the user directly. Only do this when the user has asked for an " +
        "introduction: it sends a real email. Workflow: find the Expert with makerble_list_experts, check their " +
        "services and that taking_introductions is true with makerble_get_expert, confirm with the user which " +
        "service they need, what to tell the Expert, when they want to start and (optionally) their budget, then " +
        "call this tool. service must be one of the Expert's own services. share_setup_summary (false unless you " +
        "pass true; the Makerble form ticks it by default, so ask the user) lets the Expert see a summary of the organisation's Makerble setup: the " +
        "Toolkits it uses and how many projects, Surveys and colleagues it has, never contact records; the user " +
        "can stop sharing it later. organisation_id is needed only when the user belongs to several organisations " +
        "(e.g. from makerble_get_user); otherwise the one they last worked in is used. source and source_id say " +
        "where the request came from, e.g. source 'idea' with the Idea's id from makerble_explore_ideas. Returns " +
        "the saved request: id, expert_id, expert_name, organisation_id, service, service_name, message, " +
        "timescale, budget, share_setup_summary, source, source_id, status ('new' until the Expert updates it) " +
        "and created_at. Fails with an error when the Expert is Paused, the service isn't one they offer, or the " +
        "user would be asking for an introduction to their own organisation.",
      inputSchema: {
        type: "object",
        properties: {
          expert_id: { type: "string", description: "The Expert's id from makerble_list_experts, e.g. '12'" },
          service: {
            type: "string",
            enum: ["theory_of_change", "choosing_measures", "survey_design", "setup_and_migration", "integrations",
                   "independent_evaluation", "interviews", "analysis_and_reporting", "staff_training"],
            description: "What the organisation needs help with: one of the Expert's services",
          },
          message: { type: "string", description: "What to tell the Expert about the work (2,000 characters at most)" },
          timescale: {
            type: "string",
            enum: ["within_a_month", "in_1_to_3_months", "just_exploring"],
            description: "When the organisation wants to start",
          },
          budget: {
            type: "string",
            enum: ["not_sure", "under_2000", "2000_to_10000", "over_10000"],
            description: "Optional budget band in pounds: Not sure yet, Under £2,000, £2,000 to £10,000 or Over £10,000",
          },
          share_setup_summary: { type: "boolean", description: "Share a summary of the organisation's Makerble setup with the Expert (no contact records). False if left out; ask the user" },
          organisation_id: { type: "number", description: "The organisation the request is for, when the user belongs to several" },
          source: { type: "string", enum: ["explore", "profile", "toolkit", "idea", "onboarding"], description: "Where the request came from (default explore)" },
          source_id: { type: "number", description: "The Toolkit's or Idea's id when source is toolkit or idea" },
        },
        required: ["expert_id", "service", "message", "timescale"],
      },
      handler: ({ expert_id, ...body }) => post(`/experts/${encodeURIComponent(expert_id)}/introductions`, body),
    },

    {
      name: "makerble_list_expert_introductions",
      description:
        "List the introductions to Makerble Experts that the user's organisations have asked for, newest first, as " +
        "the My Introductions page (the other side of the Explore Experts switch) lists them. A Makerble Expert is a " +
        "consultancy or freelancer the Makerble team has reviewed and listed to help with impact measurement, " +
        "evaluation and setting up Makerble; an introduction (IntroRequest) is made with " +
        "makerble_request_expert_introduction or Request an Introduction in Makerble. Use it when the user asks " +
        "which Experts their organisation has contacted, how a request is going, or before asking the same Expert " +
        "again. Everyone in an organisation sees all of its requests, whoever made them. Returns a page of requests, " +
        "each with id, expert_id, expert_name, organisation_id, service and service_name, message, timescale, " +
        "budget, share_setup_summary (whether the Expert can see the organisation's setup summary), source, " +
        "status and status_name (set by the Expert: new, in_conversation, won or not_a_fit) and created_at.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "Only this organisation's requests, when the user belongs to several" },
          page: { type: "number" },
          per_page: { type: "number", description: "Requests per page (default 10, max 200)" },
          last_synced_datetime: { type: "string", description: "ISO 8601: only requests updated after this" },
        },
      },
      handler: (p) => get("/introductions", p),
    },

    {
      name: "makerble_stop_sharing_setup_summary",
      description:
        "Stop sharing an organisation's setup summary with a Makerble Expert, as Stop Sharing Setup Summary does on " +
        "the My Introductions page. When an organisation requests an introduction to an Expert it can share a " +
        "read-only summary of its Makerble setup (the Toolkits it uses and how many projects, Surveys and " +
        "colleagues it has; never contact records). This withdraws it: the Expert's link to the summary stops " +
        "working. Use it only when the user asks to stop sharing. Find the request's id, and check " +
        "share_setup_summary is true, with makerble_list_expert_introductions. Anyone in the requesting " +
        "organisation can do this. Returns the request with share_setup_summary false; 404 if it isn't one of the " +
        "user's organisations' requests.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The introduction's id from makerble_list_expert_introductions" },
        },
        required: ["id"],
      },
      handler: ({ id }) => del(`/introductions/${id}/setup_summary`),
    },

    // ── Explore Metrics (CP-8870) ─────────────────────────────────────────────
    {
      name: "makerble_explore_metrics",
      description:
        "Find ready-made metrics in the Makerble ImpactStore across the stages of change, as the Explore Metrics " +
        "page lists them: progress trackers (kind 'change': Activities and Engagement, which count deliveries " +
        "and attendance), outcome indicators (kind 'indicator': Ability, Behaviour and Effect, each a Choice " +
        "tracker (a scale), an Achievement tracker (yes or no) or a Numerical tracker (a value)) and Financial " +
        "Values (kind 'financial_value', a £ value on an outcome). Use it before creating a metric, e.g. 'a " +
        "confidence scale' or 'how to count session attendance'. Filter by stage (activities, engagement, " +
        "ability, behaviour, effect, financial_values), answer_format (count, scale, yes_no, value), audience " +
        "(public_impact, personal, professional) and shared_by (makerble, others). Several options in one " +
        "filter match any of them; different filters must all match. Returns a page of metrics, each with kind, " +
        "id, name, stage, whats_inside (e.g. '5-level scale'), shared_by, libraries_count (how many organisations " +
        "use it on a project) and yours, plus facets. Then call makerble_get_explore_metric for its details and " +
        "answer choices. The user adds a tracker or indicator to a project in Makerble with Add to a project on " +
        "Explore Metrics, or makerble_add_metric_to.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words in the metric's name or description, e.g. 'confidence'" },
          stage: { type: "array", items: { type: "string", enum: ["activities", "engagement", "ability", "behaviour", "effect", "financial_values"] }, description: "Stage of change" },
          answer_format: { type: "array", items: { type: "string", enum: ["count", "scale", "yes_no", "value"] } },
          audience: { type: "array", items: { type: "string", enum: ["public_impact", "personal", "professional"] } },
          shared_by: { type: "array", items: { type: "string", enum: ["makerble", "others"] } },
          chip: { type: "string", enum: ["Wellbeing", "Employment", "Housing", "Attendance", "SDGs"], description: "One of the page's Popular chips" },
          sort: { type: "string", enum: ["added", "new", "az"], description: "added (on the most organisations' projects first, the default), new or az" },
          page: { type: "number" },
          per_page: { type: "number", description: "Metrics per page (default 10, max 200)" },
        },
      },
      handler: (p) => get("/explore/metrics", p),
    },

    {
      name: "makerble_get_explore_metric",
      description:
        "Preview one metric from makerble_explore_metrics, as its Preview panel on Explore Metrics shows it: the " +
        "same fields plus its description, details (its key facts by label, such as the Outcomes an indicator " +
        "sits under, or a Financial Value's amount, year and source) and the answer choices of a scale or yes-or-no " +
        "indicator. Use it to check a metric measures what the user needs before suggesting it. Returns 404 for a " +
        "metric that isn't published and approved.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["change", "indicator", "financial_value"], description: "The metric's kind from makerble_explore_metrics" },
          id: { type: "number", description: "The metric's id from makerble_explore_metrics" },
        },
        required: ["kind", "id"],
      },
      handler: ({ kind, id }) => get(`/explore/metrics/${kind}/${id}`),
    },

    // ── Seats (CP-8881) ───────────────────────────────────────────────────────
    {
      name: "makerble_list_seats",
      description:
        "List an Organisation's (Charity's) seats per colleague: the Seats per Colleague page under Our Account › " +
        "Seats in Makerble. Use it to answer 'who has which seat', 'are we over our seat count' or 'who still needs " +
        "a seat'. Each Contract (what the Organisation has bought, e.g. Makerble CRM · Standard) comes with its seats " +
        "bought, assigned and over, per Billing Role (Organiser, Practitioner or Helper) on Role-based Pricing, or one " +
        "line in all on Flat Pricing; default_for_new_colleagues marks the Contract new colleagues are given seats on " +
        "automatically. data is a page of colleagues: their roles in words, lowest_seat_allowed (the Billing Role their " +
        "roles need), status (covered, no_seat, seat_too_low, or no_seat_needed for someone still holding a seat they " +
        "no longer need), and the seat they hold on each Contract. Nobody loses access because of their seat. Only " +
        "the Organisation's admins (Organisation Admins / Charity Editors) can read this; anyone else gets not-found.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number", description: "Colleagues per page, up to 200 (default 10)" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...params }) => get(`/organisations/${organisation_id}/seats`, params),
    },

    {
      name: "makerble_change_seat",
      description:
        "Give a colleague a seat on one of their Organisation's current Contracts, change it, or take it away. Call " +
        "makerble_list_seats first to get the contract_id, the Billing Role ids (from a Contract's lines) and the " +
        "colleague's user_id, and to see whether the Contract uses Role-based or Flat Pricing. On Role-based Pricing " +
        "send billing_role_id (e.g. the Helper seat's id), or billing_role_id: null to take the seat away. On Flat " +
        "Pricing send has_seat: true or false instead, and no billing_role_id. A seat below the colleague's " +
        "lowest_seat_allowed shows as 'Seat too low'; going over the seats bought is allowed and shows as over count, so " +
        "warn the user before doing either. The old seat stays in Seat History. Only the Organisation's admins can " +
        "change seats. Returns the colleague with their seats after the change.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          user_id: { type: "number", description: "The colleague's user id, from makerble_list_seats" },
          contract_id: { type: "number", description: "One of the Organisation's current Contracts, from makerble_list_seats" },
          billing_role_id: {
            type: ["number", "null"],
            description: "Role-based Pricing only: the Billing Role (seat) to give, or null to take the seat away",
          },
          has_seat: { type: "boolean", description: "Flat Pricing only: true gives a seat, false takes it away" },
        },
        required: ["organisation_id", "user_id", "contract_id"],
      },
      handler: ({ organisation_id, user_id, ...body }) => put(`/organisations/${organisation_id}/seats/${user_id}`, body),
    },

    // ── Usage (CP-8987) ───────────────────────────────────────────────────────
    {
      name: "makerble_get_usage",
      description:
        "Get an Organisation's (Charity's) usage against the allowances in its plan: the Usage page under Our Account › " +
        "Usage in Makerble. Use it to answer 'are we close to any of our allowances', 'what will our usage bill be this " +
        "month' or 'how much did we use last month'. Covers what an Organisation is charged for when it goes over an " +
        "allowance: Contacts, Stories (survey responses), automation runs, API and integration runs, file storage " +
        "uploaded (in GB), SMS and email. For this calendar month it returns, per usage type, quantity used so far, " +
        "allowance (0 means charged from the first one), percent_used, status (within, near = 80% or more, over, " +
        "waived), expected_quantity by month end at the current rate, the price over the allowance (unit_price per " +
        "per_quantity, or the bundle tier_min to tier_max the expected total falls in), and charge_so_far and " +
        "expected_charge; plus the totals charge_so_far and expected_charge, in the Organisation's billing currency, " +
        "before VAT. A null charge means no price is set (unpriced is then true). File storage counts what was uploaded " +
        "this month, not what is stored; Contacts are the current total including archived ones, and their bundle is " +
        "charged every month the total is over the allowance. Set include_history to also get the previous 12 months " +
        "(history), each with its usage, allowance and charge after any waivers. Going over an allowance never stops " +
        "anyone working. Only the Organisation's admins (Organisation Admins / Charity Editors) can read this; anyone " +
        "else gets not-found.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          include_history: { type: "boolean", description: "Also return the previous 12 months (default false)" },
        },
        required: ["organisation_id"],
      },
      handler: async ({ organisation_id, include_history }) => {
        const month = await get(`/organisations/${organisation_id}/usage`);
        if (!include_history) return month;

        const history = await get(`/organisations/${organisation_id}/usage/history`);
        return { ...month, history: history.data };
      },
    },

    // ── Setup guide (CP-9056) ─────────────────────────────────────────────────
    {
      name: "makerble_get_setup_guide",
      description:
        "Get an Organisation's (Charity's) Setup guide: the main things to set up in Makerble, how far each has got and " +
        "whether it is done. It is the Setup guide page in Makerble (Help › Setup guide, or the card at the bottom of the " +
        "left sidebar). Use it to answer 'what should we set up next' or 'how far through setup are we'. Returns " +
        "done_count of total_count (items marked not relevant leave the total), finished (true once every item is done " +
        "or not relevant), and data: each item's key, title, section (e.g. 'Automate your reporting', or null), progress " +
        "in words (e.g. '3 of 5 workspaces'), done_when (what counts as done), done and not_relevant. Items (key): teams " +
        "(Create your teams; only for Organisations with 11 or more staff), workspaces (Projects), another_area (Set up " +
        "another area of work: done once an area of work started from the Setup guide or the Create menu is built; " +
        "only while the onboarding journey is on), welcome_tour, welcome_journey (Go through the Welcome Journey; only " +
        "shown to the person who created the Organisation, so it depends on whose token is used), specialisms (Link " +
        "your Specialisms to Ratio Sets; shown once a Specialism (Skill) is not linked to answers of a Ratio Set on the " +
        "Contact forms, done when all are), " +
        "checklists (a Checklist on each open workspace), reporting_requirements (Reporting Cycles with a Report " +
        "Template), demographics (the Demographics tab of Contacts with 2 Ratio Sets) and metrics (an Engagement " +
        "Tracker and an Indicator on each open workspace). Makerble ticks items off itself, and once done an item stays " +
        "done. Only the Organisation's Organisation Admins (Charity Editors) and Makerble staff can read it, and only " +
        "while the Setup guide is switched on for the Organisation; anyone else gets a 403 error.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id }) => get(`/organisations/${organisation_id}/setup_guide`),
    },
    {
      name: "makerble_set_setup_guide_item",
      description:
        "Mark one item of an Organisation's (Charity's) Setup guide as 'Not relevant to us', or undo that. An item marked " +
        "not relevant leaves the guide's total, so the Organisation can finish its Setup guide without it; Makerble " +
        "records who chose it and when. This never ticks an item as done: Makerble does that itself when it sees the " +
        "work done. Get the item keys from makerble_get_setup_guide (teams, workspaces, another_area, welcome_tour, " +
        "welcome_journey, specialisms, checklists, reporting_requirements, demographics, metrics). Returns the whole Setup guide after the change. Only the " +
        "Organisation's Organisation Admins (Charity Editors) and Makerble staff can do this.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          item_key: {
            type: "string",
            enum: ["teams", "workspaces", "another_area", "welcome_tour", "welcome_journey", "specialisms", "checklists",
                   "reporting_requirements", "demographics", "metrics"],
            description: "The item's key, from makerble_get_setup_guide",
          },
          not_relevant: { type: "boolean", description: "true marks it Not relevant to us; false is Undo" },
        },
        required: ["organisation_id", "item_key", "not_relevant"],
      },
      handler: ({ organisation_id, item_key, not_relevant }) =>
        patch(`/organisations/${organisation_id}/setup_guide/items/${encodeURIComponent(item_key)}`, { not_relevant }),
    },

    // ── AI Autopilot access (CP-9578) ─────────────────────────────────────────
    {
      name: "makerble_get_autopilot_access",
      description:
        "See whether the user can use AI Autopilot, Makerble's chat that builds forms, surveys, outcomes and event " +
        "registers from a description or a PDF, and how to get it if not. Returns available; organisations (each " +
        "Organisation's id, name, enabled, and can_change: true where the user is an Organisation Admin); and " +
        "administrators: the Organisation Admins they can ask where it is off, each with an id, name, " +
        "organisation_id and organisation_name. If can_change is true use makerble_set_autopilot_access to turn it " +
        "on; otherwise use makerble_request_autopilot_access. It is Create › AI Autopilot chat in Makerble.",
      inputSchema: { type: "object", properties: {} },
      handler: () => get("/autopilot_access"),
    },
    {
      name: "makerble_set_autopilot_access",
      description:
        "Turn AI Autopilot (\"Search or ask Autopilot\") on or off for everyone in an Organisation (Charity). Only an " +
        "Organisation Admin (Charity Editor) of that Organisation can; anyone else gets not-found. Confirm with the " +
        "user first, since it changes what every colleague sees. Returns the same as makerble_get_autopilot_access.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID, from makerble_get_autopilot_access" },
          enabled: { type: "boolean", description: "true turns it on; false turns it off" },
        },
        required: ["organisation_id", "enabled"],
      },
      handler: ({ organisation_id, enabled }) => patch("/autopilot_access", { organisation_id, enabled }),
    },
    {
      name: "makerble_request_autopilot_access",
      description:
        "Email one of the user's Organisation Admins to ask them to turn AI Autopilot on. Sends a real email from " +
        "Makerble naming the user, so confirm who to ask first. Get administrator_id from administrators in " +
        "makerble_get_autopilot_access (it is not a User ID). Returns a message saying who was emailed.",
      inputSchema: {
        type: "object",
        properties: {
          administrator_id: { type: "number", description: "The id of one of the administrators from makerble_get_autopilot_access" },
        },
        required: ["administrator_id"],
      },
      handler: ({ administrator_id }) => post("/autopilot_access/request_admin", { administrator_id }),
    },

    // ── Age bands (CP-8902) ───────────────────────────────────────────────────
    {
      name: "makerble_get_age_bands",
      description:
        "Get the age bands an Organisation (Charity), Album (Portfolio / Bundle) or Project uses to group Contacts " +
        "(Beneficiaries) by age. Ages are worked out from each Contact's Date of Birth as of today. Bands are stored as " +
        "the age each starts at: starts [0, 13, 18, 25] means the bands 0–12, 13–17, 18–24 and 25 and over (returned " +
        "in words as bands). Every Organisation has bands (by default those four); an Album or Project can have its " +
        "own and otherwise uses its Organisation's. source says whose bands they are: 'organisation', 'album' or " +
        "'project'. Anyone in the Organisation (or who can see the Album) can read them.",
      inputSchema: {
        type: "object",
        properties: {
          owner_type: { type: "string", enum: ["organisation", "album", "project"], description: "Whose age bands to get" },
          id: { type: "number", description: "The Organisation's, Album's or Project's ID" },
        },
        required: ["owner_type", "id"],
      },
      handler: ({ owner_type, id }) => get(`/${{ organisation: "organisations", album: "albums", project: "projects" }[owner_type]}/${id}/age_bands`),
    },

    {
      name: "makerble_set_age_bands",
      description:
        "Change the age bands of an Organisation (Charity), Album (Portfolio / Bundle) or Project: the Age bands " +
        "section of its Preferences page. Send starts, the age each band starts at (whole numbers 0 to 120, in any " +
        "order; Makerble sorts them and drops duplicates): e.g. a youth programme might use [10, 14, 18, 22] for " +
        "10–13, 14–17, 18–21 and 22 and over. For an Album or Project, send use_organisation_bands: true instead to " +
        "remove its own bands so it follows its Organisation's. Changing an Organisation's bands changes them for " +
        "every Album and Project without bands of its own. Only the Organisation's admins can change its bands, an " +
        "Album's managers the Album's, and Project Managers or Organisation Admins a Project's. Returns the bands " +
        "after the change, as makerble_get_age_bands does.",
      inputSchema: {
        type: "object",
        properties: {
          owner_type: { type: "string", enum: ["organisation", "album", "project"], description: "Whose age bands to change" },
          id: { type: "number", description: "The Organisation's, Album's or Project's ID" },
          starts: { type: "array", items: { type: "number" }, description: "The age each band starts at" },
          use_organisation_bands: { type: "boolean", description: "Albums and Projects only: true goes back to the Organisation's bands" },
        },
        required: ["owner_type", "id"],
      },
      handler: ({ owner_type, id, ...body }) => put(`/${{ organisation: "organisations", album: "albums", project: "projects" }[owner_type]}/${id}/age_bands`, body),
    },

    {
      name: "makerble_count_contacts_by_age_band",
      description:
        "Count an Organisation's Contacts (Beneficiaries) in each age band: what the Age band card on the " +
        "Demographics tab of Manage Contacts shows. Use it to answer 'how many young people do we work with' or 'what " +
        "is the age breakdown of this project'. Give album_id or project_id to count only that Album's or Project's " +
        "Contacts, by its own age bands if it has them (source says whose bands were used). data lists each band " +
        "with its number of contacts; 'Under X' appears only if someone is younger than the first band, 'Date of " +
        "birth in the future' only if someone's Date of Birth is after today (a data-entry error the user may want " +
        "to fix), and 'No date of birth' only if someone has none. Bands with fewer Contacts than the Organisation's Minimum Results " +
        "Threshold have contacts: null and are added up under 'Below Threshold'; don't try to work out the hidden " +
        "numbers. total_count is every Contact counted. Ages are as of today.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          album_id: { type: "number", description: "Optional: count only this Album's Contacts" },
          project_id: { type: "number", description: "Optional: count only this Project's Contacts" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...params }) => get(`/organisations/${organisation_id}/age_band_counts`, params),
    },

    // ── Households (CP-9067) ──────────────────────────────────────────────────
    {
      name: "makerble_count_households",
      description:
        "Count the households (families) an Organisation's Contacts (Beneficiaries) are in, and what those households " +
        "are made up of: the households panel on Manage Contacts. Use it to answer 'how many families did we work " +
        "with this quarter' or 'how many single-parent families are in this project'. " +
        "\nA household is a group of Contacts linked, directly or through other Contacts, by Relationships in " +
        "Relationship Categories that count as a household (see makerble_list_relationship_categories, " +
        "counts_as_household; set it with makerble_update_relationship_category). If no category counts, every count is 0. " +
        "\nGive filter_data (the same filters as Manage Contacts, e.g. { created_at_from: '01/01/2026 - 31/03/2026' } " +
        "for Contacts added in a date range, or { stories_created_at_from: '01/01/2026 - 31/03/2026' } for Contacts with " +
        "activity in that range; dates are dd/mm/yyyy, never ISO) or project_id to count only those Contacts' households. A household counts when at " +
        "least one of its members matches. Households reflect the relationships ongoing today. Each make-up counts " +
        "every member so the numbers are right; hidden_contacts says how many of them you don't have permission to " +
        "see (they are never named). " +
        "\nReturns { total_households, contacts_in_households, hidden_contacts, data: [{ make_up, roles, households, hidden_contacts }] }, most common " +
        "make-up first; make_up reads e.g. '1 Child + 2 Parents' and roles is { Child: 1, Parent: 2 }.",
      inputSchema: {
        type: "object",
        properties: {
          organisation_id: { type: "number", description: "The Organisation (Charity) ID" },
          filter_data: {
            type: "object",
            description: "Manage Contacts filters choosing the Contacts, e.g. { project_ids: ['572'] } or { household: 'in' }",
          },
          project_id: { type: "number", description: "Optional: count only this Project's Contacts" },
        },
        required: ["organisation_id"],
      },
      handler: ({ organisation_id, ...params }) => get(`/organisations/${organisation_id}/household_counts`, params),
    },

    // ── Snapshot (CP-8903) ────────────────────────────────────────────────────
    {
      name: "makerble_get_snapshot_settings",
      description:
        "Get what an Album's (Portfolio / Bundle) or Project's Snapshot shows, and every choice there is: the " +
        "Snapshot tab of its Preferences. The Snapshot (under Today in the sidebar) is a one-page summary with three " +
        "sections. 'Who we're working with' (panels): how its Contacts (Beneficiaries) split by a Ratio Set such as " +
        "Gender, by Age band (from Date of Birth) and, on an Album, by Project. 'How the work is going' (tiles): one " +
        "headline number per Results Canvas column (activities, engagement, potential, behaviour, growth; " +
        "column_label is the name the canvas shows). 'Workload': up to three Workflow, Cohort or Formula Trackers. " +
        "Returns panels in display order, tiles (choice null = hidden), workload, and under choices the panels, the " +
        "metrics in each column (Progress Trackers (Changes), Indicators and filtered versions) and the trackers, " +
        "which can go on any tile. Each has a key to pass to makerble_set_snapshot_settings. customised is false " +
        "while the defaults apply (Age band and the first two Ratio Sets; the first metric in each column; no " +
        "Workload). Anyone in the Organisation (or who can see the Album) can read it.",
      inputSchema: {
        type: "object",
        properties: {
          owner_type: { type: "string", enum: ["album", "project"], description: "Whose Snapshot" },
          id: { type: "number", description: "The Album's or Project's ID" },
        },
        required: ["owner_type", "id"],
      },
      handler: ({ owner_type, id }) => get(`/${owner_type}s/${id}/snapshot_settings`),
    },

    {
      name: "makerble_set_snapshot_settings",
      description:
        "Choose what an Album's (Portfolio / Bundle) or Project's Snapshot shows: the Snapshot tab of its " +
        "Preferences. Call makerble_get_snapshot_settings first and use the keys it lists under choices. Send any of: " +
        "panels, the panel keys in display order (e.g. ['age_band', 'ratio_set:12']; 'split_by_project' is for " +
        "Albums only; [] shows none); tiles, an object of Results Canvas column => key, using a metric from that " +
        "column or any tracker, or null to hide the tile (e.g. { activities: 'Change:31', engagement: null }); " +
        "workload, up to three tracker keys or nulls. Whatever you leave out stays as it is. Only the Album's " +
        "managers, or a Project's Project Managers and Organisation Admins, can change it. Returns the settings after " +
        "the change, as makerble_get_snapshot_settings does; a key that can't go where you put it is refused with " +
        "an error naming it.",
      inputSchema: {
        type: "object",
        properties: {
          owner_type: { type: "string", enum: ["album", "project"], description: "Whose Snapshot" },
          id: { type: "number", description: "The Album's or Project's ID" },
          panels: { type: "array", items: { type: "string" }, description: "Panel keys in display order" },
          tiles: {
            type: "object",
            description: "Results Canvas column => metric or tracker key, or null to hide that tile",
            properties: Object.fromEntries(["activities", "engagement", "potential", "behaviour", "growth"].map((column) => [column, { type: ["string", "null"] }])),
            additionalProperties: false,
          },
          workload: { type: "array", maxItems: 3, items: { type: ["string", "null"] }, description: "Up to three tracker keys; null hides a tile" },
        },
        required: ["owner_type", "id"],
      },
      handler: ({ owner_type, id, ...body }) => put(`/${owner_type}s/${id}/snapshot_settings`, body),
    },

    {
      name: "makerble_get_celebration_settings",
      description:
        "Get a Workspace's (Project) or Portfolio's (Album / Bundle) Impact Celebrations: the Impact Celebrations tab " +
        "of its Preferences. Impact Celebrations announce good news automatically. Every hour Makerble checks the " +
        "metrics its editors ticked: when one reaches its target (a dated target, or the one-off target when it has " +
        "no dated ones), when a ticked Engagement Tracker (a participation Change) reaches 10, 100, 1,000 and every " +
        "tenfold after (whether or not it also has a target), or when at least 80% of the Contacts (Beneficiaries) " +
        "judged on a ticked Choice tracker (a Scale Indicator with a success direction) have improved between their " +
        "first and latest answers, its colleagues see a popup announcement for 7 days, with an animation and " +
        "confetti. Each target, each milestone and each Choice tracker celebrates once; anything already reached " +
        "when first checked is recorded without a popup. Returns enabled (off until someone switches it on), " +
        "improvement_animation (which animation plays when Contacts improve: people, ring, shift, or random for a " +
        "different one each time), metrics (every metric that can celebrate there, with the key to pass to " +
        "makerble_set_celebration_settings, kind 'target', 'milestone' (an Engagement Tracker with no target) or " +
        "'improvement', celebrates_when, ticked, and can_tick with a reason when it can't be ticked) and " +
        "celebrations (a page of those reached so far, newest first, each with its animation and the popup " +
        "announcement Makerble showed, or recorded_silently). Only whoever may edit the " +
        "Workspace's or Portfolio's targets (its editors and Organisation Admins) can read it; others get 403.",
      inputSchema: {
        type: "object",
        properties: {
          resource_type: { type: "string", enum: ["project", "album"], description: "Workspace (project) or Portfolio (album)" },
          id: { type: "number", description: "The Workspace's (Project's) or Portfolio's (Album's) ID" },
          page: { type: "number", description: "Page of celebrations (default 1)" },
          per_page: { type: "number", description: "Celebrations per page (default 10, max 200)" },
        },
        required: ["resource_type", "id"],
      },
      handler: async ({ resource_type, id, page, per_page }) => {
        const settings = await get(`/${resource_type}s/${id}/celebration_settings`);
        const celebrations = await get(`/${resource_type}s/${id}/celebrations`, { page, per_page });
        return { ...settings, celebrations };
      },
    },

    {
      name: "makerble_set_celebration_settings",
      description:
        "Switch a Workspace's (Project) or Portfolio's (Album / Bundle) Impact Celebrations on or off, and choose the " +
        "metrics that celebrate, as the Impact Celebrations tab of its Preferences does. Call " +
        "makerble_get_celebration_settings first and use the keys it lists under metrics (only those with can_tick: " +
        "true). Send enabled (true or false), metric_keys, the full list of metrics to tick (e.g. " +
        "['Change-12', 'Indicator-7']; [] unticks every one), and/or improvement_animation. Whatever you leave out " +
        "stays as it is. Tick only what is " +
        "worth announcing to colleagues: a target on something like safeguarding concerns usually isn't. A metric " +
        "already past its target when ticked is recorded without a popup, so ticking one never sets off a " +
        "celebration by itself. Switching off stops new celebrations; popups already showing carry on until they " +
        "end (use makerble_end_celebration to stop one). Only the Workspace's or Portfolio's editors and Organisation " +
        "Admins can change it. Returns the settings after the change; a key that can't celebrate there is refused " +
        "with an error naming it.",
      inputSchema: {
        type: "object",
        properties: {
          resource_type: { type: "string", enum: ["project", "album"], description: "Workspace (project) or Portfolio (album)" },
          id: { type: "number", description: "The Workspace's (Project's) or Portfolio's (Album's) ID" },
          enabled: { type: "boolean", description: "Whether Impact Celebrations are switched on" },
          metric_keys: { type: "array", items: { type: "string" }, description: "Keys of the metrics to tick, e.g. 'Change-12'" },
          improvement_animation: {
            type: "string",
            enum: ["random", "people", "ring", "shift"],
            description: "The animation a popup plays when 80% of Contacts improve on a Choice tracker: people (People rising), " +
              "ring (Ring passes 80%), shift (Answers shift up), or random (a different one each time, the default)",
          },
        },
        required: ["resource_type", "id"],
      },
      handler: ({ resource_type, id, ...body }) => patch(`/${resource_type}s/${id}/celebration_settings`, body),
    },

    {
      name: "makerble_end_celebration",
      description:
        "Stop an Impact Celebration's popup announcement showing now, as End now does on the Impact Celebrations tab " +
        "of a Workspace's (Project) or Portfolio's (Album) Preferences. Use the celebration id from " +
        "makerble_get_celebration_settings (celebrations). Only one whose announcement status is 'live' can be " +
        "ended. Only the Workspace's or Portfolio's editors and Organisation Admins can end one. Returns the " +
        "celebration with its announcement now ended.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The celebration's ID" },
        },
        required: ["id"],
      },
      handler: ({ id }) => post(`/celebrations/${id}/end`, {}),
    },

    {
      name: "makerble_get_snapshot",
      description:
        "Get an Album's (Portfolio / Bundle) or Project's Snapshot: the headline numbers Today › Snapshot shows on " +
        "one page. Use it for questions like 'give me a summary of this programme' or 'what's the gender split of " +
        "the young people we work with'. Give album_id or project_id; with neither, you get the user's pinned " +
        "Album or Project, or else the last one they viewed (404 when there's neither). panels ('Who we're working " +
        "with') count the Contacts (Beneficiaries) the user can view by Ratio Set (e.g. Gender), age band and, on " +
        "an Album, Project, by the Demographics tab's rules: 'No Data' / 'No date of birth' for Contacts without a " +
        "value, and groups below the Organisation's Minimum Results Threshold come back with contacts: null and are " +
        "added up under 'Below Threshold' (don't try to work out the hidden numbers). percent is of contacts_count. " +
        "tiles ('How the work is going', one per Results Canvas column) and workload give each chosen metric's or " +
        "tracker's result for the Results Canvas's current period (from the day after the last deadline to the next), " +
        "or all time when there are no deadlines; timeframe says which and gives the dates. value is null for a " +
        "tracker with no single number. The Album's or Project's editors choose what appears with makerble_set_snapshot_settings.",
      inputSchema: {
        type: "object",
        properties: {
          album_id: { type: "number", description: "The Album's ID" },
          project_id: { type: "number", description: "The Project's ID" },
        },
      },
      handler: (params) => get("/snapshot", params),
    },

    {
      name: "makerble_pin_snapshot",
      description:
        "Pin an Album (Portfolio / Bundle) or Project as the user's own Snapshot, as the Pin as my Snapshot button " +
        "on Today › Snapshot does, so the Snapshot (and makerble_get_snapshot without an id) opens it. Only changes " +
        "the user's own Snapshot. Give album_id or project_id. Returns what is now pinned.",
      inputSchema: {
        type: "object",
        properties: {
          album_id: { type: "number", description: "The Album's ID" },
          project_id: { type: "number", description: "The Project's ID" },
        },
      },
      handler: (body) => put("/snapshot/pin", body),
    },

    {
      name: "makerble_share_snapshot",
      description:
        "Share an Album's (Portfolio / Bundle) or Project's Snapshot: get a read-only link to its headline numbers " +
        "that the user can send to someone without a Makerble account (a funder or trustee, say), as the Share " +
        "button on Today › Snapshot does. Returns the user's existing working link if they already have one, " +
        "otherwise makes one. The link shows the Snapshot as the user sees it (only Contacts they can view are " +
        "counted; groups below the Minimum Results Threshold stay hidden) and stops working if they turn it off " +
        "with makerble_stop_sharing_snapshot or can no longer see the Album or Project. Give album_id or " +
        "project_id. Returns share_link {url, created_at, showing {type, id, name}}. Only share a Snapshot when " +
        "the user asks to: anyone with the link can open it.",
      inputSchema: {
        type: "object",
        properties: {
          album_id: { type: "number", description: "The Album's ID" },
          project_id: { type: "number", description: "The Project's ID" },
        },
      },
      handler: (body) => post("/snapshot/share_link", body),
    },

    {
      name: "makerble_stop_sharing_snapshot",
      description:
        "Turn off the user's read-only share link to an Album's (Portfolio / Bundle) or Project's Snapshot, as Turn " +
        "off link on Today › Snapshot does, so anyone who opens it is told it isn't working. Only turns off the " +
        "user's own link. Give album_id or project_id. Returns {disabled: true}; 404 when they have no working link " +
        "to it. A new link made later with makerble_share_snapshot has a different address.",
      inputSchema: {
        type: "object",
        properties: {
          album_id: { type: "number", description: "The Album's ID" },
          project_id: { type: "number", description: "The Project's ID" },
        },
      },
      handler: ({ album_id, project_id }) => del(`/snapshot/share_link${query({ album_id, project_id })}`),
    },

    // ─── Suggested merges and merge rules (CP-6834) ─────────────────────────

    {
      name: "makerble_list_suggested_merges",
      description:
        "List Suggested Merges: sets of two or more Contacts (Beneficiaries) in an Organisation that Makerble " +
        "thinks are the same person and that are waiting for someone to review them. They come from Merge Rules " +
        "set to Suggest mode (source 'merge_rule') and from contacts with similar names (source 'name_scan'). " +
        "Returns only suggestions where the user can see every Contact: id, status, source, merge_rule {id, name}, " +
        "match_strength ('high' or 'medium'), matched_fields, contacts [{id, name, created_at, created_by}], " +
        "reviewed_by and reviewed_at, High first then newest. Pass beneficiary_id to see the suggestions for one " +
        "Contact, e.g. after an import. status defaults to 'pending' (waiting for review); 'merged', 'rejected' " +
        "(marked Not duplicates) and 'stale' (a Contact was deleted) show past decisions. Listing merges nothing. " +
        "To act on one, use makerble_review_suggested_merge.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          beneficiary_id: { type: "number", description: "Only suggestions that include this Contact" },
          status: { type: "string", enum: ["pending", "merged", "rejected", "stale"] },
          source: { type: "string", enum: ["merge_rule", "name_scan"] },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
          last_synced_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/suggested_merges", p),
    },

    {
      name: "makerble_review_suggested_merge",
      description:
        "Decide a Suggested Merge from makerble_list_suggested_merges. decision 'merge' merges its Contacts into " +
        "one, keeping the Contact created first unless you give winner_contact_id (one of its Contacts); the others " +
        "are merged into it within a few minutes, and someone can undo it with Unmerge on the Merge Contacts page. " +
        "decision 'not_duplicates' records that they are different people, so they are not suggested together " +
        "again from any source. ALWAYS show the user the Contacts and get their confirmation in the chat before " +
        "merging; never merge on your own initiative. Returns the suggested merge with its new status, and for a " +
        "merge the ids of the merge requests created.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Suggested Merge ID" },
          decision: { type: "string", enum: ["merge", "not_duplicates"] },
          winner_contact_id: { type: "number", description: "When merging, the Contact to keep" },
        },
        required: ["id", "decision"],
      },
      handler: ({ id, decision, winner_contact_id }) =>
        decision === "merge"
          ? post(`/suggested_merges/${id}/merge`, { winner_id: winner_contact_id })
          : post(`/suggested_merges/${id}/reject`, {}),
    },

    // ─── Scan for duplicate contacts (CP-6010) ──────────────────────────────

    {
      name: "makerble_find_duplicate_contacts",
      description:
        "Find sets of Contacts (Beneficiaries) in an Organisation that look like the same person, as the Duplicate " +
        "Contacts page (Scan for duplicate contacts) does. match 'similar' (the default) ignores titles (Mr, Mrs, " +
        "Dr), capital letters, punctuation, word order and small spelling differences; match 'exact' finds only " +
        "names spelt exactly the same. Each set has contacts [{id, name, created_at, created_by}], match_strength " +
        "('high': same name once normalised, or a shared date of birth, email or mobile; 'medium': otherwise) and " +
        "reasons (similar_name, same_name, same_date_of_birth, same_email, same_mobile). Only Contacts the user " +
        "could merge are scanned, and sets someone marked as not duplicates are left out. A similar-name scan of a " +
        "large Organisation runs in the background: if the result has status 'running', wait retry_after seconds " +
        "and call this tool again with the same arguments. Show the sets to the user; to act on one, use " +
        "makerble_review_duplicate_contacts, and only after the user confirms. Finding merges nothing.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          match: { type: "string", enum: ["similar", "exact"], description: "Default 'similar'" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/duplicate_contacts", p),
    },

    {
      name: "makerble_review_duplicate_contacts",
      description:
        "Decide a set of Contacts found by makerble_find_duplicate_contacts. decision 'merge' merges them into one, " +
        "keeping the Contact created first unless you give winner_contact_id (one of contact_ids); the others are " +
        "merged into it within a few minutes, and someone can undo it with Unmerge on the Merge Contacts page. " +
        "decision 'not_duplicates' records that they are different people, so they are never suggested together " +
        "again, by the scan, the background check of new Contacts or a Merge Rule. ALWAYS show the user the " +
        "Contacts and get their confirmation in the chat before merging; never merge on your own initiative. " +
        "Returns a message, and for a merge the Contact kept and the ids of the merge requests created.",
      inputSchema: {
        type: "object",
        properties: {
          contact_ids: { type: "array", items: { type: "number" }, description: "The Contacts in the set, at least two" },
          decision: { type: "string", enum: ["merge", "not_duplicates"] },
          winner_contact_id: { type: "number", description: "When merging, the Contact to keep" },
          match_strength: { type: "string", enum: ["high", "medium"], description: "When marking not duplicates, the set's Match strength" },
        },
        required: ["contact_ids", "decision"],
      },
      handler: ({ contact_ids, decision, winner_contact_id, match_strength }) =>
        decision === "merge"
          ? post("/duplicate_contacts/merge", { contact_ids, winner_id: winner_contact_id })
          : post("/duplicate_contacts/not_duplicates", { contact_ids, match_strength }),
    },

    {
      name: "makerble_duplicate_suggestion_setting",
      description:
        "Read or change an Organisation's 'Suggest possible duplicates when contacts are created' setting on the " +
        "Merge Contacts page. When it is on (the default), every Contact created is compared with the " +
        "Organisation's existing Contacts each hour, and similar names appear in Suggested Merges " +
        "(makerble_list_suggested_merges) for someone to review; nothing is merged automatically. Leave out " +
        "suggest_on_create to read the setting; pass true or false to change it, which only Organisation Admins " +
        "(editors) can do. Returns {charity_id, suggest_on_create}.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          suggest_on_create: { type: "boolean", description: "Leave out to read the setting" },
        },
        required: ["charity_id"],
      },
      handler: ({ charity_id, suggest_on_create }) =>
        suggest_on_create === undefined
          ? get("/duplicate_contacts/settings", { charity_id })
          : patch("/duplicate_contacts/settings", { charity_id, suggest_on_create }),
    },

    {
      name: "makerble_list_merge_rules",
      description:
        "List an Organisation's Merge Rules (custom rules that find duplicate Contacts). Each has id, name, " +
        "conditions [{id, field_name}] (the Contact fields that must be identical), match_type ('and': every " +
        "condition must match; 'or': any one), merge_mode ('automatic': matching Contacts are merged within 2 hours, " +
        "keeping the one created first; 'suggest': matches go to Suggested Merges for someone to review) and status " +
        "('Active' or 'Inactive'). Organisation Admins and Creators (editors and reporters) can see them.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
          last_synced_datetime: { type: "string" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/merge_rules", p),
    },

    {
      name: "makerble_save_merge_rule",
      description:
        "Create a Merge Rule (give charity_id, name, conditions and merge_mode) or change one (give its id and only " +
        "what changes). conditions are Contact field ids (Current Fields of the Organisation's Contact forms; see " +
        "makerble_list_merge_rules for ones already in use). match_type 'and' needs every condition to be identical, " +
        "'or' any one. merge_mode 'suggest' is the safe choice: matches appear in Suggested Merges and nothing is " +
        "merged until someone reviews them; 'automatic' merges matching Contacts within 2 hours without asking, so " +
        "confirm with the user before choosing it. status 'Inactive' turns a rule off. Returns the saved rule.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Merge Rule ID, to change an existing rule" },
          charity_id: { type: "number", description: "The Organisation (Charity) ID, to create a rule" },
          name: { type: "string" },
          conditions: { type: "array", items: { type: "number" }, description: "Contact field (Current Field) ids" },
          match_type: { type: "string", enum: ["and", "or"] },
          merge_mode: { type: "string", enum: ["automatic", "suggest"] },
          status: { type: "string", enum: ["Active", "Inactive"] },
        },
      },
      handler: ({ id, ...body }) => (id ? patch(`/merge_rules/${id}`, body) : post("/merge_rules", body)),
    },

    // ─── Field Visibility (CP-8788) ───────────────────────────────────────────

    {
      name: "makerble_list_field_visibility",
      description:
        "List who can see each Contact field in an Organisation (the Field Visibility settings page). Each Contact " +
        "(Beneficiary) bio field comes back once, whichever Contact forms it is on: field_class_name and field_key " +
        "identify it ('CustomField' or 'RatioSet' with its id for a form field or dropdown, 'BeneficiaryColumn' with " +
        "the column name for a built-in field such as date_of_birth, 'CustomFieldDefinition' with its id for a Custom " +
        "Forms field), name, forms (the Contact forms it is on), visibility ('default' = everyone who can view the " +
        "Contact; 'restricted' = only users in one of its teams OR a colleague, in any role, on one of its projects; " +
        "Organisation Admins get no exception), teams and projects [{id, name}], and visible_to_guests (whether " +
        "external guest users added through a Contact's Override see it). Restrictions never give anyone access to " +
        "a Contact they can't already view. Filter with search (field name), form (a form name) or visibility. Only " +
        "Organisation Admins can see these settings.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          search: { type: "string", description: "Part of the field name, e.g. 'NHS'" },
          form: { type: "string", description: "Only fields on this Contact form (its name)" },
          visibility: { type: "string", enum: ["default", "restricted"] },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
        },
        required: ["charity_id"],
      },
      handler: (p) => get("/field_visibility_rules", p),
    },

    {
      name: "makerble_set_field_visibility",
      description:
        "Change who can see one or more Contact fields (Field Visibility). First call makerble_list_field_visibility " +
        "to get each field's field_class_name and field_key, and the Organisation's teams and projects. For each field " +
        "give visibility 'restricted' with team_ids and/or project_ids (at least one is required; a user in ANY of " +
        "the teams OR on ANY of the projects can then see the field's value, everyone else sees it as Restricted), or " +
        "'default' to let everyone who can view the Contact see it again. visible_to_guests true/false shows or hides " +
        "the field from external guest users. Leave a key out to leave that setting unchanged. All the changes are " +
        "saved together or not at all; errors name the field. Restricting a field hides it from people, including " +
        "Organisation Admins not in those teams or projects, so confirm the teams and projects with the user first. " +
        "Only Organisation Admins can change these settings. Returns the changed fields.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          rules: {
            type: "array",
            items: {
              type: "object",
              properties: {
                field_class_name: { type: "string", enum: ["CustomField", "RatioSet", "BeneficiaryColumn", "CustomFieldDefinition"] },
                field_key: { type: "string", description: "The field id, or the column name for a BeneficiaryColumn" },
                visibility: { type: "string", enum: ["default", "restricted"] },
                team_ids: { type: "array", items: { type: "number" }, description: "Teams whose members can see the field" },
                project_ids: { type: "array", items: { type: "number" }, description: "Projects whose colleagues can see the field" },
                visible_to_guests: { type: "boolean" },
              },
              required: ["field_class_name", "field_key"],
            },
          },
        },
        required: ["charity_id", "rules"],
      },
      handler: (body) => patch("/field_visibility_rules", body),
    },

    // ─── Automations (CP-8842) ────────────────────────────────────────────────

    {
      name: "makerble_list_automations",
      description:
        "List an Organisation's automations, to look before you make one: suggest switching on or copying an " +
        "existing automation rather than making a near-duplicate. Three kinds: 'contact' = Contact Automations " +
        "(AlertTrigger): when Contacts in a Project meet a criteria (e.g. enrolled for 60 minutes, a Survey " +
        "verdict), do actions (send a Survey, in-app alert, change status, add Flags); 'project' = Project " +
        "Automations: settings copied onto every new or edited Project that matches a saved project filter; " +
        "'template' = Automation Templates: saved Contact Automations that can be applied to other Projects " +
        "(makerble_apply_automation_template). Leave kind out to get all three. Each item has active (false = " +
        "paused). Organisation editors and observers can see them; Contact Automations also show to Project " +
        "Managers of their Project. To find which automations add a particular Flag to Contacts (as the Manage " +
        "Flags page's 'Automations that add this flag automatically' column does), give flag_id: only Contact " +
        "Automations are returned. Flag ids are in makerble_get_automation_options kind 'contact'. To find which " +
        "automations send a particular Survey (Story Category), as a Survey Campaign's Automations tab does, give " +
        "story_category_id (with project_id for one Survey Campaign): only Contact Automations whose Send Survey to " +
        "Contacts or Send 360° Survey action sends that Survey are returned.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["contact", "project", "template"], description: "Leave out for all three" },
          charity_id: { type: "number", description: "The Organisation (Charity) ID (filters Project Automations and Templates)" },
          project_id: { type: "number", description: "Only Contact Automations on this Project" },
          flag_id: { type: "number", description: "Only Contact Automations whose actions add this Flag (implies kind 'contact')" },
          story_category_id: {
            type: "number",
            description: "Only Contact Automations that send this Survey (Story Category) to Contacts (implies kind 'contact')",
          },
          page: { type: "number" },
          per_page: { type: "number", description: "Default 10, at most 200" },
        },
      },
      handler: async ({ kind, charity_id, project_id, flag_id, story_category_id, page, per_page }) => {
        const paging = { page, per_page };
        const lists = {
          contact: () => get("/contact_automations", { project_id, flag_id, story_category_id, ...paging }),
          project: () => get("/project_automations", { charity_id, ...paging }),
          template: () => get("/automation_templates", { charity_id, ...paging }),
        };
        if (flag_id || story_category_id) return lists.contact();
        if (kind) return lists[kind]();
        const [contact_automations, project_automations, automation_templates] = await Promise.all(
          [lists.contact(), lists.project(), lists.template()]
        );
        return { contact_automations, project_automations, automation_templates };
      },
    },

    {
      name: "makerble_get_automation_options",
      description:
        "What a new automation can use, so you never guess a field name, condition or id. kind 'contact' (give " +
        "project_id): the criteria fields of a Contact Automation on that Project (contact_fields and survey_fields " +
        "by current_field_id, each with its conditions and, for a Ratio Set or scale Indicator, its states; " +
        "other_fields by key, e.g. 'minutes_since_contact_enrolled', with value_unit; relationships; event_states) " +
        "and its actions' choices (surveys with their verdicts, statuses, flags, colleagues, in_app_alert_recipients). " +
        "kind 'project' (give charity_id): a Project Automation's saved_filters, contact_forms, surveys, " +
        "event_formats, colleagues, contact_automation_templates, setting names and default_story_privacy_values.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["contact", "project"] },
          project_id: { type: "number", description: "For kind 'contact'" },
          charity_id: { type: "number", description: "For kind 'project'" },
        },
        required: ["kind"],
      },
      handler: ({ kind, project_id, charity_id }) =>
        kind === "contact"
          ? get("/contact_automations/options", { project_id })
          : get("/project_automations/options", { charity_id }),
    },

    {
      name: "makerble_create_contact_automation",
      description:
        "Create a Contact Automation (AlertTrigger) on a Project: when its Contacts meet the criteria, the actions " +
        "run (it is checked regularly, and acts once per Contact until that alert is resolved). It is the same as " +
        "one made on the Contact Automations page. Automations can email and send Surveys to many Contacts, so " +
        "confirm with the user first and say how many Contacts match. criteria (choose one field): field (an " +
        "other_fields key), current_field_id, relationship_category_id or event_state_id; then condition (a key " +
        "from that field's conditions) and value (minutes for the 'Amount of time' fields), or state_ids (Ratio Set " +
        "states), or text. For field 'survey_verdict_is' give survey_id and verdict_ids. actions (any of): " +
        "send_survey {survey_id, via_email, via_sms, email_message, sms_message, expire}; in_app_alert {message (up " +
        "to 40 characters), recipients, user_ids}; change_status [{status_id or 'removed'}] on this Project; flags " +
        "[{flag_id, description}]. Every id must come from makerble_get_automation_options. active defaults to " +
        "true; send false to save it paused. Requires an editor of the Organisation or of the Project." +
        "\nWorkflow: (1) makerble_list_automations to look for an existing one. (2) makerble_get_automation_options " +
        "kind 'contact'. (3) makerble_create_contact_automation with active false. (4) makerble_preview_automation " +
        "to see who it would act on. (5) After the user approves, makerble_set_automation_active to switch it on.",
      inputSchema: {
        type: "object",
        properties: {
          project_id: { type: "number" },
          active: { type: "boolean", description: "Default true; false saves it paused" },
          criteria: {
            type: "object",
            properties: {
              field: { type: "string", description: "An other_fields key, e.g. 'minutes_since_contact_enrolled'" },
              current_field_id: { type: "number" },
              relationship_category_id: { type: "number" },
              event_state_id: { type: "number" },
              condition: { type: "string" },
              value: { type: "number" },
              state_ids: { type: "array", items: { type: "number" } },
              text: { type: "string" },
              survey_id: { type: "number", description: "For field 'survey_verdict_is'" },
              verdict_ids: { type: "array", items: { type: "number" } },
            },
            required: ["condition"],
          },
          actions: {
            type: "object",
            properties: {
              send_survey: {
                type: "object",
                properties: {
                  survey_id: { type: "number" }, via_email: { type: "boolean" }, via_sms: { type: "boolean" },
                  email_message: { type: "string" }, sms_message: { type: "string" },
                  expire: { type: "boolean", description: "Default true: the link works once" },
                },
                required: ["survey_id"],
              },
              in_app_alert: {
                type: "object",
                properties: {
                  message: { type: "string" },
                  recipients: { type: "array", items: { type: "string", enum: ["beneficiary_workers", "project_editors", "charity_editors", "charity_relationships"] } },
                  user_ids: { type: "array", items: { type: "number" } },
                },
              },
              change_status: { type: "array", items: { type: "object", properties: { status_id: { type: ["number", "string"] } } } },
              flags: { type: "array", items: { type: "object", properties: { flag_id: { type: "number" }, description: { type: "string" } } } },
            },
          },
        },
        required: ["project_id", "criteria"],
      },
      handler: (body) => post("/contact_automations", body),
    },

    {
      name: "makerble_preview_automation",
      description:
        "List the Contacts a Contact Automation would act on if it ran now, paginated (only Contacts you can see). " +
        "It leaves out Contacts it has already acted on and not resolved. Works on a paused automation, so create " +
        "one with active false, preview it, and show the user how many match before switching it on.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Contact Automation ID" },
          page: { type: "number" },
          per_page: { type: "number" },
        },
        required: ["id"],
      },
      handler: ({ id, ...params }) => get(`/contact_automations/${id}/matching_contacts`, params),
    },

    {
      name: "makerble_set_automation_active",
      description:
        "Pause or resume an automation. kind 'contact' (a Contact Automation: paused, it acts on nobody) or " +
        "'project' (a Project Automation: paused, new and edited Projects skip it). Resuming a Contact Automation " +
        "lets it send Surveys and messages to every Contact it matches, so confirm with the user first. Requires " +
        "an editor of the Organisation (or, for a Contact Automation, of its Project).",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["contact", "project"] },
          id: { type: "number" },
          active: { type: "boolean" },
        },
        required: ["kind", "id", "active"],
      },
      handler: ({ kind, id, active }) =>
        post(`/${kind === "contact" ? "contact_automations" : "project_automations"}/${id}/${active ? "resume" : "pause"}`),
    },

    {
      name: "makerble_create_project_automation",
      description:
        "Create a Project Automation: whenever a Project matching its saved project filter is created or edited, " +
        "these settings are copied onto it (Contact forms, statuses, baseline Surveys, Event Formats, Cases, " +
        "default privacy). It is the same as one made on the Project Automations page and goes last in priority. " +
        "saved_filter_id comes from makerble_get_automation_options kind 'project' (a user saves project filters " +
        "on the Projects page). settings: true/false for any of the setting names listed there (any left out take " +
        "the page's own defaults: statuses, Events, Timesheets, Cases and the Survey Progress Board on), " +
        "default_story_privacy, and id lists: contact_form_ids, edit_contact_form_ids, custom_field_category_ids " +
        "(Contact Forms); enrolled_state_baseline_survey_ids, waiting_list_state_baseline_survey_ids, " +
        "alumni_state_baseline_survey_ids, declined_state_baseline_survey_ids, required_story_category_ids, " +
        "required_case_story_category_ids (Surveys); event_category_ids (Event Formats); event_creator_ids " +
        "(colleagues); contact_automation_template_ids. An unknown setting is refused. active defaults to true. " +
        "Requires an editor of the Organisation.",
      inputSchema: {
        type: "object",
        properties: {
          charity_id: { type: "number", description: "The Organisation (Charity) ID" },
          name: { type: "string" },
          saved_filter_id: { type: "number" },
          active: { type: "boolean", description: "Default true; false saves it paused" },
          settings: { type: "object", description: "See the description" },
        },
        required: ["charity_id", "name", "saved_filter_id"],
      },
      handler: (body) => post("/project_automations", body),
    },

    {
      name: "makerble_apply_automation_template",
      description:
        "Apply an Automation Template to a Project: copies its Contact Automation onto the Project, the same as " +
        "'+ Add to Project' on the Automation Templates page. Template IDs from makerble_list_automations kind " +
        "'template'. If the Project hasn't got the template's Survey, or (for an Event criteria) Events switched " +
        "on and its Event Format, it is refused with what to add first. A template can be applied to a Project " +
        "once. active defaults to true; send false to add it paused. Returns the new Contact Automation. Requires " +
        "an editor of the Organisation or the Project, and a Project in the template's Organisation.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "number", description: "The Automation Template ID" },
          project_id: { type: "number" },
          active: { type: "boolean", description: "Default true; false adds it paused" },
        },
        required: ["id", "project_id"],
      },
      handler: ({ id, ...body }) => post(`/automation_templates/${id}/apply`, body),
    },
  ];
}

// ─── Register tools on an MCP Server instance ─────────────────────────────────

export function registerTools(server, tools) {
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map(({ name, description, inputSchema }) => ({
      name, description, inputSchema,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const tool = tools.find((t) => t.name === name);
    if (!tool) {
      throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
    }
    try {
      const result = await tool.handler(args || {});
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      if (err instanceof McpError) throw err;
      throw new McpError(ErrorCode.InternalError, `Tool error: ${err.message}`);
    }
  });
}
