/**
 * 游戏雷达 Game Radar - 内容脚本公共工具 / Content Common
 *
 * 内容脚本公共工具（转义、站点判定、消息）——ESM 模块，`__GR__` 全局命名空间
 * 已退场（v14.6.3 澄清：模块间依赖由 ESM import 图表达，经典脚本时代的
 * "命名空间 __GR__ 初始化"说法只对仍注入的经典脚本 shared/escape.js 成立）。
 * Namespace init + common utilities (escaping, site, messaging) shared across
 * content-script modules via globalThis.__GR__ (ESM via module-manifest).
 */

import { getCompiledRetrievalRules } from '../../shared/retrieval-vocab.js'; // v14.6.3 R1：词表单源

// 当前站点域名 / Current site domain
function getCurrentDomain() {
  return window.location.hostname;
}

// HTML 转义（动态内容安全）。v3.3.9：shared/escape.js 已由 manifest 注入
// 内容脚本（单点维护）——存在全局实现时复用，缺失时回退本地实现。
// HTML escape (safe dynamic content). Since v3.3.9 shared/escape.js is
// injected into content scripts (single maintenance point); reuse the global
// implementation when present, fall back to the local one otherwise.
// v6.0.0：escapeDiv 惰性创建（模块顶层在 Node 测试环境无 document）
/** @type {HTMLDivElement|null} */
let escapeDiv = null;
/** @param {string} text */
function escapeHtmlLocal(text) {
  escapeDiv = escapeDiv || document.createElement('div');
  escapeDiv.textContent = text || '';
  return escapeDiv.innerHTML;
}
/** @param {string} text */
function escapeAttrLocal(text) {
  // v10.8.1：String 强转（同 shared/escape.js——数字入参不得使防线抛错）
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
const escapeHtml = typeof globalThis.escapeHtml === 'function' ? globalThis.escapeHtml : escapeHtmlLocal;
const escapeAttr = typeof globalThis.escapeAttr === 'function' ? globalThis.escapeAttr : escapeAttrLocal;

// v14.43.1（F4）：href 协议白名单——单源 = shared/escape.js 全局 safeHref（仅
// http(s) 放行，返回归一化绝对 URL，其余空串）；未注入经典脚本的测试环境回退
// 同式本地实现。规则包/页面可控 URL 渲染进 href 前必须过这里（escapeAttr 不拦
// javascript: 伪协议）。此前 tracking.js 自持一份、qr-unlock.js 内联一份。
// href scheme whitelist: single source is the shared global; local fallback
// mirrors it for test environments without the classic script.
/** @param {unknown} raw @param {string} [base] */
function safeHrefLocal(raw, base) {
  if (raw === null || raw === undefined || raw === '') return '';
  try {
    const b = base !== undefined ? base : typeof location !== 'undefined' ? location.href : undefined;
    const u = new URL(String(raw), b);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}
const safeHref = typeof globalThis.safeHref === 'function' ? globalThis.safeHref : safeHrefLocal;

// 相对时间格式化（内容脚本统一实现，替代各浮窗独立实现）
// Relative-time formatting (shared by all content floats)
/** @param {number} timestamp */
function formatRelativeTime(timestamp) {
  if (!timestamp) return '未知';
  const diff = Date.now() - timestamp;
  if (isNaN(diff)) return '未知'; // v10.9.1：异型时间戳兜底（"Invalid Date"/NaN 防线）
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  if (diff < 7 * 86400000) return Math.floor(diff / 86400000) + ' 天前';
  return new Date(timestamp).toLocaleDateString('zh-CN');
}

// 发送行为追踪消息 / Send a behavior-tracking message
// v12 B3：TRACK_EVENT 攒批——窗口或满批一次性发送（大列表滚动时消息风暴
// 治理；click_download 等关键事件仍即时发送不攒批）。
// v14.5.0 B9：阈值单源化（原 500/10 字面量两处内联）——调参改一处生效；
// 不走 settings 键（内容侧热路径读设置得不偿失，铁律 10 成本>收益）。
// Batch thresholds single-sourced (B9); deliberately not a settings key.
const TRACK_BATCH_CONFIG = { windowMs: 500, maxEvents: 10 };

/** @type {Array<object>} */
const trackBatch = [];
/** @type {ReturnType<typeof setTimeout>|null} */
let trackTimer = null;

function flushTrackBatch() {
  if (trackBatch.length === 0) return;
  const batch = trackBatch.splice(0);
  chrome.runtime.sendMessage({ action: 'TRACK_EVENT_BATCH', events: batch }).catch(() => {});
}

/** @param {string} type @param {Record<string, any>} data */
function trackEvent(type, data) {
  const event = { type, url: window.location.href, domain: getCurrentDomain(), ...data };
  if (type === 'click_download') {
    // 关键事件即时发送（攒批会延迟下载统计）
    flushTrackBatch();
    chrome.runtime.sendMessage({ action: 'TRACK_EVENT', data: event }).catch(() => {});
    return;
  }
  trackBatch.push(event);
  if (trackBatch.length >= TRACK_BATCH_CONFIG.maxEvents) {
    flushTrackBatch();
    return;
  }
  if (!trackTimer) {
    trackTimer = setTimeout(() => {
      trackTimer = null;
      flushTrackBatch();
    }, TRACK_BATCH_CONFIG.windowMs);
  }
}

// v14.0.0：页面卸载兜底——500ms 窗口内未发出的行为事件在页面离开前补发
//（pagehide 覆盖关闭/跳转；visibilitychange=hidden 覆盖切后台/最小化）。
// Unload safety net: flush events still inside the 500ms batch window.
try {
  window.addEventListener('pagehide', flushTrackBatch);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushTrackBatch();
  });
} catch {
  /* 非 DOM 环境（单测）忽略 / non-DOM env (unit tests) */
}

