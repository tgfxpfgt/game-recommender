/**
 * 游戏雷达 Game Radar - 受影响测试选择器 / Affected-Test Selector
 *
 * v14.23.0（用户指令 2026-11-10：最小必要收敛——测试规模与变更面成正比）：
 * gate:fast 的测试步。按工作区变更计算最小必要测试集，规则：
 *   1) 版本/文档/样式/图标类变更（manifest/package/README/docs/styles/icons）不触发
 *      vitest（visual/package/lint 等门禁步已覆盖；v14.43.1 起 welcome/ 与 scripts/
 *      不再整目录跳过——见 SKIP_PREFIXES 注释）；
 *   2) 触碰宽爆炸半径单源（FULL_TRIGGERS/FULL_PREFIXES 白名单）→ 升级定向
 *      验证（related + 扫描器套件；测试基建例外仍全量）；相关文件 >15 →
 *      升级全量 npm test（大批次整体验证）；
 *   3) 其余按变更面：unit/integration 走 `vitest related`（静态 import 图）；
 *      sim 走显式路径映射——sim 套件经 __grImport eval 装载 content 模块，
 *      不在静态 import 图上（vitest.config.js v6.0.0 同源原因）；
 *   4) 变更的测试文件自身直跑（related 只覆盖"引用方"，不覆盖文件本身）；
 *   5) 非测试文件（tests/fixtures/*.json 等）经 FIXTURE_MAP 映射到消费套件——
 *      未登记即红；不允许把夹具路径直接交给 vitest（"No test files found" 假绿）。
 * 兜底：git 不可用/异常 → 全量 npm test（保守方向）。
 * Affected-test selection for gate:fast; git failure degrades to full npm test.
 * Run: node scripts/test-changed.mjs [--base <ref>] [--to <ref>] [<file...>]
 *   --base：对指定基线（如 origin/main）校验，默认含工作区变更；配 --to 则为纯提交区间
 *   --to：与 --base 连用，校验已提交区间（base..to），不含工作区（历史批次补验）
 *   <file...>：显式文件清单（自测/复现），跳过 git 变更检测
 */
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// sim 全量（content 根文件/core/tracking 等宽影响面变更时全跑——sim 仅 4 套件，成本可控）
const SIM_ALL = [
  'tests/sim/sim-list.mjs',
  'tests/sim/sim-badges.mjs',
  'tests/sim/sim-detail.mjs',
  'tests/sim/sim-float-menu.mjs'
];

// 宽爆炸半径单源白名单：改动一处波及全项目，触碰即升级全量 vitest
// （settings-sync/test-integrity/契约/词表 golden 等兜底网随之必然运行）
const FULL_TRIGGERS = [
  'background/core/constants.js',
  'background/core/settings.js',
  'background/core/message-contract.js',
  'background/core/mechanisms.js',
  'background/core/rules.js',
  'background/handlers.js',
  'background/service-worker.js',
  'data/data-store.js',
  'data/storage-registry.js',
  'content/tracker.js',
  'content/module-manifest.js',
  'tests/sim/sim-harness.mjs',
  'vitest.config.js'
];
const FULL_PREFIXES = ['shared/', 'tests/helpers/', 'data/'];

// 不触发 vitest 的变更（版本样板/文档/样式/图标——各有专属门禁步覆盖）
// v14.43.1（复审 P2-4）：`welcome/` 与 `scripts/` 移出本表——
//   - welcome.js 是页面脚本（v14.42.10 的 TDZ 正是改它引入的），此前每次 bump
//     触碰它都整体跳过测试，含 welcome.js TDZ 守卫的完整性套件从不因它运行；
//   - scripts/ 下有被单测静态 import 的门禁工具（test-changed/coverage-gate/
//     package/zip），改它们零测试 = 门禁工具自身无回归保护。
// 现由 vitest related 的静态 import 图 + EXTRA_MAP 定向映射覆盖。
const SKIP_PREFIXES = [
  'README.md',
  'docs/',
  'styles/',
  'icons/',
  'manifest.json',
  'package.json',
  'package-lock.json',
  'eslint.config.js',
  'tsconfig',
  '.github/'
];

