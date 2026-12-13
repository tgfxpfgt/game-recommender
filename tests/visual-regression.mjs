/**
 * 游戏雷达 Game Radar - UI 视觉回归 / Visual Regression
 *
 * v7.3.0：对扩展页（popup/options/dashboard）截图并与基线 pixelmatch 对比——
 * UI 布局/样式回归（如面板逃逸、样式丢失）可被直接抓到。
 * 基线存 tests/visual/baseline/（提交入库）；差异输出 tests/visual/diff/。
 * v14.43.1（复审 P2-4）：① 全部基线页额外断言启动零 pageerror（脚本启动期
 * 抛错未必改变首屏像素）；② 新增启动冒烟页（welcome/sidepanel/hub/freegames
 * ——内容随数据/版本漂移不做像素基线，只断言零 pageerror + 关键容器就绪）。
 * Run: npm run visual            （对比基线，超过阈值非零退出）
 *       npm run visual -- --update（重新生成基线——主题变更后使用）
 * v14.39.0：基线去版本号——截图前把 #extVersion 中性化为固定占位（popup 头部
 * 显示 vX.Y.Z 曾随每次 bump 全基线漂移，playbooks §7"visual 基线版本号"重钉
 * 负担退役；本地 gate:fast 跑在 bump 前而 CI 在 bump 后的错位红随之消失）。
 * v14.39.0: version text neutralized before screenshots — bump no longer
 * churns every baseline (fixes the gate:fast-pre-bump vs CI-post-bump skew).
 */
import { chromium } from 'playwright-core';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootSmokeVerdict } from './helpers/boot-smoke.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// v14.43.1（复审 P2-4）：默认被测对象 = **dist 构建产物**（与 E2E 同口径：验收对象
// 是用户实际装载的东西）。此前默认是仓库根（源码树）——① gate:fast 在 build 之前
// 跑 visual 时测的是陈旧 dist 之外的另一套代码路径；② 源码树形态下页面 .mjs
// 组件的裸包名 preact 无法解析、状态区全部静默空白（启动冒烟必红——这是源码形态
// 的既有限制，见 tracker.js 源码树横幅）。`GR_EXTENSION_DIR=.` 可显式切回源码树。
// v15：GR_EXTENSION_DIR 覆盖（被测扩展目录可换）
const EXTENSION_DIR = path.resolve(ROOT, '..', process.env.GR_EXTENSION_DIR || 'dist');
const BASELINE_DIR = path.join(ROOT, 'visual', 'baseline');
const DIFF_DIR = path.join(ROOT, 'visual', 'diff');
// 超过 0.5% 像素差异视为回归（抗字体抗锯齿/亚像素抖动）
const MAX_DIFF_RATIO = 0.005;
// v14.11 B11（报告 A W3）：单主题阈值放宽——ios17 用 system-ui 字体，抗锯齿
// 随 Windows DPI/Chromium 渲染引擎更新**日级稳定漂移**（0.61% × 2 次复现实
// 测），固定字体主题（steam/cyberpunk/morandi）不受影响维持 0.5%
const DIFF_RATIO_OVERRIDES = { ios17: 0.01 };
const thresholdFor = (base) => {
  for (const [prefix, t] of Object.entries(DIFF_RATIO_OVERRIDES)) {
    if (base.startsWith(prefix)) return t;
  }
  return MAX_DIFF_RATIO;
};

const UPDATE = process.argv.includes('--update');
// v9.1.0：默认 bundled Chromium（Chrome for Testing）；E2E_CHANNEL=chrome 用系统 Chrome
const CHANNEL = process.env.E2E_CHANNEL || 'chromium';
const userDataDir = path.join(ROOT, '.visual-profile');

const PAGES = [
  // v8.2.0：多主题基线；v9.2.0：代表主题（深色工业/浅色扁平/终端/莫兰迪）
  // 覆盖皮肤系统浅色分支；popup/dashboard 保持默认主题
  // v9.1.0：交互态基线——popup 全部分组展开 / options 过滤面板
  {
    name: 'popup',
    url: 'popup/popup.html',
    viewport: { width: 420, height: 620 },
    themes: ['steam'],
    states: [
      {
        name: 'expanded',
        prep: async (page) => {
          await page.evaluate(() => document.querySelectorAll('details.popup-section').forEach((d) => (d.open = true)));
          await page.waitForTimeout(300);
        }
      }
    ]
  },
  {
    name: 'options',
    url: 'options/options.html',
    viewport: { width: 1280, height: 800 },
    // v14.40.0（用户指令 4：测试偷懒加速）——基线只留默认主题 steam：多主题
    // 基线此前 11 张/次截图+对比 ~16s，主题 CSS 变量块由 themes-data 单源
    // 构建期生成（结构同源），主题回归风险集中在变量块（build 产物），非
    // 布局面。非默认主题回归由"改主题数据时手动跑 --update + 抽查"兜底。
    // Baselines keep the default theme only; theme CSS regresses at build-time
    // single source, spot-check manually when theme data changes.
    themes: ['steam'],
    states: [
      {
        name: 'filters',
        prep: async (page) => {
          await page.evaluate(() => document.querySelector('.gr-nav-item[data-panel="filters"]').click());
          // v10.9：等待设置异步填充完成（固定 400ms 在负载下会截到半填充态——
          // minRatingVal 是 GET_SETTINGS 渲染的末段信号，锚定它消除时序抖动）
          await page
            .waitForFunction(
              () => {
                const el = document.getElementById('minRatingVal');
                return el && /%$/.test(el.textContent || '');
              },
              { timeout: 8000 }
            )
            .catch(() => {});
          // v10.9：display:none→block 会重启 panel-in/fadeUp 入场动画（0.18-0.72s
          // 错峰）——等全部动画结束再截图，否则截到中间态（时序抖动根因）
          await page.waitForTimeout(150);
          await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
        }
      }
    ]
  },
  { name: 'dashboard', url: 'dashboard/dashboard.html', viewport: { width: 1280, height: 800 }, themes: ['steam'] }
  // 注：freegames 页为动态限免数据（每次运行内容漂移），不适合像素基线对比
];

