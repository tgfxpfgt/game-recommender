/**
 * 游戏雷达 Game Radar - 统一质量门禁 / Unified Quality Gate
 *
 * v10.3.1（用户需求：精简流程、节省 token）：一条命令跑全部确定性门禁，
 * 替代手动多步（check → E2E → visual）。发布前必跑；日常开发可分子命令。
 *
 * 用法 / Usage:
 *   npm run gate            # 全量：静态门禁群 + lint/typecheck + vitest 全量 + 全量
 *                           #   缺陷回放 + 体积预算 + 覆盖率 + E2E(MOCK) + visual +
 *                           #   architecture + 发布打包 + 发布冒烟（发布触发点）
 *   npm run gate -- --fast  # 快速：受影响测试（scripts/test-changed.mjs 按变更面
 *                           # 选择，白名单单源触碰自动升级定向/全量）+ 变更面缺陷
 *                           # 回放 + 按变更面 visual——每批提交前
 *   npm run gate -- --continue  # 失败不中止，跑完全部步骤后汇总（重负载机
 *                               # 一次看全貌；默认仍 fail-fast）
 *
 * 真实网络 E2E 不作为确定性门禁：MOCK 离线是 gate 的唯一 E2E 口径；
 * `E2E_MOCK=0 npx playwright test -c playwright.config.mjs` 可显式走真网络
 *（受外网延迟影响偶发超时），真机诊断用 `node tests/e2e-probe.mjs`——均不进门禁。
 */
import { spawn, execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateStep } from './check-suite-budget.mjs';
import { recordStepCost, reportCostAnomalies } from './test-cost-history.mjs'; // v14.28.11：开销历史与异常发现
import { computeNewFiles } from './coverage-gate.mjs'; // v14.28.13：fast 空集跳过（单源）

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fast = process.argv.includes('--fast');
// v14.7 批次 2（C-P2）：--continue 汇总模式——失败记录并继续，结尾统一退出。
// 重负载机（FaceFusion 类争核）排查不必逐败重跑。
const continueOnFail = process.argv.includes('--continue');
/** @type {Array<{name: string, code: number, reason: string, ring: string[], firstError: string}>} */
const failedSteps = [];

// v14.28.9（L3 时长预算）：步骤名 → 套件 id（scripts/suite-budgets.json）。
// 未列出的步骤不设预算；vitest 步长度随变更面变化（受影响套件/全量），
// 由整条门禁的总预算（gateFast/gateFull）兜底——它是用户真实等待的时间。
const STEP_BUDGET_IDS = {
  'coverage:gate（新增文件行覆盖）': 'coverageGate',
  'E2E 冒烟（MOCK 离线）': 'e2eMock',
  'visual（视觉回归）': 'visual'
};
const TAIL_LINES = 25;
const RING_LINES = 200; // 环形保留：够算末 25 行 + 首个错误行，不无界吃内存
const GATE_STARTED_AT = Date.now();
// v14.28.11（用户指令：测试开销有记录、异常及时发现）：本次各步骤耗时入内存
// + 追加 gitignored 历史（scripts/.gate-costs.jsonl）；收尾与近期中位数对比告警。
// 变口径步骤（fast vitest 耗时随变更面变化）记录但不参与异常判定。
const currentStepRuns = [];

// v14.28.9（L3 诊断信息）：失败一次给足线索——步骤名/退出码/末 N 行/首个错误行。
// 实时流式回显（信息量不减）+ 环形缓冲留存摘要，避免为拿线索重跑全量或翻日志。
// v14.28.9 修正：**不用 spawnSync 捕获**——coverage:gate 这类"脚本再 spawn vitest
// 且输出超过管道缓冲的步骤在 Windows 上会卡死（实测 13 分钟无输出、CPU 空转）；
// 改异步 spawn 流式读取，既无死锁又保留实时输出。
/** @param {string} name @param {number} code @param {string[]} ring @param {string} firstError */
function printDiagnostics(name, code, ring, firstError) {
  const tail = ring.slice(-TAIL_LINES).join('\n');
  console.error(`\n----- 失败诊断: ${name} -----`);
  console.error(`步骤: ${name}`);
  console.error(`退出码: ${code}`);
  console.error(`首个错误行: ${firstError || '（输出中未见 FAIL/AssertionError/Error: 行）'}`);
  console.error(`输出最后 ${Math.min(TAIL_LINES, ring.length)} 行:`);
  console.error(tail || '（无输出）');
  console.error(`----- 失败诊断结束: ${name} -----`);
}

