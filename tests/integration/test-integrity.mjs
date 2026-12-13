import { test, expect } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：项目完整性 / Project Integrity Tests
 *
 * v4.2.0：合并原 test-layers（依赖分层单向校验 + Mermaid --print）与
 * test-security 的静态扫描节（TDZ / 噪声双源 / JS 语法 / manifest 引用），
 * 版本断言改为 manifest 为唯一权威 + 与 package.json 互比（去硬编码——
 * 发版不再需要改测试）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createStorageMock, installChromeStorageMock } from '../helpers/storage-mock.mjs';

// v14 B10：P2-D 改运行时装配校验——handlers.js 导入链需要 chrome 存根
//（与 test-handlers 同模式；导入在测试体内，存根须先于其装载）
installChromeStorageMock(createStorageMock());

import { ROOT, BG, collectJs } from './integrity-helpers.mjs';

// 目标模块 → 所属层 / target path (relative to background/) → layer
function layerOf(relPath) {
  const p = relPath.replace(/\\/g, '/');
  if (p.startsWith('../data/')) return 'data';
  if (p.startsWith('../lib/')) return 'lib';
  if (p.startsWith('../adapters/')) return 'adapters';
  if (p.startsWith('../shared/')) return 'shared'; // v14.0.0：SW 消费共享纯工具（msg.js 错误归一）
  if (p === 'service-worker.js') return 'entry';
  if (p === 'warmup-coordinator.js') return 'entry'; // v14.13 B2：分层预热协调器（入口组成部分）
  if (p === 'handlers.js' || p.startsWith('handlers/')) return 'handlers'; // v5.0.0：handlers/ 子目录
  const first = p.split('/')[0];
  if (first === 'core') return 'core';
  if (first === 'storage') return 'storage';
  if (first === 'steam' || first === 'recommend' || first === 'sites' || first === 'freegames') return 'biz';
  return 'other';
}

// 允许矩阵：源层 → 可依赖的目标层集合 / allowed targets per source layer
const ALLOWED = {
  // v14.2.0：core → shared 开放（shared 为最底层纯数据/纯工具层——fm-keys/
  // spy-scales 单源下沉；handlers/entry → shared 已先行，方向一致无环）
  // v14.6.3 R1：biz → shared 开放（检索词表 retrieval-vocab 单源下沉，
  // api-search/orchestrator-detail 直接消费编译产物，与 core→shared 同向无环）
  core: new Set(['core', 'data', 'lib', 'shared']),
  storage: new Set(['storage', 'core', 'data', 'lib']),
  biz: new Set(['biz', 'storage', 'core', 'data', 'lib', 'shared']),
  // v14.0.0：handlers/entry 允许 → shared（msg.js 统一错误归一，SW 侧经 global 消费）
  handlers: new Set(['core', 'storage', 'biz', 'data', 'lib', 'adapters', 'handlers', 'entry', 'shared']),
  entry: new Set(['core', 'storage', 'biz', 'data', 'lib', 'adapters', 'handlers', 'entry', 'shared']),
  data: new Set(['data', 'lib']),
  lib: new Set(['lib']),
  shared: new Set(['lib']),
  adapters: new Set(['entry'])
};

// 递归收集目录下全部 .js / collect all JS files under a dir

const violations = [];
const edges = []; // [srcLayer, targetLayer]（--print 模式用）
const importRe = /import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const scannedFiles = collectJs(BG, []).concat(
  collectJs(path.join(ROOT, 'data'), []),
  collectJs(path.join(ROOT, 'lib'), [])
);
for (const file of scannedFiles) {
  const rel = path.relative(BG, file);
  const src = fs.readFileSync(file, 'utf-8');
  const srcLayer = layerOf(rel);
  if (srcLayer === 'other') {
    violations.push(`${rel}: 未知层`);
    continue;
  }
  const allowed = ALLOWED[srcLayer];
  let m;
  while ((m = importRe.exec(src)) !== null) {
    const spec = m[1];
    if (!spec.startsWith('.') && !spec.startsWith('..')) continue;
    const target = path.normalize(path.join(path.dirname(rel), spec));
    const targetLayer = layerOf(target);
    edges.push([srcLayer, targetLayer]);
    if (!allowed.has(targetLayer)) {
      violations.push(`${rel} → ${target}（${targetLayer}，源层 ${srcLayer} 不允许）`);
    }
  }
}
// --print 模式输出 Mermaid 依赖图（README 附图用）/ Mermaid dependency graph
const LAYER_LABELS = {
  core: 'core(工具/常量)',
  storage: 'storage(数据)',
  biz: '业务层(steam/recommend/sites/freegames)',
  handlers: 'handlers(分发)',
  entry: 'service-worker(入口)',
  data: 'data(OPFS)',
  lib: 'lib(工具)',
  shared: 'shared(跨侧共享)',
  adapters: 'adapters(站点规则)'
};
if (process.argv.includes('--print')) {
  const unique = [...new Set(edges.map((e) => e[0] + '>' + e[1]))].map((e) => e.split('>'));
  console.log('\n```mermaid');
  console.log('flowchart LR');
  for (const [s, t] of unique) {
    console.log(`  ${s}["${LAYER_LABELS[s] || s}"] --> ${t}["${LAYER_LABELS[t] || t}"]`);
  }
  console.log('```');
  process.exit(0);
}
for (const v of violations) console.log('  ⚠', v);
test('分层违规数（应为 0）', () => {
  expect(violations.length).toEqual(0);
});
test('core/title-parser.js 存在（下沉后）', () => {
  expect(fs.existsSync(path.join(BG, 'core/title-parser.js'))).toEqual(true);
});
test('storage/reset.js 存在（归位后）', () => {
  expect(fs.existsSync(path.join(BG, 'storage/reset.js'))).toEqual(true);
});
test('旧 steam/title-parser.js 已移除', () => {
  expect(fs.existsSync(path.join(BG, 'steam/title-parser.js'))).toEqual(false);
});
test('旧 core/reset.js 已移除', () => {
  expect(fs.existsSync(path.join(BG, 'core/reset.js'))).toEqual(false);
});

