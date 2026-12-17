/**
 * Map the host-provided `flux.settings` values onto typed, clamped options.
 *
 * Settings arrive as strings, numbers or booleans (or `null` for unset
 * string/number fields). Every helper is defensive: an unexpected value falls
 * back to the documented default instead of throwing inside a hook.
 */

import type { FluxSettingsValues } from "fluxdown-plugin-sdk";
import type {
  ControlMode,
  IllegalMode,
  SanitizeOptions,
  UrlFallbackMode,
} from "./sanitize.ts";

export const DEFAULT_OPTIONS: SanitizeOptions = {
  enabled: true,
  illegalMode: "fullwidth",
  replacement: "_",
  controlMode: "remove",
  truncate: true,
  maxBytes: 180,
  headBytes: 75,
  tailBytes: 30,
  separator: "…",
  preserveExtension: true,
  windowsReserved: true,
  trimEdges: true,
  urlFallback: "dirty",
  logChanges: false,
};

function readBool(values: FluxSettingsValues, key: string, fallback: boolean): boolean {
  const value = values[key];
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (text === "true") return true;
    if (text === "false") return false;
  }
  return fallback;
}

function readInt(
  values: FluxSettingsValues,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = values[key];
  if (typeof value === "string" && value.trim() === "") return fallback;
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function readText(
  values: FluxSettingsValues,
  key: string,
  fallback: string,
  maxChars: number,
): string {
  const value = values[key];
  if (typeof value !== "string") return fallback;
  const text = Array.from(value).slice(0, maxChars).join("");
  return text;
}

const ILLEGAL_AND_CONTROL = /[/\\:*?"<>|]|[\u0000-\u001f\u007f-\u009f]|[\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu;

/** Drop characters that would make the replacement/separator illegal itself. */
function cleanDecoration(text: string, fallbackWhenEmpty: string): string {
  const cleaned = text.replace(ILLEGAL_AND_CONTROL, "");
  if (!cleaned && text) return fallbackWhenEmpty;
  return cleaned;
}

function readEnum<T extends string>(
  values: FluxSettingsValues,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = values[key];
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/**
 * Build effective options. Fields missing from `values` inherit from `base`;
 * passing a rule object and the global options yields that rule's overrides.
 */
export function readOptions(
  values: FluxSettingsValues,
  base: SanitizeOptions = DEFAULT_OPTIONS,
): SanitizeOptions {
  const illegalMode = readEnum<IllegalMode>(
    values,
    "illegalMode",
    ["fullwidth", "replace", "remove"],
    base.illegalMode,
  );
  const controlMode = readEnum<ControlMode>(
    values,
    "controlMode",
    ["remove", "replace"],
    base.controlMode,
  );
  const urlFallback = readEnum<UrlFallbackMode>(
    values,
    "urlFallback",
    ["off", "dirty", "always"],
    base.urlFallback,
  );
  const replacementRaw = readText(values, "replacement", base.replacement, 8);
  const replacement = cleanDecoration(replacementRaw, "_");
  const separatorRaw = readText(values, "separator", base.separator, 8);
  const separator = cleanDecoration(separatorRaw, "");

  return {
    enabled: readBool(values, "enabled", base.enabled),
    illegalMode,
    replacement,
    controlMode,
    truncate: readBool(values, "truncate", base.truncate),
    maxBytes: readInt(values, "maxBytes", base.maxBytes, 32, 200),
    headBytes: readInt(values, "headBytes", base.headBytes, 0, 200),
    tailBytes: readInt(values, "tailBytes", base.tailBytes, 0, 200),
    separator,
    preserveExtension: readBool(values, "preserveExtension", base.preserveExtension),
    windowsReserved: readBool(values, "windowsReserved", base.windowsReserved),
    trimEdges: readBool(values, "trimEdges", base.trimEdges),
    urlFallback,
    logChanges: readBool(values, "logChanges", base.logChanges),
  };
}