/**
 * 异步跑命令：实时回显 stdout/stderr，同时环形留存最后若干行。
 * @param {string} cmd 命令串
 * @param {Record<string,string>} env 附加环境变量
 * @returns {Promise<{code: number, ring: string[], firstError: string}>}
 */
function runCaptured(cmd, env) {
  return new Promise((resolve) => {
    // Windows 下 npm.cmd 必须经 shell 调用；命令串由本脚本拼接（无用户输入，无注入面）
    const child = spawn(cmd, {
      cwd: ROOT,
      shell: true,
      stdio: ['inherit', 'pipe', 'pipe'],
      env: { ...process.env, ...env }
    });
    const ring = [];
    let carry = '';
    let firstError = '';
    /** @param {string} chunk */
    const feed = (chunk) => {
      carry += chunk;
      const lines = carry.split(/\r?\n/);
      carry = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        ring.push(line);
        if (ring.length > RING_LINES) ring.shift();
        if (!firstError && /FAIL|AssertionError|Error:/.test(line)) firstError = line.trim().slice(0, 400);
      }
    };
    child.stdout.setEncoding('utf-8');
    child.stderr.setEncoding('utf-8');
    child.stdout.on('data', (s) => {
      process.stdout.write(s);
      feed(s);
    });
    child.stderr.on('data', (s) => {
      process.stderr.write(s);
      feed(s);
    });
    child.on('error', (e) => {
      resolve({ code: 124, ring, firstError: firstError || String(e).slice(0, 400) });
    });
    child.on('close', (code) => {
      if (carry.trim()) feed('\n');
      resolve({ code: code === null ? 124 : code, ring, firstError });
    });
  });
}

/**
 * 跑一个门禁步骤：流式回显 → 失败/超预算判红。
 * @param {string} name 步骤名（同时是预算映射键）
 * @param {string} cmd 命令串
 * @param {Record<string,string>} [env] 附加环境变量
 */
async function step(name, cmd, env = {}) {
  if (failedSteps.length > 0 && !continueOnFail) {
    console.error(`\n❌ 门禁失败: ${failedSteps[0].name}——后续步骤未执行: ${name}`);
    process.exit(1);
  }
  console.log(`\n===== ${name} =====`);
  const started = Date.now();
  const r = await runCaptured(cmd, env);
  const ms = Date.now() - started;
  currentStepRuns.push({ step: name, ms, code: r.code });
  recordStepCost(fast ? 'fast' : 'full', name, ms, r.code);
  const reasons = [];
  if (r.code !== 0) reasons.push(`exit ${r.code}`);
  const budgetId = STEP_BUDGET_IDS[name];
  if (budgetId) {
    const b = evaluateStep(budgetId, ms);
    if (b.over) {
      reasons.push(`墙钟超预算：${ms} ms > ${b.capMs} ms，先排除环境负载再重跑`);
    } else {
      console.log(`⏱️ ${name} 墙钟 ${ms}ms${b.capMs ? ` / 预算 ${b.capMs}ms` : '（暂无预算）'}`);
    }
  } else {
    console.log(`⏱️ ${name} 墙钟 ${ms}ms`);
  }
  if (reasons.length > 0) {
    console.error(`\n❌ 步骤失败: ${name}（${reasons.join('；')}）`);
    printDiagnostics(name, r.code, r.ring, r.firstError);
    if (!continueOnFail) process.exit(r.code || 1);
    failedSteps.push({ name, code: r.code, reason: reasons.join('；'), ring: r.ring, firstError: r.firstError });
    return;
  }
  console.log(`✅ ${name} 通过`);
}

