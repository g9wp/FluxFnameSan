/**
 * Form <-> stored-rule conversion for the URL-rule editor view.
 *
 * The UI deliberately exposes an explicit "inherit" choice per field instead of
 * asking users to remember which JSON keys exist. Only overridden fields are
 * written back to storage.
 */

import type { ControlMode, IllegalMode, UrlFallbackMode } from "./sanitize.ts";
import { MAX_URL_PATTERNS, type UrlRuleRecord } from "./rules.ts";

export type TriState = "inherit" | "true" | "false";
export type EnumChoice<T extends string> = "inherit" | T;

const MAX_NOTE_CHARS = 120;

export interface RuleFormState {
  matchText: string;
  note: string;
  enabled: TriState;
  illegalMode: EnumChoice<IllegalMode>;
  replacementMode: "inherit" | "custom";
  replacement: string;
  controlMode: EnumChoice<ControlMode>;
  truncate: TriState;
  maxBytes: string;
  headBytes: string;
  tailBytes: string;
  separatorMode: "inherit" | "custom";
  separator: string;
  preserveExtension: TriState;
  windowsReserved: TriState;
  trimEdges: TriState;
  urlFallback: EnumChoice<UrlFallbackMode>;
  logChanges: TriState;
}

/** A fresh form with every field inheriting the global settings. */
export function emptyRuleForm(): RuleFormState {
  return {
    matchText: "",
    note: "",
    enabled: "inherit",
    illegalMode: "inherit",
    replacementMode: "inherit",
    replacement: "",
    controlMode: "inherit",
    truncate: "inherit",
    maxBytes: "",
    headBytes: "",
    tailBytes: "",
    separatorMode: "inherit",
    separator: "",
    preserveExtension: "inherit",
    windowsReserved: "inherit",
    trimEdges: "inherit",
    urlFallback: "inherit",
    logChanges: "inherit",
  };
}

function triFrom(value: unknown): TriState {
  if (value === true || value === "true") return "true";
  if (value === false || value === "false") return "false";
  return "inherit";
}

function enumFrom<T extends string>(
  value: unknown,
  allowed: readonly T[],
): EnumChoice<T> {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : "inherit";
}

function numberText(value: unknown): string {
  return typeof value === "number" || typeof value === "string" ? String(value) : "";
}

/** Populate the editor from a stored rule. */
export function formFromRecord(record: UrlRuleRecord): RuleFormState {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(record, key);
  const value = (key: string) => record[key];
  return {
    matchText: record.match.join("\n"),
    note: record.note,
    enabled: triFrom(value("enabled")),
    illegalMode: enumFrom(value("illegalMode"), ["fullwidth", "replace", "remove"] as const),
    replacementMode: has("replacement") ? "custom" : "inherit",
    replacement: has("replacement") ? String(value("replacement")) : "",
    controlMode: enumFrom(value("controlMode"), ["remove", "replace"] as const),
    truncate: triFrom(value("truncate")),
    maxBytes: numberText(value("maxBytes")),
    headBytes: numberText(value("headBytes")),
    tailBytes: numberText(value("tailBytes")),
    separatorMode: has("separator") ? "custom" : "inherit",
    separator: has("separator") ? String(value("separator")) : "",
    preserveExtension: triFrom(value("preserveExtension")),
    windowsReserved: triFrom(value("windowsReserved")),
    trimEdges: triFrom(value("trimEdges")),
    urlFallback: enumFrom(value("urlFallback"), ["off", "dirty", "always"] as const),
    logChanges: triFrom(value("logChanges")),
  };
}

/** Build a stored rule from the editor; returns an error instead of invalid data. */
export function recordFromForm(
  form: RuleFormState,
): { record: UrlRuleRecord | null; error: string | null } {
  const patterns = Array.from(
    new Set(
      form.matchText
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  );
  if (patterns.length === 0) {
    return { record: null, error: "请填写至少一个 URL（每行一个）" };
  }
  if (patterns.length > MAX_URL_PATTERNS) {
    return { record: null, error: `match 最多 ${MAX_URL_PATTERNS} 条` };
  }

  const record: UrlRuleRecord = {
    match: patterns,
    note: Array.from(form.note).slice(0, MAX_NOTE_CHARS).join(""),
  };

  const putBool = (key: string, value: TriState) => {
    if (value !== "inherit") record[key] = value === "true";
  };
  putBool("enabled", form.enabled);
  putBool("truncate", form.truncate);
  putBool("preserveExtension", form.preserveExtension);
  putBool("windowsReserved", form.windowsReserved);
  putBool("trimEdges", form.trimEdges);
  putBool("logChanges", form.logChanges);

  if (form.illegalMode !== "inherit") record.illegalMode = form.illegalMode;
  if (form.controlMode !== "inherit") record.controlMode = form.controlMode;
  if (form.urlFallback !== "inherit") record.urlFallback = form.urlFallback;
  if (form.replacementMode === "custom") record.replacement = form.replacement;
  if (form.separatorMode === "custom") record.separator = form.separator;

  const putNumber = (key: string, text: string, min: number, max: number): string | null => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const value = Number(trimmed);
    if (!Number.isFinite(value)) return `${key} 不是有效数字`;
    const rounded = Math.round(value);
    if (rounded < min || rounded > max) return `${key} 需在 ${min}–${max} 之间`;
    record[key] = rounded;
    return null;
  };
  const numberError =
    putNumber("maxBytes", form.maxBytes, 32, 200) ??
    putNumber("headBytes", form.headBytes, 0, 200) ??
    putNumber("tailBytes", form.tailBytes, 0, 200);
  if (numberError) return { record: null, error: numberError };

  return { record, error: null };
}
