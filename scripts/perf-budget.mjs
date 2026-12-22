/**
 * 游戏雷达 Game Radar - 体积预算门禁 / Bundle Budget Gate
 *
 * v14.26.0（优化方案 P1-2 后半 + P2-12）：把"每版本涨一点"的滑坡变成可拦截的
 * 数字——三个指标全部从源码静态推导，无需浏览器：
 *   M-1 SW 静态图：service-worker.js 的静态 import 递归（字节 + 文件数）
 *   M-3a 内容静态注入：manifest content_scripts 的 js/css（每页必付）
 *   M-3b 内容闭包：静态注入 + 按页面场景（list/detail）动态装载模块的闭包
 *
 * 用法 / Usage:
 *   node scripts/perf-budget.mjs            # 打印当前值（不判定）
 *   node scripts/perf-budget.mjs --assert   # 超预算退出 1（gate / CI）
 *   node scripts/perf-budget.mjs --json     # 机器可读（CI 归档）
 *
 * 阈值 = 实测基线锁定：任何增长即红。要放宽必须显式改本文件并说明理由
 * （回滚：把断言降级为 warning）。
 * Thresholds pin the measured baseline; growth fails the gate on purpose.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 方案目标值（M-1/M-3）：只用于打印差距，不做断言。
 * Plan targets (M-1/M-3): printed as a gap, never asserted.
 */
export const TARGETS = {
  swGraphBytes: 780 * 1024,
  swGraphFiles: 98,
  staticInjectionBytes: 47 * 1024,
  closureBytes: 300 * 1024
};

/**
 * 预算上限（v14.26.0 首次锁定实测值）。
 * 目标值（方案 M-1/M-3）：SW 图 ≤ 780KB、静态注入 ≤ 47KB、闭包 ≤ 300KB——
 * 当前 SW 图仍高于目标（待 SW 瘦身批次），故基线取实测值，只做"禁止变差"。
 * Budgets: pinned to the measured baseline; targets are noted in the plan.
 *
 * v14.28.0（S3 P1-2 后半结项）：目标值经实测判定为**当前架构不可达**，
 * 依据见 docs/reports/archive 对应执行记录：
 *   - SW 图需再减 42.9KB；6 个站点 adapter + index 合计 18.1KB，即使全部
 *     移出静态图仍差 24.8KB；
 *   - MV3 ServiceWorkerGlobalScope 禁止 import()（AGENTS 铁律 2），静态图
 *     字节 = 源码字节之和，静态导入的文件无法既"保留"又"不计入"；
 *   - 剩余体积均由启动即用的消息/存储/业务模块构成，删减即改行为。
 *   静态注入同理：需减 1.7KB，注入集是 3 个 shared + 7 个 adapter + tracker
 *   + CSS 的最小可用面，任何"挪出静态注入"的做法只是把成本搬到闭包
 *   （闭包预算同权），不产生净收益。
 *   结论：预算锁在实测值（只禁止变差）；目标差距由本文件在非断言模式下
 *   打印，作为后续拆分批次的可视化依据。不改行为、不做为凑数的拆包。
 */
