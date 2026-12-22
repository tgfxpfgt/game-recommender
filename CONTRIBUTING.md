# 贡献指南 / Contributing Guide

游戏雷达 Game Radar 是 Chrome MV3 扩展（v15 起为 esbuild 构建器产物：页面 concat bundle + content/background ESM bundle；Preact 仅用于状态区块组件且构建期内联，零 CDN；原生 JS + JSDoc 渐进类型），单人项目起家，欢迎贡献者。本文档帮助快速上手：架构心智模型、开发/测试/发布流程、代码约定。规则以 `AGENTS.md` 为准，本文只持有工程约定细节。

## 项目心智模型（先读这个）

- **三套运行时并存**：`background/`（ES module Service Worker，单向分层 `core → storage → 业务层(steam/recommend/sites/freegames) → handlers → 入口`，静态断言拦截回归——见"依赖分层"）；`content/`（经典入口 tracker.js + `content/module-manifest.js` 清单驱动的 ESM 模块动态 import 注入——14 核心按 scope all/list/detail 装载 + 2 可选按设置条件加载，`__GR__` 命名空间已退场）；UI 页（popup/options/dashboard/hub/freegames/welcome/sidepanel——v15 起构建为每页单 classic bundle，*.preact.mjs 组件保持独立 ESM tag，options 侧 `__OPTS__` 共享）。
- **数据流**：下载站页面 → content 提取游戏名 → 后台按名搜索 Steam（storesearch → appdetails → appreviews）→ 三层缓存（Steam 动态缓存模块化 meta/rating/detail/spy + 游戏注册表 + 名称索引）→ 推送回 content 渲染徽章。
- **缓存优先原则**：名称索引直取 → 模块化缓存命中 → 官方 API 直取 → 搜索；搜索只发中文（v6.2.1 起英文名由 appdetails 直取覆盖）；出站请求统一经 `fetchWithTimeout`（SSRF 校验 + 审计 + 限速）。
- **预取架构（v6.3.0 评估结论）**：详情页预取（CACHE_STEAM_PAGE）、列表批次调度 + 滚动哨兵、推荐本地计算（零网络）已覆盖主要预取场景，**不再新增请求路径**（新增预取需先论证命中率）。
- **权限面（v6.3.0 收窄）**：host_permissions 仅内置功能域名（Steam API/下载站 9 域/限免源/本地 LLM）；自定义站点经 optional_host_permissions 按需请求（options 添加站点时）。

## 环境准备

```bash
npm ci                 # 安装依赖（vitest/esbuild/eslint/typescript/playwright-core/happy-dom）
npm run install-hooks  # 安装 git 钩子（pre-commit / commit-msg / pre-push，内容见「工程护栏」）
npm run check          # lint + typecheck + vitest 全量（unit → sim → integration）
npm run typecheck      # tsc --noEmit 三域（tsconfig.json / tsconfig.ui.json / tsconfig.content.json）
npm run build          # v15 构建器产出 dist/——加载扩展、E2E、visual、打包均以 dist 为验收对象
npm run gate:fast      # 每批提交前门禁（步骤清单见 AGENTS「常用命令」）
npm run e2e:pw         # 浏览器冒烟（build+dist 产物 E2E_MOCK=1 离线回放全量；@playwright/test 节管线，v14.36.0 起主入口）
npm run coverage       # vitest 覆盖率
```

## 测试体系

