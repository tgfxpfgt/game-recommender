# GameRecommender 复审报告（存疑求证第二轮）—— v14.43.0 / 2026-11-24

> **对象**：`game-recommender`（游戏雷达 Chrome MV3 扩展），manifest 14.43.0，HEAD `717d97a`（= origin/main，工作区干净），tag v14.43.0 → `0f2ed61`。
> **口径**：项目此前由其他 AI 工具维护，本轮对交接文档、前任记忆、既有审计结论**一律不信、逐条求证**。
> **与上一轮的关系**：上一轮《全面审计报告 v14.42.16》结论为"无 P0、工程成熟度高"。**该结论被本轮推翻**——
> 上一轮只验证了 lint / 类型 / 静态门禁 / 抽样单测，没有验证**交付给用户的那个产物**，也没有可用的 git。
> 本报告对其余沿用的旧结论单独标注"本轮未复核"。
> **证据等级标注**：【实跑】= 本机执行命令所得；【浏览器】= 真实 Chromium 实测；【源码】= 逐行读码；
> 【远端】= GitHub API 实查；【未复核】= 沿用上一轮、本轮未重验。
>
> **2026-12-05 补记**：本报告的问题清单已在 v14.43.1 批次处理完毕或显式挂账——修复映射、对本报告的
> 勘误、复审后的新发现与仍未处理项见 **§9**（正文 §0–§8 保持复审当日原貌，不回改）。

---

## 0. 一页结论

**一句话：扩展的"构建产物"（dist/）质量不错，但"发布出去的东西"是坏的，而且项目的全套门禁都看不见这件事。**

| 级别   | 数量 | 一句话                                                                                                                          |
| ------ | ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| **P0** | 1    | 官方发布 zip 解压后加载，**列表页好评率徽章 0 个**——内容管线启动即死。22 个 tag 受影响，已公开的 GitHub Release v14.39.0 即坏包 |
| **P1** | 5    | main 带红（4 条测试失败仍 bump/tag/push）· 一次静默的产品回归 · CI 连续 200 次零绿 · 三个门禁默认空转 · 文档/记忆与现实脱节     |
| **P2** | 8    | sink 门禁盲区 · 打包/构建双源 · 选测漏测路径 · 间歇红挂账约 40 个 minor · 油猴并非全功能等                                      |
| **P3** | 9    | 纵深防御与代码卫生类（无已知可利用漏洞）                                                                                        |

**用户最可能关心的那条遗留问题——“下载站无徽章”——根因极大概率就是 P0**：只要不是从 `dist/` 加载（装 zip、装仓库根都是同一种形态），徽章必然为零。

**必须先做的三件事**（均需你拍板，见 §7）：

1. 把打包源从仓库根切到 `dist/`，并新增"发布产物必须能渲染徽章"的验收，然后补发一个修复版。
2. 修掉 4 条过期断言 + 1 处提示文案回归，让 main 回到全绿。
3. 决定"工作纪律以哪套为准"（AGENTS.md 还是前任记忆里的精简指令）——这两套目前互相矛盾。

---

## 1. 审计范围与方法

| 环节                                  | 覆盖方式                                                  | 深度                                                                                                                                                                                                                                |
| ------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 构建 / 打包 / 门禁 / 脚本 / CI / 钩子 | 全文通读 + 实跑                                           | build.mjs、gate.mjs、test-changed.mjs、release-smoke.mjs、mutation-check.mjs、package.mjs、coverage-gate.mjs、gen-war.mjs、ci.yml、.githooks、manifest.json                                                                         |
| 测试体系                              | 实跑全链                                                  | 全量 gate、sim、integration、E2E、visual、缺陷回放（默认 + 全量）、CI 的 shard 命令本地复现                                                                                                                                         |
| 交付产物                              | 真实 Chromium 对照实验                                    | 发布 zip 解压目录 vs `dist/`，同 fixture、同 MOCK、同设置                                                                                                                                                                           |
| background / content / 页面层         | **定向精读 + 全仓横向扫描**（非逐行通读，见下方诚实声明） | 精读：service-worker、settings、llm-client、image-fetch、utils（出站层）、platform-detect 改动、4 个详情模板、徽章 working、options cache 面板、dashboard SVG。扫描：裸包名 import、HTML sink、直接 fetch、内联事件、平台标签消费方 |
| 既有材料                              | 逐条核实                                                  | HANDOVER、前任记忆 12 份、CONTRIBUTING、CHANGELOG、上一轮审计报告                                                                                                                                                                   |

**诚实声明**：代码量约 5.4 万行（不含测试/文档），本轮**没有做到逐行通读** background 93 个文件与 content 全部模块。
对未精读的部分，结论仅来自横向模式扫描，不能等同于"已审"——这是后续迭代的输入（§6 阶段 2）。

环境：Node v22.23.2 / npm 10.9.8 / Playwright 1.63.0；git 在 `F:\APP\Git\cmd\git.exe`（**不在 PATH**，这本身触发了 §3 的 P1-4c）。

---

## 2. P0：发布产物的内容管线启动即死

### 2.1 现象【浏览器】

| 同一 fixture、同一 MOCK 路由、同一 Chromium | 官方发布 zip v14.43.0                                                               | `dist/` 构建产物       |
| ------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------- |
| Service Worker / 设置读写                   | 正常                                                                                | 正常                   |
| 列表页 `.gr-rating-badge`                   | **0 个**（轮询 25 秒）                                                              | **8 个**（3 个列表项） |
| 状态栏                                      | 无                                                                                  | 有                     |
| 控制台 error                                | 「检测到扩展装载自源码树」「boot 失败，已应答 0 条排队消息」                        | 无                     |
| 模块链探针                                  | `preact-mount.js` / `status-bar.js` → `Failed to resolve module specifier "preact"` | 已打包，无此问题       |

### 2.2 根因链（四个环节各自"合理"，合起来致命）

