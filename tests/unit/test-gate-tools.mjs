import { test, expect, describe, vi, afterAll } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：门禁工具自身（v14.43.1 复审 F2）
 *
 * 此前 scripts/test-changed.mjs 与 scripts/coverage-gate.mjs 零测试覆盖，两处
 * "假绿"存活至今：
 *   ① vitest 空匹配一律按通过——显式清单路径写错/套件改名后零测试退出 0；
 *   ② 覆盖率门禁的"无 origin/main 回退 HEAD~1"注释承诺不可达（探测命令一失败
 *      即致命退出），且异常分支返回空集（= 放行无测试的新增文件）。
 * 覆盖：verdictOf 三态判定、选择器显式套件路径完整性（存在 + 在 vitest include
 * 内）、import 零副作用（isMain 守卫）、覆盖率基线回退可达与 fail-closed。
 * Covers the gate tools themselves: verdict classification, selector path
 * integrity, side-effect-free import, and baseline fallback / fail-closed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vitestConfig from '../../vitest.config.js';
import { fileURLToPath } from 'node:url';
import {
  verdictOf,
  isRelatedRun,
  explicitSuites,
  missingSuites,
  exitCodeOf,
  isSkipped
} from '../../scripts/test-changed.mjs';
import { computeNewFiles } from '../../scripts/coverage-gate.mjs';
import { classifyMissingRef } from '../../scripts/check-referenced-paths.mjs';
import { GENERATED_ARTIFACTS } from '../../scripts/generated-artifacts.mjs';
import { buildIndex } from '../../scripts/gen-module-index.mjs';
import { JOURNAL_DIR, beginMutation, endMutation, recoverIfStranded } from '../../scripts/mutation-journal.mjs';
import { bootSmokeVerdict } from '../helpers/boot-smoke.mjs';

const tmpDirs = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const SELECTOR_SRC = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/test-changed.mjs'),
  'utf-8'
);

describe('全量升级退出码 / exitCodeOf（复审 P2-4）', () => {
  test('真实 exit 0 才通过；非零退出码原样返回', () => {
    expect(exitCodeOf(0, null)).toBe(0);
    expect(exitCodeOf(3, null)).toBe(3);
  });

  test('子进程被信号杀死（status null）→ 1：`status || 0` 曾把测试进程崩溃判成绿', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(exitCodeOf(null, 'SIGTERM')).toBe(1);
      expect(exitCodeOf(null, null)).toBe(1);
      expect(errSpy).toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });

  test('runFull 的调用点走 exitCodeOf（防回退成 `r.status || 0`；注释里引用旧写法不算）', () => {
    const code = SELECTOR_SRC.split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .join('\n');
    expect(code).toMatch(/process\.exit\(exitCodeOf\(r\.status, r\.signal\)\)/);
    expect(code).not.toMatch(/process\.exit\(r\.status \|\| 0\)/);
  });
});