export const BUDGETS = {
  // v14.28.0（P3-1/P3-2）：msg.js 补 clearTimeout（+约 340B，静态注入与闭包同步
  // 计入）、cache-manager 换 createTtlCache 并引入 mechanisms 导入（SW 图 +548B）
  // ——按新实测值重锁，均为修复性净增，无冗余代码。
  // v14.28.3（SW 饱和修复）：批量追加 appendModuleBatch（data-store +~600B）、
  // 重试轮退避/单并发（ratings-batch）、缓存读去重（orchestrator-list）——
  // SW 图 +693B，均为修复性净增（去重后运行期往返反而减少），按实测重锁。
  // v14.28.3：重试轮快照副本 + 根因注释（ratings-batch）再 +752B，同批修复性净增。
  // v14.28.4（第二轮落地）：日志连续写入上界（mechanisms debounce maxWaitMs +
  // logger/debounced-store 传参）与 R2-04 根因注释 +1.4KB；其中主体是双语
  // 根因注释（UTF-8 中文 3B/字），代码增量约 0.2KB。按实测重锁。
  // v14.28.5（第三轮 R3）：T1 LLM 超时 25s + T2 站点脚本同步移出冷启动，双语根因
  // 注释 +2,157B（HEAD 提交态实测 847,145B；工作区含用户侧未提交 adapter 改动
  // −718B，若其回退则正好等于本值）。
  // staticInjection 口径同时修正：拆分后改锁**单条最坏页面**注入量（38,407B），
  // 不再把全部条目的并集（任何单页都不会全量加载）当作"每页必付"。
  // v14.28.5: budgets re-locked after the per-site content_scripts split; the
  // static-injection metric now measures the worst single page, not the union.
  // v14.28.6（第四轮 R4-B）：新增 background/steam/match-confidence.js（三要素
  // 置信度 + 身份段标题核对，~4.0KB，主体是双语根因注释）+ 徽章推测样式
  // （styles/content.css +256B）；SW 图 857,074B/106 文件、静态注入 38,663B，
  // 按实测重锁（新增模块，无冗余代码）。
  // v14.28.6 (R4-B): new match-confidence module + suspected-badge CSS; re-locked
  // to the measured values.
  // v14.28.6（第四轮 R4-A）：单条目两级看门狗——mechanisms 新增 withWatchdog 与
  // withLock 可选超时、constants 两级阈值（含实测依据注释）、ratings-batch 在途表/
  // 心跳/软硬阈值接线、orchestrator-list 阶段回调；SW 图 +13.2KB（主体是双语
  // 根因注释），按实测重锁（新增能力，无冗余代码）。
  // v14.28.6 (R4-A): two-level per-item watchdog; re-locked to the measured value.
  // v14.28.6（第四轮 R4-C）：四处模块头新增 @invariant 注释（orchestrator-list /
  // ratings-batch / mechanisms / badge-base），SW 图 +1,197B 全为文档注释、零运行时
  // 代码；按实测重锁。
  // v14.28.6 (R4-C): @invariant header comments only (no runtime code); re-locked.
  // v14.28.7（R4-B2/B3 口径校准）：置信度规则重写（平台最优先/年份 >1 年才降级/
  // 标题相似度主门槛 + 序号护栏）+ 详情管线挂置信度（来源链/页面标题身份）+
  // platform-detect 移动/云标记；SW 图 881,676B/106 文件（+10,154B，主体为
  // 双语根因注释）。工作区含用户侧未提交 adapter 改动（不计入本批语义）。
  // 按实测重锁——新增能力，无冗余代码。
  // v14.28.7 (R4-B2/B3): recalibrated confidence rules + detail-side evidence,
  // re-locked to the measured graph size.
  // adapter 延迟装配批次（未 bump 版本）：8 个 adapter 顶层只注册工厂/懒 getter，
  // 注册表首次读取才装配——SW 图 895,136B → 890,346B（净 −4,790B = 装配代码
  // +415B − 注释/空行收敛 5,205B），静态注入 41,197B → 38,663B（−2,534B），
  // 内容闭包 297,720B → 292,930B（−4,790B）。
  // 注意：3fcf6c4（详情缓存完整性修复）当时未重锁，HEAD 本身已 895,136B >
  // 881,676B；本值只是按实测重锁，仍包含该批 +8,670B 待后续批次回收，
  // 不计入本批收益。
  // Adapter lazy-assembly batch: the registry is built on first read; measured
  // graph shrinks by 4,790B net. The remaining +8,670B above the old lock is
  // pre-existing debt from 3fcf6c4, not attributed to this batch.
  // v14.28.8（三修复批次 e4ac881）：ratings-batch 停滞边沿心跳（+49 行）、
  // orchestrator-list 网络故障哨兵（+41 行）、app-list-index 多源装载/解析
  // 抽取（+47 行）、content 侧故障徽章分支（+22/+19 行）——SW 图 +5,698B、
  // 内容闭包 list +596B，主体是双语根因注释；按实测重锁（新增能力，无冗余
  // 代码）。静态注入未变（38,663B）。
  // v14.28.8 (three-fix batch): stall heartbeat, network-failure sentinel and
  // multi-source dump loader; re-locked to the measured values.
  // v14.28.9（L4 运行期诊断轨迹）：新增 background/storage/diag-trace.js（环形/
  // 白名单/判读纯函数 + 双语注释）+ 五处采集点接线（ratings-batch / orchestrator-list /
  // app-list-index / service-worker）+ logs 诊断包字段——SW 图 915,674B / 107 文件
  // （+19,630B，主体是新增模块与双语文档注释），静态注入 38,663B 未变、内容闭包
  // 288.1KB 未超。按实测重锁（新增诊断能力，无冗余代码）。
  // v14.28.9 (L4 runtime trace): new diag-trace module + five instrumentation points;
  // re-locked to the measured graph size (static injection and closures unchanged).
  // v14.28.10（挂账清偿批次）：P1-1 首波 miss 分桶（orchestrator-list + usage-evidence
  // 接线）+ P2-1 限免写放大治理（manager meta 分文件 + fetch 四源失败可见化）+
  // F-2 注释归位——SW 图 920,183B / 107 文件（+4,509B，全为双语文档注释与守卫
  // 逻辑；其中 +2B 是版本号注释归位本身），静态注入/内容闭包未超。按实测重锁。
  // v14.28.10 (debt-clearing batch): wave-1 miss bucketing, free-games write
  // amplification fix and all-source failure guard; re-locked to measured size.
  // v14.28.11：+18B = pre-commit 钩子的 prettier 对 background/freegames/manager.js
  // 的提交时重排（perf-budget 在提交前测量，钩子格式化后入库内容略大；逻辑零变更）。
  // 教训：pre-commit 格式化会移动字节——重锁后批次提交前先 `npx prettier --write`
  // 过一遍改动文件，避免"测量态 ≠ 入库态"的二次红。
  // v14.28.11: +18B = pre-commit prettier reformat of manager.js (measured
  // pre-commit; re-locked to the committed size, no logic change).
  // v14.28.12（B-2 六连清偿）：故障语义三态对齐——reviewsFailed/ratingFailed
  // 透传链（api-reviews/api-assemble）+ getItadLowest {info,reason} 重构 + 直取
  // reason + 内容侧保底行（sidebar-rows/rating-rows/sidebar-html）——SW 图
  // 923,152B（+2,951B，全为双语文档注释与失败分支），静态注入/闭包未超。按实测重锁。
  // v14.28.12 (B-2 six fixes): failure-semantics alignment; re-locked (+2,951B).
  // v14.28.13：+701B = P1-2 correction 强制 confirmed（match-confidence 单源分支
  // + 双语文档注释）——静态注入/闭包未超。按实测重锁。
  // v14.28.13: +701B = P1-2 correction-forces-confirmed branch (bilingual docs).
  // v14.29.0（多站排队 + 同站冲突防线）：新增 background/steam/match-conflicts.js
  //（会话级声明表 + 冲突检测，+1 文件）+ ratings-batch 整队信封/同 tab 替换/边界
  // 位置推送 + orchestrator-list 冲突降级接线 + url-index 反向索引/仲裁写入 +
  // content list-state 排队视角文本/排队感知顺延——SW 图 943,804B / 108 文件
  //（+19,951B，主体为新模块与双语文档注释）、内容闭包 list 297,812B（+2,750B），
  // 静态注入 38,663B 未变。按实测重锁（新增防线能力，无冗余代码）。
  // v14.29.0 (multi-tab queue + host-conflict guards): new match-conflicts module
  // (+1 file), queue-envelope persistence, same-tab replacement, boundary position
  // pushes, arbitrated URL-index writes and queue-aware force-finish; re-locked
  // to the measured graph size.
  // v14.29.2 (platform pre-check on the detail pipeline + MC diagnosability):
  // phaseDetailPlatform + URL-first platform guard (handlers/steam.js) +
  // api-metacritic warn-on-failure + new timeout key — +5,707B, no dead code.
  // v14.31.0 (list/detail unification, user-directed): attachMatchConfidence
  // single source in match-confidence.js + structured errorType in
  // handlers/steam.js + shared mcColorFor — +3,192B, no dead code.
  // v14.31.3 (CodeQL useless-assignment cleanup): removed the dead appIdTrusted
  // re-assignment in orchestrator-detail's relevance-guard re-search path
  // (+282B net from the accompanying comment — code bytes shrank).
  // v14.31.3 stage-0 (greenfield bundler): module-loaders.js bridge joins the
  // static graph (+427B SW), sidebar.js adopts static imports pulling
  // inline-card/sidebar-rows into the detail closure (+21,525B — previously
  // runtime getURL-loaded), tracker loader bridge + site-scripts dual-mode
  // (+1,197B static injection). No dead code; detail closure now matches the
  // true injected surface (bundler makes the runtime-loaded tail visible).
  // v15 stage-1 (implicit-any repayment, user-directed): JSDoc typedefs +
  // param annotations in orchestrator-list/steam-cache/ratings-batch/types.js
  // — +8,466B SW (双语注释主体), no behavior change; 206+141 tests green.
  // stage-1 slice-4 (handlers/steam 38→0 + searchSteamGame return shape +
  // MessagePayload fields): +1,841B more (注释主体); 225 tests green.
  // stage-1 slice-5 (engine-signals 30→21→9): +876B (注释主体); 47 tests green.
  // stage-1 slice-6 (rules.js 29→0 递归返回类型): +731B; 152 tests green.
  // stage-1 slice-7 (logger.js 27→0): +1,012B; 154 tests green.
  // stage-1 slice-8 (behavior.js 25→0): +1,027B; 120 tests green.
  // stage-1 slice-9 (search-candidates 25→0): +882B; 223 tests green.
  // stage-1 slice-10 (cache-manager 25→0 + MessagePayload page/pageSize): +715B; 181 tests green.
  // stage-1 slice-11 (title-parser 25→0): +484B; 41 tests green.
  // stage-1 slice-12 (download-sites 23→0): +950B; 19 tests green.
  // stage-1 slice-13 (registry-heal 22→0): +536B; 47 tests green.
  // stage-1 slice-14 (notify 19→0): +733B; 36 tests green.
  // stage-1 slice-15 (sites/search + engine + engine-signals internals): +1,327B; 59 tests green.
  // stage-1 slice-16 (adapter-rules 17→0 + llm-cache 16→0): +692B; 47 tests green.
  // stage-1 slice-17 (utils 16→0 + api-details 15→0): +896B; 170 tests green.
  // stage-1 slice-18 (constants TTL 组 15→0 + adapter-rules 余 6): +657B; 134 tests green.
  // stage-1 slice-19~22 (service-worker/orchestrator-detail/app-stats/ai-fallback/
  // api-assemble/api-monitor/itad/diag-status/api-reviews/types/series 68→0): +3,156B;
  // 全量 vitest（unit+sim+integration）绿 + 普通 typecheck 三配置 0 + lint 0。
  // v14.34.1 重锁（+156B）：knip 盘点清理——retrieval-override/diag-status 死导出
  // 删除 + ONE_DAY 单源化 import 重排 + 退役注释（v14.34.0 三防线入库后 bundle 重排）
  // v14.34.2 纠偏（+10B）：v14.34.1 把基线锁在 985906，但 HEAD 终态实测 985916
  // ——测量点之后仍有 +10B 定稿编辑，锁值低于实际（stash 纯净复测实证，非本批
  // 增长）。按「预算 = 实测值」口径重锁到当前 HEAD 真实值。
  // v14.42.0 重锁（非PC专列页识别批 + 上一批遗留欠账并账）：
  // - SW 图 995,633B / 109 文件：+4,301B/+1 文件为 v14.41.0 usage 埋点批遗留
  //  （新增 feature-usage.js + 全线埋点，入库未重锁——stash 纯净复测实证 HEAD
  //  已超）；本批 +5,416B = platform-detect 词表扩充（裸 ps/移植p/任天堂段）+
  //  SEARCH_STEAM platformHint 契约与接线（双语注释主体）。
  // - 静态注入 42,266B：xdgame/gamer520 规则新增 hints 家族 + 详情标注选择器
  //  （站点脚本每页必付，注释已压至最小）。
  // 按实测重锁（新增识别能力，无冗余代码）。
  // v14.42.0 re-lock: +4,301B/+1 file pre-existing debt from the v14.41.0
  // usage-metering batch (clean-stash verified); this batch adds +5,416B SW
  // (vocab + hint contract) and +1.2KB static injection (rule fields, comments
  // minimized). No dead code.
  // v14.42.2（+8.8KB SW / +0.5KB detail）：steamMissing 三分类管线（负缓存
  // MC 兜底元数据 + 双管线 steamMissingResult 单源 + 详情/列表接线与双语
  // 注释）+ 规则逐站合并 mergeRules——均为新增能力，无冗余代码。按实测重锁。
  // v14.42.2 re-lock: steamMissing pipeline + per-site rules merge (+8.8KB
  // SW, mostly bilingual docs); no dead code.
  // v14.42.5（+7.8KB SW / +3.3KB detail）：MC 双分与 steamMissing MC 详情卡
  // （fetchMetacriticDetails 全量解析 + notFoundMeta 详情字段 + 全新渲染卡 +
  // 双失败 attempted 文案）——新增能力，无冗余代码。按实测重锁。
  // v14.42.5 re-lock: MC dual-score + steamMissing detail card (+7.8KB SW).
  // v14.42.8 心跳批（+2.3KB 静态注入/闭包）：tracker 注入心跳 + 自检卡心跳
  // 行与诊断包字段——新增诊断能力，无冗余代码。按实测重锁。
  // v14.43.0（具体平台批）：platform-detect 新增 specificPlatformTag 单源
  //（机型/ROM 标记表 + MC 平台名规则，~2.6KB 主体为双语数据与注释）+ 两管线
  // 装配接线 + mcReleaseDate 透出——SW 图 1,024,589B（+4,781B）。按实测重锁
  //（新增能力，无冗余代码）。
  // v14.43.0 re-lock: specificPlatformTag single source + pipeline wiring
  // (+4.8KB SW); no dead code.
  // v14.43.1（复审修复批）：SW 图 1,043,281B / 110 文件（+18.7KB / +1 文件）——
  // 纵深防御与门禁收口：image-fetch 上限钳制 + 流式读取（+3.3KB）、utils 跨源
  // 重定向逐跳裁剪凭据头（+2.9KB）、llm-client 远程端点准入 + 探测单源
  //（+2.1KB）、settings 顶层键白名单 + 深拷贝（+2.1KB）、handlers/settings 新
  // action TEST_LLM_CONNECTION（+1.7KB）、新增单源 shared/site-host.js（+2.2KB）、
  // 契约规则与平台词表扩充等。均为新增防御/能力与双语文档，无冗余代码。按实测重锁。
  // v14.43.1 re-lock: SW graph +18.7KB / +1 file (image-fetch clamps + streaming,
  // per-hop credential stripping, LLM endpoint admission + probe action, settings
  // whitelist / deep copy, new shared/site-host.js single source); no dead code.
  // v14.43.3：SW 图 1,044,165B（+884B = platform-detect 的 canonicalPlatformLabel
  // 归一单源 + 历史文案别名表，手动映射徽章与自动识别短码统一）。按实测重锁
  //（新增一致性能力，无冗余代码）。
  // v14.43.3 re-lock: SW graph +884B (canonicalPlatformLabel + legacy-label
  // aliases in platform-detect); no dead code.
  swGraphBytes: 1044165,
  swGraphFiles: 110,
  // v14.42.8 防呆批（+1KB 静态注入）：tracker 源模式守卫（console.error +
  // storage 标记）+ 自检卡源码树装载 ⚠ 首行——用户实证仓库根装载自检全绿
  // 而内容管线死的迷惑面收口。按实测重锁。
  // v14.43.1：静态注入 48,019B（+3.3KB）——tracker 源码树可见横幅（+1.8KB，
  // 铁律 15：守卫必须驱动用户可见输出）+ shared/escape.js 的 safeHref 协议
  // 白名单（+1.3KB）。按实测重锁（新增能力，无冗余代码）。
  // v14.43.1 re-lock: static injection +3.3KB (visible source-tree banner in
  // tracker + safeHref protocol whitelist in shared/escape.js).
  staticInjectionBytes: 48019,
  // +312B = forceTimer 身份校验（旧任务残留定时器不得收尾新任务，stray finish
  // 防线）+ 队列三态感知收尾（仅确认运行中才收尾；排队/不可知顺延到帽——
  // 根治 45s 硬杀掐死慢载推送的 sim 节 2/2b 偶发失败根源）。按实测重锁。
  // +312B = forceTimer identity guard + three-state queue-aware finish
  // (finish only when this tab's job is confirmed running); re-locked.
  // v14.31.3 stage-0: detail closure re-locked at true injected surface
  // (sidebar static imports made the runtime tail visible to the meter).
  // v14.37.5（Preact 全量迁移）：detail 闭包 +10.2KB = preact 运行时（~4KB min）
  // + preact-mount 助手 + 迁移面改写（模板串 → h() 树，render 调用略大）；
  // list 闭包 305.9KB 仍在 320KB 内。innerHTML 生产面清零（85→1，唯一残留为
  // preact-globals vendor 产物），按实测重锁。
  // v14.37.5 (full Preact migration): detail closure +10.2KB = preact runtime
  // (~4KB min) + preact-mount helper + migrated call sites; list closure
  // still within budget. Production innerHTML surface now zero; re-locked.
  // v14.42.0：detail 闭包 345,221B（+7,345B = 详情页平台标注提取器落 candidates
  // + 词表扩充）；list 闭包 322,425B 回落预算内（提取器落详情域——经 builder
  // 引入曾把 platform-detect 拖进列表闭包 +27KB，实测后迁移）。
  // v14.42.0: detail closure +7.3KB (annotation extractor, detail-domain
  // hosted); list closure back in budget.
  // v14.42.1（+16B）：CHANGELOG/welcome bump 追加文本随 bundle 常量内联的
  // 基线漂移（逻辑零变更）——按「预算 = 实测值」口径重锁。
  // v14.42.1 (+16B): bump-text constant drift, zero logic change; re-locked
  // to the measured value.
  // v14.43.0（具体平台批）：detail 闭包 358,607B（+3,767B = sidebar-html
  // 标题动态化 + MC 视图平台段；working.js 4 徽章组落 list 闭包 335,473B
  // 仍在预算内）。按实测重锁（新增能力，无冗余代码）。
  // v14.43.0 re-lock: detail closure +3.8KB (dynamic title + platform in MC
  // view); list closure within budget.
  // v14.43.1：detail 闭包 368,075B（+9.5KB：site-host / safeHref 单源接入 +
  // platform-detect 词表与平台大类判定 + tracker 横幅）；list 闭包 344,158B
  // 仍在预算内。按实测重锁（新增能力，无冗余代码）。
  // v14.43.1 re-lock: detail closure +9.5KB (site-host / safeHref wiring,
  // platform vocab + kind detection, tracker banner); list closure within budget.
  // v14.43.3：detail 闭包 368,959B（+884B，同 SW 图——platform-detect 归一单源
  // 随平台标注进入详情闭包）；list 闭包 344,158B 未变。按实测重锁。
  // v14.43.3 re-lock: detail closure +884B (same platform-detect source);
  // list closure unchanged.
  closureBytes: 368959
};

