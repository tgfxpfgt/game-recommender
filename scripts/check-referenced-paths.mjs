/**
 * 游戏雷达 Game Radar - 引用路径存在性门禁 / Referenced Path Gate
 *
 * v14.26.0（优化方案 P1-5）：扫描 `package.json` scripts 里 `node scripts/*.mjs`、
 * 文档（AGENTS.md / CONTRIBUTING.md / docs/playbooks.md）与 welcome/changelog.js
 * 中出现的仓库路径，逐个 `fs.existsSync`——断链会让 AI 助手/新人按文档读到空
 * 文件后回退探索式读码（2026-11-10 审查实际发生过：AGENTS.md 指向未入库的
 * docs/playbooks.md）。
 *
 * 用法 / Usage:
 *   node scripts/check-referenced-paths.mjs
 *
 * 只认"从仓库根可直接定位"的路径：以已知顶层目录开头 + 已知扩展名。
 * 局部相对写法（如 `core/metrics.js`）与占位示例不在此校验范围。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 扫描目标：入口脚本 + 常被 AI/新人当导航图的文档
const TARGETS = ['package.json', 'AGENTS.md', 'CONTRIBUTING.md', 'docs/playbooks.md', 'welcome/changelog.js'];

const TOP_DIRS = [
  'background',
  'content',
  'shared',
  'data',
  'docs',
  'popup',
  'options',
  'dashboard',
  'hub',
  'freegames',
  'tests',
  'scripts',
  'userscript',
  'welcome',
  'styles',
  'icons',
  'lib'
];
const ROOT_FILES = ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'PRIVACY.md', 'STORE.md', 'CHANGELOG.md', 'LICENSE'];

const EXT = '(?:js|mjs|json|md|sh|html|css|png|svg)';
// 顶层目录 + 路径 + 扩展名（排除 npm 包名/URL 片段：前置字符不能是 / 或字母数字）
// 扩展名后加 (?![\w]) 边界——否则 `.json` 会被 `.js` 前缀匹配截断成假路径
const PATH_RE = new RegExp(`(?<![\\w/.-])((?:${TOP_DIRS.join('|')})/[A-Za-z0-9_./-]+\\.${EXT})(?![\\w])`, 'g');
const ROOT_FILE_RE = new RegExp(`(?<![\\w/.-])(${ROOT_FILES.map((f) => f.replace('.', '\\.')).join('|')})`, 'g');

// 有意不存在的引用（占位示例 / 计划中的文件）——每条必须写明理由
// v14.37.3：welcome/changelog.js 为**历史日志文本**（v6.x~v14.33 条目叙述当年
// 文件路径，非活引用）——旧 E2E 编排层退役删除后其历史提及按叙述豁免。
const ALLOWLIST = new Map([
  ['tests/e2e/run.mjs', 'welcome/changelog.js 历史日志叙述（旧编排层 v14.37.3 退役）'],
  ['tests/e2e-smoke.mjs', 'welcome/changelog.js 历史日志叙述（旧编排层 v14.37.3 退役）'],
  ['scripts/e2e-dist.mjs', 'welcome/changelog.js 历史日志叙述（旧入口 v14.36.0 切换后退役）'],
  [
    'tests/fixtures/list-page.html',
    'CONTRIBUTING.md 说明性引用——tests/fixtures 为 .gitignore 有意排除的本地生成夹具（clean-artifacts 清理目标，e2e 流程本地生成），干净检出按设计不存在'
  ],
  [
    'scripts/release.mjs',
    '文档保留的"已删除"说明（v14.43.3 删除落后于现行流程的半自动发版脚本，防重新引入）——历史叙述，非活引用'
  ]
]);

// 构建生成物：登记表单源见 scripts/generated-artifacts.mjs（check:modules 共用）。
// 干净检出（CI）按设计不存在，但**必须**能在生成脚本里找到产出痕迹，否则豁免
// 会随脚本改动悄悄腐烂——v14.43.0 前此门禁只在有 dist 的开发者工作区通过
// （本机 build 过 → 文件在），push 到 CI 干净检出即判红（v14.43.1 后补）。
export { GENERATED_ARTIFACTS } from './generated-artifacts.mjs';
import { GENERATED_ARTIFACTS } from './generated-artifacts.mjs';

const ROOT_DIR = ROOT;

/**
 * 缺失引用的三态判定（导出供单测；不依赖工作区是否 build 过）。
 * @param {string} ref 仓库根相对路径
 * @param {(rel: string) => string} [readFile] 读取器，默认读仓库内文件
 * @returns {{ verdict: 'missing' | 'generated' | 'stale-generator', reason?: string }}
 */
export function classifyMissingRef(ref, readFile = (rel) => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf-8')) {
  const gen = GENERATED_ARTIFACTS.get(ref);
  if (!gen) return { verdict: 'missing' };
  let source;
  try {
    source = readFile(gen.generator);
  } catch {
    return { verdict: 'stale-generator', reason: `${gen.generator} 不可读（生成物豁免失效）` };
  }
  const basename = ref.split('/').pop();
  if (!source.includes(basename)) {
    return { verdict: 'stale-generator', reason: `${gen.generator} 已不再产出 ${ref}（豁免过期）` };
  }
  return { verdict: 'generated', reason: gen.reason };
}

export function main() {
  const problems = [];
  const seen = new Set();

  for (const rel of TARGETS) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      // 扫描目标本身缺失也是问题（文档被删/改名后门禁应提醒维护本脚本）
      problems.push(`${rel}（扫描目标不存在，请更新 scripts/check-referenced-paths.mjs 的 TARGETS）`);
      continue;
    }
    const text = fs.readFileSync(abs, 'utf-8');
    for (const re of [PATH_RE, ROOT_FILE_RE]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        const ref = m[1].replace(/[.,;:]+$/, '');
        const key = `${rel} → ${ref}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (ALLOWLIST.has(ref)) continue;
        if (fs.existsSync(path.join(ROOT, ref))) continue;
        const verdict = classifyMissingRef(ref);
        if (verdict.verdict === 'generated') continue;
        if (verdict.verdict === 'stale-generator') {
          problems.push(`${key}（生成物豁免过期：${verdict.reason}）`);
          continue;
        }
        problems.push(key);
      }
    }
  }

  console.log(`[check:refs] 扫描 ${TARGETS.length} 个文件，引用 ${seen.size} 条`);

  if (problems.length === 0) {
    console.log('✅ 所有引用路径均存在');
    return 0;
  }

  console.error('❌ 引用路径不存在（文档断链 / 脚本指向缺失文件）:');
  for (const p of problems) console.error('   ' + p);
  console.error('   → 若为有意保留的占位示例，加入本脚本 ALLOWLIST 并写明理由。');
  return 1;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) process.exit(main());