// 记录下载站详情页访问（写入下载站网址缓存并更新"上次调用"时间）
// Record a detail-page visit (writes the URL cache + lastAccessed)
/** @param {string} appId @param {string} gameName */
function trackDownloadSiteVisit(appId, gameName) {
  if (!appId) return;
  chrome.runtime
    .sendMessage({
      action: 'TRACK_DOWNLOAD_SITE_VISIT',
      data: {
        appId: String(appId),
        gameName: gameName || '',
        url: window.location.href,
        domain: getCurrentDomain()
      }
    })
    .catch(() => {});
}

// v5.0.0：页面标题清洗链（detail-page 与 tracker 此前逐字重复两份）——
// 去尾部"|中文|下载"等噪声段，返回清洗后的标题（空则原样）。
// v14.6.3 R1：尾段剥离词单源 = shared/retrieval-vocab.js 编译产物。
// Page-title cleaning chain (was duplicated verbatim in detail-page/tracker);
// tail-strip words come from the retrieval vocab since R1.
const __retrieval = getCompiledRetrievalRules();

// v14.8 批次 4（L2 站特清洗覆盖，调研 §3.1）：adapter features 的
// titleCleaningOverride = { stripPrefix?: string[], noiseWordsExtra?: string[] }
// ——个别站标题结构特殊（如 3DM 的"【汉化组】"前缀段）。页面会话级单点：
// page-init 启动时经 setTitleCleaningOverride 注入，cleanPageTitle 自动应用。
// Site-level title-cleaning override from adapter features; injected once at
// page init, applied inside cleanPageTitle.
/** @type {{stripPrefix?: string[], noiseWordsExtra?: string[]}|null} */
let titleCleaningOverride = null;

/** @param {{stripPrefix?: string[], noiseWordsExtra?: string[]}|null} override */
export function setTitleCleaningOverride(override) {
  titleCleaningOverride = override || null;
}

/** 纯应用函数（单测直驱）/ Pure application for unit tests. */
/** @param {string} title @param {Record<string, any>|null} override */
export function applyTitleCleaningOverride(title, override) {
  let t = String(title || '');
  if (!override || !t) return t;
  for (const marker of override.stripPrefix || []) {
    if (typeof marker !== 'string' || !marker) continue;
    const esc = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 前缀段：行首连续出现的标记段（含尾随分隔符）整段剥除
    t = t.replace(new RegExp(`^(?:\\s*${esc}\\s*)+`, 'u'), '');
  }
  for (const word of override.noiseWordsExtra || []) {
    if (typeof word !== 'string' || word.length < 2) continue;
    const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(esc, 'gu'), ' ');
  }
  return t.replace(/\s+/g, ' ').trim();
}

/** @param {string} title */
function cleanPageTitle(title) {
  return applyTitleCleaningOverride(
    (title || '')
      .replace(/[\|\-–—_]\s*[^\|\-–—_]*$/, '')
      .replace(__retrieval.titleTailStripPattern, '')
      .trim(),
    titleCleaningOverride
  );
}

// v14.5.0 B7：chrome.storage.local 读写统一封装（此前 tracker 更新自检等
// 3 处直调）——统一异常静默语义，调用方不再各自 try/catch。
// Unified chrome.storage.local access (was 3 direct call sites in tracker).
/** @param {string} key @returns {Promise<any>} */
async function storageLocalGet(key) {
  try {
    const res = await chrome.storage.local.get(key);
    return res && res[key];
  } catch {
    return undefined;
  }
}
/** @param {string} key @param {any} value @returns {Promise<void>} */
async function storageLocalSet(key, value) {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch {
    /* 存储不可用时静默（不影响主流程） */
  }
}

export {
  getCurrentDomain,
  escapeHtml,
  escapeAttr,
  safeHref,
  formatRelativeTime,
  cleanPageTitle,
  trackEvent,
  trackDownloadSiteVisit,
  storageLocalGet,
  storageLocalSet
};
