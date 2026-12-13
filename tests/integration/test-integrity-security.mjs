import { test, expect } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：项目完整性（安全扫描分册）/ Integrity: Security Scans
 *
 * v14.3.0（第五轮 B9）：由 test-integrity.mjs 拆分——XSS 插值棘轮扫描、
 * content ESM 链 WAR 覆盖、主题变量键集合一致性。结构/清单/契约检查在
 * test-integrity.mjs 主册；共享工具在 integrity-helpers.mjs。
 */

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collectJs } from './integrity-helpers.mjs';
import { tokenize, scanTemplateInterps, scanConcatOperands, isSafeInterp } from './html-lexer.mjs';

// ============ 12. XSS 转义静态扫描（v14.2.0 立项，主报告 P1-2——铁律 #1 机器护栏） ============
// v14.43.1（F3）重定向入口：旧入口 = "含 .innerHTML = 的行"。v15 阶段 3 起 HTML
// 构建迁入模板助手（return 模板串，再经 innerHTML / dangerouslySetInnerHTML 注入），
// 旧入口在生产代码命中 0 行（仅剩注释）→ 检出恒 0 ≤ 基线 75，"只降不升"实为空转。
// 新口径与注入方式无关（词法层提取，实现见 html-lexer.mjs）：
//   ① 含 HTML 标签的模板字面量（含嵌套）里的每个 ${…}
//   ② 字符串拼接链（至少含一个含标签字面量）里的每个非字面量操作数
// 判定沿用 v14.2.0 白名单制（默认可疑、明确放行）：转义函数完整包裹 / 受控数值
// 日期格式化 / 纯字面量 / 分支可证安全的三元 → 直接放行；其余逐条登记在
// scripts/xss-interp-allowlist.json（按 文件 + 归一化表达式哈希，附理由码）。
// 门禁 = 双向精确匹配：新增未登记 → 红；登记项已不存在 → 红（防失明与陈旧）。
const XSS_SCAN_DIRS = [
  'content',
  'options',
  'dashboard',
  'popup',
  'sidepanel',
  'welcome',
  'hub',
  'freegames',
  'shared'
];
const VENDOR_RE = /preact-globals\.js$/; // vendored 运行时：非我方 HTML 构建
// 收集 .js 与 .mjs（Preact 组件模块此前因 collectJs 只收 .js 而从未被扫描）
function collectHtmlBuilders(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) collectHtmlBuilders(full, out);
    else if (/\.m?js$/.test(name) && !VENDOR_RE.test(name)) out.push(full);
  }
  return out;
}
const xssFindings = XSS_SCAN_DIRS.flatMap((d) => collectHtmlBuilders(path.join(ROOT, d), [])).flatMap((f) => {
  const src = fs.readFileSync(f, 'utf-8');
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  return [...scanTemplateInterps(src, rel), ...scanConcatOperands(src, rel)];
});
const xssAllow = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/xss-interp-allowlist.json'), 'utf-8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
const lintBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/lint-baseline.json'), 'utf-8'));
const xssBaseline = Number(lintBaseline.xssUnescapedInterpolations || 0);
// ============ 13. 内容 ESM import 链的 WAR 覆盖（v14.2.0） ============
// content 模块经 chrome.runtime.getURL 动态 import，其静态 import 的 shared
// 模块必须命中 web_accessible_resources 通配——此前 spy-scales/fm-keys 下沉
// shared 后不在 WAR，真机动态 import 全链失败而单测全绿（环境差异型盲区）。
test('content 静态 import 的 shared 模块均在 WAR 覆盖内', () => {
  const warRes = (manifest.web_accessible_resources || []).flatMap((w) => w.resources || []);
  const sharedImports = new Set();
  for (const f of collectJs(path.join(ROOT, 'content'), [])) {
    const src = fs.readFileSync(f, 'utf-8');
    for (const m of src.matchAll(/from\s+'[^']*\/\/shared\/([a-z0-9-]+\.js)'/g)) {
      sharedImports.add('shared/' + m[1]);
    }
  }
  const hit = (res) => warRes.some((w) => w.endsWith('*') && res.startsWith(w.slice(0, -1)));
  const uncovered = [...sharedImports].filter((r) => !warRes.includes(r) && !hit(r));
  expect(uncovered, 'WAR 未覆盖的内容侧共享依赖:\n  ' + uncovered.join('\n  ')).toEqual([]);
});