// v14.43.1（复审 P2-4）：启动冒烟页——内容随数据/版本漂移、不适合像素基线的
// 三个扩展页，只断言「启动零 pageerror + 关键容器就绪」。此前改这三个目录的
// 脚本在 gate:fast 里零验证：不触发 vitest（test-changed 的跳过前缀）、不在
// visual 触发面、E2E 仅全量门运行——v14.42.10 的 welcome.js TDZ（更新日志空白）
// 正是这样漏出的。
// Boot-smoke pages: no pixel baseline, assert zero page errors plus a ready signal.
const SMOKE_PAGES = [
  {
    name: 'freegames',
    url: 'freegames/freegames.html',
    viewport: { width: 1280, height: 800 },
    // 启动即渲染"正在加载"状态（preact 组件动态装载挂载）——不依赖网络数据到位
    ready: () => {
      const el = document.getElementById('gameList');
      return Boolean(el && (el.children.length > 0 || (el.textContent || '').trim().length > 0));
    }
  },
  {
    name: 'welcome',
    url: 'welcome/welcome.html',
    viewport: { width: 460, height: 720 },
    // 更新记录由 preact 组件（.mjs 动态装载）挂载——子节点 > 0 = 经典脚本与组件链均跑通
    ready: () => {
      const box = document.getElementById('changelogList');
      return Boolean(box && box.children.length > 0);
    }
  },
  {
    name: 'sidepanel',
    url: 'sidepanel/sidepanel.html',
    viewport: { width: 360, height: 640 },
    // 收藏区初始文案"加载中..."由后台往返后改写（空档案 = "暂无收藏"）
    ready: () => {
      const el = document.getElementById('spFavBody');
      return Boolean(el && el.textContent && el.textContent.trim() !== '加载中...');
    }
  },
  {
    name: 'hub',
    url: 'hub/hub.html',
    viewport: { width: 1280, height: 800 },
    // 版本号由经典脚本写入；iframe 由 about:blank 切到子页面
    ready: () =>
      /^v\d+\.\d+/.test((document.getElementById('hubVersion') || {}).textContent || '') &&
      document.getElementById('hubFrame').src !== 'about:blank'
  }
];
// 启动冒烟就绪等待上限（超时 = 容器未就绪，判失败而非跳过）
const SMOKE_READY_TIMEOUT = 8000;

let pass = 0,
  fail = 0;
function report(name, ok, extra = '') {
  if (ok) {
    pass++;
    console.log('  ✅', name);
  } else {
    fail++;
    console.log('  ❌', name, extra);
  }
}

fs.rmSync(userDataDir, { recursive: true, force: true });
fs.mkdirSync(BASELINE_DIR, { recursive: true });
fs.mkdirSync(DIFF_DIR, { recursive: true });

