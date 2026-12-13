/**
 * 游戏雷达 Game Radar - 发布产物实装验收 / Release artifact boot acceptance
 *
 * v14.43.1（P0 修复配套）：v14.38.0~v14.43.0 的 release zip 装的是源码树——加载后
 * SW/扩展页全部正常而内容管线死（列表页好评率徽章 0 个）。此前全链路没有任何
 * 一步对**用户拿到手的 zip** 做实装验证：E2E 验收的是 dist、release-smoke 只查
 * 文件名。本脚本补上最后一环（发布包 = 唯一交付物 → 验收对象必须是它）：
 *   ① 读回 release zip（逐条 CRC 校验）→ 解压到临时目录；
 *   ② 真实 Chromium 装载该临时目录——启动配方复用 tests/e2e/helpers.mjs
 *      （channel/host-resolver/禁代理同源），MOCK 路由（E2E_MOCK=1）保证离线确定性；
 *   ③ 断言：SW 就绪 → GET/SAVE_SETTINGS 往返 → 列表页好评率徽章 ≥ 1（内容管线活）；
 *   ④ 任一断言失败即非零退出；临时目录/浏览器进程/profile 全部清理。
 * Run: node scripts/package-smoke.mjs [--zip <path>] [--headed]
 *   默认 zip = release/game-recommender-v<package.json version>.zip；默认 headless
 *   （bundled chromium 新 headless 支持扩展；装载失败自动改有头重试一次）。
 * Release flow: npm run release:smoke（release-smoke 静态一致性 → 本脚本实装验收）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertSafeEntryName, readZip } from './zip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---- 参数 / Args ----
const argv = process.argv.slice(2);
const zipIdx = argv.indexOf('--zip'); // 首位即 0——须用 >= 0（曾因 > 0 静默忽略参数 → 假绿）
const forcedHeaded = argv.includes('--headed');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
const explicitZip = zipIdx >= 0 ? argv[zipIdx + 1] : null;
const zipPath = path.resolve(ROOT, explicitZip || `release/game-recommender-v${pkg.version}.zip`);

// 必须先于 helpers 模块加载设置（其 MOCK 常量在 import 时读取）；扩展目录在
// bootOnce 内指向解压目录（EXTENSION_DIR 同为 import 时读取）。
// Must be set before helpers load (read at import time); the extension dir is
// pointed at the extracted copy inside bootOnce.
process.env.E2E_MOCK = '1';

/** 解压 zip 到临时目录（条目名先过 Zip Slip 校验）/ Extract zip to a temp dir. */
function extractToTemp(zipBuf) {
  const entries = readZip(zipBuf);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-pkg-smoke-'));
  for (const e of entries) {
    const rel = assertSafeEntryName(e.name);
    const target = path.join(dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.data);
  }
  return { dir, entries };
}

/** 一次性兜底超时（浏览器/CDP 调用无默认超时）/ One-shot timeout guard. */
function withTimeout(p, ms) {
  let t;
  const timeout = new Promise((r) => (t = setTimeout(() => r({ __timeout: true }), ms)));
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}

async function waitServiceWorker(context, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const sw = context.serviceWorkers().find((w) => /service-worker|background/.test(w.url()));
    if (sw) return new URL(sw.url()).host;
    const got = await withTimeout(
      context.waitForEvent('serviceworker', { timeout: 1500 }).catch(() => null),
      2000
    );
    if (got && got.url()) return new URL(got.url()).host;
  }
  return null;
}

/**
 * 单次实装尝试 / One boot attempt.
 * @param {string} extDir @param {boolean} headless
 * @returns {Promise<{ok: boolean, reason?: string, extId?: string, badgeCount?: number, settings?: string, consoleErrors: string[]}>}
 */
