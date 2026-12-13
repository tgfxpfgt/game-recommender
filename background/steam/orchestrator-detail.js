/**
 * 游戏雷达 Game Radar - 详情页搜索管线 / Detail-Page Search Pipeline
 *
 * v14.3.0（第五轮 B4）：由 orchestrator.js 拆分——searchSteamGame 全流程：
 * 名称索引 → 人工纠正知识库 → 动态缓存（含 Demo 自愈）→ 兜底搜索
 * （Bing/LLM）→ 完整详情 → 三层缓存写入。
 * The detail-page pipeline: name index → wrong-report corrections → dynamic
 * cache (demo self-heal) → fallback search (Bing/LLM) → full details →
 * 3-layer cache writes.
 * v14.14.0（重构序 6b）：searchSteamGame ~272 行拆分——缓存命中判定
 * tryCacheServed / 搜索流 searchAppIdFlow / 详情获取 fetchDetailsResolveDlc /
 * 缓存写入 writeSearchCaches 提为模块函数；主函数只做编排（行为不变）。
 * searchSteamGame split: cache-hit check, search flow, detail fetch and
 * cache writes extracted as module functions; the main fn only orchestrates.
 */
import {
  searchSteamAppId,
  searchCommunityApps,
  fetchSteamFullDetailsByAppId,
  isDemoAppId,
  ensureRegistryEntry,
  ensureValidRegistryNames,
  needsRatingRefetch,
  hasInvertedReviewCounts, // v14.21.0：评价数倒挂污染指纹（旧回退误写条目自愈）
  planDetailRefresh, // v14.28.8：缓存残缺时的模块级部分刷新计划
  namesRelated,
  coreTokensOf // v14.6.2 审查 A11：英文内容词单源（排噪声词）
} from './api.js';
import {
  isModuleValid,
  getModuleData,
  getMergedData,
  getSteamCacheEntry,
  setSteamCacheEntry,
  isDetailCacheComplete // v14.28.8：完整性单源（按字段所属模块判定）
} from '../storage/steam-cache.js';
import { recordGameInRegistry } from '../storage/registry.js';
import {
  lookupAppIdByName,
  recordNameIndex,
  isRecentlySearchedNotFound,
  deleteNameIndexEntry,
  recordNotFoundMeta, // v14.43.0：notfound→MC 兜底元数据（双管线复用）
  getNotFoundMeta
} from '../storage/name-index.js';
import { lookupWrongReportCorrection } from '../storage/wrong-reports.js';
import { getManualPlatform } from '../storage/manual-platforms.js'; // v14.19.0：手动主机机型映射
import { parseGameTitle } from '../core/title-parser.js';
import { Logger } from '../storage/logger.js';
import { detailSteamCacheTtlMs } from '../core/constants.js';
import { llmMatchGame, webSearchFallback } from './ai-fallback.js'; // v6.4.16/17：规则匹配失败后的匹配兜底
import { getSteamApiStatus } from '../core/api-monitor.js'; // v9.7.0：网络故障期跳过负缓存
import {
  appendRatingHistory,
  isDemoCacheWithoutRating,
  resolveDlcToBase,
  steamMissingResult // v14.43.0：steamMissing 统一构造（铁律 18 双管线单源）
} from './orchestrator-shared.js'; // v14.15.0 N1：走势历史
import { matchAppListExact } from './app-list-index.js'; // v14.6：全量目录离线索引
import { getCompiledRetrievalRules } from '../../shared/retrieval-vocab.js'; // v14.6.3 R1：词表单源
import { captureMismatchSample } from './mismatch-samples.js'; // v14.8 批次 15：未命中自动采集
import { attachMatchConfidence, extractTitleYear, yearOfDateString } from './match-confidence.js'; // v14.28.7 R4-B3；v14.31.0 字段装配单源
import {
  detectOffSteamPlatform,
  detectPlatform,
  trimPlatformTokens,
  extractEnNameSegment,
  describePlatform,
  platformBadgeFields
} from '../../shared/platform-detect.js'; // v14.28.7 R4-B3；v14.29.2 平台预检；v14.43.0：具体机型文案；v14.43.1：大类/徽章文案三元组单源
import { fetchMetacriticScore, fetchMetacriticDetails, fetchMetacriticReviews } from './api-metacritic.js'; // v14.42.8：+ 评论原文（详情浮窗一次请求，用户指令） // v14.42.5：MC 全量详情

