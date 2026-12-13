/**
 * 游戏雷达 Game Radar - 列表页好评率管线 / List-Page Rating Pipeline
 *
 * v14.3.0（第五轮 B4）：由 orchestrator.js 拆分——getSteamRatingsFromCacheOnly
 * （第一波零网络命中）与 getSteamPositiveRate（缓存优先 → 类型校验 → 评价
 * 获取 → 0 评测重搜 → 三层缓存写入）。
 * The list-page pipeline: zero-network first wave + the full cache-first
 * rating lookup (type validation → review fetch → zero-review re-search →
 * 3-layer cache writes).
 *
 * @invariant 第一波 getSteamRatingsFromCacheOnly 零网络，且返回非 null 即终态（第二波不会纠错）——故平台预检必须发生在第一波内部
 * @invariant console/emulator 条目第一波一律返回 null 交第二波 phasePlatform（Metacritic；v14.42.3 起模拟器与主机共用 MC 路径，命中=MC 双分形状，miss=platformOnly 标签终态）
 * @invariant 缓存写入以 appId 为键、可重复覆盖（幂等）——看门狗放弃后迟到的结果允许覆盖旧值
 */
import {
  searchSteamAppId,
  searchCommunityApps,
  fetchSteamAppDetails,
  fetchReviewSummary,
  fetchLastUpdate,
  validateSteamNames,
  DEMO_NAME_PATTERN,
  ADDON_NAME_PATTERN,
  coverImageFor,
  isDemoAppId,
  baseAppIdFromDetails,
  needsRatingRefetch,
  hasInvertedReviewCounts // v14.21.0：评价数倒挂污染指纹（旧回退误写条目自愈）
} from './api.js';
import { isModuleValid, getMergedData, getSteamCacheEntry, setSteamCacheEntry } from '../storage/steam-cache.js';
import { recordGameInRegistry } from '../storage/registry.js';
import {
  lookupAppIdByName,
  recordNameIndex,
  isRecentlySearchedNotFound,
  getNotFoundMeta
} from '../storage/name-index.js'; // v14.43.0：notfound MC 元数据（详情兜底写入，列表直返）
import { lookupWrongReportCorrection } from '../storage/wrong-reports.js';
import { matchAppListExact } from './app-list-index.js'; // v14.6：全量目录离线索引
import { getSteamApiStatus } from '../core/api-monitor.js'; // v14.6.2 审查 A2：负缓存网络守卫
import { fetchWithTimeout } from '../core/utils.js'; // v14.8.2：详情页信号回捞
import { appendRatingHistory, extractSteamAppIdSignals, isNewReleaseDate } from './orchestrator-shared.js'; // v14.8.2：盲区自愈；v14.9.1：新发售判定
import {
  detectPlatform,
  detectOffSteamPlatform,
  trimPlatformTokens,
  extractEnNameSegment,
  describePlatform,
  platformBadgeFields
} from '../../shared/platform-detect.js'; // v14.10.0：非 PC 平台识别；v14.17.0：EN 段剥离；v14.19.0：EN 段提取单源；v14.28.7：置信度平台判定；v14.43.0：具体机型文案；v14.43.1：大类/徽章文案三元组单源
import { fetchMetacriticDetails } from './api-metacritic.js'; // v14.10.0：主机/模拟器条目评分源；v14.42.5：详情级抓取（媒体分+用户分）
import { getManualPlatform } from '../storage/manual-platforms.js'; // v14.19.0：手动主机机型映射
import { cjkBigramDice, nameMatchesSearch } from './api-search.js'; // v14.8.2：探针候选校验
import { parseGameTitle, pickRegistryEnName } from '../core/title-parser.js';
import { Logger } from '../storage/logger.js';
import { applyCacheHit, isDemoCacheWithoutRating, steamMissingResult } from './orchestrator-shared.js'; // v14.43.0：steamMissing 构造单源（铁律 18）
// v14.28.7 R4-B2：置信度规则（平台最优先/年份 >1 年才降级/标题相似度主门槛）
import { attachMatchConfidence, extractTitleYear, yearOfDateString } from './match-confidence.js'; // v14.31.0：字段装配单源（rateMatchConfidence 直调退场）
import { recordTrace, gameKeyOf } from '../storage/diag-trace.js'; // v14.28.9：运行期诊断轨迹
import { recordUsageCounter, recordUsageEvent } from '../storage/usage-evidence.js'; // v14.28.10 P1-1：首波 miss 分桶
import { claimOrDetectMatch } from './match-conflicts.js'; // v14.29.0：同站 appId 冲突防线

// v14.29.0：同站冲突降级说明（matchNote 悬停依据 + matchConflict 标记供
// 内容侧跳过 URL 索引回写——冲突两侧不固化绑定）
const HOST_CONFLICT_NOTE = '同站点另一页面已命中同一游戏，至少一侧匹配可能有误';

// v14.28.6 R4-B：把置信度挂到结果上（确认/推测 + 依据串），内容侧据此
// 渲染「推测」徽章与悬停依据（匹配标题 / 数据来源 / 平台判定）。
// v14.28.7 R4-B2：平台按标题识别（主机/移动/云游戏 → 非 PC，最优先降级）。
// v14.29.0：conflictReason 在场 = 同站 appId 冲突 → 强制「推测」并注明依据
// （逻辑不变式：同站两页至多一侧指向同一游戏）。
// v14.31.0：字段装配单源化至 match-confidence.attachMatchConfidence（防两管线
// 字段集漂移——本包装只保留列表特有的输入推导：platform 判定 + 年份回退序）。
// Attach the confidence (and human-readable evidence) to a result.
/**
 * @param {any} result
 * @param {{gameName: string, resultName?: string, source?: string, steamYear?: number|null,
 *   conflictReason?: string|null}} opts
 * @returns {any} result
 */
function attachMatch(result, { gameName, resultName, source, steamYear, conflictReason = null }) {
  if (!result || typeof result !== 'object') return result;
  return attachMatchConfidence(result, {
    gameName,
    resultName: resultName || result.name || '',
    platform: detectOffSteamPlatform(gameName) ? 'non-pc' : 'pc',
    pageYear: extractTitleYear(gameName),
    steamYear: steamYear !== null && steamYear !== undefined ? steamYear : yearOfDateString(result.releaseDate),
    source,
    conflictReason
  });
}