// sim 显式映射（prefix → 套件；首个命中即生效，宽前缀放后面兜底）
const SIM_MAP = [
  { prefix: 'content/detail/', suites: ['tests/sim/sim-detail.mjs'] },
  { prefix: 'content/list/', suites: ['tests/sim/sim-list.mjs'] },
  { prefix: 'content/core/', suites: SIM_ALL },
  { prefix: 'content/tracking/', suites: SIM_ALL },
  { prefix: 'adapters/', suites: SIM_ALL },
  { prefix: 'content/', suites: SIM_ALL }
];

// 特例映射：不在静态 import 图上的定向回归（userscript 纯函数防漂移门禁）
// v14.43.1：welcome/ 页面脚本 → 完整性套件（含 welcome.js TDZ 行序守卫、页面
// 构建期约束）；XSS 登记白名单 → 其"双向精确相等"校验套件（该套件以 readFileSync
// 读白名单，不在 import 图上——related 永远找不到它）。
const EXTRA_MAP = [
  { prefix: 'userscript/', suites: ['tests/unit/test-userscript-pure.mjs'] },
  { prefix: 'welcome/', suites: ['tests/integration/test-integrity.mjs'] },
  { prefix: 'scripts/xss-interp-allowlist.json', suites: ['tests/integration/test-integrity-security.mjs'] }
];

// v14.28.9（L3 D 类假绿修复）：非测试文件（夹具 JSON）→ 消费它的测试套件。
// 此前把 fixtures 路径直接传给 vitest，vitest 报 "No test files found"，脚本
// 按"空匹配"判绿——夹具改了却没有任何断言跑过。**未登记的非 .mjs 变更直接红**
// （拒绝空匹配通过），映射缺失即要求补这一行。
// Fixture → consumer-suite map; unmapped non-test files under tests/ are a hard fail.
const FIXTURE_MAP = [
  {
    file: 'tests/fixtures/mismatch-samples.json',
    // 直读：test-mismatch-samples；锚点表：test-mismatch-anchors；回放运行器（helpers/mismatch-replay）：test-vocab-pack-gate
    suites: [
      'tests/unit/test-mismatch-samples.mjs',
      'tests/unit/test-mismatch-anchors.mjs',
      'tests/unit/test-vocab-pack-gate.mjs'
    ]
  },
  {
    file: 'tests/fixtures/baseline-firstpage.json',
    // 直读：test-baseline-firstpage；回放运行器（helpers/mismatch-replay）第三源之外的第二源
    suites: ['tests/unit/test-baseline-firstpage.mjs', 'tests/unit/test-vocab-pack-gate.mjs']
  },
  // xd3 只被 test-baseline-firstpage 以双基准形式直读（NOT in helpers/mismatch-replay）
  { file: 'tests/fixtures/baseline-xd3.json', suites: ['tests/unit/test-baseline-firstpage.mjs'] },
  // 仅经 helpers/mismatch-replay 的第三源进入回放池
  { file: 'tests/fixtures/wrong-report-samples.json', suites: ['tests/unit/test-vocab-pack-gate.mjs'] }
];

// 显式文件清单（自测/复现）：`node scripts/test-changed.mjs <file...>`——
// 跳过 git 变更检测，直接用给定文件走同一套选择逻辑（gate 调用不带该参数）。
const explicitFiles = (() => {
  const args = process.argv.slice(2);
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--base' || a === '--to') {
      i++; // 跳过选项值
      continue;
    }
    if (a.startsWith('--')) continue;
    out.push(a.replace(/\\/g, '/'));
  }
  return out;
})();

