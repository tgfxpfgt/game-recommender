/**
 * 游戏雷达 Game Radar - 消息处理：设置 / Settings Handlers
 *
 * v14 B10：由 handlers.js 迁出——GET/SAVE/RESET_SETTINGS 与 xdgrid 过滤
 * 滑块的窄化持久化（SAVE_RATING_FILTER_CFG）。
 * Moved from handlers.js (B10): settings get/save/reset and the narrow
 * rating-filter persistence.
 *
 * v14.43.1（复审 P3-3）：新增 TEST_LLM_CONNECTION——设置页"测试连接"改走
 * 后台（此前页面裸 fetch：无超时、绕过远程端点 https/非私有地址准入）。
 * Only reachable from extension pages (not in CONTENT_ALLOWED_ACTIONS).
 */
import { DEFAULT_SETTINGS, PERF_CONFIG } from '../core/constants.js';
import { getSettings, saveSettings, saveRatingFilterCfg } from '../core/settings.js'; // v10.9：窄化过滤持久化
import { probeLlmConnection } from '../core/llm-client.js';
import '../../shared/msg.js'; // v14.0.0：统一错误归一（classic IIFE 挂 __GR_MSG__，无具名导出）

// v14.0.0：用户可见 error 字段统一走 toUserMessage（去 "Error: " 前缀/翻译超时）
const { toUserMessage } = /** @type {any} */ (globalThis).__GR_MSG__;

async function handleGetSettings() {
  return { settings: await getSettings() };
}

/** @param {import('../core/types.js').MessagePayload} message */
async function handleSaveSettings(message) {
  await saveSettings(message.settings);
  return { success: true };
}

async function handleResetSettings() {
  const settings = DEFAULT_SETTINGS;
  await saveSettings(settings);
  // v9.7.0：返回 settings 供 UI 立即重渲染——此前只回 {success} 而 UI 判
  // resp.settings，恒走失败分支；且失败分支不重渲染时旧 DOM 值会被下一次
  // saveSettings 整包覆盖回去
  return { success: true, settings };
}

// v14.1.0：返回默认值快照——设置页"每项恢复默认"微按钮的单源数据（与
// RESET_SETTINGS 不同：只取值不落盘，由页面合并后走常规保存）
async function handleGetDefaultSettings() {
  return { defaults: DEFAULT_SETTINGS };
}

/**
 * v14.43.1：LLM 连接测试（探测在 core/llm-client 单源；超时 = 真实推理同一键）。
 * 失败归一为 {success:false, error}——页面据 error 文案直显（含准入拒绝原因
 * "远程 LLM 端点必须使用 https" 等，此前页面裸 fetch 不会给出这类提示）。
 * / LLM connection probe; failures are normalized for display.
 * @param {import('../core/types.js').MessagePayload} message
 */
async function handleTestLlmConnection(message) {
  try {
    const r = await probeLlmConnection(
      {
        provider: String((message && message.provider) || ''),
        endpoint: String((message && message.endpoint) || ''),
        apiKey: message && message.apiKey ? String(message.apiKey) : '',
        model: String((message && message.model) || '')
      },
      PERF_CONFIG.fetchTimeoutLlmMs
    );
    return { success: true, ...r };
  } catch (e) {
    return { success: false, error: toUserMessage(e) };
  }
}

// v14 B10：领域 handler 段（action → handler 单处声明，handlers.js 聚合展开）
export const settingsHandlers = {
  GET_SETTINGS: handleGetSettings,
  SAVE_SETTINGS: handleSaveSettings,
  RESET_SETTINGS: handleResetSettings,
  GET_DEFAULT_SETTINGS: handleGetDefaultSettings, // v14.1.0：单条恢复默认数据源
  SAVE_RATING_FILTER_CFG: (/** @type {Record<string, any>} */ m) => saveRatingFilterCfg(m.enabled, m.minRating), // v10.9：xdgrid 过滤滑块
  TEST_LLM_CONNECTION: handleTestLlmConnection // v14.43.1：设置页"测试连接"走后台
};