// v14.28.10 P1-1（热载 1/4 条目未命中定位，审查报告 P1-1）：首波 miss 分桶
// 落证据档案——计数 match.wave1Miss + 事件 kind（no-index-entry/correction-blocked/
// cache-invalid-rating/cache-missing-rate/cache-needs-refetch/cache-inverted-counts/
// demo-no-rating）。先拿数据再改缓存键（不盲改纪律）；不改变返回语义（恒 null）。
// Wave-1 miss bucketing: counter + event kind for cache-health diagnosis.
function recordWave1Miss(/** @type {string} */ kind) {
  recordUsageCounter('match.wave1Miss');
  recordUsageEvent('match', 'wave1Miss', { kind });
  return null;
}

// ============ 管线类型（v15 阶段 1 隐式 any 还债——options/merged 形状单源） ============
// RatingOptions：列表/详情管线共用的 options 形状（单一事实源——两管线属性
// 访问全覆盖；调用方传子集合法）。CachedMerged：steam-cache 合并视图的读取面
//（正缓存命中路径消费的全部字段）。
/**
 * @typedef {Object} RatingOptions
 * @property {string} [rawTitle] - 原始页面标题（EN 段兜底/置信度页面身份）
 * @property {string|number} [appId] - 封面直取 appId
 * @property {string} [platformHint] - 分类页平台提示（listPlatformHints 注入）
 * @property {string} [pageUrl] - 页面 URL（URL 索引/详情页信号回捞/同站冲突）
 * @property {boolean} [ignoreNegativeCache] - 批量场景跳过负缓存
 * @property {string} [cover] - 封面 URL（steam CDN 覆盖判定）
 * @property {{left: number}} [mcBudget] - MC 查询预算（批量链分摊）
 * @property {{left: number}} [probeBudget] - 详情页信号回捞预算
 * @property {(p: string) => void} [onPhase] - 阶段回调（看门狗/状态栏）
 * @property {string} [coverUrl]
 */
/**
 * @typedef {Object} CachedMerged
 * @property {string|number} [appId]
 * @property {string} [name]
 * @property {string} [englishName]
 * @property {number|null} [positiveRate]
 * @property {string|null} [ratingDesc]
 * @property {number} [totalReviews]
 * @property {number|null} [positiveReviews]
 * @property {number|null} [negativeReviews]
 * @property {number|null} [recentPositiveRate]
 * @property {number} [recentTotalReviews]
 * @property {string|null} [lastUpdate]
 * @property {string} [releaseDate]
 * @property {boolean} [comingSoon]
 * @property {number} [ratingRetriedAt]
 * @property {string} [type]
 * @property {string} [headerImage]
 * @property {string} [cnReviewsFetchedAt]
 * @property {number} [ratingFailCount]
 * @property {Array<{t: number, r: number}>} [ratingHistory]
 * @property {{mac?: boolean, linux?: boolean}} [platforms]
 */

/**
 * 仅缓存命中查询（列表页第一波，无网络请求）。
 * 缓存命中（含 Demo 自愈跳过）即返回，否则返回 null → 调用方转入 Steam 拉取。
 * Cache-only lookup (first wave on list pages, zero network). Returns the
 * cached rating when valid (demo-without-rating self-heals to a miss).
 * @param {string} gameName
 * @param {RatingOptions} [options]
 */
export async function getSteamRatingsFromCacheOnly(gameName, options = {}) {
  if (!gameName) return null;
  // v14.19.0：首波平台预检（零网络）——手动映射优先于一切索引；标题/分类页
  // 提示词识别出的模拟器条目直接打标（此前首波无平台检查，URL/名称索引钉住
  // 的错误 Steam 缓存会先于第二波识别返回——106902 类"主机游戏匹配错误后
  // 列表页依旧显示错误信息"的根因之一）。主机条目首波不抓分（零网络语义），
  // 返回 null 转第二波 phasePlatform 常规流程。
  const manual0 = await getManualPlatform(gameName);
  if (manual0) {
    if (manual0.kind === 'console' && manual0.mcScore != null) {
      return {
        mcScore: manual0.mcScore,
        mcName: manual0.mcName,
        ...platformBadgeFields(manual0), // v14.43.1：platformKind + platformTag 单源
        appId: null,
        name: gameName
      };
    }
    return { platformOnly: true, ...platformBadgeFields(manual0), appId: null, name: gameName };
  }
  // v14.28.6 R4-B：首波必须做**标题级**平台预检（此前仅在分类页提示词存在时
  // 才判模拟器）——主机独占标题若被 URL/名称索引钉住一个无关 Steam appId，
  // 首波缓存命中即返回"看起来成功"的错误徽章，第二波永远不会纠正（第一波
  // 结果是终态）。主机条目首波保持零网络：不抓分，返回 null 交第二波
  // phasePlatform（Metacritic）。
  // Wave 1 must run a title-level platform pre-check: a console-only title pinned
  // to an unrelated Steam appId would otherwise return a wrong badge as final.
  const hint0 = typeof options.platformHint === 'string' ? options.platformHint.trim() : '';
  const title0 = hint0 ? `${gameName}|${hint0}` : gameName;
  const plat0 = detectPlatform(title0);
  if (plat0.kind === 'emulator') {
    return {
      platformOnly: true,
      // v14.43.1：大类 + 徽章文案三元组单源（标题机型标记优先，"switch模拟器"→NS）
      ...platformBadgeFields(describePlatform(title0, null, plat0)),
      appId: null,
      name: gameName
    };
  }
  if (plat0.kind === 'console') return null;
  /** @type {string} */
  let appSource = options.appId ? 'image' : 'unknown';
  /** @type {string|number|null} */
  let appId = options.appId ? String(options.appId) : null;
  if (!appId) {
    appId = await lookupAppIdByName(gameName);
    if (appId) appSource = 'index';
  }
  // v14.6.2 修复（审查 A3）：首波缓存命中同样校验纠正黑名单——封面直取的
  // 错 appId 命中错误缓存时不再返回（该名进入 pending 走重搜纠正）
  if (appId) {
    const corr0 = await lookupWrongReportCorrection(gameName);
    if (corr0 && String(appId) === String(corr0.wrongAppId)) return recordWave1Miss('correction-blocked');
  }
  if (!appId) return recordWave1Miss('no-index-entry');

  const cached = await getSteamCacheEntry(appId);
  const merged = /** @type {CachedMerged} */ (getMergedData(cached) || {});
  // 无好评率条目（0 评测/失败固化）按冷却期重新获取（v3.3.7：rating 模块有效判定）
  // v14.21.0：评价数倒挂条目（旧回退误写）不命中，重取自愈
  // v14.28.10 P1-1：各 miss 原因分桶落账（语义不变，见 recordWave1Miss）
  if (!isModuleValid(cached, 'rating')) return recordWave1Miss('cache-invalid-rating');
  if (merged.positiveRate === undefined) return recordWave1Miss('cache-missing-rate');
  if (needsRatingRefetch(merged)) return recordWave1Miss('cache-needs-refetch');
  if (hasInvertedReviewCounts(merged)) return recordWave1Miss('cache-inverted-counts');
  if (isDemoCacheWithoutRating(merged)) return recordWave1Miss('demo-no-rating');

  // v5.0.0：统一命中返回（补写注册表 + 自愈 + 三段式字段）
  // v14.28.6 R4-B：附三要素置信度（确认/推测 + 依据）
  return attachMatch(await applyCacheHit(/** @type {CachedMerged} */ (merged), appId, gameName), {
    gameName,
    resultName: merged.name,
    source: appSource,
    steamYear: yearOfDateString(merged.releaseDate || '')
  });
}

