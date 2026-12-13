// @ts-strict
import { isPlainObject } from './utils.js';
/**
 * 游戏雷达 Game Radar - 消息契约校验 / Message Contract Validation
 *
 * v4.0.0：对高频/高风险 message action 的入参做必填字段与类型校验
 * （纯函数、零依赖，core 层可单测）。未契约化的 action 一律放行——
 * 契约化是渐进过程，首批覆盖 9 个高风险 action。
 * Validates required fields/types for high-risk message actions (pure, zero
 * dependency, core layer). Uncovered actions pass through — this is a gradual
 * rollout; the first batch covers 9 high-risk actions.
 */

const APP_ID_RE = /^\d{1,10}$/; // 1-10 位数字 appId
// 行为日志 type 白名单（与 content 侧发送方一致）
const TRACK_TYPES = new Set([
  'view_list',
  'view_detail',
  'click_detail',
  'click_download',
  'steam_tags_update',
  'dislike_game'
]);
// 需要 gameName 的 type（view_list 仅计数，无需名称）
const NAME_REQUIRED_TYPES = new Set([
  'view_detail',
  'click_detail',
  'click_download',
  'steam_tags_update',
  'dislike_game'
]);

/** @param {any} v @returns {boolean} */
function isName(v) {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
}
/** @param {any} v @param {number} [max=100] @returns {boolean} */
function isNonEmpty(v, max = 100) {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}
// 字符串数组（可空；元素 ≤maxLen）/ string array (may be empty; items ≤maxLen)
/** @param {any} v @param {number} [maxLen=200] @returns {boolean} */
function isStrArray(v, maxLen = 200) {
  return Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length <= maxLen);
}
// 可选字符串（undefined/null 放行）/ optional string (undefined/null pass)
/** @param {any} v @param {number} [maxLen=100] @returns {boolean} */
function optStr(v, maxLen = 100) {
  return v === undefined || v === null || (typeof v === 'string' && v.length <= maxLen);
}
// 可选数字区间 / optional number in [min, max]
/** @param {any} v @param {number} min @param {number} max @returns {boolean} */
function optNumRange(v, min, max) {
  return v === undefined || v === null || (typeof v === 'number' && v >= min && v <= max);
}
/** @param {any} v @param {string} label @returns {{ok: boolean, error: string}} */
function appIdRule(v, label) {
  return APP_ID_RE.test(String(v == null ? '' : v))
    ? { ok: true, error: '' }
    : { ok: false, error: `${label} 必须是 1-10 位数字` };
}
/** @param {string} label @returns {(m: any) => {ok: boolean, error?: string}} */
function nameRule(label) {
  return (m) =>
    isName(m && m.gameName) ? { ok: true, error: '' } : { ok: false, error: `${label} 必填且不超过 200 字符` };
}
/** @param {string} label @returns {(m: any) => {ok: boolean, error?: string}} */
function idRule(label) {
  return (m) =>
    isNonEmpty(m && m.backupId, 100) ? { ok: true, error: '' } : { ok: false, error: `${label} 必填且不超过 100 字符` };
}
/** @param {string} label @param {number} min @param {number} max @returns {(m: any) => {ok: boolean, error?: string}} */
function limitRule(label, min, max) {
  return (m) => {
    const v = m && m.limit;
    if (v === undefined || v === null) return { ok: true, error: '' };
    return typeof v === 'number' && v >= min && v <= max
      ? { ok: true, error: '' }
      : { ok: false, error: `${label} 必须是 ${min}-${max} 数字` };
  };
}
/** @param {string} label */
function moduleKeysRule(label) {
  return (/** @type {Record<string, any>|undefined} */ m) => {
    const mk = m && m.moduleKeys;
    if (mk === undefined || mk === null) return { ok: true, error: '' };
    return isStrArray(mk, 100) ? { ok: true, error: '' } : { ok: false, error: `${label}.moduleKeys 必须是字符串数组` };
  };
}
// 必填字符串数组（允许空）/ required string array (empty allowed)
/** @param {string} label */
function namesRule(label) {
  return (/** @type {Record<string, any>|undefined} */ m) =>
    isStrArray(m && m.names, 200)
      ? { ok: true, error: '' }
      : { ok: false, error: `${label}.names 必须是字符串数组（可空）` };
}