const jsFiles = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    // v14.22.2：dist/ 本地构建产物（外部工具链输出，git-ignored）不参与扫描——
    // 压缩包体会灌入数千条伪 TDZ 命中（2188 假红实证）
    if (f === '.git' || f === '.mimosa' || f === 'node_modules' || f === '.extension-js' || f === 'dist') continue;
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (f.endsWith('.js')) jsFiles.push(p);
  }
})(ROOT);
let tdzCount = 0;
for (const file of jsFiles) {
  const lines = fs.readFileSync(file, 'utf-8').split('\n');
  const decls = [];
  for (let i = 0; i < lines.length; i++) {
    // 仅顶层声明（无缩进）且含赋值；body 为声明语句本身（多行对象/数组展开），
    // 检测"初始化表达式引用后声明的标识符"——不含注释，避免注释单词误报
    const m = lines[i].match(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/);
    if (!m) continue;
    let end = i,
      depth = 0;
    const text = lines[i].substring(lines[i].indexOf('='));
    for (const ch of text) {
      if (ch === '{' || ch === '[' || ch === '(') depth++;
      if (ch === '}' || ch === ']' || ch === ')') depth--;
    }
    while (depth > 0 && end < lines.length - 1) {
      end++;
      for (const ch of lines[end]) {
        if (ch === '{' || ch === '[' || ch === '(') depth++;
        if (ch === '}' || ch === ']' || ch === ')') depth--;
      }
    }
    decls.push({ name: m[1], line: i + 1, body: lines.slice(i, end + 1).join('\n') });
  }
  for (let idx = 0; idx < decls.length; idx++) {
    for (let j = idx + 1; j < decls.length; j++) {
      if (new RegExp('\\b' + decls[j].name + '\\b').test(decls[idx].body)) tdzCount++;
    }
  }
}
test('TDZ 后向引用', () => {
  expect(tdzCount).toEqual(0);
});

const sharedPatterns = fs.readFileSync(path.join(ROOT, 'shared/patterns.js'), 'utf-8');
const titleParserSrc = fs.readFileSync(path.join(ROOT, 'background/core/title-parser.js'), 'utf-8');
// v14.6.3 R1：噪声词表单源 = shared/retrieval-vocab.js（编译产物消费）——
// 旧 patterns.js noisePatternSource 双源断言随其退役而删除，改为断言：
// 词表存在且 title-parser/detail-page 只消费编译产物（无本地副本可漂移）。
// Since R1 the vocab module is the single source; assert consumers compile
// from it and the classic-script copy is gone.
const vocabSrc = fs.readFileSync(path.join(ROOT, 'shared/retrieval-vocab.js'), 'utf-8');
test('检索词表为单源（patterns.js 经典副本已退役）', () => {
  expect(vocabSrc.includes('noiseTitle')).toEqual(true);
  expect(sharedPatterns.includes('noisePatternSource')).toEqual(false);
  expect(titleParserSrc.includes('noisePatternSource')).toEqual(false);
});
test('title-parser 消费编译词表（无本地噪声正则副本）', () => {
  expect(titleParserSrc.includes('getCompiledRetrievalRules')).toEqual(true);
  // 旧字面量形态（"const noisePattern = /(中文|..."）不得回归——等价性由
  // test-retrieval-vocab 的 golden 断言守护
  expect(titleParserSrc.includes('const noisePattern =')).toEqual(false);
});
// v14.26.0 P1-3：游戏名提取（词表消费者）迁至 content/detail/detect-name.js
const detailNameSrc = fs.readFileSync(path.join(ROOT, 'content/detail/detect-name.js'), 'utf-8');
const detailPageSrc = fs.readFileSync(path.join(ROOT, 'content/detail/detail-page.js'), 'utf-8');
test('detail-page 消费编译词表（无 noisePatternSource 引用）', () => {
  expect(detailNameSrc.includes('__GR_PATTERNS__.noisePatternSource')).toEqual(false);
  expect(detailNameSrc.includes('getCompiledRetrievalRules')).toEqual(true);
});
test('detail-page 不含完整漂移副本', () => {
  expect(!detailPageSrc.includes('抢先试玩|抢先体验')).toEqual(true);
  expect(!detailNameSrc.includes('抢先试玩|抢先体验')).toEqual(true);
});

// v14.2.0：spawn 假阳性根治（主报告 P1-1）——哨兵自检 + 区分"环境不可用"
// 与"语法错误"。此前 catch 把 spawn 失败（沙箱 cmd.exe EBUSY，status=null）
// 当语法错误计数，一挂就是全量 N/N 假红且与真实语法错误输出无法区分。
let spawnBroken = false;
try {
  execSync(`node --check "${jsFiles[0]}"`, { stdio: 'pipe' }); // 哨兵：已知合法文件
} catch (e) {
  spawnBroken = e.status === null || e.status === undefined;
}
const syntaxFails = [];
if (!spawnBroken) {
  for (const f of jsFiles) {
    try {
      execSync(`node --check "${f}"`, { stdio: 'pipe' });
    } catch (e) {
      if (e.status === null || e.status === undefined) {
        spawnBroken = true; // 中途环境劣化：本轮结果不可信，转跳过
        break;
      }
      syntaxFails.push(path.relative(ROOT, f));
    }
  }
}
test('语法错误数（spawn 不可用时显式跳过，typecheck 仍全量覆盖）', () => {
  if (spawnBroken) {
    console.warn('  ⚠ node --check spawn 不可用（环境限制）——语法检查本轮跳过');
    expect(true).toEqual(true);
    return;
  }
  expect(syntaxFails, `语法错误文件: ${syntaxFails.join(', ')}`).toEqual([]);
});
test('JS 文件数', () => {
  expect(jsFiles.length >= 40).toEqual(true);
});

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
const refs = [];
if (manifest.background?.service_worker) refs.push(manifest.background.service_worker);
for (const cs of manifest.content_scripts || []) {
  for (const j of cs.js || []) refs.push(j);
  for (const c of cs.css || []) refs.push(c);
}
for (const v of Object.values(manifest.icons || {})) refs.push(v);
if (manifest.options_page) refs.push(manifest.options_page);
if (manifest.action?.default_popup) refs.push(manifest.action.default_popup);
if (manifest.side_panel?.default_path) refs.push(manifest.side_panel.default_path); // v14.2.0：SidePanel 入口
const missing = refs.filter((r) => !fs.existsSync(path.join(ROOT, r)));
test('manifest 引用缺失', () => {
  expect(missing.length).toEqual(0);
});
test('manifest 版本为 x.y.z 格式', () => {
  expect(/^\d+\.\d+\.\d+$/.test(manifest.version)).toEqual(true);
});
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
test('package.json 版本与 manifest 一致', () => {
  expect(pkg.version).toEqual(manifest.version);
});
test('CSP 显式声明（extension_pages 默认基线）', () => {
  expect(JSON.stringify(manifest.content_security_policy || {})).toEqual(
    JSON.stringify({ extension_pages: "script-src 'self'; object-src 'self'" })
  );
});
// v14.26.0 P2-15：本机地址走按需授权（最小权限）——不得回到静态 host_permissions。
// 申请侧（options/panels/settings-bind.js）依赖更宽的 optional 模式才能收窄请求。
test('localhost 不在静态 host_permissions（按需 optional 申请）', () => {
  const hosts = manifest.host_permissions || [];
  expect(hosts.some((h) => /localhost|127\.0\.0\.1/.test(h))).toEqual(false);
  expect((manifest.optional_host_permissions || []).includes('http://*/*')).toEqual(true);
});

