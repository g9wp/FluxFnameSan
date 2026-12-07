import assert from "node:assert/strict";
import { test } from "node:test";
import type { SanitizeOptions } from "./sanitize.ts";
import {
  charLength,
  deriveNameFromUrl,
  isProblematicName,
  isValidPatchName,
  sanitizeFilename,
  splitExtension,
  utf8Length,
} from "./sanitize.ts";
import { DEFAULT_OPTIONS, readOptions } from "./settings.ts";

function options(overrides: Partial<SanitizeOptions> = {}): SanitizeOptions {
  return { ...DEFAULT_OPTIONS, ...overrides };
}

test("full-width mode maps every Windows-illegal character", () => {
  const input = 'a<b>c:d"e/f\\g|h?i*j.txt';
  assert.equal(
    sanitizeFilename(input, options()),
    "a＜b＞c：d＂e／f＼g｜h？i＊j.txt",
  );
});

test("replace mode uses the configured replacement", () => {
  assert.equal(
    sanitizeFilename('a<b>c:d"e/f\\g|h?i*j.txt', options({ illegalMode: "replace" })),
    "a_b_c_d_e_f_g_h_i_j.txt",
  );
  assert.equal(
    sanitizeFilename("a?b*c.txt", options({ illegalMode: "replace", replacement: "-" })),
    "a-b-c.txt",
  );
});

test("remove mode deletes illegal characters", () => {
  assert.equal(
    sanitizeFilename('a<b>c:d"e/f\\g|h?i*j.txt', options({ illegalMode: "remove" })),
    "abcdefghij.txt",
  );
});

test("control characters are removed or replaced", () => {
  assert.equal(sanitizeFilename("a\u0000b\nc.txt", options()), "abc.txt");
  assert.equal(
    sanitizeFilename("a\u0000b\nc.txt", options({ controlMode: "replace" })),
    "a_b_c.txt",
  );
  assert.equal(sanitizeFilename("invoice\u202Efdp.exe", options()), "invoicefdp.exe");
});

test("dots and edge whitespace are normalised", () => {
  assert.equal(sanitizeFilename("...file...", options()), "file");
  assert.equal(sanitizeFilename("  file  ", options()), "file");
  assert.equal(sanitizeFilename("a..b..c.txt", options()), "a.b.c.txt");
  assert.equal(sanitizeFilename("...", options()), "download");
});

test("Windows reserved device names get a leading underscore", () => {
  assert.equal(sanitizeFilename("CON", options()), "_CON");
  assert.equal(sanitizeFilename("NUL.txt", options()), "_NUL.txt");
  assert.equal(sanitizeFilename("com1", options()), "_com1");
  assert.equal(sanitizeFilename("CONSOLE.txt", options()), "CONSOLE.txt");
  assert.equal(sanitizeFilename("CON", options({ windowsReserved: false })), "CON");
});

test("names under the byte limit are untouched", () => {
  const input = `${"a".repeat(176)}.txt`; // 180 bytes
  assert.equal(sanitizeFilename(input, options()), input);
  assert.equal(utf8Length(input), 180);
});

test("long ASCII names keep head/tail bytes and preserve the extension", () => {
  const out = sanitizeFilename(`${"a".repeat(1000)}.bin`, options());
  assert.equal(out, `${"a".repeat(75)}…${"a".repeat(30)}.bin`);
  assert.equal(utf8Length(out), 75 + 3 + 30 + 4);
});

test("truncation keeps .tar.gz together", () => {
  assert.deepEqual(splitExtension("archive.tar.gz", true), {
    stem: "archive",
    ext: ".tar.gz",
  });
  const out = sanitizeFilename(`${"x".repeat(300)}.tar.gz`, options());
  assert.ok(out.endsWith(".tar.gz"));
  assert.ok(utf8Length(out) <= 180, `bytes ${utf8Length(out)}`);
});

test("CJK names are truncated by bytes without splitting characters", () => {
  const name = `${"文件".repeat(500)}.mp4`;
  const out = sanitizeFilename(name, options());
  assert.ok(utf8Length(out) <= 180, `bytes ${utf8Length(out)}`);
  assert.ok(out.endsWith(".mp4"));
  assert.ok(out.includes("…"));
  const [head = "", tailWithExt = ""] = out.split("…");
  const tail = tailWithExt.slice(0, -4);
  assert.equal(utf8Length(head), 75);
  assert.equal(utf8Length(tail), 30);
  assert.equal(charLength(head), 25);
  assert.equal(charLength(tail), 10);
});

test("head byte budget stops before a character that would cross it", () => {
  const out = sanitizeFilename(
    `${"永".repeat(100)}.txt`,
    options({ maxBytes: 60, headBytes: 10, tailBytes: 10 }),
  );
  const [head = "", tailWithExt = ""] = out.split("…");
  const tail = tailWithExt.slice(0, -4);
  assert.equal(utf8Length(head), 9); // 10-byte budget, 3 bytes/char -> 3 chars
  assert.equal(charLength(head), 3);
  assert.equal(utf8Length(tail), 9);
  assert.equal(charLength(tail), 3);
  assert.ok(utf8Length(out) <= 60);
});

