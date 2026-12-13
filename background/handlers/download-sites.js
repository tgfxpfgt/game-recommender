import { getDownloadSites, getSiteRules } from '../core/rules.js';
import { getSettings } from '../core/settings.js';
import { fetchWithTimeout } from '../core/utils.js';
import { searchDownloadSites, extractDetailMeta } from '../sites/search.js';
import { recordDownloadUrl, recordDownloadUrlsBatch, getDownloadUrls } from '../storage/download-urls.js';
import { recordAppDetailView } from '../storage/app-stats.js'; // v10.1.0：详情页打开计数 b
import { getDownloadHistory, inferSiteFromDomain } from '../storage/history.js';
import { setUrlAppIdArbitrated } from '../storage/url-index.js'; // v7.0.2：列表页匹配后记录网址索引
import { gameKeyOf } from '../storage/diag-trace.js'; // v14.29.0：标题哈希（同站冲突豁免判定）
import { Logger } from '../storage/logger.js';
import { getGameRegistryEntry } from '../storage/registry.js';
import { hostMatchesSite } from '../../shared/site-host.js'; // v14.43.1：站点归属单源

/**
 * 游戏雷达 Game Radar - 消息处理：下载站 / Download-Site Handlers
 *
 * v5.0.0：由 handlers.js 拆分——下载站搜索/历史/访问/批量记录。
 */