// v14.23.0（用户指令：最小必要收敛——测试规模与变更面成正比）：check 拆步，
// fast 模式 vitest 走受影响选择（test-changed.mjs），全量模式保持原 check 语义
// v14.25.0：gate 上下文 sim 信号超时钳回 20s（快速失败）——已知进程级翻转
// 在满载下 60s 也救不回（实证 360s×2 假红墙钟），单跑隔离车道保持 60s 容忍
// v14.26.0（优化方案 P0-1）：首步查"被静态 import 却未跟踪"——该类问题会让
// 干净克隆的扩展完全无法装载，且只有 git 状态能发现（lint/typecheck 全绿）。
await step('check:imports（未跟踪静态导入）', 'node scripts/check-untracked-imports.mjs');
// v14.26.0（优化方案 P1-5）：文档/脚本引用路径存在性——断链会让 AI 助手按
// AGENTS.md 读到空文件后回退探索式读码（本轮回审查实际发生过）
await step('check:refs（引用路径存在性）', 'node scripts/check-referenced-paths.mjs');
// v14.28.0（优化方案 S3 P2-17）：文档版本/索引门禁——根目录 md 数量、"当前版本"
// 表述与 manifest 一致、索引链接不腐烂（文档腐烂是 AI 读错上下文的首要来源）
await step('check:docs（文档版本/索引一致性）', 'node scripts/check-doc-version.mjs');
// v14.28.6 R4-C：模块索引漂移/豁免合规——索引腐烂比没有索引更危险；重生成
// 一条命令（node scripts/gen-module-index.mjs），漏登记豁免视为未实现。
await step('check:modules（模块索引/豁免登记）', 'node scripts/check-module-index.mjs');
// v14.28.6 R4-D：占位实现 + 契约→handler 缺口——"看着像做完了"的两类假完成。
await step('check:stubs（占位实现/契约缺口）', 'node scripts/check-stubs.mjs');
// v14.28.9（A 类根治）：外部引用锁——代码里的 GitHub raw/jsDelivr URL 必须登记，
// 且 URL 分支必须等于登记默认分支（appListIndex 写死 main → 404 五个月零运行）。
await step('check:ext-refs（外部引用锁）', 'node scripts/check-external-refs.mjs');
// v14.28.9（G 类）：首次运行证据——外部资源"登记了 URL"不等于"真的跑通过"，
// required:true 必须有真实 bytes/entries/evidence，且与 ext-refs 交叉校验。
await step('check:first-run（首次运行证据）', 'node scripts/check-first-run.mjs');
// v14.28.9（E 类根治）：匹配语料分母——回放样本必须有 ground truth，
// 禁止"缺 expectedName / recorded 全 0 命中 / 豁免不写原因"的真空通过。
await step('check:corpus（匹配语料分母）', 'node scripts/check-match-corpus.mjs');
// v14.33.2（调研落地 A3）：活规则文件保鲜——AGENTS/CONTRIBUTING/playbooks 引用的
// 命令与路径存在性（规则腐烂 = AI 助手带失效指令工作）
await step('check:agents-docs（活规则保鲜）', 'node scripts/check-agents-docs.mjs');
await step('check:dom-sinks（DOM sink 基线锁）', 'node scripts/check-dom-sinks.mjs');
// v14.34.2（B1）：ast-grep 结构化门禁试点——后台动态 import 禁令/长延时·超时零
// 字面量/JS 侧内联事件四规则（tests/integration 正则扫描的 AST 移植 + 精度升级，
// 修首参含逗号盲区）；规则库 rules/*.yml，渐进迁移期原正则扫描双跑保留。
await step('check:ast（ast-grep 结构化门禁）', 'npx ast-grep scan');
await step('lint', 'npm run lint');
await step('typecheck', 'npm run typecheck');
// v14.31.2：信号超时 20000→30000——全量 gate 满载上下文 sim-list 节 2/2b/12
// retry:2 绷带用尽仍红（v14.31.0 发版实测，隔离 3 连绿定性满载竞态），20s 上限
// 在高压恢复期不够用；30s 仍低于 sim-harness 默认 60s（保持快速失败语义）。
// Raised 20000→30000: the full-gate context needs more headroom than the
// bandaged 20s under machine-load contention (isolated runs stay green).
// v14.33.0：压额默认 30000→90000——v15 阶段 2 真实 DOM 换血已把 harness 默认
// 提到 90s（SIM_SIGNAL_TIMEOUT_MS），gate 压额停在旧绷带值造成余量倒挂：
// sim-list 节 12 连续两次 gate 内确定性超时（396.65s/396.31s），gate 外同命令
// 29s 全绿（假红非回归；超时上限是环境余量而非断言强度）。外部
// GR_SIM_SIGNAL_TIMEOUT_MS 优先（重负载机提额处方，AGENTS 测试约定）。
// v14.33.0: raise the in-gate cap to the harness default (90s) — the v15
// happy-dom rewrite outgrew the old 30s bandage; an externally set
// GR_SIM_SIGNAL_TIMEOUT_MS always wins.
const GATE_VITEST_ENV = { GR_SIM_SIGNAL_TIMEOUT_MS: process.env.GR_SIM_SIGNAL_TIMEOUT_MS || '90000' };
if (fast) {
  await step('vitest（受影响套件，白名单单源触碰自动升级全量）', 'node scripts/test-changed.mjs', GATE_VITEST_ENV);
} else {
  await step('vitest（全量两阶段）', 'npm test', GATE_VITEST_ENV);
}
await step('lint-ratchet（类型债棘轮）', 'node scripts/lint-ratchet.mjs');
// v14.28.9（D/C/F 类根治）：缺陷回放验证——把 4 类历史缺陷放回去，对应门禁
// 必须变红；绿 = 门禁失效即红。跑在 vitest 之后（需要先确认基线本身是绿的），
// 耗时约 15s；变异只作用于工作副本并按字节还原（不碰 git 状态）。
// v14.43.1（复审 P2）：全量门必须 `--scope=full`——mutation-check 默认只回放
// "目标文件被本批改动命中"的变异（v14.29.1 变更面化），全量门在文档/发布提交上
// 跑出 0 条回放 = 发布门禁空转（实测 --scope=full 11/11，默认 0/11）。fast 保持
// 变更面口径（日常批次的速度取舍）。
// Full gate replays ALL mutations: the default touched-files scope can select
// zero mutations on a docs/release commit (0/11 replayed, all green).
await step(
  'verify:mutations（缺陷回放：放回必须变红）',
  fast ? 'node scripts/mutation-check.mjs' : 'node scripts/mutation-check.mjs --scope=full'
);
// v14.26.0（优化方案 P1-2 后半 + P2-12）：体积预算——SW 静态图/静态注入/内容
// 闭包三项按实测基线锁定，任何增长即红（真机冷启动断言在 E2E，fast 模式不做）。
await step('perf-budget（体积预算）', 'node scripts/perf-budget.mjs --assert');
// v14.27.0（优化方案 P2-6）：WAR 从 module-manifest 派生——手工往 manifest 加
// 资源（或新增内容模块忘了重生成）在此处打回，`npm run war:gen` 一键修复。
await step('gen-war（WAR 派生一致性）', 'node scripts/gen-war.mjs --check');
// v14.28.13：fast 模式新增文件集为空时跳过 coverage:gate——推送后
// merge-base(HEAD, origin/main)=HEAD 且无未提交新增时，该步骤是 112s 级纯
// 空转（空集 = 门禁空洞通过）。单源 computeNewFiles() 与脚本本体同一实现。
// fast-only: skip the 112s coverage step when the new-file set is empty.
if (fast && computeNewFiles().length === 0) {
  console.log(
    `\n===== coverage:gate（新增文件行覆盖）=====\n⏭️ 跳过：相对基线无新增业务文件（computeNewFiles 空集——推送后确定性空转）`
  );
} else {
  await step('coverage:gate（新增文件行覆盖）', 'npm run coverage:gate');
}
// v14.11 B10（报告 B P1-01）：全局覆盖率快照棘轮——coverage:gate 只查新增
// 文件（push 后 diff-filter=A 恒空 = 恒绿），存量改动无约束；快照补全局
if (!fast) {
  await step('coverage:snapshot（全局覆盖率棘轮）', 'npm run coverage:snapshot');
}
if (!fast) {
  // v14.36.0（B4 阶段 3）：E2E 验收入口切换 @playwright/test runner——节函数
  // 零重写移植（语义等价由 v14.35.0 阶段 2 双跑验证），新增 trace 失败保留/
  // expect.soft 软断言/分节报告粒度；e2e:pw 内聚 build（验收对象 = dist 产物）。
  // v14.37.3（清理批）：旧节管线编排层（run.mjs/e2e-smoke 壳/e2e-dist）已退役
  // 删除——节函数与 helpers 单源保留（runner 复用），e2e-probe 真机诊断不受影响。
  await step('E2E 冒烟（MOCK 离线）', 'npm run e2e:pw');
}
// v14.24.1（fast 模式）：visual 按变更面跳过——像素基线覆盖 popup/options/
// dashboard，启动冒烟（v14.43.1）覆盖 welcome/sidepanel/hub/freegames；加上主题
// 样式与 manifest。纯后台/内容/工具/测试批次零视觉影响，触发面外（background/
// content/data/tests/docs/scripts）→ skip；全量 gate 不跳（发布触发点整体验证）。
// v14.43.1（复审 P2-4）：触发面补齐 welcome/ sidepanel/ hub/——此前改这三个目录
// 的页面脚本在 fast 模式零验证（不触发 vitest、不在触发面、E2E 仅全量门）。
// v14.43.1：npm run visual 内聚 build，验收对象 = dist（防测到陈旧产物假通过）。
if (fast) {
  const VISUAL_TRIGGERS = [
    'popup/',
    'options/',
    'dashboard/',
    'freegames/',
    'welcome/',
    'sidepanel/',
    'hub/',
    'styles/',
    'icons/',
    'shared/',
    'manifest.json'
  ];
  let files = [];
  try {
    const norm = (s) =>
      s
        .split('\n')
        .map((f) => f.trim().replace(/\\/g, '/'))
        .filter(Boolean);
    files = [
      ...norm(execSync('git diff --name-only HEAD', { cwd: ROOT, encoding: 'utf-8' })),
      ...norm(execSync('git ls-files --others --exclude-standard', { cwd: ROOT, encoding: 'utf-8' }))
    ];
    if (files.length === 0)
      files = norm(execSync('git diff --name-only HEAD~1 HEAD', { cwd: ROOT, encoding: 'utf-8' }));
  } catch {
    files = ['<unknown>']; // git 异常保守跑 visual
  }
  const touches = files.some((f) => VISUAL_TRIGGERS.some((t) => f === t || f.startsWith(t)));
  if (!touches) {
    console.log(
      `\n===== visual（视觉回归）=====\n⏭️ 跳过：变更 ${files.length} 文件均不在视觉触发面（扩展页/样式/主题）`
    );
  } else {
    await step('visual（视觉回归）', 'npm run visual');
  }
} else {
  await step('visual（视觉回归）', 'npm run visual');
}
if (process.argv.includes('--bench')) {
  // v14.7 批次 13：性能基准（可选步骤——性能批次的前后对比入口）
  await step('perf-bench（性能基准）', 'node scripts/perf-bench.mjs');
}
await step('architecture（架构图自动更新）', 'node scripts/generate-architecture.mjs');
// v14.43.1（P0 根治）：发布链——此前本步名为 release-smoke 实跑 package，且
// package 的打包源是仓库根（非 dist），zip 从未被"解压装载"验证过 → v14.39.0
// 坏包（源码树形态，内容管线死）带着全绿门禁发出去。现在：打包（源 = dist，自带
// build）→ release:smoke（zip ≡ dist 逐字节 + 解压实装验收：真实 Chromium 下
// SW 就绪/设置往返/列表好评率徽章 ≥1）。fast 模式同样执行——坏包在"每批提交前"
// 就该被拦，而不是等发布。
// Release chain: package (from dist) → zip ≡ dist → real-browser install smoke.
await step('package（发布打包：源 = dist）', 'npm run package');
await step('release-smoke（zip ≡ dist + 实装验收）', 'npm run release:smoke');

