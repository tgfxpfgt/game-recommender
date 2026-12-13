/**
 * 游戏雷达 Game Radar - 列表页模块 / List Page Module
 *
 * 页面类型检测、列表项提取、好评率徽章与过滤、推荐高亮、下一页预载。
 * v10.5.2：下一页预载的整页 HTML 解析移入 requestIdleCallback——同步
 * DOMParser 可达数十毫秒，不再与页面渲染/交互竞争主线程。
 * Page-type detection, list-item extraction, rating badges & filtering,
 * recommendation highlighting and next-page prefetch.
 * v10.5.2: next-page HTML parsing defers to requestIdleCallback so the
 * full-page sync DOMParser no longer blocks rendering/interaction.
 */
import * as listBatch from './list-batch.js';
import { _state, applyRatingsResponse, finishRatings, formatQueueStatusText } from './list-state.js';
import * as builder from '../adapters/builder.js';
import * as badges from './badges/core.js';
import * as common from '../core/common.js';
import * as debug from '../core/debug.js';
// v14.26.0 P1-3：URL 判定下沉 core/page-url.js（装载前也要用，避免装载列表域）
import { isDetailPageByUrl, isHomePageUrl, isListPageByUrl } from '../core/page-url.js';
// v14.26.0 P1-6：消息超时单源
import { MSG_TIMEOUT_SHORT_MS } from '../core/timeouts.js';
import { t } from '../../shared/ui-text.js'; // v14.39.0：用户可见文案单源
import { hostMatchesSite } from '../../shared/site-host.js'; // v14.43.1：站点归属单源

export { isDetailPageByUrl, isHomePageUrl, isListPageByUrl };

const dbg = (/** @type {...any} */ ...a) => debug.dbg(...a);

// ============ v14.7 批次 3：未找到/等待徽章点击就地重试 ============
// 点击 = RETRY_GAME_LOOKUP（穿透负缓存单游戏重查，窄化 action 不经 URL
// 索引记录——列表页 sender URL 写入会污染 URL→appId 缓存）。
// Click-to-retry: pierce the negative cache for one game; the narrowed action
// skips URL-index recording (a list-page sender URL would poison the mapping).
const RETRY_THROTTLE_MS = 10000; // 10s/游戏节流（防连点打爆限速）
const retryThrottle = new Map(); // name → 上次尝试时间戳
// v14.13 B7（报告 B P3-04）：只 set 无 delete/cap → 慢泄漏（对照
// api-registry-heal.js HEAL_BACKOFF_MAX=500 纪律）；超限全清（10s 节流窗口
// 语义下全清无害——窗口过后首查必然放行）
const RETRY_THROTTLE_CAP = 500;

/** @param {any} item */
async function retryItem(item) {
  if (!item || !item.name) return;
  // 批次进行中忽略点击（数据即将由推送到达；收尾残留项才需要手动重试）
  const job = _state.ratingsJob;
  if (job && !job.finished) return;
  const now = Date.now();
  const last = retryThrottle.get(item.name) || 0;
  if (now - last < RETRY_THROTTLE_MS) return;
  if (retryThrottle.size >= RETRY_THROTTLE_CAP) retryThrottle.clear();
  retryThrottle.set(item.name, now);
  try {
    const resp = await window.__GR_MSG__.sendMessage({
      action: 'RETRY_GAME_LOOKUP',
      gameName: item.name
    });
    // v14.19.0：手动平台映射条目（platformOnly/mcScore，appId 恒 null）——
    // 渲染平台/MC 徽章（此前落入"仍未找到"分支，映射后重试无效）
    if (resp && (resp.platformOnly || resp.mcScore != null)) {
      badges.removeRatingBadges(item);
      badges.removeWorkingBadge(item);
      badges.prependPlatformBadge(item, resp, (job && job.settings) || {}); // v14.43.0：MC 徽章组开关
      if (job) {
        job.processed.add(item.name);
        job.ratingsByName[item.name] = resp;
      }
      dbg('Steam好评率重查命中（平台条目）:', item.name, '→', resp.platformTag);
    } else if (resp && resp.appId) {
      badges.removeRatingBadges(item); // 未找到徽章共享组标记，重渲染前移除
      badges.removeWorkingBadge(item);
      const settings = (job && job.settings) || {};
      badges.prependBadge(item, resp, settings);
      // 排序/过滤联动：ratingMap/ratingsByName 补录（与新批次同语义）
      if (job) {
        job.processed.add(item.name);
        job.ratingMap[item.name] = resp.positiveRate ?? null;
        job.ratingsByName[item.name] = resp;
      }
      dbg('Steam好评率重查命中:', item.name, '→', resp.appId);
    } else {
      dbg('Steam好评率重查仍未找到:', item.name);
    }
  } catch (e) {
    dbg('Steam好评率重查失败:', String(e));
  }
}
badges.setBadgeRetryHandler(/** @type {() => void} */ (/** @type {unknown} */ (retryItem)));

