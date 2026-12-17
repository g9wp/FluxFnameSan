/**
 * Per-URL rule overrides.
 *
 * `urlRules` is a JSON array. Each entry has a `match` (one URL glob or an
 * array of globs) and any subset of the normal settings keys; missing keys
 * inherit the global settings. The first matching rule wins.
 *
 * Globs use the same simple semantics as the plugin manifest: `*` matches any
 * run of characters, matching is case-insensitive, and a pattern without a
 * leading/trailing `*` is anchored at that end. No regular expressions are
 * compiled, so malformed patterns cannot cause catastrophic backtracking.
 */

import type { FluxSettingsValues } from "fluxdown-plugin-sdk";
import type { SanitizeOptions } from "./sanitize.ts";
import { readOptions } from "./settings.ts";

export interface UrlRule {
  /** Non-empty, trimmed URL globs. */
  match: string[];
  /** Optional human-readable label, used in logs. */
  note: string;
  /** Effective options after merging this rule over the global settings. */
  options: SanitizeOptions;
}

export interface ParseUrlRulesResult {
  rules: UrlRule[];
  errors: string[];
}

const MAX_RULES = 200;
const MAX_PATTERNS_PER_RULE = 50;

/** Match a URL against a `*` glob; see the module comment for semantics. */
export function globMatch(pattern: string, text: string): boolean {
  const p = pattern.trim().toLowerCase();
  const t = text.toLowerCase();
  if (!p) return false;

  const segments = p.split("*");
  if (segments.length === 1) return t === p;

  let pos = 0;
  if (!p.startsWith("*")) {
    const prefix = segments[0]!;
    if (!t.startsWith(prefix)) return false;
    pos = prefix.length;
  }

  let end = t.length;
  if (!p.endsWith("*")) {
    const suffix = segments[segments.length - 1]!;
    if (!t.endsWith(suffix)) return false;
    end = t.length - suffix.length;
  }
  // Prefix and suffix literals must not consume the same characters.
  if (pos > end) return false;

  const startIndex = p.startsWith("*") ? 0 : 1;
  const endIndex = p.endsWith("*") ? segments.length : segments.length - 1;
  for (let i = startIndex; i < endIndex; i++) {
    const segment = segments[i]!;
    if (!segment) continue;
    const found = t.indexOf(segment, pos);
    if (found < 0 || found + segment.length > end) return false;
    pos = found + segment.length;
  }
  return true;
}

/** Parse the `urlRules` JSON setting and merge each rule over `base`. */
export function parseUrlRules(raw: string, base: SanitizeOptions): ParseUrlRulesResult {
  const errors: string[] = [];
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { rules: [], errors };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { rules: [], errors: [`urlRules JSON 解析失败: ${String(error)}`] };
  }
  if (!Array.isArray(parsed)) {
    return { rules: [], errors: ["urlRules 必须是 JSON 数组"] };
  }

  if (parsed.length > MAX_RULES) {
    errors.push(`urlRules 超过 ${MAX_RULES} 条，超出部分已忽略`);
  }

  const rules: UrlRule[] = [];
  for (let index = 0; index < Math.min(parsed.length, MAX_RULES); index++) {
    const entry = parsed[index];
    const label = `urlRules[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(`${label} 不是对象`);
      continue;
    }
    const record = entry as Record<string, unknown>;
    const rawMatch = record.match;
    const candidates =
      typeof rawMatch === "string"
        ? [rawMatch]
        : Array.isArray(rawMatch)
          ? rawMatch.filter((value): value is string => typeof value === "string")
          : [];
    const patterns = candidates
      .map((value) => value.trim())
      .filter(Boolean)
      .slice(0, MAX_PATTERNS_PER_RULE);

    if (patterns.length === 0) {
      errors.push(`${label} 缺少有效的 match（URL 字符串或字符串数组）`);
      continue;
    }
    if (candidates.length > MAX_PATTERNS_PER_RULE) {
      errors.push(`${label} 的 match 超过 ${MAX_PATTERNS_PER_RULE} 条，超出部分已忽略`);
    }

    const note =
      typeof record.note === "string" ? Array.from(record.note).slice(0, 120).join("") : "";
    const options = readOptions(record as unknown as FluxSettingsValues, base);
    rules.push({ match: patterns, note, options });
  }

  return { rules, errors };
}

/** Read and parse the live `urlRules` setting. */
export function readUrlRules(
  settings: FluxSettingsValues,
  base: SanitizeOptions,
): ParseUrlRulesResult {
  const raw = settings.urlRules;
  if (raw === undefined || raw === null) return { rules: [], errors: [] };
  if (typeof raw !== "string") return { rules: [], errors: ["urlRules 设置不是字符串"] };
  return parseUrlRules(raw, base);
}

/**
 * Return the first rule whose glob matches any of `urls`, or `null`.
 * `urls` is typically `[sourceUrl, currentUrl]`.
 */
export function matchUrlRule(rules: UrlRule[], urls: readonly string[]): UrlRule | null {
  const usable = urls.filter((url) => typeof url === "string" && url.length > 0);
  if (usable.length === 0) return null;
  for (const rule of rules) {
    for (const pattern of rule.match) {
      for (const url of usable) {
        if (globMatch(pattern, url)) return rule;
      }
    }
  }
  return null;
}