const totalMs = Date.now() - GATE_STARTED_AT;
const totalBudgetId = fast ? 'gateFast' : 'gateFull';
const totalBudget = evaluateStep(totalBudgetId, totalMs);
recordStepCost(fast ? 'fast' : 'full', '整条门禁', totalMs, failedSteps.length > 0 || totalBudget.over ? 1 : 0);
// v14.28.11：开销异常发现（对失败路径也输出——异常与失败常同源）
reportCostAnomalies(
  fast ? 'fast' : 'full',
  currentStepRuns,
  new Set(['vitest（受影响套件，白名单单源触碰自动升级全量）'])
);
console.log(
  `\n⏱️ 整条门禁墙钟: ${totalMs}ms${totalBudget.capMs ? ` / 预算 ${totalBudget.capMs}ms（${totalBudgetId}）` : `（${totalBudgetId} 暂无预算）`}`
);

if (failedSteps.length > 0) {
  console.error(`\n❌ 门禁失败（--continue 汇总）: ${failedSteps.map((f) => `${f.name}（${f.reason}）`).join('、')}`);
  // --continue 结束时对每个失败步骤再打一遍末 25 行摘要（不必回翻滚动缓冲）
  for (const f of failedSteps) printDiagnostics(f.name, f.code, f.ring, f.firstError);
  process.exit(1);
}
if (totalBudget.over) {
  console.error(`\n❌ 墙钟超预算：${totalMs} ms > ${totalBudget.capMs} ms，先排除环境负载再重跑（${totalBudgetId}）`);
  process.exit(1);
}
console.log('\n✅ 全部门禁通过（gate passed）');
