/**
 * 游戏雷达 Game Radar - 消息处理：图片代取 / Image Fetch Handlers
 *
 * v10.7.0 批次5：由 handlers.js 迁出（内联业务归位 handlers/ 子目录）——
 * 二维码跨域取图（内容脚本 canvas 被跨域图片污染无法解码，后台代取并转
 * dataURL 回传）。仅接受 https 图片 URL，大小上限可配置，content-type 必须
 * image/*；fetchWithTimeout 内建 SSRF 校验。
 * Proxy image fetch for QR decoding (moved from handlers.js): https-only,
 * configurable size cap, image/* content-type enforced.
 *
 * v14.43.1（复审 P3-1）：大小上限两处加固——
 *   ① 此前 `await resp.arrayBuffer()` 把整个响应体读进内存**之后**才比上限：
 *     对端给个 500MB 的 https 图片，SW 先吃满内存再拒绝。现 Content-Length
 *     预检 + 流式读取超限即中止；
 *   ② handler 层 maxKb 无上界（仅契约层有 1-30720；内部直调/绕过契约的路径
 *     可传任意值）。现一律钳制到 [1, 30720]。
 * Size cap hardening: Content-Length precheck + streaming truncation, and the
 * maxKb argument is clamped at the handler level, not only by the contract.
 */
import { fetchWithTimeout } from '../core/utils.js';
import { getSettings } from '../core/settings.js';
import { PERF_CONFIG } from '../core/constants.js'; // v14.6.2：超时单源
import '../../shared/msg.js'; // v14.0.0：统一错误归一（classic IIFE 挂 __GR_MSG__，无具名导出）

// v14.0.0：用户可见 error 字段统一走 toUserMessage（去 "Error: " 前缀/翻译超时）
const { toUserMessage } = /** @type {any} */ (globalThis).__GR_MSG__;

// 上限硬顶（KB）与默认值：与设置键 qrImageMaxKb 的保存侧范围表（settings.js
// NUMERIC_RANGES [512, 30720, 3072]）及消息契约（maxKb 1-30720）同口径。
const MAX_IMAGE_KB_HARD_CAP = 30720;
const DEFAULT_MAX_IMAGE_KB = 3072;

/**
 * 生效上限 KB（纯函数，可单测）：显式 maxKb 优先 → 设置值 → 默认值，一律钳制到
 * [1, 硬顶]；非有限数/非正数视同未提供。
 * / Effective cap in KB: explicit maxKb, else the setting, else the default —
 * always clamped to [1, hard cap].
 * @param {any} maxKb
 * @param {any} settingsMaxKb
 * @returns {number}
 */
export function resolveMaxImageKb(maxKb, settingsMaxKb) {
  const pick =
    typeof maxKb === 'number' && Number.isFinite(maxKb) && maxKb > 0
      ? maxKb
      : typeof settingsMaxKb === 'number' && Number.isFinite(settingsMaxKb) && settingsMaxKb > 0
        ? settingsMaxKb
        : DEFAULT_MAX_IMAGE_KB;
  return Math.min(MAX_IMAGE_KB_HARD_CAP, Math.max(1, Math.floor(pick)));
}

/**
 * 限量读取响应体（I/O 助手，可单测）：超过 maxBytes 即中止并返回 null。
 * ① Content-Length 预检——声明超限则一个字节都不读；
 * ② 流式读取——累计超过 maxBytes 时 cancel reader，不再缓冲后续分块；
 * ③ 无流式 body 的响应对象（测试桩/旧实现）退回整体读取后判定。
 * / Read a body up to maxBytes: Content-Length precheck, streaming truncation,
 * and a whole-buffer fallback for stream-less response stubs.
 * @param {Response} resp
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array|null>}
 */
export async function readBodyWithLimit(resp, maxBytes) {
  const declared = Number(resp.headers && resp.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  const body = /** @type {any} */ (resp).body;
  if (!body || typeof body.getReader !== 'function') {
    const buf = await resp.arrayBuffer();
    return buf.byteLength > maxBytes ? null : new Uint8Array(buf);
  }
  const reader = body.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await Promise.resolve(reader.cancel()).catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    if (typeof reader.releaseLock === 'function') reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** @param {import('../core/types.js').MessagePayload} message */
export async function handleFetchImageDataUrl(message) {
  const url = String((message && message.url) || '');
  if (!/^https:\/\//i.test(url)) return { success: false, error: '仅接受 https 图片 URL' };
  try {
    // v10.7.0 批次5：上限可配置（settings.qrImageMaxKb，默认 3MB）；v14.43.1 钳制
    const maxBytes = resolveMaxImageKb(message && message.maxKb, (await getSettings()).qrImageMaxKb) * 1024;
    const resp = await fetchWithTimeout(url, {}, PERF_CONFIG.fetchTimeoutImageFetchMs);
    if (!resp.ok) return { success: false, error: 'HTTP ' + resp.status };
    const type = (resp.headers && resp.headers.get('content-type')) || 'image/png';
    if (!type.startsWith('image/')) return { success: false, error: '非图片响应' };
    const bytes = await readBodyWithLimit(resp, maxBytes);
    if (!bytes) return { success: false, error: '图片超过大小上限' };
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
    }
    return { success: true, dataUrl: 'data:' + type + ';base64,' + btoa(binary) };
  } catch (e) {
    return { success: false, error: toUserMessage(e) };
  }
}

// v14 B10：领域 handler 段（action → handler 单处声明，handlers.js 聚合展开）
export const imageFetchHandlers = {
  FETCH_IMAGE_DATA_URL: handleFetchImageDataUrl
};