// 6. adapters 清单一致性（v6.3.1：manifest/SW/options.html 三处手写同步防漂移）
const swSrc2 = fs.readFileSync(path.join(BG, 'service-worker.js'), 'utf-8');
const optsHtml = fs.readFileSync(path.join(ROOT, 'options/options.html'), 'utf-8');
const manifestAdapters = [
  ...new Set(
    (manifest.content_scripts || [])
      .flatMap((cs) => cs.js || [])
      .filter((j) => j.startsWith('adapters/'))
      .map((j) => j.replace('adapters/', ''))
  )
].sort();
const swAdapters = [...swSrc2.matchAll(/import\s+'\.\.\/adapters\/([^']+)'/g)].map((m) => m[1]);
// v9.3.0：options.html 不再注入 adapters 脚本（改为 GET_ADAPTER_RULES 消息获取）
const htmlAdapters = [...optsHtml.matchAll(/<script src="\.\.\/adapters\/([^"]+)"/g)].map((m) => m[1]);
const dirAdapters = collectJs(path.join(ROOT, 'adapters'), [])
  .map((f) => path.relative(path.join(ROOT, 'adapters'), f).replace(/\\/g, '/'))
  .sort();
test('adapters 清单一致（manifest = SW；options 零注入——v9.3.0 改消息获取）', () => {
  const norm = (a) => [...a].sort();
  expect(JSON.stringify(norm(manifestAdapters))).toEqual(JSON.stringify(norm(swAdapters)));
  expect(htmlAdapters.length).toEqual(0);
});
test('adapters 目录文件全部注册（无漏注册）', () => {
  const norm = (a) => [...a].sort();
  expect(JSON.stringify(norm(manifestAdapters))).toEqual(JSON.stringify(norm(dirAdapters)));
});

// ============ 7. 网站范围一致性（v7.4.0） ============
// manifest content_scripts matches ↔ site-scripts BUILTIN_DOMAINS ↔ 内置规则
// domains 三方同步——新增内置站点必须同时改三处（manifest matches、
// background/core/site-scripts.js、adapters/sites/xxx.js）
const manifestMatches = (manifest.content_scripts || []).flatMap((cs) => cs.matches || []);
// v14.22.0：steam250 与 steampowered 同类——功能页宿主（非追踪站），排除出
// "内置追踪站三方一致"校验（site-scripts 动态注册只服务追踪站规则域）。
// v14.22.0: steam250 joins steampowered as a feature-only host excluded from
// the tracked-site triple-consistency check.
const manifestDomains = [
  ...new Set(
    manifestMatches
      .filter((m) => m.startsWith('http') && !m.includes('steampowered.com') && !m.includes('steam250.com'))
      .map((m) => m.replace(/^https?:\/\/\*\./, '').replace(/\/\*$/, ''))
  )
].sort();
// v14.2.0：单源改动态 import（此前硬编码 7 域名正则——新增内置站漏改正则
// 时该域名静默逃过一致性校验，补充轮 P2-1）
const siteScriptsMod = await import(new URL('../../background/core/site-scripts.js', import.meta.url).href);
const builtinDomains = [...siteScriptsMod.BUILTIN_DOMAINS].sort();
const siteRuleDomains = [
  ...collectJs(path.join(ROOT, 'adapters/sites'), [])
    .map((f) => fs.readFileSync(f, 'utf-8'))
    .join('\n')
    // v10.4.4：支持多域名数组（gamer520 双域名此前被单元素正则漏解析）
    .matchAll(/domains:\s*\[([^\]]+)\]/g)
]
  .flatMap((m) => m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, '')))
  .filter(Boolean)
  .sort();
test('网站范围三方一致（manifest matches = site-scripts 内置 = 规则 domains）', () => {
  expect(JSON.stringify(manifestDomains)).toEqual(JSON.stringify(builtinDomains));
  expect(JSON.stringify(manifestDomains)).toEqual(JSON.stringify(siteRuleDomains));
});
// v10.9：内容侧 sender 门禁一致性——内容脚本发出的每个 action 字面量必须在
// CONTENT_ALLOWED_ACTIONS 白名单。漏登记曾使两个功能真机静默失效
//（GET_ITAD_LOWEST→ITAD 行恒隐藏；FETCH_IMAGE_DATA_URL→跨域二维码解码仍死，
// v10.7.1 只修了契约正则没补门禁——同一盲区两次踩中，此测试根治该类回归）
const contractMod = await import(
  new URL('../../background/core/message-contract.js', import.meta.url).href + '?t=' + Date.now()
);
test('内容侧发送 action ⊆ CONTENT_ALLOWED_ACTIONS（sender 门禁一致性）', () => {
  const sent = new Set();
  for (const f of collectJs(path.join(ROOT, 'content'), [])) {
    const src = fs.readFileSync(f, 'utf-8');
    for (const m of src.matchAll(/action:\s*'([A-Z_]+)'/g)) sent.add(m[1]);
  }
  expect(sent.size, '内容侧应至少发出 20 个 action（结构哨兵）').toBeGreaterThan(20);
  const missing = [...sent].filter((a) => !contractMod.CONTENT_ALLOWED_ACTIONS.has(a));
  expect(missing, '内容侧发送但不在白名单（真机将被 forbidden-sender 静默拒绝）:\n  ' + missing.join('\n  ')).toEqual(
    []
  );
});
// v14.28.0（S3 P2-16）：反向一致性——白名单条目必须都在规则表内。正向测试
// 只保证"发的都被允许"，本测试保证"允许的都是已契约化 action"：白名单残留
// 未契约化 action 时内容侧调用会撞上"未契约化→默认拒绝"，两条断言合起来即
// 双向闭环（白名单 == 内容侧可发的已契约化 action 集合）。
test('CONTENT_ALLOWED_ACTIONS ⊆ 规则表（白名单不得含未契约化 action）', () => {
  const rules = contractMod.getRules();
  const orphan = [...contractMod.CONTENT_ALLOWED_ACTIONS].filter((a) => !rules[a]);
  expect(orphan, '白名单中但规则表缺失（内容侧调用将命中"未契约化"拒绝）:\n  ' + orphan.join('\n  ')).toEqual([]);
});

// v10.7.0 批次4：内容模块清单（module-manifest.js）中每个文件必须真实存在
// ——tracker 装载/测试加载/integrity 校验三处消费同一清单，杜绝漂移
test('内容模块清单文件齐全（module-manifest）', async () => {
  const manifestMod = await import(
    new URL('../../content/module-manifest.js', import.meta.url).href + '?t=' + Date.now()
  );
  const missing = [...manifestMod.CORE_MODULES, ...manifestMod.OPTIONAL_MODULES]
    .filter((mod) => !fs.existsSync(path.join(ROOT, mod.file)))
    .map((mod) => `${mod.key}→${mod.file}`);
  expect(missing, '清单中文件不存在:\n  ' + missing.join('\n  ')).toEqual([]);
  // 可选模块的 setting 键必须在 DEFAULT_SETTINGS 中（防改键名后条件加载失效）
  const swKeys = Object.keys(constantsMod.DEFAULT_SETTINGS);
  const badSettings = manifestMod.OPTIONAL_MODULES.filter((mod) => !swKeys.includes(mod.setting)).map(
    (mod) => `${mod.key}→${mod.setting}`
  );
  expect(badSettings, '可选模块 setting 键不在 DEFAULT_SETTINGS:\n  ' + badSettings.join('\n  ')).toEqual([]);
});

