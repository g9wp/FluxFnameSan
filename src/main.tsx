import { defineMain } from "fluxdown-plugin-sdk/runtime";
import type { ViewEvent } from "fluxdown-plugin-sdk";
import type { SanitizeOptions } from "./sanitize.ts";
import {
  charLength,
  describeOptions,
  sanitizeFilename,
  utf8Length,
} from "./sanitize.ts";
import { readOptions } from "./settings.ts";
import {
  MAX_URL_RULES,
  matchUrlRule,
  parseRuleRecords,
  parseUrlRules,
  URL_RULES_STORAGE_KEY,
  type UrlRuleRecord,
} from "./rules.ts";
import {
  emptyRuleForm,
  formFromRecord,
  recordFromForm,
  type RuleFormState,
} from "./rule-form.ts";

interface LabState {
  sample: string;
  url: string;
  result: string;
  note: string;
  rulesJson: string;
}

interface UrlRulesState {
  rules: UrlRuleRecord[];
  /** Index into `rules`, or -1 while creating a new rule. */
  selected: number;
  form: RuleFormState;
  message: string;
}

const BAD_SAMPLE = 'a?b*c:d"e<f>g|h/i\\j 报告?.tar.gz';
const LONG_SAMPLE = `${"很长的文件名前缀".repeat(14)}-最终版.tar.gz`;
const MAX_RULES_BYTES = 60_000;

const ENABLED_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "true", label: "启用" },
  { value: "false", label: "停用" },
];
const TRUNCATE_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "true", label: "截断" },
  { value: "false", label: "不截断" },
];
const PRESERVE_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "true", label: "保留" },
  { value: "false", label: "不保留" },
];
const RESERVED_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "true", label: "规避" },
  { value: "false", label: "不处理" },
];
const TRIM_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "true", label: "清理" },
  { value: "false", label: "保留" },
];
const LOG_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "true", label: "记录" },
  { value: "false", label: "不记录" },
];
const ILLEGAL_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "fullwidth", label: "全角替换" },
  { value: "replace", label: "替换为指定字符" },
  { value: "remove", label: "删除" },
];
const CONTROL_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "remove", label: "删除" },
  { value: "replace", label: "替换" },
];
const FALLBACK_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "off", label: "不推断" },
  { value: "dirty", label: "仅不合法时推断" },
  { value: "always", label: "总是推断" },
];
const CUSTOM_OPTIONS = [
  { value: "inherit", label: "继承全局" },
  { value: "custom", label: "自定义" },
];

function compute(sample: string, options: SanitizeOptions): string {
  return sample && options.enabled ? sanitizeFilename(sample, options) : "";
}

function ruleItems(options: SanitizeOptions): { key: string; value: string }[] {
  const illegal =
    options.illegalMode === "fullwidth"
      ? "全角替换"
      : options.illegalMode === "replace"
        ? `替换为「${options.replacement || "删除"}」`
        : "直接删除";
  const truncate = options.truncate
    ? `超过 ${options.maxBytes} 字节 → 前 ${options.headBytes} 字节 + 「${options.separator}」+ 后 ${options.tailBytes} 字节（按字符边界取整）`
    : "关闭（仍受字节上限约束）";
  return [
    { key: "总开关", value: options.enabled ? "启用" : "停用" },
    { key: "非法字符", value: illegal },
    { key: "控制字符", value: options.controlMode === "remove" ? "删除" : "替换" },
    { key: "长文件名截断", value: truncate },
    { key: "保留扩展名", value: options.preserveExtension ? "是" : "否" },
    { key: "Windows 保留名", value: options.windowsReserved ? "规避" : "不处理" },
    { key: "首尾点/空格", value: options.trimEdges ? "清理" : "保留" },
    { key: "无文件名时", value: urlFallbackLabel(options.urlFallback) },
  ];
}

function urlFallbackLabel(mode: SanitizeOptions["urlFallback"]): string {
  switch (mode) {
    case "always":
      return "总是从链接推断";
    case "dirty":
      return "链接名不合法时才推断";
    default:
      return "不推断";
  }
}

function ruleLabel(rule: UrlRuleRecord): string {
  const first = rule.match[0] ?? "";
  const more = rule.match.length > 1 ? ` +${rule.match.length - 1}` : "";
  const note = rule.note ? ` — ${rule.note}` : "";
  return `${first}${more}${note}`;
}

