// OpenModHeader background (Chrome: service worker, Firefox: event page).
// It reads the saved state from storage.local and turns it into DNR dynamic
// rules. The browser applies the rules; this code never sees any request.
import { buildRules, defaultState, regexFilters, RESOURCE_TYPES } from "./rules.js";

const api = globalThis.browser ?? globalThis.chrome;
const dnr = api.declarativeNetRequest;
const ALL_URLS = { origins: ["<all_urls>"] };
const isFirefox = api.runtime.getURL("").startsWith("moz-extension:");
const resourceTypes = isFirefox ? RESOURCE_TYPES.firefox : RESOURCE_TYPES.chrome;

async function loadState() {
  const { state } = await api.storage.local.get("state");
  return { ...defaultState(), ...(state || {}) };
}

async function setStatus(status) {
  await api.storage.local.set({ status: { ...status, at: Date.now() } });
}

async function replaceRules(addRules) {
  const old = await dnr.getDynamicRules();
  await dnr.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules });
}

async function apply() {
  const state = await loadState();
  const hostAccess = await api.permissions.contains(ALL_URLS);
  let rules = [];
  let error = null;
  try {
    rules = buildRules(state, resourceTypes);
    for (const regex of regexFilters(rules)) {
      const res = await dnr.isRegexSupported({ regex });
      if (!res.isSupported) throw new Error(`Regex not supported (${res.reason}): ${regex}`);
    }
    await replaceRules(rules);
  } catch (e) {
    error = String(e?.message || e);
    rules = [];
    // Fail closed: never leave old rules active after a failed update.
    try { await replaceRules([]); } catch (_) { /* nothing more we can do */ }
  }
  await api.action.setBadgeText({ text: state.enabled ? "ON" : "" });
  await api.action.setBadgeBackgroundColor({ color: error ? "#b00020" : "#2e7d32" });
  await setStatus({ error, hostAccess, ruleCount: rules.length });
}

// Run updates one after another, never in parallel.
let queue = Promise.resolve();
function schedule() {
  queue = queue.then(apply, apply);
  return queue;
}

api.runtime.onInstalled.addListener(schedule);
api.runtime.onStartup.addListener(schedule);
api.permissions.onAdded.addListener(schedule);
api.permissions.onRemoved.addListener(schedule);
api.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.state) schedule();
});