const STATIC_IMPORT_RE = /(?:import|export)[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g;

/** 抽出一个文件的静态 import 说明符 / static import specifiers of a file */
function staticImportsOf(src) {
  const out = [];
  for (const m of src.matchAll(STATIC_IMPORT_RE)) {
    const spec = m[1] || m[2];
    if (spec && spec.startsWith('.')) out.push(spec);
  }
  return out;
}

/**
 * 从入口集合递归收集相对 import 闭包。
 * @param {string[]} entries 仓库相对 POSIX 路径
 * @returns {{files: string[], bytes: number, missing: string[]}}
 */
export function walk(entries) {
  const seen = new Set();
  const missing = [];
  const stack = [...entries];
  while (stack.length > 0) {
    const rel = stack.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      missing.push(rel);
      continue;
    }
    const src = fs.readFileSync(abs, 'utf-8');
    for (const spec of staticImportsOf(src)) {
      stack.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)));
    }
  }
  const files = [...seen].filter((f) => !missing.includes(f)).sort();
  const bytes = files.reduce((acc, f) => acc + fs.statSync(path.join(ROOT, f)).size, 0);
  return { files, bytes, missing };
}

/** manifest 内容脚本条目 / content_scripts entries from manifest */
export function contentScriptAssets() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
  const js = [];
  const cssFiles = new Set();
  let cssBytes = 0;
  // v14.28.5：content_scripts 按站点拆分后，"每家页面都付"的成本不再等于各条目
  // js 之和（那是全部条目的并集，任何单页都不会全量加载）。改为逐条目求和取最大
  // ——worstPageBytes 才是真实单页注入成本，也是预算该锁的口径。
  // After splitting content_scripts per site, the per-page cost is the largest
  // single entry, not the union of all entries.
  let worstPageBytes = 0;
  for (const entry of manifest.content_scripts || []) {
    for (const f of entry.js || []) js.push(f);
    let entryBytes = 0;
    for (const f of [...(entry.js || []), ...(entry.css || [])]) {
      const abs = path.join(ROOT, f);
      if (fs.existsSync(abs)) entryBytes += fs.statSync(abs).size;
    }
    for (const f of entry.css || []) cssFiles.add(f);
    worstPageBytes = Math.max(worstPageBytes, entryBytes);
  }
  for (const f of cssFiles) {
    const abs = path.join(ROOT, f);
    if (fs.existsSync(abs)) cssBytes += fs.statSync(abs).size;
  }
  const uniqueJs = [...new Set(js)];
  const jsBytes = uniqueJs.reduce((acc, f) => {
    const abs = path.join(ROOT, f);
    return acc + (fs.existsSync(abs) ? fs.statSync(abs).size : 0);
  }, 0);
  return {
    files: uniqueJs,
    bytes: worstPageBytes, // 单页最坏注入量（预算口径）
    unionBytes: jsBytes + cssBytes, // 全部条目并集（仅参考，任何单页都不会全量加载）
    cssBytes,
    entries: (manifest.content_scripts || []).length
  };
}