/**
 * 轻量级 Steam 好评率查询（列表页用，缓存优先，仅获取好评率）
 * options.ignoreNegativeCache：列表页批量场景跳过负缓存（用户主动浏览值得重试）。
 * Lightweight rating lookup for list pages (cache-first).
 */
// v14.8.2（盲区自愈）：站点详情页信号回捞——抓取列表项详情页，提取内嵌
// steam CDN appid 信号（按出现次数降序取前 3 个候选），逐个经 appdetails
// 名称相关性校验（nameMatchesSearch 全语义：跨语言数字对齐/俗称序号例外；
// 同语言候选加 cjkBigramDice 复核防无关放行）。任一通过 → 作为搜索结果；
// 全部失败/网络异常 → null（维持 miss）。每名至多调用一次（worker 预算控制）。
// Detail-signal probe: fetch the item's own detail page, extract the embedded
// Steam appid signals, and validate each via appdetails name-relevance before
// accepting; any failure keeps the item as a miss.
/**
 * @param {string} gameName
 * @param {string} pageUrl
 * @param {string|number|null} excludeAppId
 * @returns {Promise<{appId: string, name: string, englishName: string}|null>}
 */
async function probeDetailSignal(gameName, pageUrl, excludeAppId) {
  try {
    const resp = await fetchWithTimeout(pageUrl);
    if (!resp.ok) return null;
    const html = await resp.text();
    const ids = extractSteamAppIdSignals(html).slice(0, 3);
    for (const appId of ids) {
      if (excludeAppId && String(appId) === String(excludeAppId)) continue;
      const details = await fetchSteamAppDetails(appId, 'schinese').catch(() => null);
      if (!details || !details.name) continue;
      const dtype = String(details.type || '').toLowerCase();
      // 明确非游戏载体（原声带/视频/硬件/捆绑包）跳过；DLC 交给 4.5 步解析本体
      if (dtype && ['music', 'video', 'hardware', 'bundle'].includes(dtype)) continue;
      const name = String(details.name);
      if (!nameMatchesSearch(name, gameName, gameName)) continue;
      // 同语言候选 Dice 复核（防俗称序号例外放行无关同语言游戏——误标信号防线）
      if (/[\u4e00-\u9fff]/.test(name)) {
        const d = cjkBigramDice(gameName, name);
        if (d !== -1 && d < 0.28) {
          Logger.debug('Steam', `详情页信号候选 Dice 过低剔除: ${appId} (${name})`);
          continue;
        }
      }
      return { appId, name, englishName: name };
    }
  } catch {
    /* 探测失败 = 维持 miss（负缓存语义不变） */
  }
  return null;
}

// v14.13 B1（报告 A W1 + B P3-02）：四阶段拆分（同文件步函数，对外签名
// 不变，锚点门硬验收）。Phase 1——非 PC 平台预检（模拟器/主机/Metacritic）。
/**
 * @param {string} gameName
 * @param {Object} options
 * @returns {Promise<Object|null>} 平台终态结果（null = PC 条目继续后续阶段）
 */
