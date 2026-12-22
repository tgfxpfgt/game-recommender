# AGENTS.md — AI 编码助手项目指引（浓缩版）

> 本文件为 AI 编码助手（Claude/GPT/GLM 等）的精简上下文。**改代码前必读**；
> 细节见 CONTRIBUTING.md（工程约定）、README.md（功能）与 CHANGELOG.md（更新日志，
> v15 阶段 5 起近 10 版保留主文件，v14.29.0 及更早迁 `docs/changelog/archive.md`）。
> **按需求类型直达触点：先查 `docs/playbooks.md`**（浮窗/管线/设置键/action/
> 存储模块/词表/外部资源上线/发版 8 类配方——文件+测试+坑查表，免探索式读码）。
> **新接手维护先读 `docs/HANDOVER-2026-11-24.md`**（入口地图/日常循环/挂账清单/历史坑）。

## 项目一句话

游戏雷达 Game Radar——Chrome MV3 扩展（**esbuild 构建器双策略产物**、原生 JS +
JSDoc 渐进类型、**noImplicitAny 三域已全清零**），在下载站页面注入 Steam 好评率
徽章、行为学习推荐与限免监控。当前版本见 manifest.json；版本流水见 CHANGELOG.md
（`npm run bump` 自动同步 manifest/package/CHANGELOG/welcome 四处）。

## 常用命令

```bash
npm run build       # v15 构建器：页面 concat bundle（classic 语义保真）+ content/background esbuild + styles/tokens.css 生成
npm run gate        # 全量门禁：静态门禁群 + vitest 两阶段 + 缺陷回放全量 + E2E(MOCK) + visual + 打包/实装验收（发布触发点跑；步骤级墙钟预算 suite-budgets.json）
npm run gate:fast   # 快速门禁：静态门禁群 + lint/typecheck + 受影响测试 + 缺陷回放（变更面）+ 棘轮 + visual（按触发面）+ 打包/实装验收 —— 每批提交前必跑
npm run bump        # 版本五处一键 bump：npm run bump patch|minor "标题" "要点1" [要点2...]（manifest/package/package-lock 根元数据/CHANGELOG.md/welcome）
npm test            # 仅 vitest（两阶段：unit → sim/integration）；E2E 验收入口 = npm run e2e:pw（MOCK+build，gate 步骤）
npm run test:changed -- <改动文件...>  # 按变更面选测（日常批次首选，快于全量）
npm run check:docs  # 文档版本/索引门禁；npm run clean:artifacts 清理本地生成物
npm run check:modules  # 模块索引（docs/modules/INDEX.md）漂移 + 豁免登记校验；重生成 node scripts/gen-module-index.mjs
npm run check:stubs    # 占位实现（TODO/未实现抛错）+ 契约→handler 缺口；唯一豁免 @stub-ok: <原因>
npm run check:ext-refs  # 外部引用锁（scripts/external-refs.json）：登记一致性 + validatedAt 30 天保鲜；--refresh 真实校验上游默认分支（发布前跑）
npm run check:first-run # 首次运行证据（scripts/first-run.json）：外部资源型功能必须有真实成功调用记录
npm run check:corpus    # 匹配语料分母：名称级样本必须有 expectedName（豁免须写原因）
npm run check:ast       # ast-grep 结构化门禁（rules/*.yml：后台动态 import 禁令/长延时·超时零字面量/JS 内联事件）
npm run verify:mutations # 缺陷回放（scripts/mutations.json）：历史缺陷放回必须红；--only <id> 单条
npm run coverage:gate  # 覆盖率门禁；npm run package 打包 zip
node scripts/build-userscript.mjs  # 油猴词表快照同源刷新（v15 阶段 4：retrieval-vocab → VOCAB 生成，幂等）
npm run lint:commits  # 提交信息 CC 1.0.0 校验（默认 origin/main..HEAD；commit-msg 钩子同源，规范见 CONTRIBUTING）
```

## 架构（30 秒版）