/** tracker 内的动态装载目标（getURL 字面量）/ dynamic getURL literals in tracker */
export function trackerDynamicTargets() {
  const src = fs.readFileSync(path.join(ROOT, 'content/tracker.js'), 'utf-8');
  const out = [];
  for (const m of src.matchAll(/getURL\(\s*'([^']+)'/g)) {
    if (m[1].endsWith('.js')) out.push(m[1]);
  }
  return out;
}

/** 页面场景对应的内容闭包入口 / entry list for a page scope */
function scopeEntries(modules, scope) {
  return modules.filter((m) => m.scope === 'all' || m.scope === scope).map((m) => m.file);
}

async function main() {
  const assertMode = process.argv.includes('--assert');
  const jsonMode = process.argv.includes('--json');

  const swGraph = walk(['background/service-worker.js']);
  const staticAssets = contentScriptAssets();
  const manifestMod = await import(new URL('../content/module-manifest.js', import.meta.url).href);
  const modules = [...manifestMod.CORE_MODULES, ...manifestMod.OPTIONAL_MODULES];
  const dynamicTargets = trackerDynamicTargets();

  const baseEntries = [...new Set([...staticAssets.files, ...dynamicTargets])];
  const closures = {};
  for (const scope of ['list', 'detail']) {
    closures[scope] = walk([...baseEntries, ...scopeEntries(modules, scope)]);
  }

  const report = {
    swGraph: { bytes: swGraph.bytes, files: swGraph.files.length, missing: swGraph.missing },
    staticInjection: { bytes: staticAssets.bytes, files: staticAssets.files.length },
    closure: {
      list: { bytes: closures.list.bytes, files: closures.list.files.length, missing: closures.list.missing },
      detail: { bytes: closures.detail.bytes, files: closures.detail.files.length, missing: closures.detail.missing }
    }
  };

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const kb = (n) => (n / 1024).toFixed(1) + 'KB';
    console.log('=== 体积预算 / Bundle budget ===');
    console.log(
      `SW 静态图        ${kb(report.swGraph.bytes)} / ${report.swGraph.files} 文件   (预算 ${kb(BUDGETS.swGraphBytes)} / ${BUDGETS.swGraphFiles})`
    );
    console.log(
      `内容静态注入      ${kb(report.staticInjection.bytes)} 单页最坏 (${report.staticInjection.files} 文件 / ${staticAssets.entries} 条 content_scripts，并集 ${kb(staticAssets.unionBytes)})   (预算 ${kb(BUDGETS.staticInjectionBytes)})`
    );
    console.log(
      `内容闭包 list     ${kb(report.closure.list.bytes)} / ${report.closure.list.files} 文件   (预算 ${kb(BUDGETS.closureBytes)})`
    );
    console.log(
      `内容闭包 detail   ${kb(report.closure.detail.bytes)} / ${report.closure.detail.files} 文件   (预算 ${kb(BUDGETS.closureBytes)})`
    );
    const missing = [...swGraph.missing, ...closures.list.missing, ...closures.detail.missing];
    if (missing.length > 0) console.log(`⚠ 未解析路径: ${missing.join(', ')}`);
    // 目标差距（只打印，不断言）——见 TARGETS 注释：目标值当前架构不可达
    const gap = (value, target) => `目标 ${kb(target)}，差 ${kb(Math.max(0, value - target))}`;
    console.log('--- 方案目标差距（仅参考）---');
    console.log(`SW 图            ${gap(report.swGraph.bytes, TARGETS.swGraphBytes)}`);
    console.log(`内容静态注入      ${gap(report.staticInjection.bytes, TARGETS.staticInjectionBytes)}`);
    console.log(`内容闭包(list)   ${gap(report.closure.list.bytes, TARGETS.closureBytes)}`);
  }

  if (!assertMode) return;

  const fails = [];
  const check = (label, value, budget) => {
    if (value > budget)
      fails.push(`${label} ${value} > ${budget}（+${(((value - budget) / budget) * 100).toFixed(1)}%）`);
  };
  check('SW 静态图字节', report.swGraph.bytes, BUDGETS.swGraphBytes);
  check('SW 静态图文件数', report.swGraph.files, BUDGETS.swGraphFiles);
  check('内容静态注入字节', report.staticInjection.bytes, BUDGETS.staticInjectionBytes);
  check('内容闭包字节(list)', report.closure.list.bytes, BUDGETS.closureBytes);
  check('内容闭包字节(detail)', report.closure.detail.bytes, BUDGETS.closureBytes);
  const missing = [...new Set([...swGraph.missing, ...closures.list.missing, ...closures.detail.missing])];
  for (const f of missing) fails.push(`路径不存在: ${f}`);

  if (fails.length > 0) {
    console.error('\n❌ 体积预算失败:');
    for (const f of fails) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('\n✅ 体积预算通过');
}

// 仅直接执行时跑主流程；被其他脚本 import（如 gen-war.mjs 复用 walk）时不执行
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('perf-budget 执行失败:', e);
    process.exit(1);
  });
}
