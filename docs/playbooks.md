# Playbooks — 需求类型 → 触点配方 / Task-Type Playbooks

> 目的：把"每类需求的固定触点 + 测试 + 坑"沉淀为查表，AI 助手与维护者
> **按类型直达文件**，不再探索式读码（token/时间收敛，2026-11-10）。
> 结构性事实（架构/铁律）在 AGENTS.md；本文件只存"怎么做某类需求的配方"。
> 新配方入库标准：同一类需求做过 ≥2 次、或单次探索读码 >5 文件。

## 通用前置（所有类型）

```bash
npm run gate:fast     # 提交前唯一门禁（受影响测试自动选择；白名单单源自动升级；
                      #   含静态门禁群 imports/refs/docs/modules/stubs/ext-refs/first-run/
                      #   corpus/agents-docs/dom-sinks/ast + 缺陷回放 + 体积预算 + 打包与
                      #   实装验收（package/release-smoke）+ 步骤级墙钟预算）
npm run verify:mutations -- --only <id>   # 修复类批次快速复核：放回缺陷必须红
npm run bump patch|minor "标题" "要点1" ...   # 版本五处一键（manifest/package/package-lock 根元数据/CHANGELOG.md/welcome）
node scripts/test-changed.mjs --base <ref> [--to <ref>]   # 预演受影响测试选择
```

## 模块索引（改任何模块前先查表）