// --- 下载站搜索（Steam 页浮窗）---
/** @param {import('../core/types.js').MessagePayload} message */
export async function handleSearchDownloadSites(message) {
  const settings = await getSettings();
  const allSites = await getDownloadSites();
  const enabledKeys = settings.steamSiteSearch || allSites.map((s) => s.key);

  // v7.0.3：cacheOnly 模式（Steam 商品页优先展示缓存）——只查下载站网址缓存，
  // 不发起站内搜索；按缓存实际收录的站点返回（一个 appId 对应多个下载站网址）
  if (message.cacheOnly === true) {
    const cached = message.appId ? await getDownloadUrls(message.appId) : {};
    const sites = Object.entries(cached).map(([siteKey, entry]) => ({
      key: siteKey,
      name: entry.siteName || siteKey,
      found: true,
      detailUrl: entry.url,
      lastCalled: entry.lastCalled || null,
      cached: true
    }));
    return { sites };
  }

  const sites = await searchDownloadSites(String(message.gameName || ''), message.appId, enabledKeys);

  // 兜底 1：缓存优先。全部未命中且提供 appId 时，优先使用下载站网址缓存
  // （列表页/详情页访问时已记录 appId → 下载页地址）。解决英文官方名与中文站
  // 标题跨语言不匹配导致的漏检（如 Gothic 1 Remake → 哥特王朝 重制版）。
  // Fallback 1: the download-URL cache (recorded from list/detail visits) — it
  // bridges cross-language mismatches between EN official names and CN titles.
  if (sites.every((/** @type {any} */ s) => !s.found) && message.appId) {
    const cached = await getDownloadUrls(message.appId);
    for (const s of /** @type {any[]} */ (sites)) {
      const entry = /** @type {Record<string, any>} */ (cached)[s.key];
      if (entry && entry.url) {
        s.found = true;
        s.detailUrl = entry.url;
        // 顺带刷新详情页元信息（失败不影响结果）
        try {
          const dResp = await fetchWithTimeout(entry.url, { headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' } });
          if (dResp.ok) {
            const meta = extractDetailMeta(await dResp.text(), s);
            Object.assign(s, {
              updateDate: meta.updateDate,
              version: meta.version,
              size: meta.size,
              panUrl: meta.panUrl,
              panCode: meta.panCode
            });
          }
        } catch {
          /* 元信息失败忽略 */
        }
      }
    }
    if (sites.some((/** @type {any} */ s) => s.found)) {
      Logger.info('DownloadSites', `缓存命中: "${message.gameName}" (appId ${message.appId}) 下载站网址缓存直接返回`);
    }
  }

  // 兜底 2：全部未命中且提供了 appId 时，用注册表中的官方中英文名与
  // 下载站标题变体重新搜索（跨语言桥接）。
  // Fallback 2: retry with the registry's official CN/EN names AND download-site
  // title variants (cross-language bridge).
  if (sites.every((/** @type {any} */ s) => !s.found) && message.appId) {
    const entry = await getGameRegistryEntry(message.appId);
    const officialNames = [
      ...new Set(
        [
          entry && /** @type {any} */ (entry).cnName,
          entry && /** @type {any} */ (entry).enName,
          .../** @type {any} */ ((entry && /** @type {any} */ (entry).names) || [])
        ].filter(Boolean)
      )
    ].filter((/** @type {string|null} */ n) => n && n !== message.gameName);
    for (const name of officialNames) {
      const retry = await searchDownloadSites(name, message.appId, enabledKeys);
      retry.forEach((/** @type {any} */ r) => {
        const target = sites.find((/** @type {any} */ s) => s.key === r.key);
        const /** @type {any} */ t = target;
        if (/** @type {any} */ (r).found && t && !t.found) Object.assign(t, r);
      });
      if (sites.some((/** @type {any} */ s) => s.found)) break;
    }
    if (sites.some((/** @type {any} */ s) => s.found)) {
      Logger.info('DownloadSites', `兜底重试命中: "${message.gameName}" → 注册表名重搜`);
    }
  }

  Logger.info('DownloadSites', `搜索"${message.gameName}"`, {
    found: sites.filter((/** @type {any} */ s) => s.found).map((/** @type {any} */ s) => s.key)
  });
  return { sites };
}

// --- 下载历史 ---

// --- 下载历史 ---
/** @param {import('../core/types.js').MessagePayload} message */
export async function handleGetDownloadHistory(message) {
  const history = await getDownloadHistory();
  if (message.gameName) {
    return { record: history[message.gameName] || null };
  }
  return { history };
}

// 详情页访问记录（更新下载站网址缓存 lastAccessed）

// v9.7.0：按适配规则 domains 动态推断站点（含自定义站点）——
// 此前硬编码 3/6 内置站，3dmgame/ali213/gamersky 与自定义站点的下载网址
// 缓存写入全被当 'unknown' 静默丢弃。规则系统不可用时回退内置静态映射
/** @param {string} domain */
async function inferSite(domain) {
  if (!domain) return { key: 'unknown', name: '未知站点' };
  try {
    const rules = await getSiteRules();
    for (const r of (rules && rules.sites) || []) {
      // v14.43.1（F4）：相等或子域、标签边界严格（此前 includes 子串匹配）
      if (
        r &&
        Array.isArray(r.domains) &&
        r.domains.some((/** @type {string} */ d) => typeof d === 'string' && hostMatchesSite(domain, d))
      ) {
        return { key: r.key, name: r.displayName || r.name || r.key };
      }
    }
  } catch {
    /* 规则读取失败走内置静态兜底 */
  }
  return inferSiteFromDomain(domain);
}

// 详情页访问记录（更新下载站网址缓存 lastAccessed）
/** @param {import('../core/types.js').MessagePayload} message */
export async function handleTrackDownloadSiteVisit(message) {
  /** @type {Record<string, any>} */
  const data = /** @type {any} */ (message.data || {});
  const appId = data.appId;
  const url = data.url || '';
  if (!appId || !url) return { success: false };
  // v10.1.0：详情页打开计数 b（跨站点聚合到 appId；先于站点推断——
  // 未识别站点/自定义站点的详情页打开同样计数）
  // v10.2.0：站点去重键（同站 24h 内重复打开不重复计数；未识别站点用
  // domain 本身，各自独立去重——xdgame 与 xianyudanji 的打开分别计 b）
  const siteInfo = await inferSite(data.domain || '');
  const siteKey = siteInfo.key !== 'unknown' ? siteInfo.key : String(data.domain || 'unknown').slice(0, 64);
  await recordAppDetailView(String(appId), siteKey);
  if (siteInfo.key === 'unknown') return { success: true, statsRecorded: true };
  await recordDownloadUrl(String(appId), siteInfo.key, siteInfo.name, url);
  return { success: true };
}

// 列表页批量记录下载页地址
// v14.29.0：URL 索引写入改走仲裁——①同站冲突（另一页已绑定同一 appId 且
// 标题不同 = 至少一侧错配，用户实证 107968/107966 同命中）不固化第二侧；
// ②推测级匹配不覆盖已有不同绑定（防漂移钉死）。entries 携带 confidence/name
//（matchConflict 条目在内容侧已被剔除，此处为双保险）。
/** @param {import('../core/types.js').MessagePayload} message */
export async function handleRecordDownloadUrlsBatch(message) {
  /** @type {Record<string, any>} */
  const data = /** @type {any} */ (message.data || {});
  const siteInfo = await inferSite(data.domain || '');
  if (siteInfo.key === 'unknown') return { success: false };
  await recordDownloadUrlsBatch(siteInfo.key, siteInfo.name, data.entries || []);
  // v7.0.2：列表页匹配成功后记录 详情页网址 → appId（详情页检索第一候选）
  const entries = /** @type {Array<{url: string, appId: string, confidence?: string, name?: string}>} */ (
    data.entries || []
  );
  let bound = 0;
  let skipped = 0;
  for (const e of entries) {
    if (!e || !e.url || !e.appId) continue;
    const arb = await setUrlAppIdArbitrated(e.url, e.appId, {
      confidence: e.confidence || null,
      titleHash: gameKeyOf(String(e.name || ''))
    });
    if (arb.written) bound++;
    else skipped++;
  }
  if (skipped > 0) {
    Logger.warn('DownloadSites', `网址索引仲裁: 写入 ${bound} 条，跳过 ${skipped} 条（同站冲突/推测不覆盖）`);
  }
  return { success: true, bound, skipped };
}

// v14 B10：领域 handler 段（action → handler 单处声明，handlers.js 聚合展开）
export const downloadSitesHandlers = {
  SEARCH_DOWNLOAD_SITES: handleSearchDownloadSites,
  GET_DOWNLOAD_HISTORY: handleGetDownloadHistory,
  TRACK_DOWNLOAD_SITE_VISIT: handleTrackDownloadSiteVisit,
  RECORD_DOWNLOAD_URLS_BATCH: handleRecordDownloadUrlsBatch
};

// --- 游戏缓存管理 / Game cache management ---
