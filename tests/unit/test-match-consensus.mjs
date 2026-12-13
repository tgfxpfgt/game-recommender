/**
 * 游戏雷达 Game Radar - 跨词共识 + 盲区自愈单测（v14.8.2 专项）
 *
 * 专项 A：isCrossoverEntry 外族前缀跨界条目检测（实测 term=寂静岭 仅返回
 * "黎明杀机-寂静岭"，该 DLC 解析成黎明杀机正主 = 错配链）+ searchSteamAppId
 * 跨词共识终选（同 appId 多词命中加成）。
 * 专项 B：extractSteamAppIdSignals 详情页信号提取 + getSteamPositiveRate
 * miss 后详情页信号回捞（appdetails 相关性校验防误标）+ 任务预算有界。
 * Anchor-safe: 全部错题样本（mismatch-samples + 三站基准）由既有回放套件
 * 锁定，本文件只锁新增语义。
 */
import { describe, test, expect, beforeEach } from 'vitest';
import { createStorageMock, installChromeStorageMock } from '../helpers/storage-mock.mjs';
import { installFetchMock } from '../helpers/fetch-mock.mjs';

await import('../../shared/escape.js');
const storage = createStorageMock();
installChromeStorageMock(storage);
globalThis.window = globalThis.window || {};
globalThis.location = globalThis.location || { href: 'http://test/', search: '', origin: 'http://test' };
globalThis.chrome = globalThis.chrome || { runtime: { getManifest: () => ({ version: '0-test' }) } };

const api = await import('../../background/steam/api-search.js');
const shared = await import('../../background/steam/orchestrator-shared.js');

const SILENT_HILL_RAW = '寂静岭：陨落小镇|v1.6.155963|豪华版|官方中文|支持手柄|SILENT HILL';

describe('isCrossoverEntry（外族前缀跨界条目检测）', () => {
  test('黎明杀机-寂静岭 之于 寂静岭标题 → 跨界（外族品牌前缀）', () => {
    expect(api.isCrossoverEntry('黎明杀机-寂静岭', '寂静岭', SILENT_HILL_RAW)).toBe(true);
  });

  test('正主全名（前缀无外族块）→ 非跨界', () => {
    expect(api.isCrossoverEntry('寂静岭：陨落小镇', '寂静岭', SILENT_HILL_RAW)).toBe(false);
  });

  test('官方名副标题后缀（上古卷轴5：天际）→ 非跨界（仅前缀形状）', () => {
    expect(api.isCrossoverEntry('上古卷轴5：天际', '上古卷轴5', '上古卷轴5|官方中文')).toBe(false);
  });

  test('版本后缀外块（豪华版不在站名时）经 noiseTitle 剥离 → 非跨界', () => {
    expect(api.isCrossoverEntry('寂静岭：陨落小镇豪华版', '寂静岭', '寂静岭：陨落小镇|官方中文')).toBe(false);
  });

  test('候选名不含搜索词 / 搜索词位于开头 → 不进入检测', () => {
    expect(api.isCrossoverEntry('永恒终焉：4KHD版', '永恒的尽头', '永恒的尽头：4K / 高清版|RESONANCE')).toBe(false);
    expect(api.isCrossoverEntry('寂静岭：陨落小镇', '寂静岭：陨落小镇', SILENT_HILL_RAW)).toBe(false);
  });

  test('夜族崛起恶魔城传奇典藏包 之于 恶魔城标题 → 跨界', () => {
    expect(api.isCrossoverEntry('夜族崛起恶魔城传奇典藏包', '恶魔城', '恶魔城：月下夜想曲|官方中文')).toBe(true);
  });
});

describe('cjkBigramDice（同语言候选复核信号）', () => {
  test('同源名高相似 / 无关名低相似 / 无 CJK 判 -1', () => {
    expect(api.cjkBigramDice('可口的披萨美味的披萨', '美味的披萨可口的披萨')).toBeGreaterThan(0.5);
    expect(api.cjkBigramDice('寂静岭：陨落小镇', '黎明杀机')).toBeLessThan(0.28);
    expect(api.cjkBigramDice('泰坦之旅2', 'Titan Quest II')).toBe(-1);
  });
});

describe('extractSteamAppIdSignals（详情页信号提取）', () => {
  test('按出现次数降序去重（主图信号优先）', () => {
    const html = [
      '<img src="https://cdn.steamstatic.com/steam/apps/1154030/header.jpg">',
      '<img src="https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1154030/capsule.jpg">',
      '<img src="https://queniuqe.cdn/store_item_assets/steam/apps/999999/a.jpg">',
      '<img src="https://x/store_item_assets/steam/apps/1154030/footer.jpg">'
    ].join('');
    expect(shared.extractSteamAppIdSignals(html)).toEqual(['1154030', '999999']);
  });

  test('无信号 → 空数组', () => {
    expect(shared.extractSteamAppIdSignals('<html>没有信号</html>')).toEqual([]);
  });
});

describe('跨词共识终选（同 appId 多词命中加成）', () => {
  beforeEach(() => {
    storage._reset();
  });

  test('单词高分候选 vs 两词共同命中候选 → 共识候选胜出', async () => {
    // 词1"圣剑"：高分噪声候选（含词1 + 共同词少）；词2"传说"与词3"剑界"：
    // 同一正主（250000）两词命中 → 共识 +2 胜过单词 3 分噪声
    const recorded = {
      圣剑: { total: 1, items: [{ type: 'game', id: 111111, name: '圣剑编年史' }] },
      传说: { total: 1, items: [{ type: 'game', id: 250000, name: '圣剑传说：剑界复苏' }] },
      剑界: { total: 1, items: [{ type: 'game', id: 250000, name: '圣剑传说：剑界复苏' }] }
    };
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      const m = u.match(/term=([^&]+)/);
      const payload = recorded[m ? m[1] : ''] || { total: 0, items: [] };
      return { ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) };
    });
    try {
      const r = await api.searchSteamAppId(['圣剑', '传说', '剑界'], '圣剑传说：剑界|官方中文', null);
      expect(r && String(r.appId)).toEqual('250000');
    } finally {
      restore();
    }
  });
});