- **单 runner（v6.2.0 起）**：`npm test` = vitest run，全部套件由 vitest 收集；**分进程多阶段**（unit → sim 显式顺序 → integration；同进程连跑时跨文件 fork 复用的模块注册表残留会引发竞态——B8 教训），content-sim 经 `__grImport` 注入兼容 eval 动态 import。
- **目录**：`tests/unit/`（纯函数与后台单元）+ `tests/sim/`（happy-dom 真实 DOM 的内容脚本模拟，v15 阶段 2 起）+ `tests/integration/`（test-handlers 消息链路 / test-orchestrator Steam 编排 / test-integrity 项目完整性与安全扫描）+ `tests/e2e/`（E2E 节函数）+ `tests/e2e-pw/`（@playwright/test 编排）+ `tests/visual/`（像素基线）。
- **新增测试文件必须加入 `vitest.config.js` 的 include 显式列表**（vitest 默认只匹配 `.test.` 后缀）。
- **新增源文件必须复核 `git status` 的 `??`**（v14.26.0 优化方案 P0-1）：凡被已跟踪文件静态 import 的新文件，提交前必须 `git add`——漏提交会让干净克隆的扩展完全无法装载（MV3 SW 静态 import 失败无运行时降级）。`npm run check:imports` 已作为 `gate`/`gate:fast` 首步自动拦截。
- **转换教训（重要）**：check 线性脚本（顶层准备 + 立即断言）转 vitest 时，**凡"顶层状态 + 延迟断言"必须打包进同一 test/beforeAll**——顶层准备在收集阶段全部提前执行，断言运行阶段读到最终状态（v6.1.1 根因）。多 fetch mock 必须按 describe 作用域安装/卸载（顶层多 mock 后装覆盖前者，v6.2.0 教训）。
- **mock 工具**：`tests/helpers/storage-mock.mjs`（chrome.storage，含 `_reset()` 隔离）+ `fetch-mock.mjs`（URL 子串分发）。
- **新增业务文件覆盖率门槛（v7.0.7）**：`npm run coverage:gate`——**新增业务文件**行覆盖 <50% 拒绝；已接入 CI。基线 = git 可推导：merge-base(HEAD, origin/main)..HEAD ∪ 未提交新增（无 origin/main 时回退 HEAD~1..HEAD）；基线算不出来时 **fail-closed 判红**（v14.43.1：此前"无基线即跳过"= 放行无测试的新增文件）。

## 提交信息规范（Conventional Commits 1.0.0，v14.33.0）

格式：`type(scope)?: subject`（scope 可选、单词字符 `[a-z0-9-]+`；破坏性改动在 `)` 后加 `!` 并在 footer 写 `BREAKING CHANGE: 说明`），subject 与 body 之间空行分隔，细节写 body（要点式）。

- **类型白名单**：`feat|fix|refactor|perf|docs|test|build|ci|chore|style|revert`
- **类型语义（防混用）**：`refactor` = 行为不变的代码变更（类型注解收口/单源化迁移/重命名——历史 `chore(types)` 属此类，勿再用 chore）；`chore` = 工具链/杂务（脚本/配置/产物重刷）；`perf` = 性能优化；`feat/fix` = 功能/修复（bump 级别依据：feat→minor、fix→patch）
- **subject**：非空、≤72 字符（细节移入 body）、结尾无句号；多改动点合并提交时 subject 概括主线、body 逐条列要点
- **scope**：单个单词（禁逗号多 scope——历史 `chore(security,ci)` 写法已废，选主域即可）
- **强制校验**：`commit-msg` 钩子（scripts/commit-lint.mjs 同源）；发版前 `npm run lint:commits`（默认校验 origin/main..HEAD 未推送区间，`--range <spec>`/`--last <n>` 可选）；规则单测 tests/unit/test-commit-lint.mjs
- **tag 纪律（每版一 tag）**：每次 bump 后打 annotated tag（`git tag -a vX.Y.Z -m "标题"`）随批次推送——版本号必须可溯 commit；bump.mjs 成功输出含现成命令

正反例：

```text
✅ feat(ui): 徽章状态区 Preact 组件化

- popup/dashboard 状态区块迁移（innerHTML 8 处退役）
- ui-tokens 单源接入
```

```text
❌ chore(types): 阶段 1 还债切片 23-25——a.js/b.js/c.js 84→0（行为不变的重构应归
   refactor；subject 超长 + 文件清单应进 body）
❌ chore(security,ci): xxx（逗号多 scope）
❌ fix: 修复检索。（结尾句号）
```

## PR 流与独立评审位（评审位文件入库 v14.34.3；本节 v14.34.4 补记）

- **评审位**：PR-Agent（The-PR-Agent/pr-agent，社区维护版；v14.43.1 起钉 commit SHA 而非 `@v0.50.0` 标签——标签可变）挂 GitHub Action——
  PR 打开/更新时自动 describe+review+improve，PR 内评论 `/ask <问题>` 交互追问。
  门禁拦结构错误（AST/类型/缺陷回放），评审位拦「逻辑对但语义错」——两者互补不互替。