`docs/modules/INDEX.md`（自动生成）给出每个模块的 职责/依赖/导出/**不变式**。
不变式列 = 改动前必须知道、但从代码里看不出来的约束（顺序依赖、并发假设、
幂等要求、单位约定）——**先读那一行，再读代码**，否则最容易被踩坏的就是它。
新增/调整不变式在模块文件头写 `@invariant …`；重生成
`node scripts/gen-module-index.mjs`；漂移由 `npm run check:modules` 在 gate:fast 拦截。
临时未实现处用 `@stub-ok: <原因>` 豁免（无原因文本不算豁免），且必须出现在索引
「豁免登记」表——未登记的豁免视为未实现。

## 0. 使用证据档案（v14.25.0，优化依据的数据入口）

**读**：`GET_USAGE_EVIDENCE_REPORT` action（扩展页）或一键诊断包（`GET_DIAGNOSTIC_BUNDLE`，
usageEvidence 字段同源附带）——报告含 counters（累计）/durations（p50/p90）/recentEvents7d
（近 7 天事件分布）/events（原始事件尾 80 条）。**优化/修问题前先读报告**：
match.urlCacheServe vs match.urlFetch 比例 = 缓存先行有效性；search 耗时 p90 =
"慢"类报告的量化；rating.fallback 层级分布 = 数据源健康；match.miss kind = 检索
未命中形态；reviews.structureDrift = 页面结构漂移预警。

**写（新增记录点）**：`recordUsageCounter(key)`（键须先登记 usage-evidence.js 的
COUNTER_KEYS）/`recordUsageDuration(key, ms)`（DURATION_KEYS）/`recordUsageEvent(cat, k, {kind, appId})`。
边界：只记类别/结果码/appId，**不记页面 URL 与游戏标题**（隐私）；全 fire-and-forget
（flush 自动排空在途 apply——applyChain 队列，勿绕过 enqueueApply）。

**运行期卡点排查（v14.28.9 diagTrace）**：`GET_DIAG_TRACE`（扩展页零参）或一键诊断包
`trace + traceVerdict` 字段——`classifyTrace()` 直接给出 `{verdict, stuckStage,
stuckDurMs, lastFailKind, cacheLayer, counts}`（判据：最后一个有 enter 无 exit 的
stage + 最近失败类别 + 波次进度 + 缓存命中层）。断网场景判定样例 = 录制夹具
`tests/fixtures/diag-trace-network.json`（verdict=network / stuckStage=search，
由 integration 真跑录制非手写；夹具 `schemaVersion` ≠ SCHEMA_VERSION 门禁即红）。
隐私：仅 hostname + 游戏名 6 位哈希，无完整 URL/标题/appId 明文。

---

## 1. Steam 浮窗（详情页）UI / 动作类

**触点**：`content/core/floats.js`（浮窗外壳/⚙ 菜单，menuItems 通用注入）→
`content/detail/sidebar.js`（编排壳：createSteamFloat 装配菜单项 menuState 注册表 + openManualSelect 手动面板单源装配）→
`content/detail/sidebar-actions.js`（回调工厂：makeOnRefresh/makeReportIssue/makePickPlatform）→
`content/detail/render/sidebar-html.js`（模板，纯 HTML 无绑定）→ `content/detail/candidates.js`（手动选择/机型专页）→ `styles/content.css`（如需样式类）。

**测试**：`tests/sim/sim-float-menu.mjs`（菜单机制 F 系列）+ `tests/sim/sim-detail.mjs` 节 9（渲染/未命中路径）+
`tests/unit/test-sidebar-actions.mjs`（回调工厂直调）+ `tests/unit/test-ui-pure.mjs`（模板分支）。

**坑**：

- 回调闭包随渲染重建——菜单等持久 UI 消费 menuState 注册表取最新闭包（v14.24.0 形态）。
- 动作按钮标记用 `data-menu-action`（E2E/测试选择器契约）；底部按钮已删除勿再新增。
- JS 注解可能比无注解更严格（null 初始化字段必须 `@type` 标注可空函数类型，否则 TS2349）。
- UI 交互行为级驱动以 sim（happy-dom 真实 DOM，v15 阶段 2 起）为准——旧 FakeEl 手写模拟已退役（不支持的选择器/不解析 innerHTML 的时代结束）；无法行为级驱动的结构要素仍按源码守卫惯例锁。
- 模板新增插值：XSS 门禁入口 = `tests/integration/html-lexer.mjs`（HTML 词法器），登记白名单 `scripts/xss-interp-allowlist.json` 与扫描结果**双向精确相等**——新增插值须登记并逐条人工定性（转义链核对），不再是"棘轮基线 +1"。DOM sink（innerHTML/dangerouslySetInnerHTML）另有 `check:dom-sinks` 精确相等基线锁。

## 2. 后台检索管线类

**触点**：`background/steam/orchestrator-detail.js`（详情管线：searchSteamGame 编排 + tryCacheServed 缓存判定）→
`background/handlers/steam.js`（消息入口：SEARCH_STEAM/GET_STEAM_BY_APPID/URL 索引第一候选/缓存先行 v14.24.0）→
`background/steam/api-*.js`（api-search 检索/api-reviews 评测/api-details 详情/api-assemble 装配）→
`background/storage/steam-cache.js`（FIELD_MODULES 字段路由——新字段一行归模块）。

**测试**：`tests/integration/test-handlers.mjs`（链路级）+ `tests/integration/test-orchestrator.mjs` + 纯函数入 test-api-pure。

**坑**：

- **缓存命中判定五重口径必须同步**：isDetailCacheComplete（steam-cache 单源，按字段所属模块判定）+ needsRatingRefetch + hasInvertedReviewCounts + cnReviewsFetchedAt + namesRelated——orchestrator tryCacheServed 与 handlers 两处（URL 缓存先行/直取）三处同口径；未命中按 planDetailRefresh 只补缺失模块，漏一处=污染条目被该路径永久顶住。
- **双管线一致性（铁律 18，v14.31.0）**：列表/详情共语义逻辑禁止两份实现——置信度装配 `attachMatchConfidence` 单源 / MC 色 `__GR_PATTERNS__.mcColorFor` 单源 / errorType 三态同名同义 / 平台预检与映射消费同优先序（映射>模拟器>主机MC>PC）；有意差异须在 test-match-consensus「双管线一致性门禁」组注释登记；改单源后必跑该组。
- **api-details 去重表**（in-flight+10s TTL）跨测试用例残留会吞出站计数断言 → `resetAppDetailsDedupForTest()`。
- 404=空结果非失败 doctrine 逐路径审计；新端点先问"计入哪个熔断域"（不同主机不得连坐）。
- fetchSteamAppDetails mock 形状 = 顶层 `{appid:{success,data}}` 无外层包裹。
- matchAll 正则必须带 g 标志（catch 吞 TypeError → 静默失效）。

## 3. 新设置键全链

**触点**：`background/core/constants.js` DEFAULT_SETTINGS（settings.js 导入消费）→ options 面板（`options/panels/settings-render.js`+`settings-bind.js`）→ popup 必需集 → **保存映射逐键核对**（漏键=全量保存抹掉用户值，历史事故）→ `shared/`（如跨层消费）。

**测试**：`tests/unit/test-settings-sync.mjs`（机器门禁，漏同步直接红）+ `tests/unit/test-reset-defaults.mjs`。

**坑**：有意无 UI 的键入 OPTIONS_ALLOWLIST 并写理由；数值键走 clampNumericSettings 范围钳制（范围表 NUMERIC_RANGES 与契约/页面侧同口径）；**顶层键白名单**（v14.43.1）——DEFAULT_SETTINGS 之外的顶层键 saveSettings 不落盘、getSettings 不透出（新键必须先入 DEFAULT_SETTINGS）；**getSettings 返回深拷贝**——就地改字段不进缓存，改完必须 saveSettings（内部模块的"读-改-写"同理）。

## 4. 新消息 action

**触点**：`background/core/message-contract.js`（规则三登记：contract 规则 + handlers 表 + CONTENT_ALLOWED_ACTIONS 若内容侧发）→ handler 实现（对应领域文件）→ 消费方。

**测试**：`tests/unit/test-contract.mjs`（形状）+ `tests/integration/test-integrity.mjs`（静态扫描会抓漏登记——实战多次拦截）。

**坑**：**扩展页不得裸 `fetch(`**（v14.43.1，test-integrity「零裸 fetch」守卫）——页面层任何出站需求（连通性测试/取数）一律新 action 走后台 `fetchWithTimeout`（SSRF 校验/限速/审计/超时）；LLM 端点类请求的准入（远程 https/非私有地址）在 `core/llm-client.js` 单源，探测与推理共用 `buildLlmRequest`。

## 5. 新存储模块

**触点**：`data/storage-registry.js` STORAGE_MODULES **一行** + 业务文件；data-store 的 file/format 映射、DATA_MODULES、备份子集、清除范围全部派生——勿手改 MODULE_FILES/DATA_MODULES/BACKUP_CORE_KEYS。

**坑**：高频计数类必须 createDebouncedStore 三件套（回滚重试+flush 纳管+reset 取消挂起）；读-改-写必须 withLock；flush 链尾并入 flush.js 勿自持多锁。

## 6. 检索词表 / 匹配规则类

**触点**：`shared/retrieval-vocab.js`（保序词条单源——勿在业务新增噪声正则副本）→ 消费方读编译产物（getCompiledRetrievalRules）。

**测试**：test-retrieval-vocab（golden 等价）+ `npm run verify:match`（错题库回放）+ test-mismatch-samples。**改词表后油猴 `userscript/game-radar.user.js` 词表快照须同步**（test-userscript-pure 防漂移门禁会红）。

### 6b. 站点适配规则类（列表提取 / 非PC专列页识别）

**触点**：`adapters/sites/<site>.js` 规则字段（listItem/listPage/listPlatformHints/detailPlatformSelectors）→ 消费方 `content/adapters/builder.js`（提取三策略 + getListPlatformHint/getDetailPlatformHint，页级缓存）→ 后台 `platform-detect.js` 词表（CONSOLE/EMULATOR_MARKERS 整段匹配）。

**非PC专列页通用特征（v14.42.0 两站现网取证，识别套路）**：① URL 有专属分类路径（xdgame `/list/2/` 聚合 + `/game/117~122/` 细分；gamer520 `/yzb-2`）；② 页面标题写明"移植/模拟器"（`<title>`）；③ **平台标注在标题外**——条目级独立元素（xdgame `a.pl-type` 徽章、gamer520 WP 分类标签"移植P"），标题只含游戏名 → 标题级 detectPlatform 必落空；④ 详情页同病：标注在标题旁徽章（`.tit-badge`）或分类面包屑/分类标签里。落法 = 规则 `listPlatformHints`（URL→提示词，列表批量链）+ `detailPlatformSelectors`（详情页标注选择器，经 detectPlatform 逐段校验去噪声）+ 词表补段（如裸 `ps`、`移植p`、`任天堂`）。**注意区分真非PC分类与PC复刻分类**（xdgame `/game/117/` "Windows移植"实为 Win9x PC 游戏复刻，Steam 有数据——刻意不注入提示词）。

**测试**：test-sites（规则特征门禁）+ test-manual-platforms（词表+hint 拼接）+ sim-list 节 14（pl-card 提取+详情标注提取，真实 DOM 结构）+ test-handlers（SEARCH_STEAM platformHint 预检直达 platformOnly）。

**坑**：新站点规则**勿写 host/siteKey 判断**（全部走规则字段声明）；xdgame 新旧列表结构共存（首页 `a.tit`、专列页 `a.pl-title`）——titleLink 用逗号组合选择器，容器序短路；导入规则包可能畸形，消费侧逐一防御（坏正则/超长/空值跳过不抛错）。

### 6c. 规则与机制三级分类（v14.42.2 用户指令：分类分级治理）

| 级                   | 定义                                       | 代码归属                                                                                                                                                                                        | 例                                                                                            |
| -------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| L1 通用              | 所有站点/场景共用的机制与规则              | `shared/*`（platform-detect 词表 / retrieval-vocab / escape / patterns / site-host 主机名判定 / platform-detect 平台短码）+ `core/mechanisms` + 故障三态/置信度单源                             | 平台识别词表、MC 分级色 mcColorFor、徽章组标记契约                                            |
| L2 共用机制·站点规则 | 机制实现单源，站点差异走**声明式规则字段** | 机制 = `content/adapters/builder.js`（提取三策略/提示词合并/标注提取器）；规则 = `adapters/sites/*.js` 字段（listItem/containers/titleLink/listPlatformHints/detailPlatformSelectors/features） | 列表提取（机制一处，六站各自 selectors）、非PC专列页提示（hint 消费机制一处，URL→词各站声明） |
| L3 站点专属          | 仅单站存在的规则/机制                      | 站点规则文件整段字段 + features 开关（inlineSteamCard/gridLayoutDefault/detailMetaVersion）                                                                                                     | XDGAME 版本介绍解析、gamer520 内嵌 Steam 卡                                                   |

**铁律**：L2 机制改动必查全部六站规则字段（影响面 = 所有声明该字段的站）；L1 词表改动跑 golden/错题库双门禁；**业务代码禁写 siteKey/host 分支**（差异一律下沉规则字段）。规则包导入语义（v14.42.2）：导入包与内置同 key 站点**字段级合并**（内置演进穿透导入包，导入覆盖保留用户意图），自定义站追加、内置独有站保留——整包覆盖已退役（getAllRules 单源）。

**游戏三分类管线语义（v14.42.2 用户指令）**：①Steam 发售 PC 游戏 → Steam 检索（既有）；②非 Steam 发售 PC 游戏 → 详情页确认无值（负缓存）→ 单次 Metacritic 兜底（EN 段推 slug）→ `steamMissingResult`（MC 分 + 「Steam 未发售」标签），元数据落负缓存 `notFoundMeta`，列表管线直返（零新增 MC 请求，铁律 18 双管线同源单源 = orchestrator-shared.steamMissingResult）；③非 PC（主机/模拟器）→ platform-detect 识别 → 主机 MC 优先 / 模拟器零网络平台标签（既有）。测试：test-handlers steamMissing 组 + test-match-consensus ④组。

## 7. 发版批次

顺序：`npm run gate`（全量）→ `npm run bump …` → `npm run package` → `npm run release:smoke` → 分步 commit → `git tag -a`/push → gh release（附 zip）→ 深度扫描 → seal 补入 notes。
**坑**：commit/push 分步、不带管道（吞退出码事故×2）；链式命令 commit 失败必须中止；visual 基线**不含版本号**（v14.39.0 起截图前把 `#extVersion` 中性化——bump 不再漂移基线，旧"bump 后 `npm run visual -- --update`"负担已退役；仅主题/布局改动才 `--update`）；`npm run visual` 与 E2E 均验收 **dist**（源码树形态下页面 .mjs 组件静默失效，`GR_EXTENSION_DIR=.` 仅作诊断）；推送 GFW 间歇重置等 2 分钟窗口；发布前 `npm run check:ext-refs -- --refresh` 刷新外部引用锁（30 天保鲜）。**坏包教训（v14.39.0）**：zip 曾打包仓库根而非 dist 且全链路无人"解压装载"验证——现 `package` 源 = dist（`assertLoadableDist`）、`release:smoke` = zip ≡ dist 逐字节 + `package-smoke` 真实 Chromium 实装验收（列表好评率徽章 ≥1），两步在 gate:fast 与全量 gate 均执行。**生成物口径（v14.43.2 二次 CI 红）**：凡"扫描仓库目录"的门禁（check:refs / check:modules …）对 `npm run build` 产物必须有明确口径——登记单源 `scripts/generated-artifacts.mjs`，否则本机 build 过为绿、CI 干净检出为红。

**深度扫描链路（2026-11-14 用户裁决 B+C）**：主源 = Semgrep OSS（`semgrep scan --config p/javascript
--config p/owasp-top-ten --config p/secrets --config .semgrep/gr-dom-sinks.yml --json`，焦点 = 发版改动
文件 + 全库一轮；v14.33.2 增自定义 DOM-sink 规则——非字面量 sink 赋值 ~80 findings 逐条人工定性，
与 check:dom-sinks 基线锁分工：锁增量/扫存量）+ eslint-plugin-security（已常态入 lint 门禁）。报告落 `docs/reports/security-scan-<版本>/`（REPORT.md + 原始 JSON），
**seal = REPORT.md 的 sha256**，`gh release edit` 补入 notes + CHANGELOG 条目补记。全库 findings 必须
逐条人工定性（转义链核对——参照 security-scan-v14.31.0 §3 形态），误报归档报告、真问题挂账修复。

**油猴发布步骤**：@updateURL/@downloadURL 指向 raw.githubusercontent（Tampermonkey 自动探测，jsDelivr
备源为用户侧手动替换）——词表快照刷新 `node scripts/build-userscript.mjs`（retrieval-vocab 单源生成，
GR-GENERATED 锚点幂等）；发版时油猴 @version 仅在功能口径同步后递增（≠扩展 patch 联动，语义 = 移植基线
版本）。**定位 = 核心子集移植**（复审 D6，v14.43.3）：脚本头注必须带 `PORT_SCOPE: core-subset` 声明，
release:smoke 的门禁 = "@version 与 SCRIPT_VERSION 一致 + 不超前于 manifest + 定位声明存在"，与扩展的
minor 差距 >3 **只告警不阻断**（判定单源 `scripts/userscript-scope.mjs`，含单测）——勿再引入"差距上限"式
门禁（那等于要求油猴随扩展每个 minor 联动，与核心子集定位矛盾）。旧半自动脚本 scripts/release.mjs
**已于 v14.43.3 删除**（落后于现行流程：只 bump 两处、轻量 tag、不附 zip、门禁不含 E2E/打包）——发版一律以本配方 + `npm run bump` 为准，勿再写"一键发版"脚本。

## 8. 外部资源型功能上线（全量目录/dump 类，v14.28.8 A/G 类教训）

**触点**：`background/core/constants.js` ENDPOINTS（主源 jsDelivr + 备源 raw，**分支必须与上游默认分支一致**）→ `scripts/external-refs.json` 登记（url/owner/repo/branch/validatedAt/httpStatus/bytes）→ 真实首拉实测（如 `GR_LIVE_APPLIST=1 npx vitest run tests/unit/test-app-list-index.mjs`）→ `scripts/first-run.json` 回填 firstRun（at/bytes/entries/evidence，required:true）→ `scripts/mutations.json` 登记缺陷回放（如分支写回 main）。

**测试**：`tests/unit/test-app-list-index.mjs`（离线桩 + GR_LIVE 真网用例）+ 三门禁 `check:ext-refs` / `check:first-run` / `check:corpus` + `verify:mutations`。

**坑**：

- 404 分两类：对端资源不存在（空结果可兜底）vs **我方引用写错**（配置错误必须红）——appListIndex 写死 `main` 分支 404 五个月零运行，即后者被"404=空结果非失败"doctrine 吞掉的实例。
- 桩只模拟响应内容，**URL 必须参与断言**（桩记录入参）；单测自建 URL 常量绕过生产常量 = 生产写错测试仍绿（D-4，由 ext-refs 兜底）。
- 外部引用可变部分（分支/域名/路径前缀）零字面量：进 ENDPOINTS 单源 + 锁文件；`validatedAt` 超 30 天门禁红（发布前 `--refresh` 校验真实默认分支，离线模式不查上游）。
- 上线 = "有首次成功运行的证据"，不是"代码合并"——无 firstRun 记录的外部资源型功能一律视同不存在（G 类）。
