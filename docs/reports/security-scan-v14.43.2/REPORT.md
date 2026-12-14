# 安全深度扫描报告 — v14.43.2

- 扫描日期：2026-12-14
- 扫描对象：commit `24ef9c5`（fix(ci): CI 四项作业失败修复与依赖安全更新（v14.43.2））；全库一轮
- 工具链：Semgrep OSS 1.185.0（`p/javascript` + `p/owasp-top-ten` + `p/secrets` + `.semgrep/gr-dom-sinks.yml`，294 规则 / 425 个 git 跟踪文件，`.semgrepignore` 跳过 589 文件）+ eslint-plugin-security（常态入 lint 门禁，本批零告警）
- 本批焦点文件：`.github/workflows/ci.yml`、`scripts/bump.mjs`、`scripts/check-referenced-paths.mjs`、`tests/unit/test-gate-tools.mjs`、`tests/unit/test-mechanisms.mjs`、`tests/unit/test-release-artifact.mjs`、`package.json`、`package-lock.json`（依赖降险），以及门禁文档（AGENTS / CONTRIBUTING / playbooks / HANDOVER / 复审报告）

## 1. 结果总览

| 项 | 数值 |
|---|---|
| Semgrep findings | 15 条原始命中 = 10 个 sink 站点（双规则重叠计数），**全部人工定性为误报/受控形态，零真问题** |
| eslint-plugin-security | 0（`npm run lint --max-warnings 0` 全绿，全量门禁内通过） |
| 自定义 DOM-sink 规则 | 10/10（`check:dom-sinks` 基线逐文件精确相等，与 Semgrep 站点数一致） |
| Semgrep 解析告警 | 1（PartialParsing：`docs/reports/项目深度报告.html` 内含 JS 说明片段，非可执行路径，见 §2.4） |
| 依赖漏洞 | `npm audit --registry=https://registry.npmjs.org` → **0**（本批升级前 8：3 moderate / 4 high / 1 critical） |
| CodeQL | success（run `49234252697`，本批 push） |

## 2. Findings 逐条定性（铁律：全库 findings 必须逐条核对转义链）

### 2.1 双规则重叠的 6 个 trusted 注入点（12 条命中，误报）

`react-dangerouslysetinnerhtml`（通用 React 规则）与 `gr-dangerously-set-inner-html`（本项目自定义 DOM-sink 规则）对同一语句各报一条；`sidebar.js` 因跨行写法多出一行号命中。

| 位置 | 数据源 | 转义链核对 | 定性 |
|---|---|---|---|
| content/core/status-bar.js:176 | `debug.js` buildDebugHtml 全链 escapeHtml 预转义；sim 测试直驱注入为受控测试面 | ✅ trusted（test-escape-robust 覆盖） | 误报 |
| content/detail/inline-card.js:202 | `detailTemplates.steamInlineSection` | ✅ 模板全链 escapeHtml/escapeAttr，test-ui-pure 有转义断言 | 误报 |
| content/detail/sidebar.js:578–579 | `detailTemplates.steamSidebar` | ✅ 同上模板链，test-ui-pure 7 处断言覆盖 | 误报 |
| dashboard/dash-radar.js:99 | `renderProfileRadarSvg` 内部拼串 | ✅ 游戏名/数值全 `esc()` 转义后拼串 | 误报 |
| dashboard/dash-stats.js:194 | 趋势 SVG 串 | ✅ 内插全为 `toFixed`/日期 slice；日期文本显式 escapeHtml | 误报 |

### 2.2 options/panels/cache.js 的 5 个表格单元格注入（5 条 gr 规则命中，误报）

| 位置 | 格式化器 | 动态部分核对 | 定性 |
|---|---|---|---|
| 305 | `formatRatingBadge` | `${r}%` 为 `Number()` 归一后的有限数，非数值走"暂无"分支 | 误报（纯数值） |
| 329 | `formatTypeBadge` | `escapeHtml(type)`，颜色取自固定 map | 误报 |
| 333 | `formatModuleFreshness` | 标签/颜色为常量；title 属性经 `escapeAttr`（含设置值 TTL） | 误报 |
| 338 | `formatRecBadge` | `${pct}%` 为 `Math.round(Number()*100)` | 误报（纯数值） |
| 343 | `formatDownloadUrls` | href 过 `safeHref` 协议白名单 + `escapeAttr`；文本 `escapeHtml`；站点名 `escapeHtml` | 误报 |

注：本批 17 个提交文件均不含上述 sink；与 v14.39.0 报告相比，cache.js 5 处为既有站点（行号随面板增长漂移），本批自定义规则全量覆盖后首次计入。

### 2.3 形态说明

v14.38.0 起的全量迁移把 `.innerHTML =` 赋值 sink 收敛为 `dangerouslySetInnerHTML` 受控注入 + Preact 文本插值（天然转义）。Semgrep 按 API 形态告警，无法识别我方 trusted 注释链；`check:dom-sinks`（增量基线锁）+ 本报告（存量逐条定性）+ 自定义 `gr-dom-sinks` 规则三者互补。

### 2.4 解析告警（1 条，非代码路径）

`docs/reports/项目深度报告.html:1468` PartialParsing：该 HTML 是历史分析报告，正文用 `<pre>` 嵌了调度策略片段，Semgrep 的 JS 解析器按 HTML 内嵌脚本尝试解析失败。非可执行代码路径，不影响扫描覆盖（其余 425 文件解析率 ~99.9%）。

## 3. 结论

零真问题，无需挂账。本批唯一"安全面"实质变更是依赖降险（8 漏洞含 1 critical → 0）；新增代码（门禁脚本与单测）无网络、无 DOM、无 eval。扫描原始输出见同目录 `semgrep-raw.json`（35,878 字节）。

## 4. Seal

**seal = 本报告文件（REPORT.md）的 sha256**，发布时写入 gh release notes 与 `CHANGELOG.md` v14.43.2 条目。`semgrep-raw.json` 随报告入库（完整原始输出，供复核）。