- **接线**：`.github/workflows/pr-agent.yml` + `.pr_agent.toml`（模型/语言/评审指令）。
  模型走 litellm custom_openai 语义（z.ai GLM 兼容端点）：`gh secret set
CUSTOM_OPENAI_API_KEY` 配 key；base URL 可用仓库变量 `CUSTOM_OPENAI_BASE` 覆盖。
- **首启清单（机制存在 ≠ 生效）**：配 secret → 走一次 PR 流 → **实际观察到评审评论
  落盘**才算启用（失败看 Actions 日志：secret 未配 / 模型名 404 是两大常见根因）。
- **批次流**：大改动走分支 + `gh pr create` 过评审位再合 main；小批次仍可直推
  （评审位对 PR 触发，直推不经它——是否强制全 PR 化属流程决策，未定）。

## 工程护栏（v7.0.7）

- **git 钩子**（`npm run install-hooks` 安装，core.hooksPath=.githooks；只校验暂存的 .js/.mjs——md/json 的格式靠自觉跑 prettier）：
  - `pre-commit`：暂存 .js/.mjs 语法（node --check）+ eslint + prettier --check 三层快速校验
  - `commit-msg`：提交信息 Conventional Commits 1.0.0 全量校验（规则见上文「提交信息规范」；实现在 scripts/commit-lint.mjs，v14.33.0 起替代 v4.1.2 轻量前缀检查）
  - `pre-push`：push 前跑 lint + typecheck + 受影响测试（与 gate:fast 的 vitest 步同源 scripts/test-changed.mjs；v14.29.1 变更面化，不再重复全量）
- **依赖与密钥防线**：`npm run audit`（devDeps 漏洞）；CI security job 跑 npm audit + gitleaks（Secret 扫描）
- **CI**（8 job，v14.43.1 现状，镜像本地 gate）：test（lint + typecheck + 类型债棘轮 + `npm test` 三阶段）；static-gates（本地静态门禁群 + 缺陷回放全量 `--scope=full` + 体积预算 + WAR 一致性）；coverage-gate（新增文件行覆盖 ≥50% + 全局覆盖率下限）；release-smoke（先 `npm run package` 再 `npm run release:smoke`：版本四处同步 + zip ≡ dist + 真实 Chromium 实装验收，产物上传 artifact）；perf（全量 vitest ≤90s 预算）；e2e（xvfb + 固定版 Playwright Chromium，**E2E_MOCK=1 离线回放全量**，不依赖外网）；visual（**advisory 非阻断**——Windows 基线 vs Linux 字体 ~3% 均匀差，diff 上传 artifact 供人工审）；security（npm audit + gitleaks Secret 扫描）。Action 第三方引用一律钉 commit SHA。
- **发布**：以 AGENTS.md「发布流程」清单为准（gate → bump → package → release:smoke → commit/tag/push → gh release 附 zip → 深度扫描 → seal 补入）。旧半自动脚本 scripts/release.mjs 已于 v14.43.3 删除（落后于现行流程，曾误导发版）；**不要重新引入"一键发版"脚本**——分步执行、逐步看退出码是坏包教训的一部分。

## 代码约定

- 中英双语注释；禁止内联事件处理器（MV3 CSP）；动态内容一律 `escapeHtml/escapeAttr`。
- **顶层 const 初始化不得引用后声明的标识符（TDZ）**；`types.js` 注释内不可出现裸 `@typedef`/`@type` 字样。
- JSDoc `/** */` 必须紧贴其描述的函数（中间插入其他函数会错位绑定，v6.3.0 engine.js 教训）。
- 新消息 action 必须加入 `message-contract.js` 的 RULES 表（契约化 100%，v6.3.0 收尾）+ test-contract 同步。
- 新后台模块注意依赖分层（ALLOWED 矩阵在 test-integrity）。
- **单源表优先**：存储模块走 `data/storage-registry.js`、内容模块走 `content/module-manifest.js`、通用机制（互斥锁/防抖/TTL 缓存/重试）走 `background/core/mechanisms.js`——先查再用，勿新增第 N 份同构实现。

## 已决策不做的路线（v6.3.3 正式关闭，勿再提议）

