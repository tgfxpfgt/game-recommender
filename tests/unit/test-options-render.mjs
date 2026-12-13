/**
 * 游戏雷达 Game Radar - 设置面板渲染 DOM 单测 / Settings panel render test
 *
 * v14.27.0（P2-4）：Fake DOM 驱动 settings-render.js（回显 / 站点管理 /
 * 站点删除回收权限 / 权重总和），覆盖 options 层此前 0% 的渲染路径。
 * Exercises settings-render.js against a fake DOM: echo, site management,
 * permission revocation on removal, and weight-sum indicator.
 */
import { test, expect } from 'vitest';
import { installPageDom, installPageGlobals } from '../helpers/page-dom.mjs';

const dom = installPageDom();
installPageGlobals(dom);
globalThis.__GR_PREACT__ = dom.preact;
globalThis.window = globalThis;
// Fake 元素的 innerHTML 不参与 textContent 计算，shared/escape.js 的 div 实现
// 无法在此生效——按同一语义提供纯字符串实现 / String-only escape impls
globalThis.escapeHtml = (t) =>
  String(t ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
globalThis.escapeAttr = (t) =>
  String(t ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
// v14.43.1（F4）：safeHref（href 协议白名单）取真实实现——shared/escape.js 单源；
// 导入会顺带替换上文的转义桩（div 实现无法在 Fake DOM 生效），故导入后还原
{
  const keep = { escapeHtml: globalThis.escapeHtml, escapeAttr: globalThis.escapeAttr };
  await import('../../shared/escape.js');
  Object.assign(globalThis, keep);
}

await import('../../options/panels/settings-render.js');
const OPTS = globalThis.__OPTS__;

OPTS.TTL_FIELDS = [
  { id: 'ttlSteamDynamic', key: 'steamDynamic', defaultUnit: 'hours' },
  { id: 'ttlMetaSteam', key: 'metaSteam', defaultUnit: 'days' }
];

/** @type {any} */
let fmOrderSeen = null;
OPTS.renderFmOrder = (order) => {
  fmOrderSeen = order;
};
/** @type {any} */
let rulesSeen = null;
globalThis.__renderRules = (rules) => {
  rulesSeen = rules;
};

const settings = {
  enabled: true,
  showStatusBar: false,
  showDebugPanel: true,
  highlightThreshold: 0.83,
  maxBehaviorLog: 400,
  enableRatingFilter: true,
  minSteamRatingFilter: 65,
  enableRecentFilter: true,
  minRecentSteamRatingFilter: 55,
  ratingFilterMode: 'or',
  enableSortByRating: true,
  badgeVisibility: { score: false },
  maxScanLinks: 321,
  ratingsBatchSize: 75,
  qrImageMaxKb: 1024,
  enableVmFilter: true,
  uiTheme: 'oled',
  filterRules: [{ id: 'x' }],
  weights: {
    clickRate: 0.1,
    downloadRate: 0.15,
    keywordMatch: 0.05,
    steamRating: 0.2,
    playTime: 0.05,
    heat: 0.1,
    sales: 0.05,
    reviews: 0.05,
    appStatDownload: 0.1,
    appStatDetailView: 0.15
  },
  enableRecommendations: true,
  downloadTrackingEnabled: true,
  appStatsEnabled: true,
  qrUnlockEnabled: false,
  xdgridEnabled: true,
  notifyFreeGames: false,
  favoritePriceWatch: true,
  favoriteDiscountThreshold: 85,
  weeklyDigestEnabled: false,
  freeGamesEnabled: true,
  themeAutoSwitch: true,
  uiThemeDay: 'steam',
  uiThemeNight: 'oled',
  uiThemeNightStart: 21,
  uiThemeNightEnd: 8,
  appStatDedupHours: 48,
  appStatDownloadCap: 120,
  appStatDetailViewCap: 90,
  detailFloatExpanded: false,
  detailFloatSide: 'right',
  floatModules: { order: ['tags', 'spy'], chips: false },
  redTitleRating: 90,
  llmConfig: { provider: 'openai', endpoint: 'https://e.example', apiKey: 'k', model: 'm', temperature: 0.42 },
  useLLM: true,
  cacheTtls: { steamDynamic: { value: 6, unit: 'hours' }, metaSteam: 3 },
  enableLog: false,
  logLevel: 'error',
  logRetentionDays: 3,
  logStorage: 'memory',
  maxRuntimeLog: 100,
  autoBackup: false,
  backupIntervalHours: 6,
  maxBackups: 3,
  trackedSites: [],
  steamSiteSearch: []
};

test('renderSettings 回显：标量/滑块/权重/LLM/TTL/日志', () => {
  OPTS.renderSettings(settings);
  const el = (id) => dom.getElementById(id);

  expect(el('enabled').checked).toBe(true);
  expect(el('showStatusBar').checked).toBe(false);
  expect(el('showDebugPanel').checked).toBe(true);
  expect(el('threshold').value).toBe(83);
  expect(el('thresholdVal').textContent).toBe('83%');
  expect(el('minRatingVal').textContent).toBe('65%');
  expect(el('minRecentRatingVal').textContent).toBe('55%');
  expect(el('ratingFilterMode').value).toBe('or');
  // 显式 false 与缺省 true 两种分支
  expect(el('badgeScore').checked).toBe(false);
  expect(el('badgeRecent').checked).toBe(true);
  expect(el('weightClick').value).toBe('10.00');
  expect(el('weightSum').textContent).toBe('1.00');
  expect(fmOrderSeen).toEqual(['tags', 'spy']);
  expect(rulesSeen).toEqual([{ id: 'x' }]);
  expect(el('llmSettings').style.display).toBe('block');
  expect(el('apiKeyRow').style.display).toBe('flex');
  // v14.43.1（UI 真机验证修复）：标签按 0–1 标度（此前误显示百分数 "42.0"，旧断言把错误值锁成基线）
  expect(el('llmTempVal').textContent).toBe('0.4');
  expect(Number(el('llmTemp').value)).toBeCloseTo(42, 6);
  // TTL：对象形态取值 + 旧数字形态补默认单位
  expect(el('ttlSteamDynamic').value).toBe(6);
  expect(el('ttlSteamDynamicUnit').value).toBe('hours');
  expect(el('ttlMetaSteam').value).toBe(3);
  expect(el('ttlMetaSteamUnit').value).toBe('days');
  expect(el('logLevel').value).toBe('error');
  expect(el('maxBackups').value).toBe(3);
});

// v14.43.1（UI 真机验证修复）：回显后滑块手输框（`<id>Input`）须与滑块同步——
// bindRangeNumberInputs 仅在滑块 input 事件后同步，首载/恢复默认/导入配置后
// 手输框一直为空（真机实测 #llmTempInput / #minRatingInput 均空）。
// After renderSettings, each slider's manual number box must mirror the slider
// value; previously they stayed empty until the slider was moved.
test('renderSettings 回显：滑块手输框随回显同步（真实 range/number 元素）', () => {
  const d = dom.realDoc;
  // 清掉首个用例懒建的 div 占位，改用真实 input 元素（querySelectorAll 只认真实树）
  for (const id of ['minRating', 'minRatingInput', 'llmTemp', 'llmTempInput']) {
    const old = d.getElementById(id);
    if (old) old.remove();
  }
  /** @param {string} tag @param {Record<string, string>} attrs */
  const mk = (tag, attrs) => {
    const node = d.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    d.body.appendChild(node);
    return node;
  };
  mk('input', { type: 'range', id: 'minRating', min: '0', max: '95', step: '5' });
  mk('input', { type: 'number', id: 'minRatingInput', step: '5' });
  const tempRange = mk('input', { type: 'range', id: 'llmTemp', min: '0', max: '100', step: '5' });
  const tempInput = mk('input', { type: 'number', id: 'llmTempInput', step: '5' });
  // 无手输框的滑块：不得抛错（getElementById 懒建占位在真实树里不存在）
  mk('input', { type: 'range', id: 'orphanRange', min: '0', max: '10', step: '1' });

  expect(() => OPTS.renderSettings(settings)).not.toThrow();
  expect(d.getElementById('minRating').value).toBe('65');
  expect(d.getElementById('minRatingInput').value).toBe('65');
  // 温度：滑块按 step 吸附后的值与手输框一致（0.42 → 40 或 42，二者均须同值）
  expect(tempInput.value).toBe(String(tempRange.value));
  expect(Number(tempRange.value)).toBeGreaterThan(0);
  expect(d.getElementById('llmTempVal').textContent).toBe('0.4');

  // 清理：移除本用例创建的真实元素与懒建占位，避免影响后续用例的 querySelectorAll
  for (const el of [tempRange, tempInput]) el.remove();
  for (const id of ['minRating', 'minRatingInput', 'orphanRange', 'orphanRangeInput']) {
    const node = d.getElementById(id);
    if (node) node.remove();
  }
});

test('renderSiteManagement：规则行转义/追踪勾选/自定义站点过滤', () => {
  OPTS.siteRules = {
    sites: [
      { key: 'a', name: 'Site <A>', domains: ['a.com'], searchUrl: 'u' },
      { key: 'b', name: 'B', domains: ['b.com'] },
      { key: 'bad', name: 'Bad', domains: 'not-array' }
    ]
  };
  const s = { trackedSites: ['a.com', 'custom.com'], steamSiteSearch: ['a'] };
  OPTS.renderSiteManagement(s);

  const managed = dom.getElementById('siteManageList').innerHTML;
  expect(managed).toContain('Site &lt;A&gt;');
  // v15 阶段 3：Preact 渲染 checked 态——属性断言改 DOM API（checked prop 序列化
  // 形态为引擎实现细节，语义锚定在元素的 checked 值上）
  const aRow = dom.getElementById('siteManageList').querySelector('.track-site-check[data-domain="a.com"]');
  expect(aRow && aRow.checked).toBe(true);
  const aSearch = dom.getElementById('siteManageList').querySelector('.steam-site-check[data-site="a"]');
  expect(aSearch && aSearch.checked).toBe(true);
  expect(managed).toContain('无站内搜索');
  const bRow = dom.getElementById('siteManageList').querySelector('.track-site-check[data-domain="b.com"]');
  expect(bRow && bRow.checked).toBe(false); // 未追踪

  const custom = dom.getElementById('siteList').innerHTML;
  expect(custom).toContain('custom.com');
  expect(custom).not.toContain('a.com');
});

test('删除自定义站点：收缩 trackedSites + 回收该域权限 + 触发自动保存', async () => {
  /** @type {any} */
  let removed = null;
  globalThis.chrome = {
    permissions: {
      /** @param {any} p */
      remove: async (p) => {
        removed = p;
        return true;
      }
    }
  };
  OPTS.siteRules = { sites: [{ key: 'a', name: 'A', domains: ['a.com'] }] };
  const s = { trackedSites: ['a.com', 'custom.com'], steamSiteSearch: [] };
  OPTS.currentSettings = s; // 真实页面中二者同一引用
  let autosaves = 0;
  OPTS.scheduleAutoSave = () => {
    autosaves++;
  };
  OPTS.renderSiteManagement(s); // 本次渲染在 siteList 内产出 .remove-site（onClick prop 直连）

  // v15 阶段 3：Preact 渲染的删除按钮（onClick prop 直连）——真实点击驱动
  const btn = dom.getElementById('siteList').querySelector('.remove-site');
  expect(btn).toBeTruthy();
  btn.click();
  await new Promise((r) => setTimeout(r, 0)); // onClick 内 chrome.permissions.remove 异步落定

  expect(s.trackedSites).toEqual(['a.com']);
  expect(removed).toEqual({ origins: ['http://custom.com/*', 'https://custom.com/*'] });
  expect(autosaves).toBe(1);
  expect(dom.getElementById('siteList').innerHTML).toBe(''); // 重渲染后 custom 清空
});

test('权重总和指示器：1.00 无标记 / 偏差 warn / 严重偏离 bad', () => {
  const ids = [
    'weightClick',
    'weightDownload',
    'weightKeyword',
    'weightSteam',
    'weightPlayTime',
    'weightHeat',
    'weightSales',
    'weightReviews',
    'weightAppStatDownload',
    'weightAppStatDetailView'
  ];
  ids.forEach((id) => (dom.getElementById(id).value = '10'));
  const sum = dom.getElementById('weightSum');
  OPTS.updateWeightSum();
  expect(sum.textContent).toBe('1.00');
  expect(sum.classList.contains('warn')).toBe(false);

  dom.getElementById('weightClick').value = '5'; // 0.95 → warn
  OPTS.updateWeightSum();
  expect(sum.classList.contains('warn')).toBe(true);
  expect(sum.classList.contains('bad')).toBe(false);

  ids.forEach((id) => (dom.getElementById(id).value = '0')); // 0.00 → bad
  OPTS.updateWeightSum();
  expect(sum.classList.contains('warn')).toBe(false);
  expect(sum.classList.contains('bad')).toBe(true);
});

test('toggleApiKeyRow：local 隐藏 API Key 行', () => {
  dom.getElementById('llmProvider').value = 'local';
  OPTS.toggleApiKeyRow();
  expect(dom.getElementById('apiKeyRow').style.display).toBe('none');
});

// v14.43.1（F3）：缓存面板 formatter 的输出经 cache.js trustedHtml() 直入
// dangerouslySetInnerHTML（原始 HTML sink）——rate 须先数值归一、title 属性须 escapeAttr
test('缓存面板 formatter：rate 数值归一 + 新鲜度 title 转义（原始 HTML sink 上游）', async () => {
  await import('../../shared/patterns.js');
  await import('../../options/panels/cache-formatters.js');
  const evil = '<img src=x onerror=alert(1)>';
  // 异型 positiveRate（缓存条目可为字符串/对象）不得把原文注入 HTML
  expect(OPTS.formatRatingBadge(evil)).toContain('暂无');
  expect(OPTS.formatRatingBadge(evil)).not.toContain('<img');
  expect(OPTS.formatRatingBadge({ toString: () => evil })).toContain('暂无');
  expect(OPTS.formatRatingBadge(NaN)).toContain('暂无');
  expect(OPTS.formatRatingBadge(Infinity)).toContain('暂无');
  expect(OPTS.formatRatingBadge(null)).toContain('暂无');
  // valueOf/toString 不对称对象：数值判定通过（95）但字符串化出恶意串——输出必须用归一值 r
  const asymmetric = { valueOf: () => 95, toString: () => evil };
  expect(OPTS.formatRatingBadge(asymmetric)).toContain('95%');
  expect(OPTS.formatRatingBadge(asymmetric)).not.toContain('<img');
  // 合法值（含数字字符串）照常渲染百分比
  expect(OPTS.formatRatingBadge(88)).toContain('88%');
  expect(OPTS.formatRatingBadge('95.5')).toContain('95.5%');

  // 新鲜度 title 含设置值 cacheTtls.*.unit——属性上下文必须转义
  OPTS.currentSettings = { cacheTtls: { metaSteam: { value: 1, unit: `d"><${evil}` } } };
  const html = OPTS.formatModuleFreshness({ meta: true, rating: false });
  expect(html).not.toContain('<img');
  expect(html).toContain('TTL 1d&quot;&gt;&lt;&lt;img'); // " → &quot;  < → &lt;  > → &gt;（载荷含两个 <）
  expect(html).toContain('TTL 1');

  // 下载网址：href 过 safeHref 协议白名单（URL 来自页面可控的点击采集；escapeAttr
  // 只转义不拦伪协议）——非 http(s) 降级为纯文本
  const bad = OPTS.formatDownloadUrls([{ siteName: 'S', url: 'javascript:alert(1)', lastCalled: 0 }], null);
  expect(bad).not.toContain('<a ');
  expect(bad).toContain('javascript:alert(1)'); // 仍可见原文，只是不可点
  const good = OPTS.formatDownloadUrls([], 'https://www.xdgame.com/a?x=1&y=2');
  expect(good).toContain('href="https://www.xdgame.com/a?x=1&amp;y=2"');
  const primaryBad = OPTS.formatDownloadUrls([], 'data:text/html,<b>x</b>');
  expect(primaryBad).not.toContain('<a ');
  expect(primaryBad).toContain('&lt;b&gt;x&lt;/b&gt;');
});