// TRACK_EVENT 单条校验（单发与批量共用）/ one-event validator (shared)
const trackEventRule = (/** @type {Record<string, any>|undefined} */ m) => {
  const data = m && m.data;
  if (!isPlainObject(data)) return { ok: false, error: 'TRACK_EVENT.data 必须是对象' };
  if (!TRACK_TYPES.has(data.type)) return { ok: false, error: 'TRACK_EVENT.data.type 不在白名单' };
  if (NAME_REQUIRED_TYPES.has(data.type) && !isName(data.gameName)) {
    return { ok: false, error: `TRACK_EVENT.data.gameName 必填（type=${data.type}）且不超过 200 字符` };
  }
  if (data.keywords !== undefined && !Array.isArray(data.keywords)) {
    return { ok: false, error: 'TRACK_EVENT.data.keywords 必须是数组' };
  }
  return { ok: true, error: '' };
};

// action → 校验规则（返回 {ok:true} 或 {error}）/ rule table
// v14.14（重构研究报告 §3.1 序 4）：表级类型——(m) 参数经上下文获得 any，
// 48 处表内箭头函数 TS7006 一次清零；返回值消费方（handlers）自行判
// .ok/.error，表体无需逐键 JSDoc
// v14.26.0（优化方案 P1-2 前半）：规则表由"模块求值期装配"改为"首次校验时
// 装配"——SW 冷启动不再为 79 条规则创建闭包。MV3 SW 禁动态 import，故文件仍在
// 静态图内（字节不变），省的是执行期装配成本。
// Rule table is now built on first validation instead of at module evaluation
// (MV3 forbids dynamic import, so the file stays in the static graph — this
// only defers the 79 closure allocations).
/** @type {Record<string, (m: any) => {ok: boolean, error?: string}>|null} */
let _rules = null;
/** @returns {Record<string, (m: any) => {ok: boolean, error?: string}>} 规则表（懒构建，全局复用） */
export function getRules() {
  return (_rules ??= buildRules());
}