- **构建形态（v15 阶段 0+）**：`scripts/build.mjs` 双策略——①页面（popup/options/
  dashboard/hub/freegames/welcome/sidepanel）= HTML script 顺序 concat + esbuild
  transform（classic 全局作用域语义 100% 保真；**仅 .mjs 的 type=module 页面脚本保持独立
  tag + 单独 esbuild ESM bundle**（*.preact.mjs 组件）；.js 模块脚本转 IIFE 并入 classic
  bundle 且不保留独立 tag——v15 阶段 3 起 options fm-keys 双重执行之鉴）；②content/
  background = 真 ESM 图 esbuild bundle（content 的 module-loaders 装载桥派生自
  module-manifest + classic 注入序列前置）。`styles/tokens.css` 构建期从
  `shared/ui-tokens.js` 生成（勿手改）。
- `background/`：MV3 Service Worker。core（常量/设置/规则/契约）→ storage（各数据模块，
  OPFS 分文件持久化经 `data/data-store.js`）→ steam/recommend/sites/freegames 业务 → handlers
  （消息分发，`handlers.js` 聚合 MESSAGE_HANDLERS）。依赖分层单向，`test-integrity` 强制。
- `content/`：内容脚本。`tracker.js` 经典入口 + 动态 `import(getURL('content/...'))`，
  装载清单单源 = `content/module-manifest.js`（CORE_MODULES 并行加载；OPTIONAL_MODULES
  按 setting 键条件加载，禁用 = 代码零加载）。**新内容模块只改该清单一行**——tracker 装载、
  build.mjs 装载桥、gen-war、tests/sim/sim-harness 文件表、test-integrity 存在性校验均由其派生。
  站点静态注入脚本另走 `background/core/site-scripts.js` 的 SITE_SCRIPT_FILES（manifest content_scripts）。
- 站点专属功能（内嵌 Steam 卡/布局默认/详情解析）走 adapter 规则 `features` 字段声明，
  **勿在业务里写 siteKey/host 判断**（v10.7.0 收编三处；xdgrid.js 的 host 兜底判断是
  有意保留的规则加载失败保底，勿删）。运行指标用 core/metrics.js。