// v10.7.0 批次4：web_accessible_resources.matches 是域名的第 4 份拷贝且此前
// 无一致性测试覆盖——漏改会导致动态 import 的内容模块在该站加载失败
// WAR matches must cover every content-script domain (4th copy of the domain
// list; a missed entry breaks dynamic module loading on that site).
test('web_accessible_resources.matches 覆盖全部注入域名', () => {
  const warMatches = (manifest.web_accessible_resources || []).flatMap((r) => r.matches || []);
  const warDomains = new Set(
    warMatches.filter((m) => m.startsWith('http')).map((m) => m.replace(/^https?:\/\/\*\./, '').replace(/\/\*$/, ''))
  );
  // WAR ⊇ content_scripts（WAR 可额外含 steampowered.com/steam250.com——功能页浮窗资源）
  const missing = manifestDomains.filter((d) => !warDomains.has(d));
  expect(missing, 'WAR 缺少注入域名（动态模块在该站将加载失败）:\n  ' + missing.join('\n  ')).toEqual([]);
});
test('快捷键命令注册（manifest commands + SW onCommand）', () => {
  const cmds = (manifest.commands || {})['gr-force-refresh'];
  expect(!!cmds && !!cmds.suggested_key).toEqual(true);
  const swSrc = fs.readFileSync(path.join(BG, 'service-worker.js'), 'utf-8');
  expect(swSrc.includes('commands.onCommand')).toEqual(true);
  expect(swSrc.includes('gr-force-refresh')).toEqual(true);
});
test('manifest 只注入内置站点 + Steam（无全站匹配）', () => {
  expect(manifestMatches.some((m) => m === 'http://*/*' || m === 'https://*/*')).toEqual(false);
  expect(manifestMatches.filter((m) => m.includes('steampowered.com')).length).toBeGreaterThan(0);
});

// ============ 8. v10.5.0 安全 / 健壮接线静态断言（防未来静默移除） ============
const handlersSrc = fs.readFileSync(path.join(BG, 'handlers.js'), 'utf-8');
const contractSrc = fs.readFileSync(path.join(BG, 'core/message-contract.js'), 'utf-8');
const rulesSrc = fs.readFileSync(path.join(BG, 'core/rules.js'), 'utf-8');
const swSrc8 = fs.readFileSync(path.join(BG, 'service-worker.js'), 'utf-8');
const loggerSrc8 = fs.readFileSync(path.join(BG, 'storage/logger.js'), 'utf-8');