1. **打包源错了**【源码】`scripts/package.mjs:21-23,41` 压缩的是**仓库根目录**，自构建器上线（`0bb9a16`，2026-11-14）以来从未切到 `dist/`。zip 内 `content/tracker.js` 与仓库源码逐字节相同（16,289B），而 dist 版是 352,395B 的打包产物；zip 内不含任何 `*.bundle.js`。
2. **源码形态已不可运行**【源码】`f008a91`（2026-11-21 13:14）引入 `content/core/preact-mount.js:23` 的裸包名 `import … from 'preact'`。浏览器原生 ESM 不解析裸包名，而 `status-bar.js` 属于 boot 必载模块 → `Promise.all` 拒绝 → boot 失败 → 列表 / 详情 / 徽章管线全死。**全仓库裸包名 import 仅此 1 处。**（上一个 Release v14.37.3 的内容侧裸包名文件数为 0，那时源码形态还能跑。）
3. **被测产物 ≠ 交付产物**【源码】E2E 验收的是 `dist/`（`GR_EXTENSION_DIR` 默认 dist）；`release-smoke.mjs` 与 CI 的 release-smoke job 对 zip 只检查"含 manifest 与 SW"。
4. **防线只打日志**【源码】`tracker.js:77-87` 的"源码树装载防呆"只 `console.error`；"注入心跳"只加载 `common.js`（它不依赖 preact，恒成功）——所以前任在 v14.42.11 得出的"心跳证实内容脚本正常运行"是**假安心**。这同时违反铁律 15（机制必须绑定可见输出）。

### 2.3 波及面【远端】【实跑】

- **受影响 tag：22 个（v14.38.0 ~ v14.43.0）**；首个受影响 tag v14.38.0 恰好打在引入故障的提交上。
- 真正挂到 GitHub Release 可供下载的只有 **v14.39.0**（北京时间 11-21 21:32 发布；zip 864,011B，**下载 3 次**）；v14.40.0 之后仅打 tag、未发 Release。
- 全项目 Release zip 历史总下载量约 67 → **受众极小，实际暴露面有限**；但流程缺陷是最高级别的——任何一次正式发布都会复发。
- 高度吻合交接挂账⑤：用户报"下载站无徽章"，前任诊断"用户装载了仓库根，应加载 dist/"。**装 zip 的用户同样中招**，前任的排查范围没覆盖到。

### 2.4 处理建议

- `package.mjs` 打包源改为 `dist/`；打包前断言 `dist/manifest.json` 的 version 等于根 manifest（防止打出陈旧 dist）。
- **新增发布产物验收**（本轮的对照实验脚本可直接产品化，约 30 秒）：解压 zip → 真实 Chromium 加载 → fixture 列表页 → 断言徽章 ≥ 1。接入 `release-smoke` 与全量 gate。
- 源码树守卫升级为用户可见：在页面上渲染一条"当前为源码形态，功能不可用，请加载 dist/"的横幅（铁律 15）。
- 补发修复版后，把 v14.39.0 的 Release 标注为已知坏包或替换附件。

---

## 3. P1：五项

### P1-1 main 带红：v14.43.0 是在全量门禁失败的状态下发布的【实跑】

- `npm run gate` 在 HEAD 上：静态门禁群 + lint + typecheck 全绿 → **`vitest（全量两阶段）` exit 1**，整条 gate 100 秒处中止。
- 失败 4 条（单文件复跑 2/2，确定性）：
  - `tests/unit/test-match-consensus.mjs` ×3：期望 `'模拟器'`/`'主机'`，实得 `'NS'`/`'NS2'`
  - `tests/integration/test-handlers.mjs:157`：期望 `'主机'`，实得 `'Xbox'`
- 根因：v14.43.0 是**单个提交**，给 `shared/platform-detect.js` 加了 96 行 `specificPlatformTag()`，把 `platformTag` 从"大类"改成"具体机型"；同步改了 2 个测试文件，**漏了项目自己立的"双管线一致性门禁"套件**。
- 它是怎么被放行的——v14.43.0 提交当晚的三次 `gate:fast`（`.gate-costs.jsonl` 原始记录）：

  | 时间      | 结果         | 关键步骤                                            |
  | --------- | ------------ | --------------------------------------------------- |
  | 21:20     | 中止         | `check:modules` 红                                  |
  | 21:21     | 中止         | `perf-budget` 红                                    |
  | **21:22** | **全绿通过** | **`vitest（受影响套件）` 仅 219ms**、缺陷回放 244ms |

  vitest 光启动就不止 1 秒——**一次改动双管线共享单源模块的提交，被一次零测试的快速门禁放行**。

- 门禁开销历史（自 11-14 有记录以来，本地时间）：全量 gate **没有任何一次完整走完全链**，每次终止于 vitest / mutations / visual / E2E 之一。
  v14.39.0 发布于 11-21 **21:32**——此前 19 分钟（21:13）那次全量 gate 刚以 **E2E 失败**告终；当天 5 次全量尝试无一全绿，发布照常进行。
  （注：GitHub API 返回的是 UTC，"13:32" 换算后即北京时间 21:32；v14.38.0 这个 tag 恰好打在引入故障的提交 `f008a91` 上。）

### P1-2 一次静默的产品回归（铁律 7：响应形状与消费方一致）【源码】

`content/list/badges/working.js:131`：

```js
rating.platformTag === '模拟器' ? t('badge.platformEmulatorTitle') : t('badge.platformConsoleTitle');
```

v14.43.0 之后，带 Switch / PS 标记的模拟器条目 `platformTag` 变成 `'NS'` / `'PS5'`，等值判断恒假 → **"模拟器版"提示文案对绝大多数模拟器条目失效，误显主机版文案**。生产方改了字段语义，消费方没跟上。

### P1-3 CI 已完全失去信号【远端】+【实跑】

- `ci.yml` 在 main 上最近 **200 次运行 0 次成功**（167 failure + 33 cancelled），最早一条追溯到 2026-09-28。
- 最新一次：`test` job 失败，其余 7 个 job 因 `needs: test` 全部跳过 → release-smoke / coverage / e2e / perf / security / visual **在这些运行里从未执行**。
- 本地复现 CI 命令：`vitest run --shard=1/2` 红（99s，失败项正是 P1-1 那 4 条）、`--shard=2/2` 绿——与远端现象吻合。
- 配置硬伤：
  - e2e job 跑 `npm run e2e`，而 package.json **没有这个脚本**（v14.37.3 退役旧壳后没改）——即便跑到也必红；
  - 两个 test job 用 `--shard` 单进程混跑 unit + sim，绕开项目自立的 B8 两阶段纪律；
  - 没有 build 步骤，没有任何针对 dist 的验收 → 对 P0 这类缺陷零覆盖；
  - release-smoke job 对同一个坏 zip 做"校验"。