// v14.28.5（第三轮）：WAR 门禁从"shared 静态依赖"扩展到"全部页面侧动态入口"——
// module-manifest 声明的 CORE/OPTIONAL 模块 + content/** 里 getURL('…​.js') 字面量。
// 依据：MV3 只有列入 web_accessible_resources 的资源才能被页面隔离世界导入
//（developer.chrome.com/docs/extensions/develop/concepts/manifest，
//  WAR 形态自 Chrome 88 起为对象数组 {resources, matches, use_dynamic_url}）。
// 盲区实证：v14.2.0 前 spy-scales/fm-keys 下沉 shared 后漏进 WAR，真机 import 全链
// 失败而单测全绿——新增模块漏登记 WAR 是同类风险，故改为清单驱动而非 import 驱动。
test('内容动态 import 入口（module-manifest + getURL 字面量）均在 WAR 覆盖内', () => {
  const warRes = (manifest.web_accessible_resources || []).flatMap((w) => w.resources || []);
  const hit = (res) => warRes.includes(res) || warRes.some((w) => w.endsWith('*') && res.startsWith(w.slice(0, -1)));
  const mmSrc = fs.readFileSync(path.join(ROOT, 'content/module-manifest.js'), 'utf-8');
  const declared = [...mmSrc.matchAll(/file:\s*'([^']+)'/g)].map((m) => m[1]);
  const viaGetUrl = [];
  for (const f of collectJs(path.join(ROOT, 'content'), [])) {
    const src = fs.readFileSync(f, 'utf-8');
    for (const m of src.matchAll(/getURL\(\s*'([^']+\.js)'/g)) viaGetUrl.push(m[1]);
  }
  const needed = [...new Set([...declared, ...viaGetUrl])];
  expect(needed.length, '未解析到内容模块入口（断言已失去意义，需更新提取规则）').toBeGreaterThan(10);
  const missing = needed.filter((r) => !hit(r));
  expect(missing, 'WAR 未覆盖的内容侧动态入口:\n  ' + missing.join('\n  ')).toEqual([]);
});

// ============ 14. 主题文件一致性（v14.3.0 B10 引入；v14.3.2 改扫描拆分文件） ============
// styles/themes/<name>.css 每主题一文件（applyTheme 动态加载）。四重守护：
// ①文件集合与 settings-utils 的 VALID_THEMES 全等（steam 为默认主题，定义于
//   ui-theme.css :root，无独立文件）；②每文件变量块 ⊇ 核心键集（:root 减可选
//   键——漏键 = 该主题下消费方回退 steam 默认，SidePanel 主题失效的近因防御）；
//   ③仅部分主题定义的键必须 ∈ 可选键白名单（防笔误/半截键漂移）；④每文件内
//   所有 data-theme 选择器与文件名一致（拆分归属漂移防御）。
//   契约为「核心全量 + 可选覆盖」而非全等：--gr-control-h（紧凑终端系）与
//   --gr-font（等宽/衬线主题）是有意的按主题覆盖。注：v14.3.0 旧断言因解构
//   笔误（([, body]) 取到主题名而非块体）从未实际生效，本版为首个真实校验。
const THEME_OPTIONAL_KEYS = new Set(['--gr-control-h', '--gr-font']);
test('主题文件与变量键一致（19 文件 ↔ VALID_THEMES，核心键全覆盖）', () => {
  const dir = path.join(ROOT, 'styles/themes');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.css'))
    .sort();
  // VALID_THEMES 单源提取（shared/settings-utils.js 经典脚本，正则取 Set 字面量）
  const su = fs.readFileSync(path.join(ROOT, 'shared/settings-utils.js'), 'utf-8');
  const setBody = su.match(/const VALID_THEMES = new Set\(\[([\s\S]*?)\]\)/);
  expect(setBody, 'settings-utils.js 中未找到 VALID_THEMES 声明').not.toBeNull();
  const validThemes = [...setBody[1].matchAll(/'([a-z0-9]+)'/g)].map((m) => m[1]).sort();
  expect(validThemes.length, 'VALID_THEMES 应含 steam + 19 主题').toBe(20);
  expect(
    files.map((f) => f.replace('.css', '')),
    '主题文件集合应与 VALID_THEMES − steam 全等'
  ).toEqual(validThemes.filter((t) => t !== 'steam'));
  // 核心键 = ui-theme.css :root（steam 默认）减可选覆盖键
  const uiTheme = fs.readFileSync(path.join(ROOT, 'styles/ui-theme.css'), 'utf-8');
  const rootBlock = uiTheme.match(/:root\s*\{([^}]*)\}/);
  expect(rootBlock, 'ui-theme.css 缺少 :root 默认主题块').not.toBeNull();
  const rootKeys = [...rootBlock[1].matchAll(/(--gr-[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
  const requiredKeys = rootKeys.filter((k) => !THEME_OPTIONAL_KEYS.has(k)).sort();
  // 逐文件：归属一致 + 变量块校验
  const keyFileCount = new Map(); // 变量键 → 定义它的文件数
  for (const f of files) {
    const css = fs.readFileSync(path.join(dir, f), 'utf-8');
    const name = f.replace('.css', '');
    // 归属一致：本文件内所有 data-theme 引用必须是文件自身主题
    const foreign = [...css.matchAll(/data-theme='([^']+)'/g)].map((m) => m[1]).filter((t) => t !== name);
    expect(foreign, `${f} 含其他主题的选择器（拆分归属漂移）`).toEqual([]);
    // 变量块：body[data-theme='<name>'] { ... }（match()[1] = 块体）
    const varBlock = css.match(new RegExp(`body\\[data-theme='${name}'\\]\\s*\\{([^}]*)\\}`));
    expect(varBlock, `${f} 缺少变量块 body[data-theme='${name}']`).not.toBeNull();
    const keys = [...varBlock[1].matchAll(/(--gr-[a-z0-9-]+)\s*:/g)].map((m) => m[1]).sort();
    expect(keys.length, `${f} 变量块为空`).toBeGreaterThan(0);
    const missing = requiredKeys.filter((k) => !keys.includes(k));
    expect(missing, `${f} 缺少核心变量键: ${missing.join(', ')}`).toEqual([]);
    for (const k of keys) keyFileCount.set(k, (keyFileCount.get(k) || 0) + 1);
  }
  // 非全量键（部分主题才有）必须是有意可选键——防笔误/半截键混入
  for (const [k, n] of keyFileCount) {
    if (n < files.length) {
      expect(THEME_OPTIONAL_KEYS.has(k), `变量键 ${k} 仅 ${n}/${files.length} 套主题定义且不在可选白名单`).toBe(true);
    }
  }
});

// 词法器自检样本：每条都对应实现期真实踩过的坑（除法被当正则 / 注释与字符串里的
// 反引号 / 正则里的引号 / 嵌套模板 / 拼接链中段操作数）
const LEXER_FIXTURE = [
  '// 注释里的反引号 ` 与 ${notATemplate} 不算模板',
  'const a = `${diff / 60000}分钟前`;',
  "const b = `外 ${c ? `<i>${esc(x)}</i>` : ''} 层`;",
  'const re = /[\'"`]\\//g;',
  "const d = 'it\\'s `not a template`';",
  'const e = "a `/b/` c";',
  "html += '<div class=\"r\">' + '<span>' + reason + '</span>' + (n > 0 ? `共 ${n} 条` : '无') + rel + '</div>';",
  'const f = x / y / z;'
].join('\n');

test('HTML 构建词法器：模板/嵌套/除法/注释/正则/拼接链均正确切分', () => {
  const toks = tokenize(LEXER_FIXTURE);
  expect(toks.filter((t) => t.t === 'tpl').map((t) => t.text)).toEqual([
    '`${diff / 60000}分钟前`',
    '`<i>${esc(x)}</i>`',
    "`外 ${c ? `<i>${esc(x)}</i>` : ''} 层`",
    '`共 ${n} 条`'
  ]);
  expect(toks.filter((t) => t.t === 'regex').map((t) => t.text)).toEqual(['/[\'"`]\\//g']);
  // 样本取的是 "it\\'s"（转义单引号）——字符串 token 必须整体闭合
  expect(toks.filter((t) => t.t === 'str').map((t) => t.text)).toContain("'it\\'s `not a template`'");
  expect(scanTemplateInterps(LEXER_FIXTURE, 'f').map((x) => x.expr)).toEqual([]);
  // 拼接链：reason/rel 为链上裸操作数；n 来自括号内"无标签子模板"——顶层模板扫描
  // 看不见它，必须由拼接链的委托递归接力检出（否则漏检）
  expect(scanConcatOperands(LEXER_FIXTURE, 'f').map((x) => x.expr)).toEqual(['reason', 'n', 'rel']);
});

test('插值可证安全判定：转义包裹/受控格式化/字面量/安全三元放行，其余默认可疑', () => {
  expect(isSafeInterp('esc(String(r.score))')).toBe(true);
  expect(isSafeInterp('common.escapeAttr(u.url)')).toBe(true);
  expect(isSafeInterp("cond ? '是' : '否'")).toBe(true);
  expect(isSafeInterp("(c ? (d ? 'a' : 'b') : 'e')")).toBe(true);
  expect(isSafeInterp('a ? esc(x) : 0')).toBe(true);
  expect(isSafeInterp('y(d.views).toFixed(1)')).toBe(true);
  expect(isSafeInterp('data.name')).toBe(false);
  expect(isSafeInterp("cond ? rawName : ''")).toBe(false);
  expect(isSafeInterp("'<b>' + esc(x)")).toBe(false); // 拼接形态交由拼接链扫描，不在此放行
});

test('XSS 未防护插值：检出集 ≡ 登记白名单（双向），总数 ≤ 棘轮基线——铁律 #1 机器护栏', () => {
  /** @type {Map<string, string>} "file:h" → 理由码 */
  const allowed = new Map();
  const badWhy = [];
  for (const [file, list] of Object.entries(xssAllow.files || {})) {
    for (const e of list) {
      allowed.set(file + ':' + e.h, e.why);
      if (!xssAllow.reasons || !xssAllow.reasons[e.why]) badWhy.push(file + ':' + e.h + ' why=' + e.why);
    }
  }
  const found = new Set(xssFindings.map((f) => f.file + ':' + f.h));
  const fresh = xssFindings.filter((f) => !allowed.has(f.file + ':' + f.h));
  const stale = [...allowed.keys()].filter((k) => !found.has(k));
  if (fresh.length) {
    console.error(
      `❌ 新增未登记的未防护插值 ${fresh.length} 处（默认可疑）:\n` +
        fresh
          .slice(0, 20)
          .map((f) => `  ${f.file}:${f.line}  \${${f.expr}}   → { "h": "${f.h}", "expr": "…", "why": "<理由码>" }`)
          .join('\n') +
        '\n处置：用 esc()/escapeAttr()/escapeHtml() 包裹；确属构造上安全（数值/固定值/已转义/' +
        '预构建片段/受控格式化）才登记进 scripts/xss-interp-allowlist.json，并同步上调 ' +
        'scripts/lint-baseline.json 的 xssUnescapedInterpolations。'
    );
  }
  if (stale.length) {
    console.error(
      `❌ 登记白名单已陈旧 ${stale.length} 条（代码已改动/删除，或扫描入口失明）:\n` +
        stale
          .slice(0, 20)
          .map((k) => '  ' + k)
          .join('\n') +
        '\n处置：从 scripts/xss-interp-allowlist.json 移除，并下调 lint-baseline.json 的 xssUnescapedInterpolations。'
    );
  }
  expect(badWhy, '理由码必须出自 reasons 表').toEqual([]);
  expect(fresh, '新增未登记的未防护插值').toEqual([]);
  expect(stale, '已不存在的登记项').toEqual([]);
  expect(allowed.size).toBeLessThanOrEqual(xssBaseline);
  // 白名单不可被清空来消音：清空后 stale/fresh 均为空 → 恒绿（等于关掉护栏）。
  // 全部站点迁走后确需清零时，连同本断言一起显式删除并在 CHANGELOG 说明。
  expect(allowed.size, '登记白名单为空 = 护栏被消音').toBeGreaterThan(0);
});
