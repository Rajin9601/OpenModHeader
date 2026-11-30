import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildRules, validateState, validateHeaderName, validateFilter, defaultState, RESOURCE_TYPES,
} from "../common/rules.js";

const RT = RESOURCE_TYPES.chrome;
const st = (over = {}) => ({ ...defaultState(), enabled: true, ...over });
const hdr = (over = {}) => ({ enabled: true, name: "X-Test", value: "1", operation: "set", urlFilter: "", ...over });

test("OFF builds no rules", () => {
  assert.deepEqual(buildRules(st({ enabled: false, headers: [hdr()] }), RT), []);
});

test("set rule covers all resource types including main_frame", () => {
  const [r] = buildRules(st({ headers: [hdr()] }), RT);
  assert.equal(r.id, 1);
  assert.equal(r.action.type, "modifyHeaders");
  assert.deepEqual(r.action.requestHeaders, [{ header: "X-Test", operation: "set", value: "1" }]);
  assert.deepEqual(r.condition.resourceTypes, RT);
  assert.ok(r.condition.resourceTypes.includes("main_frame"));
  assert.equal(r.condition.urlFilter, undefined);
  assert.equal(r.condition.regexFilter, undefined);
});

test("both browser lists include main_frame and sub_frame", () => {
  for (const list of Object.values(RESOURCE_TYPES)) {
    assert.ok(list.includes("main_frame") && list.includes("sub_frame"));
    assert.equal(new Set(list).size, list.length);
  }
});

test("remove rule has no value", () => {
  const [r] = buildRules(st({ headers: [hdr({ operation: "remove", value: "ignored" })] }), RT);
  assert.deepEqual(r.action.requestHeaders, [{ header: "X-Test", operation: "remove" }]);
});

test("disabled and blank rows are skipped; ids are sequential", () => {
  const rules = buildRules(st({ headers: [
    hdr({ name: "A" }), hdr({ name: "B", enabled: false }), hdr({ name: "", value: "" }), hdr({ name: "C" }),
  ] }), RT);
  assert.deepEqual(rules.map((r) => r.id), [1, 2]);
  assert.deepEqual(rules.map((r) => r.action.requestHeaders[0].header), ["A", "C"]);
  assert.ok(rules[0].priority > rules[1].priority, "earlier row wins");
});

test("global urlFilter and per-row override", () => {
  const rules = buildRules(st({ urlFilter: "||example.com^", headers: [
    hdr({ name: "A" }), hdr({ name: "B", urlFilter: "||api.example.org/v1/" }),
  ] }), RT);
  assert.equal(rules[0].condition.urlFilter, "||example.com^");
  assert.equal(rules[1].condition.urlFilter, "||api.example.org/v1/");
});

test("regex mode uses regexFilter", () => {
  const [r] = buildRules(st({ regex: true, urlFilter: "^https://(a|b)\\.example\\.com/", headers: [hdr()] }), RT);
  assert.equal(r.condition.regexFilter, "^https://(a|b)\\.example\\.com/");
  assert.equal(r.condition.urlFilter, undefined);
});

test("header name validation follows RFC 7230 token", () => {
  for (const ok of ["X-Test", "x_y", "Authorization", "a!#$%&'*+-.^_`|~9"]) assert.equal(validateHeaderName(ok), null, ok);
  for (const bad of ["", "X Test", "X:Test", "X(Test)", "Ü", "a/b", 'a"b']) assert.ok(validateHeaderName(bad), bad);
});

test("invalid state throws instead of building rules", () => {
  assert.throws(() => buildRules(st({ headers: [hdr({ name: "bad name" })] }), RT), /Invalid header name/);
  assert.throws(() => buildRules(st({ headers: [hdr({ value: "a\r\nInjected: 1" })] }), RT), /control character/);
  assert.throws(() => buildRules(st({ regex: true, urlFilter: "(", headers: [hdr()] }), RT), /Invalid regex/);
  assert.throws(() => buildRules(st({ headers: [hdr({ operation: "append" })] }), RT), /Unknown operation/);
  assert.throws(() => buildRules(st({ headers: [hdr()] }), []), /resourceTypes/);
});

test("invalid rows are reported even when OFF", () => {
  const errs = validateState({ ...defaultState(), headers: [hdr({ name: "a b" })] });
  assert.equal(errs.length, 1);
  assert.equal(errs[0].index, 0);
});

test("urlFilter checks", () => {
  assert.equal(validateFilter("", false), null);
  assert.equal(validateFilter("||example.com^", false), null);
  assert.ok(validateFilter("||*.example.com", false));
  assert.ok(validateFilter("||exämple.com", false));
});