test('P0-A：sender 来源门已接线（拒绝非扩展页特权 action）', () => {
  expect(handlersSrc.includes('isTrustedSender')).toEqual(true);
  expect(handlersSrc.includes('CONTENT_ALLOWED_ACTIONS')).toEqual(true);
  expect(handlersSrc.includes('forbidden-sender')).toEqual(true);
});
test('P0-A：内容白名单不含特权 action', () => {
  const block = contractSrc.slice(
    contractSrc.indexOf('CONTENT_ALLOWED_ACTIONS'),
    contractSrc.indexOf('export function isTrustedSender')
  );
  // v10.9：改为提取 Set 条目字面量（源码子串检查会被注释文本误触发）
  const entries = [...block.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  expect(entries).not.toContain('SAVE_SETTINGS');
  expect(entries).not.toContain('CLEAR_DATA');
  expect(entries).not.toContain('IMPORT_DATA');
  expect(entries).not.toContain('SAVE_ADAPTER_RULES');
  expect(entries).toContain('TRACK_EVENT');
});
test('P0-C：站点域名严格校验已接线（裸主机名，防全站注入）', () => {
  expect(rulesSrc.includes('export function isValidSiteDomain')).toEqual(true);
  expect(rulesSrc.includes('if (!isValidSiteDomain(d))')).toEqual(true);
});
test('P1-B：周期性兜底落盘 alarm 已接线', () => {
  expect(swSrc8.includes("ensureAlarm('grPeriodicFlush'")).toEqual(true);
  expect(swSrc8.includes("alarm.name === 'grPeriodicFlush'")).toEqual(true);
  expect(swSrc8.includes('flushAllCaches')).toEqual(true);
});
test('P1-B：日志写失败回滚后重排一次', () => {
  expect(loggerSrc8.includes('writer.scheduleWrite()')).toEqual(true);
});

// v14.5.0 B2：后台零动态 import 扫描 + 预热/续跑/周报静态接线（防回归静默移除）
// HTML 规范禁止 ServiceWorkerGlobalScope 使用 import()（w3c/ServiceWorker#1356，
// 运行时 TypeError；此前 SW 内 4 处动态导入的错误被 allSettled/catch 吞掉，
// 分层预热/批量续跑/周报自 v7.0.4 起静默失效）——扫描 background/ + data/
// 全部文件，动态 import 调用一律拦截；内容脚本/扩展页不受限（页面上下文
// 允许，走 getURL）。
test('B2：后台零动态 import（SW import() 禁令回归护栏）', () => {
  const offenders = [];
  for (const file of collectJs(BG, []).concat(collectJs(path.join(ROOT, 'data'), []))) {
    const src = fs.readFileSync(file, 'utf-8');
    // 剥离块注释与行注释后再扫（注释里的 import() 示例不算数）；
    // import.meta（类型断言等）不是动态导入调用
    const stripped = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    for (const m of stripped.matchAll(/(?<![\w.$])import\s*\(/g)) {
      offenders.push(`${path.relative(ROOT, file)}:${src.slice(0, m.index).split('\n').length}`);
    }
  }
  expect(offenders, '后台存在动态 import()（SW 规范禁止，运行时必失败）:\n  ' + offenders.join('\n  ')).toEqual([]);
});
// v14.6.2：长延时/出站超时禁止数字字面量（铁律 13"写死值入单源"护栏——
// B4 批次曾手动 grep 验收，无自动拦截致 5 处回流；现并入 integrity 扫描）。
// 规则：≥1000ms 的 setTimeout/setInterval 第二参、fetchWithTimeout 的任意
// 数字超时参，必须引用单源常量（background 走 PERF_CONFIG；内容侧/页面层
// 走文件顶具名常量——大写命名定义行不被本规则匹配，即"有意单点"合法）。
const HARDCODE_SCAN_DIRS = [
  'background',
  'content',
  'shared',
  'data',
  'options',
  'popup',
  'dashboard',
  'freegames',
  'hub',
  'welcome',
  'sidepanel'
];
test('v14.6.2：长延时/超时零字面量（≥1000ms 须走单源常量）', () => {
  const offenders = [];
  for (const dir of HARDCODE_SCAN_DIRS) {
    for (const file of collectJs(path.join(ROOT, dir), [])) {
      const src = fs.readFileSync(file, 'utf-8');
      const rel = path.relative(ROOT, file);
      // 注释替换为等长空白（保偏移——index 与原文一致，跨行调用可匹配且
      // 行号准确；块注释保留换行符结构）
      const blanked = src
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
      const lineOf = (idx) => src.slice(0, idx).split('\n').length;
      // setTimeout/setInterval(…, ≥1000)——跨行匹配
      for (const m of blanked.matchAll(/set(?:Timeout|Interval)\([^,]+,\s*(\d{4,})\s*\)/g)) {
        offenders.push(`${rel}:${lineOf(m.index)} setTimeout 字面量 ${m[1]}ms`);
      }
      // fetchWithTimeout(…, 数字超时)——任意位数（默认参数之外的显式字面量）
      for (const m of blanked.matchAll(/fetchWithTimeout\([^)]*,\s*(\d{3,})\s*\)/g)) {
        offenders.push(`${rel}:${lineOf(m.index)} fetchWithTimeout 字面量 ${m[1]}ms`);
      }
    }
  }
  expect(
    offenders,
    '长延时/出站超时存在数字字面量（入 PERF_CONFIG 单源或文件顶具名常量）:\n  ' + offenders.join('\n  ')
  ).toEqual([]);
});
test('B2：分层预热/批量续跑/周报静态接线（防再次退化为动态 import 静默失效）', () => {
  // v14.13 B2：热/温层预热目标迁入 warmup-coordinator.js（入口组成部分，
  // layerOf 登记 entry 层）——本断言改为双文件覆盖：协调器持有目标清单 +
  // SW 调用 runHotTier/runWarmTier；批量续跑（alarm 链路）仍在 SW。
  const coordSrc = fs.readFileSync(path.join(ROOT, 'background/warmup-coordinator.js'), 'utf-8');
  for (const fn of [
    'loadSteamCacheToMemory',
    'warmupNameIndex',
    'warmupApiMonitor',
    'warmupMetrics',
    'warmupTabGames',
    'resumeRatingsBatch',
    'warmupRegistry',
    'warmupWrongReports',
    'warmupLearnedNoise',
    'warmupUrlIndex',
    'warmupBehavior',
    'warmupDownloadUrls',
    'warmupOutboundAudit',
    'warmupSiteAlertPersist',
    'ensureAppListIndex',
    'ensureRetrievalVocabOverride'
  ]) {
    expect(coordSrc.includes(fn), `warmup-coordinator 缺少 ${fn} 目标`).toEqual(true);
  }
  expect(swSrc8.includes('runHotTier') && swSrc8.includes('runWarmTier'), 'SW 缺少分层预热调用').toEqual(true);
  expect(swSrc8.includes('resumeRatingsBatch'), 'SW 缺少批量续跑接线').toEqual(true);
  expect(coordSrc.includes('WARM_TIER_DELAY_MS')).toEqual(true);
});
test('P2-D：每个 MESSAGE_HANDLERS action 都有契约规则（默认拒绝前提）', async () => {
  // v14 B10：MESSAGE_HANDLERS 改领域段聚合展开——源码正则无法提取键，改运行时
  // 装配取 Object.keys（不变量更强：绑定与契约规则直接比对）。handlers.js 导入
  // 链需要 chrome 存根（文件顶部已装，与 test-handlers 同模式）
  const handlersMod = await import(new URL('../../background/handlers.js', import.meta.url).href);
  const handlerKeys = Object.keys(handlersMod.MESSAGE_HANDLERS);
  const ruleKeys = new Set([...contractSrc.matchAll(/^\s{2}([A-Z][A-Z0-9_]+):\s/gm)].map((m) => m[1]));
  const missing = [...new Set(handlerKeys)].filter((k) => !ruleKeys.has(k));
  expect(
    missing,
    '以下 action 缺契约规则（validateMessage 现默认拒绝，会导致其被挡）:\n  ' + missing.join('\n  ')
  ).toEqual([]);
  expect(handlerKeys.length).toBeGreaterThan(40); // 聚合完整性兜底（防段展开遗漏归零）
  expect(contractSrc.includes('未契约化')).toEqual(true);
});

// v10.5.0 P2：存储模块新增需同步 4 处（constants DB_KEYS/DATA_MODULES、data-store
// MODULE_FILES、reset/backups）。此前漂移静默。此处强制 DATA_MODULES ⊆ DB_KEYS ∩
// MODULE_FILES——新增模块漏登记即在 check 失败（把"演进税"变成构建护栏）。
const constantsMod = await import(
  new URL('../../background/core/constants.js', import.meta.url).href + '?t=' + Date.now()
);
// v10.7.0 批次2：MODULE_FILES 由 data/storage-registry.js 派生——断言对象
// 改为注册表源（data-store.js 只是消费者，不再含字面量表）
const regSrc = fs.readFileSync(path.join(ROOT, 'data/storage-registry.js'), 'utf-8');
const moduleFileKeys = new Set([...regSrc.matchAll(/^  ([A-Za-z0-9_]+):\s*\{/gm)].map((m) => m[1]));
const dbKeyValues = new Set(Object.values(constantsMod.DB_KEYS));
test('P2：DATA_MODULES 每个 storageKey 均在 DB_KEYS 值集合中', () => {
  const bad = constantsMod.DATA_MODULES.filter((m) => !dbKeyValues.has(m.storageKey)).map(
    (m) => `${m.key}→${m.storageKey}`
  );
  expect(bad, 'storageKey 不在 DB_KEYS（漏登记）:\n  ' + bad.join('\n  ')).toEqual([]);
});
test('P2：DATA_MODULES 每个 storageKey 均在 MODULE_FILES 中', () => {
  const bad = constantsMod.DATA_MODULES.filter((m) => !moduleFileKeys.has(m.storageKey)).map(
    (m) => `${m.key}→${m.storageKey}`
  );
  expect(bad, 'storageKey 不在 data-store MODULE_FILES（漏文件映射）:\n  ' + bad.join('\n  ')).toEqual([]);
});

// v14.28.5：Chrome 规定 fetch 响应超过 30s 未到达即终止 SW（三条件：30s 空闲 /
// 30s fetch 响应 / 5min 单请求）。客户端超时必须严格低于 30000ms，否则超时永远
// 赶不上终止——表现为消息永无应答（发送侧看到 "message port closed"）。
// https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle
test('出站 fetch 超时严格低于 SW 30s 终止阈值', () => {
  const tooLong = Object.entries(constantsMod.PERF_CONFIG)
    .filter(([k, v]) => /^fetchTimeout\w+Ms$/.test(k) && typeof v === 'number' && v >= 30000)
    .map(([k, v]) => `${k}=${v}ms`);
  expect(tooLong, '以下超时 ≥30000ms（会被 SW 终止抢先）:\n  ' + tooLong.join('\n  ')).toEqual([]);
});

// ============ 10. vitest include 清单自检（v14.2.0，补充轮 P0-3） ============
// 显式清单漏加新测试文件时 npm test 静默不跑且门禁全绿——把约定升级为不变量。
const vitestCfgSrc = fs.readFileSync(path.join(ROOT, 'vitest.config.js'), 'utf-8');
const declaredSuites = [...vitestCfgSrc.matchAll(/'(tests\/(?:unit|integration)\/test-[^']+\.mjs)'/g)].map((m) => m[1]);
const onDiskSuites = collectJs(path.join(ROOT, 'tests/unit'), [])
  .concat(collectJs(path.join(ROOT, 'tests/integration'), []))
  .map((f) => 'tests/' + path.relative(path.join(ROOT, 'tests'), f).replace(/\\/g, '/'))
  .filter((f) => /test-[^/]+\.mjs$/.test(f))
  .sort();
test('vitest include 清单覆盖全部测试文件（漏登记 = 静默不跑）', () => {
  const missing = onDiskSuites.filter((f) => !declaredSuites.includes(f));
  expect(missing, '漏加 vitest.config.js include 的测试文件:\n  ' + missing.join('\n  ')).toEqual([]);
});

// ============ 11. SITE_SCRIPT_FILES 真单源（v14.2.0，补充轮 P0-4） ============
// 此前 manifest js 清单与 site-scripts.js 各一份手工副本（零测试守护）——
// 漂移时内置站静态注入与自定义站动态注册一半失灵且 check 全绿。
// v14.28.5：content_scripts 按站点拆分为多条后，断言从"全等单条清单"改为三点：
//   ① 并集 == SITE_SCRIPT_FILES（不多不少；SITE_SCRIPT_FILES 仍是动态注册单源）
//   ② 每条都含完整公共前缀且顺序正确（shared → default → index → tracker）
//   ③ 每条至多 1 个站点 adapter，且每个站点 adapter 恰好出现在一条
// 依据：Chrome 内容脚本性能指南（每页只应注入该页需要的脚本）。
test('manifest content_scripts 覆盖 SITE_SCRIPT_FILES（按站点拆分后的单源断言）', () => {
  const entries = manifest.content_scripts || [];
  expect(entries.length, '按站点拆分后应有多条 content_scripts').toBeGreaterThan(1);
  const union = [...new Set(entries.flatMap((cs) => cs.js || []))].sort();
  expect(union).toEqual([...siteScriptsMod.SITE_SCRIPT_FILES].sort());
  const COMMON = [
    'shared/patterns.js',
    'shared/msg.js',
    'shared/escape.js',
    'adapters/default.js',
    'adapters/index.js',
    'content/tracker.js'
  ];
  const problems = [];
  for (const cs of entries) {
    const js = cs.js || [];
    const host = (cs.matches || [])[0];
    for (const f of COMMON) if (!js.includes(f)) problems.push(`${host} 缺 ${f}`);
    if (js.indexOf('adapters/default.js') > js.indexOf('adapters/index.js'))
      problems.push(`${host} 顺序错：default 必须在 index 之前`);
    if (js.indexOf('adapters/index.js') > js.indexOf('content/tracker.js'))
      problems.push(`${host} 顺序错：index 必须在 tracker 之前`);
    const siteAdapters = js.filter((f) => f.startsWith('adapters/sites/'));
    if (siteAdapters.length > 1) problems.push(`${host} 注入了多个站点 adapter：${siteAdapters.join(',')}`);
  }
  for (const f of siteScriptsMod.SITE_SCRIPT_FILES.filter((x) => x.startsWith('adapters/sites/'))) {
    const n = entries.filter((cs) => (cs.js || []).includes(f)).length;
    if (n !== 1) problems.push(`${f} 出现在 ${n} 条 content_scripts（应为 1）`);
  }
  expect(problems, '拆分后注入面异常:\n  ' + problems.join('\n  ')).toEqual([]);
});

// v14.28.5：注册时机收敛——registerContentScripts 的 persistAcrossSessions
// 默认 true（注册项跨 SW/浏览器重启保留），故 SW 顶层每次唤醒重扫是纯开销
// （一次规则存储读 + 一次 getRegisteredContentScripts IPC，对已注册站点必然空转）。
// 调用点必须锚定 onInstalled / onStartup / 规则保存三处。
test('站点脚本同步不在 SW 顶层，锚定 onInstalled/onStartup', () => {
  const sw = fs.readFileSync(path.join(BG, 'service-worker.js'), 'utf-8');
  expect(/^syncSiteScripts\(\)/m.test(sw), 'SW 顶层不应再直接调用 syncSiteScripts()').toBe(false);
  expect(sw.includes('chrome.runtime.onStartup.addListener(syncSiteScriptsSafe)')).toBe(true);
  const installedAt = sw.indexOf('chrome.runtime.onInstalled.addListener');
  expect(installedAt >= 0).toBe(true);
  expect(sw.slice(installedAt, installedAt + 600).includes('syncSiteScriptsSafe()')).toBe(true);
});

// v14.11 B5（报告 B/C/D 三报共振）：扩展页 HTML 重复 id 门禁——getElementById
// 恒取首个，重复 id 即"后写控件永久死亡"（ruleList 双写曾致规则管理面板恒空
// 24 天无人发现，HTML 层此前零自动化校验）。扫描全部页面目录的 *.html。
test('P2：扩展页 HTML 重复 id 为零（重复 = 后写控件静默死亡）', () => {
  const PAGE_DIRS = ['popup', 'options', 'dashboard', 'freegames', 'hub', 'welcome', 'sidepanel'];
  const htmlFiles = [];
  for (const dir of PAGE_DIRS) {
    const dirPath = path.join(ROOT, dir);
    if (!fs.existsSync(dirPath)) continue;
    for (const f of fs.readdirSync(dirPath)) {
      if (f.endsWith('.html')) htmlFiles.push(path.join(dir, f));
    }
  }
  expect(htmlFiles.length, '页面 HTML 文件应存在').toBeGreaterThan(0);
  const offenders = [];
  for (const f of htmlFiles) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf-8');
    const seen = new Map();
    for (const m of src.matchAll(/\sid="([^"]+)"/g)) {
      const id = m[1];
      if (seen.has(id)) offenders.push(`${f}: id="${id}" 重复（首见行 ${seen.get(id)}）`);
      else seen.set(id, (src.slice(0, m.index).match(/\n/g) || []).length + 1);
    }
  }
  expect(
    offenders,
    '以下 HTML 存在重复 id（getElementById 恒取首个 → 后写控件死亡）:\n  ' + offenders.join('\n  ')
  ).toEqual([]);
});