// ============ 匹配置信度打标（v14.28.7 R4-B3）/ Match confidence ============
// 用户裁决：详情面板与浮窗必须与列表徽章同尺子标推测——"只在列表标推测等于
// 没修，用户看到错配的地方就是详情"。页面身份取 rawTitle（document.title，
// 平台/年份标记都在这里），标题比对用 Steam 命中名；字段随响应下发不落缓存
//（规则升级后旧缓存不会被旧判定钉死）。
// Same ruler as the list badge; the page identity comes from rawTitle (platform
// and year live there). Fields ride the response only, never the cache.
/**
 * @template {Record<string, any>} T
 * @param {T} result
 * @param {string} gameName
 * @param {string} pageTitle
 * @param {string} source
 * @returns {T}
 */
function attachMatch(result, gameName, pageTitle, source) {
  if (!result || typeof result !== 'object') return result;
  const page = pageTitle || gameName;
  // v14.31.0：字段装配单源化至 attachMatchConfidence（与列表管线同一函数——
  // 五字段集/matchConflict 语义防两位置漂移；本包装只保留详情特有的输入：
  // 页面身份 = rawTitle 回退 gameName）
  /** @type {any} */
  return attachMatchConfidence(result, {
    gameName: page,
    resultName: result.name || '',
    platform: detectOffSteamPlatform(page) ? 'non-pc' : 'pc',
    pageYear: extractTitleYear(page),
    steamYear: yearOfDateString(result.releaseDate),
    source
  });
}

// ============ 平台预检（v14.29.2，用户报告：主机/模拟器详情页仍走 PC 流程）============
// 列表页 phasePlatform（v14.10.0 起）在任何 Steam 检索前做平台识别——详情页
// 管线此前缺这一步：主机整合/模拟器/移植版条目照样发 storesearch/目录检索
//（模拟器 ROM 包检索必错配，主机独占 Steam 无数据），浪费整套检索预算后才
// 落到手动面板。此处与列表页同语义补齐，优先序与 phasePlatform 一致：
// 手动映射 > 模拟器（platformOnly 零网络终态）> 主机（Metacritic 优先，
// 预算单次）> PC（返回 null 继续常规管线）。
// PC guard 优先由 detectPlatform 内部保证（"PC|Xbox"双平台条目不误入）。
// Detail-page platform pre-check, same semantics and priority order as the
// list pipeline's phasePlatform: manual mapping > emulator (zero-network
// platformOnly) > console (Metacritic first) > PC (null = regular pipeline).
/**
 * MC 形态统一构造（浮窗 MC 视图模板所需字段；数组字段按模板归一化语义补空）
 * v14.43.1：described = {kind, tag|label}——platformKind（大类）+ platformTag
 *（徽章文案）经 platformBadgeFields 单源装配，与列表管线同形。
 * @param {string} gameName
 * @param {{kind: string, label?: string, tag?: string}} described
 * @param {number|null} mcScore
 * @param {string|null} mcName
 * @returns {Record<string, any>}
 */
function platformOnlyResult(gameName, described, mcScore, mcName) {
  return {
    appId: null,
    name: gameName,
    platformOnly: true,
    ...platformBadgeFields(described),
    mcScore,
    mcName,
    genres: [],
    userTags: [],
    developers: [],
    description: '',
    reviews: []
  };
}

// v14.43.0（用户需求：游戏三分类——非 Steam 发售的 PC 游戏标 MC + Steam
// 未发售）：Steam 管线确认无值（负缓存已写）后的 Metacritic 兜底。EN 段剥
// 平台词推 slug，单次 MC 请求（详情页单条目预算纪律）；命中即写负缓存
// meta——列表管线后续经 getNotFoundMeta 直返同形状结果（零新增请求，铁律
// 18 双管线同源）。MC 无分返回 null（维持 notfound 语义，不空标）。
// v14.43.0: Metacritic fallback after a confirmed Steam miss; the score is
// persisted on the negative-cache entry and reused by the list pipeline.
/**
 * @param {string} gameName
 * @param {{[k: string]: any}} [options]
 * @returns {Promise<Record<string, any>|null>} MC 命中返回 steamMissing 结果；否则 null（维持 notfound）
 */
