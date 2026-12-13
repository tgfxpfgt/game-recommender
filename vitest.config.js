/**
 * 游戏雷达 Game Radar - Vitest 配置 / Vitest Config
 *
 * v6.0.0：content 目录模块以原生 Node ESM 加载（inline）——tracker 经典入口
 * 的变量动态 import（import(chrome.runtime.getURL(...))）在 vite-node 转换下
 * 会被拦截（"dynamic import callback not specified"），inline 绕过转换。
 * Content modules load as native Node ESM (inline): the tracker entry's
 * variable dynamic imports bypass vite-node transformation this way.
 *
 * v6.1.0：include 显式列出 `test-` 前缀套件（vitest 默认 include 只匹配
 * `.test.` 后缀）；content-sim 排除（eval 模拟与 vite-node 不兼容，node 直跑）。
 * v6.1.1：13 套件全部纳入 vitest（4 个线性状态敏感套件结构化重写后
 * 兼容）；run-tests.js 仅剩 content-sim。
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    pool: 'forks',
    // v6.2.0：默认隔离 + 文件级并行——v6.1.1 结构化重写后各套件已自包含
    //（chrome/storage mock 各自安装还原、模块实例按文件独立），无需串行共享；
    // 隔离开启后跨文件状态竞态（防抖延迟写落点依赖执行时序）一并消除
    // v6.4.10：content-sim 高负载与并行文件 CPU 竞争致节 2/2b 偶发超时——串行。
    // v8.2.0：P0-1 根治后恢复并行；v9.1.0：测试集增长（615 项）后并行负载再次
    // 吃满 20s 余量（节 2/2b 偶发超时回归）——回退串行，稳定性优先（~15s 可接受）
    // v14.5.0 B8：isolate 显式声明——跨文件连跑时 Node ESM 模块注册表跨文件
    // 残留引发推送竞态；每文件新进程。
    // v14.24.1：Vitest 4 移除 poolOptions（config.d.ts 已无此键，静默忽略仅剩
    // DEPRECATED 警告）——forks 隔离消费顶层 isolate（cli-api 池调度器读
    // project.config.isolate），删除死键；fileParallelism 保持顶层。
    fileParallelism: false,
    isolate: true,
    include: [
      // v6.2.0：14 个套件全部由 vitest 收集（content-sim 经 __grImport
      // 注入兼容 eval 动态 import，单 runner 全量统一）
      // v14.5.0 B8：sim 套件前置——forks 池顺序复用进程时，重载荷 unit
      // 套件（test-freegames 等）先于 sim 运行会在同进程留下竞态残留
      //（节 2/2b 推送丢失，~20% 频率）；sim 先行 + integration 收尾让
      // sim 在最干净的 fork 窗口运行。
      'tests/sim/sim-list.mjs',
      'tests/sim/sim-badges.mjs',
      'tests/sim/sim-detail.mjs',
      'tests/sim/sim-float-menu.mjs', // v14.23.0：浮窗菜单/折叠回归/调宽（轻载直 import）
      'tests/unit/test-title-parser.mjs',
      'tests/unit/test-engine.mjs',
      'tests/unit/test-contract.mjs',
      'tests/unit/test-trends.mjs',
      'tests/unit/test-freegames.mjs',
      'tests/unit/test-sites.mjs',
      'tests/unit/test-options-sites.mjs', // v14.27.0 P2-5：自定义站点按域授权
      'tests/unit/test-options-save.mjs', // v14.27.0 P2-4：保存映射（DEFAULT_SETTINGS 对照）
      'tests/unit/test-options-render.mjs', // v14.27.0 P2-4：设置面板渲染/站点管理
      'tests/unit/test-dashboard-render.mjs', // v14.27.0 P2-4：dashboard 日志/导出
      'tests/unit/test-security.mjs',
      'tests/unit/test-api-pure.mjs',
      'tests/unit/test-api-search-golden.mjs', // v14.27.0 P2-10：拆分前后纯函数快照
      'tests/unit/test-rules-cleanup.mjs',
      'tests/unit/test-storage.mjs',
      'tests/unit/test-outbound.mjs',
      'tests/unit/test-properties.mjs',
      'tests/unit/test-migrate.mjs',
      'tests/unit/test-ui-pure.mjs',
      'tests/unit/test-ratings-resume.mjs',
      'tests/unit/test-manual-platforms.mjs',
      'tests/unit/test-usage-evidence.mjs',
      'tests/unit/test-diag-trace.mjs', // v14.28.9 L4：诊断轨迹（环形/白名单/判读/夹具回放）
      'tests/unit/test-match-consensus.mjs',
      'tests/unit/test-match-confidence.mjs', // v14.28.6 R4-B：三要素置信度 + 第一波平台预检
      'tests/unit/test-check-stubs.mjs', // v14.28.6 R4-D：占位实现/契约→handler 缺口门禁
      'tests/unit/test-cost-history.mjs', // v14.28.11：测试开销历史与异常发现（中位数/阈值/容错）
      'tests/unit/test-health.mjs',
      'tests/unit/test-wiring.mjs',
      'tests/unit/test-settings-sync.mjs',
      'tests/unit/test-sanitize.mjs',
      'tests/unit/test-rules-guard.mjs',
      'tests/unit/test-steam250.mjs',
      'tests/unit/test-community-reviews.mjs',
      'tests/unit/test-crypto-utils.mjs',
      'tests/unit/test-mechanisms.mjs',
      'tests/unit/test-session-persist.mjs',
      'tests/unit/test-metrics.mjs',
      'tests/unit/test-list-batch-capacity.mjs',
      'tests/unit/test-flush-concurrency.mjs',
      'tests/unit/test-list-local-sort.mjs',
      'tests/unit/test-track-batch.mjs',
      'tests/unit/test-tab-game.mjs',
      'tests/unit/test-themes-data.mjs', // v15 阶段 3：主题数据单源完整性（构建生成源守卫）
      'tests/unit/test-filter-presets.mjs',
      'tests/unit/test-favorite-prices.mjs',
      'tests/unit/test-reset-defaults.mjs',
      'tests/unit/test-sidepanel.mjs',
      'tests/unit/test-sidebar-rows.mjs',
      'tests/unit/test-sidebar-actions.mjs',
      'tests/unit/test-content-messages.mjs',
      'tests/unit/test-app-list-index.mjs',
      'tests/unit/test-mismatch-samples.mjs',
      'tests/unit/test-userscript-pure.mjs',
      'tests/unit/test-candidates-bind.mjs',
      'tests/unit/test-mappings-io.mjs',
      'tests/unit/test-ical.mjs',
      'tests/unit/test-mismatch-anchors.mjs',
      'tests/unit/test-series-entries.mjs',
      'tests/unit/test-retry-batch.mjs',
      'tests/unit/test-retrieval-vocab.mjs',
      'tests/unit/test-early-router.mjs',
      'tests/unit/test-retrieval-override.mjs',
      'tests/unit/test-rulepack-vocab.mjs',
      'tests/unit/test-vocab-pack-gate.mjs',
      'tests/unit/test-title-override.mjs',
      'tests/unit/test-page-scope.mjs',
      'tests/unit/test-baseline-firstpage.mjs',
      'tests/unit/test-logger-append.mjs',
      'tests/unit/test-image-fetch.mjs',
      'tests/unit/test-search-cache-debounce.mjs',
      'tests/unit/test-escape-robust.mjs',
      'tests/unit/test-settings-lite.mjs',
      'tests/unit/test-last-update-timeout.mjs',
      'tests/unit/test-commit-lint.mjs', // v14.33.0：提交信息 CC 1.0.0 校验器（commit-msg 钩子同源）
      'tests/unit/test-release-artifact.mjs', // v14.43.1：发布产物链路（zip 读写/dist 断言/打包函数——P0 回归）
      'tests/unit/test-gate-tools.mjs', // v14.43.1：门禁工具自身（选测判定/套件路径完整性/覆盖率基线回退与 fail-closed）
      // v14 B9（第五轮）：content-sim 拆分为 tests/sim/ 套件（共享
      // sim-harness.mjs 不入 include——非测试文件）；节→文件映射：
      // sim-list=1-7+11 / sim-badges=8-8d / sim-detail=9-9d+10 /
      // sim-float-menu=F1-F10（v14.23.0 浮窗菜单独立轻载套件）
      'tests/integration/test-orchestrator.mjs',
      'tests/integration/test-handlers.mjs',
      'tests/integration/test-integrity.mjs',
      'tests/integration/test-integrity-security.mjs',
      'tests/integration/test-data-store-opfs.mjs'
    ],
    server: {
      deps: {
        // content/ 与 background/ 原生加载：模块共享单实例
        //（vite-node 转换会与测试的直接 import 分裂，导致全局状态互不可见）
        inline: [/\/content\//, /\/background\//]
      }
    },
    // v10.5.0 P1-D：all:true 修复"覆盖率假象"——此前只统计测试恰好加载到的
    // 模块，27 个从未加载的文件被隐藏。开启后 npm run coverage 反映全量真实覆盖。
    coverage: {
      provider: 'v8',
      all: true,
      // v14.2.0：补 UI 目录（补充轮 P0-1）——UI 生产代码此前完全在分母之外
      include: [
        'background/**/*.js',
        'content/**/*.js',
        'shared/**/*.js',
        'adapters/**/*.js',
        'data/**/*.js',
        'dashboard/**/*.js',
        'options/**/*.js',
        'popup/**/*.js',
        'freegames/**/*.js',
        'hub/**/*.js',
        'welcome/**/*.js',
        'sidepanel/**/*.js'
      ],
      reporter: ['text', 'json-summary'],
      // v10.5.0 P1-D：全局硬下限——基于全量真实覆盖留 ~4pt 余量，
      // 防止新增未测代码拉低整体；随测试补齐逐步上调（ratchet）。
      // v14.2.0（补充轮 P0-1）：coverage include 纳入 UI 目录（分母 +4900 行，
      // UI 层 DOM 代码单测覆盖天然偏低）→ 实测 lines 51.31/stmts 50.09/funcs
      // 47.85/branches 46.55，阈值按惯例下调至实测-4pt 并以棘轮锁住。
      // Global floor from measured all-in coverage with headroom.
      thresholds: { lines: 47, statements: 46, functions: 43, branches: 42 }
    },
    testTimeout: 180000 // v15 阶段 2：真实 DOM 下双流（自动+手动驱动）重试余量
  }
});
