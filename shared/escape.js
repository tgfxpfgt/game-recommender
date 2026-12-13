/**
 * 游戏雷达 Game Radar - 共享 HTML 转义工具 / Shared HTML Escaping
 *
 * 供所有扩展页面（options/popup/dashboard/freegames）与内容脚本使用，
 * 消除各文件重复定义。动态内容渲染前必须转义（XSS 防护）；渲染进 href 的外部
 * URL 必须过 safeHref（协议白名单）。
 * Shared escaping for all extension pages; deduplicated. Always escape dynamic
 * content before rendering (XSS protection); external URLs rendered into href
 * must pass safeHref (scheme whitelist).
 */
(function (global) {
  'use strict';

  // HTML 转义 / HTML escape
  /** @param {string} text */
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text || '';
    return div.innerHTML;
  }

  // HTML 属性值转义（href 等属性）/ Attribute-value escape
  // v10.8.1 修复：入参 String 强转——转义是安全防线，调用方可能传数字（如
  // Steam appId，v10.5.0 起候选列表 escapeAttr(数字) 抛 TypeError 使候选浮窗
  // 整体"搜索失败"）；防线自身不得因数据类型崩溃
  /** @param {string} text */
  function escapeAttr(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  global.escapeHtml = escapeHtml;
  global.escapeAttr = escapeAttr;

  // href 协议白名单 / URL scheme guard for href sinks
  // v14.43.1（复审 F4）：escapeAttr 只转义引号/尖括号，不拦 javascript:/data: 伪协议
  // ——此前协议判定散落多份（内容侧 tracking.js safeHref、qr-unlock.js 内联 URL
  // 解析、freegames.js 正则，扩展页其余动态 href 无兜底只靠 CSP）。单源：仅
  // http(s) 放行并返回归一化绝对 URL，其余（伪协议/不可解析/空值）一律空串，
  // 调用方按"无链接"处理。base 省略时按当前页面地址解析（下载站相对链接可用）。
  // Only http(s) passes; returns the normalized absolute URL or ''.
  /** @param {unknown} raw @param {string} [base] */
  function safeHref(raw, base) {
    if (raw === null || raw === undefined || raw === '') return '';
    try {
      const b = base !== undefined ? base : typeof location !== 'undefined' ? location.href : undefined;
      const u = new URL(String(raw), b);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
    } catch {
      return '';
    }
  }

  global.safeHref = safeHref;
})(typeof globalThis !== 'undefined' ? globalThis : this);