/** @type {() => Record<string, (m: any) => {ok: boolean, error?: string}>} */
const buildRules = () => ({
  // 最高频：内容脚本每页加载即发，此前零校验直接入库
  TRACK_EVENT: trackEventRule,
  // v14 B10：批量追踪（内容侧 v12 B3 攒批）——事件数上限 100（内容侧满 10
  // 即发），逐条复用 TRACK_EVENT 校验；此前无规则被默认拒绝（批量事件丢失）
  TRACK_EVENT_BATCH: (m) => {
    const events = m && m.events;
    if (!Array.isArray(events) || events.length === 0 || events.length > 100) {
      return { ok: false, error: 'TRACK_EVENT_BATCH.events 必须是 1-100 条的数组' };
    }
    for (const e of events) {
      const r = trackEventRule({ data: e });
      if (!r.ok) return r;
    }
    return { ok: true, error: '' };
  },
  // v14.3.1：rawTitle 可选——原始页面标题（未清洗），供扩展搜索提取英文变体
  //（新游戏 schinese storesearch 返回空时，英文变体是唯一有效检索路径）
  // v14.42.0：platformHint 可选——详情页站点标注的平台段（如"Xbox移植"徽章/
  // 分类面包屑），与列表页 listPlatformHints 同语义； orchestrator-detail
  // phaseDetailPlatform 与标题拼接参与 detectPlatform 分段识别（PC guard
  // 仍优先——"PC|Xbox"双平台条目不被带偏）。
  SEARCH_STEAM: (m) => {
    const base = nameRule('SEARCH_STEAM.gameName')(m);
    if (!base.ok) return base;
    if (m && m.rawTitle !== undefined && (typeof m.rawTitle !== 'string' || m.rawTitle.length > 300)) {
      return { ok: false, error: 'SEARCH_STEAM.rawTitle 可选且不超过 300 字符' };
    }
    // v14.3.2：appId 可选（元素直取提示——数字字符串）
    if (m && m.appId !== undefined && !/^\d{1,10}$/.test(String(m.appId))) {
      return { ok: false, error: 'SEARCH_STEAM.appId 可选且必须为数字字符串' };
    }
    // v14.42.0：platformHint 可选（与 GET_STEAM_RATINGS 的 platformHint 同口径：
    // 非空字符串 ≤24 字符——hint 源截断在 builder.getListPlatformHint/详情徽章
    // 提取侧完成）
    if (
      m &&
      m.platformHint !== undefined &&
      (typeof m.platformHint !== 'string' || m.platformHint.length > 24 || m.platformHint.trim() === '')
    ) {
      return { ok: false, error: 'SEARCH_STEAM.platformHint 可选且为非空字符串（≤24 字符）' };
    }
    return { ok: true, error: '' };
  },
  // v14.7 批次 3：未找到徽章点击 = 穿透负缓存单游戏重查。窄化 action 直调
  // searchSteamGame——不经 handleSearchSteam 的 URL 索引记录（列表页 sender
  // URL 是列表页而非详情页，写入会污染 URL→appId 缓存）。
  RETRY_GAME_LOOKUP: nameRule('RETRY_GAME_LOOKUP.gameName'),
  REFRESH_STEAM_CACHE: nameRule('REFRESH_STEAM_CACHE.gameName'),
  GET_STEAM_BY_APPID: (m) => {
    const base = appIdRule(m && m.appId, 'GET_STEAM_BY_APPID.appId');
    if (!base.ok) return base;
    // v14.24.0：forceRefresh 可选布尔（菜单"手动更新"——跳缓存直取 + 预清缓存）
    if (m && m.forceRefresh !== undefined && typeof m.forceRefresh !== 'boolean') {
      return { ok: false, error: 'GET_STEAM_BY_APPID.forceRefresh 可选且必须为布尔' };
    }
    return { ok: true, error: '' };
  },
  SAVE_MANUAL_MAPPING: (m) => {
    if (!isName(m && m.gameName)) return { ok: false, error: 'SAVE_MANUAL_MAPPING.gameName 必填且不超过 200 字符' };
    const appId = appIdRule(m && m.appId, 'SAVE_MANUAL_MAPPING.appId');
    if (!appId.ok) return appId;
    // v14.8 批次 3：rawTitle 可选（错题样本采集现场）
    if (m && m.rawTitle !== undefined && (typeof m.rawTitle !== 'string' || m.rawTitle.length > 300)) {
      return { ok: false, error: 'SAVE_MANUAL_MAPPING.rawTitle 可选且不超过 300 字符' };
    }
    return { ok: true, error: '' };
  },
  GET_WRONG_REPORT_SAMPLES: (m) => ({ ok: true }),
  // v14.19.0：手动主机机型声明（详情页匹配错误时用户选择机型 → Metacritic
  // 评分 + 长期映射）。platform 必须在 shared MANUAL_PLATFORM_OPTIONS 枚举内
  //（后台 resolveManualPlatformOption 守卫，此处只做类型/长度防线）
  SET_MANUAL_PLATFORM: (m) => {
    if (!isName(m && m.gameName)) return { ok: false, error: 'SET_MANUAL_PLATFORM.gameName 必填且不超过 200 字符' };
    if (!m || typeof m.platform !== 'string' || m.platform.length > 20) {
      return { ok: false, error: 'SET_MANUAL_PLATFORM.platform 必填且不超过 20 字符' };
    }
    if (m.rawTitle !== undefined && (typeof m.rawTitle !== 'string' || m.rawTitle.length > 300)) {
      return { ok: false, error: 'SET_MANUAL_PLATFORM.rawTitle 可选且不超过 300 字符' };
    }
    return { ok: true, error: '' };
  },
  GET_FREEGAME_MISS_STATS: (m) => ({ ok: true }), // v14.8 批次 7：限免错过统计（dashboard 扩展页专用）
  CLEAR_WRONG_REPORT_SAMPLES: (m) => ({ ok: true }),
  // v14.15.0 N5：纠正映射独立导出/导入（扩展页专用 action——内容侧白名单不收）
  GET_WRONG_REPORTS_EXPORT: (m) => ({ ok: true }),
  IMPORT_WRONG_REPORTS: (m) =>
    m && typeof m.entries === 'object' && m.entries !== null && !Array.isArray(m.entries)
      ? { ok: true, error: '' }
      : { ok: false, error: 'IMPORT_WRONG_REPORTS.entries 必须是对象' },
  CLAIM_FREE_GAME: (m) =>
    isNonEmpty(m && m.gameId, 100)
      ? { ok: true, error: '' }
      : { ok: false, error: 'CLAIM_FREE_GAME.gameId 必填且不超过 100 字符' },
  // 数据破坏性操作：backupId 必填（v4.1.0：moduleKeys 可选校验并入）
  RESTORE_BACKUP: (m) => {
    const id = idRule('RESTORE_BACKUP.backupId')(m); // 注意：idRule 返回规则函数，需立即调用
    if (!id.ok) return id;
    return moduleKeysRule('RESTORE_BACKUP')(m);
  },
  DELETE_BACKUP: idRule('DELETE_BACKUP.backupId'),
  // 设置透传：必须是纯对象（避免数组/null 入库）
  SAVE_SETTINGS: (m) => {
    const s = m && m.settings;
    if (!isPlainObject(s)) return { ok: false, error: 'SAVE_SETTINGS.settings 必须是对象' };
    // v10.5.0 P2-B：weights 组每个值必须是有限数值（防字符串/NaN 权重产 NaN 分）
    // Every weights value must be a finite number (guards against NaN scores).
    if (s.weights !== undefined && s.weights !== null) {
      if (!isPlainObject(s.weights)) return { ok: false, error: 'SAVE_SETTINGS.settings.weights 必须是对象' };
      for (const [k, v] of Object.entries(s.weights)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          return { ok: false, error: `SAVE_SETTINGS.settings.weights.${k} 必须是有限数值` };
        }
      }
    }
    return { ok: true, error: '' };
  },
  // ---- v4.1.0 第二批（读字段但此前零校验 + 有崩溃风险）----
  GET_RECOMMENDATIONS: (m) => {
    const games = m && m.games;
    if (!Array.isArray(games)) return { ok: false, error: 'GET_RECOMMENDATIONS.games 必须是数组' };
    if (games.some((g) => !g || typeof g.name !== 'string' || g.name.length < 1 || g.name.length > 200)) {
      return { ok: false, error: 'GET_RECOMMENDATIONS.games[].name 必填字符串且不超过 200 字符' };
    }
    return { ok: true, error: '' };
  },
  GET_STEAM_RATINGS: namesRule('GET_STEAM_RATINGS'),
  GET_RATINGS_QUEUE_STATUS: () => ({ ok: true }), // v14.8.1：读侧零参
  PREFETCH_STEAM_RATINGS: namesRule('PREFETCH_STEAM_RATINGS'),
  CLEAR_CACHE_FOR_PAGE: (m) =>
    Array.isArray(m && m.names) && Array.isArray(m && m.appIds)
      ? { ok: true, error: '' }
      : { ok: false, error: 'CLEAR_CACHE_FOR_PAGE.names/appIds 必须是数组（可空）' },
  GET_FLOAT_CACHE_INFO: () => ({ ok: true }), // v14.23.0：浮窗菜单缓存信息（读侧零参）
  GET_USAGE_EVIDENCE_REPORT: () => ({ ok: true }), // v14.25.0：使用证据档案报告（扩展页读侧零参）
  GET_GAME_CACHE_LIST: (m) =>
    optStr(m && m.keyword, 100) &&
    optStr(m && m.tag, 100) &&
    optStr(m && m.siteKey, 100) &&
    optStr(m && m.typeFilter, 100) &&
    optNumRange(m && m.minRating, 0, 100)
      ? { ok: true, error: '' }
      : {
          ok: false,
          error:
            'GET_GAME_CACHE_LIST 过滤字段类型不合法（keyword/tag/siteKey/typeFilter ≤100 字符串，minRating 0-100 数字）'
        },
  SEARCH_STEAM_CANDIDATES: nameRule('SEARCH_STEAM_CANDIDATES.gameName'),
  SEARCH_DOWNLOAD_SITES: nameRule('SEARCH_DOWNLOAD_SITES.gameName'),
  RECORD_DOWNLOAD_URLS_BATCH: (m) => {
    const data = m && m.data;
    if (!isPlainObject(data) || !Array.isArray(data.entries)) {
      return { ok: false, error: 'RECORD_DOWNLOAD_URLS_BATCH.data.entries 必须是数组' };
    }
    if (
      data.entries.some(
        (/** @type {any} */ e) =>
          !e || !APP_ID_RE.test(String(e.appId == null ? '' : e.appId)) || typeof e.url !== 'string'
      )
    ) {
      return { ok: false, error: 'RECORD_DOWNLOAD_URLS_BATCH.data.entries[].appId 数字且 url 必填' };
    }
    return { ok: true, error: '' };
  },
  GET_DOWNLOAD_HISTORY: (m) =>
    optStr(m && m.gameName, 200)
      ? { ok: true, error: '' }
      : { ok: false, error: 'GET_DOWNLOAD_HISTORY.gameName 可选字符串（≤200）' },
  GET_RUNTIME_LOGS: limitRule('GET_RUNTIME_LOGS.limit', 1, 500),
  GET_OUTBOUND_AUDIT: limitRule('GET_OUTBOUND_AUDIT.limit', 1, 500),
  HEAL_REGISTRY_NAMES: limitRule('HEAL_REGISTRY_NAMES.limit', 1, 50),
  GET_FREE_GAMES: (m) => {
    const f = m && m.force;
    return f === undefined || typeof f === 'boolean'
      ? { ok: true, error: '' }
      : { ok: false, error: 'GET_FREE_GAMES.force 可选布尔' };
  },
  EXPORT_DATA: moduleKeysRule('EXPORT_DATA'),
  IMPORT_DATA: (m) => {
    // v10.9.1：补 data 对象校验（此前大载荷 fail-open——handler 虽兜底，契约应前置）
    const base = moduleKeysRule('IMPORT_DATA')(m);
    if (!base.ok) return base;
    return m && isPlainObject(m.data) ? { ok: true, error: '' } : { ok: false, error: 'IMPORT_DATA.data 必须是对象' };
  },
  CREATE_BACKUP: moduleKeysRule('CREATE_BACKUP'),
  // ---- v6.2.0 第三批：写/破坏性 action 全量入参校验 ----
  // 无参清理类：显式声明已契约（校验恒过，防止未来误判为未覆盖）
  RESET_SETTINGS: () => ({ ok: true }),
  CLEAR_DATA: () => ({ ok: true }),
  CLEAR_RUNTIME_LOGS: () => ({ ok: true }),
  CLEAR_OUTBOUND_AUDIT: () => ({ ok: true }),
  CLEAR_GAME_CACHE: () => ({ ok: true }),
  DELETE_ADAPTER_RULES: () => ({ ok: true }),
  CLEAN_EXPIRED_CACHE: () => ({ ok: true }),
  // v10.0.0：健康读类（无参）
  GET_SITE_HEALTH: () => ({ ok: true }),
  // v10.4.4：二维码跨域取图（url 必须为 https 图片地址——后台另有 SSRF/大小/类型三重校验）
  GET_STEAM250_RANK: (m) =>
    m && m.appId ? { ok: true, error: '' } : { ok: false, error: 'GET_STEAM250_RANK.appId 必填' },
  // v14.16.0 N10：浮窗系列作品行（扩展页/内容侧共用读取；excludeAppId 可选）
  GET_SERIES_ENTRIES: (m) =>
    m && typeof m.gameName === 'string' && m.gameName.trim().length >= 2 && m.gameName.length <= 200
      ? { ok: true, error: '' }
      : { ok: false, error: 'GET_SERIES_ENTRIES.gameName 必填（2-200 字符）' },
  TOGGLE_FAVORITE: (m) => {
    if (!m || !m.appId) return { ok: false, error: 'TOGGLE_FAVORITE.appId 必填' };
    if (typeof m.appId !== 'string' || !/^\d{2,10}$/.test(m.appId))
      return { ok: false, error: 'TOGGLE_FAVORITE.appId 必须为数字字符串' };
    if (m.name !== undefined && (typeof m.name !== 'string' || m.name.length > 200))
      return { ok: false, error: 'TOGGLE_FAVORITE.name 超长' };
    return { ok: true, error: '' };
  },
  GET_FAVORITES: () => ({ ok: true }),
  // v14.1.0：dashboard 收藏价格列（复用 ITAD TTL 缓存，无参读类）
  GET_FAVORITE_PRICES: () => ({ ok: true }),
  // v14.2.0：ITAD Key 连通性测试（key 必填 ≤200 字符）
  TEST_ITAD_KEY: (m) =>
    m && typeof m.key === 'string' && m.key.length > 0 && m.key.length <= 200
      ? { ok: true, error: '' }
      : { ok: false, error: 'TEST_ITAD_KEY.key 必填（≤200 字符）' },
  // v14.43.1（复审 P3-3）：设置页"测试 LLM 连接"改走后台——与真实推理链路同一
  // 准入（远程端点 https/非私有地址、fetchWithTimeout 超时/审计）；此前页面裸
  // fetch 无超时且会把 Bearer 密钥发往任意 http/私有地址。不进内容侧白名单。
  TEST_LLM_CONNECTION: (m) =>
    m &&
    typeof m === 'object' &&
    typeof m.provider === 'string' &&
    /^(local|openai|custom)$/.test(m.provider) &&
    typeof m.endpoint === 'string' &&
    /^https?:\/\/\S{1,2045}$/i.test(m.endpoint) &&
    optStr(m.apiKey, 500) &&
    optStr(m.model, 200)
      ? { ok: true, error: '' }
      : {
          ok: false,
          error: 'TEST_LLM_CONNECTION 需 {provider:local|openai|custom, endpoint:http(s) URL, apiKey?≤500, model?≤200}'
        },
  // v14.1.0：设置页"每项恢复默认"微按钮的默认值快照（只取值不落盘）
  GET_DEFAULT_SETTINGS: () => ({ ok: true }),
  // v14.1.0：SidePanel 当前页游戏联动（tabId 语义 = chrome.tabs.id 非负整数）
  GET_TAB_GAME: (m) =>
    m && Number.isInteger(m.tabId) && m.tabId >= 0
      ? { ok: true, error: '' }
      : { ok: false, error: 'GET_TAB_GAME.tabId 必填（非负整数）' },
  // v10.9：xdgrid 过滤滑块窄化持久化（内容侧只发这两个键，替代被 sender 门
  // 拒绝的全量 SAVE_SETTINGS——特权写不对 web 源开放）
  SAVE_RATING_FILTER_CFG: (m) =>
    m &&
    typeof m === 'object' &&
    typeof m.enabled === 'boolean' &&
    Number.isFinite(m.minRating) &&
    m.minRating >= 0 &&
    m.minRating <= 100
      ? { ok: true, error: '' }
      : { ok: false, error: 'SAVE_RATING_FILTER_CFG 需 {enabled:boolean, minRating:0-100}' },
  GET_ITAD_LOWEST: (m) => (m && m.appId ? { ok: true, error: '' } : { ok: false, error: 'GET_ITAD_LOWEST.appId 必填' }),
  SEARCH_CACHED_GAMES: (m) =>
    m && typeof m.query === 'string' && m.query.trim().length >= 2 && m.query.length <= 100
      ? { ok: true, error: '' }
      : { ok: false, error: 'SEARCH_CACHED_GAMES.query 必填（2-100 字符）' },
  // v10.7.1 P1 修复：原正则字符类排除 '/'，一切带路径的图片 URL（即全部真实
  // 二维码图）被契约层拒绝——跨域解码自 v10.5.4 起实际失效。放宽为"排除空白/
  // 引号/尖括号"（路径允许型），与 handler 的 https 前缀校验对齐。maxKb 为
  // 预留覆盖参数（当前唯一调用方 qr-unlock 仅传 url，契约级防滥用）。
  FETCH_IMAGE_DATA_URL: (m) =>
    m &&
    typeof m.url === 'string' &&
    /^https:\/\/[^\s"'<>]+$/.test(m.url) &&
    (m.maxKb === undefined || (typeof m.maxKb === 'number' && m.maxKb > 0 && m.maxKb <= 30720))
      ? { ok: true, error: '' }
      : { ok: false, error: 'FETCH_IMAGE_DATA_URL.url 必须为 https 源（maxKb 可选 1-30720）' },
  GET_STORAGE_HEALTH: () => ({ ok: true }),
  GET_RUNTIME_METRICS: () => ({ ok: true }), // v10.7.0：运行指标快照
  GET_DIAGNOSTIC_BUNDLE: () => ({ ok: true }), // v14.15.0 O7：一键诊断包（扩展页专用）
  GET_DIAG_TRACE: () => ({ ok: true }), // v14.28.9：诊断轨迹只读（扩展页专用零参）
  GET_NOTIFICATIONS: () => ({ ok: true }), // v14.16.0 N6：站内通知中心（扩展页专用）
  MARK_NOTIFICATIONS_READ: () => ({ ok: true }), // v14.16.0 N6：全部已读（扩展页专用）
  // 缓存条目级操作：appId 必填
  DELETE_GAME_CACHE_ENTRY: (m) => appIdRule(m && m.appId, 'DELETE_GAME_CACHE_ENTRY.appId'),
  REFRESH_GAME_CACHE_ENTRY: (m) => appIdRule(m && m.appId, 'REFRESH_GAME_CACHE_ENTRY.appId'),
  CACHE_STEAM_PAGE: (m) => {
    const a = appIdRule(m && m.appId, 'CACHE_STEAM_PAGE.appId');
    if (!a.ok) return a;
    return optStr(m && m.gameName, 200)
      ? { ok: true, error: '' }
      : { ok: false, error: 'CACHE_STEAM_PAGE.gameName 可选字符串（≤200）' };
  },
  TRACK_DOWNLOAD_SITE_VISIT: (m) => {
    const data = m && m.data;
    if (
      !isPlainObject(data) ||
      !APP_ID_RE.test(String(data.appId == null ? '' : data.appId)) ||
      typeof data.url !== 'string' ||
      !data.url
    ) {
      return { ok: false, error: 'TRACK_DOWNLOAD_SITE_VISIT.data.appId 数字且 url 必填' };
    }
    return optStr(data.domain, 100)
      ? { ok: true, error: '' }
      : { ok: false, error: 'TRACK_DOWNLOAD_SITE_VISIT.data.domain 可选字符串（≤100）' };
  },
  SAVE_ADAPTER_RULES: (m) =>
    isPlainObject(m && m.rules) ? { ok: true, error: '' } : { ok: false, error: 'SAVE_ADAPTER_RULES.rules 必须是对象' },
  REPORT_WRONG_APPID: (m) => {
    // v10.9：'' 视同缺省（detail-page 无 appId 场景发空串而非省略字段）
    const appIdOk = m.appId === undefined || m.appId === null || m.appId === '' || APP_ID_RE.test(String(m.appId));
    if (!appIdOk) return { ok: false, error: 'REPORT_WRONG_APPID.appId 可选 1-10 位数字' };
    if (!optStr(m && m.gameName, 200)) return { ok: false, error: 'REPORT_WRONG_APPID.gameName 可选字符串（≤200）' };
    const appIdAbsent = m.appId == null || m.appId === '';
    if (appIdAbsent && !m.gameName) return { ok: false, error: 'REPORT_WRONG_APPID 至少提供 appId 或 gameName 之一' };
    return { ok: true, error: '' };
  },
  // ---- v6.3.0 第四批：读类 action 全量收尾（契约化 100%）----
  // 无参读类：显式声明已契约
  GET_SETTINGS: () => ({ ok: true }),
  GET_STATS: () => ({ ok: true }),
  GET_STEAM_RECOMMENDATIONS: () => ({ ok: true }),
  GET_DATA_MODULES: () => ({ ok: true }),
  GET_BACKUPS: () => ({ ok: true }),
  GET_ADAPTER_RULES: () => ({ ok: true }),
  GET_API_STATUS: () => ({ ok: true }),
  EXPORT_LOGS: () => ({ ok: true }),
  // 趋势聚合：granularity 可选 day|week
  GET_TRENDS: (m) =>
    m.granularity === undefined || m.granularity === 'day' || m.granularity === 'week'
      ? { ok: true, error: '' }
      : { ok: false, error: 'GET_TRENDS.granularity 可选 day|week' },
  // v9.3.0：站点规则失效告警（限频在 handler 侧）
  SITE_ADAPTER_ALERT: (m) => {
    if (typeof m.siteKey !== 'string' || m.siteKey.length > 64)
      return { ok: false, error: 'SITE_ADAPTER_ALERT.siteKey 非法' };
    if (typeof m.host !== 'string' || m.host.length > 255) return { ok: false, error: 'SITE_ADAPTER_ALERT.host 非法' };
    return { ok: true, error: '' };
  },
  // v10.5.0 P2-D：补齐两处遗漏，使默认拒绝安全
  LOG_PERF: (m) => {
    if (!optStr(m && m.source, 64)) return { ok: false, error: 'LOG_PERF.source 可选字符串（≤64）' };
    if (!optStr(m && m.metric, 64)) return { ok: false, error: 'LOG_PERF.metric 可选字符串（≤64）' };
    const d = m && m.durationMs;
    if (d !== undefined && d !== null && (typeof d !== 'number' || !Number.isFinite(d) || d < 0)) {
      return { ok: false, error: 'LOG_PERF.durationMs 可选非负数值' };
    }
    return { ok: true, error: '' };
  },
  OPEN_HUB: () => ({ ok: true })
});