- **i18n 国际化**：中文单语种定位（_locales 仅扩展名/描述两键）
- **跨设备云同步**：数据全本地（OPFS），无云端
- **跨端适配**（Firefox/移动端）：仅 Chrome/Edge 系
- **规则市场**：无社区生态假设

## 版本与发布

- 版本号 X.Y.Z（大=架构级 / 中=功能里程碑 / 小=日常修复）；manifest.json 为唯一权威 + package.json 互比（测试自动校验）。
- **发布触发线**：大版本 / 5 次小版本 / 单次变更 >1000 行 / 累计 >3000 行 → 完整发布（push + tag + GitHub Release + 深度扫描）。
- 完整发布流程：见 AGENTS.md「发布流程」（`npm run gate` 全量门禁 → bump 四处 → package → release:smoke → commit / `git tag -a` / push → `gh release` 附 zip → Semgrep + eslint-plugin-security 深度扫描 → seal 补入 release notes）；步骤细节与坑查 `docs/playbooks.md` §7。
- 小版本常规：每批一次闭环——实现 + 测试 + gate:fast + bump + 提交 + 推送（工作完整性纪律，2026-11-12）；每批 bump 使版本号可区分"内容是否更新"。

## 性能基线（v7.1.0 文档化）

- **设计原则（用户方向）**：本地不涉网络的路径，用内存换延迟——存储预热、内存缓存、聚合缓存、推荐值缓存（v7.0.4）。
- **关键基线**：①首个列表/详情查询零磁盘等待（SW 启动 8 路并行预热）；②列表页批次 ≤30s（6 并发自适应，限流降 2）；③缓存管理列表推荐值缓存（2000 上限，key 含版本）。
- **测试基线**：墙钟预算单源 `scripts/suite-budgets.json`（cap = 本机实测×1.5，gate 逐步骤生效，v14.28.9；校准 `npm run calibrate:budgets`）；`npm run test:timed` 记录趋势（tests/.timing.jsonl）。早期"全量 ~14s、分片无收益"的结论已被 happy-dom 真实 DOM 换血与套件增长覆盖——以预算文件为准。
- **限免源核验结论（v7.1.0）**：Amazon Prime Gaming / Ubisoft Connect 均需登录（302），**无公开 API**——不实施（Epic/GOG/Steam 有公开端点才接入；接入新源前必须先核验数据可得性）。

## 安全基线（不降级）