describe('跳过前缀与定向映射 / skip prefixes (复审 P2-4)', () => {
  test('版本/文档/样式/图标类不触发 vitest', () => {
    for (const f of [
      'manifest.json',
      'package.json',
      'package-lock.json',
      'docs/x.md',
      'styles/a.css',
      'icons/x.png',
      'README.md',
      'CHANGELOG.md',
      '.github/workflows/ci.yml'
    ]) {
      expect(isSkipped(f), f).toBe(true);
    }
  });

  test('welcome/ 与 scripts/ 不再整目录跳过（welcome.js TDZ、门禁工具自身改动必须有测试跑）', () => {
    expect(isSkipped('welcome/welcome.js')).toBe(false);
    expect(isSkipped('welcome/changelog.js')).toBe(false);
    expect(isSkipped('scripts/test-changed.mjs')).toBe(false);
    expect(isSkipped('scripts/coverage-gate.mjs')).toBe(false);
  });

  test('welcome/ 页面脚本 → 完整性套件；XSS 登记白名单 → 双向相等校验套件', () => {
    const suites = explicitSuites();
    expect(suites).toContain('tests/integration/test-integrity.mjs');
    expect(suites).toContain('tests/integration/test-integrity-security.mjs');
    expect(SELECTOR_SRC).toMatch(/prefix: 'welcome\/', suites: \['tests\/integration\/test-integrity\.mjs'\]/);
    expect(SELECTOR_SRC).toMatch(/prefix: 'scripts\/xss-interp-allowlist\.json', suites: \[/);
  });
});

describe('白名单定向验证的执行方式 / targeted-run accumulation (复审 P2-4)', () => {
  test('runTargeted 返回结果而不直接 exit（否则同批其余变更面被跳过）', () => {
    const fn = SELECTOR_SRC.match(/async function runTargeted[\s\S]*?\n}\n/);
    expect(fn, 'runTargeted 函数体未找到').not.toBeNull();
    expect(fn[0]).not.toContain('process.exit(');
    expect(fn[0]).toMatch(/return ok;/);
  });

  test('主流程三阶段均累积（`&& ok`），不以前一阶段成败短路后一阶段', () => {
    expect(SELECTOR_SRC).not.toMatch(/if \(ok && directUnit\.length/);
    expect(SELECTOR_SRC).not.toMatch(/if \(ok && simSet\.size/);
    const mainSrc = SELECTOR_SRC.slice(
      SELECTOR_SRC.indexOf('async function main()'),
      SELECTOR_SRC.indexOf('if (isMain)')
    );
    const phases = mainSrc.match(/&& ok;/g) || [];
    expect(phases.length).toBe(3);
  });
});

describe('vitest 结果判定 / verdictOf', () => {
  test('退出码 0 → pass', () => {
    expect(verdictOf('npx vitest run "tests/unit/a.mjs"', 0, '')).toBe('pass');
  });

  test('related 空匹配 → empty-related（改动不在任何测试的静态 import 图上属正常）', () => {
    expect(isRelatedRun('npx vitest related "background/x.js" --run')).toBe(true);
    expect(verdictOf('npx vitest related "background/x.js" --run', 1, 'No related tests found')).toBe('empty-related');
    expect(
      verdictOf(
        'npx vitest related "background/x.js" --run --exclude "tests/sim/**"',
        1,
        'No test files found, exiting with code 1'
      )
    ).toBe('empty-related');
  });

  test('显式清单零命中 → fail（路径写错/套件被删改名不许按空匹配放行）', () => {
    expect(isRelatedRun('npx vitest run "tests/unit/nope.mjs"')).toBe(false);
    expect(verdictOf('npx vitest run "tests/unit/nope.mjs"', 1, 'No test files found, exiting with code 1')).toBe(
      'fail'
    );
  });

  test('related 有失败用例 → fail（真实失败不是空匹配）', () => {
    expect(verdictOf('npx vitest related "background/x.js" --run', 1, ' FAIL tests/unit/a.mjs > 断言失败')).toBe(
      'fail'
    );
    expect(verdictOf('npx vitest related "background/x.js" --run', 1, 'Error: Cannot find module')).toBe('fail');
  });

  test('信号终止（status null）→ fail', () => {
    expect(verdictOf('npx vitest run "tests/unit/a.mjs"', null, 'Killed')).toBe('fail');
  });
});

describe('选择器显式套件路径完整性 / selector path integrity', () => {
  test('全部显式套件路径真实存在（vitest 过滤器对不存在路径静默零命中）', () => {
    expect(missingSuites()).toEqual([]);
  });

  test('全部显式套件路径都在 vitest include 清单内（不在 include = 同样零命中）', () => {
    const include = vitestConfig.test.include;
    expect(Array.isArray(include)).toBe(true);
    const stray = explicitSuites().filter((f) => !include.includes(f));
    expect(stray).toEqual([]);
  });

  test('扫描器集含 action 消费链路与检索管线（v14.43.1 回归：原写成 tests/unit/ 不存在的路径）', () => {
    const all = explicitSuites();
    expect(all).toContain('tests/integration/test-handlers.mjs');
    expect(all).toContain('tests/integration/test-orchestrator.mjs');
    expect(
      all.filter((f) => f.startsWith('tests/unit/test-handlers') || f.startsWith('tests/unit/test-orchestrator'))
    ).toEqual([]);
  });
});

describe('启动冒烟判定 / bootSmokeVerdict（复审 P2-4）', () => {
  test('零异常 + 就绪 → 通过', () => {
    expect(bootSmokeVerdict([], true, 8000)).toEqual({ ok: true, detail: '' });
  });

  test('启动期未捕获异常 → 失败，首条异常作为线索（像素不变也可能崩）', () => {
    const v = bootSmokeVerdict(['ReferenceError: cannot access x before initialization'], true);
    expect(v.ok).toBe(false);
    expect(v.detail).toMatch(/ReferenceError/);
  });

  test('容器未就绪 → 失败，文案带等待上限', () => {
    const v = bootSmokeVerdict([], false, 8000);
    expect(v.ok).toBe(false);
    expect(v.detail).toMatch(/8000ms/);
  });

  test('异常优先于未就绪；非数组 errors 按空处理', () => {
    expect(bootSmokeVerdict(null, true).ok).toBe(true);
    expect(bootSmokeVerdict(['boom'], false).detail).toBe('boom');
  });
});

describe('引用路径门禁 / check:refs 生成物豁免（v14.43.2）', () => {
  // 事故：CONTRIBUTING.md 引用构建生成物 shared/preact-globals.js，本机 build 过
  // 所以文件存在（门禁绿），CI 干净检出不存在 → 红。豁免必须绑生成脚本当证据。
  test('未知路径 → missing（仍按断链处理）', () => {
    expect(classifyMissingRef('shared/definitely-absent.js', () => '')).toEqual({ verdict: 'missing' });
  });

  test('构建生成物：生成脚本确实提到该文件 → generated（干净检出按设计不存在）', () => {
    const v = classifyMissingRef('shared/preact-globals.js');
    expect(v.verdict).toBe('generated');
    expect(v.reason).toMatch(/build\.mjs|esbuild/);
  });

  test('生成脚本已不再产出该文件 → stale-generator（豁免随脚本腐烂要报出来）', () => {
    const v = classifyMissingRef('shared/preact-globals.js', () => 'console.log("build without it")');
    expect(v.verdict).toBe('stale-generator');
    expect(v.reason).toMatch(/不再产出/);
  });

  test('生成脚本不可读 → stale-generator（不静默放行）', () => {
    const v = classifyMissingRef('shared/preact-globals.js', () => {
      throw new Error('ENOENT');
    });
    expect(v.verdict).toBe('stale-generator');
    expect(v.reason).toMatch(/不可读/);
  });
});

describe('模块索引生成物豁免 / check:modules 干净检出一致（v14.43.2 续）', () => {
  // 事故：gen-module-index 扫 shared/ 时把 npm run build 的产物也算作模块——
  // 本机 build 过 190，CI 干净检出 189，INDEX.md 随环境漂移。
  test('索引文本不含任何登记生成物的行', () => {
    const { text } = buildIndex();
    for (const rel of GENERATED_ARTIFACTS.keys()) {
      expect(text).not.toContain(`\`${rel}\``);
    }
  });

  test('声明模块数 = 表格实际行数（防生成器计数与行数脱钩）', () => {
    const { text, modules } = buildIndex();
    const modulePart = text.split('## 豁免登记')[0]; // 豁免表也是两列 `| \`file\` |`，必须切掉
    const rows = modulePart.split('\n').filter((l) => /^\| `[^`]+` \|/.test(l)).length;
    expect(modules).toBe(rows);
  });

  test('生成物登记必须带 generator + reason（裸登记视为腐烂）', () => {
    for (const [rel, meta] of GENERATED_ARTIFACTS) {
      expect(meta.generator, rel).toMatch(/^scripts\/.+\.mjs$/);
      expect(meta.reason, rel).toBeTruthy();
    }
  });
});

describe('变异回放日志与硬杀自愈 / mutation journal & self-heal（v14.43.3）', () => {
  // 事故：门禁进程被工具超时硬杀，mutation-check 的 finally / SIGINT 都不执行，
  // background/handlers/image-fetch.js 留下一条未还原的变异，下一次门禁在 lint 处红。
  const ORIGINAL = 'export function f() {\n  return 1;\n}\n';
  const MUTATED = 'export function f() {\n  return 0;\n}\n';

  /** 临时仓库：root/src/a.js = 原文 */
  function makeRoot() {
    const root = mkdtempSync(path.join(os.tmpdir(), 'gr-mutjournal-'));
    tmpDirs.push(root);
    mkdirSync(path.join(root, 'src'));
    writeFileSync(path.join(root, 'src/a.js'), ORIGINAL, 'utf-8');
    return root;
  }
  const journalOf = (root) => path.join(root, JOURNAL_DIR, 'journal.json');
  const begin = (root) => beginMutation(root, { id: 't-1', file: 'src/a.js', original: ORIGINAL, check: 'npx vitest' });

  test('无日志 → 返回 null 且不创建日志目录（正常路径零副作用）', () => {
    const root = makeRoot();
    expect(recoverIfStranded(root)).toBeNull();
    expect(existsSync(journalOf(root))).toBe(false);
  });

  test('begin 落盘"备份 + 日志"，end 整体清除', () => {
    const root = makeRoot();
    const entry = begin(root);
    expect(entry.sha1).toMatch(/^[0-9a-f]{40}$/);
    expect(existsSync(journalOf(root))).toBe(true);
    expect(readFileSync(path.join(root, JOURNAL_DIR, 'original.txt'), 'utf-8')).toBe(ORIGINAL);
    endMutation(root);
    expect(existsSync(path.join(root, JOURNAL_DIR))).toBe(false);
  });

  test('硬杀残留（文件停在变异内容）→ 用备份还原并清日志（restored）', () => {
    const root = makeRoot();
    begin(root);
    writeFileSync(path.join(root, 'src/a.js'), MUTATED, 'utf-8'); // finally 未执行的现场
    const r = recoverIfStranded(root);
    expect(r.verdict).toBe('restored');
    expect(r.entry.id).toBe('t-1');
    expect(readFileSync(path.join(root, 'src/a.js'), 'utf-8')).toBe(ORIGINAL);
    expect(existsSync(journalOf(root))).toBe(false);
  });

  test('文件已是原文、仅日志残留 → 只清日志（clean，不改写文件）', () => {
    const root = makeRoot();
    begin(root);
    let writes = 0;
    const r = recoverIfStranded(root, undefined, () => {
      writes += 1;
    });
    expect(r.verdict).toBe('clean');
    expect(writes).toBe(0);
    expect(existsSync(journalOf(root))).toBe(false);
  });

  test('备份损坏 → 不猜：判 unrecoverable、保持现场并保留日志（供人工核对）', () => {
    const root = makeRoot();
    begin(root);
    writeFileSync(path.join(root, 'src/a.js'), MUTATED, 'utf-8');
    writeFileSync(path.join(root, JOURNAL_DIR, 'original.txt'), 'broken backup', 'utf-8');
    const r = recoverIfStranded(root);
    expect(r.verdict).toBe('unrecoverable');
    expect(readFileSync(path.join(root, 'src/a.js'), 'utf-8')).toBe(MUTATED);
    expect(existsSync(journalOf(root))).toBe(true);
  });

  test('日志本身损坏 → corrupt（不清现场）', () => {
    const root = makeRoot();
    mkdirSync(path.join(root, JOURNAL_DIR), { recursive: true });
    writeFileSync(journalOf(root), '{not json', 'utf-8');
    expect(recoverIfStranded(root).verdict).toBe('corrupt');
    expect(existsSync(journalOf(root))).toBe(true);
  });
});

describe('import 零副作用 / side-effect-free import', () => {
  test('两个脚本被 import 时不执行主流程（isMain 守卫——否则本用例根本跑不到这里）', () => {
    expect(typeof verdictOf).toBe('function');
    expect(typeof computeNewFiles).toBe('function');
  });
});

describe('覆盖率基线 / coverage baseline (computeNewFiles)', () => {
  const gitOk = spawnSync('git', ['--version'], { encoding: 'utf-8' }).status === 0;
  if (!gitOk) console.warn('⚠️ PATH 无 git：覆盖率基线用例跳过（CI 恒有 git）');

  /** 临时仓库：c1 = background/a.js，c2 = background/b.js（分支 main，无远程） */
  function makeRepo({ commits = 2 } = {}) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'gr-covgate-'));
    tmpDirs.push(dir);
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.t', '-c', 'commit.gpgsign=false', ...args], {
        cwd: dir,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe']
      });
    git('init', '-b', 'main');
    const commit = (file) => {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), 'export const x = 1;\n');
      git('add', '-A');
      git('commit', '-m', `add ${file}`);
      return git('rev-parse', 'HEAD').trim();
    };
    const c1 = commit('background/a.js');
    const c2 = commits >= 2 ? commit('background/b.js') : null;
    return { dir, git, c1, c2 };
  }

  test.skipIf(!gitOk)('无 origin/main → 回退 HEAD~1..HEAD 可达（不崩溃，仍报出上一提交新增的文件）', () => {
    const { dir } = makeRepo();
    expect(computeNewFiles(dir)).toEqual(['background/b.js']);
  });

  test.skipIf(!gitOk)('有 origin/main → merge-base..HEAD', () => {
    const { dir, git, c1 } = makeRepo();
    git('update-ref', 'refs/remotes/origin/main', c1);
    expect(computeNewFiles(dir)).toEqual(['background/b.js']);
  });

  test.skipIf(!gitOk)('基线 = HEAD 时只剩未提交新增，且按目录/后缀/豁免过滤', () => {
    const { dir, git, c2 } = makeRepo();
    git('update-ref', 'refs/remotes/origin/main', c2);
    // 命中：未跟踪的 covered 目录 js；排除：非 covered 目录（docs/）与非 js/txt
    for (const [file, body] of [
      ['shared/c.js', 'export const c = 1;\n'],
      ['docs/x.js', 'export const x = 1;\n'],
      ['background/readme.txt', 'not code\n']
    ]) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), body);
    }
    expect(computeNewFiles(dir).sort()).toEqual(['shared/c.js']);
  });

  test.skipIf(!gitOk)('单提交仓库（无 HEAD~1）→ 不崩溃，已提交部分为空集', () => {
    const { dir } = makeRepo({ commits: 1 });
    expect(computeNewFiles(dir)).toEqual([]);
  });

  test.skipIf(!gitOk)('非 git 目录 → 判红退出（exit 1），不返回空集放行', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'gr-nogit-'));
    tmpDirs.push(dir);
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('EXIT_CALLED');
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => computeNewFiles(dir)).toThrow('EXIT_CALLED');
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errSpy.mock.calls.flat().join('\n')).toMatch(/新增文件集计算失败/);
    } finally {
      exitSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