// 统一校验入口：未契约化 action **默认拒绝**（v10.5.0 P2-D 收紧——此前未覆盖
// 一律放行是隐患面；新增 action 必须在 RULES 补规则，对齐 AGENTS.md 铁律 #7）
// Unified entry: uncontracted actions are now DENIED (fail-closed).
/** @param {string} action @param {Record<string, any>|undefined} msg */
export function validateMessage(action, msg) {
  const rule = getRules()[action];
  if (!rule) return { ok: false, error: `未契约化的 action（需在 message-contract.js RULES 登记）: ${action}` };
  const r = rule(msg);
  return r.ok ? { ok: true, error: '' } : { ok: false, error: r.error };
}

/**
 * v10.5.0 P0-A：内容脚本可发 action 白名单 / content-script action allowlist.
 *
 * 非扩展页来源（内容脚本 http 源）仅允许发起以下读/埋点 action；其余特权
 * action（SAVE_SETTINGS / RESET_SETTINGS / CLEAR_DATA / IMPORT_DATA /
 * SAVE_ADAPTER_RULES / CREATE_BACKUP / RESTORE_BACKUP / OPEN_HUB …）必须来自
 * 扩展页或内部调用。与 content/ 侧 window.__GR_MSG__.sendMessage 的字面 action
 * 集保持一致——新增内容侧 action 时须同步加入本集合（否则该内容 action 被拒）。
 * Web-origin (content-script) senders may only invoke the read/telemetry actions
 * below; privileged actions require an extension-page or internal sender.
 */