// v14.31.3（CodeQL indirect-command-line-injection）：execSync 字符串拼接改
// execFileSync 数组参数（不经 shell）；--base/--to 为 CLI 输入，git ref 字符集
// 白名单校验（拒 -- 开头参数注入与 shell 元字符）。
// execFileSync with array args (no shell); CLI-provided refs are charset-validated.
function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf-8' });
}

/** git ref 白名单校验（纯函数，防 -- 参数注入）/ charset-validate a git ref */
function safeRef(ref) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._/~^-]*$/.test(String(ref || ''))) {
    throw new Error(`非法 git ref: ${ref}（仅允许字母数字._/~^-，且不以 - 开头）`);
  }
  return ref;
}

// 变更文件：默认工作区（含暂存+未跟踪）优先，全净时回退校验上一个提交；
// --base <ref>：显式基线（git diff <ref> = 已提交+工作区合并视图，用于批次补验）
function changedFiles() {
  const norm = (s) =>
    s
      .split('\n')
      .map((f) => f.trim().replace(/\\/g, '/'))
      .filter(Boolean);
  if (explicitFiles.length > 0) {
    console.log(`ℹ️ 显式文件清单（自测/复现，${explicitFiles.length} 个）：${explicitFiles.join(', ')}`);
    return [...new Set(explicitFiles)];
  }
  const baseIdx = process.argv.indexOf('--base');
  const base = baseIdx > 0 ? process.argv[baseIdx + 1] : null;
  const toIdx = process.argv.indexOf('--to');
  const to = toIdx > 0 ? process.argv[toIdx + 1] : null;
  let files;
  if (base && to) {
    files = [...norm(git(['diff', '--name-only', safeRef(base), safeRef(to)]))];
    console.log(`ℹ️ 校验提交区间 ${base}..${to}（不含工作区）`);
  } else if (base) {
    files = [...norm(git(['diff', '--name-only', safeRef(base)]))];
    console.log(`ℹ️ 校验基线 ${base}（已提交+工作区合并视图）`);
  } else {
    files = [
      ...norm(git(['diff', '--name-only', 'HEAD'])),
      ...norm(git(['ls-files', '--others', '--exclude-standard']))
    ];
    if (files.length === 0) {
      files = norm(git(['diff', '--name-only', 'HEAD~1', 'HEAD']));
      if (files.length > 0) console.log('ℹ️ 工作区干净，回退校验上一个提交（HEAD~1）');
    }
  }
  return [...new Set(files)];
}

/** 是否 `vitest related` 调用（空集属正常结果）/ is this a `vitest related` run? */
export function isRelatedRun(cmd) {
  return /\bvitest\s+related\b/.test(cmd);
}

/**
 * 变更是否"不触发 vitest"（纯函数，v14.43.1 抽出可测）。
 * / is a change exempt from vitest? (docs / version boilerplate / styles / icons)
 * @param {string} f
 * @returns {boolean}
 */
export function isSkipped(f) {
  return f.endsWith('.md') || SKIP_PREFIXES.some((p) => f === p || f.startsWith(p));
}

/**
 * vitest 结果判定（纯函数，v14.43.1 抽出可测）。
 * v14.43.1（复审 P1）：此前"空匹配按通过"对**所有**调用生效——显式文件清单的
 * 直跑（扫描器套件/变更的测试文件/sim 批次）出现 "No test files found" 同样放行：
 * 清单里一个路径写错、套件被删改名，选择器就零测试退出 0（`npm run test:changed`
 * 此前更是直接指向 `vitest run --changed`，实测 No test files found + exit 0）。
 * 现在只有 related 的空集按通过：改动文件不在任何测试的静态 import 图上属正常，
 * 且扫描器套件另行覆盖；显式清单零命中 = 配置错误，必须红。
 * Classify a vitest exit: only `related` may pass on an empty match; an
 * explicit file list that matches zero test files is a selector bug, not a pass.
 * @param {string} cmd
 * @param {number|null} status
 * @param {string} out
 * @returns {'pass'|'empty-related'|'fail'}
 */