// v14.12 B5（报告 B P2-07）：reset/flush 对称性——resetInMemoryCaches 与
// flushAllCaches 是同一事实集（内存缓存模块）的两侧，函数名单侧新增即
// "一侧清了另一侧没落盘/没清"的漂移信号。
test('P2：resetInMemoryCaches 与 flushAllCaches 模块函数对称（除白名单）', () => {
  const resetSrc = fs.readFileSync(path.join(ROOT, 'background/storage/reset.js'), 'utf-8');
  const flushSrc = fs.readFileSync(path.join(ROOT, 'background/storage/flush.js'), 'utf-8');
  const resets = new Set((resetSrc.match(/reset[A-Z][a-zA-Z]*\(\)/g) || []).map((s) => s.slice(0, -2)));
  const flushes = new Set((flushSrc.match(/flush[A-Z][a-zA-Z]*\(\)/g) || []).map((s) => s.slice(0, -2)));
  resets.delete('resetInMemoryCaches');
  flushes.delete('flushAllCaches');
  // 白名单：reset 侧含非缓存模块的状态重置（规则/设置缓存），flush 侧无需对应
  // 白名单：reset 侧含非缓存模块的状态重置（规则/设置缓存），flush 侧无需对应；
  // resetDownloadUrlsMemory 走 createDebouncedStore 自调度落盘，无 flush 对应
  const RESET_ONLY = new Set([
    'resetRulesCache',
    'resetSettingsCache',
    'resetBehaviorState',
    'resetOutboundAudit',
    'resetDownloadUrlsMemory', // v14.12 B5：自调度防抖写
    'resetBehaviorMemory', // v14.12 B5：行为日志经 dataStore 直写，无防抖 flush 对应
    'resetSearchCache', // v14.12 B5：搜索缓存 schedulePersist 自调度（1s 写穿）
    'resetLlmCache', // v14.12 B5：LLM 缓存直写 dataStore（写失败仅丢缓存）
    'resetSiteHealth' // v14.12 B5：站点健康直写 dataStore
  ]);
  // flush 侧含非内存模块的落盘（profile 防抖合并），reset 侧无需对应
  const FLUSH_ONLY = new Set(['flushProfiles', 'flushWrongReports']);
  for (const f of flushes) {
    const counterpart = 'reset' + f.slice(5);
    expect(
      resets.has(counterpart) || FLUSH_ONLY.has(f),
      `flush.js 有 ${f} 但 reset.js 无 ${counterpart}（或加入 FLUSH_ONLY 白名单）`
    ).toBe(true);
  }
  for (const r of resets) {
    if (RESET_ONLY.has(r)) continue;
    const counterpart = 'flush' + r.slice(5);
    expect(
      flushes.has(counterpart) || FLUSH_ONLY.has(r),
      `reset.js 有 ${r} 但 flush.js 无 ${counterpart}（或加入 RESET_ONLY 白名单）`
    ).toBe(true);
  }
});