export const CONTENT_ALLOWED_ACTIONS = new Set([
  'CACHE_STEAM_PAGE',
  'CLEAR_CACHE_FOR_PAGE',
  'GET_ADAPTER_RULES',
  'GET_DOWNLOAD_HISTORY',
  'GET_RECOMMENDATIONS',
  'GET_SETTINGS',
  'GET_STEAM_BY_APPID',
  'GET_STEAM_RATINGS',
  'GET_RATINGS_QUEUE_STATUS', // v14.8.1：等待检测徽章实时队列信息（读侧零参）
  'GET_FLOAT_CACHE_INFO', // v14.23.0：浮窗 ⚙ 菜单缓存信息（读侧零参）
  'RETRY_GAME_LOOKUP', // v14.7 批次 3：未找到徽章点击重试（窄化，不经 URL 索引记录）
  'LOG_PERF',
  'PREFETCH_STEAM_RATINGS',
  'RECORD_DOWNLOAD_URLS_BATCH',
  'REFRESH_STEAM_CACHE',
  'REPORT_WRONG_APPID',
  'SAVE_MANUAL_MAPPING',
  'SET_MANUAL_PLATFORM', // v14.19.0：手动主机机型声明（内容侧候选浮窗发）
  'SEARCH_DOWNLOAD_SITES',
  'SEARCH_STEAM',
  'SEARCH_STEAM_CANDIDATES',
  'SITE_ADAPTER_ALERT',
  'TOGGLE_FAVORITE',
  'GET_FAVORITES',
  'GET_STEAM250_RANK',
  'GET_SERIES_ENTRIES', // v14.16.0 N10：浮窗系列作品行（读侧）
  'GET_ITAD_LOWEST', // v10.9：补白名单——缺项使 ITAD 最低价行自 v10.6.0 真机恒隐藏（forbidden-sender）
  'GET_API_STATUS', // v13 B8：xdgrid 过滤面板可达性点灯（integrity 守卫抓出的漏登记）
  'FETCH_IMAGE_DATA_URL', // v10.9：补白名单——v10.7.1 只放宽了正则未补门禁，跨域二维码仍被拒
  'SAVE_RATING_FILTER_CFG', // v10.9：xdgrid 过滤滑块的窄化持久化（替代内容侧直发 SAVE_SETTINGS）
  'TRACK_DOWNLOAD_SITE_VISIT',
  'TRACK_EVENT',
  'TRACK_EVENT_BATCH'
]);

/**
 * sender 是否可信（扩展页 / 内部调用）/ whether the sender is trusted.
 * 纯函数，extOrigin 由调用方（handlers）注入，便于单测。规则：
 *  - 无 sender 或无 url：视为内部/CLI/测试直调 → 可信（内容脚本一定有 http url）；
 *  - url 以扩展自身 origin（chrome-extension://<id>/）开头 → 扩展页，可信；
 *  - 其余（如内容脚本注入页的 http(s) url）→ 不可信，仅可发白名单 action。
 * No url is treated as an internal/test caller; extension-origin urls are
 * trusted; any other origin (a content script's host page) is untrusted.
 */
/** @param {any} sender @param {string} extOrigin */
export function isTrustedSender(sender, extOrigin) {
  const url = sender && sender.url;
  if (!url) return true;
  return typeof extOrigin === 'string' && extOrigin.length > 0 && url.startsWith(extOrigin);
}