// ============ v14.16.0 N4：批量重试失败项（自愈优先纪律的批量形态） ============
// 网络恢复后逐个点击失败徽章（20 次）太痛苦——浮条一键串行重试，总量有界
//（≤ RETRY_BATCH_CAP 项/次 + 单飞行守卫 + 既有节流管道复用）。
const RETRY_BATCH_CAP = 20;
let retryBatchRunning = false;

/** 收集待重试目标（纯函数可测）：未找到/失败固化徽章所在 item，cap 截断 */
/** @param {number} cap */
function collectRetryTargets(cap) {
  const job = _state.ratingsJob;
  if (!job) return [];
  const out = [];
  for (const item of job.processItems || []) {
    if (out.length >= cap) break;
    const link = item.link;
    if (!link || !item.name) continue;
    if (!link.querySelector('.gr-badge-notfound')) continue; // 只收未找到项
    const last = retryThrottle.get(item.name) || 0;
    if (Date.now() - last < RETRY_THROTTLE_MS) continue; // 节流中的跳过
    out.push(item);
  }
  return out;
}

/** 批量重试浮条（失败 ≥2 时出现；完成后按剩余量续显或隐藏） */
/** @param {number} count */
function ensureRetryBatchChip(count) {
  let chip = document.getElementById('gr-retry-batch-chip');
  if (count < 2) {
    if (chip) chip.remove();
    return;
  }
  if (!chip) {
    chip = document.createElement('button');
    chip.id = 'gr-retry-batch-chip';
    chip.style.cssText =
      'position:fixed;right:16px;bottom:64px;z-index:2147483600;padding:6px 14px;border:none;' +
      'border-radius:16px;background:rgba(50,54,60,.9);color:#c7d5e0;font-size:12px;cursor:pointer;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.35);font-family:sans-serif;';
    document.body.appendChild(chip);
    chip.addEventListener('click', runRetryBatch);
  }
  chip.textContent = '🔄 重试 ' + count + ' 个未找到项';
}

async function runRetryBatch() {
  if (retryBatchRunning) return;
  const targets = collectRetryTargets(RETRY_BATCH_CAP);
  if (targets.length === 0) {
    ensureRetryBatchChip(0);
    return;
  }
  retryBatchRunning = true;
  const chip = document.getElementById('gr-retry-batch-chip');
  try {
    for (let i = 0; i < targets.length; i++) {
      if (chip) chip.textContent = '🔄 重试中 ' + (i + 1) + '/' + targets.length + '…';
      await retryItem(targets[i]); // 复用单项目标管道（节流/渲染/推送全同）
    }
  } finally {
    retryBatchRunning = false;
    const left = collectRetryTargets(RETRY_BATCH_CAP).length;
    ensureRetryBatchChip(left);
  }
}

