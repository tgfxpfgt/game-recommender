// @ts-strict
/**
 * 游戏雷达 Game Radar - 设置管理 / Settings
 *
 * 扩展配置的读取（5s 内存缓存）、保存、初始化，以及缓存 TTL 配置的动态刷新。
 * Settings read (5s in-memory cache), save, init, and cache-TTL refresh.
 */
import { dataStore } from '../../data/data-store.js';
import { isPlainObject } from './utils.js';
import { DEFAULT_SETTINGS, DB_KEYS, setTtlConfig } from './constants.js';

/** @type {import('./types.js').AppSettings|null} */
let settingsCache = null;
let settingsCacheTime = 0;
const SETTINGS_CACHE_TTL = 5000; // 5秒缓存

// v3.4.1：深合并——旧版本存储缺少新增嵌套字段（weights/llmConfig/cacheTtls/
// badgeVisibility 等）时自动用默认值补齐，避免设置页对 undefined 调用
// toFixed() 等崩溃；类型不一致的畸形值按默认值处理（防御坏数据）。
// Deep merge: nested keys added in newer versions are back-filled from the
// defaults so stale stored settings never crash the UI; malformed values with
// a mismatched type fall back to the default.
// v4.2.0：导出供单测（纯函数）
/** @param {Record<string, any>} base @param {Record<string, any>} stored */
export function deepMergeSettings(base, stored) {
  // v4.2.0：null 存储同样回退默认（此前仅 undefined 回退，直接调用方传
  // null 会得到 null；getSettings 内部有 `|| {}` 保护，此处更健壮）
  if (!isPlainObject(base) || !isPlainObject(stored)) {
    return stored === undefined || stored === null ? base : stored;
  }
  const out = { ...base };
  for (const [k, v] of Object.entries(stored)) {
    // v9.7.0：undefined 与 null 一律跳过——typeof null === 'object' 会绕过
    // 下方类型判等，把对象型默认值（weights/llmConfig/badgeVisibility 等）
    // 覆盖为 null（SAVE_SETTINGS 契约只校验顶层，嵌套 null 可入库；此后
    // engine 读 settings.weights.clickRate 直接抛错，整批推荐请求失败）
    if (v === undefined || v === null) continue;
    const bk = base[k];
    if (isPlainObject(bk) && isPlainObject(v)) {
      out[k] = deepMergeSettings(bk, v);
    } else if (bk === undefined || (typeof v === typeof bk && Array.isArray(v) === Array.isArray(bk))) {
      // v14.43.1（复审 P3-7）：数组与普通对象的 typeof 同为 'object'——此前仅比
      // typeof，存储里的 {} 能顶掉默认值 []（或反之），随后 .map/.filter 等数组
      // 方法在消费方直接抛错。形态必须同为数组或同非数组才接受。
      // Arrays and plain objects share typeof 'object': the array/non-array
      // shape must match too, or a stored {} replaces a default [].
      out[k] = v;
    }
    // 类型不一致：保留默认值 / type mismatch: keep the default
  }
  return out;
}

/**
 * 顶层键白名单（纯函数，可单测）。
 * v14.43.1（复审 P3-5）：SAVE_SETTINGS 此前只校验"是个纯对象"就整包落盘——任何
 * 调用方都能把任意键写进设置存储（臃肿数据/伪字段长期驻留并随备份导出）。
 * 现以 DEFAULT_SETTINGS 的键集合为准：表外顶层键不落盘、不出缓存。
 * （嵌套组的键不做白名单：组内新增键由各组的默认值对象在 deepMerge 时补齐。）
 * / Top-level key whitelist: only keys declared in DEFAULT_SETTINGS are
 * persisted or served; unknown keys are dropped on save and on read.
 * @param {any} settings
 * @returns {Record<string, any>}
 */
