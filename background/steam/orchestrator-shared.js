/**
 * 游戏雷达 Game Radar - Steam 编排共享件 / Orchestrator Shared Helpers
 *
 * v14.3.0（第五轮 B4）：由 orchestrator.js 拆分——detail 与 list 两条管线
 * 共用的 Demo 缓存判定与统一缓存命中返回（幂等补写注册表 + 中英文名自愈 +
 * 三段式字段构造）。
 * Shared by both pipelines: demo-cache detection and the unified cache-hit
 * result (registry backfill + name self-heal + 3-badge fields).
 */
import {
  DEMO_NAME_PATTERN,
  ensureRegistryEntry,
  ensureValidRegistryNames,
  fetchSteamAppDetails,
  baseAppIdFromDetails
} from './api.js';
import { Logger } from '../storage/logger.js';

// v14.43.0（用户需求：游戏三分类——非 Steam 发售的 PC 游戏）：steamMissing
// 统一结果构造（铁律 18 双管线一致——detail 管线 notfound→MC 兜底与 list
// 管线负缓存 meta 直返共用本单源；platformTag 徽章文案单点）。appId 恒 null
//（Steam 无条目），mcScore 走列表 gr-mc-badge / 详情 MC 视图既有渲染分支
//（零渲染面新增，文案经 sidebar-html steamMissing 分支区分"手动声明"）。
// v14.43.0: shared steamMissing result builder (ironrule-18 single source for
// both pipelines; reuses the existing MC badge/view render branches).
export const STEAM_MISSING_TAG = 'Steam 未发售';

/**
 * @param {string} gameName
 * @param {{mcScore?: number|null, mcName?: string, userScore?: number|null, criticCount?: number|null, genres?: string[], platforms?: string[], releaseDate?: string, publishers?: string[], description?: string, contentRating?: string, image?: string, screenshot?: string, reviews?: Array<{quote: string, score: number|null, source: string}>}} meta
 */
export function steamMissingResult(gameName, meta) {
  // v14.42.5（用户指令：steamMissing 详情页全新 MC 详情 UI）：MC 详情字段
  // 全量透出（用户分/评论数/类型/平台/发行日期/发行商/简介）——单源扩展，
  // 列表徽章消费 mcUserScore、详情 MC 卡消费其余（渲染分支见 sidebar-html）
  return {
    appId: null,
    name: gameName,
    steamMissing: true,
    platformTag: STEAM_MISSING_TAG,
    // v14.43.1：专属大类——内容侧提示文案按大类选，不再被当成主机条目
    platformKind: 'steam-missing',
    mcScore: typeof meta.mcScore === 'number' ? meta.mcScore : null,
    mcName: meta.mcName || '',
    mcUserScore: typeof meta.userScore === 'number' ? meta.userScore : null,
    mcCriticCount: typeof meta.criticCount === 'number' ? meta.criticCount : null,
    mcGenres: Array.isArray(meta.genres) ? meta.genres : [],
    mcPlatforms: Array.isArray(meta.platforms) ? meta.platforms : [],
    mcReleaseDate: meta.releaseDate || '',
    mcPublishers: Array.isArray(meta.publishers) ? meta.publishers : [],
    mcDescription: meta.description || '',
    mcContentRating: meta.contentRating || '',
    mcImage: meta.image || '',
    mcScreenshot: meta.screenshot || '',
    mcReviews: Array.isArray(meta.reviews) ? meta.reviews : [],
    genres: [],
    userTags: [],
    developers: [],
    description: '',
    reviews: []
  };
}

// 判断缓存条目是否为"Demo 版且无评测"——需清除并重新搜索完整版（自愈）
// Whether a cached entry is a "Demo edition without reviews" (needs re-search)
/** @param {any} cachedData */
export function isDemoCacheWithoutRating(cachedData) {
  if (!cachedData) return false;
  if (cachedData.positiveRate !== null && cachedData.positiveRate !== undefined) return false;
  return DEMO_NAME_PATTERN.test(cachedData.name || '');
}

// v5.0.0：缓存命中统一返回（幂等补写注册表 + 中英文名自愈 + 三段式字段构造），
// getSteamRatingsFromCacheOnly 与 getSteamPositiveRate 两处重复收敛于此
// Unified cache-hit result (registry backfill + name self-heal + 3-badge fields).
// v14.9.1：新发售判定（徽章"新游"标签）——CN 日期串（2026年10月20日）提取
// 年月日，90 天内视为新发售；解析失败/未来日期返回 false（未发售单独标记）。
export const NEW_RELEASE_WINDOW_DAYS = 90;
/** @param {string} dateStr @param {number} [withinDays] @returns {boolean} */
export function isNewReleaseDate(dateStr, withinDays = NEW_RELEASE_WINDOW_DAYS) {
  const m = String(dateStr || '').match(/(\d{4})\D{1,3}(\d{1,2})(?:\D{1,3}(\d{1,2}))?/);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3] || 1));
  if (isNaN(d.getTime())) return false;
  const now = Date.now();
  return now >= d.getTime() - 24 * 3600e3 && now - d.getTime() <= withinDays * 24 * 3600e3;
}