async function phasePlatform(gameName, /** @type {RatingOptions} */ options) {
  // v14.19.0（用户需求：详情页手动主机机型声明）：用户手动映射**优先于一切
  // 识别与索引**——声明过的条目直接返回 MC/平台终态（MC 分为声明时抓取的
  // 固化值；缺失时按主机条目走常规 Metacritic 预算补查一次）
  const manual = await getManualPlatform(gameName);
  if (manual) {
    if (manual.kind === 'console' && manual.mcScore != null) {
      return {
        mcScore: manual.mcScore,
        mcName: manual.mcName,
        ...platformBadgeFields(manual), // v14.43.1：platformKind + platformTag 单源
        appId: null,
        name: gameName
      };
    }
    if (manual.kind === 'console') {
      const enSegManual = trimPlatformTokens(extractEnNameSegment(manual.mcName || gameName));
      if (enSegManual && (!options.mcBudget || options.mcBudget.left > 0)) {
        if (options.mcBudget) options.mcBudget.left -= 1;
        const mcRetry = await fetchMetacriticDetails(enSegManual)
          .then((d) => (d ? d.metascore : null))
          .catch(() => null);
        if (mcRetry != null) {
          return {
            mcScore: mcRetry,
            mcName: enSegManual,
            ...platformBadgeFields(manual), // v14.43.1：同上
            appId: null,
            name: gameName
          };
        }
      }
    }
    return { platformOnly: true, ...platformBadgeFields(manual), appId: null, name: gameName };
  }
  // v14.18.0（两站真实页面实证）：分类页平台提示——咸鱼单机"模拟器版"/
  // XDGAME"模拟器整合"分类页的条目标题**不含**任何平台标记（标签在标题外
  // 的独立元素），标题级识别必然落空。内容侧经规则 listPlatformHints 声明
  // （URL 模式 → 提示词）随批次注入，此处拼接为附加段参与识别（PC 守卫
  // 仍优先——标题带 steam/pc 段的双平台条目不被提示词带偏）。
  const hint = typeof options.platformHint === 'string' ? options.platformHint.trim() : '';
  const title = hint ? `${gameName}|${hint}` : gameName;
  const plat = detectPlatform(title);
  if (plat.kind === 'pc') return null;
  // v14.42.3（用户裁决）：模拟器条目同样接 MC 兜底——与主机共用下方路径
  //（deriveMetacriticSlug 精确 slug 匹配、mcBudget 有界、miss 如实落平台
  // 标签「MC —」不做模糊凑数）。旧版模拟器零网络早退退役。
  // v14.42.3 (user-ruled): emulator entries share the MC path below — exact
  // slug, budgeted, honest miss (platform tag, no fuzzy filler).
  const enSeg = trimPlatformTokens(extractEnNameSegment(gameName));
  // v14.17.0：EN 段先剥尾部平台/模拟器/格式词再推导 slug——"The Legend of
  // Zelda TotK NSP/Ryujinx"类"英文名+平台标记"标题不剥离则 slug 必 404。
  // 全剥光时 trimPlatformTokens 返回原文，deriveMetacriticSlug 自身有短 slug 守卫。
  // v14.42.5（用户指令：MC 双分列表区分显示）：详情级抓取——媒体分 + 用户分
  // 同一次请求透出（徽章双块渲染见 prependPlatformBadge）
  let mcDetails = null;
  if (enSeg && (!options.mcBudget || options.mcBudget.left > 0)) {
    if (options.mcBudget) options.mcBudget.left -= 1;
    mcDetails = await fetchMetacriticDetails(enSeg).catch(() => null);
  }
  if (mcDetails && mcDetails.metascore != null) {
    // v14.43.0：具体平台（标题标记 → MC 平台列表兜底）+ 发售日期透出（4 徽章组）
    // v14.43.1：大类/徽章文案三元组单源（标题无机型标记时回落 MC 平台列表）
    const described = describePlatform(title, mcDetails.platforms, plat);
    return {
      mcScore: mcDetails.metascore,
      mcUserScore: mcDetails.userScore,
      mcName: enSeg,
      mcReleaseDate: mcDetails.releaseDate || '',
      ...platformBadgeFields(described),
      appId: null,
      name: gameName
    };
  }
  return {
    platformOnly: true,
    ...platformBadgeFields(describePlatform(title, null, plat)),
    appId: null,
    name: gameName
  };
}

// Phase 2——appId 解析：目录索引 → 标题检索 → EN 段兜底 → 社区搜索 →
// 详情页信号回捞 → 负缓存记录（含网络故障守卫，v14.6.2 A2 语义内聚于此）。
/**
 * @param {string} gameName
 * @param {Object} options
 * @param {{correctAppId: string, wrongAppId: string|null}|null} corr
 * @param {string|number|null} usableAppId 已知 appId（缓存过期/Demo 重搜场景跳过搜索）
 * @returns {Promise<{appId: string|number, name: string, englishName: string|null, searched: boolean, source: string}|{networkFailed: true}|null>}
 *   null = 确认未找到（负缓存已按守卫语义处理）；`{networkFailed:true}` =
 *   窗口内有 API 失败，无法区分"未找到"与"网络故障"（v14.28.8 故障语义分离）；
 *   englishName 在 usableAppId 直取路径为 null（调用方 5.5 步按 pickRegistryEnName 补齐）；
 *   source = 命中来源（v14.28.6 R4-B，仅作推测依据展示，不参与置信度判定）
 */