- 出站请求仅经 `fetchWithTimeout`（SSRF host 校验、重定向逐跳复检 + 跨源重定向剥离凭据头、每主机限速、出站审计）。
- 规则/备份导入均过模块白名单校验（`sanitizeImportedModule`）；备份剔除 API 密钥。
- **纵深防御（v14.43.1）**：站点主机名归属判定单源 `shared/site-host.js`（相等或子域——`includes` 子串匹配会把仿冒域一并命中）；URL 进 href 一律过 `safeHref` 协议白名单（escapeAttr 不拦 `javascript:` 伪协议）；图片代取上限钳制 [1, 30720] KB 且流式读取超限即断；设置顶层键白名单（表外键不落盘、不透出，getSettings 返回深拷贝）；LLM 端点连通性测试走后台（与推理共用同一准入校验），扩展页层零裸 fetch。
- 不引入运行期框架；TypeScript 仅编译期（noEmit）。
- **MV3 Service Worker 不支持动态 import()**（v6.3.0 E2E 验证；v14.5.0 B2 复证：运行时 `TypeError: import() is disallowed on ServiceWorkerGlobalScope`，w3c/ServiceWorker#1356）——后台模块必须静态 import，延迟需求一律"静态加载 + 延迟调用"（setTimeout/alarm 内直接调函数，见 service-worker.js 分层预热）。v14.5.0 B2 修复：SW 内 4 处动态 import（双层预热/批量续跑/周报）因错误被 allSettled/catch 吞掉而自 v7.0.4 起静默失效——test-integrity 已加"后台零动态 import"扫描防回归。内容脚本的动态 import 走 chrome.runtime.getURL（页面上下文允许，不变）。
- **content-sim 用 happy-dom 真实 DOM**（v15 阶段 2 换血——v6.3.2 曾评估 jsdom 收益有限而自研 FakeEl，现已退役为兼容垫片；真实 DOM 的 textContent 聚合等语义差异与 harness 关键机制见 AGENTS「测试约定」）
- **UI 层 DOM 类型宽松化**（globals.d.ts）：document 返回 any（元素存在性由浏览器保证），类型化聚焦业务字段与消息形状
- 发布前深度扫描（Semgrep OSS + eslint-plugin-security，2026-11-14 用户裁决 B+C；链路与 seal 口径见 `docs/playbooks.md` §7）：全库 findings **逐条人工定性**——误报归档报告、真问题挂账修复。
- **content-sim 节 2/2b 间歇性 flake（v6.4.10 起已知，负载敏感）**：itemB 徽章超时/第二批未衔接，~10-30% 频率出现于系统高负载时（测试内置 [DIA] 诊断块可定位）。与具体功能改动无关（v10.3.0 stash 对照实验曾误判，后证实样本不足）；重跑即可，CI 偶发红同因。
- **覆盖率归因伪影（v10.0.0 定位，待专项修复）**：background/handlers.js 在 coverage 报告中恒为 ~15%（各次独立运行数值完全相同、新增 handleMessage 测试不改变读数；单文件探针则完全不出现条目）——根因是该文件经动态 import 加载时脱离 vite 转换管线（server.deps.inline 原生加载设计），V8 覆盖键与报告路径不匹配。真实覆盖率远高于此（40+ 集成测试贯穿 handleMessage）。修复前总覆盖率读数约被压低 3-4 点；专项方向：调整 tests 的导入方式使 handlers.js 进入插桩管线且不破坏同实例语义。
- **发布频率规则**（见 memory：大版本/5 次小版本/单次>1000 行/累计>3000 行任一触发完整发布）：v9.2.2-v9.6.0 曾积压 7 版未发布——按节奏触发，勿积压。

## 视觉回归维护（v14.11 B11 补记）

- **字体抗锯齿日级漂移**：Windows DPI / Chromium 渲染引擎更新会使 visual 基线
  稳定迁移（ios17 主题 system-ui 字体最敏感，实测 0.61%×2 确定性超阈）——
  非 flaky。处置：`npm run visual -- --update` 刷基线后复跑验证；单主题阈值
  经 DIFF_RATIO_OVERRIDES 放宽（ios17 = 1.0%，其余 0.5%）。
- **30 天好评率口径**：近 30 天好评率基于 appreviews"最新 100 条评测"自算
  （filter=recent），Steam 官方 30 天聚合是全量过滤——热门游戏（评测远超
  100 条/30 天）会略有偏差；全时段好评率与官方一致。

## 第三方与内置快照清单（v14.28.0 / S3 P3-6）

仓库内不是自研、需要"改动时同步或保持只读"的内容集中如下，勿当普通源码编辑：

| 位置                                              | 性质                                                                        | 维护方式                                            |
| ------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------- |
| `docs/skills/neat-freak-person/`                  | 第三方技能包（lsa03/neat-freak-person，MIT）                                | 只读，升级整目录替换                                |
| `userscript/game-radar.user.js` 中的词表/纯函数段 | 扩展 `shared/` + api-search 的**移植快照**                                  | 改扩展侧后同步（`test-userscript-pure` 防漂移门禁） |
| `tests/fixtures/http/`                            | 真实网络响应录制 fixture                                                    | 只增不改；重录须注明来源 URL 与日期                 |
| `tests/fixtures/list-page.html`                   | 运行时页面重写产物                                                          | 不入库（`.gitignore`），由测试生成                  |
| `shared/preact-globals.js`                        | 构建生成物（源 = `scripts/vendor-preact.mjs`，build.mjs esbuild 打成 iife） | 勿手改；改源文件后跑 `npm run build`                |
| `.github/workflows/`                              | CI 配置（8 job，v14.43.1 镜像本地 gate）                                    | 与 `scripts/gate.mjs` 同步                          |

## 生成物清理（v14.28.0 / S3 P3-3）

`npm run clean:artifacts` 删除本地生成物（E2E/探针 profile、视觉 diff、coverage、
录制页、dist、zip），不触碰源码与入库 fixture——磁盘告急或切换分支前使用。