// 预载下一页 fetch 的 abort 超时（v14.6.2：具名单点——内容侧不可 import
// background PERF_CONFIG（分层）；防挂起拖垮页面，与消息侧超时独立）
const PRELOAD_ABORT_MS = 15000;

// 预载下一页的启动延迟（v14.34.2 ast-grep 补检：具名单点——原正则对箭头函数
// 首参含逗号的 setTimeout 漏检，本处 2000ms 字面量曾被盲区掩盖）
const PRELOAD_NEXT_PAGE_DELAY_MS = 2000;

// ============ 页面类型检测（URL优先，最可靠） ============
// v14.26.0 P1-3：三个 URL 判定（详情页 / 列表页 / 下载站首页）已下沉至
// core/page-url.js（tracker 装载前与 page-init 分发共用，避免为了纯 URL
// 判断而装载整个列表域）。此处仅 re-export 保持既有调用面。
// The three URL predicates now live in core/page-url.js (metadata + dispatch
// need them before list modules load); re-exported to keep the old surface.

// 智能获取列表项：优先适配器，回退通用链接提取（v3.3.9：回退扫描受
// maxScanLinks 上限保护，防止极端大列表页提取数千项并发请求）
/** @param {any} adapter */
function getListItemsSmart(adapter) {
  const items = adapter.getListItems ? adapter.getListItems() : [];
  if (items.length === 0) {
    const seen = new Set();
    const links = Array.from(document.querySelectorAll('a')).slice(
      0,
      builder.getScanLimit ? builder.getScanLimit() : 500
    );
    links.forEach((a) => {
      const href = a.href || '';
      let p;
      try {
        p = new URL(href, window.location.href).pathname;
      } catch {
        return; // 畸形 href 跳过，不中断整页提取 / skip malformed hrefs
      }
      if (/\/\d+\.html?$/.test(p) || /\/game\/\d+\.html?$/i.test(p)) {
        const text = a.textContent.trim().replace(/\s+/g, ' ');
        if (text.length > 2 && text.length < 200 && !seen.has(href)) {
          seen.add(href);
          items.push({ element: a.closest('li, div, article') || a, link: a, name: text, url: href, titleEl: a });
        }
      }
    });
  }
  return items;
}