const context = await chromium.launchPersistentContext(userDataDir, {
  channel: CHANNEL,
  headless: false,
  args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`]
});
try {
  // 获取扩展 id（service worker 就绪）
  let extId = null;
  for (let i = 0; i < 30 && !extId; i++) {
    const workers = context.serviceWorkers();
    if (workers.length > 0) extId = new URL(workers[0].url()).host;
    else await new Promise((r) => setTimeout(r, 500));
  }
  if (!extId) {
    console.error('❌ 扩展未加载');
    process.exit(1);
  }
  console.log(
    `视觉回归：扩展 v${JSON.parse(fs.readFileSync(path.join(EXTENSION_DIR, 'manifest.json'), 'utf-8')).version}`
  );

  for (const p of PAGES) {
    const page = await context.newPage();
    // v14.43.1：像素基线页同样收集未捕获异常——脚本启动期抛错（TDZ/引用错误）
    // 未必改变首屏像素，只看 diff 会漏；启动即红。
    const bootErrors = [];
    page.on('pageerror', (e) => bootErrors.push(String((e && e.message) || e)));
    await page.setViewportSize(p.viewport);
    await page.goto(`chrome-extension://${extId}/${p.url}`);
    // 等待渲染稳定（options/dashboard 有异步数据加载）
    await page.waitForTimeout(1500);
    report(`${p.name} 启动零 pageerror`, bootErrors.length === 0, bootErrors[0] || '');
    // v14.39.0：版本号中性化（基线去版本号——见文件头注）
    await page.evaluate(() => {
      const el = document.getElementById('extVersion');
      if (el) el.textContent = 'v0.0.0-visual';
    });
    // 默认态 + 交互态（v9.1.0：states 为附加基线）
    const states = [{ name: null, prep: null }, ...(p.states || [])];
    for (const theme of p.themes) {
      // v14.3.2：主题 CSS 已拆分为 styles/themes/<t>.css 由 applyTheme 动态
      // 注入 <link>——直接 setAttribute 不再加载主题样式，统一走生产同路径
      // applyTheme（ steam 回默认、其余注入对应文件）
      await page.evaluate((t) => {
        const u = globalThis.__GR_SETTINGS_UTILS__;
        if (u && u.applyTheme) u.applyTheme(t);
        else document.body.setAttribute('data-theme', t); // 兜底（页面缺工具文件时）
      }, theme);
      await page.waitForTimeout(300);
      for (const st of states) {
        if (st.prep) await st.prep(page);
        // 截首屏（固定 viewport 尺寸——fullPage 高度随动态内容漂移，无法稳定对比；
        // 布局回归在首屏即可见）
        const shot = await page.screenshot();
        const base = st.name ? `${theme}-${p.name}-${st.name}` : `${theme}-${p.name}`;
        const file = path.join(BASELINE_DIR, base + '.png');
        if (UPDATE) {
          fs.writeFileSync(file, shot);
          report(`${base} 基线已更新`, true);
        } else {
          if (!fs.existsSync(file)) {
            report(`${base} 缺少基线（先跑 npm run visual -- --update）`, false);
            continue;
          }
          const baseImg = PNG.sync.read(fs.readFileSync(file));
          const now = PNG.sync.read(shot);
          const diff = new PNG({ width: baseImg.width, height: baseImg.height });
          const mismatched = pixelmatch(baseImg.data, now.data, diff.data, baseImg.width, baseImg.height, {
            threshold: 0.15
          });
          let ratio = mismatched / (baseImg.width * baseImg.height);
          // v10.9：小差异重试——面板切换动画/字体渲染的时序抖动会产出 1-2% 的
          // 漂移（三次运行失败项漂移、幅度变动实证）；单次重拍仍超阈值才判失败
          const maxDiff = thresholdFor(base);
          if (ratio > maxDiff) {
            await page.waitForTimeout(600);
            const shot2 = await page.screenshot();
            const now2 = PNG.sync.read(shot2);
            const diff2 = new PNG({ width: baseImg.width, height: baseImg.height });
            const mismatched2 = pixelmatch(baseImg.data, now2.data, diff2.data, baseImg.width, baseImg.height, {
              threshold: 0.15
            });
            const ratio2 = mismatched2 / (baseImg.width * baseImg.height);
            if (ratio2 <= maxDiff) {
              report(`${base} 首拍超阈、重拍一致（首拍差异 ${(ratio * 100).toFixed(2)}%，时序抖动）`, true);
              continue;
            }
            ratio = ratio2;
            fs.writeFileSync(path.join(DIFF_DIR, base + '.png'), PNG.sync.write(diff2));
          }
          // v14.39.0 修复：终判阈值用 thresholdFor(base)（此前放宽阈值只作用于
          // 重试触发，终判恒用全局 0.5%——ios17 的 1% 放宽从未生效，日级字体
          // 漂移 0.6% 被误判失败，与本注释宣称语义相悖）
          if (ratio > maxDiff) {
            report(`${base} 与基线差异 ${(ratio * 100).toFixed(2)}%`, false, `(diff: tests/visual/diff/${base}.png)`);
          } else {
            report(`${base} 与基线一致（差异 ${(ratio * 100).toFixed(3)}%）`, true);
          }
        }
      }
    }
    await page.close();
  }
  // 启动冒烟页（v14.43.1）：零 pageerror + 就绪信号；不做像素对比
  for (const sp of SMOKE_PAGES) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.setViewportSize(sp.viewport);
    await page.goto(`chrome-extension://${extId}/${sp.url}`);
    let ready = true;
    try {
      await page.waitForFunction(sp.ready, { timeout: SMOKE_READY_TIMEOUT });
    } catch {
      ready = false;
    }
    const verdict = bootSmokeVerdict(errors, ready, SMOKE_READY_TIMEOUT);
    report(`${sp.name} 启动冒烟（零 pageerror · 容器就绪）`, verdict.ok, verdict.detail);
    await page.close();
  }
} finally {
  await context.close().catch(() => {});
  fs.rmSync(userDataDir, { recursive: true, force: true });
}

console.log(`\n===== 视觉回归结果 =====\n${pass} 通过, ${fail} 失败${UPDATE ? '（基线更新模式）' : ''}`);
process.exit(fail > 0 ? 1 : 0);