// v14.12 B9（报告 D §2.2）：DB_KEYS ⊆ STORAGE_MODULES 键集合——constants.js
// 的 DB_KEYS 是手维护第二份键名清单，与注册表漂移即"幽灵存储模块"
test('P2：DB_KEYS 全部在 STORAGE_MODULES 中（防手维护键表漂移）', async () => {
  const { DB_KEYS } = await import('../../background/core/constants.js');
  const { STORAGE_MODULES } = await import('../../data/storage-registry.js');
  const registryKeys = new Set(Object.keys(STORAGE_MODULES));
  // v14.12 B5：legacy 豁免——MANUAL_MAPPINGS 是 storage.local 旧版模块
  //（无 OPFS 文件，LEGACY_BACKUP_KEYS 已显式备份配对），非注册表漂移
  const DB_KEYS_ALLOWLIST = new Set(['manualMappings']);
  const missing = Object.keys(DB_KEYS).filter(
    (k) => !registryKeys.has(DB_KEYS[k]) && !DB_KEYS_ALLOWLIST.has(DB_KEYS[k])
  );
  expect(
    missing,
    'DB_KEYS 以下键不在 STORAGE_MODULES（注册表单源被绕过）:\n  ' +
      missing.map((k) => `${k} → ${DB_KEYS[k]}`).join('\n  ')
  ).toEqual([]);
});

// v14.12 B9（报告 D §2.2）：__GR_SETTINGS_UTILS__ 导出 vs 全仓调用点一致性
//——调用不存在的导出（悬空 API，D-P0-4 applyPageTheme 型）即静默失效
test('P2：settings-utils 调用点全部存在于导出集合（防悬空 API 复发）', () => {
  const sutSrc = fs.readFileSync(path.join(ROOT, 'shared/settings-utils.js'), 'utf-8');
  // settings-utils 是经典脚本（IIFE 挂 globalThis），导出面 = 挂载对象字面量的键
  //（D-P0-4 型悬空 API 的正解是单源实现，本断言防"调用先于实现"复发）
  const mount = sutSrc.match(/__GR_SETTINGS_UTILS__ = \{([\s\S]*?)\n  \};/);
  expect(mount, 'settings-utils 挂载对象应可解析').toBeTruthy();
  const exported = new Set(
    [...(mount ? mount[1].matchAll(/([a-zA-Z]+)(?:\s*:|,|$)/gm) : [])].map((m) => m[1]).filter(Boolean)
  );
  const callers = [
    'popup/popup.js',
    'dashboard/dashboard.js',
    'freegames/freegames.js',
    'hub/hub.js',
    'sidepanel/sidepanel.js',
    'options/options.js'
  ];
  const offenders = [];
  for (const f of callers) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf-8');
    for (const m of src.matchAll(/(?:__GR_SETTINGS_UTILS__|settingsUtils)\.([a-zA-Z]+)/g)) {
      const fn = m[1];
      if (!exported.has(fn)) offenders.push(`${f}: settings-utils.${fn} 不存在（悬空调用）`);
    }
  }
  expect(offenders, '悬空 settings-utils 调用:\n  ' + offenders.join('\n  ')).toEqual([]);
});