// 等待列表项出现（AJAX 延迟渲染页面）：容器一出现即提取，超时返回当前结果
// Wait for list items on AJAX-rendered pages; resolve on the first non-empty
// extraction (with debounce) or after the timeout.
/** @param {any} adapter @param {number} timeoutMs */
function waitForListItems(adapter, timeoutMs) {
  const limit = timeoutMs || 4000;
  return new Promise((resolve) => {
    /** @type {ReturnType<typeof setTimeout>|null} */
    let timer = null;
    /** @type {MutationObserver|null} */
    let observer = null;
    /** @type {ReturnType<typeof setTimeout>|null} */
    let debounceTimer = null;
    /** @type {any[]} */
    let lastItems = [];
    const finish = (/** @type {any[]} */ its) => {
      if (observer) observer.disconnect();
      if (timer) clearTimeout(timer);
      if (debounceTimer) clearTimeout(debounceTimer);
      resolve(its);
    };
    const check = () => {
      const its = getListItemsSmart(adapter);
      if (its.length > 0) {
        finish(its);
        return;
      }
      lastItems = its;
    };
    observer = new MutationObserver(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(check, 200);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    timer = setTimeout(() => finish(lastItems), limit);
    check(); // 立即先查一次（列表可能已渲染完）
  });
}

// ============ 列表页功能 ============
// v9.3.0：站点规则失效告警（每页一次）——列表项提取为 0 且站点被追踪时，
// 上报后台日志（站点改版致选择器静默失效时可感知）
let siteAlertSent = false;
/** @param {any} adapter */
function maybeReportAdapterIssue(adapter) {
  if (siteAlertSent || !adapter || !adapter.key) return;
  siteAlertSent = true;
  try {
    window.__GR_MSG__
      .sendMessage(
        {
          action: 'SITE_ADAPTER_ALERT',
          siteKey: adapter.key,
          host: window.location.hostname,
          url: window.location.href
        },
        null,
        { timeout: MSG_TIMEOUT_SHORT_MS }
      )
      .catch(() => {});
  } catch {
    /* 上报失败不影响页面 */
  }
}

/** @param {any} adapter @param {any[]} items @param {Record<string, any>} settings */
function trackListView(adapter, items, settings) {
  common.trackEvent('view_list', { itemCount: items.length, page: window.location.href });
  if (items.length === 0 && adapter && adapter.key) maybeReportAdapterIssue(adapter);

  // 关键词过滤（v6.4.7 通用化）：请求推荐/好评率之前移除标题命中关键词的游戏
  let filteredItems = items;
  if (settings.enableVmFilter) {
    filteredItems = applyVmFilter(items, settings);
  }

  filteredItems.forEach((/** @type {any} */ item) => {
    item.link.addEventListener('click', () => {
      common.trackEvent('click_detail', { gameName: item.name, gameUrl: item.url });
    });
  });

  // v4.1.0：封面 appId 提取延迟化（fireBatch 内对批内名字惰性提取，不再
  // 全量扫描）；推荐请求并入批次调度（fireBatch 并发，滚动批次自动获得
  // 推荐徽章）。首屏提取成本从 O(全部 item) 降至 O(批大小)。
  listBatch.requestSteamRatings(filteredItems, settings);

  // 预载下一页：提前预热下一页的 Steam 缓存
  preloadNextPage();
}

// v6.4.7：通用关键词过滤（旧虚拟机版过滤扩展）——从 items 移除标题命中
// 关键词的游戏项并从 DOM 删除。防误报：exact 模式要求关键词与标题的某个
// 分段完全相等（按分隔符拆分），避免虚拟机误伤虚拟主机类子串。
// Generic title-keyword filter (exact mode avoids false positives).
/** @param {any[]} items @param {Record<string, any>} settings */
function applyVmFilter(items, settings) {
  const raw =
    settings.filterKeywords ||
    (Array.isArray(settings.vmFilterKeywords) ? settings.vmFilterKeywords.join(',') : '') ||
    '虚拟机板,虚拟机';
  const kws = String(raw)
    .split(/[,，、;；\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
  const mode = settings.filterMatchMode || 'contains';
  // v6.4.8：规则列表优先——每条 {keyword, exclude}：命中关键词且不命中
  // 排除词才过滤（如 {keyword:'虚拟机', exclude:'非虚拟机'}）
  const rules = Array.isArray(settings.filterRules)
    ? settings.filterRules
        .map((/** @type {any} */ r) => ({
          k: String(r.keyword || '')
            .trim()
            .toLowerCase(),
          x: String(r.exclude || '')
            .trim()
            .toLowerCase()
        }))
        .filter((/** @type {any} */ r) => r.k)
    : [];
  const kept = [];
  let removed = 0;
  for (const item of items) {
    const name = (item.name || '').toLowerCase();
    const kwHit = (/** @type {string} */ k) =>
      mode === 'exact'
        ? name.split(/[|｜×•·\-\s]+/).some((/** @type {string} */ seg) => seg === k) ||
          name.startsWith(k) ||
          name.endsWith(k)
        : name.includes(k);
    // 规则命中（含排除词防误报）；无规则时回退简单关键词列表
    const hit =
      rules.length > 0
        ? rules.some(
            (/** @type {{k: string, x?: string}} */ { k, x }) =>
              kwHit(k) && !(x && (name.includes(x) || name.startsWith(x) || name.endsWith(x)))
          )
        : kws.some(kwHit);
    if (hit) {
      // 从 DOM 移除（优先移除栅格列容器以避免留空，与好评率过滤共用逻辑）
      badges.removeItemFromDom(item);
      removed++;
    } else {
      kept.push(item);
    }
  }
  if (removed > 0) {
    dbg(`🚫 关键词过滤：移除 ${removed} 个游戏项，保留 ${kept.length} 个`);
  }
  return kept;
}

// ============ 预载下一页 / Preload Next Page ============
let preloadedNextPage = false;

function preloadNextPage() {
  if (preloadedNextPage) return; // 每页仅预载一次
  preloadedNextPage = true;

  // 延迟 2 秒执行，确保当前页渲染和 API 请求优先完成
  setTimeout(async () => {
    try {
      const nextUrl = findNextPageUrl();
      if (!nextUrl) {
        dbg('预载：未找到下一页链接');
        return;
      }

      dbg(`预载下一页: ${nextUrl}`);

      // v3.4.0：安全加固——仅同源请求（分页链接来自页面 DOM，恶意页面可
      // 指向内网地址）+ 15s 超时（防挂起拖垮页面）；响应受 CORS 限制只读
      // 解析，但请求本身不应代发到任意目标
      const next = new URL(nextUrl, window.location.href);
      if (next.origin !== window.location.origin) {
        dbg('预载下一页: 跨源链接已跳过');
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PRELOAD_ABORT_MS);
      let response;
      try {
        response = await fetch(nextUrl, { credentials: 'omit', signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) {
        dbg(`预载：HTTP ${response.status}`);
        return;
      }
      const html = await response.text();

      // v10.5.2：解析让出主线程——整页 HTML 同步解析可达数十毫秒，放入空闲
      // 回调避免与页面渲染/交互竞争（无 requestIdleCallback 环境回退 setTimeout）
      // Parse off the critical path: a full-page sync parse can block tens of
      // milliseconds; defer to an idle callback (setTimeout fallback).
      const parseInIdle = (/** @type {() => void} */ cb) =>
        typeof window.requestIdleCallback === 'function'
          ? window.requestIdleCallback(cb, { timeout: 2000 })
          : setTimeout(cb, 0);
      const doc = await new Promise((resolve) =>
        parseInIdle(() => resolve(new DOMParser().parseFromString(html, 'text/html')))
      );
      const { names: gameNames, appIds, covers } = extractGameNamesFromDoc(doc);
      if (gameNames.length === 0) {
        dbg('预载：未提取到游戏名');
        return;
      }

      dbg(`预载：提取到 ${gameNames.length} 个游戏名，开始预热 Steam 缓存`);

      // v14.18.0：分类页平台提示（预载下一页是同分类翻页，提示词同源）
      const platformHint = await builder.getListPlatformHint().catch(() => '');
      chrome.runtime
        .sendMessage({
          action: 'PREFETCH_STEAM_RATINGS',
          names: gameNames,
          appIds,
          covers,
          platformHint
        })
        .then(() => {
          dbg(`✅ 预载完成：已预热 ${gameNames.length} 个游戏的 Steam 缓存`);
        })
        .catch(() => {});
    } catch (e) {
      dbg('预载下一页失败: ' + String(e));
    }
  }, PRELOAD_NEXT_PAGE_DELAY_MS);
}

// 查找下一页 URL：按优先级匹配常见分页模式
function findNextPageUrl() {
  const selectors = [
    'a[rel="next"]',
    'a.next',
    'a.next-page',
    'a.nextpost',
    '.pagination .next a',
    '.pager .next a',
    '.page-nav .next a',
    '.wp-pagenavi .next a',
    'a[aria-label*="next" i]'
  ];
  for (const sel of selectors) {
    const link = document.querySelector(sel);
    if (link && link.href) return link.href;
  }

  const pageLinks = document.querySelectorAll(
    '.pagination a, .pager a, .page-nav a, .wp-pagenavi a, nav.pagination a, .pages a'
  );
  for (const link of pageLinks) {
    const text = (link.textContent || '').trim();
    if (/下一页|»|›|Next/i.test(text) && link.href) return link.href;
  }

  return null;
}

// 从解析后的文档中提取游戏名与封面 appId（选择器来自规则文件）
/** @param {Document} doc */
function extractGameNamesFromDoc(doc) {
  const names = new Set();
  const appIds = {};
  const covers = {};
  const domain = window.location.hostname;

  // v14.43.1（F4）：相等或子域、标签边界严格（shared/site-host 单源）+ domains 异型守卫
  const rule = (builder.getSITE_RULES() || []).find(
    (/** @type {any} */ r) =>
      !!r && Array.isArray(r.domains) && r.domains.some((/** @type {string} */ d) => hostMatchesSite(domain, d))
  );
  if (rule) {
    const cfg = rule.listItem || {};
    const containers = cfg.containers || [];
    const titleLink = cfg.titleLink;
    const titleEls = cfg.titleEls || ['h2', 'h3', '.title', '.entry-title'];
    const minLen = cfg.minLen ?? 2;
    const maxLen = cfg.maxLen ?? 200;
    for (const sel of containers) {
      doc.querySelectorAll(sel).forEach((/** @type {any} */ el) => {
        const t = titleLink ? el.querySelector(titleLink) : el.querySelector(titleEls.join(','));
        if (t) {
          const text = (t.textContent || '').trim().replace(/\s+/g, ' ');
          if (text.length > minLen && text.length < maxLen) {
            names.add(text);
            if (!(/** @type {Record<string, any>} */ (appIds)[text])) {
              // 复用 builder 的封面 appId 提取（统一正则实现）
              const info = builder.extractSteamImageInfo(el);
              if (info) {
                /** @type {Record<string, any>} */ (appIds)[text] = info.appId;
                /** @type {Record<string, any>} */ (covers)[text] = info.cover;
              }
            }
          }
        }
      });
      if (names.size > 0) break;
    }
  }

  // 通用回退：指向详情页且有文本的链接
  if (names.size === 0) {
    const baseUrl = window.location.href;
    doc.querySelectorAll('a[href]').forEach((/** @type {any} */ a) => {
      const href = a.getAttribute('href') || '';
      if (!href) return;
      try {
        const p = new URL(href, baseUrl).pathname;
        if (/\/\d+\.html?$/.test(p) || /\/game\/\d+\.html?$/i.test(p)) {
          const text = (a.textContent || '').trim().replace(/\s+/g, ' ');
          if (text.length > 2 && text.length < 200) names.add(text);
        }
      } catch {}
    });
  }

  return { names: [...names], appIds, covers };
}

// v5.1.0：批次状态与调度经 _state / listBatch
// v14.7 批次 5：progress（{done,total,degraded}，条目级进度）入 _state——
// fireBatch 状态行与等待徽章 title 消费。
// v14.8.1：等待徽章队列信息轮询——推送只在波次/任务切换时到达，跨 tab 排队
// 期间位置变化无推送；5s 轻量轮询全局队列快照（GET_RATINGS_QUEUE_STATUS）
// 刷新可见文本。有界：无等待徽章或 10 分钟帽即停（自愈纪律：轮询总量有界）。
const QUEUE_POLL_INTERVAL_MS = 5000;
const QUEUE_POLL_MAX_MS = 600000;
/** @type {ReturnType<typeof setTimeout>|null} */
let queuePollTimer = null;
/** @type {{running: boolean, pending: number, current: {tabId: number|null, total: number, done: number}|null, degraded: boolean, you?: {position: number, running?: boolean, total?: number, aheadItems?: number}|null}|null} */
let lastQueueStatus = null;
function ensureQueueInfoPolling() {
  if (queuePollTimer) return;
  const t0 = Date.now();
  const tick = async () => {
    queuePollTimer = null;
    const waiting = document.querySelectorAll('.gr-working-badge:not(.gr-error-badge)').length;
    if (waiting === 0 || Date.now() - t0 > QUEUE_POLL_MAX_MS) return;
    try {
      const resp = await window.__GR_MSG__.sendMessage({ action: 'GET_RATINGS_QUEUE_STATUS' });
      if (resp && !resp.error) {
        lastQueueStatus = resp;
        badges.updateWorkingBadgesInfo(formatQueueStatusText(_state.ratingsProgress, lastQueueStatus));
      }
    } catch {
      /* SW 重启窗口：本轮放弃，下一轮再试 */
    }
    queuePollTimer = setTimeout(tick, QUEUE_POLL_INTERVAL_MS);
  };
  queuePollTimer = setTimeout(tick, QUEUE_POLL_INTERVAL_MS);
}

/** @param {any} ratings @param {boolean|undefined} done @param {any} progress - 队列进度快照（_state.ratingsProgress 同形） */
function applySteamRatingsUpdate(ratings, done, progress) {
  const batchState = _state.batchState;
  if (!_state.ratingsJob) return false;
  if (progress) _state.ratingsProgress = progress;
  // 后台全部批次完成标记 / background completion marker
  if (ratings === null && done) {
    _state.ratingsProgress = null; // v14.7 批次 5：收尾清进度
    if (!batchState) {
      if (!_state.ratingsJob.finished) finishRatings();
      return true;
    }
    batchState.pendingDone = true;
    if (batchState.inflight) batchState.inflight = false; // 当前批结束
    const fired = listBatch.maybeFetchNextBatch(); // 队列非空 → 衔接下一批（串行）
    if (!fired && !_state.ratingsJob.finished) finishRatings();
    return true;
  }
  applyRatingsResponse(ratings || {}, 'final');
  // v14.7 批次 5：等待徽章 title 同步条目进度（队列位置感知）
  const prog = _state.ratingsProgress;
  const progJob = _state.ratingsJob;
  if (prog && prog.total > 0 && progJob) {
    for (const item of /** @type {any} */ (progJob.processItems)) {
      if (progJob.processed.has(item.name)) continue;
      const badge = badges.itemQuerySelector(item, '.gr-working-badge'); // v14.43.0：徽章行迁移后单源查询
      if (badge) badge.title = t('queue.searching', { done: Math.min(prog.done, prog.total), total: prog.total });
    }
  }
  // v14.8.1（用户反馈：等待检测一直卡在等待检测）：**可见文本**同步当前队列
  // 信息（此前只有 title 悬停可见），并启动有界轮询保持新鲜（跨 tab 排队
  // 期间无推送，位置变化靠 5s 轻量轮询；无等待徽章或 10 分钟帽即停）。
  badges.updateWorkingBadgesInfo(formatQueueStatusText(prog, lastQueueStatus));
  ensureQueueInfoPolling();
  // 所有已发现游戏已出结果 → 收尾（队列非空时 every 检查天然不通过，
  // 未请求名字对应 item 必未 processed，等 done 衔接下一批）
  // all discovered games resolved → finish (queued names' items are never
  // processed yet, so the check only passes when nothing is left queued)
  const job = _state.ratingsJob;
  if (job && !job.finished && job.processItems.every((i) => job.processed.has(i.name))) {
    if (!batchState || batchState.queue.length === 0) {
      finishRatings();
      ensureRetryBatchChip(collectRetryTargets(RETRY_BATCH_CAP).length); // N4
    }
  }
  return true;
}

// v7.3.0：状态容器与评分状态机移至 list-state.js（打破 list-page ↔ list-batch
// 循环依赖）——重新导出保持外部 API 兼容（GR.list._state/_internal 等）
export { _state, _internal, ratingFilterPass, sortItemsByRating, formatQueueStatusText } from './list-state.js';
// v14.16.0 N4：测试导出（纯收集函数 + 帽常量）
export { collectRetryTargets, RETRY_BATCH_CAP };

export { getListItemsSmart, trackListView, applyVmFilter, waitForListItems, applySteamRatingsUpdate };
/** @param {any[]} items @param {Record<string, any>} settings */
export function requestRecommendations(items, settings) {
  return listBatch.requestRecommendations(items, settings);
}