### P1-4 三个门禁默认空转，且都以"通过"的面目出现

| 门禁                                     | 表面                                       | 实际【实跑】                                                                                                                                                                               |
| ---------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| (a) 缺陷回放                             | gate 末段"缺陷回放：放回必须变红"          | 全量 gate 未带 `--scope=full`（`gate.mjs:215`）。默认模式在干净工作区 **1 秒跑完、回放 0/11、打印 ✅**。以全量模式手动跑：**11/11 全部被抓住（174s）**——用例是好的，只是没人以全量模式调它 |
| (b) `npm run test:changed -- <改动文件>` | AGENTS / HANDOVER 都把它写成"日常批次首选" | 它是 `vitest run --changed <文件>`，不是选测脚本。有无 git 均 **"No test files found, exiting with code 0"**。真正的选测器是 `scripts/test-changed.mjs`                                    |
| (c) 覆盖率门禁                           | `coverage:gate`                            | PATH 无 git 时把 ENOENT 吞成空集 → **"✅ 无新增业务文件，覆盖率门禁通过"**。本机默认 shell 恰好无 git                                                                                      |

### P1-5 既有材料与现实脱节，且已经造成错误动作【源码】

| 断言                                                            | 出处                          | 核实结果                                                                                                                                    |
| --------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| "v14.43.0 已推送 + tag，工作区干净"                             | HANDOVER                      | **属实**                                                                                                                                    |
| "心跳 + 列表快照取证已上线，证实内容脚本正常运行"               | HANDOVER / 记忆               | **不成立**（见 §2.2 第 4 点）                                                                                                               |
| "用户装载了仓库根，应加载 dist/"                                | HANDOVER 挂账⑤                | **根因误判**：zip 用户同样不可用                                                                                                            |
| "18 条铁律"                                                     | HANDOVER                      | 笔误，AGENTS 实为 19 条                                                                                                                     |
| "全环节审计结论：无 P0，可当现状快照读"                         | HANDOVER 引上一轮报告         | **不成立**（见 §0）                                                                                                                         |
| 日常循环 `npm run test:changed -- <改动文件>`                   | HANDOVER §2                   | **空操作**（P1-4b）                                                                                                                         |
| "油猴零功能缺口"                                                | 记忆 userscript-gap-audit     | **口径误导**：@version 14.29.0、`@match` 仅 4 站（扩展 6 站）、MC / Steam250 / ITAD / 具体平台 关键词命中全为 0——是核心子集，不是全功能移植 |
| "小改动不跑 gate:fast、尽量交用户验证、bump 由用户确认发版才做" | 记忆 lean-workflow-directives | **与 AGENTS 直接冲突**（AGENTS：每批必跑 gate:fast、每批闭环含 bump）。挂账①"三批 UI 未真机验证"正是这套指令的产物                          |
| "当前 v14.42.12" / "e2e:dist" / "当前计数 v9.6.0"               | 记忆 MEMORY.md 等             | 过期（MEMORY.md 还有整段重复）                                                                                                              |
| "sim 2/2b 间歇红 10–30%，v6.4.10 起已知"                        | CONTRIBUTING                  | 仍挂账，无人定根因                                                                                                                          |

---

## 4. P2 / P3 清单

### P2

| #    | 问题                                                                                                                                                                                                                                                                                                 | 证据                                           | 建议                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------- |
| P2-1 | **"innerHTML 生产面清零"口径误导 + sink 门禁盲区**。`f008a91` 把 `.innerHTML =` 改道为 Preact `dangerouslySetInnerHTML`（语义等价），全仓约 11 处；`check-dom-sinks` 只数 `.innerHTML =`，于是打印"基线锁通过 1/1"。**逐点核对结论：实际安全**——4 个详情模板、debug 视图全部转义，SVG 构造器仅插数值 | 【源码】逐点                                   | 门禁把 `dangerouslySetInnerHTML` / `__html:` 纳入基线；文案改为"模板集中化" |
| P2-2 | `build.mjs` 的 `MANIFEST_MODULES`（16 项）是 `module-manifest.js` 之外的第二份手工清单                                                                                                                                                                                                               | build.mjs:38                                   | 从 module-manifest 派生                                                     |
| P2-3 | `concatPage` 对 `type=module` 的 .js 既并入 classic bundle 又保留独立 module tag（**双重执行**）                                                                                                                                                                                                     | build.mjs:241-265                              | 二选一；加断言                                                              |
| P2-4 | `test-changed.mjs`：`runFull` 用 `process.exit(r.status \|\| 0)`（status=null → 假绿）；白名单命中后 `runTargeted` 直接 exit，同批其它变更面不再执行；`SKIP_PREFIXES` 含 `welcome/`、`scripts/`；gate 的 visual 触发面不含 welcome / sidepanel / hub（v14.42.10 welcome TDZ 线上 bug 的漏出点）      | :200-204 / :224-232 / :59-72；gate.mjs:250-287 | 修退出码；逐变更面累积；补触发面                                            |
| P2-5 | gate 末步名为"release-smoke（发布打包冒烟）"，实际只跑 `npm run package`；真正的 `release-smoke.mjs` 不在 gate 内                                                                                                                                                                                    | gate.mjs:293                                   | 改名或接入真冒烟                                                            |
| P2-6 | 间歇红长期挂账：sim-list 节 2/2b/12（靠 retry:2 绷带）、sim-badges 8e（约 1/5，**无**绷带），根因均未明                                                                                                                                                                                              | CONTRIBUTING / HANDOVER                        | 一次性立项定位，不接受"隔离复跑即绿"作为长期答案                            |
| P2-7 | 油猴落后 14 个 minor，且 `USERSCRIPT_GAP_BASELINE = 14`——下一次 minor bump 即红                                                                                                                                                                                                                      | release-smoke.mjs:72                           | 先明确油猴定位（核心子集 or 全功能），再决定投入                            |
| P2-8 | `CONTRIBUTING.md` 大面积陈旧（零构建注入 / 26 套件 / 自研 FakeEl / v10.5.1 CI 现状 / sh 脚本）                                                                                                                                                                                                       | 【源码】                                       | 随文档批重写                                                                |

