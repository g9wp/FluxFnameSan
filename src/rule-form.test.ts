import assert from "node:assert/strict";
import { test } from "node:test";
import type { UrlRuleRecord } from "./rules.ts";
import {
  emptyRuleForm,
  formFromRecord,
  recordFromForm,
} from "./rule-form.ts";

test("empty form requires at least one URL", () => {
  const result = recordFromForm(emptyRuleForm());
  assert.equal(result.record, null);
  assert.match(result.error ?? "", /至少一个 URL/);
});

test("recordFromForm splits URLs by line, trims, and deduplicates", () => {
  const form = emptyRuleForm();
  form.matchText = " *://a.example/* \n\n*://b.example/*\n*://a.example/* ";
  const result = recordFromForm(form);
  assert.equal(result.error, null);
  assert.deepEqual(result.record!.match, ["*://a.example/*", "*://b.example/*"]);
});

test("recordFromForm only stores overridden fields", () => {
  const form = emptyRuleForm();
  form.matchText = "*://a.example/*";
  form.maxBytes = "120";
  form.enabled = "false";
  form.replacementMode = "custom";
  form.replacement = "";
  form.separatorMode = "custom";
  form.separator = "~";
  const result = recordFromForm(form);
  assert.equal(result.error, null);
  const record = result.record!;
  assert.equal(record.maxBytes, 120);
  assert.equal(record.enabled, false);
  assert.equal(record.replacement, "");
  assert.equal(record.separator, "~");
  assert.equal("headBytes" in record, false);
  assert.equal("illegalMode" in record, false);
});

test("formFromRecord and recordFromForm round-trip every field", () => {
  const original: UrlRuleRecord = {
    match: ["*://a.example/*", "*://b.example/*"],
    note: "test",
    enabled: false,
    illegalMode: "replace",
    replacement: "-",
    controlMode: "replace",
    truncate: false,
    maxBytes: 120,
    headBytes: 50,
    tailBytes: 20,
    separator: "~",
    preserveExtension: false,
    windowsReserved: false,
    trimEdges: false,
    urlFallback: "always",
    logChanges: true,
  };
  const roundTrip = recordFromForm(formFromRecord(original)).record!;
  assert.deepEqual(roundTrip, original);
});

test("formFromRecord maps missing fields to inherit", () => {
  const form = formFromRecord({ match: ["*://a/*"], note: "" });
  assert.equal(form.enabled, "inherit");
  assert.equal(form.illegalMode, "inherit");
  assert.equal(form.replacementMode, "inherit");
  assert.equal(form.truncate, "inherit");
  assert.equal(form.maxBytes, "");
  assert.equal(form.separatorMode, "inherit");
  assert.equal(form.urlFallback, "inherit");
});

test("recordFromForm reports invalid numeric overrides", () => {
  const form = emptyRuleForm();
  form.matchText = "*://a/*";
  form.maxBytes = "999";
  const range = recordFromForm(form);
  assert.equal(range.record, null);
  assert.match(range.error ?? "", /maxBytes/);

  form.maxBytes = "abc";
  const notNumber = recordFromForm(form);
  assert.equal(notNumber.record, null);
  assert.match(notNumber.error ?? "", /not|不是有效数字|maxBytes/);
});

test("recordFromForm rejects too many match patterns", () => {
  const form = emptyRuleForm();
  form.matchText = Array.from({ length: 51 }, (_, i) => `*://${i}.example/*`).join("\n");
  const result = recordFromForm(form);
  assert.equal(result.record, null);
  assert.match(result.error ?? "", /最多/);
});
