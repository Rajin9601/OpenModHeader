// OpenModHeader: pure rule building and validation.
// No browser APIs here, so this file can be tested with `node --test`.

// If a DNR rule has no resourceTypes and no excludedResourceTypes, it matches
// every type EXCEPT "main_frame". To also change top-level page loads we list
// every type explicitly. The two browsers accept different enums, and an
// unknown value makes the whole update fail, so there is one list per browser.
//   Chrome:  developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#type-ResourceType
//   Firefox: MDN declarativeNetRequest/ResourceType + browser-compat-data
//            ("json" needs Firefox 135+; "webbundle"/"webtransport" are Chrome only)
export const RESOURCE_TYPES = {
  chrome: [
    "main_frame", "sub_frame", "stylesheet", "script", "image", "font",
    "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket",
    "webtransport", "webbundle", "other",
  ],
  firefox: [
    "main_frame", "sub_frame", "stylesheet", "script", "image", "imageset",
    "font", "object", "object_subrequest", "xmlhttprequest", "ping", "beacon",
    "csp_report", "media", "websocket", "web_manifest", "xml_dtd", "xslt",
    "speculative", "json", "other",
  ],
};

export const OPERATIONS = ["set", "remove"];

// RFC 7230 section 3.2.6: token = 1*tchar
const TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// Header value: no control characters except horizontal tab.
const BAD_VALUE_RE = /[\x00-\x08\x0A-\x1F\x7F]/;
const ASCII_RE = /^[\x20-\x7E]*$/;

export function defaultState() {
  return { enabled: false, urlFilter: "", regex: false, headers: [] };
}

export function newHeader() {
  return { enabled: true, name: "", value: "", operation: "set", urlFilter: "" };
}

// A row with no name and no value is a placeholder: it is kept but ignored.
export function isBlank(h) {
  return !h.name.trim() && !h.value && !(h.urlFilter || "").trim();
}

export function validateHeaderName(name) {
  if (!name) return "Header name is empty";
  if (!TOKEN_RE.test(name)) return `Invalid header name "${name}" (RFC 7230 token characters only)`;
  return null;
}

export function validateHeaderValue(value) {
  if (typeof value !== "string") return "Header value must be text";
  if (BAD_VALUE_RE.test(value)) return "Header value has a control character (CR, LF, NUL, ...)";
  return null;
}

export function validateFilter(filter, regex) {
  if (filter === "") return null; // empty = all URLs
  if (!ASCII_RE.test(filter)) return "URL filter must be printable ASCII (use punycode / %-encoding)";
  if (regex) {
    // Browsers use RE2-like engines; this only catches plain syntax errors.
    // The background also asks the browser via isRegexSupported().
    try { new RegExp(filter); } catch (e) { return `Invalid regex: ${e.message}`; }
    return null;
  }
  if (filter.startsWith("||*")) return 'urlFilter may not start with "||*" (use "*" instead)';
  return null;
}

// Returns a list of { index, message }. index = -1 means the global filter.
export function validateState(state) {
  const errors = [];
  const gf = (state.urlFilter || "").trim();
  const ge = validateFilter(gf, !!state.regex);
  if (ge) errors.push({ index: -1, message: ge });
  state.headers.forEach((h, i) => {
    if (isBlank(h)) return;
    const name = h.name.trim();
    const msgs = [validateHeaderName(name)];
    if (!OPERATIONS.includes(h.operation)) msgs.push(`Unknown operation "${h.operation}"`);
    if (h.operation === "set") msgs.push(validateHeaderValue(h.value));
    msgs.push(validateFilter((h.urlFilter || "").trim(), !!state.regex));
    for (const m of msgs) if (m) errors.push({ index: i, message: m });
  });
  return errors;
}

// Builds the full DNR dynamic rule list for a state. Returns [] when OFF.
// One rule per active header row; rule id = position + 1.
// Rows higher in the list get a higher priority, so they win when two rows
// touch the same header (DNR applies higher priority modifyHeaders first).
export function buildRules(state, resourceTypes) {
  if (!Array.isArray(resourceTypes) || resourceTypes.length === 0) {
    throw new Error("resourceTypes must be a non-empty list");
  }
  const errors = validateState(state);
  if (errors.length) throw new Error(errors.map((e) => e.message).join("; "));
  if (!state.enabled) return [];

  const active = state.headers.filter((h) => h.enabled && !isBlank(h));
  return active.map((h, i) => {
    const condition = { resourceTypes: [...resourceTypes] };
    const filter = (h.urlFilter || "").trim() || (state.urlFilter || "").trim();
    if (filter) condition[state.regex ? "regexFilter" : "urlFilter"] = filter;

    const mod = { header: h.name.trim(), operation: h.operation };
    if (h.operation === "set") mod.value = h.value; // "remove" must not have a value
    return {
      id: i + 1,
      priority: active.length - i,
      action: { type: "modifyHeaders", requestHeaders: [mod] },
      condition,
    };
  });
}

// All regex strings that buildRules would use (for isRegexSupported checks).
export function regexFilters(rules) {
  return rules.map((r) => r.condition.regexFilter).filter(Boolean);
}