### P3（纵深防御与代码卫生，无已知可利用漏洞）

1. `FETCH_IMAGE_DATA_URL`：大小上限在**下载完整 body 之后**才检查，且 `maxKb` 由调用方给出无上界 → 改为按 `Content-Length` 预检 + 流式截断。
2. `fetchWithTimeout` 手动跟随重定向时，`Authorization` 头会原样发往跨域目标 → 跨 origin 时剥除。
3. options 的 LLM"测试连接"在扩展页里直接 `fetch`（无超时、不复用后台的 https / 非私有地址校验，铁律 8 旁路；测试通过的端点后台未必肯用）→ 走后台 action。
4. `getSettings()` 返回缓存对象本身，调用方就地改字段（写失败时缓存已脏）→ 返回副本。
5. `SAVE_SETTINGS` 无顶层键白名单（有 sender 来源门禁兜底，仅扩展页可调）【上一轮提出，本轮源码复核仍成立】。
6. `cache-formatters.js`：`formatRatingBadge` 的 `${rate}%` 未做数值归一；`formatDownloadUrls` 的 href 不校验协议（MV3 CSP 拦 `javascript:` 执行，属纵深防御）。
7. `deepMergeSettings` 对 object / array 只比 `typeof`，二者互换可入库。
8. dist 无 sourcemap、`minify:false`（SW 1.02MB）——发布体积与线上可诊断性两头都不占。
9. `first-run.json` 的 Metacritic 证据写明"与 fetchMetacriticScore **同构**"——同构复刻 ≠ 产品代码路径实证。

**上一轮提出、本轮未复核**【未复核】：依赖 major 落后、`.trae` 未忽略、docs/reports 堆积 HTML、npm audit 受镜像限制。**本轮复核仍成立**：pr-agent 工作流用浮动 tag `@v0.50.0` 而非 SHA。

---

## 5. 各环节评价

| 环节                  | 评分                      | 依据                                                                                                                                                |
| --------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **编码**              | ★★★★☆                     | 转义纪律到位（4 个详情模板约 30 个插值点全部转义）；双语注释；JSDoc 渐进类型；分层单向。扣分：消费方契约被静默破坏（P1-2）、缓存对象共享            |
| **工程 / 构建**       | ★★☆☆☆                     | 自研双策略构建器对 dist 有效；但打包源错（P0）、清单双源、双重执行、构建回写 4 类被跟踪生成文件                                                     |
| **功能**              | dist ★★★★☆ / **发布包 0** | 列表 / 详情 / 徽章 / 限免 / 侧栏 / 诊断体系完整且设计细致；但用户拿到的那份不工作                                                                   |
| **工作逻辑 / 可靠性** | ★★★★☆                     | 预约制 Steam 限速、逐跳重定向校验、故障三态、分级退避、有界重试、OPFS 分文件——这些是真正的工程功底。扣分：间歇红挂账                                |
| **调用资源**          | ★★★★☆                     | ENDPOINTS 单源、外部引用锁（30 天保鲜）、首次运行证据。扣分：证据口径"同构"、P3-1/2                                                                 |
| **使用组件**          | ★★★☆☆                     | Preact 经 shim 引入合理；但迁移把 sink 改名而非消除，且让源码形态失去可运行性（P0 第 2 环）                                                         |
| **上游技术 / 依赖**   | ★★★☆☆                     | 本机 Node 22 vs CI Node 20；vitest 4 / esbuild 0.28 新。依赖新旧【未复核】                                                                          |
| **UI**                | ★★★☆☆                     | 仅在 fixture 上验证过；三批 UI 改动未在真实下载站看过；v14.43.0 提示文案回归                                                                        |
| **测试**              | ★★☆☆☆                     | 单测阶段 1200 条 + 真实 DOM sim + Playwright E2E + 11 条有效变异——数量与设计都是上乘；**但选测漏测、CI 全红、被测产物错位，导致"全绿"不等于"可用"** |

**贯穿性判断**：这个项目的问题不在"做得少"，而在**门禁数量与门禁有效性严重不成比例**——
静态门禁 11 道、预算、基线锁、棘轮一应俱全，却没有任何一道回答"用户装上的那份能不能出徽章"。

---

## 6. 处理建议与迭代方案

### 阶段 0 · 止血（1 个批次，预计 2–3 小时，产出 v14.43.1）

| #   | 动作                                                                               | 验收标准                                              |
| --- | ---------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 0.1 | `package.mjs` 打包源 → `dist/` + 版本一致性断言                                    | zip 内含 `*.bundle.js`，不含 `content/core/*.js` 源码 |
| 0.2 | 新增发布产物验收脚本（本轮对照实验产品化）并接入 `release-smoke` 与 gate           | 对旧形态 zip 必红；对 dist 形态必绿                   |
| 0.3 | 修 4 条过期断言 + `working.js` 提示文案（按 §7 决策 D2 的口径）                    | `npm run gate` 全链首次走完                           |
| 0.4 | CI：`e2e` → `e2e:pw`；test 改为两阶段 `npm test`；Node 22；加 build + 产物验收 job | main 上 CI 首次全绿                                   |
| 0.5 | gate：缺陷回放带 `--scope=full`；末步改名；覆盖率门禁无 git 时**判红**而非判绿     | 三个空转点各自有反例测试                              |
| 0.6 | `package.json` 的 `test:changed` 改为委托 `scripts/test-changed.mjs`               | 文档命令与实际行为一致                                |
| 0.7 | 源码树守卫升级为页面可见横幅                                                       | 源码形态下用户能看到原因                              |

### 阶段 1 · 固本（1–2 周）

