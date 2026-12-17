/**
 * `prepare` interceptor: sanitize the task's file name before the download
 * starts.
 *
 * FluxDown applies a plugin-provided `fileName` only on the first run of a
 * task (`isResume === false`); later runs ignore it and log a note, so we
 * return `null` on resume. The host then runs its own `sanitize_filename`
 * pass, which our output already satisfies.
 */

import { defineInterceptors } from "fluxdown-plugin-sdk/runtime";
import type { InterceptContext, RequestPatch } from "fluxdown-plugin-sdk";
import type { SanitizeOptions } from "./sanitize.ts";
import {
  deriveNameFromUrl,
  isProblematicName,
  isValidPatchName,
  sanitizeFilename,
} from "./sanitize.ts";
import { readOptions } from "./settings.ts";
import { matchUrlRule, parseUrlRules, URL_RULES_STORAGE_KEY } from "./rules.ts";

type PrepareContext = Extract<InterceptContext, { stage: "prepare" }>;

/** Resolver tasks have a page URL as `sourceUrl`; its last segment is not a filename. */
function isResolverTask(sourceUrl: string, url: string): boolean {
  return Boolean(sourceUrl) && sourceUrl !== url;
}

interface Pick {
  before: string;
  after: string;
  fromUrl: boolean;
}

function pickName(ctx: PrepareContext, options: SanitizeOptions): Pick | null {
  if (!options.enabled) return null;
  if (ctx.task.isResume) return null;

  const current = ctx.task.fileName.trim();
  if (current) {
    const after = sanitizeFilename(current, options);
    return after === current ? null : { before: current, after, fromUrl: false };
  }

  if (options.urlFallback === "off") return null;
  if (isResolverTask(ctx.task.sourceUrl, ctx.task.url)) return null;
  const candidate = deriveNameFromUrl(ctx.task.sourceUrl || ctx.task.url);
  if (!candidate) return null;
  if (options.urlFallback === "dirty" && !isProblematicName(candidate, options)) return null;
  const after = sanitizeFilename(candidate, options);
  return after === current ? null : { before: candidate, after, fromUrl: true };
}

defineInterceptors({
  async prepare(ctx): Promise<RequestPatch | null> {
    try {
      const globalOptions = readOptions(flux.settings);
      if (!globalOptions.enabled) return null;

      let rulesJson: string | null = null;
      try {
        if (typeof flux.storage?.get === "function") {
          rulesJson = await flux.storage.get(URL_RULES_STORAGE_KEY);
        }
      } catch (error) {
        flux.logger.warn("读取 URL 规则失败，已使用全局设置", String(error));
      }
      const parsed = parseUrlRules(rulesJson, globalOptions);
      for (const error of parsed.errors) {
        flux.logger.warn("URL 规则已忽略", error);
      }
      const rule = matchUrlRule(parsed.rules, [ctx.task.sourceUrl, ctx.task.url]);
      const options = rule ? rule.options : globalOptions;

      const picked = pickName(ctx, options);
      if (!picked) return null;
      if (!isValidPatchName(picked.after)) {
        flux.logger.warn("文件名净化结果仍不合法，已跳过", JSON.stringify(picked.after));
        return null;
      }
      if (options.logChanges) {
        flux.logger.info(
          "文件名已净化",
          JSON.stringify(picked.before),
          "->",
          JSON.stringify(picked.after),
          picked.fromUrl ? "（来自链接）" : "",
          rule ? `（URL 规则${rule.note ? `：${rule.note}` : ""}）` : "",
        );
      }
      return { fileName: picked.after };
    } catch (error) {
      // `onFailure: continue` already protects the task; log and stay out of the way.
      flux.logger.warn("文件名净化失败，已跳过", String(error));
      return null;
    }
  },
});