- `shared/`：内容/扩展页共用（escape/msg/patterns/settings-utils/crypto-utils/
  retrieval-vocab/**ui-tokens** 等）。retrieval-vocab.js = 检索规则词表单源（噪声序列/
  尾段词/版本对照/附属词/版本词保序词条数据 + 编译 + 校验；**保序语义**——重叠词先长
  后短决定删除范围；等价性由 golden 测试 + 错题库回放双重门禁）。ui-tokens.js =
  UI 设计 token 单源（PALETTE 16 语义色 + THEME_LABELS 20 主题名；styles/tokens.css
  构建生成；**新色值字面量先入此单源**）。themes-data.js = 19 主题变量数据单源
  （styles/themes/<name>.css 变量块构建生成，锚点区勿手改；新增主题 = 数据加对象
  - VALID_THEMES/THEME_LABELS 各一行后跑 build）。判定类单源：site-host.js（主机名归属 =
    相等或子域 hostMatchesSite/hostMatchesAny，勿再写 includes/endsWith 副本）、platform-detect.js
    （识别词表 + platformKind/platformTag 装配单源）、escape.js 的 safeHref()（URL 进 href 先过协议白名单）。
- **UI 渲染（v15 阶段 3）**：状态区块/空态/统计文案优先 Preact 组件
  （popup-status / dash-stats / cache-status / rules-status / welcome-status /
  freegames-status 的 *.preact.mjs 模式——classic 页面文件按需 dynamic import(getURL)
  装载组件模块）；**新 UI 面勿再写 innerHTML 拼接**（既有大数据行渐进迁移中）。
- 页面层：popup / options / dashboard / hub（iframe 中心）/ freegames / welcome / sidepanel。
- `userscript/game-radar.user.js`（**核心子集移植**，头注声明 `PORT_SCOPE: core-subset`；
  @version = 移植基线，仅功能口径同步后递增，与扩展的 minor 差距**只告警不阻断**——判定
  单源 `scripts/userscript-scope.mjs`）：油猴单文件版（GM_* 适配层直调管线）——§1 词表快照由
  `node scripts/build-userscript.mjs` 从 shared/retrieval-vocab.js **生成**（GR-GENERATED 锚点，
  幂等；改词表后跑一次即同步，test-userscript-pure 门禁兜底）。
- 存储模块新增 = `data/storage-registry.js` 的 STORAGE_MODULES 一行 + 业务文件：
  data-store 的 file/format 映射、DATA_MODULES、备份子集（backup 标记）、清除范围
  （clearOnDataReset 标记）全部由该表派生——**勿再手改 MODULE_FILES / DATA_MODULES /
  BACKUP_CORE_KEYS**。steam 缓存为 4 分文件（meta/rating/detail/spy，steam-cache.js
  dirtyModules 子集写入）——动其持久化须四处同步并保持旧单文件迁移兼容。
- 运行期诊断轨迹（v14.28.9）：`background/storage/diag-trace.js`——环形 500 事件、
  白名单键（仅 hostname + 游戏名 6 位哈希，零完整 URL/标题/appId）经 `GET_DIAG_TRACE`
  或诊断包 `trace/traceVerdict` 导出；卡点判读 `classifyTrace()` =
  `{verdict, stuckStage, stuckDurMs, lastFailKind, cacheLayer, counts}`。录制夹具
  `schemaVersion` ≠ 当前 SCHEMA_VERSION 即红（保鲜门禁）。
- **命名单源**：`constants.js APP_NAME` = 用户可见显示名（background 域 console 前缀
  已接引；content/pages 域日志文案按 AGENTS 口径散写）。代码标识符 `game-recommender`
  （仓库/包名）与数据兼容面 `EXPORT_FORMAT`/`ENVELOPE_FORMAT` **冻结不改**
  （旧备份文件流转在外，改 = 导入失败）。

## 铁律（违反 = 测试/钩子拦截或线上事故）

1. 动态内容一律 `escapeHtml/escapeAttr`（shared/escape.js）；禁止内联事件处理器（CSP）。
   **新 UI 面优先 Preact 组件**（文本插值天然转义）。
2. **MV3 SW 禁止动态 import()**（HTML 规范：import() disallowed on
   ServiceWorkerGlobalScope——运行时 TypeError "import() is disallowed…"，
   v6.3.0 E2E 验证、v14.5.0 B2 复证并修复 4 处曾静默失效的动态导入）——
   后台模块必须静态 import；延迟需求一律"静态加载 + 延迟调用"（setTimeout/
   alarm 触发函数调用，见 service-worker.js 分层预热）。内容脚本/扩展页的
   动态 import 走 getURL（页面上下文允许）。
3. **Chrome content_scripts 不支持 type:module**（勿再提议）。页面 HTML 的
   type=module 脚本（Preact 组件 .mjs）属扩展页上下文，合法。
4. 顶层 const 初始化不得引用后声明的标识符（TDZ，test-integrity 扫描）。
5. 双语注释（中英）；eslint 零警告；prettier（2 空格/单引号/120 列）。
6. 存储读写走 dataStore（模块键）；计数类读-改-写必须加锁（见 download-urls/app-stats 模式）；
   flush 写失败必须回滚 dirty 重试；防抖落盘用 createDebouncedStore。
7. 消息契约：新 action 必须在 message-contract.js 加规则；响应形状与内容侧消费方一致。
8. 出站请求只走 `fetchWithTimeout`（SSRF 校验/限速/审计内建）。
9. 修复必须配回归测试；p1 级修复需复现路径说明。
10. **设置同步规则（test-settings-sync 强制）**：DEFAULT_SETTINGS 新增/调整/删除
    任何键（含嵌套组 badgeVisibility/weights/cacheTtls/dataSources/steamApiModules）
    必须同步设置层（options.js/panels 或 HTML）与 popup 必需集——漏同步 `npm run check`
    直接失败；有意无 UI 的键加入测试内 OPTIONS_ALLOWLIST 并写明理由。
11. 权重/设置新增键漏保存映射会被"全量保存"抹掉用户自定义值（历史事故）——保存映射
    以 DEFAULT_SETTINGS 键名为对照逐项核对。
12. **徽章组标记契约**：`gr-rating-badge` 是好评率徽章**组标记**（prependBadge 防重复
    守卫/推荐徽章插入锚点/测试选择器三重身份）——经 createBadge 创建的组外徽章
    （推荐值等）必须传 `base:'gr-badge'`，否则污染守卫导致好评率徽章缺失（v10.6.0 事故）。
13. **单源优先**：写互斥锁/防抖/Map+TTL 缓存/重试前先查 `core/mechanisms.js`（withLock /
    debounce / TtlCache / withRetry）；写死值入 `constants.js` 单源组（STORAGE_CAPS /
    ENDPOINTS / SPY_SCALES / PERF_CONFIG / **APP_NAME**）；检索规则词（噪声/版本/附属/
    尾段）入 `shared/retrieval-vocab.js`（勿在业务代码新增噪声正则字面量副本）；
    UI 色值入 `shared/ui-tokens.js`（新色值先入单源再引用）；新增注册表条目走
    STORAGE_MODULES / module-manifest。
    **长延时/出站超时零字面量（v14.6.2 起 test-integrity 自动拦截）**：≥1000ms 的
    setTimeout/setInterval 与 fetchWithTimeout 的超时参必须走单源——background 入
    PERF_CONFIG（超时组 fetchTimeout*Ms）；内容侧/页面层不可 import background
    （分层），在文件顶提具名大写常量。发现"改一处要同步 N 个文件"= 该做单源化，
    不要照抄第 N 份。
14. **故障三态语义（v14.28.8 起，sim-list 节 13 真值表门禁）**：面向用户的查询结果
    必须三态可区分——有值 / 确认无值 / 失败未知。后台网络/限流/超时失败一律走
    `networkFailed` 哨兵（`failed:true` + errorType），内容侧渲染
    `gr-badge-network-error`「⚠️ 网络异常·点击重查」——**禁止把失败渲染成「未找到」**
    （与"Steam 无此游戏"同形 = 误导用户去补数据而非修网络）。新增 errorType 分支
    先核对语义映射，再配真值表用例（network/ratelimit/notfound/timeout/empty）。
15. **机制必须绑定可见输出**：超时/看门狗/降级类机制必须驱动一次用户可见变化
    （推送/UI 变更），或在代码与文档显式标注"仅诊断"——只写日志的机制等于不存在
    （停滞边沿心跳 `scheduleStallCheck` 推 progress.stalled；test-ratings-resume
    用例 + 变异 `stall-heartbeat-log-only` 兜底）。
16. **外部引用登记制 + 首次运行证据**：托管 URL 一律走 constants.js ENDPOINTS 单源，
    并入 `scripts/external-refs.json` 登记（check:ext-refs：未登记/与代码漂移/
    validatedAt 超 30 天即红；发布前 `--refresh` 校验上游真实默认分支）。外部资源型
    功能上线前必须有真实成功调用记录入 `scripts/first-run.json`（check:first-run）——
    "机制存在 ≠ 功能生效"（appListIndex 写死 main 分支 404 五个月零运行的教训）；
    404 须区分"对端无资源"（空结果可兜底）与"我方引用写错"（配置错误必须红）。
17. **缺陷回放登记**：修过的结构级缺陷（放回后门禁应红）进 `scripts/mutations.json`，
    `verify:mutations` 在 gate:fast 兜底；修复类批次可用 `--only <id>` 快速复核。
    测试桩必须断言入参 URL——桩只模拟响应内容，不模拟"URL 是否正确"。
18. **列表/详情双管线一致性（v14.31.0 用户指令：防脱节）**：两管线共语义的逻辑
    **禁止各持一份实现**——置信度字段装配走 `match-confidence.attachMatchConfidence`
    单源（新增字段只改一处，列表 matchConflict 强制降级已内聚）；MC 分级色走
    `__GR_PATTERNS__.mcColorFor`（勿再写 ≥75/50 色值字面量副本）；故障三态
    errorType（network/notfound）与列表 networkFailed 哨兵同名同义，详情响应
    未命中必带结构化 errorType（reason 字符串正则仅兼容保留）。平台预检/手动
    映射消费两管线同优先序（映射>模拟器>主机MC>PC）。**有意差异须登记**
    （现两项：MC 视图无「新游/未发售」标签——数据源属 Steam 条目域；
    matchConflict 冲突检测仅列表接线）。门禁：test-match-consensus「双管线
    一致性门禁」组——新增共享语义先入单源再接两侧，改动单源必跑该组。
19. **列表项名字提取（v15 阶段 2 修复）**：真实 DOM textContent 聚合子元素——
    徽章渲染后重复提取必须剔除徽章子元素（builder addItem `cleanNameOf`：
    克隆剔除 .gr-badge/.gr-working-badge/.gr-dislike-btn）；新提取点勿直接读
    link.textContent（会拼入徽章文本污染名称缓存）。

## 文档同步（默认启用）

技能包 `docs/skills/neat-freak-person/`（源自 lsa03/neat-freak-person，MIT）已安装并
**默认启用**：功能批次合并后，AI 助手按其纪律同步三层知识（AGENTS.md 规则 /
CHANGELOG.md 更新日志 / Agent 记忆），执行"变更影响矩阵"式盘点。要点：

- 同步触发：功能新增/调整/删除合并后（说"同步一下"或自动执行）
- 尺寸红线：AGENTS.md ~300 行软上限；记忆毕业机制（稳定教训迁入本文件/CONTRIBUTING，
  记忆瘦身防膨胀）——v10.3.1 的记忆精简即该实践
- 完整流程与自检清单见 `docs/skills/neat-freak-person/SKILL.md`

## 测试约定

- 单测入 vitest.config.js 的 include 显式清单；storage/fetch mock 在 tests/helpers。
- **npm test 两阶段（B8）**：unit 先行 + sim/integration 全新进程——跨文件 fork
  复用的模块注册表残留会引发竞态（test-freegames→sim-list 同进程连跑时推送
  丢失 ~20-50%）；新套件入 include 时勿把重载荷 unit 套件排到 sim 之前。
- **sim 套件（v15 阶段 2 换血：happy-dom 真实 DOM）**：FakeEl 手写模拟已退役——
  sim-harness 注入 happy-dom Window（window/document/location/observer 全局），
  FakeEl 保留为兼容垫片（真实元素 + _text/_html/_imgs/_rect/_listeners 测试钩子桥；
  children 数组化）。**关键机制**（违反即大面积假红）：
  - `__GR_*` 经典脚本挂载必须镜像到 win（window≠globalThis；不镜像则生产模块读
    window.**GR_MSG** undefined → fireBatch 全走 catch → error badge 假红）；
  - readyState 冻结 loading（页面自动流不自发跑，测试手动驱动；否则 tracker eval 后
    startInit 立即跑 → 与手动驱动双流污染）；
  - location 切换走 harness 兼容层（平面对象赋值镜像到真实 Location.href）；
  - 真实 DOM textContent 聚合子元素——断言徽章文本用 startsWith/独立节点查询。
- e2e 冒烟：**验收入口 = `npm run e2e:pw`**（v14.36.0 起 @playwright/test runner
  全面接管——内聚 build，验收对象 dist 产物；节函数零重写移植自 tests/e2e/
  `section-*.mjs`，`tests/e2e-pw/pipeline.spec.mjs` serial 编排，state.check 桥接
  expect.soft 软断言=失败继续跑完+终态红；trace 失败保留 test-results/）。
  **新增检查项仍写 `section-*.mjs`**（runner 自动获得）；旧编排层（run.mjs/
  e2e-smoke 壳/e2e-dist）已退役删除（v14.37.3 清理批），节函数与 helpers 单源
  保留（runner 复用），e2e-probe 真机诊断不受影响。
- 真机诊断：`node tests/e2e-probe.mjs [--url <URL>] [--settings <JSON>] [--dump-logs]`——
  真实 Chromium 加载扩展（默认 dist 产物，`--ext` 切源码树），收集页面信号/扩展模块网络
  加载/后台日志（boot 在隔离世界，主世界 evaluate 读不到，模块加载以网络请求为准）；不进门禁。
- **最小必要测试（用户指令 2026-11-10）**：修复类就近现有套件补 1 个回归用例，不新建套件；
  新 sim 套件仅限新模块/新行为；同一变更不在 unit/sim/E2E 三层重复铺（主选变更所在层，
  其余层留发布触发点补）；E2E section 增项默认随完整发版批次。
- 墙钟预算（v14.28.9 起）：`scripts/suite-budgets.json`（cap = 本机实测×1.5）在
  gate.mjs 逐步骤生效，超 cap 直接判失败——先隔离复跑排机器负载（并行编译/杀毒/争核），
  仍超才调基线；套件实测与口径见 docs/specs/gr-hardening-2026-11-11/spec.md L3。
  基线校准走 `npm run calibrate:budgets`（v14.34.3：hyperfine ≥3 轮 mean 口径，
  替换单次采样定基线；unit/sim/e2eMock/visual 默认，gateFast/gateFull 整链仍人工）。
- 已知噪声：变异 `network-rendered-as-notfound` 在 **gate 上下文**偶发撞 240s 检查
  上界被判「未拦截」（实测 3 次全量中 2 次超时；**隔离运行恒 ~2.7s 红**，5/5 PASS）——
  疑似 spawnSync 超时杀 cmd.exe 后孙进程持管道的楔死级联。处置：`npm run verify:mutations
-- --only=network-rendered-as-notfound` 隔离复跑定性（红=门禁有效），不阻塞批次；
  语义上不会假绿（超时判红）。
- 已知问题：background/handlers.js 的 coverage 归因伪影（见 CONTRIBUTING 末尾）。
- **安全门禁（v14.43.1）**：XSS 插值扫描（`tests/integration/html-lexer.mjs`）命中集与登记白名单
  `scripts/xss-interp-allowlist.json` 双向精确相等（新增插值先登记 + 逐条人工定性，非"棘轮 +1"）；
  DOM sink 精确相等基线（check:dom-sinks，含 dangerouslySetInnerHTML）；扩展页层零裸 fetch（出站一律新 action 走后台）。

## 最小必要变更纪律（用户指令 2026-11-10）

- **工作完整性（用户指令 2026-11-12）**：每批工作尽量一次闭环（实现 + 测试 +
  门禁 + bump + 提交 + 推送），**不留半成品、不堆积挂账**；确需留下未完成项
  （挂账/暂缓/待决策）必须**先向用户确认**并登记（AGENTS/记忆/报告），不得静默遗留。
- **测试开销监控（用户指令 2026-11-12）**：gate 每步骤耗时自动追加
  `scripts/.gate-costs.jsonl`（gitignored 本地历史），收尾对固定口径步骤做滚动
  中位数对比——超 1.5× 中位数打印 ⚠️（拦静态预算 cap 之下的缓慢漂移）。收到
  告警先隔离复跑排环境负载，再查套件膨胀或重测基线；`npm run test:timed` 看
  全量 vitest 长期趋势；`node scripts/test-cost-history.mjs --report` 出执行
  历史战果报告（各步骤次数/失败率/耗时分布——E-3 分母，v14.28.13）。
- **coverage:fast 空集跳过（v14.28.13）**：gate:fast 相对基线无新增业务文件时跳过 coverage:gate
  （computeNewFiles() 空集 = 推送后确定性空转 112s；提速非削弱断言）；新增文件集计算单源 =
  scripts/coverage-gate.mjs 的 computeNewFiles()（导出 + main 守卫，勿在 gate.mjs 复制 git 逻辑）。
- **分层门禁**：日常批次 `npm run gate:fast`——vitest 按变更面选择（单源规则在
  `scripts/test-changed.mjs`：宽爆炸半径单源白名单触碰即升级**定向验证**（related +
  扫描器套件；测试基建例外仍全量）；相关文件 >15 → 全量；sim 不在静态 import 图上
  （__grImport 装载），走文件内显式映射）。**coverage:gate 基线 = git 可推导**
  （merge-base(HEAD, origin/main)..HEAD ∪ 未提交新增，v14.28.4 起不再依赖
  gitignored 标记文件；未推送期间重跑会重门禁同批文件，属确定性代价）。
  **fast 模式 visual 按变更面跳过**（触发面 = popup/options/dashboard/freegames/
  welcome/sidepanel/hub/styles/icons/shared/manifest——像素基线 = 四扩展页 × 主题，版本号已
  中性化；welcome/sidepanel/hub/freegames 另走启动冒烟页；visual 内聚 build、验收 dist，
  `GR_EXTENSION_DIR=.` 可切源码树）。全量 `npm run gate` 只在发布触发点跑（缺陷回放
  `--scope=full`；E2E 与覆盖率快照仅全量）。**sim 多文件连跑必须保 include 顺序**
  （sim-list 前置——CLI 目录参数按字母序打乱会复现节 2/2b 挂起，v14.24.1 实证；
  npm run test:sim 已固化显式顺序）。fast 与全量同跑静态门禁群（imports/refs/docs/
  modules/stubs/ext-refs/first-run/corpus/agents-docs/dom-sinks/ast）、**夹具→套件映射**
  （夹具改动映射不到套件即红）与**打包/实装验收**（package 源 = dist → release:smoke =
  zip ≡ dist + 真实 Chromium 实装）；仅跑 fast 即可提交的条件清单见
  docs/specs/gr-hardening-2026-11-11/spec.md L3（跨层契约/存储注册表/词表/测试基建改动必须全量）。
- **版本样板一键化**：`npm run bump patch|minor "标题" "要点1" ...` 一次完成
  manifest/package/CHANGELOG.md/welcome 四处（油猴 @version 不动=移植基线），勿再手改四处。
- **最小 diff**：需求外顺手改动（重构/格式化/依赖微调/无关配置）不并入功能批次，
  单独列出由用户决定；不动需求未触及的文件。

## 并发与写入纪律（B5/B9 单源）

- 锁：withLock 单点串行，**禁止嵌套持有**；flushAllCaches 逐模块串行获取/释放
  （同一时刻至多一把锁——新增落盘目标并入 flush.js 链尾，勿自持多锁）。
- 写合并：高频计数/映射新增一律 createDebouncedStore（2s）——三件套缺一不可：
  写失败回滚 dirty 重试（铁律 6）+ flushAllCaches 强制落盘纳管 + reset 取消挂起
  （防"清空被撤销"）。参考 gameProfiles（B5）。
- 消息推送：内容侧推送类 action（STEAM_RATINGS_UPDATE 等）就绪快路径**同步**
  应用——微任务延迟会让批次收尾抢先终止 job，迟到推送被静默丢弃（B8 实证）。

## 自愈优先纪律（第七轮起）

- 系统能自愈的不留给用户手动操作：未找到徽章点击重试（RETRY_GAME_LOOKUP）、
  详情页网络故障期 30s 自动重查、负缓存分级退避（15min→1h→2h）——但**一切
  自动重试总量有界**（节流 + 单次 + 每游戏至多一次）。
- 窄化 action 原则：列表页就地重试不经 SEARCH_STEAM（其 sender URL 会写入
  URL 索引污染列表页）——RETRY_GAME_LOOKUP 直调 searchSteamGame。
- gate 假红先隔离复跑再定性（FaceFusion 教训）：sim/E2E 间歇红 → 隔离 3 连绿
  即环境抖动；重负载机用 GR_SIM_SIGNAL_TIMEOUT_MS/E2E_SW_WAIT_ROUNDS 提额。

## 发布流程

**版本号纪律（用户指令，2026-10-31 起）**：每次功能/修复批次合并即 bump
manifest+package 版本号（patch/minor）并同步 CHANGELOG.md + welcome
changelog（bump 自动四处）——版本号必须能区分"内容是否更新"；完整发版（tag/release）仍按
下方触发线。**v14.15.0 起四处同步由 `npm run release:smoke` 机器门禁**
（manifest/package/CHANGELOG.md/welcome/油猴 @version ≤ manifest；CI release-smoke
job 同源调用——漂移即红；v14.43.1 起另含 zip ≡ dist + 实装验收）。

触发线：大版本/5 次小版本/单次>1000 行/累计>3000 行。步骤（顺序固定）：

1. `npm run gate`（全量门禁——发布触发点必跑；日常批次 gate:fast 即可）+ 发布前
   `npm run check:ext-refs -- --refresh`（外部引用锁 30 天保鲜 + 真实默认分支校验）
2. bump 四处 → `npm run package`（源 = dist）→ `npm run release:smoke`（zip ≡ dist +
   真实 Chromium 实装验收）；新增外部资源型功能须已回填 first-run.json 真实证据
   （check:first-run 在 gate 内兜底）
3. commit（Conventional Commits 1.0.0，规范见 CONTRIBUTING）→ 每版一 tag（bump 后
   `git tag -a vX.Y.Z`——版本号必须可溯 commit）→ push → `gh release create`（附 zip；
   seal 于步骤 4 补入 notes）
4. 深度扫描 → seal 补入 release notes（Semgrep OSS + eslint-plugin-security 双工具链，
   seal = REPORT.md 的 sha256）
5. 油猴词表刷新 `node scripts/build-userscript.mjs`；@version 仅功能口径同步后递增

**步骤细节与坑查表：docs/playbooks.md §7**——扫描链路命令与 seal 口径/findings 逐条人工
定性纪律/分步 commit 与管道陷阱/坏包教训（zip 源 = dist）/visual 验收 dist 口径/GFW 窗口/
油猴 @version 口径/旧 release.mjs 已删除。AGENTS 不重复持有发版细节（指针优先——细节易腐烂，双源必漂移）。

## 先问再做（⚠️ Ask first——触及以下高联动面，先向用户确认再动手）

- 存储注册表 STORAGE_MODULES / 内容清单 module-manifest 增删（四处派生面，铁律 13）
- retrieval-vocab 词表语义调整（golden + 错题库双重门禁面）
- DEFAULT_SETTINGS 键增删改（铁律 10 同步面 + 历史事故 11）
- 发版触发线判定与完整发版时机、挂账/暂缓决策（工作完整性纪律要求先确认）
- 铁律条目与 AGENTS/CONTRIBUTING 规则的增删改、需求外顺手改动（最小 diff 纪律）

## 明确不做（历史决策，勿再提议）

i18n、云同步、跨浏览器、规则市场、MAIN world 注入、全量 TypeScript。
**数据兼容面标识符冻结**：EXPORT_FORMAT/ENVELOPE_FORMAT（'game-recommender-backup*'
旧备份文件流转在外）与仓库/包名 game-recommender——改名 = 用户数据导入失败，明确不做。

<!-- caveman-blocks:start -->

BLOCKS. Scripts in this repo are reusable blocks in .blocks/. Rules:

1. Check the block index below first. If a block fits, run it. If one almost fits, add a param to it.
2. A script you would run twice, or over ~10 lines, becomes a block, not a heredoc or a /tmp file.
3. Inputs are params. No hardcoded paths, ids, ports or dates.
4. Print one small JSON object: the answer, not the data. Filter, count and truncate in code.
5. Exit 0 on success, non-zero with {"error": ...} on failure.
6. Safe to re-run: idempotent, no prompts, cleans up after itself.
7. Header first: name, summary, params, effects, example. caveman-blocks lint checks it.
8. Compose: call existing blocks with caveman-blocks run instead of copying their code.

<!-- caveman-blocks:end -->