async function trySteamMissingMc(gameName, options = {}) {
  const enSeg = trimPlatformTokens(extractEnNameSegment(String(options.rawTitle || gameName)));
  if (!enSeg) return null;
  // v14.42.5：详情级抓取（媒体分 + 用户分 + 结构化信息单次抓取）
  const mc = await fetchMetacriticDetails(enSeg).catch(() => null);
  if (!mc || typeof mc.metascore !== 'number') {
    // 议题③（用户指令：Steam 和 MC 都找不到，就如实反馈，不凑数）：MC 也
    // 未命中 → 落 attempted 标记（handlers 组装「双无收录」如实文案），返回
    // null 维持 notfound 语义——绝不虚挂分数或平台数据。
    await recordNotFoundMeta(gameName, { attempted: true });
    return null;
  }
  const meta = {
    mcScore: mc.metascore,
    mcName: mc.mcName,
    userScore: mc.userScore,
    criticCount: mc.criticCount,
    genres: mc.genres,
    platforms: mc.platforms,
    releaseDate: mc.releaseDate,
    publishers: mc.publishers,
    description: mc.description,
    contentRating: mc.contentRating,
    image: mc.image,
    screenshot: mc.screenshot
  };
  await recordNotFoundMeta(gameName, meta);
  // v14.42.8（用户指令：详情页浮窗增加一次评论原文请求并展示；列表页保持
  // 现状——本抓取仅发生在详情兜底路径，评论随 meta 两管线持久化复用）
  const reviews = await fetchMetacriticReviews(enSeg).catch(() => []);
  if (reviews.length > 0) await recordNotFoundMeta(gameName, { ...meta, reviews });
  Logger.info(
    'Steam',
    'Steam 未找到 → Metacritic 兜底命中: "' + gameName + '" → MC ' + mc.metascore + ' · 评论 ' + reviews.length + ' 条'
  );
  return steamMissingResult(gameName, { ...meta, reviews });
}

/**
 * @param {string} gameName
 * @param {{[k: string]: any}} [options]
 * @returns {Promise<Record<string, any>|null>} 非平台终态返回 null（继续常规管线）
 */
async function phaseDetailPlatform(gameName, options = {}) {
  // 手动映射优先于一切识别与索引（与列表 phasePlatform 同语义——映射 mcScore
  // 缺失的主机条目按主机条目走 MC 预算补查一次，而非固化"MC —"）
  const manual = await getManualPlatform(gameName);
  if (manual) {
    if (manual.kind === 'console' && manual.mcScore != null) {
      return platformOnlyResult(gameName, manual, manual.mcScore, manual.mcName);
    }
    if (manual.kind === 'console') {
      const enSegManual = trimPlatformTokens(extractEnNameSegment(manual.mcName || gameName));
      if (enSegManual) {
        const mcRetry = await fetchMetacriticScore(enSegManual).catch(() => null);
        if (mcRetry != null) return platformOnlyResult(gameName, manual, mcRetry, enSegManual);
      }
    }
    return platformOnlyResult(gameName, manual, null, null);
  }
  // 标题级平台识别 + 分类页提示词（v14.42.0）——详情页站点标注的平台段
  //（XDGAME 详情标题旁的"Xbox移植"徽章/面包屑分类）经 SEARCH_STEAM
  // platformHint 透传，与标题拼接后分段匹配；语义与列表页 phasePlatform
  // 一致（`name|hint` 拼接、PC guard 由 detectPlatform 内部优先保证）。
  // 此前详情页仅标题级识别：非 PC 专列页条目标题不含平台段（标签在标题外
  // 独立元素），整页走 PC 检索必错配（"刺猬索尼克2006/Sonic the Hedgehog
  // 2006"检出 Xbox 360 版 Steam 条目并挂错误好评率徽章）。
  // Detail platform check now consumes the site-annotated hint (v14.42.0);
  // same name|hint concatenation semantics as the list pipeline.
  const hint = typeof options.platformHint === 'string' ? options.platformHint.trim() : '';
  const title = hint ? `${gameName}|${hint}` : gameName;
  const plat = detectPlatform(title);
  if (plat.kind === 'pc') return null;
  // v14.42.3（用户裁决）：模拟器条目与主机共用 MC 路径——精确 slug、单次
  // 尝试、miss 如实（MC — 平台标签），不做模糊凑数。零网络早退退役。
  // v14.42.3 (user-ruled): emulator shares the console MC path — exact slug,
  // single attempt, honest miss. Zero-network shortcut retired.
  // 主机条目：Metacritic 优先（EN 段剥平台词后推 slug；预算 = 单次，与列表
  // phasePlatform 一致——详情页访问语义是单条目，无需批量预算对象）
  const enSeg = trimPlatformTokens(extractEnNameSegment(gameName));
  // v14.42.5（用户指令：MC 双分显示）：详情级抓取透出用户分（MC 视图双徽章）
  const mc = enSeg ? await fetchMetacriticDetails(enSeg).catch(() => null) : null;
  const mcScore = mc && mc.metascore != null ? mc.metascore : null;
  // v14.43.0：具体平台（标题标记 → MC 平台列表兜底，与列表 phasePlatform 同语义）
  // v14.43.1：大类/徽章文案三元组单源（platformKind 供内容侧选提示文案）
  const described = describePlatform(title, mc && mc.platforms, plat);
  const result = platformOnlyResult(gameName, described, mcScore, mcScore != null ? enSeg : null);
  if (mc && mc.userScore != null) result.mcUserScore = mc.userScore;
  if (mc && mc.releaseDate) result.mcReleaseDate = mc.releaseDate; // v14.43.0：4 徽章组
  return result;
}