// v14.15.0（功能报告 O9）：E2E MOCK_RE 覆盖审计——生产源码中的出站 URL 字面量
// 必须被 MOCK_RE 拦截或在豁免表（纯链接非 fetch）。历史三漏（v14.8.0 教训④：
// appreviews/商店页回退/Bing）+ 本次实测第四漏（steam250.com/top250）证明人工
// 维护不可靠：新端点忘加 MOCK_RE = E2E 假绿（回放结果随真网络漂移）。
// Outbound-URL literals in production source must be intercepted by MOCK_RE or
// be on the href-only exemption list; a new endpoint without MOCK_RE = false-green E2E.
test('P2：出站 URL 字面量 ⊆ MOCK_RE 拦截域 ∪ 豁免表（E2E 离线确定性契约）', async () => {
  const { MOCK_RE } = await import('../e2e/helpers.mjs');
  // 豁免表两级：①纯链接主机（从不 fetch）②纯链接 URL 前缀（store 域内
  // 有 fetch 有链接两类路径——/search /news /tags 仅作深链，/app /api 会被
  // fetch 故不在前缀表）。新增出站 fetch 域不得入豁免——须加 MOCK_RE + fixtures。
  const HREF_ONLY_HOSTS = new Set([
    'github.com', // issue 反馈链接/仓库外链
    'steamdb.info', // 浮窗 steamdb 外链
    'store.epicgames.com', // 限免深链
    'isthereanydeal.com', // 裸域跳转（实际 fetch 走 api.isthereanydeal.com，已拦截）
    'www.gamer520.com', // 站内搜索深链（searchUrl 模板）
    'www.gamers520.com',
    'www.xdgame.com',
    'www.xianyudanji.gg',
    'club.steam250.com', // v14.22.0/v14.22.1：steam250 游戏页/排名行深链（后台快照 fetch 走 steam250.com/top250，已在 MOCK_RE）
    'localhost', // 测试/开发
    'www.w3.org' // v15 阶段 3：W3C 命名空间 URI（preact 内部 createElementNS 常量，非出站请求）
  ]);
  const HREF_ONLY_PREFIXES = [
    'https://store.steampowered.com/search', // 候选面板"在 Steam 网页搜索"链接
    'https://store.steampowered.com/news/', // 浮窗更新徽章深链
    'https://store.steampowered.com/tags/' // 浮窗标签点击深链
  ];
  const dirs = ['background', 'content', 'shared', 'adapters', 'data'];
  const urlRe = /https?:\/\/[a-zA-Z0-9.-]+(?:\/[a-zA-Z0-9._/-]*)?/g;
  const offenders = [];
  for (const dir of dirs) {
    for (const file of collectJs(path.join(ROOT, dir), [])) {
      const src = fs.readFileSync(file, 'utf-8');
      for (const m of src.matchAll(urlRe)) {
        const url = m[0].replace(/\/$/, '');
        let host;
        try {
          host = new URL(url).hostname;
        } catch {
          continue; // 非法形态（如注释中被截断）忽略
        }
        if (HREF_ONLY_HOSTS.has(host)) continue;
        if (HREF_ONLY_PREFIXES.some((p) => url === p || url.startsWith(p))) continue;
        // 尾斜杠基常量形态（ENDPOINTS 基址 + fetch 时拼路径）放行：MOCK_RE
        // 按带斜杠路径匹配，基址字面量本身不带尾路径
        if (MOCK_RE.test(url) || MOCK_RE.test(url + '/')) continue;
        offenders.push(`${path.relative(ROOT, file)}: ${url}（host=${host} 不在 MOCK_RE 且未豁免）`);
      }
    }
  }
  expect(
    offenders,
    '出站 URL 未被 E2E MOCK 覆盖（新端点须同步 MOCK_RE + fixtures，否则 E2E 假绿随真网络漂移）:\n  ' +
      offenders.join('\n  ')
  ).toEqual([]);
});

// ============ v14.42.8：welcome.js TDZ 行序守卫（铁律 4 漏报面收口） ============
// 放回案例：ensureWlPreact 的 let 绑定定义移回 changelog 渲染块之后——
// 无条件常显后顶层执行流先过渲染块，同步读 let 触发 TDZ ReferenceError，
// 更新日志恒空（现网实证：用户报告"重载后日志为空"+ welcome-probe pageerror）。
// 此前 test-integrity 的 TDZ 扫描器对"异步回调内引用后置 let"不可见——本用例
// 用行序断言补齐该漏报面（var 提升放回 = 消灭 TDZ = 用例红，验证放回可检出）。
test('welcome.js：ensureWlPreact 定义行须先于首次调用行（TDZ 行序守卫，v14.42.8）', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../welcome/welcome.js', import.meta.url), 'utf8');
  const defLine = src.indexOf('let wlStatusPreact = null;');
  const varLine = src.indexOf('var wlStatusPreact'); // var 提升放回形态（变异面）须判红
  expect(varLine).toEqual(-1); // let 不得降级为 var（放回即红）
  const firstCall = src.indexOf('void ensureWlPreact()');
  expect(defLine).toBeGreaterThan(-1);
  expect(firstCall).toBeGreaterThan(-1);
  expect(defLine, 'ensureWlPreact 定义须先于首次调用（TDZ 行序）').toBeLessThan(firstCall);
});

// ============ v14.43.1（复审 P3-3）：扩展页零裸 fetch（出站一律走后台 action） ============
// 放回案例：options 设置页"测试 LLM 连接"页面裸 fetch——无超时（端点挂起则
// "测试中..."永驻）且绕过远程端点 https/非私有地址准入（Bearer 密钥可发往 http/
// 内网地址）。v14.2.0 已把 ITAD Key 测试改走后台 TEST_ITAD_KEY，本用例把该口径
// 固化为全页面层不变量：popup/options/dashboard/hub/freegames/welcome/sidepanel
// 的 .js/.mjs 不得出现 fetch( 调用（出站单源 = background/core/utils.js
// fetchWithTimeout：SSRF 校验/限速/审计/超时）。
test('扩展页面层零裸 fetch（出站一律经后台 action，v14.43.1）', () => {
  /** @param {string} dir @returns {string[]} */
  const walk = (dir) =>
    fs.readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) return walk(full);
      return /\.(m?js)$/.test(name) ? [full] : [];
    });
  const offenders = [];
  let scanned = 0;
  for (const d of ['popup', 'options', 'dashboard', 'hub', 'freegames', 'welcome', 'sidepanel']) {
    const dir = path.join(ROOT, d);
    if (!fs.existsSync(dir)) continue;
    for (const f of walk(dir)) {
      scanned++;
      fs.readFileSync(f, 'utf-8')
        .split('\n')
        .forEach((ln, i) => {
          if (/^\s*(\/\/|\*)/.test(ln)) return; // 注释行不计
          if (/\bfetch\s*\(/.test(ln)) offenders.push(`${path.relative(ROOT, f)}:${i + 1}: ${ln.trim().slice(0, 100)}`);
        });
    }
  }
  expect(scanned, '页面层应扫描到文件（结构哨兵）').toBeGreaterThan(30);
  expect(offenders, '页面层裸 fetch（须改走后台 action → fetchWithTimeout）:\n  ' + offenders.join('\n  ')).toEqual([]);
});