- `test-changed.mjs` 退出码与多变更面累积；visual 触发面补 welcome / sidepanel / hub。
- `MANIFEST_MODULES` 从 module-manifest 派生；`concatPage` 双重执行修复。
- DOM sink 门禁纳入 `dangerouslySetInnerHTML`。
- 间歇红立项：先 sim-badges 8e（无绷带），一次只查一个，结论写入 CONTRIBUTING。
- 文档一次对齐：重写 CONTRIBUTING；修正 HANDOVER（铁律条数、日常循环命令、挂账⑤根因）；AGENTS 同步本报告的教训。
- **前任记忆处置**：标记为只读历史资料，不再作为指令来源（见 §7 决策 D4）。
- 油猴：先刷词表快照，再按定位决定是否补 MC / 站点。

### 阶段 2 · 提效（2–4 周）

- **未精读代码的补审**（background 约 70 个文件、content 其余模块、页面层）：以数据流为线索——"页面输入 → 名称提取 → 检索 → 缓存 → 渲染"，每条链路读完整。
- SW 开 sourcemap + 适度压缩；CI 预算按 CI 机器重定基线。
- **做减法**：合并或退役重复门禁，把预算让给"发布产物验收"这一道。
- UI 真机验证清单：用本轮探针改成截图比对，覆盖 6 个站点的列表页与详情页。
- first-run 证据改为产品代码路径直采。
- P3 批量收口。

---

## 7. 需要你裁决的事项

| #      | 决策                                                                                       | 我的建议                                                                                                        |
| ------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| **D1** | 是否批准阶段 0（改 `package.mjs` 等产品代码）并补发 v14.43.1；v14.39.0 的 Release 如何处置 | 批准，尽快补发；v14.39.0 标注为坏包                                                                             |
| **D2** | 带 Switch / PS 标记的**模拟器**条目，标签应显示具体机型（`NS`）还是 `模拟器`？             | 显示具体机型可以，但提示文案应按"大类"判断而非按标签字符串比较——需要产品侧补一个 kind 字段                      |
| **D3** | 工作纪律以 AGENTS 为准，还是以前任记忆的精简指令为准                                       | **以 AGENTS 为准**，但把"最小"定义清楚：任何批次不得零测试通过；UI 批次的真机验证由我做（我有探针），不转嫁给你 |
| **D4** | 前任记忆（ZCode 目录）如何处置                                                             | 冻结为只读；不可推导的持久事实已核实者迁入 AGENTS / HANDOVER                                                    |
| **D5** | 完整发版（tag + gh release，交接挂账②）                                                    | 并入 D1：修复版即作为下一次正式发版，且必须全量 gate 全链绿                                                     |
| **D6** | 油猴定位：核心子集还是全功能                                                               | 先定位为核心子集并写明范围，消除"零缺口"的误导                                                                  |

---

## 8. 附录：证据复现

```powershell
# git 不在 PATH，先补
$env:PATH = "F:\APP\Git\cmd;" + $env:PATH

# P1-1 全量 gate 在 HEAD 上的状态（约 2 分钟后中止于 vitest）
npm run gate

# P1-4a 默认缺陷回放（1 秒、0 条）对比全量（约 3 分钟、11 条）
npm run verify:mutations
npm run verify:mutations -- --scope=full

# P1-4b 文档命令的真实行为
npm run test:changed -- content/core/status-bar.js

# P1-3 CI 命令本地复现
npx vitest run --shard=1/2

# P0 对照实验：把 GR_EXTENSION_DIR 分别指向 zip 解压目录与 dist/
# （实验脚本留在助手工作区 probe.mjs，可按 §6 的 0.2 产品化）
```

**本轮实跑的副作用**（均已核对，仓库工作区仍然干净）：`npm run build` 刷新了被忽略的 `dist/`；gate 的打包步骤重新生成了被忽略的 `release/game-recommender-v14.43.0.zip`（内容同源，仅时间戳变化；原包已另存副本作为物证）；测试生成了被忽略的 `tests/fixtures/list-page.html`。

---

## 9. 勘误与后续修复（2026-12-05 补记）

> 用户裁决（2026-11-25）："1.批准。2.NS。3.按你建议做。4.完成全面扫描，然后修复所有问题。"
> D4（前任记忆冻结）与 D6（油猴定位）未单独表态，按"不动"处理。执行路径：全仓扫描 → 分批修复
> （每项带回归用例 + 缺陷回放登记）→ 文档对齐 → 全量门禁 → 发布 v14.43.1。

### 9.1 对本报告的勘误

| 原文 | 勘误 |
| --- | --- |
| §3 P1-4(c) "PATH 无 git 时把 ENOENT 吞成空集 → 判绿" | **实验推翻**：git 缺失时脚本以"命令失败"崩溃退出（判红，不是判绿）。真实缺陷是另一处——注释声称的"无 origin/main 时回退 HEAD~1"分支因探测命令失败即 exit 而**永远不可达**（单分支克隆 / 浅克隆同样直接崩溃），基线计算的外层兜底还会把异常吞成空集。v14.43.1：探测类命令不再致命、回退可达、基线算不出时 fail-closed 判红。 |
| §2.2 第 2 点 "全仓库裸包名 import 仅此 1 处" | 口径应为"**内容脚本侧**仅此 1 处"。页面侧另有 6 个 `*.preact.mjs` 组件同样依赖裸包名——源码树形态下页面状态区静默空白（控制台 ReferenceError，无可见提示），复审后新发现，见 9.3(h)。 |
| §6 阶段 0 · 0.4 "Node 22" | CI 仍为 Node 20（本机 Node 22 与 CI 的版本差保留为已知项；新增测试不使用 `import.meta.dirname`）。 |
| §5 "11 条有效变异" | 指复审当日存量。v14.43.1 新增 34 条，共 45 条，全部单条回放验证为红。 |

### 9.2 修复映射（v14.43.1）