async function bootOnce(extDir, headless) {
  process.env.GR_EXTENSION_DIR = extDir; // helpers.launchOpts() 的装载目录（单源启动配方）
  const helpers = await import(pathToFileURL(path.join(ROOT, 'tests/e2e/helpers.mjs')).href);
  const { chromium } = await import('playwright-core');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-pkg-smoke-profile-'));
  let context;
  let fx;
  try {
    const launched = await withTimeout(
      chromium.launchPersistentContext(profile, { ...helpers.launchOpts(), headless }),
      30000
    );
    if (!launched || launched.__timeout) return { ok: false, reason: '浏览器启动超时（30s）', consoleErrors: [] };
    context = launched;
    await context.route(helpers.MOCK_RE, helpers.routeHandler);
    const extId = await waitServiceWorker(context, 30000);
    if (!extId) return { ok: false, reason: '30s 内未见 Service Worker（扩展未被 Chrome 识别）', consoleErrors: [] };

    const out = { ok: true, headless, extId, consoleErrors: [] };
    // ① 扩展页上下文：设置往返 + 关闭过滤/排序（徽章渲染确定性）
    const popup = await withTimeout(context.newPage(), 10000);
    await popup.goto(`chrome-extension://${extId}/popup/popup.html`, { timeout: 15000 });
    await popup.waitForTimeout(600);
    out.settings = await popup
      .evaluate(async () => {
        const r = await chrome.runtime.sendMessage({ action: 'GET_SETTINGS' });
        const s = (r && r.settings) || null;
        if (!s) return 'GET_SETTINGS 无应答';
        s.enableRatingFilter = false;
        s.enableRecentFilter = false;
        s.enableSortByRating = false;
        const saved = await chrome.runtime.sendMessage({ action: 'SAVE_SETTINGS', settings: s });
        return `往返成功（save success=${!!(saved && saved.success)}）`;
      })
      .catch((e) => '设置往返异常: ' + String(e).slice(0, 120));
    if (!/往返成功/.test(out.settings)) return { ok: false, reason: out.settings, extId, consoleErrors: [] };
    await popup.close().catch(() => {});

    // ② 列表页：好评率徽章 ≥ 1 = 内容管线端到端存活
    fx = await helpers.startFixtureServer();
    const page = await withTimeout(context.newPage(), 10000);
    page.on('console', (m) => {
      if (m.type() === 'error') out.consoleErrors.push(m.text().slice(0, 200));
    });
    await page.goto(fx.FIXTURE_URL, { timeout: 20000 });
    let badgeCount = 0;
    for (let i = 0; i < 60 && badgeCount === 0; i++) {
      await page.waitForTimeout(500);
      badgeCount = await page.evaluate(() => document.querySelectorAll('.gr-rating-badge').length).catch(() => 0);
    }
    out.badgeCount = badgeCount;
    await page.close().catch(() => {});
    if (badgeCount < 1) {
      return {
        ok: false,
        reason: '列表页 30s 内好评率徽章为 0（内容管线未启动）',
        extId,
        consoleErrors: out.consoleErrors
      };
    }
    return out;
  } finally {
    if (context) await context.close().catch(() => {});
    if (fx) fx.server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

async function main() {
  if (!fs.existsSync(zipPath)) {
    console.error(`❌ 发布包不存在：${path.relative(ROOT, zipPath)}（先 npm run package）`);
    process.exit(1);
  }
  const zipBuf = fs.readFileSync(zipPath);
  let extracted;
  try {
    extracted = extractToTemp(zipBuf);
  } catch (e) {
    console.error(`❌ 发布包无法读回/解压：${String(e && e.message ? e.message : e)}`);
    process.exit(1);
  }
  const label = path.basename(zipPath);
  console.log(`▶ 发布产物实装验收：${label}（${extracted.entries.length} 个文件 → 临时目录装载）`);
  let result = null;
  try {
    result = await bootOnce(extracted.dir, !forcedHeaded);
    if (!result.ok && !forcedHeaded) {
      console.log(`  ⚠️ headless 装载未通过（${result.reason}）→ 改有头模式复核`);
      result = await bootOnce(extracted.dir, false);
    }
  } finally {
    fs.rmSync(extracted.dir, { recursive: true, force: true });
  }
  if (result.consoleErrors && result.consoleErrors.length > 0) {
    console.log(`  ℹ️ 列表页 console.error ${result.consoleErrors.length} 条（诊断用，前 3 条）：`);
    result.consoleErrors.slice(0, 3).forEach((e) => console.log(`     - ${e}`));
  }
  if (!result.ok) {
    console.error(`❌ 发布产物实装验收失败：${label} ｜ ${result.reason}`);
    process.exit(1);
  }
  console.log(
    `✅ 发布产物实装验收通过：${label} ｜ SW 就绪、设置往返、列表页好评率徽章 ${result.badgeCount} 个（headless=${result.headless}）`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('❌ 发布产物实装验收异常：', String(e && e.stack ? e.stack : e).slice(0, 600));
    process.exit(1);
  });
}
