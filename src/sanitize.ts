/**
 * Pure filename sanitizing rules for the FluxDown plugin.
 *
 * The engine already replaces Windows-illegal characters with `_` and cuts names
 * to 200 UTF-8 bytes right before writing the file. This module runs *before*
 * that: it lets the user choose full-width replacements, a custom replacement
 * character (or deletion), and a head/tail truncation rule.
 *
 * Everything here is deliberately dependency-free: plugin scripts run in a
 * bare QuickJS context without `URL`, `TextEncoder` or `Intl`.
 */

export type IllegalMode = "fullwidth" | "replace" | "remove";
export type ControlMode = "remove" | "replace";
export type UrlFallbackMode = "off" | "dirty" | "always";

export interface SanitizeOptions {
  /** Master switch; when false the interceptor never touches a task. */
  enabled: boolean;
  /** How `/ \ : * ? " < > |` are handled. */
  illegalMode: IllegalMode;
  /** Replacement text for `illegalMode: "replace"` and `controlMode: "replace"`. */
  replacement: string;
  /** How C0/C1 control characters and bidi overrides are handled. */
  controlMode: ControlMode;
  /** Enable the head/tail truncation rule. */
  truncate: boolean;
  /** Maximum total length in UTF-8 bytes, including extension and separator. */
  maxBytes: number;
  /** Bytes kept from the front of the stem, rounded down to a character boundary. */
  headBytes: number;
  /** Bytes kept from the end of the stem, rounded down to a character boundary. */
  tailBytes: number;
  /** Inserted between the kept head and tail, e.g. `…` or `~`. May be empty. */
  separator: string;
  /** Keep the file extension intact when truncating. */
  preserveExtension: boolean;
  /** Avoid Windows device names (CON, NUL, COM1, …) by prefixing `_`. */
  windowsReserved: boolean;
  /** Strip leading/trailing dots and spaces, as Windows does. */
  trimEdges: boolean;
  /**
   * When a task has no name yet (a plain URL download), derive one from the URL
   * and sanitize it: `off` = never, `dirty` = only when the URL name would be
   * changed by the rules, `always` = always pre-empt the server-provided name.
   */
  urlFallback: UrlFallbackMode;
  /** Write one log line per renamed task. */
  logChanges: boolean;
}

/** Characters that Windows forbids in a file name. */
const ILLEGAL_CHARS = new Set(["/", "\\", ":", "*", "?", '"', "<", ">", "|"]);

/** The same mapping as `@g9wp/stdx`'s `toFullWidth`. */
const FULL_WIDTH: Record<string, string> = {
  "/": "／",
  "\\": "＼",
  ":": "：",
  "*": "＊",
  "?": "？",
  '"': "＂",
  "<": "＜",
  ">": "＞",
  "|": "｜",
};

/** Windows device names. Comparison is case-insensitive on the first stem. */
const RESERVED_NAMES = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "CLOCK$",
  "CONIN$",
  "CONOUT$",
  "COM1",
  "COM2",
  "COM3",
  "COM4",
  "COM5",
  "COM6",
  "COM7",
  "COM8",
  "COM9",
  "LPT1",
  "LPT2",
  "LPT3",
  "LPT4",
  "LPT5",
  "LPT6",
  "LPT7",
  "LPT8",
  "LPT9",
]);

const DEFAULT_NAME = "download";

/** UTF-8 byte length without `TextEncoder` (not available in QuickJS). */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x7f) bytes += 1;
    else if (cp <= 0x7ff) bytes += 2;
    else if (cp <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

/** Unicode code-point count (so an emoji counts as one character). */
export function charLength(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

function isControlChar(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    cp <= 0x1f ||
    cp === 0x7f ||
    (cp >= 0x80 && cp <= 0x9f) ||
    // Bidi overrides used to disguise an extension; the host also strips these.
    cp === 0x061c ||
    cp === 0x200e ||
    cp === 0x200f ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069)
  );
}

/** Zero-width characters that only create look-alike names. */
function isInvisibleChar(ch: string): boolean {
  return ch === "\uFEFF" || ch === "\u200B";
}

function replaceIllegalChars(name: string, options: SanitizeOptions): string {
  const replaceWith = options.illegalMode === "replace" ? options.replacement : "";
  const controlWith =
    options.controlMode === "replace" ? options.replacement || "_" : "";
  let out = "";
  for (const ch of name) {
    if (ILLEGAL_CHARS.has(ch)) {
      out += options.illegalMode === "fullwidth" ? (FULL_WIDTH[ch] ?? "_") : replaceWith;
    } else if (isInvisibleChar(ch)) {
      // Drop silently, matching the engine.
    } else if (isControlChar(ch)) {
      out += controlWith;
    } else {
      out += ch;
    }
  }
  return out;
}