describe('详情页信号回捞（storesearch 盲区自愈）', () => {
  beforeEach(() => {
    storage._reset();
  });

  /** @param {Record<string, any>} routes URL 片段 → 响应体 */
  function installProbe(routes) {
    return installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch')) {
        return { ok: true, status: 200, json: async () => ({ total: 0, items: [] }), text: async () => '{}' };
      }
      for (const [frag, body] of Object.entries(routes)) {
        if (u.includes(frag)) {
          return {
            ok: true,
            status: 200,
            json: async () => (typeof body === 'object' ? body : JSON.parse(body)),
            text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
          };
        }
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' };
    });
  }

  test('泰坦之旅2：storesearch 全空 → 详情页信号 1154030 经 appdetails 校验命中', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    const detailHtml =
      '<html><img src="https://cdn.akamai.steamstatic.com/store_item_assets/steam/apps/1154030/header.jpg"></html>';
    const restore = installProbe({
      '/titan-quest-2-page.html': detailHtml,
      '/api/appdetails': {
        1154030: { success: true, data: { steam_appid: 1154030, name: 'Titan Quest II', type: 'game' } }
      },
      '/appreviews/1154030': {
        success: 1,
        query_summary: {
          total_reviews: 128,
          total_positive: 112,
          total_negative: 16,
          review_score: 8,
          review_score_desc: '特别好评'
        },
        reviews: []
      },
      ISteamNews: { appnews: { appid: 1154030, newsitems: [] } }
    });
    try {
      const r = await orch.getSteamPositiveRate('泰坦之旅2|豪华中文|Build.26301648', {
        pageUrl: 'https://www.gamer520.com/titan-quest-2-page.html',
        probeBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(r && String(r.appId)).toEqual('1154030');
    } finally {
      restore();
    }
  });

  test('潜行者2 误标信号：appdetails 名与标题无关（Dice 过低）→ 拒绝维持 miss', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    const detailHtml =
      '<html><img src="https://cdn.akamai.steamstatic.com/store_item_assets/steam/apps/3765020/header.jpg"></html>';
    let detailsCalled = 0; // 防空转断言：探测必须真的走到 appdetails 校验再拒绝
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch')) {
        return { ok: true, status: 200, json: async () => ({ total: 0, items: [] }), text: async () => '{}' };
      }
      if (u.includes('stalker2-page.html')) {
        return { ok: true, status: 200, json: async () => ({}), text: async () => detailHtml };
      }
      if (u.includes('appdetails')) {
        detailsCalled += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            3765020: { success: true, data: { steam_appid: 3765020, name: '王牌机战：星海争霸', type: 'game' } }
          }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' };
    });
    try {
      const r = await orch.getSteamPositiveRate('潜行者2 切尔诺贝利之心|豪华中文', {
        pageUrl: 'https://www.gamer520.com/stalker2-page.html',
        probeBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(detailsCalled).toBeGreaterThan(0); // 探测确实执行（非空转绿）
      expect(r).toEqual(null); // 校验拒绝 → 维持 miss
    } finally {
      restore();
    }
  });

  test('预算耗尽 → 不再探测（appdetails 不被调用）', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    let detailsCalled = 0;
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch')) {
        return { ok: true, status: 200, json: async () => ({ total: 0, items: [] }), text: async () => '{}' };
      }
      if (u.includes('exhausted-page.html')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({}),
          text: async () => '<img src="https://x/store_item_assets/steam/apps/777777/header.jpg">'
        };
      }
      if (u.includes('appdetails')) {
        detailsCalled += 1;
        return { ok: true, status: 200, json: async () => ({ success: true, data: {} }), text: async () => '{}' };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' };
    });
    try {
      await orch.getSteamPositiveRate('某个查无此游戏的名字', {
        pageUrl: 'https://www.gamer520.com/exhausted-page.html',
        probeBudget: { left: 0 },
        ignoreNegativeCache: true
      });
      expect(detailsCalled).toEqual(0);
    } finally {
      restore();
    }
  });
});

// ============ v14.8.2：低/零评测回退解析（用户实测截图：低评测游戏大面积 AppID 裸徽章） ============
const LOW_REVIEW_PAGE =
  '<html><a class="user_reviews_summary_row" href="#app_reviews_hash" data-tooltip-html="需要更多用户评测来生成整体评价" itemprop="aggregateRating">' +
  '<div class="subtitle column all"> 所有评测： </div><div class="summary column">' +
  '<span class="game_review_summary not_enough_reviews" itemprop="description">1 篇用户评测</span>' +
  '<meta itemprop="reviewCount" content="1"><meta itemprop="ratingValue" content="0"></div></a></html>';
const ZERO_REVIEW_PAGE =
  '<html><a class="user_reviews_summary_row" data-tooltip-html="无用户评测">' +
  '<span class="game_review_summary">无用户评测</span><meta itemprop="reviewCount" content="0"></a></html>';
const FULL_REVIEW_PAGE =
  '<html><a class="user_reviews_summary_row" data-tooltip-html="128 篇用户评测 有 87% 为好评">' +
  '<span class="game_review_summary positive">特别好评</span></a>' +
  '<a class="user_reviews_summary_row" data-tooltip-html="过去 30 天 12 篇用户评测 有 75% 为好评">' +
  '<span class="game_review_summary positive">特别好评</span></a></html>';

describe('fetchReviewSummary 商店页回退三形态（v14.8.2）', () => {
  /** @param {Record<string, string>} routes */
  function installPages(routes) {
    return installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      for (const [frag, body] of Object.entries(routes)) {
        if (u.includes(frag)) {
          return { ok: true, status: 200, redirected: false, url: u, json: async () => ({}), text: async () => body };
        }
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '' };
    });
  }

  test('完整形态（tooltip 计数+好评率）不变', async () => {
    const reviews = await import('../../background/steam/api-reviews.js');
    const restore = installPages({ '/app/900001/': FULL_REVIEW_PAGE });
    try {
      const s = await reviews.fetchReviewSummary('900001');
      expect(s && s.total).toEqual(128);
      expect(s && s.positive).toEqual(111); // round(128*0.87)
      expect(s && s.recent && s.recent.rate).toEqual(75);
    } finally {
      restore();
    }
  });

  test('低评测形态（需要更多用户评测）→ positive null + 官方 desc', async () => {
    const reviews = await import('../../background/steam/api-reviews.js');
    const restore = installPages({ '/app/900002/': LOW_REVIEW_PAGE });
    try {
      const s = await reviews.fetchReviewSummary('900002');
      expect(s && s.total).toEqual(1);
      expect(s && s.positive).toEqual(null);
      expect(s && s.desc).toEqual('需要更多用户评测来生成整体评价');
      expect(s && s.score).toEqual(0);
    } finally {
      restore();
    }
  });

  test('无评测形态 → total 0 + 无用户评测 desc（历史 0 评测同构）', async () => {
    const reviews = await import('../../background/steam/api-reviews.js');
    const restore = installPages({ '/app/900003/': ZERO_REVIEW_PAGE });
    try {
      const s = await reviews.fetchReviewSummary('900003');
      expect(s && s.total).toEqual(0);
      expect(s && s.positive).toEqual(0);
      expect(s && s.desc).toEqual('无用户评测');
    } finally {
      restore();
    }
  });

  test('管线终态：低评测 → 非 failed + positiveRate null（徽章按暂无整体评价渲染）', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch')) {
        // 搜索命中 5187440（截图场景：AppID 徽章已在 = 搜索成功，失败在评分步）
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 1, items: [{ type: 'game', id: 5187440, name: 'Grimhold' }] }),
          text: async () => '{}'
        };
      }
      if (u.includes('appreviews')) {
        // 端点死亡信号：302 跟随落地商店首页 → 置 appreviewsDead 走回退
        return {
          ok: true,
          status: 200,
          redirected: true,
          url: 'https://store.steampowered.com/',
          json: async () => ({}),
          text: async () => ''
        };
      }
      if (u.includes('/app/5187440/')) {
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({}),
          text: async () => LOW_REVIEW_PAGE
        };
      }
      if (u.includes('appdetails')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            5187440: { success: true, data: { steam_appid: 5187440, name: 'Grimhold', type: 'game' } }
          }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '{}' };
    });
    try {
      const r = await orch.getSteamPositiveRate('格林普尔城/Grimhold', {
        pageUrl: 'https://www.xdgame.com/game/low-review-page.html',
        probeBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(r && r.failed).toBeFalsy(); // 不再是"获取失败"重试态
      expect(r && r.positiveRate).toEqual(null);
      expect(r && String(r.appId)).toEqual('5187440');
      expect(r && r.ratingDesc).toEqual('需要更多用户评测来生成整体评价');
    } finally {
      restore();
    }
  });
});