/**
 * 搜索游戏并获取完整 Steam 详情（详情页/浮窗使用）
 * 流程：名称索引 → 动态缓存（含 Demo 自愈）→ 搜索 → 完整详情 → 三层缓存。
 * Search a game and fetch full Steam details (detail pages/panels).
 * v14.14.0（重构序 6b）：searchSteamGame ~272 行拆分——缓存命中判定
 * tryCacheServed / 搜索流 searchAppIdFlow / 详情获取 fetchDetailsResolveDlc /
 * 缓存写入 writeSearchCaches 提为模块函数；主函数只做编排（行为不变）。
 * searchSteamGame split: cache-hit check, search flow, detail fetch and
 * cache writes extracted as module functions; the main fn only orchestrates.
 * @param {string} gameName
 * @param {{[k: string]: any}} [options]
 */
/**
 * @param {string} gameName
 * @param {{[k: string]: any}} [options]
 * @returns {Promise<Record<string, any>|null>} GameResult 形态（动态多面：
 *   Steam 命中 / platformOnly+mcScore 平台终态 / null）——类型化收口随
 *   GameResult 重写切片（本切片仅消除隐式 any，不改返回形状）
 */
export async function searchSteamGame(gameName, options = {}) {
  // v14.19.0 手动映射 + v14.29.2 平台预检（模拟器/主机条目）统一在
  // phaseDetailPlatform 短路——优先序与列表页 phasePlatform 一致（映射 >
  // 模拟器 > 主机 > PC），主机整合/移植版条目不再先发整套 Steam 检索后才
  // 落到手动面板。返回 null = PC 条目，继续常规管线。
  const platResult = await phaseDetailPlatform(gameName, options);
  if (platResult) return platResult;
  // v14.3.2：Phase 0 — 元素直取 appId + DLC 解析（内容侧封面图提取的 appId 作为起点，
  // 经 resolveDlcToBase 解析后与名称索引/纠正路径汇合——统一入口消 aside 双管线分叉）
  // v14.28.7 R4-B3：页面身份 = rawTitle（含平台/年份标记），无则退 gameName
  const pageTitle = options.rawTitle || gameName;
  /** @type {string|number|null} */
  let appId = null;
  // v14.28.7 R4-B3：appId 来源链（文案证据，仅随响应展示）
  /** @type {string} */
  let appIdSource = 'unknown';
  if (options.appId) {
    appId = await resolveDlcToBase(String(options.appId));
    if (appId) appIdSource = 'image';
  }

  // 1. 通过名称索引查找 appId / Lookup appId via name index
  if (!appId) {
    appId = await lookupAppIdByName(gameName);
    if (appId) appIdSource = 'index';
  }

  // 1.5 人工纠正知识库优先（v3.3.13）：该标题曾报错并手动确认了正确 appid——
  // 用户确认 > 自动匹配；同时清除该名负缓存（纠正名不应被负缓存拦截）
  const correction = await lookupWrongReportCorrection(gameName);
  /** @type {string|number|null} */
  let excludeAppId = null;
  if (correction) {
    appId = correction.correctAppId;
    appIdSource = 'correction';
    excludeAppId = correction.wrongAppId;
    await deleteNameIndexEntry(gameName);
  }

  // 2. 若有 appId，检查 Steam 动态缓存（v3.3.7 模块化：detail 模块有效且
  //    数据完整才命中——列表页仅 rating 模块的条目不满足，转完整拉取，
  //    拉取只更新 detail/spy 模块，meta/rating 保留）。
  //    v3.3.10：命中前校验标题与缓存名相关——名称索引粘性条目（历史误写
  //    钉死 appId）在此被推翻，转重新搜索自愈（如 16598 页误钉 2001760）
  // v14.28.8：缓存未命中时的部分刷新上下文（仅 appId 分支可产生；声明在
  // 函数作用域供下方拉取段消费——无缓存条目时保持 undefined = 全量拉取）
  /** @type {string[]|undefined} */
  let refreshModules;
  /** @type {Record<string, any>|null|undefined} */
  let cachedMerged;
  if (appId) {
    // v14.14.0（重构序 6b）：命中判定/Demo 自愈/注册表补写提取为 tryCacheServed
    const hit = await tryCacheServed(gameName, appId);
    // v14.28.7 R4-B3：命中同样标置信度（来源链 = 上图取/名称索引/人工纠正）
    if (hit.served && hit.merged) return attachMatch(hit.merged, gameName, pageTitle, appIdSource);
    appId = hit.appId ?? null;
    refreshModules = hit.refreshModules;
    cachedMerged = hit.cachedMerged;
  } else if (!options.ignoreNegativeCache && (await isRecentlySearchedNotFound(gameName))) {
    // 3. 无 appId 时，检查负缓存（v10.9.2：ignoreNegativeCache 可穿透——详情页
    // 对未命中自动重试一次，历史失败遗留的负缓存不再永久阻断自动匹配）
    // v14.43.0：负缓存带 MC 兜底元数据 → 直返 steamMissing 结果（评分后续
    // 访问零请求；穿透负缓存的重试语义不变）
    // v14.43.0: serve the cached Metacritic supplement without any request.
    const missMeta = await getNotFoundMeta(gameName);
    if (missMeta && typeof missMeta.mcScore === 'number') return steamMissingResult(gameName, missMeta);
    return null;
  }

  try {
    // 4. 搜索 appId（若已有 appId 但缓存过期，跳过搜索直接获取详情；
    //    v3.3.13：排除曾报错的错误 appid）
    // v14.14.0（重构序 6b）：三阶段匹配（enSegment 交叉验证/英文兜底）随搜索流
    // 移入模块函数 searchAppIdFlow
    // v14.7 批次 1（A-P2-1）：直取/名称索引来源的 appId 相关性护栏——
    // 缓存命中路径已有同款校验（上方 namesRelated），fresh-fetch 路径此前
    // 缺失：错误封面 appId 会被 fetch+缓存+索引三层钉死。搜索流/人工纠正
    // 来源可信（appIdTrusted），直取与索引来源不相关 → 转标题重搜一次。
    // Relevance guard for element-provided / name-index appIds (the cache-hit
    // path already has it); search/correction origins are trusted.
    /** @type {boolean} */
    let appIdTrusted = false;
    if (!appId) {
      const flow = await searchAppIdFlow(gameName, options, excludeAppId);
      if (!flow) return await trySteamMissingMc(gameName, options); // v14.43.0
      appId = flow.appId;
      appIdSource = flow.source;
      appIdTrusted = true;
    }
    const first = await fetchDetailsResolveDlc(appId, refreshModules);
    if (!first) return null;
    appId = first.appId;
    let result = first.detail;
    // 部分刷新：返回给 UI/校验用"旧合并视图 + 本次补到的字段"
    // Partial refresh: UI/validation see the old merged view + the fields fetched now.
    let view = refreshModules && cachedMerged ? { ...cachedMerged, ...result } : result;
    if (!namesRelated(gameName, view.name)) {
      if (appIdTrusted) {
        // 搜索流/纠正来源自带相关性校验，仍不相关 = 罕见边界（如改名）——
        // 保留结果（劣于反复重搜）；Trusted origins carry their own checks.
        Logger.warn('Steam', `相关性护栏: 可信来源 appId ${appId} ("${view.name}") 与 "${gameName}" 不相关，保留`);
      } else {
        Logger.warn(
          'Steam',
          `相关性护栏: 直取/索引 appId ${appId} ("${view.name}") 与标题 "${gameName}" 不相关，转标题重搜`
        );
        const again = await searchAppIdFlow(gameName, options, excludeAppId);
        if (!again) return await trySteamMissingMc(gameName, options); // v14.43.0
        appId = again.appId;
        appIdSource = again.source;
        // （v14.31.3）原此处重复赋值 appIdTrusted = true——重搜路径后续无读取
        //（护栏判断消费的是首次赋值），CodeQL useless-assignment 标记后删除
        const second = await fetchDetailsResolveDlc(appId); // 重搜后 appId 已变，plan 必须丢弃
        if (!second) return null;
        appId = second.appId;
        result = second.detail;
        view = result;
      }
    }

    // 6. 写入三层缓存（动态缓存+注册表+名称索引）——v14.14.0（重构序 6b）
    // 提取为 writeSearchCaches；写缓存只写 result（picked 子集），view 仅供返回
    await writeSearchCaches(appId, result, gameName, view);

    // v14.28.7 R4-B3：置信度在缓存写入之后打标——不落盘（规则升级即生效）
    return attachMatch(view, gameName, pageTitle, appIdSource);
  } catch (error) {
    console.error('Steam API 调用失败:', error);
    return null;
  }
}