export function verdictOf(cmd, status, out) {
  if (status === 0) return 'pass';
  if (isRelatedRun(cmd) && /no related tests found|no test files found/i.test(out)) return 'empty-related';
  return 'fail';
}

function runVitest(label, cmd) {
  console.log(`\n▶ ${label}\n  ${cmd}`);
  const r = spawnSync(cmd, { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], shell: true });
  const out = String(r.stdout || '') + String(r.stderr || '');
  console.log(out.slice(-6000));
  const verdict = verdictOf(cmd, r.status, out);
  if (verdict === 'empty-related') {
    console.log('✅ related 空匹配按通过处理（改动文件不在任何测试的静态 import 图上）');
    return true;
  }
  if (verdict === 'fail') {
    console.error(`❌ ${label} 失败（exit ${r.status}）`);
    if (!isRelatedRun(cmd) && /no test files found/i.test(out)) {
      console.error('   显式文件清单一个测试文件都没命中（路径写错/套件被删或改名）——不按空匹配放行');
    }
    return false;
  }
  console.log(`✅ ${label} 通过`);
  return true;
}

/**
 * 子进程退出码判定（纯函数，v14.43.1 抽出可测）。
 * 此前 `process.exit(r.status || 0)`：spawnSync 在子进程被信号杀死（OOM / 超时
 * kill / 墙钟看门狗）时 status 为 null、signal 非空，`null || 0` = 0 —— 全量测试
 * **进程崩溃反而判绿**。只有真正的 exit 0 才算通过。
 * Exit code classification: only a real `status === 0` passes; a signal kill
 * (status null) is a failure, never a green.
 * @param {number|null} status
 * @param {string|null} [signal]
 * @returns {number}
 */
export function exitCodeOf(status, signal) {
  if (status === 0) return 0;
  if (status === null || status === undefined) {
    console.error(`❌ 子进程未正常退出（被信号杀死：${signal || '未知'}）——不按退出 0 放行`);
    return 1;
  }
  return status;
}

function runFull(reason) {
  console.log(`\n⬆️ 升级全量 vitest：${reason}`);
  const r = spawnSync('npm test', { cwd: ROOT, stdio: 'inherit', shell: true });
  process.exit(exitCodeOf(r.status, r.signal));
}

// v14.24.1（token/时间收敛）：白名单单源升级改**定向集**——不再全量 npm test
//（87 文件 100-270s），改 ① vitest related（静态 import 图上的全部引用方，
// 精确覆盖"改了谁影响谁"）+ ② 扫描器套件（覆盖 import 图之外的消费者：
// action 字面量/设置键/存储键——契约/设置同步/完整性扫描）。覆盖面论证：
// background 单源不被 sim 装载（sim 用 presets mock 后台），related+扫描器
// 即完整闭环；>15 文件大批次仍走全量（整体验证语义）。
// v14.24.1: whitelist escalation now runs `vitest related` + scanner suites
// (contract consumers off the import graph) instead of the full run.
const SCANNER_SUITES = [
  'tests/unit/test-contract.mjs', // 消息契约规则
  'tests/unit/test-settings-sync.mjs', // 设置键全链同步
  'tests/unit/test-reset-defaults.mjs', // 设置键恢复默认映射
  // v14.43.1：以下两条原写 tests/unit/（文件实际在 tests/integration/）——vitest 把
  // 位置参数当过滤器，不存在的路径静默零命中，定向验证长期只跑了 5/7 套件
  //（action 消费链路/检索管线从未运行）。现由 missingSuites() 自检 + 单测钉死。
  'tests/integration/test-handlers.mjs', // action 消费链路
  'tests/integration/test-orchestrator.mjs', // 检索管线
  'tests/integration/test-integrity.mjs', // 静态完整性扫描
  'tests/integration/test-integrity-security.mjs'
];