// ============ v14.9.1：低/零评测徽章提示（新游/未发售/评测少 + 悬停发售日期） ============
describe('isNewReleaseDate（新发售判定）', () => {
  test('CN 日期串：90 天内 true / 超窗 false / 未来日期 false / 解析失败 false', async () => {
    const { isNewReleaseDate } = await import('../../background/steam/orchestrator-shared.js');
    const now = new Date();
    const fmt = (d) => `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    const daysAgo = (n) => new Date(now.getTime() - n * 24 * 3600e3);
    expect(isNewReleaseDate(fmt(daysAgo(10)))).toBe(true);
    expect(isNewReleaseDate(fmt(daysAgo(200)))).toBe(false);
    expect(isNewReleaseDate(fmt(new Date(now.getTime() + 30 * 24 * 3600e3)))).toBe(false); // 未来=未发售
    expect(isNewReleaseDate('')).toBe(false);
    expect(isNewReleaseDate('TBA')).toBe(false);
  });
});

describe('管线携带发售日期/新发售标记', () => {
  beforeEach(() => {
    storage._reset(); // 前序测试写入了 5187440 的评分缓存/名称索引——不重置会走缓存命中路径绕过 5.5 提取
  });

  test('低评测 + 刚发售 → releaseDate/comingSoon/isNewRelease 随返回', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    const lowReviewNewGame = LOW_REVIEW_PAGE.replace('1 篇用户评测', '2 篇用户评测').replace(
      'content="1"',
      'content="2"'
    );
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 1, items: [{ type: 'game', id: 900004, name: 'FreshCastle' }] }),
          text: async () => '{}'
        };
      }
      if (u.includes('appreviews')) {
        return {
          ok: true,
          status: 200,
          redirected: true,
          url: 'https://store.steampowered.com/',
          json: async () => ({}),
          text: async () => ''
        };
      }
      if (u.includes('/app/900004/')) {
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({}),
          text: async () => lowReviewNewGame
        };
      }
      if (u.includes('appdetails')) {
        const now = new Date();
        const rel = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            900004: {
              success: true,
              data: {
                steam_appid: 900004,
                name: 'FreshCastle',
                type: 'game',
                release_date: { coming_soon: false, date: rel }
              }
            }
          }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '{}' };
    });
    try {
      const r = await orch.getSteamPositiveRate('新城堡/FreshCastle', {
        pageUrl: 'https://www.xdgame.com/game/low-review-page.html',
        probeBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(r && r.isNewRelease).toBe(true);
      expect(r && r.comingSoon).toBe(false);
      expect(r && /年/.test(String(r.releaseDate))).toBe(true);
    } finally {
      restore();
    }
  });

  test('未发售（coming_soon）→ comingSoon true 且不标新游', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 1, items: [{ type: 'game', id: 900005, name: 'FreshCastle' }] }),
          text: async () => '{}'
        };
      }
      if (u.includes('appreviews')) {
        return {
          ok: true,
          status: 200,
          redirected: true,
          url: 'https://store.steampowered.com/',
          json: async () => ({}),
          text: async () => ''
        };
      }
      if (u.includes('/app/900005/')) {
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({}),
          text: async () => ZERO_REVIEW_PAGE
        };
      }
      if (u.includes('appdetails')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            900005: {
              success: true,
              data: {
                steam_appid: 900005,
                name: 'Grimhold',
                type: 'game',
                release_date: { coming_soon: true, date: '2027年3月15日' }
              }
            }
          }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '{}' };
    });
    try {
      const r = await orch.getSteamPositiveRate('新世界二/FreshWorld2', {
        pageUrl: 'https://www.xdgame.com/game/low-review-page.html',
        probeBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(r && r.comingSoon).toBe(true);
      expect(r && r.isNewRelease).toBe(false);
    } finally {
      restore();
    }
  });
});

// ============ v14.10.0：非 PC 平台识别 + Metacritic 评分源（用户需求） ============
describe('detectPlatform（主机/模拟器条目识别）', () => {
  test('机型段（NS2/PS5/Switch）→ console', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('塞尔达传说 王国之泪|NS2|汉化中文').kind).toEqual('console');
    expect(detectPlatform('战神 诸神黄昏|PS5|官方中文').kind).toEqual('console');
    expect(detectPlatform('某游戏|Switch|模拟器测试').kind).toEqual('console');
  });

  test('模拟器段 → emulator（优先于主机）', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    const r = detectPlatform('宝可梦合集|Switch|模拟器整合|汉化');
    expect(r.kind).toEqual('emulator');
    expect(r.tag).toEqual('模拟器');
  });

  test('游戏名内含标记词不误判（PC装机模拟器 是 PC 游戏）', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('PC装机模拟器|官方中文|PC Building Simulator').kind).toEqual('pc');
    expect(detectPlatform('游戏开发模拟器|官方中文').kind).toEqual('pc');
  });

  test('纯 PC 条目 → pc', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('艾尔登法环|官方中文|支持手柄|ELDEN RING').kind).toEqual('pc');
  });
});

describe('deriveMetacriticSlug（英文名推导）', () => {
  test('标点剥除/空格转连字符/&→and', async () => {
    const { deriveMetacriticSlug } = await import('../../background/steam/api-metacritic.js');
    expect(deriveMetacriticSlug('The Legend of Zelda: Tears of the Kingdom')).toEqual(
      'the-legend-of-zelda-tears-of-the-kingdom'
    );
    expect(deriveMetacriticSlug('Dungeons & Dragons')).toEqual('dungeons-and-dragons');
    expect(deriveMetacriticSlug("Assassin's Creed Mirage")).toEqual('assassins-creed-mirage');
  });
});

describe('fetchMetacriticScore（评分提取）', () => {
  const MC_PAGE_96 =
    '<html><script>window.__s = {"ratingValue":"96","something":1}</script><span class="c-siteReviewScore">96</span></html>';
  test('嵌入 JSON ratingValue → 96', async () => {
    const { fetchMetacriticScore } = await import('../../background/steam/api-metacritic.js');
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('metacritic.com/game/elden-ring/')) {
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({}),
          text: async () => MC_PAGE_96
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '' };
    });
    try {
      expect(await fetchMetacriticScore('Elden Ring')).toEqual(96);
    } finally {
      restore();
    }
  });

  test('页面存在但无分（新游戏）→ null 负缓存', async () => {
    const { fetchMetacriticScore } = await import('../../background/steam/api-metacritic.js');
    let calls = 0;
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('metacritic.com/game/')) {
        calls += 1;
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({}),
          text: async () => '<html>无 Metascore</html>'
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '' };
    });
    try {
      expect(await fetchMetacriticScore('Brand New Game No Score')).toEqual(null);
      expect(await fetchMetacriticScore('Brand New Game No Score')).toEqual(null); // 负缓存
      expect(calls).toEqual(1); // 第二次不重打
    } finally {
      restore();
    }
  });
});

describe('平台条目管线（不检索 Steam / MC 优先）', () => {
  beforeEach(() => {
    storage._reset();
  });

  test('模拟器条目 → platformOnly 徽章数据，零 Steam 请求', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    let steamCalls = 0;
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch') || u.includes('appdetails') || u.includes('appreviews')) {
        steamCalls += 1;
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({ total: 0, items: [] }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '' };
    });
    try {
      const r = await orch.getSteamPositiveRate('宝可梦合集|Switch|模拟器整合|汉化中文', {
        mcBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(r && r.platformOnly).toBe(true);
      // v14.43.1（用户裁决 2026-11-24）：徽章文案 = 具体机型（Switch 标记 → NS），
      // 大类经 platformKind 透出（内容侧按大类选提示文案）
      expect(r && r.platformTag).toEqual('NS');
      expect(r && r.platformKind).toEqual('emulator');
      expect(steamCalls).toEqual(0); // 零 Steam 请求
    } finally {
      restore();
    }
  });

  test('主机条目带 EN 段 → Metacritic 分随返回', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    const MC96 = '<html><script>window.__s = {"ratingValue":"96"}</script></html>';
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('metacritic.com/game/neon-abyss-2/')) {
        return { ok: true, status: 200, redirected: false, url: u, json: async () => ({}), text: async () => MC96 };
      }
      if (u.includes('storesearch') || u.includes('appdetails') || u.includes('appreviews')) {
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({ total: 0, items: [] }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '' };
    });
    try {
      const r = await orch.getSteamPositiveRate('霓虹深渊2|Neon Abyss 2|NS2|官方中文', {
        mcBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(r && r.mcScore).toEqual(96);
      expect(r && r.platformTag).toEqual('NS2'); // v14.43.1：具体机型（标题 NS2 标记）
      expect(r && r.platformKind).toEqual('console');
    } finally {
      restore();
    }
  });

  test('主机条目无 EN 段 → platformOnly 主机标签', async () => {
    const orch = await import('../../background/steam/orchestrator-list.js');
    const restore = installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      if (u.includes('storesearch') || u.includes('appdetails') || u.includes('appreviews')) {
        return {
          ok: true,
          status: 200,
          redirected: false,
          url: u,
          json: async () => ({ total: 0, items: [] }),
          text: async () => '{}'
        };
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '' };
    });
    try {
      const r = await orch.getSteamPositiveRate('塞尔达传说 王国之泪|NS2|汉化中文', {
        mcBudget: { left: 8 },
        ignoreNegativeCache: true
      });
      expect(r && r.platformOnly).toBe(true);
      expect(r && r.platformTag).toEqual('NS2'); // v14.43.1：具体机型（标题 NS2 标记）
      expect(r && r.platformKind).toEqual('console');
    } finally {
      restore();
    }
  });
});

// ============ v14.10.1：多平台条目 PC 优先（Steam 有数据的双平台条目不进主机分支） ============
describe('detectPlatform PC 优先（多平台条目）', () => {
  test('PC|Xbox 双平台 → pc（走 Steam 管线）', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('方舟2|PC|Xbox|官方中文').kind).toEqual('pc');
    expect(detectPlatform('某游戏|Steam版|PS5').kind).toEqual('pc');
    expect(detectPlatform('某游戏|电脑游戏|模拟器相关资讯').kind).toEqual('pc');
  });
});

// ============ v14.17.0：民间移植/模拟器整合识别增强（用户报告：组合段未识别当 PC 检索） ============
describe('detectPlatform v14.17.0（民间移植组合段/模拟器名/ROM 格式）', () => {
  test('组合段"Switch模拟器整合版"整体一段 → emulator', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('塞尔达传说 王国之泪 Switch模拟器整合版').kind).toEqual('emulator');
    expect(detectPlatform('宝可梦|Switch模拟器').kind).toEqual('emulator');
  });

  test('模拟器产品名段（Yuzu/Ryujinx/Eden/独立段或组合段）→ emulator', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('塞尔达传说|Yuzu|整合包').kind).toEqual('emulator');
    expect(detectPlatform('马力欧奇迹 Yuzu整合版').kind).toEqual('emulator');
    expect(detectPlatform('宝可梦 朱紫 Ryujinx模拟器').kind).toEqual('emulator');
    expect(detectPlatform('某游戏|Eden模拟器').kind).toEqual('emulator');
  });

  test('组合段含"模拟器"+短机型前缀（ns模拟器/ps4模拟器）→ emulator', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('宝可梦 NS模拟器整合').kind).toEqual('emulator');
    expect(detectPlatform('战神 PS4模拟器整合版').kind).toEqual('emulator');
  });

  test('主机数字版 ROM 格式段（NSP/XCI/WBFS/RVZ）→ console（评分仍试 Metacritic）', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('塞尔达传说|NSP|中文').kind).toEqual('console');
    expect(detectPlatform('马里奥惊奇 XCI整合包').kind).toEqual('console');
    expect(detectPlatform('某游戏|WBFS').kind).toEqual('console');
    expect(detectPlatform('某游戏|RVZ|汉化').kind).toEqual('console');
  });

  test('迭代后缀剥离：Switch中文版/NS整合版/主机游戏移植版 → console', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('某游戏|Switch中文版').kind).toEqual('console');
    expect(detectPlatform('某游戏|NS整合版').kind).toEqual('console');
    expect(detectPlatform('宝可梦 主机游戏移植版').kind).toEqual('console');
    expect(detectPlatform('某游戏|NSP整合包').kind).toEqual('console');
  });

  test('护栏不回归：游戏名内含标记词/机型子串的 PC 游戏不误判', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('PC装机模拟器|官方中文').kind).toEqual('pc');
    expect(detectPlatform('游戏开发模拟器|官方中文').kind).toEqual('pc');
    expect(detectPlatform('Switchball|官方中文').kind).toEqual('pc'); // 机型子串不命中
    expect(detectPlatform('某游戏|Steam|Switch').kind).toEqual('pc');
  });
});

// ============ v14.18.0：两站真实页面标题回归（咸鱼单机/XDGAME 实证抓取） ============
describe('detectPlatform v14.18.0（咸鱼单机/XDGAME 真实标题回归）', () => {
  test('咸鱼单机整合包标题：RetroArch/KEmulator/Kawaks/语序变体/Cemu', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    expect(detectPlatform('GBA经典游戏整合包-RetroArch模拟器').kind).toEqual('emulator');
    expect(detectPlatform('Java经典游戏整合包-KEmulator模拟器').kind).toEqual('emulator');
    expect(detectPlatform('经典街机游戏整合包-Kawaks模拟器').kind).toEqual('emulator');
    expect(detectPlatform('经典街机游戏整合包-MAME模拟器').kind).toEqual('emulator');
    // 语序变体（"整合"在前）：恸哭奇机|整合模拟器版|V1.0.4+全DLC
    expect(detectPlatform('恸哭奇机|整合模拟器版|V1.0.4+全DLC|官方中文|CRYMACHINA').kind).toEqual('emulator');
    // Cemu + WiiU主机模拟器直装版（异度神剑X）
    expect(detectPlatform('异度神剑X|汉化最终版|整合版下载Cemu模拟器|WiiU主机模拟器直装版').kind).toEqual('emulator');
  });

  test('分类页平台提示：标题无标记的条目经提示词命中（两站真实标题）', async () => {
    const { detectPlatform } = await import('../../shared/platform-detect.js');
    // 咸鱼单机 /pcdj/mnqzh 真实标题——标签"模拟器版"在标题外，标题无标记
    const t1 = '宝可梦传说：阿尔宙斯|v1.1.1|官方中文|支持手柄|Pokemon Legends: Arceus';
    expect(detectPlatform(t1).kind).toEqual('pc'); // 无提示词 = 标题级识别落空（旧行为）
    expect(detectPlatform(`${t1}|模拟器版`).kind).toEqual('emulator'); // 提示词拼接后命中
    const t2 = '火焰之纹章回声：另一位英雄王/火焰纹章回声：另一位英雄王/Fire Emblem Echoes: Shadows of Valentia';
    expect(detectPlatform(`${t2}|模拟器版`).kind).toEqual('emulator');
    // XDGAME /game/10/ 真实标题——标签"模拟器整合"在标题外
    const t3 = '塞尔达传说：王国之泪/The Legend of Zelda: Tears of the kingdom';
    expect(detectPlatform(`${t3}|模拟器整合`).kind).toEqual('emulator');
    const t4 = '汽车城：驾驶/Motor Town: Behind The Wheel/支持网络联机';
    expect(detectPlatform(`${t4}|模拟器整合`).kind).toEqual('emulator');
    // 提示词不压 PC 守卫：标题自带 steam/pc 段的双平台条目仍走 Steam 管线
    expect(detectPlatform('某游戏|Steam版|官方中文|模拟器整合').kind).toEqual('pc');
    expect(detectPlatform('某游戏|PC|官方中文|模拟器版').kind).toEqual('pc');
  });
});

describe('trimPlatformTokens（EN 段尾平台词剥离——Metacritic slug 推导前）', () => {
  test('尾部平台/模拟器/格式词逐个剥离', async () => {
    const { trimPlatformTokens } = await import('../../shared/platform-detect.js');
    expect(trimPlatformTokens('Elden Ring Switch')).toEqual('Elden Ring');
    expect(trimPlatformTokens('The Legend of Zelda TotK NSP')).toEqual('The Legend of Zelda TotK');
    expect(trimPlatformTokens('Mario Kart 8 Deluxe Yuzu')).toEqual('Mario Kart 8 Deluxe');
    expect(trimPlatformTokens('Hollow Knight Xbox')).toEqual('Hollow Knight');
  });

  test('无平台词不变；全剥光保底返回原文', async () => {
    const { trimPlatformTokens } = await import('../../shared/platform-detect.js');
    // 词拼接会丢标点（slug 推导侧自行剥标点，语义等价——冒号有无不改变 slug）
    expect(trimPlatformTokens('The Legend of Zelda: Tears of the Kingdom')).toEqual(
      'The Legend of Zelda Tears of the Kingdom'
    );
    expect(trimPlatformTokens('NSP')).toEqual('NSP');
    expect(trimPlatformTokens('')).toEqual('');
  });
});

describe('extractEnNameSegment（v14.19.0：最长英文段——版本号段不遮蔽真实英文名）', () => {
  test('咸鱼单机真实标题形态：v1.1.1 段跳过，取英文名段', async () => {
    const { extractEnNameSegment } = await import('../../shared/platform-detect.js');
    expect(extractEnNameSegment('宝可梦传说 阿尔宙斯|v1.1.1|官方中文|支持手柄|Pokemon Legends: Arceus')).toEqual(
      'Pokemon Legends: Arceus'
    );
    expect(
      extractEnNameSegment('异度之刃3|官方中文|模拟器整合版|v2.2.0|全DLC|Xenoblade Chronicles 3|异度神剑3')
    ).toEqual('Xenoblade Chronicles 3');
    expect(extractEnNameSegment('恸哭奇机|整合模拟器版|V1.0.4+全DLC|官方中文|CRYMACHINA')).toEqual('CRYMACHINA');
  });
  test('无英文段返回空串', async () => {
    const { extractEnNameSegment } = await import('../../shared/platform-detect.js');
    expect(extractEnNameSegment('只狼：影逝二度|官方中文')).toEqual('');
  });
});

// ============ v14.21.0：商店页回退行块制 + 行语义分级 + 倒挂指纹自愈 ============
// 现行结构（2026-11 实测快照）：桌面区块无"全部评测"行，仅"最近评测"+"您语言"
// 两行；responsive 区块"所有评测"无 tooltip 且实为"您语言"镜像（必须排除）。
const CURRENT_STRUCTURE_PAGE =
  '<html><div id="userReviews" class="user_reviews">' +
  '<a class="user_reviews_summary_row" href="#app_reviews_hash" data-tooltip-html="过去 30 天内的 21,141 篇用户评测中有 69% 为好评。">' +
  '<div class="subtitle column">最近评测：</div><div class="summary column">' +
  '<span class="game_review_summary mixed">褒贬不一</span>' +
  '<span class="responsive_hidden"> (21,141) </span>' +
  '<span class="nonresponsive_hidden responsive_reviewdesc"> - 过去 30 天内的 21,141 篇用户评测中有 69% 为好评。 </span>' +
  '</div></a>' +
  '<a class="user_reviews_summary_row" href="#app_reviews_hash" data-tooltip-html="您语言的 208,065 篇用户评测中有 78% 为好评。" itemprop="aggregateRating" itemscope itemtype="http://schema.org/AggregateRating">' +
  '<div class="subtitle column all"> 简体中文评测： </div><div class="summary column">' +
  '<span class="game_review_summary positive" itemprop="description">多半好评</span>' +
  '<span class="responsive_hidden"> (208,065) </span></div></a>' +
  '<a id="appReviewsAll_responsive" class="user_reviews_summary_row" href="#app_reviews_hash">' +
  '<div class="subtitle column all">所有评测：</div><div class="summary column">' +
  '<span class="responsive_reviewdesc_short"><span class="desc_short">简体中文评测</span>' +
  '<span class="game_review_summary positive">多半好评</span> (208,065 篇中的 78%)</span></div></a>' +
  '<a id="appReviewsRecent_responsive" class="user_reviews_summary_row" href="#app_reviews_hash" data-tooltip-html="过去 30 天内的 21,141 篇用户评测中有 69% 为好评。">' +
  '<div class="subtitle column">最近评测：</div><div class="summary column">' +
  '<span class="responsive_reviewdesc_short"><span class="desc_short">最近：</span>' +
  '<span class="game_review_summary mixed">褒贬不一</span> (21,141 篇中的 69%)</span></div></a>' +
  '</div></html>';

describe('fetchReviewSummary 商店页回退·现行结构（v14.21.0 行语义分级）', () => {
  /** @param {Record<string, string>} routes */
  function installPages(routes) {
    return installFetchMock(async (url) => {
      const u = decodeURIComponent(String(url));
      for (const [frag, body] of Object.entries(routes)) {
        if (u.includes(frag)) {
          return { ok: true, status: 200, redirected: false, url: u, json: async () => ({}), text: async () => body };
        }
      }
      return { ok: false, status: 404, redirected: false, url: u, json: async () => ({}), text: async () => '' };
    });
  }

  test('现行结构（无全部评测行）：总体行取"您语言"代位，desc 取该行 span', async () => {
    const reviews = await import('../../background/steam/api-reviews.js');
    const restore = installPages({ '/app/900011/': CURRENT_STRUCTURE_PAGE });
    try {
      const s = await reviews.fetchReviewSummary('900011');
      // 旧实现此处取 parsed[0]（最近 30 天行）→ total 21141 < cn 208065 倒挂
      expect(s && s.total).toEqual(208065);
      expect(s && s.positive).toEqual(162291); // round(208065*0.78)
      expect(s && s.desc).toEqual('多半好评'); // 行内 span（非最近行的"褒贬不一"）
      expect(s && s.score).toEqual(8); // 78% → >=70 档
      expect(s && s.recent && s.recent.total).toEqual(21141);
      expect(s && s.recent && s.recent.rate).toEqual(69);
      // cn 摘要：您语言行（desc 接入行内官方文案，此前恒 null）
      expect(s && s.cn && s.cn.total).toEqual(208065);
      expect(s && s.cn && s.cn.positiveRate).toEqual(78);
      expect(s && s.cn && s.cn.desc).toEqual('多半好评');
    } finally {
      restore();
    }
  });

  test('真·全时段行在场时优先于您语言行（Steam 恢复该行即原样走）', async () => {
    const reviews = await import('../../background/steam/api-reviews.js');
    const restore = installPages({ '/app/900012/': FULL_REVIEW_PAGE });
    try {
      const s = await reviews.fetchReviewSummary('900012');
      expect(s && s.total).toEqual(128);
      expect(s && s.positive).toEqual(111);
      expect(s && s.desc).toEqual('特别好评');
    } finally {
      restore();
    }
  });

  test('只有最近一行（无您语言行）→ 最近行保底，desc 为最近行 span', async () => {
    const recentOnly =
      '<html><a class="user_reviews_summary_row" href="#app_reviews_hash" data-tooltip-html="过去 30 天内的 500 篇用户评测中有 80% 为好评。">' +
      '<div class="summary column"><span class="game_review_summary positive">特别好评</span></div></a></html>';
    const reviews = await import('../../background/steam/api-reviews.js');
    const restore = installPages({ '/app/900013/': recentOnly });
    try {
      const s = await reviews.fetchReviewSummary('900013');
      expect(s && s.total).toEqual(500);
      expect(s && s.positive).toEqual(400);
      expect(s && s.desc).toEqual('特别好评');
      expect(s && s.recent && s.recent.rate).toEqual(80);
    } finally {
      restore();
    }
  });
});

describe('hasInvertedReviewCounts（v14.21.0 倒挂污染指纹）', () => {
  test('简体中文数 > 总数 → 污染（旧回退把最近行当全时段写入）', async () => {
    const reviews = await import('../../background/steam/api-reviews.js');
    expect(reviews.hasInvertedReviewCounts({ totalReviews: 21141, cnTotalReviews: 208065 })).toBe(true);
    expect(reviews.hasInvertedReviewCounts({ totalReviews: 208065, cnTotalReviews: 208065 })).toBe(false);
    expect(reviews.hasInvertedReviewCounts({ totalReviews: 500000, cnTotalReviews: 208065 })).toBe(false);
  });

  test('字段缺失/异型安全', async () => {
    const reviews = await import('../../background/steam/api-reviews.js');
    expect(reviews.hasInvertedReviewCounts(null)).toBe(false);
    expect(reviews.hasInvertedReviewCounts({})).toBe(false);
    expect(reviews.hasInvertedReviewCounts({ totalReviews: null, cnTotalReviews: 100 })).toBe(false);
    expect(reviews.hasInvertedReviewCounts({ totalReviews: '100', cnTotalReviews: '50' })).toBe(false);
    expect(reviews.hasInvertedReviewCounts('garbage')).toBe(false);
  });
});

// ============ v14.31.0：双管线一致性（列表/详情防脱节门禁） ============
// 用户指令：列表页与详情页设计/功能统一、资源共享复用，并加规则防脱节。
// 本组锁三件单源事实——任一被绕过即红：
// ①置信度字段装配单源（attachMatchConfidence）：两管线同输入同输出，
//   conflictReason 强制降级语义单点实现；
// ②MC 分级色单源（__GR_PATTERNS__.mcColorFor）：列表 gr-mc-badge 与详情
//   MC 视图同一把尺（两处字面量副本退场）；
// ③故障三态结构化（errorType）：详情 SEARCH_STEAM 响应与列表 networkFailed
//   哨兵同名同义（network=失败未知 / notfound=确认无值）。
// 有意差异登记（不算脱节）：MC 视图不显示「新游/未发售」标签（数据源为
// MC 页面非 Steam releaseDate，语义属 Steam 条目域）；列表 matchConflict
// 检测（claimOrDetectMatch）仅列表接线（详情无 pageUrl 冲突检测路径）。
describe('双管线一致性门禁（v14.31.0 列表/详情防脱节）', () => {
  test('①attachMatchConfidence：confirmed 输出五字段齐全（两管线同函数装配）', async () => {
    const { attachMatchConfidence } = await import('../../background/steam/match-confidence.js');
    const a = attachMatchConfidence(
      { name: 'Elden Ring', releaseDate: '2022-02-25' },
      { gameName: '艾尔登法环|Elden Ring', source: 'storesearch' }
    );
    expect(a.matchConfidence).toEqual('confirmed');
    expect(a.matchName).toEqual('Elden Ring');
    expect(a.matchSource).toEqual('Steam 商店搜索');
    expect(a.matchPlatform).toEqual('PC');
    expect(typeof a.matchNote).toEqual('string');
    expect(a.matchConflict).toBeUndefined(); // 无冲突时不得携带该标记
  });

  test('①attachMatchConfidence：conflictReason 强制 suspected + matchConflict（列表 v14.29.0 语义单点实现）', async () => {
    const { attachMatchConfidence } = await import('../../background/steam/match-confidence.js');
    const a = attachMatchConfidence(
      { name: 'Elden Ring' },
      { gameName: '艾尔登法环|Elden Ring', source: 'storesearch', conflictReason: '同站点另一页面已命中同一游戏' }
    );
    expect(a.matchConfidence).toEqual('suspected');
    expect(a.matchConflict).toBe(true);
    expect(a.matchNote).toEqual('同站点另一页面已命中同一游戏');
    // 平台不一致也强制推测（non-pc 输入）
    const b = attachMatchConfidence(
      { name: '某游戏' },
      { gameName: '某游戏|Switch', platform: 'non-pc', source: 'storesearch' }
    );
    expect(b.matchConfidence).toEqual('suspected');
  });

  test('①attachMatchConfidence：纠正来源强制 confirmed（v14.28.13 P1-2 经共享函数不回归）', async () => {
    const { attachMatchConfidence } = await import('../../background/steam/match-confidence.js');
    const a = attachMatchConfidence({ name: '某个完全不相关的名字' }, { gameName: '页面标题', source: 'correction' });
    expect(a.matchConfidence).toEqual('confirmed');
  });

  test('②mcColorFor：与旧色带字面量等价（≥75 绿/50-74 黄/<50 红/NaN 灰）+ 源码无双副本', async () => {
    const { attachMatchConfidence } = await import('../../background/steam/match-confidence.js'); // 保证模块图已装
    expect(typeof attachMatchConfidence).toEqual('function');
    await import('../../shared/patterns.js');
    const f = globalThis.__GR_PATTERNS__.mcColorFor;
    expect(typeof f).toEqual('function');
    expect(f(96)).toEqual('#66cc33');
    expect(f(75)).toEqual('#66cc33');
    expect(f(74)).toEqual('#ffcc33');
    expect(f(50)).toEqual('#ffcc33');
    expect(f(49)).toEqual('#ff4444');
    expect(f('x')).toEqual('#555');
    // 防新副本：两消费方源码不得再持 MC 色值字面量（单源纪律）
    const fs = await import('node:fs');
    const workingSrc = fs.readFileSync(new URL('../../content/list/badges/working.js', import.meta.url), 'utf8');
    const detailSrc = fs.readFileSync(new URL('../../content/detail/render/sidebar-html.js', import.meta.url), 'utf8');
    expect(workingSrc.includes('mcColorFor')).toBe(true);
    expect(workingSrc.includes('#66cc33')).toBe(false);
    expect(detailSrc.includes('mcColorFor')).toBe(true);
    expect(detailSrc.includes('#66cc33')).toBe(false);
    // 单源定义处恰好一份（patterns.js）
    const patternsSrc = fs.readFileSync(new URL('../../shared/patterns.js', import.meta.url), 'utf8');
    expect(patternsSrc.split('#66cc33').length - 1).toEqual(1);
  });

  test('③errorType 三态：详情 SEARCH_STEAM 未命中结构化（network/notfound 与列表哨兵同名同义）+ 源码守卫', async () => {
    const fs = await import('node:fs');
    const handlerSrc = fs.readFileSync(new URL('../../background/handlers/steam.js', import.meta.url), 'utf8');
    expect(handlerSrc.includes("errorType = 'network'")).toBe(true);
    expect(handlerSrc.includes("errorType = 'notfound'")).toBe(true);
    expect(handlerSrc.includes('errorType')).toBe(true); // 响应下发
    const sidebarSrc = fs.readFileSync(new URL('../../content/detail/sidebar.js', import.meta.url), 'utf8');
    // 内容侧优先消费结构化字段（正则保留兼容旧响应）
    expect(sidebarSrc.includes("missErrorType === 'network'")).toBe(true);
    expect(sidebarSrc.includes('/steam-api-unreachable|circuit/i')).toBe(true);
  });

  // ④steamMissing 统一构造单源（v14.43.0，用户需求：非 Steam 发售的 PC 游戏）：
  // 详情管线 notfound→MC 兜底与列表管线负缓存 meta 直返共用 steamMissingResult
  // （铁律 18：共享语义先入单源再接两侧）——任一侧绕过单源即红。
  // MC 兜底只在详情 miss 单次发生（预算纪律）；列表零 MC 请求（消费 meta）。
  // 有意差异登记（第三项）：MC 兜底抓取仅详情管线接线（列表消费持久化 meta）。
  test('④steamMissingResult：两管线同构造器（appId null/标签/steamMissing 三字段单源）+ 双侧接线源码守卫', async () => {
    const { steamMissingResult, STEAM_MISSING_TAG } = await import('../../background/steam/orchestrator-shared.js');
    const r = steamMissingResult('某游戏', {
      mcScore: 74,
      mcName: 'Some Game',
      userScore: 8.7,
      criticCount: 12,
      genres: ['JRPG'],
      platforms: ['PlayStation'],
      releaseDate: '2000-06-13',
      publishers: ['SCEA'],
      description: 'x'
    });
    expect(r.steamMissing).toEqual(true);
    expect(r.appId).toEqual(null);
    expect(r.platformTag).toEqual(STEAM_MISSING_TAG);
    expect(r.platformTag).toEqual('Steam 未发售'); // 徽章文案冻结（列表/详情同显）
    expect(r.mcScore).toEqual(74);
    // v14.42.5（用户指令②③）：MC 详情字段全量透出（详情全新 MC 卡数据源）+
    // 双失败 attempted 形态不产生 steamMissing（单源构造仅由有分 meta 调用）
    expect(r.mcUserScore).toEqual(8.7);
    expect(r.mcCriticCount).toEqual(12);
    expect(r.mcGenres).toEqual(['JRPG']);
    expect(r.mcReleaseDate).toEqual('2000-06-13');
    expect(r.mcDescription).toEqual('x');
    // 双侧接线源码守卫：detail 负缓存兜底 + 负缓存直返；list wave-2 miss 直返
    const fs = await import('node:fs');
    const detailSrc = fs.readFileSync(
      new URL('../../background/steam/orchestrator-detail.js', import.meta.url),
      'utf8'
    );
    const listSrc = fs.readFileSync(new URL('../../background/steam/orchestrator-list.js', import.meta.url), 'utf8');
    expect(detailSrc.includes('steamMissingResult')).toBe(true);
    expect(listSrc.includes('steamMissingResult')).toBe(true);
    expect(detailSrc.includes('trySteamMissingMc')).toBe(true); // 详情侧 MC 兜底唯一写入点（recordNotFoundMeta）
    expect(detailSrc.includes('recordNotFoundMeta')).toBe(true);
    expect(listSrc.includes('getNotFoundMeta')).toBe(true); // 列表侧消费 meta（零 MC 新请求——steamMissing 路径）
  });
});

// v14.43.1（F4）：站点归属判定单源——此前 7 处 `host.includes(domain)` 子串匹配
// （仿冒域 `notxdgame.com` / `store.steampowered.com.evil.tld` 同样命中追踪开关、
// Steam 页功能、适配器选择、布局兜底与下载网址缓存归属）+ 1 处正确的内联严格式。
// 规则 domains 自 v10.5.0 强制为裸主机名，正确语义 = 相等或子域、标签边界严格。
const siteHost = await import('../../shared/site-host.js');

describe('站点归属单源 shared/site-host（v14.43.1：相等或子域、标签边界严格）', () => {
  const { hostMatchesSite, hostMatchesAny } = siteHost;

  test('相等 / 子域命中；父域 / 仿冒域 / 无标签边界不命中', () => {
    expect(hostMatchesSite('xdgame.com', 'xdgame.com')).toBe(true);
    expect(hostMatchesSite('www.xdgame.com', 'xdgame.com')).toBe(true);
    expect(hostMatchesSite('a.b.xdgame.com', 'xdgame.com')).toBe(true);
    expect(hostMatchesSite('xdgame.com', 'www.xdgame.com')).toBe(false); // 父域不匹配子域规则
    expect(hostMatchesSite('notxdgame.com', 'xdgame.com')).toBe(false); // 前缀仿冒
    expect(hostMatchesSite('xdgame.com.evil.tld', 'xdgame.com')).toBe(false); // 后缀仿冒
    expect(hostMatchesSite('xdgame.com.evil.tld', 'evil.tld')).toBe(true); // 归属仿冒者自身的注册域——如实
    expect(hostMatchesSite('store.steampowered.com.evil.tld', 'store.steampowered.com')).toBe(false);
    expect(hostMatchesSite('evilsteam250.com', 'steam250.com')).toBe(false); // 旧 endsWith 无标签边界
    expect(hostMatchesSite('club.steam250.com', 'steam250.com')).toBe(true);
    expect(hostMatchesSite('xdgame.com.cn', 'xdgame.com')).toBe(false); // 多一级后缀不算同一站点
    expect(hostMatchesSite('localhost', 'localhost')).toBe(true);
  });

  test('大小写与末尾点归一；空值/异型一律 false（空域名串不得命中一切主机）', () => {
    expect(hostMatchesSite('WWW.XDGAME.com.', 'xdgame.com')).toBe(true);
    expect(hostMatchesSite('', 'xdgame.com')).toBe(false);
    expect(hostMatchesSite('xdgame.com', '')).toBe(false);
    expect(hostMatchesSite('xdgame.com', null)).toBe(false);
    expect(hostMatchesSite(undefined, 'xdgame.com')).toBe(false);
    expect(hostMatchesSite('a.com', 123)).toBe(false);
  });

  test('hostMatchesAny：任一命中；非数组/空数组 false（"全追踪"语义由调用方决定）', () => {
    expect(hostMatchesAny('www.xdgame.com', ['gamersky.com', 'xdgame.com'])).toBe(true);
    expect(hostMatchesAny('www.xdgame.com', ['gamersky.com'])).toBe(false);
    expect(hostMatchesAny('www.xdgame.com', [])).toBe(false);
    expect(hostMatchesAny('www.xdgame.com', [''])).toBe(false);
    expect(hostMatchesAny('www.xdgame.com', null)).toBe(false);
    expect(hostMatchesAny('www.xdgame.com', 'xdgame.com')).toBe(false);
  });

  test('消费点接线：7 个判定点均走单源，生产面不再有子串主机匹配；tracker 内联式同式', async () => {
    const fs = await import('node:fs');
    const ROOT = new URL('../../', import.meta.url);
    /** @param {string} rel */
    const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
    for (const f of [
      'content/core/page-init.js',
      'content/adapters/builder.js',
      'content/list/list-page.js',
      'content/detail/sidebar.js',
      'content/list/xdgrid-layout.js',
      'background/handlers/download-sites.js',
      'background/sites/search.js'
    ]) {
      expect(read(f), f).toContain('shared/site-host.js');
    }
    expect(read('content/core/page-init.js')).not.toContain("domain.endsWith('steam250.com')");
    /** @param {string} dir @param {string[]} [out] */
    const walk = (dir, out = []) => {
      for (const ent of fs.readdirSync(new URL(dir, ROOT), { withFileTypes: true })) {
        const rel = dir + '/' + ent.name;
        if (ent.isDirectory()) walk(rel, out);
        else if (ent.name.endsWith('.js')) out.push(rel);
      }
      return out;
    };
    // 有意差异登记：storage/history.js 的 inferSiteFromDomain 以部分域名标签做
    // 历史分组展示（宽松匹配覆盖多后缀镜像域），不是功能归属判定——不参与开关/缓存归属
    const offenders = [...walk('content'), ...walk('background')]
      .filter((f) => f !== 'background/storage/history.js')
      .filter((f) => /\b(?:domain|host|hostname)\.includes\(\w+\)/.test(read(f)));
    expect(offenders).toEqual([]);
    // 经典脚本内联式（tracker 的 disabledSites 判断）与单源同式——双向钉死
    expect(read('content/tracker.js')).toContain("host === d || host.endsWith('.' + d)");
  });
});