function trimEdges(name: string): string {
  return name.replace(/^[. ]+/u, "").replace(/[. ]+$/u, "");
}

function collapseDots(name: string): string {
  // The engine rejects any name containing `..`; a single dot is enough.
  return name.replace(/\.{2,}/gu, ".");
}

function stemOf(name: string): string {
  const dot = name.indexOf(".");
  return dot < 0 ? name : name.slice(0, dot);
}

function isReservedName(name: string): boolean {
  return RESERVED_NAMES.has(stemOf(name).toUpperCase());
}

function avoidReservedName(name: string): string {
  return isReservedName(name) ? `_${name}` : name;
}

interface SplitName {
  stem: string;
  ext: string;
}

/** Split a plausible extension (`.mp4`, `.tar.gz`) from the stem. */
export function splitExtension(name: string, preserveExtension: boolean): SplitName {
  if (!preserveExtension) return { stem: name, ext: "" };
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return { stem: name, ext: "" };
  const ext = name.slice(dot);
  const extChars = Array.from(ext.slice(1));
  if (extChars.length > 12) return { stem: name, ext: "" };
  // Only treat it as an extension when it looks like one (letters/digits/+-_).
  // All-digit suffixes such as `.7z`/`.001` count; CJK suffixes do not.
  if (!extChars.every((ch) => /[0-9A-Za-z+\-_]/u.test(ch))) return { stem: name, ext: "" };

  // Keep `.tar.gz` / `.tar.bz2` / `.tar.xz` together.
  const lowerExt = ext.toLowerCase();
  if ([".gz", ".bz2", ".xz", ".zst"].includes(lowerExt) && name.slice(0, dot).toLowerCase().endsWith(".tar")) {
    return { stem: name.slice(0, dot - 4), ext: name.slice(dot - 4) };
  }
  return { stem: name.slice(0, dot), ext };
}

/** Take at most `limitBytes` from the start without splitting a character. */
function takeHeadBytes(text: string, limitBytes: number): string {
  let out = "";
  let used = 0;
  for (const ch of text) {
    const bytes = utf8Length(ch);
    if (used + bytes > limitBytes) break;
    out += ch;
    used += bytes;
  }
  return out;
}

/** Take at most `limitBytes` from the end without splitting a character. */
function takeTailBytes(text: string, limitBytes: number): string {
  const chars = Array.from(text);
  let out = "";
  let used = 0;
  for (let i = chars.length - 1; i >= 0; i--) {
    const ch = chars[i]!;
    const bytes = utf8Length(ch);
    if (used + bytes > limitBytes) break;
    out = ch + out;
    used += bytes;
  }
  return out;
}

/** Trim from the end at character boundaries until `maxBytes` is met. */
function shrinkToBytes(
  name: string,
  maxBytes: number,
  preserveExtension: boolean,
): string {
  if (utf8Length(name) <= maxBytes) return name;
  const { stem, ext } = splitExtension(name, preserveExtension);
  const stemChars = Array.from(stem);
  while (stemChars.length > 0 && utf8Length(stemChars.join("") + ext) > maxBytes) {
    stemChars.pop();
  }
  const trimmed = stemChars.join("") + ext;
  if (trimmed.length > 0 && utf8Length(trimmed) <= maxBytes) return trimmed;
  const all = Array.from(name);
  while (all.length > 0 && utf8Length(all.join("")) > maxBytes) all.pop();
  return all.join("");
}

/**
 * Byte-based head/tail truncation. `headBytes` and `tailBytes` are budgets, not
 * hard slice widths: a multi-byte character is included only when it fits
 * entirely, so the kept text may be a little shorter than the configured bytes.
 */
function truncateBytes(name: string, options: SanitizeOptions): string {
  if (utf8Length(name) <= options.maxBytes) return name;

  const { stem, ext } = splitExtension(name, options.preserveExtension);
  const extBytes = utf8Length(ext);
  const sepBytes = utf8Length(options.separator);
  const budget = options.maxBytes - extBytes - sepBytes;
  if (budget <= 0) {
    return shrinkToBytes(name, options.maxBytes, options.preserveExtension);
  }

  let headLimit = Math.max(0, Math.min(options.headBytes, budget));
  let tailLimit = Math.max(0, Math.min(options.tailBytes, budget - headLimit));
  const wanted = options.headBytes + options.tailBytes;
  if (wanted === 0) {
    headLimit = Math.floor(budget / 2);
    tailLimit = budget - headLimit;
  } else if (wanted > budget) {
    const ratio = budget / wanted;
    headLimit = Math.floor(options.headBytes * ratio);
    tailLimit = budget - headLimit;
  }
  if (headLimit + tailLimit > budget) {
    tailLimit = Math.max(0, budget - headLimit);
  }

  const headText = takeHeadBytes(stem, headLimit);
  const tailText = takeTailBytes(stem, tailLimit);
  const composed = headText + options.separator + tailText + ext;
  return utf8Length(composed) <= options.maxBytes
    ? composed
    : shrinkToBytes(composed, options.maxBytes, false);
}

