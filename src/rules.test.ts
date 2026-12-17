import assert from "node:assert/strict";
import { test } from "node:test";
import {
  globMatch,
  matchUrlRule,
  parseRuleRecords,
  parseUrlRules,
} from "./rules.ts";
import { DEFAULT_OPTIONS, readOptions } from "./settings.ts";

function base() {
  return { ...DEFAULT_OPTIONS };
}

test("globMatch follows the manifest URL pattern semantics", () => {
  assert.equal(globMatch("*://www.youtube.com/watch*", "https://www.youtube.com/watch?v=abc"), true);
  assert.equal(globMatch("https://x.com/a", "https://x.com/a"), true);
  assert.equal(globMatch("https://x.com/a", "https://x.com/ab"), false);
  assert.equal(globMatch("*://x.com/*", "https://y.com/a"), false);
  assert.equal(globMatch("youtube.com/*", "https://www.youtube.com/watch?v=abc"), false);
  assert.equal(globMatch("*", "anything://goes/here"), true);
  assert.equal(globMatch("*EXAMPLE.com/*", "https://example.COM/file"), true);
  assert.equal(globMatch("*end", "https://x/end"), true);
  assert.equal(globMatch("start*", "start://x/start"), true);
  assert.equal(globMatch("start*", "https://x/start"), false);
  assert.equal(globMatch("a*b*c", "aYYbZZc"), true);
  assert.equal(globMatch("a*b*c", "aYYcZZb"), false);
  assert.equal(globMatch("a*a", "a"), false);
  assert.equal(globMatch("a*a", "aa"), true);
  assert.equal(globMatch("a*a", "aaa"), true);
  assert.equal(globMatch("ab*bc", "abc"), false);
  assert.equal(globMatch("ab*bc", "abbc"), true);
  assert.equal(globMatch("*?x*", "https://x/a?x=1"), true);
});

test("parseUrlRules handles empty and malformed JSON", () => {
  assert.deepEqual(parseUrlRules("", base()), { rules: [], errors: [] });
  assert.deepEqual(parseUrlRules("   ", base()), { rules: [], errors: [] });

  const invalid = parseUrlRules("{not json", base());
  assert.equal(invalid.rules.length, 0);
  assert.equal(invalid.errors.length, 1);

  const notArray = parseUrlRules("{}", base());
  assert.equal(notArray.rules.length, 0);
  assert.match(notArray.errors[0]!, /JSON 数组/);
});

test("parseUrlRules merges overrides over the global options", () => {
  const raw = JSON.stringify([
    {
      match: ["*://example.com/*"],
      note: "example",
      maxBytes: 120,
      headBytes: 50,
      tailBytes: 20,
      illegalMode: "replace",
      replacement: "-",
      preserveExtension: false,
    },
  ]);
  const parsed = parseUrlRules(raw, base());
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rules.length, 1);
  const rule = parsed.rules[0]!;
  assert.deepEqual(rule.match, ["*://example.com/*"]);
  assert.equal(rule.note, "example");
  assert.equal(rule.options.maxBytes, 120);
  assert.equal(rule.options.headBytes, 50);
  assert.equal(rule.options.tailBytes, 20);
  assert.equal(rule.options.illegalMode, "replace");
  assert.equal(rule.options.replacement, "-");
  assert.equal(rule.options.preserveExtension, false);
  // Unset fields inherit the global settings.
  assert.equal(rule.options.truncate, base().truncate);
  assert.equal(rule.options.separator, base().separator);
  assert.equal(rule.options.urlFallback, base().urlFallback);
});

test("parseUrlRules accepts a string match, arrays, and enabled:false", () => {
  const raw = JSON.stringify([
    { match: "*://a.example/*", enabled: false },
    { match: ["*://b.example/*", "*://c.example/*"], maxBytes: 60 },
  ]);
  const parsed = parseUrlRules(raw, base());
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rules.length, 2);
  assert.deepEqual(parsed.rules[0]!.match, ["*://a.example/*"]);
  assert.equal(parsed.rules[0]!.options.enabled, false);
  assert.deepEqual(parsed.rules[1]!.match, ["*://b.example/*", "*://c.example/*"]);
  assert.equal(parsed.rules[1]!.options.maxBytes, 60);
});

test("parseUrlRules skips invalid entries and clamps valid overrides", () => {
  const raw = JSON.stringify([
    { maxBytes: 120 }, // missing match
    "not an object",
    { match: "*://x/*", maxBytes: 999, illegalMode: "bogus" },
  ]);
  const parsed = parseUrlRules(raw, base());
  assert.equal(parsed.rules.length, 1);
  assert.equal(parsed.errors.length, 2);
  assert.equal(parsed.rules[0]!.options.maxBytes, 200);
  assert.equal(parsed.rules[0]!.options.illegalMode, base().illegalMode);
});

test("readOptions inherits every unset field from the base", () => {
  const global = readOptions({ maxBytes: "150", headBytes: "60", separator: "~" });
  const derived = readOptions({ tailBytes: "20", replacement: "-" }, global);
  assert.equal(derived.maxBytes, 150);
  assert.equal(derived.headBytes, 60);
  assert.equal(derived.separator, "~");
  assert.equal(derived.tailBytes, 20);
  assert.equal(derived.replacement, "-");
  assert.equal(derived.illegalMode, global.illegalMode);
});

test("matchUrlRule checks both URLs and returns the first match", () => {
  const parsed = parseUrlRules(
    JSON.stringify([
      { match: "*://page.example/*", note: "page", maxBytes: 60 },
      { match: "*://cdn.example/*", note: "cdn", maxBytes: 80 },
      { match: "*", note: "fallback", maxBytes: 100 },
    ]),
    base(),
  );
  assert.equal(parsed.errors.length, 0);
  const rules = parsed.rules;

  const bySource = matchUrlRule(rules, ["https://page.example/watch", "https://cdn.example/file"]);
  assert.equal(bySource?.note, "page");

  const byCurrent = matchUrlRule(rules, ["https://page2.example/watch", "https://cdn.example/file"]);
  assert.equal(byCurrent?.note, "cdn");

  const fallback = matchUrlRule(rules, ["https://other.example/file"]);
  assert.equal(fallback?.note, "fallback");

  assert.equal(matchUrlRule([], ["https://x/"]), null);
  assert.equal(matchUrlRule(rules, []), null);
});

test("parseRuleRecords keeps known overrides and drops unknown fields", () => {
  const raw = JSON.stringify([
    {
      match: "*://x/*",
      note: "x",
      maxBytes: 90,
      enabled: false,
      junk: 1,
      nested: { a: 1 },
    },
  ]);
  const parsed = parseRuleRecords(raw);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.records.length, 1);
  const record = parsed.records[0]!;
  assert.deepEqual(record.match, ["*://x/*"]);
  assert.equal(record.note, "x");
  assert.equal(record.maxBytes, 90);
  assert.equal(record.enabled, false);
  assert.equal(record.junk, undefined);
  assert.equal(record.nested, undefined);

  assert.deepEqual(parseRuleRecords(null), { records: [], errors: [] });
});