| 发现 | 修复 | 回归证据（用例 / 缺陷回放 id） |
| --- | --- | --- |
| **P0** 发布包 = 源码树 | `package` 源 = dist，`assertLoadableDist` 单源（build / package / package-smoke 共用）；`release:smoke` = 版本四处同步 + zip ≡ dist 逐字节（`scripts/zip.mjs`）+ `package-smoke` 真实 Chromium 实装验收（SW 就绪 / 设置往返 / 列表好评率徽章 ≥1）；gate:fast 与全量 gate 末尾均执行；CI release-smoke job 同源 | test-release-artifact；`sourcetree-packaged-as-release`、`bare-preact-left-in-bundle` |
| P0 · 2.2 第 4 点 源码树守卫只打日志 | 页面可见横幅 `showSourceTreeBanner()`（铁律 15） | `sourcetree-guard-log-only` |
| P1-1 / P1-2 过期断言与提示文案 | 提示文案改按大类 `platformKind` 判断（用户裁决 2 = NS：标签显示具体机型）；4 条断言对齐 | sim-badges 8h、test-handlers、test-match-consensus；`platform-tooltip-by-tag` |
| P1-3 CI 失去信号 | ci.yml 重写为镜像本地 gate：test（两阶段）/ static-gates（静态门禁群 + 全量回放 + 体积预算 + WAR）/ coverage-gate / release-smoke（真实 Chromium）/ perf / e2e（`e2e:pw`）/ visual / security；pr-agent 钉 commit SHA | —（CI 实跑结果见发版记录） |
| P1-4(a) 缺陷回放空转 | 全量 gate `--scope=full`（fast 保持变更面口径） | test-gate-tools |
| P1-4(b) `test:changed` 空操作 | package.json 委托 `scripts/test-changed.mjs` | — |
| P1-4(c) 覆盖率门禁 | 回退可达 + fail-closed | test-gate-tools；`coverage-baseline-fallback-unreachable` |
| P2-1 / P3-6 sink 盲区 | `check-dom-sinks` 精确相等基线并纳入 `dangerouslySetInnerHTML` / `insertAdjacentHTML`；好评率徽章数值归一；title 属性 escapeAttr；href 过 `safeHref` | `dom-sinks-blind-to-preact-sink`、`rating-badge-nonfinite-unchecked`、`rating-badge-bare-interp`、`freshness-title-unescaped`、`cache-download-url-bare-href`、`sidepanel-claim-link-unguarded` |
| P2-2 清单双源 | build.mjs 装载桥清单派生自 module-manifest | — |
| P2-3 双重执行 | 仅 `.mjs` 保持独立 tag；`.js` 模块转 IIFE 并入 classic bundle | `build-module-js-double-exec` |
| P2-4 选测器 | 退出码 / 多变更面累积 / SKIP_PREFIXES / 夹具→套件映射；visual 触发面补 welcome / sidepanel / hub | `selector-full-run-signal-false-green`、`selector-exit-code-null-passes`、`selector-targeted-early-exit`、`selector-skips-welcome-scripts`、`selector-stale-suite-path`、`empty-match-passes-explicit-list` |
| P2-5 gate 末步名实不符 | 拆为 `package（源 = dist）` + `release-smoke（zip ≡ dist + 实装验收）` 两步 | — |
| P2-8 CONTRIBUTING 陈旧 | 重写陈旧段（构建形态 / 目录 / 钩子 / CI / 发布 / 测试基线 / FakeEl / 扫描工具）；AGENTS / playbooks / HANDOVER 事实对齐 | — |
| P3-1 图片代取上限 | 上限钳制 [1, 30720] KB；Content-Length 预检 + 流式读取超限即断 | test-image-fetch；`image-fetch-reads-whole-body`、`image-fetch-maxkb-unbounded` |
| P3-2 跨域重定向带凭据 | 逐跳 `headersForRedirect`（同源原样；跨源剥离 authorization / cookie / token 类） | test-outbound §6；`redirect-hops-reuse-credentials` |
| P3-3 页面裸 fetch | 新 action `TEST_LLM_CONNECTION` 走后台，复用同一准入校验；扩展页层零裸 fetch 守卫 | test-outbound §7；`llm-probe-skips-admission`、`llm-probe-contract-loose`、`page-llm-probe-bare-fetch` |
| P3-4 / 5 / 7 设置 | getSettings 返回深拷贝；顶层键白名单（保存与读路径）；形态判等加 `Array.isArray` | test-storage；`settings-array-object-shape`、`settings-cache-object-leaks`、`settings-save-unknown-keys`、`settings-read-unknown-keys` |
| pr-agent 浮动 tag | 钉 commit SHA | — |

### 9.3 复审后新发现（全仓扫描与修复期间，原报告未列）

