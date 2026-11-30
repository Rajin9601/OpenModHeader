// OpenModHeader popup. It only edits the state in storage.local.
// The background turns the saved state into DNR rules.
import { defaultState, newHeader, validateState, OPERATIONS } from "./rules.js";
// Written by scripts/build.sh (a plain ES module, so no fetch is needed).
import buildInfo from "./build-info.js";

const api = globalThis.browser ?? globalThis.chrome;
const ALL_URLS = { origins: ["<all_urls>"] };
const $ = (id) => document.getElementById(id);

let state = defaultState();

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
}

// Must be called directly from a click handler (Firefox requires a user action).
// In Firefox MV3, host permissions can be missing after install.
function requestHostAccess() {
  return api.permissions.request(ALL_URLS).catch(() => false);
}

function save(write = true) {
  const errors = validateState(state);
  $("errors").replaceChildren(...errors.map((e) =>
    el("div", { textContent: (e.index < 0 ? "URL filter: " : `Row ${e.index + 1}: `) + e.message })));
  document.querySelectorAll(".row").forEach((row, i) =>
    row.classList.toggle("bad", errors.some((e) => e.index === i)));
  $("urlFilter").classList.toggle("bad", errors.some((e) => e.index < 0));
  if (errors.length) {
    $("saved").textContent = "not saved";
    return;
  }
  if (!write) return;
  $("saved").textContent = "saved";
  api.storage.local.set({ state });
}

function renderRows() {
  const rows = state.headers.map((h, i) => {
    const set = (key) => (ev) => {
      h[key] = ev.target.type === "checkbox" ? ev.target.checked : ev.target.value;
      if (key === "operation") renderRows();
      save();
    };
    const op = el("select", { title: "operation" },
      OPERATIONS.map((o) => el("option", { value: o, textContent: o, selected: o === h.operation })));
    op.addEventListener("change", set("operation"));
    const enabled = el("input", { type: "checkbox", checked: h.enabled, title: "enabled" });
    enabled.addEventListener("change", set("enabled"));
    const name = el("input", { type: "text", value: h.name, placeholder: "Header name", spellcheck: false });
    name.addEventListener("input", set("name"));
    const value = el("input", { type: "text", value: h.value, placeholder: "Value", spellcheck: false,
      disabled: h.operation === "remove" });
    value.addEventListener("input", set("value"));
    const filter = el("input", { type: "text", value: h.urlFilter || "", spellcheck: false,
      placeholder: "URL filter (optional)", title: "Overrides the global URL filter for this row" });
    filter.addEventListener("input", set("urlFilter"));
    const del = el("button", { type: "button", textContent: "×", title: "Delete" });
    del.addEventListener("click", () => { state.headers.splice(i, 1); renderRows(); save(); });
    return el("div", { className: "row" }, [enabled, name, value, op, filter, del]);
  });
  $("rows").replaceChildren(...rows);
}

function render() {
  $("enabled").checked = state.enabled;
  $("urlFilter").value = state.urlFilter;
  $("regex").checked = state.regex;
  renderRows();
  save(false); // only show validation errors for the loaded state
}

function showStatus(status) {
  $("perm").hidden = !status || status.hostAccess !== false;
  if (!status) return;
  const parts = [`${status.ruleCount} rule(s) active`];
  if (status.error) parts.push(`browser error: ${status.error}`);
  $("status").textContent = parts.join(" — ");
  $("status").classList.toggle("error", !!status.error);
}

$("enabled").addEventListener("click", (ev) => {
  if (ev.target.checked) requestHostAccess(); // no await before this call
  state.enabled = ev.target.checked;
  save();
});
$("grant").addEventListener("click", () => { requestHostAccess(); });
$("urlFilter").addEventListener("input", (ev) => { state.urlFilter = ev.target.value; save(); });
$("regex").addEventListener("change", (ev) => { state.regex = ev.target.checked; save(); });
$("add").addEventListener("click", () => { state.headers.push(newHeader()); renderRows(); save(); });

// Text only: "v0.2.0 · a1b2c3d" for a CI build, "v0.2.0 · local build" otherwise.
// This is what the package claims about itself, not a proof.
function showBuildInfo(info) {
  const ci = info.run_url && info.commit;
  $("build").textContent = `v${info.version} · ${ci ? info.commit.slice(0, 7) : "local build"}`;
  $("build").title = [info.tag, info.commit, info.built_at].filter(Boolean).join(" ");
}
showBuildInfo(buildInfo);

api.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.status) showStatus(changes.status.newValue);
});

(async () => {
  const { state: saved, status } = await api.storage.local.get(["state", "status"]);
  state = { ...defaultState(), ...(saved || {}) };
  render();
  const hostAccess = await api.permissions.contains(ALL_URLS);
  showStatus({ ruleCount: 0, ...(status || {}), hostAccess });
})();
