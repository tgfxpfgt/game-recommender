/**
 * 游戏雷达 Game Radar - 转义防线鲁棒性 + 候选 appId 规范化单测
 *
 * v10.8.1 修复回归：v10.5.0 安全清扫把候选渲染改为 escapeAttr(c.appId)，而
 * searchSteamAppId 返回的 appId 是 Steam storesearch 的数字——数字无 .replace
 * 抛 TypeError，候选浮窗整体"搜索失败"。双层修复：escapeAttr 入参 String
 * 强转（防线自身不得因类型崩溃）+ 候选 appId 边界规范化。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// shared/escape.js（IIFE 挂 globalThis；escapeAttr 为纯 String 操作，Node 可测）
await import('../../shared/escape.js');
const { escapeAttr } = globalThis;

// 候选 handler：mock 掉 api-search（searchSteamAppId 返回数字 appId 的真实形态）
vi.mock('../../background/steam/api-search.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    searchSteamAppId: vi.fn().mockResolvedValue({ appId: 12345, name: '测试游戏', englishName: 'Test Game' })
  };
});

describe('escapeAttr 鲁棒性（v10.8.1 回归）', () => {
  it('数字入参不抛错且正确字符串化（候选 appId 场景）', () => {
    expect(escapeAttr(12345)).toEqual('12345');
    expect(escapeAttr(0)).toEqual('0');
  });
  it('null/undefined → 空串；false → "false"（String 化语义，比旧 || 更保真）', () => {
    expect(escapeAttr(null)).toEqual('');
    expect(escapeAttr(undefined)).toEqual('');
    expect(escapeAttr(false)).toEqual('false');
  });
  it('对象入参不抛错（防线不得因类型崩溃）', () => {
    expect(typeof escapeAttr({})).toEqual('string');
    expect(typeof escapeAttr(['a'])).toEqual('string');
  });
  it('字符串转义语义不变（引号/尖括号/&）', () => {
    expect(escapeAttr('a&b"c<d>')).toEqual('a&amp;b&quot;c&lt;d&gt;');
    expect(escapeAttr('https://x.com/a?b=1&c=2')).toEqual('https://x.com/a?b=1&amp;c=2');
  });
});

// v14.43.1（F4）：href 协议白名单收敛 shared/escape.js 全局 safeHref 单源——
// 此前内容侧 tracking.js / qr-unlock.js / freegames.js 各持一份，扩展页其余动态
// href 无兜底。escapeAttr 只转义不拦伪协议，渲染进 href 的外部 URL 必须过这里。
describe('safeHref 协议白名单（v14.43.1 单源）', () => {
  const safeHref = /** @type {any} */ (globalThis).safeHref;

  it('仅 http(s) 放行并返回归一化绝对 URL', () => {
    expect(safeHref('https://example.com/a?b=1#c')).toEqual('https://example.com/a?b=1#c');
    expect(safeHref('HTTP://EXAMPLE.com/')).toEqual('http://example.com/');
    expect(safeHref('  https://example.com/x  ')).toEqual('https://example.com/x');
  });

  it('伪协议 / 本地协议 / 不可解析 / 空值 / 异型 → 空串', () => {
    expect(safeHref('javascript:alert(1)')).toEqual('');
    expect(safeHref('JaVaScRiPt:alert(1)')).toEqual('');
    expect(safeHref('java\tscript:alert(1)')).toEqual(''); // 制表符/换行剥离后仍是伪协议
    expect(safeHref('data:text/html,<script>alert(1)</script>')).toEqual('');
    expect(safeHref('vbscript:msgbox(1)')).toEqual('');
    expect(safeHref('file:///C:/Windows')).toEqual('');
    expect(safeHref('chrome-extension://abc/x.html')).toEqual('');
    expect(safeHref('blob:https://x/123')).toEqual('');
    expect(safeHref('ftp://example.com/')).toEqual('');
    expect(safeHref('not a url')).toEqual(''); // 相对串且无 base（Node 环境）→ 不可解析
    expect(safeHref('123')).toEqual('');
    expect(safeHref(null)).toEqual('');
    expect(safeHref(undefined)).toEqual('');
    expect(safeHref('')).toEqual('');
    expect(safeHref({ toString: () => 'javascript:alert(1)' })).toEqual('');
    expect(safeHref(['javascript:alert(1)'])).toEqual('');
  });

  it('显式 base：相对路径按 base 解析（下载站相对详情链接），伪协议仍被拦', () => {
    expect(safeHref('/game/123.html', 'https://www.xdgame.com/list/')).toEqual('https://www.xdgame.com/game/123.html');
    expect(safeHref('javascript:alert(1)', 'https://www.xdgame.com/')).toEqual('');
    // 协议相对 //evil 归一为 http(s)——是否同域是调用方的判定职责（非协议白名单范畴）
    expect(safeHref('//evil.com/x', 'https://www.xdgame.com/')).toEqual('https://evil.com/x');
  });

  it('内容侧 common.safeHref 与全局单源同值（内容 ESM 模块的消费入口）', async () => {
    const common = await import('../../content/core/common.js');
    for (const raw of ['javascript:alert(1)', 'data:x', 'https://x.com/a', '', null, 42]) {
      expect(common.safeHref(raw)).toEqual(safeHref(raw));
    }
  });
});

describe('候选 appId 规范化（v10.8.1 回归）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('SEARCH_STEAM_CANDIDATES 返回字符串 appId（数字入库即崩渲染）', async () => {
    const { handleSearchSteamCandidates } = await import('../../background/handlers/steam.js');
    const resp = await handleSearchSteamCandidates({ gameName: '测试游戏' });
    expect(resp.candidates.length).toBeGreaterThan(0);
    expect(typeof resp.candidates[0].appId).toEqual('string');
    expect(resp.candidates[0].appId).toEqual('12345');
  });
});