| # | 发现 | 处置 |
| --- | --- | --- |
| a | **XSS 插值扫描器空转**：旧入口只看"含 `.innerHTML =` 的行"，HTML 构建迁入模板助手后生产代码命中 0 行 → 检出恒 0 ≤ 基线 75，"只降不升"从未生效；`.mjs` 组件因只收 `.js` 从未被扫 | 重写为 HTML 词法器（`tests/integration/html-lexer.mjs`）+ 登记白名单双向精确相等；`xss-scan-entry-blind`、`xss-new-interp-unregistered` |
| b | **站点主机名归属用 `includes` 子串匹配**（6 处）——`notxdgame.com`、`store.steampowered.com.evil.tld` 同样命中，追踪开关 / 页面功能 / 规则选择 / 布局兜底可被仿冒域触发 | 单源 `shared/site-host.js`（相等或子域）；`host-substring-lookalike` |
| c | href 协议判定散落且不完整（tracking.js 自持一份、qr-unlock.js 内联，其余未校验） | 单源 `safeHref`（`shared/escape.js`），7 个消费点接入；`href-pseudo-scheme-passed` |
| d | **visual 默认被测对象是仓库根**（源码树）：测的是 dist 之外的另一套代码路径，且页面组件在源码形态必然失效 | visual / E2E / 打包统一验收 dist，visual 内聚 build；启动冒烟页（welcome / sidepanel / hub / freegames）；`visual-smoke-always-pass` |
| e | 覆盖率门禁回退分支不可达（见 9.1 第一条） | 已修 |
| f | gate:fast 触发面外的 welcome / sidepanel / hub 页面脚本改动零验证 | 触发面补齐（随 P2-4） |
| g | `scripts/release.mjs` 落后于现行流程（只 bump 两处、轻量 tag、不附 zip） | 加警示头注；删除或重写待裁决 |
| h | 源码形态下页面状态区静默空白（见 9.1 第二条） | 横幅统一说明"源码形态功能不可用"；是否把 preact 改 vendored 相对路径待裁决 |
| i | **manifest WAR 漂移**：纵深防御批次新增的 `shared/site-host.js`（内容模块静态依赖）未进根 manifest 的 `web_accessible_resources`。dist 的 WAR 由构建折叠为 1 组不受影响；源码树形态真机实测控制台 `Denying load of …/shared/site-host.js`。gate 的 `gen-war --check` 本会打回——该批次只跑过 `npm test`、未跑全量 gate，故到真机验证才暴露 | `npm run war:gen` 回写（manifest 仅 1 行差异）；`war:gen` 追加 prettier（`--write` 产物此前非 prettier 格式，会带出 70 行纯空白 diff） |
| j | **设置页 LLM Temperature 标签错标度**：回显显示"30.0"而非"0.3"（滑块 input 处理器按 /100 计算，HTML 静态默认也是"0.3"）；单测断言 `'42.0'` 把错误值锁成了基线 | 标签改取滑块吸附后的实际值 /100（与滑块显示、保存值一致）；断言改正（test-options-render） |
| k | **14 组滑块的手输框回显后为空**：`bindRangeNumberInputs` 只在滑块 input 事件后同步，首载 / 恢复默认 / 导入配置后一直为空，直到拖动滑块（真机实测 `#llmTempInput` / `#minRatingInput` 均空） | `renderSettings` 末尾 `syncRangeInputs()`；真实 range/number 元素单测 + 真机 14/14 一致 |
| l | 设置页滑块组 `.gr-range-group` / `.gr-range-value` 没有任何样式，`.mini-input` 规则只存在于 popup.css——暗色主题下是白底原生数字框（证据截图 `ui-llm-temp-after.png`） | **未修**：涉及 19 套主题观感与 visual 基线更新，待裁决 |
| m | **门禁收尾的耗时异常告警跨模式混比**：全量门的缺陷回放（全量范围，约 5 分钟）与快速门禁的历史（按变更面，秒级）取同一个中位数，每次全量门禁都会误报"约为近期中位数 9.7 倍"（两次全量门禁实证）——告警疲劳后真异常会被忽略 | 改为只与同模式的历史比较（`reportCostAnomalies`）；回归用例（test-cost-history，旧实现下为红）+ `cost-anomaly-cross-mode-median` |
| n | **本地绿、CI 红的四类环境差**（v14.43.1 发版后 CI 首跑实测）：① `check:refs` 对构建产物 `shared/preact-globals.js` 的判定依赖工作区是否 build 过（本机有文件 → 绿；干净检出 → 红）；② release-smoke 作业从不打包，而 v14.43.1 起缺 zip 由"跳过"改为硬失败；③ `npm audit` 检出 8 个漏洞（dev 链路：vitest→vite/@vitest/mocker、eslint→js-yaml/cross-spawn/brace-expansion，含 1 critical）；④ `test-mechanisms` 的看门狗软阈值断言 `elapsedMs ≥ 20` 依赖计时器不早触发（CI 实测 19ms） | ① 生成物豁免 + 生成脚本举证（`classifyMissingRef`，脚本改走 isMain 守卫并有单测）；② CI 作业补 `npm run package`；③ vitest/@vitest/coverage-v8 4.1.12 + 传递依赖补丁（audit → 0）；④ 断言放宽为 15–80ms 并写明计时器可早 ~1ms；另修 `package-lock.json` 根版本自 v14.35.0 起漂移（bump 只写两处 → npm 10 arborist 崩溃），bump 改五处 + 版本同步单测。批次 = v14.43.2 |

### 9.4 仍未处理（需 owner 裁决或另行立项）

- AGENTS 铁律修订提案：铁律 1 补 `safeHref`、铁律 13 补判定类单源（site-host / safeHref / platform-detect）、铁律 17 补"全量门 `--scope=full`"。本批只做 AGENTS 非铁律段落的事实更正。
- P2-6 间歇红（sim-badges 8e 未定根因）；P2-7 油猴基线（`USERSCRIPT_GAP_BASELINE = 14`，下次 minor bump 即红）；D6。
- P3-8（sourcemap / 压缩）、P3-9（first-run 证据改产品路径直采）。
- `release.mjs` 处置、preact vendoring、手动映射标签与自动识别短码是否统一、md/json 的 prettier 漂移、旧 worktree 清理、依赖大版本升级、docs/reports 堆积的 HTML、`.trae` 忽略。
- 设置页滑块组无样式（9.3 l）：补 options.css 规则 + 重采 visual 基线，是否并入下一批次待裁决。
- §6 阶段 2 的"未精读代码补审"：全仓扫描已做（静态横向 + 高风险模块精读），**不等同于逐行通读**——数据流逐链精读仍是后续输入。

### 9.5 UI 真机验证（D3，2026-12-05）