test("head/tail byte budgets are scaled down to the total budget", () => {
  const out = sanitizeFilename(
    `${"a".repeat(100)}.txt`,
    options({ maxBytes: 40, headBytes: 75, tailBytes: 30 }),
  );
  assert.ok(utf8Length(out) <= 40, `bytes ${utf8Length(out)}`);
  assert.ok(out.startsWith("a".repeat(23)));
  assert.ok(out.endsWith(`${"a".repeat(10)}.txt`));
});

test("UTF-8 byte limit applies when truncation is disabled", () => {
  const out = sanitizeFilename(
    "永".repeat(50) + ".mp4",
    options({ truncate: false, maxBytes: 100 }),
  );
  assert.ok(utf8Length(out) <= 100, `bytes ${utf8Length(out)}`);
  assert.ok(out.endsWith(".mp4"));
  assert.equal(charLength(out), 32 + 4);
});

test("preserveExtension false allows the suffix to be truncated", () => {
  const out = sanitizeFilename(
    `prefix-${"z".repeat(100)}.verylongextension`,
    options({ preserveExtension: false, maxBytes: 60 }),
  );
  assert.ok(!out.endsWith(".verylongextension"));
  assert.ok(utf8Length(out) <= 60, `bytes ${utf8Length(out)}`);
});

test("a tiny byte budget trims an oversized extension", () => {
  const out = sanitizeFilename("a.verylongext", options({ maxBytes: 16 }));
  assert.ok(utf8Length(out) <= 16, `${out} (${utf8Length(out)} bytes)`);
});

test("URL path candidates are percent-decoded", () => {
  assert.equal(
    deriveNameFromUrl("https://example.com/files/a%3Fb%2Ac.txt?token=1#x"),
    "a?b*c.txt",
  );
  assert.equal(deriveNameFromUrl("https://example.com/download"), "download");
  assert.equal(deriveNameFromUrl("https://example.com/"), null);
});

test("URL query disposition takes precedence over the path", () => {
  const url =
    "https://example.com/get?response-content-disposition=" +
    "attachment%3B%20filename%3D%22%E6%8A%A5%E5%91%8A%3F.pdf%22";
  assert.equal(deriveNameFromUrl(url), "报告?.pdf");
});

test("isProblematicName follows the rules", () => {
  assert.equal(isProblematicName("clean.txt", options()), false);
  assert.equal(isProblematicName("a?b.txt", options()), true);
  assert.equal(isProblematicName("a..b.txt", options()), true);
  assert.equal(isProblematicName("CON", options()), true);
  assert.equal(isProblematicName(`${"a".repeat(200)}.txt`, options()), true);
  assert.equal(isProblematicName("a?b.txt", options({ illegalMode: "remove" })), true);
});

test("sanitized output always passes the engine fileName rules", () => {
  const inputs = [
    'a/b\\c..d?e*f:g"h<i>j|k',
    "\u0000\u0001\u202E",
    "CON",
    `${"x".repeat(400)}`,
    "..leading",
    "trailing..",
    "文件/报告?*",
  ];
  for (const input of inputs) {
    const out = sanitizeFilename(input, options());
    assert.ok(isValidPatchName(out), `${JSON.stringify(input)} -> ${JSON.stringify(out)}`);
    assert.ok(!out.includes(".."));
    assert.ok(!out.includes("/") && !out.includes("\\"));
    assert.ok(utf8Length(out) <= 180, `${JSON.stringify(input)} -> ${utf8Length(out)} bytes`);
  }
});

test("separator can be empty and head can be zero", () => {
  const out = sanitizeFilename(
    `${"a".repeat(300)}.txt`,
    options({ separator: "", headBytes: 0, tailBytes: 10 }),
  );
  assert.equal(out, `${"a".repeat(10)}.txt`);
});

test("readOptions clamps numbers and cleans decorations", () => {
  assert.deepEqual(readOptions({}), DEFAULT_OPTIONS);
  assert.equal(readOptions({ maxBytes: "999" }).maxBytes, 200);
  assert.equal(readOptions({ headBytes: "999" }).headBytes, 200);
  assert.equal(readOptions({ tailBytes: "1" }).tailBytes, 1);
  assert.equal(readOptions({ enabled: "false" }).enabled, false);
  assert.equal(readOptions({ replacement: "?" }).replacement, "_");
  assert.equal(readOptions({ separator: "/" }).separator, "");
  assert.equal(readOptions({ illegalMode: "bogus" }).illegalMode, "fullwidth");
  assert.equal(readOptions({ urlFallback: "always" }).urlFallback, "always");
});