export function pickKnownSettingsKeys(settings) {
  if (!isPlainObject(settings)) return {};
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    const v = /** @type {Record<string, any>} */ (settings)[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// 初始化存储与设置 / Init the data store and default settings
export async function initStorage() {
  await dataStore.init();
  const settings = await dataStore.readModule(DB_KEYS.SETTINGS);
  if (!settings) {
    await dataStore.writeModule(DB_KEYS.SETTINGS, DEFAULT_SETTINGS);
  }
  await refreshTtlConfig(); // 加载缓存 TTL 配置 / Load cache TTL config
}

/**
 * 读取设置（带缓存）/ Read settings (cached)
 * @returns {Promise<import('./types.js').AppSettings>} - 合并默认后的完整设置
 */
export async function getSettings() {
  const now = Date.now();
  // v14.43.1（复审 P3-4）：返回缓存对象的**深拷贝**——此前把缓存本身交给调用方，
  // 任何就地改字段（改了没保存）都会驻留缓存直到下一次过期重读，后续读到的
  // 设置与已持久化内容不一致（"幽灵设置"）。Returns a deep copy: in-place
  // edits by callers can no longer leak into the cache.
  if (settingsCache && now - settingsCacheTime < SETTINGS_CACHE_TTL) {
    return structuredClone(settingsCache);
  }
  const stored = await dataStore.readModule(DB_KEYS.SETTINGS);
  settingsCache = /** @type {any} */ (deepMergeSettings(DEFAULT_SETTINGS, pickKnownSettingsKeys(stored || {})));
  settingsCacheTime = now;
  return /** @type {import('./types.js').AppSettings} */ (structuredClone(settingsCache));
}

// v10.8 B-2：数值设置键范围表（纵深防御——前端已回默认，后台保存时二次钳制，
// 防特权调用方存入越界值；[min, max, 默认]）
// Server-side range clamps for known numeric keys (defense in depth).
const NUMERIC_RANGES = {
  ratingsBatchSize: [10, 200, 60],
  // v14.28.6 R4-A：单条目看门狗阈值（0 = 用 PERF_CONFIG 默认；上下界防误配成
  // "秒杀"或"永不触发"——软阈值 ≤ 硬阈值由消费方兜底钳制）
  ratingsItemSoftWarnMs: [1000, 120000, 0],
  ratingsItemHardTimeoutMs: [10000, 600000, 0],
  qrImageMaxKb: [512, 30720, 3072],
  uiThemeNightStart: [0, 23, 19],
  uiThemeNightEnd: [0, 23, 7],
  redTitleRating: [0, 100, 95],
  maxScanLinks: [50, 5000, 500],
  // v14.43.0：列表页格子/文字缩放 %（50-300；消费方 list-batch applyCellScale）
  listCellScale: [50, 300, 150],
  listTextScale: [50, 300, 100],
  maxRuntimeLog: [50, 5000, 300],
  maxBehaviorLog: [50, 5000, 500],
  logRetentionDays: [0, 365, 7],
  maxBackups: [1, 50, 7],
  backupIntervalHours: [1, 168, 24],
  appStatDedupHours: [0, 168, 24],
  appStatDownloadCap: [10, 10000, 100],
  appStatDetailViewCap: [10, 10000, 100]
};

/**
 * 保存侧数值钳制（纯函数，可单测）——仅对已知数值键、值为有限数字时生效；
 * 非法类型/缺失键原样保留（deepMergeSettings 负责类型回退）。
 * Pure clamp applied on save; unknown keys and non-numbers pass through.
 * @param {any} settings
 * @returns {any}
 */
export function clampNumericSettings(settings) {
  if (!isPlainObject(settings)) return settings;
  const out = { ...settings };
  for (const [key, [min, max, dflt]] of Object.entries(NUMERIC_RANGES)) {
    const v = out[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[key] = v < min ? dflt : v > max ? dflt : v;
  }
  return out;
}

// v14.3.2：设置变更广播——SidePanel 等常驻扩展页实时跟随主题（applyPageTheme）。
// 设置存 OPFS（chrome.storage.onChanged 不适用）；runtime.sendMessage 只达
// 扩展页不达内容脚本；无监听者时该调用会 reject，必须吞掉。
// Broadcast settings changes so resident pages (SidePanel) re-apply the theme
// live; OPFS-backed settings emit no storage.onChanged, and the send rejects
// when no page listens — swallow it.
function broadcastSettingsChanged() {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;
    const p = chrome.runtime.sendMessage({ type: 'GR_SETTINGS_CHANGED' });
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    /* 广播失败不影响保存 / broadcast failure must not break the save */
  }
}

// 保存设置（同步刷新 TTL 配置）/ Save settings (refresh TTL config)
/** @param {Record<string, any>} [settings] - 缺省按空覆盖合并（deepMergeSettings 空安全） */
export async function saveSettings(settings) {
  // v14.43.1（复审 P3-5）：顶层键白名单先于钳制——表外键不落盘
  const picked = pickKnownSettingsKeys(settings);
  const clamped = clampNumericSettings(picked); // v10.8 B-2
  await dataStore.writeModule(DB_KEYS.SETTINGS, clamped);
  settingsCache = /** @type {any} */ (deepMergeSettings(DEFAULT_SETTINGS, clamped || {}));
  settingsCacheTime = Date.now();
  await refreshTtlConfig();
  broadcastSettingsChanged(); // v14.3.2：通知常驻页（SAVE/RESET/窄化持久化的单点写入）
}

// v10.9：xdgrid 过滤滑块窄化持久化——内容侧 sender 门禁不允许全量 SAVE_SETTINGS，
// 此 action 只落这两个键（钳制后经 saveSettings 全流程含数值范围表）
// Narrow persistence for the float filter controls (content-safe action).
/** @param {boolean} enabled @param {number} minRating */
export async function saveRatingFilterCfg(enabled, minRating) {
  const s = await getSettings();
  s.enableRatingFilter = enabled === true;
  s.minSteamRatingFilter = Math.min(100, Math.max(0, Math.round(Number(minRating) || 0)));
  await saveSettings(s);
  return { success: true, enableRatingFilter: s.enableRatingFilter, minSteamRatingFilter: s.minSteamRatingFilter };
}

// 从当前设置刷新缓存 TTL 配置 / Refresh cache-TTL config from settings
async function refreshTtlConfig() {
  try {
    const s = (await getSettings()) || { cacheTtls: {} };
    setTtlConfig(s.cacheTtls);
  } catch {
    /* 使用默认值 */
  }
}

// 重置设置缓存（备份恢复/导入后调用）/ Reset the settings cache
export function resetSettingsCache() {
  settingsCache = null;
}
