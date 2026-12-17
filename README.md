# FluxDown 文件名净化器

一个用 TypeScript + [`fluxdown-plugin-sdk`](https://www.npmjs.com/package/fluxdown-plugin-sdk) 写的 FluxDown 插件：在下载开始前，按可配置的规则净化文件名字，处理过长文件名和 `? * / \ : " < > |` 等非法字符。

- **插件身份**：`g9wp@filename-sanitizer`
- **版本**：`0.4.0`
- **最低宿主版本**：`0.6.10`
- **权限**：`intercept`（较高风险，安装时需要授权）
- **产物**：`g9wp@filename-sanitizer-0.4.0.fxplug` / `dist/`

## 三种处理方式

| 需求 | 设置 | 说明 |
|---|---|---|
| 全角替换非法字符 | `illegalMode = fullwidth`（默认） | 把 `/ \ : * ? " < > \|` 换成 `／ ＼ ： ＊ ？ ＂ ＜ ＞ ｜`，与 `@g9wp/stdx` 的 `toFullWidth` 一致；文件在 Windows 资源管理器里仍保持可读的样子。 |
| 替换为指定字符 / 直接删除 | `illegalMode = replace` + `replacement`，或 `remove` | `replace` 可用 `_`、`-`、`（` 等；`remove` 直接删掉非法字符。 |
| 长文件名截断 | `truncate = true` | 超过 `maxBytes` 时保留前 `headBytes` 字节 + 分隔符 + 后 `tailBytes` 字节，并默认保留扩展名。`headBytes`/`tailBytes` 是**字节预算**：多字节字符只在完整放得下时保留，所以实际可能略少。默认 180 字节上限、前 75 + 后 30；CJK 约前 25 字 + 后 10 字，ASCII 则分别是 75/30 个字符。 |

此外还有：控制字符/双向覆盖符处理、Windows 保留设备名（`CON`、`NUL`、`COM1`…）规避、首尾点/空格清理。所有截断相关配置统一使用 **UTF-8 字节**。

## 安装

### 方式一：`.fxplug` 包

1. 在 FluxDown 打开 **设置 → 扩展 → 插件**。
2. 打开 **开发模式**（安装上传区默认隐藏）。
3. 选择 `g9wp@filename-sanitizer-0.4.0.fxplug` 安装，在授权对话框里批准 `intercept`。

### 方式二：开发模式目录

把本仓库的 `dist/` 目录（不是项目根目录）作为 **从目录安装** 的路径。`npm run build` 会重建它；改完 `intercept.ts` 后连“重新加载”都不需要（dev 插件每次调用都会重读脚本），改 `manifest.json` 或 `main.js` 后点一次 **重新加载**。

## 设置

所有设置都在 **设置 → 扩展 → 插件 → 文件名净化器 → 齿轮** 里。

| key | 类型 | 默认 | 作用 |
|---|---|---|---|
| `enabled` | boolean | `true` | 总开关。 |
| `illegalMode` | select | `fullwidth` | 非法字符：全角替换 / 指定字符替换 / 删除。 |
| `replacement` | string | `_` | `replace` 模式使用的替换文本（最多 8 字符）；留空等于删除。 |
| `controlMode` | select | `remove` | 控制字符与双向覆盖符：删除 / 替换。 |
| `truncate` | boolean | `true` | 是否启用首尾截断。关闭后仍受 `maxBytes` 硬上限约束。 |
| `maxBytes` | number | `180` | **总字节上限**（UTF-8，含扩展名与分隔符）。宿主硬上限 200 字节，默认给去重后缀留余量。 |
| `headBytes` | number | `75` | 从主体开头保留的字节数。多字节字符只在完整放得下时保留。 |
| `tailBytes` | number | `30` | 从主体结尾保留的字节数。多字节字符只在完整放得下时保留。 |
| `separator` | string | `…` | 连接开头与结尾的文本（最多 8 字符，可为空；按 UTF-8 字节计入总预算）。 |
| `preserveExtension` | boolean | `true` | 截断时保留 `.mp4`、`.tar.gz` 等扩展名。 |
| `windowsReserved` | boolean | `true` | 给 `CON`/`NUL`/`COM1`… 前加 `_`。 |
| `trimEdges` | boolean | `true` | 去掉文件名首尾的点和空格。 |
| `urlFallback` | select | `dirty` | 任务还没有文件名时，是否从链接推断：不推断 / 仅当链接名不合法或过长 / 总是推断。 |
| `logChanges` | boolean | `false` | 每次改名在插件日志里记一行（任务活动日志的“插件”分类里可见）。 |

设置是**实时生效**的：修改后不需要重启插件。活动栏里的 **文件名净化器** 页面提供一个试验台，可以直接输入文件名查看当前规则的效果，不会创建下载任务。

按 URL 覆盖规则也不再通过设置项里的 JSON 配置，而是在 **设置 → 扩展 → 插件 → 文件名净化器 → 齿轮 → URL 规则** 这个设置视图里管理。

## 按 URL 覆盖规则（URL 规则视图）

在 **设置 → 扩展 → 插件 → 文件名净化器 → 齿轮 → URL 规则** 里管理：

- 顶部下拉框列出已保存的 URL 规则；选择一条即可**切换编辑对象**，或选「＋ 新建 URL 规则」；
- 在「URL」输入框填写要匹配的 URL（**每行一个**，支持 `*` 通配）；
- 下面每个字段都可以选择「继承全局」，或覆盖为当前 URL 专属的值；
- **保存规则** 写入插件私有存储，**删除当前规则** 移除，**新建规则** 重置表单，**重新加载** 重新读取存储；
- 规则按列表顺序匹配，**第一条命中的规则生效**；`enabled` 覆盖为「停用」可让该 URL 完全跳过净化。

匹配规则：

- 每个 URL 按行解析并保存为规则的 `match` 数组；任一模式命中即可；
- `*` 是唯一的通配符，匹配任意长度的字符（包括 `/` 和 `:`）；其余字符按字面量匹配（`?` 不是通配符）；
- 不区分大小写；模式不以 `*` 开头时，开头部分必须从 URL 开头匹配；不以 `*` 结尾时，结尾部分必须匹配 URL 结尾。语义与 FluxDown manifest 的 URL pattern 一致；
- 同时检查任务的 `sourceUrl`（原始/页面链接）和 `url`（解析后的下载链接），任一命中即可。因此可以用页面域名或 CDN 域名来匹配；
- 可覆盖所有全局设置：`enabled`、`illegalMode`、`replacement`、`controlMode`、`truncate`、`maxBytes`、`headBytes`、`tailBytes`、`separator`、`preserveExtension`、`windowsReserved`、`trimEdges`、`urlFallback`、`logChanges`；
- 全局 `enabled` 是总开关，关闭后所有 URL 都不处理；
- 规则保存在插件私有存储中（不是声明式设置项，不再需要手写 JSON）；最多 200 条，每条最多 50 个 URL 模式；保存时界面会检查存储是否超过 60 KB；
- 读取到无效/损坏的规则时会跳过对应条目并写日志，未命中的 URL 继续使用全局设置。

> 从 0.3.0 升级：原先的 `urlRules` JSON 设置项已移除，旧 JSON 不会自动迁移；升级后需要在「URL 规则」视图里重新添加规则。

## 规则处理顺序

`src/intercept.ts` 先按任务的 `sourceUrl` / `url` 选出「URL 规则」中第一条命中的规则（未命中用全局设置），再把有效选项交给 `src/sanitize.ts`，对每个名字依次做：

1. 非法字符 → 全角 / 指定字符 / 删除；
2. 删除或替换控制字符、双向覆盖符、零宽字符；
3. 去掉首尾点和空格，把连续的 `..` 收敛成一个 `.`（引擎禁止 `..`）；
4. Windows 保留设备名前加 `_`；
5. 按字节截断：预留扩展名和分隔符的字节后，从两端按 `headBytes` / `tailBytes` 取字符；遇到会超出预算的多字节字符就停，不切断字符；
6. 最后用 `maxBytes` 做一次尾部裁剪兜底（同样按字符边界），保证总字节数不超限；
7. 再清理一次首尾点/空格和保留名。

> 字节数按 UTF-8 计算：ASCII 1 字节、常见 CJK 3 字节、emoji 4 字节。`headBytes`/`tailBytes` 是**预算**而不是硬切宽度，因此结果通常略小于配置值（例如 10 字节预算 + 3 字节汉字 → 实际保留 9 字节 / 3 个字）。

截断与扩展名：`.` 后 1–12 个「字母/数字/`+`/`-`/`_`」才视为扩展名；`.tar.gz`、`.tar.bz2`、`.tar.xz`、`.tar.zst` 会整体保留。

## 已知限制

这部分是 FluxDown 插件 API 的边界，不是本插件的 bug：

- **只能在下载开始前改名。** 插件通过 `interceptors.prepare` 返回 `fileName`，宿主只在任务**首次启动**时采用；续传（`isResume`）时该字段会被忽略，所以本插件在续传时直接返回 `null`。
- **服务器 `Content-Disposition` 里的名字看不到。** 引擎在探测阶段就先把 CD 名字用 `sanitize_filename` 清洗成 `_`（例如 `报告?*:测试.tar.gz` → `报告___测试.tar.gz`），之后才轮到下载；插件没有“探测后改名”的入口，因此**全角替换/自定义截断对 CD 名字不生效**。CD 名字已经由引擎保证安全，只是替换风格固定为 `_`。
- **能从 URL 拿到名字的情况已覆盖。** 普通链接任务在探测前没有文件名；`urlFallback`（默认 `dirty`）会从 URL 路径末段或 `response-content-disposition` / `rscd` 查询参数推断。只有推断出的名字会被规则改动（含过长）时才抢先使用，因此不会无缘无故覆盖服务器给的更好名字。带 resolver 的任务会跳过 URL 推断（`sourceUrl` 是网页地址，不是文件名）。
- **浏览器扩展/API/用户重命名给的名字会直接生效。** 这些名字在任务创建时就是已知的，插件的 `prepare` 能看到并改成全角/截断后的结果。
- **引擎硬上限 200 字节。** 即使把 `maxBytes` 调到 200，宿主仍可能在去重时追加 ` (1)` 之类的后缀；默认 180 是留了余量的。
- **BT / eD2K 任务不会被拦截**（引擎限制）；它们由引擎自己的命名规则处理。

> 实测（FluxDown 0.6.10，`dist/` 开发目录安装与 `.fxplug` 正式安装两条路径都验证过）：显式文件名 `a?b*c:d.txt` → `a？b＊c：d.txt`；1000 字符的 URL 文件名 → 前 75 字节…后 30 字节（CJK 约前 25 字 + 后 10 字）；设置改成 `replace` + `-` 后 `x?y*z.txt` → `x-y-z.txt`；`clean.txt` 保持不变；`Content-Disposition: 报告?*:测试.tar.gz` 仍由引擎落成 `报告___测试.tar.gz`；活动栏试验台视图与 `show-rules` 命令均能正常渲染。

## 发布到插件市场

FluxDown 官方插件索引（`zerx-lab/fluxdown-plugin-index`）的要求：

1. 插件放在**公开**的 GitHub 仓库里；
2. 发布一个非草稿、非预发布的 **Latest Release**，附件中恰好一个 `.fxplug`；
3. 在索引仓的 `registry.json` 里登记一次：`{ "id": "g9wp@filename-sanitizer", "repo": "g9wp/FluxFnameSan", "tags": ["filename", "sanitizer"] }`。

本仓库的 `.github/workflows/build.yml` 会在 `main` push/PR 时跑 typecheck、单测、build、validate、pack，并上传 `.fxplug`；推送 `v*` tag 时会额外创建 GitHub Release 并附上 `.fxplug`。

```bash
git tag v0.4.0
git push origin v0.4.0
```

发布前本地可直接用索引仓的准入规则检查：

```bash
node --input-type=module -e "
  import fs from 'node:fs';
  import { inspectPackage } from './fluxdown-plugin-index/scripts/package-lib.mjs';
  import { validatePublicationLocalizations } from './fluxdown-plugin-index/scripts/publication-lib.mjs';
  const { manifest } = inspectPackage(fs.readFileSync('g9wp@filename-sanitizer-0.4.0.fxplug'));
  console.log(validatePublicationLocalizations(manifest));
"
```

## 开发

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # node --test src/sanitize.test.ts src/rules.test.ts src/rule-form.test.ts（36 个用例；需要 Node 22.6+，23.6+ 免开关）
npm run build       # 打包到 dist/ 并校验
npm run validate    # valid (risk: elevated)
npm run pack        # 生成 g9wp@filename-sanitizer-0.4.0.fxplug
```

### 目录结构

```
manifest.json                 插件清单（interceptor + 设置 + 活动栏/设置视图）
fluxdown-plugin.config.json   入口 → 源文件映射
src/
  sanitize.ts                 纯函数：非法字符、截断、字节预算、URL 取名
  rules.ts                    URL 规则存储解析、URL glob 匹配、规则合并
  rule-form.ts                URL 规则表单 ↔ 存储记录转换与校验
  settings.ts                 flux.settings → 类型化/夹紧后的选项
  intercept.ts                prepare 阶段入口（读取存储规则 + 净化）
  main.tsx                    试验台视图 + URL 规则设置视图 + 命令
  sanitize.test.ts            单元测试
  rules.test.ts               URL 规则单元测试
  rule-form.test.ts           URL 规则表单单元测试
```

`tools/` 是本地开发辅助脚本，不随仓库提交，也不会打进插件包。