// ============ 步骤 4 搜索流（v14.14.0 提取为模块函数）/ Search flow ============

/**
 * 步骤 4 搜索流——v14.7 批次 1 局部闭包提升为模块函数（护栏重搜路径复用）。
 * 目录索引精确命中 → 中文检索 → 三阶段匹配（enSegment 交叉验证/英文段兜底/
 * 社区端点）→ Bing/LLM 兜底 → 负缓存（网络故障期跳过）。
 * @param {string} gameName
 * @param {{[k: string]: any}} options
 * @param {string|number|null} excludeAppId
 * @returns {Promise<{appId: string|number, source: string}|null>}
 */
async function searchAppIdFlow(gameName, options, excludeAppId) {
  // v14.3.2：rawTitle 三阶段匹配（franchise 区分策略，审查报告 P1-A）
  // 阶段 1：中文检索（现有逻辑）
  // 阶段 2：交叉验证——内容词覆盖判据（替代 v14.3.1 零交集判据）：
  //   正确命中名覆盖 raw 英文段全部内容词；franchise 兄弟篇只覆盖头词、
  //   缺失特征词（如 "德米欧 x D&D" 缺 neverwinter/nights）。
  //   触发条件：rawWords ≥ 2 且（零交集 或 覆盖不全）→ 英文重搜 l=english。
  //   单调改进护栏：仅当英文结果覆盖严格更优才替换。
  // 阶段 3：中文全空 → raw 标题英文段兜底。
  const enSegment = options.rawTitle
    ? (options.rawTitle.match(/[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ0-9 ®™©:&.'\-]{5,}/) || [''])[0].trim()
    : '';
  // 版本级噪声词（命中名缺版本后缀属正常，不计入覆盖判据）——
  // v14.6.3 R1：单源 = shared/retrieval-vocab.js 编译产物
  const EDITION_WORDS = getCompiledRetrievalRules().editionWords;
  /** @param {string} s */
  const enWordsOf = (s) =>
    // v14.6.2 修复（审查 A11）：单源化至 coreTokensOf（排下载站噪声词
    // build/crack/repack 等）——原第二套实现把噪声段当内容词污染覆盖判据
    new Set(coreTokensOf(s).filter((w) => /^[a-z]/.test(w)));
  // v14.7 批次 1（A-P2-1）：步骤 4 搜索流提取为局部函数——直取/索引来源
  // 的 appId 相关性护栏失败时可重入（下方护栏用）。
  // Search flow extracted as a re-entrant helper for the relevance guard.
  // v14.6：全量目录离线索引（调研建议 1）——归一化精确命中作为检索结果
  //（阶段 2 交叉验证照常运行防 franchise 误配）；目录未命中走在线检索。
  /** @type {import('../core/types.js').SteamSearchResult|null} */
  let searchResult = null;
  // v14.28.7 R4-B3：命中来源（目录/商店检索/英文重搜/社区/兜底）
  /** @type {string} */
  let source = 'unknown';
  const dirHit = await matchAppListExact(gameName, excludeAppId);
  if (dirHit) {
    searchResult = { appId: dirHit.appId, name: dirHit.name, englishName: dirHit.name };
    source = 'directory';
  } else {
    searchResult = await searchSteamAppId(parseGameTitle(gameName), gameName, excludeAppId);
    if (searchResult) source = 'storesearch';
  }
  // 阶段 2：内容词覆盖交叉验证
  if (searchResult && enSegment) {
    const rawWords = [...enWordsOf(enSegment)].filter((w) => !EDITION_WORDS.has(w));
    const coverOf = (/** @type {string} */ name) => rawWords.filter((w) => enWordsOf(name).has(w)).length;
    const hitCover = coverOf(searchResult.name);
    // rawWords ≥ 2 护栏：单词段区分度不足，不触发
    const needEn = rawWords.length >= 2 && (hitCover === 0 || hitCover < rawWords.length);
    if (needEn) {
      Logger.info(
        'Steam',
        `交叉验证: 中文命中 "${searchResult.name}" 覆盖 ${hitCover}/${rawWords.length} 内容词（需 ${rawWords.join('+')}），英文重搜`
      );
      const enResult = await searchSteamAppId([enSegment], options.rawTitle, excludeAppId, 'english');
      if (enResult) {
        const enCover = coverOf(enResult.name);
        // 单调改进护栏：仅当英文结果覆盖严格更优才替换
        if (enCover > hitCover) {
          Logger.info('Steam', `交叉验证升级: "${enResult.name}" 覆盖 ${enCover}/${rawWords.length}，替换`);
          searchResult = enResult;
          source = 'english';
        }
        // 等覆盖/更差 → 保留中文命中（防英文段拼写噪声抖动）
      }
    }
  }
  // 阶段 3：中文全空 → raw 标题英文段兜底
  if (!searchResult && enSegment) {
    searchResult = await searchSteamAppId([enSegment], options.rawTitle, excludeAppId, 'english');
    if (searchResult) source = 'english';
    // v14.6：社区搜索端点兜底（调研建议 3，免 key 仅英文）——英文
    // storesearch 未命中时的轻量补充，结果经同一相关性校验
    if (!searchResult) {
      searchResult = await searchCommunityApps(enSegment, options.rawTitle, excludeAppId);
      if (searchResult) source = 'community';
    }
  }
  if (!searchResult) {
    // v6.4.16：规则匹配失败 → 匹配兜底（防幻觉：均经官方数据校验后才采用）
    // v6.4.17：搜索引擎兜底（Bing，免费无需配置）优先 → AI/LLM 兜底（用户配置时）
    // 错配比未找到更糟——兜底均失败时返回 null（显示"未找到"，可走报错纠正黑名单）
    const fallback = (await webSearchFallback(gameName, excludeAppId)) || (await llmMatchGame(gameName, excludeAppId));
    if (fallback) {
      return { appId: fallback.appId, source: 'unknown' };
    } else {
      // 记录负缓存 / Record negative cache
      // v9.7.0：网络故障期不做负缓存固化——searchSteamAppId 吞掉网络异常
      // 返回 null（与"确认未找到"不可区分），断网时会把故障固化为 2h 负
      // 缓存。v14.7 批次 4：部分成功窗口扩展——窗口内**有任一成功**
      //（total > failed）即网络可用，miss 是真实未找到，允许负缓存；
      // 仅纯失败窗口（failed>0 且无成功）跳过（可重试）。
      const apiStatus = getSteamApiStatus();
      if (apiStatus.failed === 0 || apiStatus.total > apiStatus.failed) {
        // v14.8 批次 15：未命中现场自动采集（错题库原料——rawTitle+逐词
        // storesearch 快照；fire-and-forget 不阻塞主流程）
        captureMismatchSample({
          gameName,
          rawTitle: options.rawTitle || gameName,
          correctAppId: null
        }).catch(() => {});
        await recordNameIndex(gameName, null);
      } else {
        Logger.warn(
          'Steam',
          `搜索未命中且窗口内 ${apiStatus.failed} 次 API 失败（疑似网络问题），跳过负缓存: "${gameName}"`
        );
      }
      return null;
    }
  }
  return { appId: searchResult.appId, source };
}
// 详情获取 + DLC→本体解析（v14.3.2 逻辑抽取为局部函数——护栏重搜路径
// 复用；返回 {appId, detail}，appId 更新为本体 id）。fetchSteamFullDetails
// ByAppId 返回 appdetails 原始 type/fullgame 字段——DLC 命中时好评率/评测
// 数据归属 DLC 而非本体，需替换后重取本体详情。
/**
 * @param {string|number} id
 * @param {string[]} [refreshModules] - 部分刷新计划（缺省 = 全量）
 * @returns {Promise<{appId: string|number, detail: Record<string, any>}|null>}
 */
async function fetchDetailsResolveDlc(id, refreshModules) {
  let r = await fetchSteamFullDetailsByAppId(id, { refreshModules });
  if (!r) return null;
  // finalId 保留调用方原始类型（number appId 写名称索引的类型契约，
  // test-handlers 断言 lookupAppIdByName 返回 number）——仅 DLC 解析时
  // 更新为 fullgame 原始值。
  let finalId = id;
  if (r.type === 'dlc' && r.fullgame) {
    const baseId = r.fullgame.appid || r.fullgame.appId || '';
    if (baseId && String(baseId) !== String(id)) {
      Logger.info('Steam', `DLC 解析: ${r.name} (DLC ${id}) → 本体 ${baseId} (${r.fullgame.name || ''})`);
      // DLC → 本体：plan 属于原 appId，丢弃按全量重取
      const baseResult = await fetchSteamFullDetailsByAppId(baseId);
      if (baseResult) {
        finalId = baseId;
        r = baseResult;
      }
      // 本体获取失败 → 保留 DLC 数据（劣于无数据）
    }
  }
  return { appId: finalId, detail: r };
}

// ============ 缓存命中判定（v14.14.0 提取）/ Cache-hit check ============

/**
 * 缓存命中判定（重构序 6b）：detail 模块有效且完整、无好评率重取需求、名称
 * 相关 → 命中（幂等补写注册表后返回 merged）；Demo 缓存无好评率或 appId 本身
 * 为 Demo → 返回 served:false + appId:null 触发重搜完整版。
 * v14.28.8：完整性改用 isDetailCacheComplete(entry)（传整个条目，按字段所属
 * 模块判定；旧判定在 detail 数据里找 meta 字段 name/headerImage 恒假）。
 * 命中仍要求 detail 模块 TTL 有效——TTL 过期 / 字段缺失 / 缺
 * cnReviewsFetchedAt / 好评率需重取时都算未命中；未命中返回部分刷新计划
 * （refreshModules）与旧合并视图（cachedMerged）供调用方只补缺失模块。
 * @param {string} gameName
 * @param {string|number} appId
 * @returns {Promise<{
 *   served: boolean,
 *   merged?: Object,
 *   appId?: string|number|null,
 *   refreshModules?: string[],
 *   cachedMerged?: Record<string, any>|null
 * }>}
 */
async function tryCacheServed(gameName, appId) {
  const cached = await getSteamCacheEntry(appId, 'detail');
  const detail = isModuleValid(cached, 'detail', detailSteamCacheTtlMs()) ? getModuleData(cached, 'detail') : null;
  /** @type {Record<string, any>} */
  const merged = getMergedData(cached) || {};
  // 无好评率条目（0 评测/失败固化）按冷却期重新获取
  // v14.21.0：评价数倒挂条目（cnTotalReviews > totalReviews，旧商店页回退
  // 把最近 30 天行误当全时段写入）同样不命中——按需重取自愈
  if (
    detail &&
    merged.appId &&
    merged.name &&
    isDetailCacheComplete(cached) &&
    !needsRatingRefetch(merged) &&
    !hasInvertedReviewCounts(merged) &&
    // v14.24.0（用户报告：浮窗依旧没有具体评论）：缺评论回填标记的旧缓存条目
    // 不命中——转完整拉取一次，社区页评论正文随写缓存回填（此后标记在位，
    // 空 reviews = 确实无评论，不再循环重取）
    // v14.24.0: cache entries without the review-backfill marker (written
    // before the community-reviews fallback existed) miss once so comments
    // backfill; marked-but-empty stays served (genuinely no reviews).
    !!merged.cnReviewsFetchedAt &&
    namesRelated(gameName, merged.name)
  ) {
    // 自愈：Demo 版缓存无好评率 → 忽略缓存，重新搜索完整版
    if (isDemoCacheWithoutRating(merged)) {
      return { served: false, appId: null };
    } else {
      // 缓存命中：幂等补写注册表（含封面），防止缓存管理页缺失条目/封面；
      // 中英文名异常（占位/缺失）时自动按 appId 重新获取（自愈）
      await ensureRegistryEntry(
        merged.appId || appId,
        merged.name,
        merged.englishName,
        gameName,
        merged.headerImage || '',
        merged.type
      );
      await ensureValidRegistryNames(merged.appId || appId, merged.name, merged.englishName, gameName);
      return { served: true, merged };
    }
  } else if (await isDemoAppId(appId)) {
    // 缓存缺失/过期且该 appId 是 Demo 版 → 重新搜索完整版
    return { served: false, appId: null };
  }
  return {
    served: false,
    appId,
    // 有缓存条目 → 模块级部分刷新计划；无条目 → undefined（全量拉取）
    refreshModules: cached ? planDetailRefresh(cached, merged) : undefined,
    cachedMerged: cached ? merged : null
  };
}

// ============ 三层缓存写入（v14.14.0 提取）/ Cache writes ============

/**
 * 三层缓存写入（重构序 6b）：好评率重试计数 + Steam 动态缓存 + 游戏注册表
 * （中英文名+变体+封面）+ 名称索引（官方中英文名离线化覆盖）。
 * v14.28.8：部分刷新时 result 只含本次刷到的模块字段（picked 子集）——
 * rating 字段缺失 = 本次未刷新 rating，不改 ratingFailCount / 走势历史；
 * 写缓存只写 result；注册表与名称索引读 view（旧合并视图 + 新字段）。
 * @param {string|number} appId
 * @param {Record<string, any>} result
 * @param {string} gameName
 * @param {Record<string, any>} [view]
 */
async function writeSearchCaches(appId, result, gameName, view = result) {
  // 只在本次真的刷新了 rating 时处理好评率失败计数/走势（picked 子集不含
  // positiveRate 时 hasOwnProperty 为 false）
  if (Object.prototype.hasOwnProperty.call(result, 'positiveRate')) {
    const oldCached = await getSteamCacheEntry(appId);
    const oldRating = oldCached ? getModuleData(oldCached, 'rating') : null;
    const oldCount = (oldRating && oldRating.ratingFailCount) || 0;
    result.ratingFailCount = result.positiveRate == null ? oldCount + 1 : 0;
    appendRatingHistory(result, result.positiveRate); // v14.15.0 N1：走势点（成功重取才入点）
  }
  await setSteamCacheEntry(appId, result);
  await recordGameInRegistry(appId, {
    cnName: view.name,
    enName: view.englishName || view.name,
    gameName,
    tags: view.genres,
    coverImage: view.headerImage || ''
  });
  await recordNameIndex(gameName, appId);
  // v14 F3：官方中英文名也入名称索引——后续任一名称搜索均先命中本地字典，
  // 不再出网（扩大 appId 离线清单覆盖率）
  if (view.name && view.name !== gameName) await recordNameIndex(view.name, appId).catch(() => {});
  if (view.englishName && view.englishName !== view.name && view.englishName !== gameName) {
    await recordNameIndex(view.englishName, appId).catch(() => {});
  }
}