/**
 * 模块内全部显式套件路径（去重）——自检用：路径必须真实存在且在 vitest include 内。
 * All explicit suite paths named in this selector (single list for self-checks).
 * @returns {string[]}
 */
export function explicitSuites() {
  return [
    ...new Set([
      ...SCANNER_SUITES,
      ...EXTRA_MAP.flatMap((m) => m.suites),
      ...SIM_MAP.flatMap((m) => m.suites),
      ...FIXTURE_MAP.flatMap((m) => m.suites)
    ])
  ];
}

/** 不存在的显式套件路径（非空 = 选择器配置错误，必须红）/ explicit paths that don't exist */
export function missingSuites() {
  return explicitSuites().filter((f) => !existsSync(path.join(ROOT, f)));
}

/**
 * 白名单定向验证（related + 扫描器套件）。
 * v14.43.1（复审 P2-4）：此前末尾 `process.exit(ok ? 0 : 1)` 直接结束——同批的
 * 其余变更面（被修改的测试文件自身、import 图之外的页面层、sim 映射）全部不再
 * 执行：改了一个白名单单源 + 一个无关的失败测试，门禁照样绿。现返回结果，由
 * 主流程累积后继续跑其余变更面。
 * Runs related + scanner suites for whitelist hits and returns the verdict;
 * the caller accumulates it with the rest of the batch.
 * @param {string[]} triggerFiles
 * @param {string} reason
 * @returns {Promise<boolean>}
 */
async function runTargeted(triggerFiles, reason) {
  console.log(`\n⬆️ 升级定向验证（related + 扫描器）：${reason}`);
  let ok = true;
  const quoted = triggerFiles.map((f) => `"${f}"`).join(' ');
  ok = runVitest('vitest related（白名单文件静态引用方）', `npx vitest related ${quoted} --run`) && ok;
  const scannerList = SCANNER_SUITES.map((f) => `"${f}"`).join(' ');
  ok = runVitest('vitest 扫描器套件（import 图外消费者）', `npx vitest run ${scannerList}`) && ok;
  return ok;
}

// ---- 主流程 / Main ----
// v14.43.1：isMain 守卫——被 import（单测取纯函数 verdictOf）时不执行主流程
//（同 coverage-gate / package-smoke 模式）。此前模块一加载即跑 git 检测与
// vitest，判定逻辑不可单测。
// CLI guard: importing this module (for its pure helpers) has no side effects.
const isMain = Boolean(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href);