function selectedRuleValue(state: UrlRulesState): string {
  return state.selected >= 0 && state.selected < state.rules.length
    ? String(state.selected)
    : "__new__";
}

defineMain((flux) => {
  flux.ui.view<LabState>("lab", {
    init: async () => {
      const options = readOptions(flux.settings);
      const sample = "报告?最终版*2026.tar.gz";
      let rulesJson = "";
      try {
        rulesJson = (await flux.storage.get(URL_RULES_STORAGE_KEY)) ?? "";
      } catch {
        // Fall back to global settings; the interceptor logs storage errors too.
      }
      return { sample, url: "", result: compute(sample, options), note: "", rulesJson };
    },

    render: (state) => {
      const globalOptions = readOptions(flux.settings);
      const parsed = parseUrlRules(state.rulesJson ?? "", globalOptions);
      const currentUrl = state.url ?? "";
      const rule = matchUrlRule(parsed.rules, [currentUrl]);
      const options = rule ? rule.options : globalOptions;
      const ruleIndex = rule ? parsed.rules.indexOf(rule) + 1 : 0;
      return (
        <stack gap="md" padding="md">
          <heading text="文件名净化器" />
          <text
            text="先在这里试规则；输入 URL 可测试插件设置里“URL 规则”的覆盖。真正的下载会在开始前自动应用同样的规则。"
            tone="muted"
          />
          <input
            key="sample"
            value={state.sample}
            placeholder="输入一个文件名，例如 报告?最终版*2026.tar.gz"
          />
          <input
            key="url"
            value={currentUrl}
            placeholder="可选：输入 URL 测试 URL 规则，例如 https://example.com/file"
          />
          <stack key="actions" direction="row" gap="sm">
            <button key="long" text="长文件名示例" />
            <button key="bad" text="非法字符示例" />
            <button key="clear" text="清空" />
            <button key="refresh" text="刷新设置" />
          </stack>
          <card title="当前生效规则">
            <kv items={ruleItems(options)} />
          </card>
          <card title="URL 规则">
            <kv
              items={[
                { key: "输入 URL", value: currentUrl || "（未填写，使用全局设置）" },
                { key: "匹配结果", value: rule ? `第 ${ruleIndex} 条${rule.note ? `：${rule.note}` : ""}` : "未命中（使用全局设置）" },
                { key: "规则条数", value: String(parsed.rules.length) },
              ]}
            />
            {parsed.errors.length > 0 ? (
              <text text={`URL 规则提示：${parsed.errors[0]}`} tone="muted" />
            ) : null}
          </card>
          <card title="净化结果">
            <text text={state.result || "（空）"} mono={true} />
            <kv
              items={[
                { key: "字符数", value: String(charLength(state.result)) },
                { key: "UTF-8 字节", value: String(utf8Length(state.result)) },
                {
                  key: "是否改动",
                  value: state.result && state.result !== state.sample ? "是" : "否",
                },
              ]}
            />
          </card>
          {state.note ? <text text={state.note} tone="muted" /> : null}
        </stack>
      );
    },

    async event(state, ev: ViewEvent) {
      const globalOptions = readOptions(flux.settings);
      let sample = state.sample;
      let url = state.url ?? "";
      let rulesJson = state.rulesJson ?? "";
      let refresh = false;
      if (ev.type === "change" && ev.node === "root/sample") {
        sample = String(ev.value ?? "");
      } else if (ev.type === "change" && ev.node === "root/url") {
        url = String(ev.value ?? "").trim();
      } else if (ev.type === "press") {
        if (ev.node === "root/actions/long") sample = LONG_SAMPLE;
        else if (ev.node === "root/actions/bad") sample = BAD_SAMPLE;
        else if (ev.node === "root/actions/clear") sample = "";
        else if (ev.node === "root/actions/refresh") refresh = true;
        else return;
      } else {
        return;
      }
      if (refresh) {
        try {
          rulesJson = (await flux.storage.get(URL_RULES_STORAGE_KEY)) ?? "";
        } catch {
          // Keep the previously loaded rules.
        }
      }
      const parsed = parseUrlRules(rulesJson, globalOptions);
      const rule = matchUrlRule(parsed.rules, [url]);
      const options = rule ? rule.options : globalOptions;
      state.sample = sample;
      state.url = url;
      state.rulesJson = rulesJson;
      state.result = compute(sample, options);
      if (refresh) state.note = `已按当前设置刷新：${describeOptions(options)}`;
    },
  });

  flux.ui.view<UrlRulesState>("url-rules", {
    async init() {
      let raw: string | null = null;
      let readError = "";
      try {
        raw = await flux.storage.get(URL_RULES_STORAGE_KEY);
      } catch (error) {
        readError = `读取 URL 规则失败：${String(error)}`;
      }
      const parsed = parseRuleRecords(raw);
      const first = parsed.records[0];
      return {
        rules: parsed.records,
        selected: parsed.records.length > 0 ? 0 : -1,
        form: first ? formFromRecord(first) : emptyRuleForm(),
        message: [readError, ...parsed.errors].filter(Boolean).join("；"),
      };
    },

    render: (state) => {
      const globalOptions = readOptions(flux.settings);
      const form = state.form;
      const ruleOptions = [
        { value: "__new__", label: "＋ 新建 URL 规则" },
        ...state.rules.map((rule, index) => ({
          value: String(index),
          label: `${index + 1}. ${ruleLabel(rule)}`,
        })),
      ];
      const deleteDisabled = state.selected < 0 || state.selected >= state.rules.length;
      return (
        <stack gap="md" padding="md">
          <heading text="URL 规则" />
          <text
            text="为不同 URL 覆盖全局设置。先从下拉框选择已有规则（切换编辑对象），或直接填写新的 URL；未覆盖的字段继承全局设置。按列表顺序，第一条命中的规则生效。"
            tone="muted"
          />
          <stack key="url" gap="sm">
            <text text="选择 / 切换 URL 规则" tone="muted" />
            <select
              key="ruleSelect"
              value={selectedRuleValue(state)}
              options={ruleOptions}
            />
            <text text="URL（每行一个，支持 * 通配；同时匹配原始链接和解析后的链接）" tone="muted" />
            <textarea
              key="matchText"
              value={form.matchText}
              rows={2}
              placeholder="*://example.com/*"
            />
            <input
              key="note"
              value={form.note}
              placeholder="说明（可选，用于列表显示和日志）"
            />
          </stack>

          <stack key="fields" gap="sm">
            <text text="覆盖字段（不覆盖就保持“继承全局”）" tone="muted" />
            <text text="总开关" />
            <select key="enabled" value={form.enabled} options={ENABLED_OPTIONS} />
            <text text="非法字符" />
            <select key="illegalMode" value={form.illegalMode} options={ILLEGAL_OPTIONS} />
            <text text="替换字符" />
            <select key="replacementMode" value={form.replacementMode} options={CUSTOM_OPTIONS} />
            <input
              key="replacement"
              value={form.replacement}
              placeholder={`继承（${globalOptions.replacement || "删除"}）`}
              disabled={form.replacementMode !== "custom"}
            />
            <text text="控制字符" />
            <select key="controlMode" value={form.controlMode} options={CONTROL_OPTIONS} />
            <text text="长文件名截断" />
            <select key="truncate" value={form.truncate} options={TRUNCATE_OPTIONS} />
            <text text="总字节上限 maxBytes（32–200）" />
            <input
              key="maxBytes"
              kind="number"
              value={form.maxBytes}
              placeholder={`继承（${globalOptions.maxBytes}）`}
            />
            <text text="开头字节数 headBytes（0–200）" />
            <input
              key="headBytes"
              kind="number"
              value={form.headBytes}
              placeholder={`继承（${globalOptions.headBytes}）`}
            />
            <text text="结尾字节数 tailBytes（0–200）" />
            <input
              key="tailBytes"
              kind="number"
              value={form.tailBytes}
              placeholder={`继承（${globalOptions.tailBytes}）`}
            />
            <text text="分隔符" />
            <select key="separatorMode" value={form.separatorMode} options={CUSTOM_OPTIONS} />
            <input
              key="separator"
              value={form.separator}
              placeholder={`继承（${globalOptions.separator || "空"}）`}
              disabled={form.separatorMode !== "custom"}
            />
            <text text="保留扩展名" />
            <select
              key="preserveExtension"
              value={form.preserveExtension}
              options={PRESERVE_OPTIONS}
            />
            <text text="Windows 保留名" />
            <select
              key="windowsReserved"
              value={form.windowsReserved}
              options={RESERVED_OPTIONS}
            />
            <text text="首尾点/空格" />
            <select key="trimEdges" value={form.trimEdges} options={TRIM_OPTIONS} />
            <text text="无文件名时的 URL 推断" />
            <select key="urlFallback" value={form.urlFallback} options={FALLBACK_OPTIONS} />
            <text text="改名日志" />
            <select key="logChanges" value={form.logChanges} options={LOG_OPTIONS} />
          </stack>

          <stack key="actions" direction="row" gap="sm">
            <button key="save" text="保存规则" variant="primary" />
            <button key="delete" text="删除当前规则" disabled={deleteDisabled} />
            <button key="new" text="新建规则" />
            <button key="reload" text="重新加载" />
          </stack>
          {state.message ? <text text={state.message} tone="muted" /> : null}
        </stack>
      );
    },

    async event(state, ev: ViewEvent) {
      if (ev.type === "change") {
        if (ev.node === "root/url/ruleSelect") {
          const value = String(ev.value ?? "");
          if (value === "__new__") {
            state.selected = -1;
            state.form = emptyRuleForm();
            state.message = "";
            return;
          }
          const index = Number(value);
          if (!Number.isInteger(index) || index < 0 || index >= state.rules.length) return;
          state.selected = index;
          state.form = formFromRecord(state.rules[index]!);
          state.message = "";
          return;
        }
        if (ev.node === "root/url/matchText") {
          state.form.matchText = String(ev.value ?? "");
          return;
        }
        if (ev.node === "root/url/note") {
          state.form.note = String(ev.value ?? "");
          return;
        }
        if (ev.node.startsWith("root/fields/")) {
          const key = ev.node.slice("root/fields/".length);
          if (key in state.form) {
            (state.form as unknown as Record<string, string>)[key] = String(ev.value ?? "");
          }
          return;
        }
        return;
      }
      if (ev.type !== "press") return;

      if (ev.node === "root/actions/new") {
        state.selected = -1;
        state.form = emptyRuleForm();
        state.message = "";
        return;
      }
      if (ev.node === "root/actions/reload") {
        try {
          const parsed = parseRuleRecords(await flux.storage.get(URL_RULES_STORAGE_KEY));
          const first = parsed.records[0];
          state.rules = parsed.records;
          state.selected = parsed.records.length > 0 ? 0 : -1;
          state.form = first ? formFromRecord(first) : emptyRuleForm();
          state.message = parsed.errors.join("；");
        } catch (error) {
          state.message = `读取失败：${String(error)}`;
        }
        return;
      }
      if (ev.node === "root/actions/delete") {
        const index = state.selected;
        if (index < 0 || index >= state.rules.length) return;
        const next = state.rules.filter((_, i) => i !== index);
        try {
          await flux.storage.set(URL_RULES_STORAGE_KEY, JSON.stringify(next));
        } catch (error) {
          state.message = `删除失败：${String(error)}`;
          return;
        }
        state.rules = next;
        if (next.length === 0) {
          state.selected = -1;
          state.form = emptyRuleForm();
        } else {
          const nextIndex = Math.min(index, next.length - 1);
          state.selected = nextIndex;
          state.form = formFromRecord(next[nextIndex]!);
        }
        state.message = "已删除 URL 规则";
        return;
      }
      if (ev.node === "root/actions/save") {
        const { record, error } = recordFromForm(state.form);
        if (error || !record) {
          state.message = error ?? "规则无效";
          return;
        }
        if (state.selected < 0 && state.rules.length >= MAX_URL_RULES) {
          state.message = `最多保存 ${MAX_URL_RULES} 条 URL 规则`;
          return;
        }
        const next = [...state.rules];
        let index = state.selected;
        if (index >= 0 && index < next.length) next[index] = record;
        else {
          next.push(record);
          index = next.length - 1;
        }
        const json = JSON.stringify(next);
        if (utf8Length(json) > MAX_RULES_BYTES) {
          state.message = "URL 规则占用超过 60 KB，请精简规则或说明";
          return;
        }
        try {
          await flux.storage.set(URL_RULES_STORAGE_KEY, json);
        } catch (saveError) {
          state.message = `保存失败：${String(saveError)}`;
          return;
        }
        state.rules = next;
        state.selected = index;
        state.form = formFromRecord(record);
        state.message = "已保存 URL 规则";
        flux.ui.toast("success", "URL 规则已保存");
        return;
      }
    },
  });

  flux.commands.register("show-rules", () => {
    const options = readOptions(flux.settings);
    flux.ui.toast("info", `文件名净化器：${describeOptions(options)}`);
  });
});