方法：headless Chromium 持久上下文装载扩展（仿 `scripts/package-smoke.mjs`：等 Service Worker 就绪 + fixture
服务器 + host-resolver 映射），分别以**仓库根**与 **dist/** 为扩展目录各跑一遍；"测试连接"用可信鼠标
事件点击。页内耗时用 MutationObserver + `sendMessage` 包装在页面内计时，与自动化的点击 / 轮询开销分开
（headless 下首次输入往返 0.5–4s，属自动化开销，不计为产品延迟）。

| 场景 | 结果 |
| --- | --- |
| 源码树（仓库根直载） | 横幅可见（450×77，右上角），文案含"加载其中的 dist 文件夹"指引与"打开自检页"按钮；好评率徽章 0（与横幅一致）；控制台 1 条告警 |
| dist（构建产物） | 列表好评率徽章 8 个（如"⭐ 7.9 \| — \| 推测 ✓ 88%"）；无横幅 |
| 设置页"测试连接"→ 后台 `TEST_LLM_CONNECTION` | 非 https 远程端点：页内 2ms 显示"❌ 连接失败: Error: llm-endpoint-insecure: 远程 LLM 端点必须使用 https"（error 样式）；不可达端点：71ms 归一为"Failed to fetch"（远小于 25s 超时上限）；本地端点（预授予 host 权限、端口关闭）：27ms；未预授予：发起权限申请——headless 无授权弹窗故挂起于"测试中..."，真实 Chrome 显示授权气泡（环境限制，非产品缺陷） |
| 滑块回显（9.3 j / k 修复后） | 14 组滑块手输框与滑块值 14/14 一致；LLM Temperature 标签"0.3"、手输框"30" |

证据：`docs/reports/ui-verify-v14.43.1-2026-12-05/`（截图 6 张、结果 3 份、探针脚本 6 个）。
局限：仅 headless；授权弹窗的交互路径（用户点"允许"后的结果）未做有头验证。

### 9.6 全量门禁与墙钟预算（F6，2026-12-12 至 12-14）

本批是仓库第一次完整跑通全量门禁（此前全量门均在 vitest 或缺陷回放处中止，见 P1-1）。

| 运行 | 结果 | 整条墙钟 |
| --- | --- | --- |
| 第 1 次（2026-12-12，冷缓存） | 各步骤全部通过；整条墙钟超过旧预算 615 秒，被判失败 | 789.3s |
| 第 2 次（预算重锁后） | 全部门禁通过：缺陷回放全部被抓住、覆盖率门禁、E2E、视觉回归 12/12、发布包与 dist 逐字节一致、真实 Chromium 实装验收（列表好评率徽章 8 个） | 752.9s |
| 第 3 次（发版前终验，含告警修复与 45 条登记） | 全部门禁通过；耗时异常告警不再误报 | 731.1s |

超预算的定性：各步骤均未超自身上限，也没有单个步骤超过近期中位数的 1.5 倍；原因是整条预算 615 秒
测于缺陷回放按变更面回放（203 毫秒级）的时期，而全量门现在固定回放全部登记项（每次约 5 分钟）。
按"先复跑排除机器负载、仍超再调基线"的纪律重锁：全量门 1185 秒；端到端测试按隔离 3 轮实测
85.5 秒重校为 130 秒；新增文件覆盖率门按本批新增文件面实测 37.8 秒重校为 60 秒。数值与理由记在
`scripts/suite-budgets.json` 与 spec L3。

### 9.7 v14.43.1 发版与 CI 首跑（F8，2026-12-14）

发版侧：commit `654c520`（114 文件）推送成功，annotated tag `v14.43.1` 推送成功，GitHub Release v14.43.1
已创建并附 `game-recommender-v14.43.1.zip`（57 文件 / 521,142 字节 / sha256 `1da6772f…31651`，
与本地打包一致）。CI 运行 `49140651144`（main@654c520）八个作业：test / coverage-gate / e2e / visual 绿，
static-gates / release-smoke / security / perf 红。

| 红项 | 根因（实测） | 处置（v14.43.2） |
| --- | --- | --- |
| static-gates | `check:refs` 判 `CONTRIBUTING.md → shared/preact-globals.js` 断链。该文件是 build 产物（.gitignore 排除），本机 build 过 → 门禁绿；CI 干净检出 → 红。"门禁结论依赖开发机状态" | 生成物豁免（`GENERATED_ARTIFACTS`）+ 必须能在生成脚本里找到产出痕迹，否则报"豁免过期"；脚本加 isMain 守卫并补 4 条单测 |
| release-smoke | 作业只跑 `npm run release:smoke`，而 v14.43.1 起 zip 缺失由"跳过"改为硬失败（zip ≡ dist 校验需要先打包） | 作业改 `npm run package && xvfb-run -a npm run release:smoke` |
| security | `npm audit --audit-level=high`：8 漏洞（3 moderate / 4 high / 1 critical）。链路：vitest 4.1.10 → vite 8.2.1、@vitest/mocker；eslint 9.39.5 → js-yaml 4.3.1、cross-spawn 7.0.6、brace-expansion 1.1.18 | vitest / @vitest/coverage-v8 → 4.1.12；vite 8.4.2、js-yaml 4.3.3、cross-spawn 7.1.2、brace-expansion 1.1.22、source-map-js 1.3.0；`npm audit` → 0 |
| perf | 不是预算超限，是 `test-mechanisms` 的"withWatchdog 软阈值"断言 `elapsedMs ≥ 20` 在 CI 实测 19ms（Node 计时器可比设定值早约 1ms 触发）。此外该步预算 90 秒是 v7.3.0 的旧口径，而该步实测单进程全量 vitest 112 秒——即使断言修好也会超预算 | 断言改为 15–80ms 区间并写明依据；预算按实测重锁为 150 秒（本地 Windows 全量 170–178 秒，只按 CI 口径锁） |

附带修复：`package-lock.json` 根 name/version 自 v14.35.0 起未随 bump 更新，npm 10 的 arborist 在该
状态下执行 install/update 直接崩溃（`Cannot read properties of null (reading 'edgesOut')`，只能用
npm 11 或重建锁文件绕开）。bump 脚本改为五处同步（含锁文件根元数据），并新增版本同步单测
（package/manifest/lock/CHANGELOG/welcome 五处一致）。

本地按 CI 口径复跑：`npm run package` → `npm run release:smoke` 通过；全量门禁 v14.43.2 终态 684.7 秒
（预算 1185 秒）全绿，终态 zip 57 文件 / 521,670 字节 / sha256 `4224fe03…35904`，实装验收徽章 8 个。
剩余观察：CI 首跑后的 static-gates 全量缺陷回放在 GitHub runner 上的耗时尚未有基线，若逼近作业
上限再按"隔离实测 → 重锁"处理；`test:timed` 预算已按 CI 实测（该步 112 秒）重锁为 150 秒。

**二次运行（run `49234252701`，main@24ef9c5）**：test / release-smoke / security 绿（打包修复与 audit 清零
生效），static-gates 仍在 1 秒内红——同一"门禁结论依赖 build 产物"族：`check:modules` 的模块索引
把 `shared/preact-globals.js` 也算作模块（本机 build 过 = 190，CI 干净检出 = 189）。处置：生成物登记表
收为单源 `scripts/generated-artifacts.mjs`（引用检查与模块索引共用），`gen-module-index` 跳过登记路径，
重建索引（189 模块 / 不变式 5 / 豁免 0），并补 3 条单测（索引不含生成物行、声明模块数 = 表格行数、
登记项必须带 generator + reason）。教训强化：任何"扫描仓库目录"的门禁都必须显式声明对构建产物的口径。

