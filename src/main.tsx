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
import { matchUrlRule, readUrlRules } from "./rules.ts";

interface LabState {
  sample: string;
  url: string;
  result: string;
  note: string;
}

const BAD_SAMPLE = 'a?b*c:d"e<f>g|h/i\\j 报告?.tar.gz';
const LONG_SAMPLE = `${"很长的文件名前缀".repeat(14)}-最终版.tar.gz`;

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

defineMain((flux) => {
  flux.ui.view<LabState>("lab", {
    init: () => {
      const options = readOptions(flux.settings);
      const sample = "报告?最终版*2026.tar.gz";
      return { sample, url: "", result: compute(sample, options), note: "" };
    },

    render: (state) => {
      const globalOptions = readOptions(flux.settings);
      const parsed = readUrlRules(flux.settings, globalOptions);
      const currentUrl = state.url ?? "";
      const rule = matchUrlRule(parsed.rules, [currentUrl]);
      const options = rule ? rule.options : globalOptions;
      const ruleIndex = rule ? parsed.rules.indexOf(rule) + 1 : 0;
      return (
        <stack gap="md" padding="md">
          <heading text="文件名净化器" />
          <text
            text="先在这里试规则；输入 URL 可同时测试 urlRules，真正的下载会在开始前自动应用同样的规则。"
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
            placeholder="可选：输入 URL 测试 urlRules，例如 https://example.com/file"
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
              <text text={`urlRules 提示：${parsed.errors[0]}`} tone="muted" />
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

    event(state, ev: ViewEvent) {
      const globalOptions = readOptions(flux.settings);
      const parsed = readUrlRules(flux.settings, globalOptions);
      let sample = state.sample;
      let url = state.url ?? "";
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
      const rule = matchUrlRule(parsed.rules, [url]);
      const options = rule ? rule.options : globalOptions;
      state.sample = sample;
      state.url = url;
      state.result = compute(sample, options);
      if (refresh) state.note = `已按当前设置刷新：${describeOptions(options)}`;
    },
  });

  flux.commands.register("show-rules", () => {
    const options = readOptions(flux.settings);
    flux.ui.toast("info", `文件名净化器：${describeOptions(options)}`);
  });
});