async function main() {
  // v14.43.1：显式套件路径自检先于一切——路径写错 = vitest 过滤器静默零命中 = 假绿
  const missing = missingSuites();
  if (missing.length > 0) {
    console.error('\n❌ test-changed 的显式套件路径不存在（过滤器会静默零命中）：');
    for (const f of missing) console.error(`  - ${f}`);
    console.error('  修法：核对 scripts/test-changed.mjs 的 SCANNER_SUITES / EXTRA_MAP / SIM_MAP / FIXTURE_MAP');
    process.exit(1);
  }

  let files;
  try {
    files = changedFiles();
  } catch (e) {
    console.error('⚠️ git 变更检测失败，保守回退全量：', String(e).slice(0, 200));
    runFull('git 检测异常（保守兜底）');
  }

  const relevant = files.filter((f) => !isSkipped(f));
  // v14.43.1：显式清单模式下"路径不存在"= 拼写错误（不是删除）——删除的豁免只给
  // git 报告的变更（diff 里的 D 状态文件确实曾存在）。
  if (explicitFiles.length > 0) {
    const ghost = files.filter((f) => !existsSync(path.join(ROOT, f)));
    if (ghost.length > 0) {
      console.error(`\n❌ 显式文件清单含不存在的路径（拼写错误 = 选择器静默零覆盖）：${ghost.join(', ')}`);
      process.exit(1);
    }
  }
  if (relevant.length === 0) {
    console.log(`✅ 变更 ${files.length} 个文件均不触发 vitest（版本/文档/样式/工具类），跳过测试步`);
    process.exit(0);
  }

  // 白名单 → 定向升级（related + 扫描器）；大批次 → 全量（test-settings-sync/
  // test-integrity 等兜底网随扫描器套件必然运行）
  // v14.43.1（复审 P2-4）：ok 全流程累积——定向验证不再直接 exit，同批其余变更面
  // 继续按下文分类执行，末尾统一判定。
  let ok = true;
  const whitelistHits = relevant.filter((f) => FULL_TRIGGERS.includes(f) || FULL_PREFIXES.some((p) => f.startsWith(p)));
  if (whitelistHits.length > 0) {
    // 测试基建本身（影响所有套件的运行方式）仍全量——related 对配置/装载器无引用边
    const infraHit = whitelistHits.find(
      (f) => ['vitest.config.js', 'tests/sim/sim-harness.mjs'].includes(f) || f.startsWith('tests/helpers/')
    );
    if (infraHit) {
      runFull(`触碰测试基建：${infraHit}`);
    }
    ok = await runTargeted(whitelistHits, `触碰宽爆炸半径单源：${whitelistHits.join(', ')}`);
    if (!ok) console.error('\n❌ 白名单定向验证失败——其余变更面继续执行，末尾汇总退出码');
  }
  if (relevant.length > 15) runFull(`相关文件 ${relevant.length} 个（大批次整体验证）`);

  // 变更面分类：related 集（静态图）+ sim 映射 + 变更测试文件直跑 + 夹具映射
  const related = [];
  const directUnit = []; // 变更的 unit/integration 套件自身 + userscript 特例映射 + 夹具消费方
  const simSet = new Set();
  const unmappedFixtures = []; // 非 .mjs 测试资产但无消费方映射（必须红，不许假绿）
  for (const f of relevant) {
    if (f.startsWith('tests/sim/')) {
      if (existsSync(path.join(ROOT, f))) simSet.add(f); // 已删除的 sim 套件不进批次
      continue;
    }
    if (f.startsWith('tests/')) {
      if (f.endsWith('.mjs')) {
        // 只把真实测试文件交给 vitest；已删除的不进直跑清单（v14.43.1：过滤器命中
        // 不存在的文件 = "No test files found"，删除不是套件失败——空匹配已不再放行）
        if (existsSync(path.join(ROOT, f))) directUnit.push(f);
        else console.log(`ℹ️ 测试文件已删除，不进直跑清单：${f}`);
        continue;
      }
      // v15 阶段 3：视觉基线 png = gate visual 步骤的**产物**（版本号漂移/样式重钉
      // 由该步骤本轮运行并重钉），非 vitest 夹具——passthrough 免映射（其断言
      // 就是产出它的 visual 对比本身，触发面含 styles 时必然已运行）。
      if (f.startsWith('tests/visual/baseline/')) continue;
      const mapped = FIXTURE_MAP.find((m) => m.file === f);
      if (mapped) mapped.suites.forEach((s) => directUnit.push(s));
      else unmappedFixtures.push(f);
      continue;
    }
    // 白名单文件的静态引用方已由上方定向阶段的 related 覆盖——主阶段不再重复
    //（同一查询跑两遍 = 纯墙钟浪费）；EXTRA/SIM 映射对其仍然生效（见下方两循环）。
    if (!whitelistHits.includes(f) && existsSync(path.join(ROOT, f))) related.push(f); // 已删除文件不进 related
    for (const m of EXTRA_MAP) {
      if (f.startsWith(m.prefix)) directUnit.push(...m.suites);
    }
    for (const m of SIM_MAP) {
      if (f.startsWith(m.prefix)) {
        m.suites.forEach((s) => simSet.add(s));
        break;
      }
    }
  }

  if (unmappedFixtures.length > 0) {
    console.error('\n❌ 非测试文件变更缺少"消费套件"映射（拒绝空匹配通过，夹具改了必须有断言跑）：');
    for (const f of unmappedFixtures) console.error(`  - ${f}`);
    console.error(
      '  修法：在 scripts/test-changed.mjs 的 FIXTURE_MAP 补一行 { file, suites:[消费它的 tests/**/*.mjs] }'
    );
    process.exit(1);
  }

  console.log(
    `📦 变更 ${files.length} 文件（相关 ${relevant.length}）→ related ${related.length} 源文件 / 直跑 ${directUnit.length} 套件 / sim ${simSet.size} 套件`
  );
  const onlyStyles = related.length === 0 && directUnit.length === 0 && simSet.size === 0;
  if (onlyStyles) {
    // "空匹配通过"只允许出现在**变更根本没碰测试面**的批次（docs/scripts/页面层）；
    // 测试文件或夹具变更映射后仍为空 = 选择器漏配，必须红。
    // v14.37.0：visual 基线 png 与上方分类 passthrough 同口径排除——它们是 gate
    // visual 步骤的产物（版本号重钉该步骤本轮已运行），非测试资产。
    // v14.43.1：已删除的测试文件不算"测试面"（删除不是套件失败，见上方分类）。
    const testSide = relevant.filter(
      (f) => f.startsWith('tests/') && !f.startsWith('tests/visual/baseline/') && existsSync(path.join(ROOT, f))
    );
    if (testSide.length > 0) {
      console.error(`\n❌ 变更含测试面但未匹配到可运行套件（选择器漏配）：${testSide.join(', ')}`);
      process.exit(1);
    }
    console.log('✅ 无受影响测试（变更不触发 vitest：页面层/样式/已删除的测试文件），跳过');
    process.exit(ok ? 0 : 1); // v14.43.1：白名单定向验证的结果不因"其余无测试"而丢失
  }

  // B8 两阶段纪律：unit/integration 先行，sim 独立新进程批次收尾
  //（pool 级 isolate:true 强制每文件新进程，unit 与 integration 同批安全）
  // v14.29.0（整批门禁恒红根治）：related 阶段显式排除 sim 套件——sim-list
  // 等静态 import 了 content 模块，`vitest related` 会把它们卷进 unit/
  // integration 同进程（AGENTS B8 明载跨文件同进程连跑推送丢失 20-50%；
  // 本次升级面 9 套件连跑 sim-list 节 2/2b/12 五连恒红实证）。sim 套件由
  // SIM_MAP 显式映射进下方独立 fresh 进程批次——不丢覆盖，只归位纪律。
  // Related phase excludes sim suites (they run isolated in the sim phase
  // below) — restores the designed B8 two-phase discipline.
  // v14.43.1：三阶段全部累积（`&& ok`），不再以前一阶段的成败短路后一阶段——
  // 白名单定向验证失败时其余变更面照常执行，一次给全貌，末尾统一退出码。
  if (related.length > 0) {
    const quoted = related.map((f) => `"${f}"`).join(' ');
    ok =
      runVitest(
        'vitest related（静态 import 图受影响套件，sim 归独立批次）',
        `npx vitest related ${quoted} --run --exclude "tests/sim/**"`
      ) && ok;
  }
  if (directUnit.length > 0) {
    const quoted = [...new Set(directUnit)].map((f) => `"${f}"`).join(' ');
    ok = runVitest('vitest 直跑（变更的测试套件 + 特例映射）', `npx vitest run ${quoted}`) && ok;
  }
  if (simSet.size > 0) {
    const quoted = [...simSet].map((f) => `"${f}"`).join(' ');
    ok = runVitest('vitest sim（fresh 进程批次）', `npx vitest run ${quoted}`) && ok;
  }
  process.exit(ok ? 0 : 1);
}

if (isMain) {
  main().catch((e) => {
    console.error('❌ test-changed 异常：', e);
    process.exit(1);
  });
}