/**
 * Apply every configured rule and return a name that the engine accepts as an
 * explicit `fileName` patch (non-empty, no `/ \`, no `..`, no control chars).
 */
export function sanitizeFilename(raw: string, options: SanitizeOptions): string {
  let name = String(raw ?? "");
  name = replaceIllegalChars(name, options);
  if (options.trimEdges) name = trimEdges(name);
  name = collapseDots(name);
  if (options.trimEdges) name = trimEdges(name);
  if (options.windowsReserved) name = avoidReservedName(name);
  if (!name) return DEFAULT_NAME;

  if (options.truncate) name = truncateBytes(name, options);
  name = shrinkToBytes(name, options.maxBytes, options.preserveExtension);

  if (options.trimEdges) name = trimEdges(name);
  name = collapseDots(name);
  if (options.windowsReserved) name = avoidReservedName(name);
  if (utf8Length(name) > options.maxBytes) {
    name = shrinkToBytes(name, options.maxBytes, false);
  }
  if (!name) return DEFAULT_NAME;
  return name;
}

/** True when the rules would change this name (used by `urlFallback: "dirty"`). */
export function isProblematicName(raw: string, options: SanitizeOptions): boolean {
  if (!raw) return false;
  return sanitizeFilename(raw, options) !== raw;
}

/** The engine's `fileName` patch validity rules. */
export function isValidPatchName(name: string): boolean {
  return (
    name.trim().length > 0 &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("..") &&
    !Array.from(name).some((ch) => isControlChar(ch))
  );
}

function percentDecode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

function stripPathParts(name: string): string {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  return slash >= 0 ? name.slice(slash + 1) : name;
}

/** Extract a filename from a Content-Disposition header value. */
function dispositionFilename(value: string): string | null {
  const star = /filename\*\s*=\s*[^']*''([^;]+)/iu.exec(value);
  if (star?.[1]) {
    const decoded = percentDecode(stripPathParts(star[1].trim()));
    if (decoded) return decoded;
  }
  const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/iu.exec(value);
  const raw = plain?.[1] ?? plain?.[2];
  if (!raw) return null;
  const unescaped = raw.replace(/\\(.)/gu, "$1").trim();
  return unescaped || null;
}

function queryDispositionName(url: string): string | null {
  const queryStart = url.indexOf("?");
  if (queryStart < 0) return null;
  const query = url.slice(queryStart + 1).split("#")[0] ?? "";
  for (const pair of query.split("&")) {
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    const key = pair.slice(0, eq).toLowerCase();
    if (key !== "response-content-disposition" && key !== "rscd") continue;
    const value = pair.slice(eq + 1).replace(/\+/gu, "%20");
    const decoded = percentDecode(value);
    if (!decoded) continue;
    const name = dispositionFilename(decoded);
    if (name) return name;
  }
  return null;
}

/**
 * Derive a candidate name from a URL the same way the engine does:
 * `response-content-disposition` / `rscd` first, then the last path segment.
 * Returns `null` when the URL has no usable name.
 */
export function deriveNameFromUrl(url: string): string | null {
  if (!url) return null;
  const disposition = queryDispositionName(url);
  if (disposition) return disposition;

  let path = url.split("#")[0] ?? url;
  path = path.split("?")[0] ?? path;
  const scheme = path.indexOf("://");
  if (scheme < 0) return null;
  const afterScheme = path.slice(scheme + 3);
  const slash = afterScheme.indexOf("/");
  if (slash < 0) return null;
  const segment = afterScheme.slice(afterScheme.lastIndexOf("/") + 1);
  if (!segment) return null;
  const decoded = percentDecode(segment) ?? segment;
  const name = stripPathParts(decoded).trim();
  if (!name || name === "." || name === "..") return null;
  return name;
}

/** A short, human-readable summary of the active rules (used by the lab view). */
export function describeOptions(options: SanitizeOptions): string {
  const illegal =
    options.illegalMode === "fullwidth"
      ? "全角替换"
      : options.illegalMode === "replace"
        ? `替换为「${options.replacement || "删除"}」`
        : "直接删除";
  const truncate = options.truncate
    ? `超过 ${options.maxBytes} 字节 → 前 ${options.headBytes} 字节 + 「${options.separator}」+ 后 ${options.tailBytes} 字节（按字符边界取整）`
    : "关闭（仍受字节上限约束）";
  return `非法字符：${illegal}；截断：${truncate}`;
}