/** @param {any} merged @param {string|number} appId @param {string} gameName */
export async function applyCacheHit(merged, appId, gameName) {
  await ensureRegistryEntry(
    merged.appId || appId,
    merged.name,
    merged.englishName,
    gameName,
    merged.headerImage || '',
    merged.type
  );
  // v10.5.2：名称自愈改为后台执行（不阻塞返回）——缓存命中路径（列表页第一波
  // getSteamRatingsFromCacheOnly 的"零网络请求"契约）此前会同步 await 最多 2 次
  // Steam API 调用；Steam 不可达/官方无英文名时每次命中都阻塞数秒并空耗配额。
  // 自愈结果非徽章渲染依赖，失败由退避机制兜底（见 api-registry-heal.js）。
  // Name self-heal now runs in the background: the cache-hit path previously
  // awaited up to 2 Steam API calls, breaking the zero-network wave-1 contract
  // and burning quota on every hit when Steam is unreachable or has no EN name.
  ensureValidRegistryNames(merged.appId || appId, merged.name, merged.englishName, gameName).catch(() => {});
  // v14.9.1：发售日期/新发售标记随缓存返回（徽章"新游/未发售"标签 + 悬停展示）
  const comingSoon = !!merged.comingSoon;
  const releaseDate = merged.releaseDate || '';
  return {
    positiveRate: merged.positiveRate,
    ratingDesc: merged.ratingDesc || null,
    appId: merged.appId || appId,
    name: merged.name || gameName,
    type: merged.type || 'game',
    // v3.3.6：近 30 天好评率/最近更新随缓存返回（徽章三段式）
    totalReviews: merged.totalReviews || 0,
    // v10.5.3：好评/差评原始条数随缓存返回——列表页综合评分徽章（XDGame
    // 同口径修正口碑÷10）数据源；旧缓存缺失 → null，内容侧按整数好评率回退
    positiveReviews: merged.positiveReviews ?? null,
    negativeReviews: merged.negativeReviews ?? null,
    recentPositiveRate: merged.recentPositiveRate ?? null,
    recentTotalReviews: merged.recentTotalReviews ?? 0,
    lastUpdate: merged.lastUpdate || null,
    releaseDate,
    comingSoon,
    isNewRelease: !comingSoon && isNewReleaseDate(releaseDate),
    // v14.15.0 N1：走势历史随缓存返回（浮窗 sparkline 数据源；旧缓存无此字段
    // → 空数组降级隐藏）
    ratingHistory: Array.isArray(merged.ratingHistory) ? merged.ratingHistory : [],
    // v14.16.0 N2：平台兼容信号随缓存返回（徽章🍎/linux 🐧 渲染源）
    platforms:
      merged.platforms && typeof merged.platforms === 'object'
        ? { mac: !!merged.platforms.mac, linux: !!merged.platforms.linux }
        : null
  };
}

// v14.3.2：DLC→本体解析（元素直取/搜索命中后立即调用，防止 DLC 数据污染缓存）
// DLC resolution: check if appId is a DLC and resolve to base game's appId.
/** @param {string} appId */
export async function resolveDlcToBase(appId) {
  const detail = await fetchSteamAppDetails(appId, 'schinese').catch(() => null);
  if (!detail) return appId;
  const baseId = baseAppIdFromDetails(detail);
  if (baseId && baseId !== String(appId)) {
    Logger.info('Steam', `DLC 解析: appId ${appId} → 本体 ${baseId} (${detail.name || ''})`);
    return baseId;
  }
  return appId;
}

// v14.8.2（storesearch 新游戏盲区自愈）：站点详情页内嵌 Steam appid 信号提取——
// 三站详情页均以 steam CDN 镜像路径嵌图（host 无关：store_item_assets/steam/
// apps/NNN，基准采集 scripts/baseline-crawl.mjs 已 26 样本实证），按出现次数
// 降序返回去重 appid（次数多者为页面主图信号）。纯函数，单测可钉。
// v14.8.2 (new-game blind-spot self-heal): extract Steam appid signals embedded
// in a download-site DETAIL page (host-agnostic CDN mirror path), ordered by
// occurrence count. Pure & unit-testable.
/** @param {string} html @returns {string[]} */
export function extractSteamAppIdSignals(html) {
  const counts = new Map();
  for (const m of String(html || '').matchAll(/store_item_assets\/steam\/apps\/(\d+)/gi)) {
    const id = m[1];
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

// ============ v14.15.0 N1：好评率走势历史（数据积累型，零新增请求） ============
// 评分缓存每次成功重取（positiveRate 非空）追加一点 {t, r}，30 点上限淘汰最旧；
// 浮窗 ≥2 点渲染 SVG 迷你图（render/rating-rows.js buildSparklineSvg）。
// Rating history accumulation: one point per successful refetch, capped at 30.
export const RATING_HISTORY_CAP = 30;

/**
 * 追加走势点到缓存数据（原地写 data.ratingHistory；非有限数值不入点）。
 * @param {Record<string, any>} data - 缓存数据对象（原地写 ratingHistory）
 * @param {number|string|null} positiveRate
 * @returns {Array<{t: number, r: number}>} 更新后的 history（data 为空返回 []）
 */
export function appendRatingHistory(data, positiveRate) {
  if (!data || typeof data !== 'object') return []; // 防御：调用方 bug 而非正常路径
  if (positiveRate === null || positiveRate === undefined || positiveRate === '') {
    return Array.isArray(data.ratingHistory) ? data.ratingHistory : [];
  }
  const rate = Number(positiveRate);
  if (!Number.isFinite(rate)) return Array.isArray(data.ratingHistory) ? data.ratingHistory : [];
  const history = Array.isArray(data.ratingHistory) ? data.ratingHistory.slice() : [];
  history.push({ t: Date.now(), r: Math.max(0, Math.min(100, Math.round(rate))) });
  while (history.length > RATING_HISTORY_CAP) history.shift(); // 淘汰最旧
  data.ratingHistory = history;
  return history;
}