async function phaseSearch(gameName, /** @type {RatingOptions} */ options, corr, usableAppId) {
  // v14.28.9：search 阶段轨迹（enter 无 exit / fail 即"未完成"，供离线定位卡点）
  const traceT0 = Date.now();
  const traceGameKey = gameKeyOf(gameName);
  recordTrace({ stage: 'search', event: 'enter', gameKey: traceGameKey });
  let foundAppId = usableAppId;
  let foundName = gameName;
  /** @type {string} */
  let searchSource = 'unknown';
  /** @type {import('../core/types.js').SteamSearchResult|null} */
  let searchResult = null;
  if (!foundAppId) {
    // v14.6：全量目录离线索引（调研建议 1）——归一化精确命中免网络。
    const dirHit = await matchAppListExact(gameName, corr ? corr.wrongAppId : null);
    if (dirHit) {
      searchResult = { appId: dirHit.appId, name: dirHit.name, englishName: dirHit.name };
      searchSource = 'directory';
    } else {
      searchResult = await searchSteamAppId(parseGameTitle(gameName), gameName, corr ? corr.wrongAppId : null);
      if (searchResult) searchSource = 'storesearch';
      // v14.3.2（P2-1）：中文检索未命中 → raw 标题英文段兜底（同 detail 管线）
      if (!searchResult && options.rawTitle) {
        const enSeg = (options.rawTitle.match(/[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ0-9 ®™©:&.'\-]{5,}/) || [''])[0].trim();
        if (enSeg) {
          searchResult = await searchSteamAppId([enSeg], options.rawTitle, corr ? corr.wrongAppId : null, 'english');
          if (searchResult) searchSource = 'english';
          // v14.6：社区搜索端点兜底（调研建议 3，免 key 仅英文）
          if (!searchResult) {
            searchResult = await searchCommunityApps(enSeg, options.rawTitle, corr ? corr.wrongAppId : null);
            if (searchResult) searchSource = 'community';
          }
        }
      }
    }
    if (!searchResult && options.pageUrl) {
      // v14.8.2（storesearch 新游戏盲区自愈）：站点详情页信号回捞（详见
      // 上面各注释——预算/校验/黑名单语义不变）
      /** @type {{appId: string, name: string, englishName: string}|null} */
      let probe = null;
      if (!options.probeBudget || options.probeBudget.left > 0) {
        if (options.probeBudget) options.probeBudget.left -= 1;
        probe = await probeDetailSignal(gameName, options.pageUrl, (corr && corr.wrongAppId) || null);
      }
      if (probe) {
        Logger.info('Steam', `详情页信号回捞命中: "${gameName}" → ${probe.appId} (${probe.name})`);
        searchResult = probe;
        searchSource = 'probe';
      }
    }
    if (!searchResult) {
      // 记录负缓存（v14.6.2 A2 网络故障守卫内聚）
      const apiStatus = getSteamApiStatus();
      if (apiStatus.failed === 0) {
        await recordNameIndex(gameName, null);
      } else {
        // v14.28.8：故障语义分离——窗口内有 API 失败时，不能把"没查到"当成
        // "确认 Steam 无此游戏"（此前返回 null，内容侧一律渲染「未找到」，
        // 断网与"游戏不在 Steam"完全同形）。返回哨兵由调用方转成 errorType。
        Logger.warn(
          'Steam',
          `列表页搜索未命中且窗口内 ${apiStatus.failed} 次 API 失败（疑似网络问题），跳过负缓存: "${gameName}"`
        );
        // v14.28.9：网络故障 → fail 且不补 exit（该阶段未完成 = 轨迹卡点）
        recordTrace({
          stage: 'search',
          event: 'fail',
          failKind: 'network',
          durMs: Date.now() - traceT0,
          gameKey: traceGameKey
        });
        return { networkFailed: true };
      }
      // 确定性未找到是正常终态：fail(notfound) + exit 关闭阶段
      recordTrace({
        stage: 'search',
        event: 'fail',
        failKind: 'notfound',
        durMs: Date.now() - traceT0,
        gameKey: traceGameKey
      });
      recordTrace({ stage: 'search', event: 'exit', durMs: Date.now() - traceT0, source: 'notfound' });
      return null;
    }
    foundAppId = searchResult.appId; // v14.13 B1：Phase2 摘取时补回（appId/name 赋值）
    foundName = searchResult.name;
  }
  recordTrace({
    stage: 'search',
    event: 'exit',
    durMs: Date.now() - traceT0,
    source: searchSource,
    gameKey: traceGameKey
  });
  // searched=false = 已知 appId 路径（englishName 由调用方 5.5 步补齐）
  return {
    appId: foundAppId,
    name: foundName,
    englishName: searchResult ? searchResult.englishName || searchResult.name : null,
    searched: !!searchResult,
    source: searchSource
  };
}

/**
 * 轻量级 Steam 好评率查询（列表页用，缓存优先，仅获取好评率）
 * @param {string} gameName
 * @param {RatingOptions} [options]
 */
export async function getSteamPositiveRate(gameName, options = {}) {
  if (!gameName) return null;

  // v14.28.6 R4-A：阶段回调——供批量链看门狗"卡在哪一步"留证与状态栏展示；
  // 观测出口异常绝不影响主流程（calling code 出错不能变成检索失败）
  const onPhase = typeof options.onPhase === 'function' ? options.onPhase : null;
  const phase = (/** @type {string} */ p) => {
    if (!onPhase) return;
    try {
      onPhase(p);
    } catch {
      /* 观测出口异常不改变检索语义 */
    }
  };
  phase('platform');

  // v14.10.0（用户需求：主机/模拟器条目 + 评分优先 Metacritic）：非 PC 平台
  // 识别在**一切 Steam 检索之前**——模拟器 ROM 包检索必错配（标题含大量游戏
  // 名片段），主机独占 Steam 无数据。模拟器 → 平台标签徽章（零网络）；主机 →
  // Metacritic 优先（标题 EN 段推导 slug，预算有界），无 EN/无分 → 平台标签。
  // 平台结果非 failed/非 miss——不进负缓存与重试语义（标签即终态）。
  const platResult = await phasePlatform(gameName, options);
  if (platResult) return platResult;

  // v14.6.2 修复（审查 A3）：人工纠正知识库提前——封面直取/缓存命中路径
  // 此前不校验 wrongAppId，用户报错纠正后列表页仍持续显示错徽章直至缓存
  // 过期（detail 管线 v3.3.13 已覆盖，列表侧同语义补齐）
  const corr = await lookupWrongReportCorrection(gameName);

  // 0. appId 优先（列表页封面图提取），否则名称索引
  // v14.28.6 R4-B：记录 appId 来源（推测依据展示用）
  let idSource = options.appId ? 'image' : 'unknown';
  /** @type {string|number|null} */
  let appId = options.appId ? String(options.appId) : null;
  if (!appId) {
    appId = await lookupAppIdByName(gameName);
    if (appId) idSource = 'index';
  }
  // 纠正黑名单命中（封面直取/索引粘性条目钉住的错 appId）→ 视为 miss 走重搜
  if (appId && corr && String(appId) === String(corr.wrongAppId)) {
    appId = null;
  }

  // v14.28.3：同一次调用内 Steam 缓存读去重——此前同一 appId 会
  // getSteamCacheEntry 三次（命中判定 :312 / type 校验 :368 / 写回合并 :484）。
  // 本函数在这三处之间不写 steam-cache（唯一写点 :513 在最后），因此复用首次
  // 读到的合并视图是安全的；批量链 90 项 × 3 → 1，减少 2 次/项的 await 往返。
  // Deduplicate the Steam cache read within one call (3 reads -> 1). This
  // function does not write the cache between the three read sites.
  /** @type {any} */
  let cachedEntryMemo = null;
  /** @type {string|null} */
  let cachedEntryMemoKey = null;
  /** @param {any} id */
  const readCachedOnce = async (id) => {
    const key = id === null || id === undefined ? null : String(id);
    if (key === null) return null;
    if (cachedEntryMemoKey === key) return cachedEntryMemo;
    cachedEntryMemo = await getSteamCacheEntry(id);
    cachedEntryMemoKey = key;
    return cachedEntryMemo;
  };

  // 2. 若有 appId，检查 Steam 动态缓存（含 Demo 自愈；v3.3.7：rating 模块有效判定）
  phase('cache');
  // v14.28.9：缓存读点轨迹（最小两处——正缓存命中 / 负缓存命中；其余记 miss）
  const cacheGameKey = gameKeyOf(gameName);
  /** @type {string} */
  let cacheLayer = 'miss';
  let usableAppId = appId;
  if (appId) {
    const cached = await readCachedOnce(appId);
    if (cached) cacheLayer = 'opfs'; // 条目存在但未命中有效 → 盘上缓存层
    const merged = /** @type {CachedMerged} */ (getMergedData(cached) || {});
    if (
      isModuleValid(cached, 'rating') &&
      merged.positiveRate !== undefined &&
      !needsRatingRefetch(merged) &&
      !hasInvertedReviewCounts(merged) // v14.21.0：倒挂污染条目不命中（重取自愈）
    ) {
      // 自愈：命中 Demo 版且无评测的缓存 → 视为无效，重新搜索完整版
      if (!isDemoCacheWithoutRating(merged)) {
        recordTrace({ stage: 'cache', event: 'hit', cacheLayer: 'memory', gameKey: cacheGameKey });
        // v14.29.0：同站冲突检查（URL 索引来源写入时已仲裁，名称索引来源
        // **从未仲裁过**——被污染的名称→appId 映射同样会钉住错误缓存；检查为
        // 零网络内存查，不改变命中语义，只降级置信度标注）
        /** @type {{source: string, existingUrl: string}|null} */
        let conflictHit = null;
        if (options.pageUrl) {
          conflictHit = await claimOrDetectMatch(gameName, options.pageUrl, appId);
          if (conflictHit) {
            recordUsageCounter('match.hostConflict'); // v14.29.0：冲突拦截计数（缓存命中路径同样落账）
            recordUsageEvent('match', 'hostConflict', { kind: conflictHit.source });
            Logger.warn(
              'Steam',
              `同站 appId 冲突（缓存命中，${conflictHit.source}）: "${gameName}" → ${appId}，降级推测标注`
            );
          }
        }
        // v5.0.0：统一命中返回（补写注册表 + 自愈 + 三段式字段）
        // v14.28.6 R4-B：附三要素置信度（确认/推测 + 依据）
        return attachMatch(await applyCacheHit(merged, appId, gameName), {
          gameName,
          resultName: merged.name,
          source: idSource,
          steamYear: yearOfDateString(merged.releaseDate || ''),
          conflictReason: conflictHit ? HOST_CONFLICT_NOTE : null
        });
      }
      usableAppId = null;
    } else if (await isDemoAppId(appId)) {
      // 缓存缺失/过期且该 appId 是 Demo 版 → 重新搜索完整版
      usableAppId = null;
    }
  } else if (!options.ignoreNegativeCache) {
    // 3. 无 appId 时，检查负缓存（列表页批量场景可忽略）
    if (await isRecentlySearchedNotFound(gameName)) {
      Logger.debug('Steam', `负缓存命中，跳过: ${gameName}`);
      recordTrace({ stage: 'cache', event: 'hit', cacheLayer: 'negative', gameKey: cacheGameKey });
      return null;
    }
  }
  recordTrace({ stage: 'cache', event: 'miss', cacheLayer, gameKey: cacheGameKey });

  try {
    // 4. 搜索 appId（v14.13 B1：Phase 2 步函数——目录/检索/EN 兜底/回捞/
    //    负缓存记录内聚；若已有 appId 但缓存过期，跳过搜索直接获取评价）
    /** @type {string|number|null} */
    let foundAppId = usableAppId;
    let foundName = gameName;
    /** @type {import('../core/types.js').SteamSearchResult|null} */
    let searchResult = null;
    // v14.28.6 R4-B：本次命中的搜索来源（未搜索时回落到 appId 来源）
    /** @type {string|null} */
    let searchSource = null;
    if (!foundAppId) {
      phase('search');
      const hit = await phaseSearch(gameName, options, corr, usableAppId);
      if (!hit) {
        // v14.43.0（用户需求：非 Steam 发售的 PC 游戏）：确认无值后查负缓存
        // MC 元数据（详情管线兜底时单次写入）——命中直返 steamMissing 徽章
        //（MC 分 + Steam 未发售标签），与详情页同形状（铁律 18 双管线一致）。
        // 列表侧零新增 MC 请求（预算纪律：MC 兜底仅发生在详情 miss 单次）。
        // v14.43.0: serve the cached Metacritic supplement (written once by
        // the detail pipeline); the list never fetches MC itself.
        const missMeta = await getNotFoundMeta(gameName);
        if (missMeta && typeof missMeta.mcScore === 'number') return steamMissingResult(gameName, missMeta);
        return null;
      }
      // v14.28.8：网络/限流故障 ≠ 未找到——显式标记 errorType，内容侧据此渲染
      // 「网络异常·点击重查」而不是「未找到」；noRetry 避免全站不可达时批内
      // 每个条目再陪跑一轮重试（总量有界，用户可点击重查）。
      if (/** @type {any} */ (hit).networkFailed) {
        return {
          positiveRate: null,
          ratingDesc: null,
          appId: null,
          name: gameName,
          failed: true,
          errorType: 'network',
          noRetry: true
        };
      }
      const resolved =
        /** @type {{appId: string|number, name: string, englishName: string|null, searched: boolean, source: string}} */ (
          hit
        );
      foundAppId = resolved.appId;
      foundName = resolved.name;
      searchResult = resolved.searched
        ? { appId: resolved.appId, name: resolved.name, englishName: resolved.englishName }
        : null;
      searchSource = resolved.source || null;
    }

    // 4.5 appId 校验（v3.2.6，v3.3.2 按需化）：DLC 等非游戏本体 → 自动解析为
    // 所属本体（fullgame）；其他非本体类型（bundle/mod/music 等）→ 返回 type 标记。
    // 网络失败时保持原值继续（防误杀）。**按需执行**：缓存条目已有 type（说明该
    // appId 此前已校验并解析为本体）或游戏名不疑似附属内容（正常游戏名几乎不可
    // 能是 DLC/bundle）时跳过网络校验，省 1 请求/游戏——批量列表页请求量减 20%，
    // 显著降低 Steam 限流与慢网下批内挂起风险。
    // appId validation (on-demand since v3.3.2): a DLC resolves to its base game,
    // other non-base types (bundle/mod/music) return a type marker. Skipped when
    // the cache already carries a type (already validated/resolved) or the name
    // shows no add-on hints — saves 1 request per game (~20% fewer in batch).
    /** @type {string|null} */
    let appType = null;
    // v14.29.0：DLC→本体折叠标记——资料片/附属内容页合法地解析到本体 appId
    //（同站"本体页 + 资料片页"命中同一 appId 是正确行为），冲突检查豁免
    let dlcCollapsed = false;
    if (foundAppId) {
      phase('validate');
      // v3.3.7：缓存 type 从合并视图读取（meta 模块）
      const cachedType = usableAppId ? (await readCachedOnce(usableAppId)) || null : null;
      const cachedTypeVal = cachedType ? /** @type {CachedMerged} */ (getMergedData(cachedType) || {}).type : null;
      if (cachedTypeVal) {
        appType = cachedTypeVal;
      } else if (ADDON_NAME_PATTERN.test(foundName)) {
        const baseCheck = await fetchSteamAppDetails(foundAppId, 'schinese').catch(() => null);
        if (baseCheck) {
          appType = baseCheck.type || 'game';
          const baseId = baseAppIdFromDetails(baseCheck);
          if (baseId && baseId !== String(foundAppId)) {
            Logger.warn(
              'Steam',
              `appId ${foundAppId} 为 DLC/非本体，自动解析为本体 ${baseId}（${(baseCheck.fullgame && baseCheck.fullgame.name) || ''}）`
            );
            foundAppId = baseId;
            foundName = (baseCheck.fullgame && baseCheck.fullgame.name) || foundName;
            dlcCollapsed = true; // v14.29.0：本体折叠 → 同站冲突豁免
          } else if (!baseId) {
            // bundle/mod/music 等非本体且无法解析：返回 type 标记（徽章显示 type 值而非"未找到"）
            Logger.warn('Steam', `appId ${foundAppId} 类型 ${baseCheck.type} 非游戏本体且无法解析，返回 type 标记`);
            return { positiveRate: null, ratingDesc: null, appId: foundAppId, name: foundName, type: baseCheck.type };
          }
        }
      }
    }

    // 5. 获取评价统计（好评率 + 近 30 天好评率，v3.3.6 一次请求同取）。
    //    获取失败（网络/限流）→ 不写缓存并标记 failed，
    //    下次访问自动重试（避免 null 固化导致长期只显示 AppID）。
    phase('reviews');
    const reviewSummary = await fetchReviewSummary(foundAppId);
    // v10.5.3：最终生效的评测统计——0 评测重搜本体成功后由 rs2 覆盖（此前
    // mergedData/返回值仍读旧 appId 的 reviewSummary，total 与新 appId 不一致）
    let finalSummary = reviewSummary;
    if (!reviewSummary) {
      Logger.warn('Steam', `好评率获取失败: ${gameName} (appId ${foundAppId})，不写缓存待重试`);
      return {
        positiveRate: null,
        ratingDesc: null,
        appId: foundAppId,
        name: foundName,
        failed: true,
        type: appType || 'game'
      };
    }
    /** @type {number|null} */
    let positiveRate = null;
    /** @type {string|null} */
    let ratingDesc = null;
    /** @type {number|null} */
    let recentRate = null;
    let recentTotal = 0;
    if (reviewSummary) {
      ratingDesc = reviewSummary.desc || null;
      // v14.8.2：低评测形态 positive=null（Steam 未生成整体评价）→ 正确落入
      // "暂无整体评价"语义（5.5 步 0 评测同路径），不得算出 NaN
      if (reviewSummary.total > 0 && reviewSummary.positive != null) {
        positiveRate = Math.round((reviewSummary.positive / reviewSummary.total) * 100);
      }
      if (reviewSummary.recent) {
        recentRate = reviewSummary.recent.rate;
        recentTotal = reviewSummary.recent.total;
      }
    }

    // 5.5 官方中英文名：搜索路径用搜索结果英文名；0 评测时轻量获取官方名
    //     并验证 Demo/附属内容（校验失败 → 重搜本体）。
    //     v3.3.2：officialEn 已有可靠英文名时仅请求 schinese（省 1 请求/0 评测游戏）
    let officialCn = foundName;
    let officialEn = searchResult ? searchResult.englishName || foundName : pickRegistryEnName(gameName, foundName);
    // v14.9.1：发售日期/未发售标记（5.5 步顺带提取——徽章"新游/未发售"标签 +
    // 悬停展示，让用户知晓为何只有 AppID：刚发售或评测不足）
    let fetchedReleaseDate = '';
    let fetchedComingSoon = false;
    if (positiveRate === null) {
      phase('names');
      // 英文名缺失时才并行补英文（避免 validateSteamNames 误判重搜）
      const needsEn = !/[A-Za-z]{2,}/.test(officialEn);
      const [cnData, enData] = await Promise.all([
        fetchSteamAppDetails(foundAppId, 'schinese').catch(() => null),
        needsEn ? fetchSteamAppDetails(foundAppId, 'english').catch(() => null) : Promise.resolve(null)
      ]);
      officialCn = (cnData && cnData.name) || officialCn;
      if (cnData && cnData.release_date) {
        fetchedReleaseDate = cnData.release_date.date || fetchedReleaseDate;
        fetchedComingSoon = !!cnData.release_date.coming_soon;
      }
      if (enData && enData.name) officialEn = enData.name;
      // 名称校验：Demo/试玩或附属内容 → 视为无效匹配，重搜本体
      const nameCheck = validateSteamNames(officialCn, officialEn);
      if (!nameCheck.valid || DEMO_NAME_PATTERN.test(officialCn + ' ' + officialEn)) {
        Logger.warn('Steam', `0评测匹配无效(${nameCheck.issues.join('/')}): ${foundAppId} ${officialCn}，重搜`);
        const reSearch = await searchSteamAppId(parseGameTitle(gameName), gameName, corr ? corr.wrongAppId : null);
        if (reSearch) {
          foundAppId = reSearch.appId;
          foundName = reSearch.name;
          officialCn = reSearch.name;
          officialEn = reSearch.englishName || officialCn;
          const rs2 = await fetchReviewSummary(foundAppId);
          if (rs2) {
            finalSummary = rs2; // v10.5.3：重搜后以新 appId 的统计为准
            ratingDesc = rs2.desc || null;
            if (rs2.total > 0 && rs2.positive != null) positiveRate = Math.round((rs2.positive / rs2.total) * 100);
            if (rs2.recent) {
              recentRate = rs2.recent.rate;
              recentTotal = rs2.recent.total;
            }
          }
        }
      }
    }

    // 6. 合并写入 Steam 动态缓存（自愈场景不留存旧 Demo 数据；含封面/type 供补写）。
    //    确认 0 评测（positiveRate null）时记录重试时间，冷却期内不再重复请求。
    //    v3.3.6：近 30 天好评率随同一请求写入缓存（徽章三段式数据源）。
    //    v3.3.7：existing 为模块合并视图（setSteamCacheEntry 按字段自动路由，
    //    只更新 meta/rating 模块，detail/spy 保留）。
    phase('write');
    //    v3.3.8：列表页独立获取最近更新日期（不依赖详情页访问；缓存已有则复用；
    //    GetNewsForApp 在 api.steampowered.com 独立限流域，不影响商店 API 配额）。
    const existing = /** @type {CachedMerged} */ (
      usableAppId ? getMergedData(await readCachedOnce(usableAppId)) || {} : {}
    );
    const headerImage = coverImageFor(foundAppId, options.cover);
    let lastUpdate = existing.lastUpdate || null;
    if (!lastUpdate) {
      lastUpdate = await fetchLastUpdate(foundAppId).catch(() => null);
    }
    const mergedData = {
      ...existing,
      appId: foundAppId,
      name: foundName,
      englishName: officialEn,
      positiveRate,
      ratingDesc,
      headerImage,
      type: appType || 'game',
      // v10.5.3：totalReviews/positiveReviews/negativeReviews 统一读
      // finalSummary（0 评测重搜后以新 appId 为准，修复旧值不一致）
      totalReviews: finalSummary ? finalSummary.total : 0,
      positiveReviews: finalSummary ? finalSummary.positive : null,
      negativeReviews: finalSummary ? finalSummary.negative : null,
      recentPositiveRate: recentRate,
      recentTotalReviews: recentTotal,
      lastUpdate: lastUpdate || existing.lastUpdate || null,
      // v14.9.1：发售日期/未发售随缓存持久化（缓存命中路径徽章标签复用）
      releaseDate: fetchedReleaseDate || existing.releaseDate || '',
      comingSoon: fetchedComingSoon || !!existing.comingSoon,
      ratingRetriedAt: positiveRate === null ? Date.now() : existing.ratingRetriedAt
    };
    appendRatingHistory(mergedData, positiveRate); // v14.15.0 N1：走势点
    await setSteamCacheEntry(foundAppId, mergedData);

    // 7. 同步更新游戏注册表和名称索引：官方中英文名 + 封面图 + 标题变体 + type
    //    v14.29.0：同站 appId 冲突 → 本次映射疑似错配，**不写**名称索引与
    //    注册表变体（防错误一侧固化），结果强制「推测」并带 matchConflict 标记
    //    （内容侧跳过该条 URL 索引回写；双保险：RECORD_DOWNLOAD_URLS_BATCH
    //    侧仲裁同样拒写冲突绑定）。
    /** @type {{source: string, existingUrl: string}|null} */
    let conflictHit = null;
    if (options.pageUrl && !dlcCollapsed) {
      conflictHit = await claimOrDetectMatch(gameName, options.pageUrl, foundAppId);
      if (conflictHit) {
        recordUsageCounter('match.hostConflict'); // v14.29.0：冲突拦截计数
        recordUsageEvent('match', 'hostConflict', { kind: conflictHit.source });
        Logger.warn(
          'Steam',
          `同站 appId 冲突（${conflictHit.source}）: "${gameName}" → ${foundAppId}，另一页已绑定；降级推测且不写名称索引`
        );
      }
    }
    if (!conflictHit) {
      await recordGameInRegistry(/** @type {string|number} */ (foundAppId), {
        cnName: officialCn,
        enName: officialEn,
        gameName,
        coverImage: headerImage,
        type: appType || 'game'
      });
      await recordNameIndex(gameName, foundAppId);
    }

    return attachMatch(
      {
        positiveRate,
        ratingDesc,
        appId: foundAppId,
        name: foundName,
        // v10.5.3：好评/差评原始条数随返回（列表页综合评分徽章数据源；
        // finalSummary 同 mergedData——重搜后以新 appId 统计为准）
        totalReviews: finalSummary ? finalSummary.total : 0,
        positiveReviews: finalSummary ? finalSummary.positive : null,
        negativeReviews: finalSummary ? finalSummary.negative : null,
        recentPositiveRate: recentRate,
        recentTotalReviews: recentTotal,
        lastUpdate: lastUpdate || existing.lastUpdate || null,
        // v14.9.1：发售日期/新发售标记随返回（徽章"新游/未发售"标签 + 悬停展示）
        releaseDate: fetchedReleaseDate || existing.releaseDate || '',
        comingSoon: fetchedComingSoon || !!existing.comingSoon,
        isNewRelease: !fetchedComingSoon && isNewReleaseDate(fetchedReleaseDate || existing.releaseDate || '')
      },
      {
        gameName,
        resultName: foundName,
        source: searchSource || idSource,
        steamYear: yearOfDateString(fetchedReleaseDate || existing.releaseDate || ''),
        conflictReason: conflictHit ? HOST_CONFLICT_NOTE : null
      }
    );
  } catch (e) {
    Logger.warn('Steam', `获取好评率异常: ${gameName}`, String(e));
    Logger.debug('Steam', '获取Steam好评率失败:', String(e));
    return null;
  }
}
