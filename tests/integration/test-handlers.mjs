import { test, expect, describe, beforeAll, afterAll, beforeEach } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：消息处理链路集成 / Message Handler Integration Tests
 *
 * v6.2.0：覆盖此前完全裸奔的接线层——handlers.js + handlers/ 子模块的真实
 * 消息链路（mock chrome.storage + fetch 驱动 handleMessage）。内容脚本模拟
 * 用 preset 假后台恰好绕过这条真实管线；契约测试只验消息形状不验行为。
 * Covers the message pipeline: handleMessage → domain handlers → storage
 * writes (name-index / registry / wrong-reports / download-urls / cache).
 *
 * 注意：fetch mock 按 describe 作用域安装/卸载（顶层多 mock 后装覆盖前者）；
 * 名称索引删除断言依赖 v6.2.0 修复（deleteNameIndexEntry 对称删除清理名变体）。
 */

import { createStorageMock, installChromeStorageMock } from '../helpers/storage-mock.mjs';
import { createFetchMock, installFetchMock } from '../helpers/fetch-mock.mjs';
import { resetAppDetailsDedupForTest } from '../../background/steam/api-details.js'; // 去重表（10s TTL）跨用例残留会造成出站断言假绿
import { resetDomainStatus } from '../../background/core/api-monitor.js'; // 分域熔断跨用例残留会让公告请求短路面不发（出站断言假红）

const storage = createStorageMock();
installChromeStorageMock(storage);

// handlers.js 与其静态依赖无 ?t= 导入（同实例，handler 写入的状态可验证落点）
// v10.0.0：改相对路径动态导入——绝对 URL（路径含空格被编码 %20）会让后台
// 模块脱离 vite 转换管线原生加载，V8 覆盖率键不匹配（handlers.js 被误报
// 15%）；相对导入经 vite 解析（decoded fs 路径），实例共享语义不变
const handlers = await import('../../background/handlers.js');
const { handleMessage } = handlers;
const cacheMod = await import('../../background/storage/steam-cache.js');
const nameIdx = await import('../../background/storage/name-index.js');
const regMod = await import('../../background/storage/registry.js');
const wrongMod = await import('../../background/storage/wrong-reports.js');
const urlMod = await import('../../background/storage/download-urls.js');
const urlIdx = await import('../../background/storage/url-index.js');
const appStatsMod = await import('../../background/storage/app-stats.js');

// ============ 1. SEARCH_STEAM 完整链路 ============
describe('SEARCH_STEAM 完整链路', () => {
  let fetchMock, restoreFetch;
  beforeAll(() => {
    fetchMock = createFetchMock({
      '/api/storesearch': { items: [{ id: 1245620, name: '艾尔登法环', type: 'app' }] },
      '/api/appdetails': {
        1245620: {
          success: true,
          data: {
            steam_appid: 1245620,
            name: '艾尔登法环',
            type: 'game',
            genres: [{ id: 1, description: 'RPG' }],
            supported_languages: '<strong>简体中文</strong><br>界面、完全音频、字幕'
          }
        }
      },
      '/appreviews': {
        success: 1,
        query_summary: {
          total_reviews: 1000,
          total_positive: 900,
          total_negative: 100,
          review_score: 9,
          review_score_desc: '特别好评'
        },
        reviews: []
      },
      '/api/ISteamNews': { appnews: { newsitems: [{ date: 1754900000 }] } }
    });
    restoreFetch = installFetchMock(fetchMock);
  });
  afterAll(() => {
    if (restoreFetch) restoreFetch();
  });

  test('搜索链路返回 appId 与好评率', async () => {
    const resp = await handleMessage({ action: 'SEARCH_STEAM', gameName: '艾尔登法环' });
    expect(resp.data && String(resp.data.appId)).toEqual('1245620');
    expect(resp.data && resp.data.positiveRate).toEqual(90);
  });
  test('搜索链路写入 Steam 缓存（rating 模块）', async () => {
    const entry = await cacheMod.getSteamCacheEntry('1245620');
    expect(!!entry && !!entry.modules.rating && entry.modules.rating.data.positiveRate === 90).toEqual(true);
  });
  test('搜索链路写入名称索引', async () => {
    expect(await nameIdx.lookupAppIdByName('艾尔登法环')).toEqual(1245620);
  });
  test('搜索链路写入注册表', async () => {
    const reg = await regMod.getGameRegistryEntry('1245620');
    expect(!!reg && reg.cnName === '艾尔登法环').toEqual(true);
  });
  test('二次搜索缓存命中（无新增 storesearch 请求）', async () => {
    const before = fetchMock._calls.filter((u) => u.includes('/api/storesearch')).length;
    const resp = await handleMessage({ action: 'SEARCH_STEAM', gameName: '艾尔登法环' });
    const after = fetchMock._calls.filter((u) => u.includes('/api/storesearch')).length;
    expect(after === before).toEqual(true);
    expect(resp.data && String(resp.data.appId)).toEqual('1245620');
  });
  test('搜索链路仅发中文搜索（v6.2.1 english 冗余移除，每游戏省 1 请求）', () => {
    const storesearchCalls = fetchMock._calls.filter((u) => u.includes('/api/storesearch'));
    expect(storesearchCalls.length).toEqual(1);
    expect(storesearchCalls[0].includes('l=schinese')).toEqual(true);
  });
});

// ============ 2. SEARCH_STEAM 无结果 → 负缓存 ============
describe('SEARCH_STEAM 无结果', () => {
  let fetchMock, restoreFetch;
  beforeAll(() => {
    fetchMock = createFetchMock({
      '/api/storesearch': { items: [] },
      '/api/appdetails': {},
      '/appreviews': {},
      '/api/ISteamNews': {}
    });
    restoreFetch = installFetchMock(fetchMock);
  });
  afterAll(() => {
    if (restoreFetch) restoreFetch();
  });

  test('无结果返回 null', async () => {
    const resp = await handleMessage({ action: 'SEARCH_STEAM', gameName: '不存在的游戏XYZ' });
    expect(resp.data).toEqual(null);
  });
  test('负缓存生效：立即重检索不再发起 storesearch', async () => {
    const before = fetchMock._calls.filter((u) => u.includes('/api/storesearch')).length;
    const resp = await handleMessage({ action: 'SEARCH_STEAM', gameName: '不存在的游戏XYZ' });
    const after = fetchMock._calls.filter((u) => u.includes('/api/storesearch')).length;
    expect(after === before).toEqual(true);
    expect(resp.data).toEqual(null);
  });
});

// ============ 2b. SEARCH_STEAM platformHint（v14.42.0 详情页平台标注） ============
// 标题不含平台段的专列页条目（XDGAME 详情"刺猬索尼克2006/Sonic the Hedgehog
// 2006"，标注在标题旁徽章）——hint 拼接后经 phaseDetailPlatform 预检直达
// platformOnly 终态，零 Steam 检索（此前纯标题判 pc 走检索必错配）。
// v14.42.0: SEARCH_STEAM platformHint routes title-blind special-list items
// through the platform pre-check to a zero-network terminal state.
describe('SEARCH_STEAM platformHint 平台预检（v14.42.0）', () => {
  let fetchMock, restoreFetch;
  beforeAll(() => {
    fetchMock = createFetchMock({});
    restoreFetch = installFetchMock(fetchMock);
  });
  afterAll(() => {
    if (restoreFetch) restoreFetch();
  });

  test('主机 hint：platformOnly 终态，零 Steam 出站请求', async () => {
    storage._reset();
    const resp = await handleMessage({
      action: 'SEARCH_STEAM',
      gameName: '刺猬索尼克2006/Sonic the Hedgehog 2006',
      platformHint: 'Xbox移植'
    });
    expect(resp.data && resp.data.platformOnly).toEqual(true);
    // v14.43.1（用户裁决 2026-11-24）：徽章文案 = 具体机型（"Xbox移植" → Xbox），
    // 大类经 platformKind 透出
    expect(resp.data && resp.data.platformTag).toEqual('Xbox');
    expect(resp.data && resp.data.platformKind).toEqual('console');
    expect(resp.data && resp.data.appId).toEqual(null);
    expect(fetchMock._calls.filter((u) => u.includes('storesearch')).length).toEqual(0);
  });

  test('无 hint 的纯 PC 标题走常规检索（hint 缺省不回归）', async () => {
    storage._reset();
    // PC 标题无 hint → 不短路（fetchMock 空响应 → 落到检索失败路径也行，
    // 关键断言：storesearch 被发起 = 未被平台预检拦截）
    await handleMessage({ action: 'SEARCH_STEAM', gameName: '完全普通的PC游戏名XYZ' }).catch(() => {});
    expect(fetchMock._calls.some((u) => u.includes('storesearch'))).toEqual(true);
  });
});

// ============ 2c. steamMissing MC 兜底（v14.43.0，用户需求：游戏三分类） ============
// 非 Steam 发售的 PC 游戏：详情管线确认无值（负缓存写入）→ 单次 Metacritic
// 兜底 → steamMissing 结果（MC 分 + "Steam 未发售"标签）；元数据落负缓存，
// 二次访问（含列表管线）零请求直返——铁律 18 双管线同源。
// v14.43.0: steamMissing regression — detail-side MC fallback after a
// confirmed miss, then zero-request serving for both pipelines.
describe('SEARCH_STEAM steamMissing MC 兜底（v14.43.0）', () => {
  let fetchMock, restoreFetch;
  beforeAll(() => {
    fetchMock = createFetchMock({
      '/api/storesearch': { items: [] },
      '/api/appdetails': {},
      '/appreviews': {},
      '/api/ISteamNews': {},
      '/game/the-legend-of-dragoon/critic-reviews/':
        '<html><body><div class="review-card-content"><div title="Metascore 100 out of 100">100</div><a class="c-siteReviewSource">Daily Radar</a><div data-testid="review-quote-text">This one has it all -- an innovative combat interface.</div></div><div class="review-card-content"><div title="Metascore 97 out of 100">97</div><a class="c-siteReviewSource">GameSpot</a><div data-testid="review-quote-text">Truly legendary RPG.</div></div></body></html>',
      '/game/the-legend-of-dragoon/':
        '<html><body><script type="application/ld+json">{"@type":"VideoGame","name":"The Legend of Dragoon","datePublished":"2000-06-13","genre":"JRPG","gamePlatform":["PlayStation","PlayStation 5"],"publisher":[{"@type":"Organization","name":"SCEA"}],"description":"A peaceful beginning.","aggregateRating":{"ratingValue":74,"reviewCount":12}}</script><div aria-label="User score 8.7 out of 10"><span>8.7</span></div></body></html>'
    });
    restoreFetch = installFetchMock(fetchMock);
  });
  afterAll(() => {
    if (restoreFetch) restoreFetch();
  });

  test('确认无值 + MC 命中 → steamMissing 结果（appId null + MC 分 + 标签）', async () => {
    storage._reset();
    const resp = await handleMessage({
      action: 'SEARCH_STEAM',
      gameName: '龙骑士传说/The Legend of Dragoon',
      rawTitle: '龙骑士传说/The Legend of Dragoon - 某下载站'
    });
    expect(resp.data && resp.data.steamMissing).toEqual(true);
    expect(resp.data && resp.data.appId).toEqual(null);
    expect(resp.data && resp.data.mcScore).toEqual(74);
    expect(resp.data && resp.data.mcUserScore).toEqual(8.7); // 用户分（议题①双分）
    expect(resp.data && resp.data.mcCriticCount).toEqual(12);
    expect(resp.data && resp.data.mcReleaseDate).toEqual('2000-06-13');
    expect(resp.data && resp.data.mcReviews.length).toEqual(2); // 评论原文（详情一次请求）
    expect(resp.data && resp.data.mcReviews[0].score).toEqual(100);
    expect(resp.data && resp.data.platformTag).toEqual('Steam 未发售');
    expect(fetchMock._calls.some((u) => u.includes('storesearch'))).toEqual(true);
    expect(fetchMock._calls.some((u) => u.includes('/game/the-legend-of-dragoon/'))).toEqual(true);
  });

  test('Steam+MC 双失败：notfound 如实反馈（不凑数，议题③）', async () => {
    storage._reset();
    const resp = await handleMessage({
      action: 'SEARCH_STEAM',
      gameName: '双失败游戏/The Both Missed Game',
      rawTitle: '双失败游戏/The Both Missed Game - 某下载站'
    });
    expect(resp.data).toEqual(null);
    expect(String(resp.reason || '')).toContain('Steam 与 Metacritic 均无收录记录');
  });

  test('负缓存 meta 直返（二次访问零 storesearch/零 MC 请求）', async () => {
    const before = fetchMock._calls.length;
    const resp = await handleMessage({ action: 'SEARCH_STEAM', gameName: '龙骑士传说/The Legend of Dragoon' });
    expect(resp.data && resp.data.steamMissing).toEqual(true);
    expect(resp.data && resp.data.mcScore).toEqual(74);
    expect(fetchMock._calls.length).toEqual(before); // 零新增出站
  });
});

// ============ 3. REPORT_WRONG_APPID（纠错接线） ============
test('报错清除缓存/索引/下载站映射并记录样本', async () => {
  storage._reset();
  await cacheMod.resetSteamCache();
  await cacheMod.setSteamCacheEntry('2001760', {
    appId: '2001760',
    name: '错误游戏',
    positiveRate: 50,
    ratingDesc: 'x'
  });
  await cacheMod.flushSteamCache();
  await nameIdx.recordNameIndex('游戏A', '2001760');
  await nameIdx.flushNameIndex();
  await urlMod.recordDownloadUrl('2001760', 'xdgame', 'XDGame', 'https://www.xdgame.com/2001760.html');

  const resp = await handleMessage({ action: 'REPORT_WRONG_APPID', appId: '2001760', gameName: '游戏A' });
  expect(resp.success).toEqual(true);
  expect(await cacheMod.getSteamCacheEntry('2001760')).toEqual(null);
  expect(await nameIdx.lookupAppIdByName('游戏A')).toEqual(null);
  const store = await urlMod.readDownloadUrlsStore();
  expect(store.sites.xdgame['2001760'] === undefined).toEqual(true);
  // 纠错知识库接线：报错样本（黑名单）被记录（lookup 只返回含 correctAppId 的纠正）
  const mem = await wrongMod.getWrongReportsMemory();
  expect(mem.get('游戏A') && String(mem.get('游戏A').wrongAppId)).toEqual('2001760');
});

// ============ 4. SAVE_MANUAL_MAPPING（手动映射接线） ============
test('手动映射写入三处落点', async () => {
  storage._reset();
  const resp = await handleMessage({ action: 'SAVE_MANUAL_MAPPING', gameName: '游戏B', appId: '730' });
  expect(resp.success).toEqual(true);
  expect(await nameIdx.lookupAppIdByName('游戏B')).toEqual('730');
  const reg = await regMod.getGameRegistryEntry('730');
  expect(!!reg && reg.cnName === '游戏B').toEqual(true);
  const corr = await wrongMod.lookupWrongReportCorrection('游戏B');
  expect(corr && String(corr.correctAppId)).toEqual('730');
});

// ============ 4b. RESET_SETTINGS 响应结构（v9.7.0：UI 重渲染依赖 resp.settings） ============
test('重置设置返回默认设置对象', async () => {
  storage._reset();
  const resp = await handleMessage({ action: 'RESET_SETTINGS' });
  expect(resp.success).toEqual(true);
  expect(resp.settings && typeof resp.settings === 'object' && !!resp.settings.weights).toEqual(true);
});

// ============ 4b1. 推荐功能独立开关（v10.3.0） ============
test('enableRecommendations=false → GET_RECOMMENDATIONS 返回空 results', async () => {
  storage._reset();
  // 保存关闭推荐的设置（走 SAVE_SETTINGS 刷新设置缓存）
  await handleMessage({ action: 'SAVE_SETTINGS', settings: { enableRecommendations: false } });
  const resp = await handleMessage({
    action: 'GET_RECOMMENDATIONS',
    games: [{ name: '游戏A', url: '', appId: null }]
  });
  expect(resp.results).toEqual([]);
  // 恢复开启
  await handleMessage({ action: 'SAVE_SETTINGS', settings: { enableRecommendations: true } });
  const resp2 = await handleMessage({
    action: 'GET_RECOMMENDATIONS',
    games: [{ name: '游戏A', url: '', appId: null }]
  });
  expect(resp2.results.length).toEqual(1);
});

// ============ 4b2. 下载计数 a（v10.1.0：AppID 维度，跨站点聚合） ============
test('v10.2.0：click_download 计数——跨站累计、同站 24h 去重、无 appId 不计', async () => {
  storage._reset();
  await appStatsMod.resetAppStats();
  const dl = (domain) =>
    handleMessage({
      action: 'TRACK_EVENT',
      data: { type: 'click_download', gameName: '游戏A', appId: '730', keywords: [], domain }
    });
  await dl('www.xdgame.com');
  await dl('www.xdgame.com'); // 同站 24h 内重复 → 不计数
  await dl('www.xianyudanji.gg'); // 跨站 → 再计 1
  await dl('www.3dmgame.com'); // 跨站 → 再计 1
  // 无 appId → 不计数
  await handleMessage({
    action: 'TRACK_EVENT',
    data: { type: 'click_download', gameName: '游戏B', keywords: [] }
  });
  const stats = await appStatsMod.getAppStats(['730', '999']);
  expect(stats['730'] && stats['730'].downloads).toEqual(3);
  expect(stats['999']).toEqual(undefined);
});

// ============ 4c. REPORT_WRONG_APPID 清除网址索引绑定（v9.7.0：报错自愈闭环） ============
test('报错后当前页网址索引绑定被清除', async () => {
  storage._reset();
  const WRONG_URL = 'https://www.gamer520.com/999.html';
  await urlIdx.setUrlAppId(WRONG_URL, '275850');
  const resp = await handleMessage(
    { action: 'REPORT_WRONG_APPID', appId: '275850', gameName: '无人深空' },
    { tab: { url: WRONG_URL } }
  );
  expect(resp.success).toEqual(true);
  expect(await urlIdx.getAppIdByUrl(WRONG_URL)).toEqual(null);
});

// ============ 5. TRACK_DOWNLOAD_SITE_VISIT ============
test('访问记录写入下载站桶', async () => {
  storage._reset();
  const resp = await handleMessage({
    action: 'TRACK_DOWNLOAD_SITE_VISIT',
    data: { appId: 123, url: 'https://www.xdgame.com/123.html', domain: 'xdgame.com' }
  });
  expect(resp.success).toEqual(true);
  const store = await urlMod.readDownloadUrlsStore();
  expect(!!store.sites.xdgame && !!store.sites.xdgame['123']).toEqual(true);
});
test('未知站点：b 计数仍记录、URL 缓存不写（v10.1.0 语义）', async () => {
  storage._reset();
  await appStatsMod.resetAppStats();
  const resp = await handleMessage({
    action: 'TRACK_DOWNLOAD_SITE_VISIT',
    data: { appId: 123, url: 'https://evil.example.com/123.html', domain: 'evil.example.com' }
  });
  // v10.1.0：详情页打开计数 b 不依赖站点识别成功——unknown 站点同样计数
  expect(resp.success).toEqual(true);
  expect(resp.statsRecorded).toEqual(true);
  const stats = await appStatsMod.getAppStats([123]);
  expect(stats['123'] && stats['123'].detailViews).toEqual(1);
  // 下载站网址缓存仍不写（未识别站点）
  const store = await urlMod.readDownloadUrlsStore();
  expect(store.sites.evil === undefined || !store.sites.evil).toEqual(true);
});

// ============ 6. 缓存条目删除与清空 ============
test('删除单条缓存（注册表/缓存/下载站/索引联动）', async () => {
  storage._reset();
  await cacheMod.resetSteamCache();
  await cacheMod.setSteamCacheEntry('275850', { appId: '275850', name: '无人深空', positiveRate: 85, ratingDesc: 'x' });
  await cacheMod.flushSteamCache();
  await nameIdx.recordNameIndex('无人深空', '275850');
  await nameIdx.flushNameIndex();
  await regMod.recordGameInRegistry('275850', { cnName: '无人深空', gameName: '无人深空', tags: [] });
  await urlMod.recordDownloadUrl('275850', 'xdgame', 'XDGame', 'https://www.xdgame.com/275850.html');

  const resp = await handleMessage({ action: 'DELETE_GAME_CACHE_ENTRY', appId: '275850' });
  expect(resp.success).toEqual(true);
  expect(await cacheMod.getSteamCacheEntry('275850')).toEqual(null);
  expect(await nameIdx.lookupAppIdByName('无人深空')).toEqual(null);
  const store = await urlMod.readDownloadUrlsStore();
  expect(store.sites.xdgame['275850'] === undefined).toEqual(true);
});
test('清空全部游戏缓存', async () => {
  storage._reset();
  await cacheMod.resetSteamCache();
  await cacheMod.setSteamCacheEntry('1', { appId: '1', name: '游戏', positiveRate: 90, ratingDesc: 'x' });
  await cacheMod.flushSteamCache();
  await nameIdx.recordNameIndex('游戏', '1');
  await nameIdx.flushNameIndex();

  const resp = await handleMessage({ action: 'CLEAR_GAME_CACHE' });
  expect(resp.success).toEqual(true);
  expect(await cacheMod.getSteamCacheEntry('1')).toEqual(null);
  expect(await nameIdx.lookupAppIdByName('游戏')).toEqual(null);
});

// ============ 7. 契约校验接线（违规直接拒绝） ============
test('SEARCH_STEAM 空名被契约拒绝', async () => {
  const resp = await handleMessage({ action: 'SEARCH_STEAM', gameName: '  ' });
  expect(String(resp.error || '').startsWith('invalid-message')).toEqual(true);
});
test('DELETE_GAME_CACHE_ENTRY 非数字 appId 被拒绝', async () => {
  const resp = await handleMessage({ action: 'DELETE_GAME_CACHE_ENTRY', appId: 'abc' });
  expect(String(resp.error || '').startsWith('invalid-message')).toEqual(true);
});
test('未知 action 被契约默认拒绝（v10.5.0 P2-D）', async () => {
  const resp = await handleMessage({ action: 'NO_SUCH_ACTION' });
  expect(String(resp.error || '').startsWith('invalid-message')).toEqual(true);
});

// ============ 7b. v10.5.0 P0-A：sender 来源门（被注入内容脚本不可发特权 action） ============
const CONTENT_SENDER = { url: 'https://www.xdgame.com/1.html', tab: { id: 1 } };
test('内容脚本 sender 发特权 action 被拒（forbidden-sender）', async () => {
  storage._reset();
  const resp = await handleMessage({ action: 'SAVE_SETTINGS', settings: { theme: 'evil' } }, CONTENT_SENDER);
  expect(String(resp.error || '').startsWith('forbidden-sender')).toEqual(true);
  const resp2 = await handleMessage({ action: 'CLEAR_DATA' }, CONTENT_SENDER);
  expect(String(resp2.error || '').startsWith('forbidden-sender')).toEqual(true);
});
test('内容脚本 sender 发白名单 action 正常放行', async () => {
  storage._reset();
  const resp = await handleMessage(
    { action: 'TRACK_EVENT', data: { type: 'view_list', keywords: [] } },
    CONTENT_SENDER
  );
  expect(resp.success).toEqual(true);
});
test('无 sender（扩展页/内部）发特权 action 不受来源门限制', async () => {
  storage._reset();
  const resp = await handleMessage({ action: 'SAVE_SETTINGS', settings: { enableRecommendations: true } });
  expect(String(resp.error || '').startsWith('forbidden-sender')).toEqual(false);
  expect(resp.success).toEqual(true);
});

// ============ v7.0.2：详情页网址索引第一候选 ============
describe('详情页网址索引（URL 第一候选，统一列表页/详情页匹配）', () => {
  const TEST_URL = 'https://www.gamer520.com/109515.html';
  let fetchMock, restoreFetch;

  beforeAll(async () => {
    await urlIdx.resetUrlIndex();
    fetchMock = createFetchMock({
      // storesearch 返回空——若结果仍命中 appId，证明走了 URL 索引而非标题搜索
      '/api/storesearch': { items: [] },
      '/api/appdetails': {
        3764200: {
          success: true,
          data: {
            steam_appid: 3764200,
            name: 'Resident Evil Requiem',
            type: 'game',
            genres: [{ id: 1, description: 'Action' }]
          }
        },
        // v14.28.8：部分刷新用例专用（3764201 的 lastUpdate 24h 模块缓存为冷，
        // 公告出站断言不受前序用例预热影响 = 不依赖执行顺序）
        3764201: {
          success: true,
          data: {
            steam_appid: 3764201,
            name: 'Resident Evil Requiem',
            type: 'game',
            genres: [{ id: 1, description: 'Action' }]
          }
        }
      },
      '/appreviews': {
        success: 1,
        query_summary: { total_reviews: 100, total_positive: 90, total_negative: 10 },
        reviews: []
      },
      '/api/ISteamNews': { appnews: { newsitems: [] } }
    });
    restoreFetch = installFetchMock(fetchMock);
  });
  afterAll(async () => {
    restoreFetch();
    await urlIdx.resetUrlIndex();
  });
  // v14.28.8：appdetails 有 10s 去重表（in-flight + 已完成）——整文件跑时前序用例
  // 已填充，后续"零出站/部分刷新"断言看到的 0 可能是去重造成而非缓存先行。
  // 每例重置，让出站计数只反映本用例的真实行为。
  // The appdetails dedup table (10s TTL) leaks across cases; reset per test so
  // outbound counts reflect cache behaviour, not dedup suppression.
  beforeEach(() => {
    resetAppDetailsDedupForTest();
    // 分域熔断/滑动窗口同样跨用例残留：/api 域连续失败（mock 404）熔断后公告请求
    // 会短路面不发——重置让出站计数只看本用例行为（存储/索引 seed 不受影响）
    resetDomainStatus();
  });

  test('SEARCH_STEAM：网址索引命中 → 直接使用索引 appId（不触发标题搜索）', async () => {
    await urlIdx.setUrlAppId(TEST_URL, 3764200);
    // v14.8 批次 15 注：未命中自动采集（fire-and-forget）的 storesearch 会
    // 从前序用例异步落账——storesearch 计数断言不再可靠（URL 命中优先语义
    // 由 appId 断言与'直取路径网址索引优先'用例共同保障）
    const resp = await handleMessage(
      { action: 'SEARCH_STEAM', gameName: '生化危机9 安魂曲' },
      { tab: { url: TEST_URL } }
    );
    expect(resp.data && String(resp.data.appId)).toEqual('3764200');
  });

  test('GET_STEAM_RATINGS：urls 索引命中 → 缓存直取该 appId', async () => {
    // 预置 3764200 的 rating 缓存（v10.5.3：含好评/差评原始条数——综合评分
    // 徽章数据源，随 wave-1 缓存命中一并返回）
    await cacheMod.setSteamCacheEntry(3764200, {
      appId: 3764200,
      name: 'Resident Evil Requiem',
      englishName: 'Resident Evil Requiem',
      type: 'game',
      positiveRate: 90,
      ratingDesc: '特别好评',
      totalReviews: 100,
      positiveReviews: 90,
      negativeReviews: 10,
      recentPositiveRate: 85,
      recentTotalReviews: 50,
      url: 'https://store.steampowered.com/app/3764200/'
    });
    await cacheMod.flushSteamCache();
    const resp = await handleMessage(
      { action: 'GET_STEAM_RATINGS', names: ['生化危机9 安魂曲'], urls: { '生化危机9 安魂曲': TEST_URL } },
      { tab: { url: 'https://www.gamer520.com/pcplay' } }
    );
    const r = resp.ratings && resp.ratings['生化危机9 安魂曲'];
    expect(r && String(r.appId)).toEqual('3764200');
    // v10.5.3：好评/差评原始条数穿透 wave-1（按 appId 多站共用的缓存字段）
    expect(r && r.positiveReviews).toEqual(90);
    expect(r && r.negativeReviews).toEqual(10);
    expect(resp.pending).toEqual(0);
  });

  test('REFRESH 后：详情页匹配结果写入网址索引（后续列表页可复用）', async () => {
    // 清索引 → 标题搜索路径（mock storesearch 空 → 未找到）
    await urlIdx.resetUrlIndex();
    const resp = await handleMessage(
      { action: 'SEARCH_STEAM', gameName: '不存在的游戏XYZ' },
      { tab: { url: TEST_URL } }
    );
    expect(resp.data).toEqual(null);
    expect(await urlIdx.getAppIdByUrl(TEST_URL)).toEqual(null);
  });

  test('v9.7.0：URL 命中但名称不相关 → 清除错误绑定（报错自愈不被索引固化）', async () => {
    await urlIdx.setUrlAppId(TEST_URL, 3764200);
    // 同语言不相关标题（纯中文标题 vs 纯英文名走跨语言信任分支，语义校验
    // 交由兜底链——见 namesRelated v6.4.17 设计；同语言才能被 namesRelated 拒绝）
    const resp = await handleMessage(
      { action: 'SEARCH_STEAM', gameName: 'Cyberpunk 2077' },
      { tab: { url: TEST_URL } }
    );
    // 名称校验拒绝索引结果 → 标题搜索（mock 空）→ 未找到
    expect(resp.data).toEqual(null);
    // 错误绑定已清除（否则重载页面会再次命中同一错误 appId）
    expect(await urlIdx.getAppIdByUrl(TEST_URL)).toEqual(null);
  });

  // ============ v14.24.0：URL 命中路径缓存先行（用户报告：有缓存也慢） ============
  // 此前 URL 索引命中直接 fetchSteamFullDetailsByAppId 全量拉取（~6 出站请求），
  // 缓存完全被绕过——现完整条目（与 orchestrator tryCacheServed 同口径四重
  // 判定 + 评论回填标记）直接合并返回零出站。
  const completeEntry = (over = {}) => ({
    appId: 3764200,
    name: 'Resident Evil Requiem',
    englishName: 'Resident Evil Requiem',
    type: 'game',
    url: 'https://store.steampowered.com/app/3764200/',
    headerImage: 'https://cdn.akamai.steamstatic.com/steam/apps/3764200/header.jpg',
    positiveRate: 90,
    ratingDesc: '特别好评',
    totalReviews: 100,
    cnReviewsFetchedAt: Date.now(), // 评论回填标记在位 = 可直接服务
    genres: ['Action'],
    userTags: [],
    developers: ['Capcom'],
    chineseSupported: true,
    releaseDate: '2026-02-27',
    description: 'x',
    ...over
  });
  test('v14.24.0：URL 命中 + 完整缓存 → 缓存先行直返（零 appdetails 出站）', async () => {
    await urlIdx.setUrlAppId(TEST_URL, 3764200);
    await cacheMod.setSteamCacheEntry(3764200, completeEntry());
    await cacheMod.flushSteamCache();
    const before = fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length;
    const resp = await handleMessage(
      { action: 'SEARCH_STEAM', gameName: '生化危机9 安魂曲' },
      { tab: { url: TEST_URL } }
    );
    const after = fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length;
    expect(resp.data && String(resp.data.appId)).toEqual('3764200');
    expect(after === before).toEqual(true); // 缓存先行 = 零出站
  });
  test('v14.24.0：旧缓存缺 cnReviewsFetchedAt → 不命中转完整拉取（评论回填自愈）', async () => {
    const { resetAppDetailsDedupForTest } = await import('../../background/steam/api-details.js');
    resetAppDetailsDedupForTest(); // appdetails 去重表（in-flight+10s TTL）跨用例残留会吞掉本用例的出站断言
    await urlIdx.setUrlAppId(TEST_URL, 3764200);
    // 模拟 v14.21.2 前的旧缓存条目（无评论回填标记）
    await cacheMod.setSteamCacheEntry(3764200, completeEntry({ cnReviewsFetchedAt: undefined }));
    await cacheMod.flushSteamCache();
    const before = fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length;
    const resp = await handleMessage(
      { action: 'SEARCH_STEAM', gameName: '生化危机9 安魂曲' },
      { tab: { url: TEST_URL } }
    );
    const after = fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length;
    expect(after > before).toEqual(true); // 缺标记 → 全量拉取一次
    expect(resp.data && !!resp.data.cnReviewsFetchedAt).toEqual(true); // 回写带标记
  });
  test('v14.24.0：GET_STEAM_BY_APPID forceRefresh → 预清缓存 + 全新拉取', async () => {
    const { resetAppDetailsDedupForTest } = await import('../../background/steam/api-details.js');
    resetAppDetailsDedupForTest(); // 同上：去重表残留会吞掉 forceRefresh 的出站断言
    await cacheMod.setSteamCacheEntry(3764200, completeEntry());
    await cacheMod.flushSteamCache();
    // 对照组：不带 forceRefresh → 缓存直返（零 appdetails）
    const c1 = fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length;
    const r1 = await handleMessage({ action: 'GET_STEAM_BY_APPID', appId: 3764200, gameName: '生化危机9 安魂曲' });
    expect(r1.data && String(r1.data.appId)).toEqual('3764200');
    expect(fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length).toEqual(c1);
    // forceRefresh → 缓存删除 + 全新拉取（appdetails 出站发生，写回带标记）
    const r2 = await handleMessage({
      action: 'GET_STEAM_BY_APPID',
      appId: 3764200,
      gameName: '生化危机9 安魂曲',
      forceRefresh: true
    });
    expect(fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length).toBeGreaterThan(c1);
    expect(r2.data && String(r2.data.appId)).toEqual('3764200');
    const entry = await cacheMod.getSteamCacheEntry(3764200);
    expect(!!entry && !!entry.modules.detail.data.cnReviewsFetchedAt).toEqual(true);
  });

  // ============ v14.28.12（B-2 审计 B2-F1/F4/F5）：故障语义三态对齐 ============
  test('B2-F1/F5：评论+好评率获取失败 → reviewsFailed/ratingFailed 透传、cnReviewsFetchedAt 不写（失败不固化 72h，恢复后自动回填）', async () => {
    const { resetAppDetailsDedupForTest } = await import('../../background/steam/api-details.js');
    resetAppDetailsDedupForTest();
    // scoped mock：appreviews/商店页全部未匹配（ok:false）→ fetchReviewSummary
    // 与 fetchChineseReviews 双双失败（network），appdetails/公告正常。
    const failing = createFetchMock({
      '/api/appdetails': {
        3764200: {
          success: true,
          data: {
            steam_appid: 3764200,
            name: 'Resident Evil Requiem',
            type: 'game',
            genres: [{ id: 1, description: 'Action' }]
          }
        }
      },
      '/api/ISteamNews': { appnews: { newsitems: [] } }
    });
    const restoreFailing = installFetchMock(failing);
    let r1;
    try {
      r1 = await handleMessage({
        action: 'GET_STEAM_BY_APPID',
        appId: 3764200,
        gameName: '生化危机9 安魂曲',
        forceRefresh: true
      });
    } finally {
      restoreFailing();
    }
    expect(r1.data && r1.data.reviewsFailed).toEqual(true); // 失败信号透传（≠ 无评论）
    expect(r1.data && r1.data.ratingFailed).toEqual(true); // 好评率失败 ≠ 暂无评测
    expect(r1.data && (r1.data.cnReviewsFetchedAt || 0)).toEqual(0); // **失败不写回填标记**
    // 恢复正常 mock → 再次查询：标记 0 使可服务判定失败 → 部分刷新重取（不再被
    // "确实无评论"顶住 72h）
    const r2 = await handleMessage({ action: 'GET_STEAM_BY_APPID', appId: 3764200, gameName: '生化危机9 安魂曲' });
    expect(r2.data && r2.data.reviewsFailed).toEqual(false);
    expect(r2.data && (r2.data.cnReviewsFetchedAt || 0)).toBeGreaterThan(0);
    expect(r2.data && r2.data.ratingFailed).toEqual(false);
  });

  test('B2-F4：直取链路失败必带 reason（网络异常经 api-details 吞异常归入 no-data 层语义；外层 catch 兜底 fetch-failed）', async () => {
    const restoreBoom = installFetchMock(async () => {
      throw new Error('network down');
    });
    try {
      const r = await handleMessage({ action: 'GET_STEAM_BY_APPID', appId: 42424242 });
      expect(r.data).toEqual(null);
      // fetchSteamAppDetails 内部吞网络异常返回 null（404=空结果 doctrine）→
      // 本层语义为 no-data；外层 catch（写缓存/注册表等抛错）才归 fetch-failed。
      // 断言核心：失败响应必带 reason 字段（与 {data:null} 裸形状区分）。
      expect(r.reason).toEqual('no-data');
      expect(['no-data', 'fetch-failed', 'name-mismatch']).toContain(r.reason);
    } finally {
      restoreBoom();
    }
  });

  // ============ v14.28.8：模块级部分刷新（残缺缓存只补缺失模块） ============
  test('v14.28.8：detail 缺 userTags → 部分刷新（appdetails/商店页/评测/公告增加，SteamSpy 零新增）', async () => {
    // 用独立 appId/URL：3764201 的 lastUpdate 24h 模块缓存为冷 → 公告出站断言
    // 与用例顺序无关（3764200 已被前序用例预热）
    const APP_ID = 3764201;
    const URL2 = 'https://www.gamer520.com/109516.html';
    await urlIdx.setUrlAppId(URL2, APP_ID);
    // steamspy 字段路由到 spy 模块、ts=现在 → spy 模块有效，不该被重拉
    await cacheMod.setSteamCacheEntry(APP_ID, {
      ...completeEntry(),
      appId: APP_ID,
      url: `https://store.steampowered.com/app/${APP_ID}/`,
      steamspy: { ccu: 123 }
    });
    await cacheMod.flushSteamCache();
    // 直接改内存引用制造 detail 残缺（不再 set/flush，避免残缺状态被持久化）
    const entry = await cacheMod.getSteamCacheEntry(APP_ID);
    delete entry.modules.detail.data.userTags;
    const count = (needle) => fetchMock._calls.filter((u) => u.includes(needle)).length;
    // 公告 URL = https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid={id}
    const newsNeedle = `ISteamNews/GetNewsForApp/v2/?appid=${APP_ID}`;
    const before = {
      appdetails: count('/api/appdetails'),
      store: count(`store.steampowered.com/app/${APP_ID}`),
      reviews: count('/appreviews'),
      news: count(newsNeedle),
      spy: count('steamspy.com')
    };
    const resp = await handleMessage({ action: 'SEARCH_STEAM', gameName: '生化危机9 安魂曲' }, { tab: { url: URL2 } });
    const after = {
      appdetails: count('/api/appdetails'),
      store: count(`store.steampowered.com/app/${APP_ID}`),
      reviews: count('/appreviews'),
      news: count(newsNeedle),
      spy: count('steamspy.com')
    };
    // meta 与 detail 在计划内 → 相关出站发生；detail 补齐
    expect(resp.data && String(resp.data.appId)).toEqual(String(APP_ID));
    expect(resp.data.name).toEqual('Resident Evil Requiem'); // meta 未被覆盖成空
    expect(Array.isArray(resp.data.userTags)).toEqual(true); // detail 已补齐
    expect(resp.data.steamspy && resp.data.steamspy.ccu).toEqual(123); // 旧合并视图保留未刷新模块
    expect(after.appdetails > before.appdetails).toEqual(true);
    expect(after.store > before.store).toEqual(true);
    expect(after.reviews > before.reviews).toEqual(true);
    expect(after.news > before.news).toEqual(true);
    // 实现退化为"全量重拉"时本条必红
    expect(after.spy).toEqual(before.spy);
  });

  test('v14.28.8：detail TTL 过期 → 仍重拉（完整性通过也必须重取过期模块）', async () => {
    await urlIdx.setUrlAppId(TEST_URL, 3764200);
    await cacheMod.setSteamCacheEntry(3764200, completeEntry());
    await cacheMod.flushSteamCache();
    const entry = await cacheMod.getSteamCacheEntry(3764200);
    entry.modules.detail.ts = 0; // 直接改内存引用（不重新 set/flush，否则 ts 被刷新）
    const before = fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length;
    const resp = await handleMessage(
      { action: 'SEARCH_STEAM', gameName: '生化危机9 安魂曲' },
      { tab: { url: TEST_URL } }
    );
    const after = fetchMock._calls.filter((u) => u.includes('/api/appdetails')).length;
    // 去掉 TTL 判定时本条必红
    expect(after > before).toEqual(true);
    expect(resp.data && String(resp.data.appId)).toEqual('3764200');
  });
});

// ============ v7.0.3：检索顺序（网址 → 直取 → 标题 → 搜索）+ 缓存优先展示 ============
describe('检索顺序与下载站缓存优先', () => {
  const URL = 'https://www.gamer520.com/109515.html';
  let fetchMock, restoreFetch;

  beforeAll(async () => {
    await urlIdx.resetUrlIndex();
    fetchMock = createFetchMock({
      '/api/storesearch': { items: [] },
      '/api/appdetails': {
        3764200: {
          success: true,
          data: {
            steam_appid: 3764200,
            name: 'Resident Evil Requiem',
            type: 'game',
            genres: [{ id: 1, description: 'Action' }]
          }
        },
        4021140: {
          success: true,
          data: {
            steam_appid: 4021140,
            name: 'Jrago III',
            type: 'game',
            genres: [{ id: 1, description: 'Action' }]
          }
        }
      },
      '/appreviews': {
        success: 1,
        query_summary: { total_reviews: 10, total_positive: 9, total_negative: 1 },
        reviews: []
      },
      '/api/ISteamNews': { appnews: { newsitems: [] } }
    });
    restoreFetch = installFetchMock(fetchMock);
  });
  afterAll(async () => {
    restoreFetch();
    await urlIdx.resetUrlIndex();
  });

  test('直取路径网址索引优先：封面 appId 与网址索引不同 → 用网址索引（URL→直取→标题→搜索）', async () => {
    await urlIdx.setUrlAppId(URL, 3764200);
    const resp = await handleMessage(
      { action: 'GET_STEAM_BY_APPID', appId: 4021140, gameName: '生化危机9 安魂曲' },
      { tab: { url: URL } }
    );
    // 网址索引 3764200 优先于封面直取 4021140
    expect(resp.data && String(resp.data.appId)).toEqual('3764200');
  });

  test('manual（用户手动选择）优先于网址索引', async () => {
    const resp = await handleMessage(
      { action: 'GET_STEAM_BY_APPID', appId: 4021140, gameName: 'Jrago III', manual: true },
      { tab: { url: URL } }
    );
    expect(resp.data && String(resp.data.appId)).toEqual('4021140');
  });

  test('SEARCH_DOWNLOAD_SITES cacheOnly：按 appId 返回各下载站缓存网址（一个 appid 对应多站）', async () => {
    // 预置多站下载网址缓存
    await urlMod.recordDownloadUrlsBatch('gamer520', 'Gamer520', [
      { appId: 3764200, url: 'https://www.gamer520.com/109515.html' }
    ]);
    await urlMod.recordDownloadUrlsBatch('xdgame', 'XDGame', [
      { appId: 3764200, url: 'https://www.xdgame.com/12345.html' }
    ]);
    const resp = await handleMessage({
      action: 'SEARCH_DOWNLOAD_SITES',
      gameName: 'Resident Evil Requiem',
      appId: '3764200',
      cacheOnly: true
    });
    const sites = resp.sites || [];
    const found = sites.filter((s) => s.found);
    // 两个下载站都命中缓存（不同网址）
    expect(found.length).toBeGreaterThanOrEqual(2);
    const gamer520 = found.find((s) => s.key === 'gamer520');
    const xdgame = found.find((s) => s.key === 'xdgame');
    expect(gamer520 && gamer520.detailUrl).toEqual('https://www.gamer520.com/109515.html');
    expect(xdgame && xdgame.detailUrl).toEqual('https://www.xdgame.com/12345.html');
    // cacheOnly 不触发站内搜索（无网络调用）
    expect(fetchMock._calls.some((u) => u.includes('gamer520.com/search') || u.includes('xdgame.com/search'))).toEqual(
      false
    );
  });
});

// ============ 并入：AI/匹配兜底（v6.4.16/17，v7.0.5 合并自 test-ai-fallback） ============
const aiMod = await import(new URL('../../background/steam/ai-fallback.js', import.meta.url).href);
const settingsMod = await import(new URL('../../background/core/settings.js', import.meta.url).href);
function seedSettings(patch) {
  storage._reset({ settings: { ...patch } });
  settingsMod.resetSettingsCache();
}

// ============ 纯函数：LLM 响应解析 ============
describe('parseLlmMatchResponse', () => {
  const { parseLlmMatchResponse } = aiMod;

  test('标准 JSON 返回', () => {
    expect(parseLlmMatchResponse('{"name": "Resident Evil Requiem", "appid": 3764200}')).toEqual({
      name: 'Resident Evil Requiem',
      appId: 3764200
    });
  });

  test('JSON 包裹在散落文本中（代码块）', () => {
    const r = parseLlmMatchResponse('好的，结果如下：\n```json\n{"name": "艾尔登法环", "appid": null}\n```');
    expect(r).toEqual({ name: '艾尔登法环', appId: null });
  });

  test('appid 为 null 且 name 空 → null', () => {
    expect(parseLlmMatchResponse('{"name": "", "appid": null}')).toEqual(null);
  });

  test('非数字 appid 拒绝（防类型污染）', () => {
    const r = parseLlmMatchResponse('{"name": "X", "appid": "3764200"}');
    expect(r).toEqual({ name: 'X', appId: null });
  });

  test('无法解析 → null', () => {
    expect(parseLlmMatchResponse('抱歉我无法确定')).toEqual(null);
    expect(parseLlmMatchResponse('')).toEqual(null);
  });
});

// ============ 完整链路：llmMatchGame ============
describe('llmMatchGame 完整链路（规则失败 → LLM 兜底 → 官方校验）', () => {
  const { llmMatchGame } = aiMod;
  let fetchMock, restoreFetch;

  beforeAll(() => {
    seedSettings({
      useLLM: true,
      llmConfig: { provider: 'local', endpoint: 'http://localhost:11434/api/generate', model: 'qwen2.5:7b' }
    });
  });

  test('LLM 官方名 → storesearch 校验命中（Resident Evil Requiem 场景）', async () => {
    fetchMock = createFetchMock({
      '/api/generate': () => ({ response: '{"name": "Resident Evil Requiem", "appid": null}' }),
      '/api/storesearch': {
        items: [
          { id: 2050650, name: 'Resident Evil 4', type: 'app' },
          { id: 3764200, name: 'Resident Evil Requiem', type: 'app' },
          { id: 418370, name: 'Resident Evil 7 Biohazard', type: 'app' }
        ]
      }
    });
    restoreFetch = installFetchMock(fetchMock);
    const result = await llmMatchGame('生化危机9 安魂曲|中字-国语|Build.22898177', null);
    expect(result && result.appId).toEqual(3764200);
    expect(result && result.aiFallback).toEqual(true);
    // LLM 官方名确实走了 storesearch 官方索引校验
    expect(fetchMock._calls.some((u) => u.includes('/api/storesearch'))).toEqual(true);
    restoreFetch();
    restoreFetch = null;
  });

  test('LLM 直接给 appid → appdetails 官方名校验', async () => {
    fetchMock = createFetchMock({
      '/api/generate': () => ({ response: '{"name": "", "appid": 3764200}' }),
      '/api/appdetails': {
        3764200: { success: true, data: { steam_appid: 3764200, name: '生化危机 安魂曲' } }
      }
    });
    restoreFetch = installFetchMock(fetchMock);
    const result = await llmMatchGame('生化危机9 安魂曲', null);
    expect(result && result.appId).toEqual(3764200);
    restoreFetch();
    restoreFetch = null;
  });

  test('LLM 输出无法解析 → null（不信任）', async () => {
    fetchMock = createFetchMock({
      '/api/generate': () => ({ response: '我不确定这个游戏在 Steam 上叫什么。' })
    });
    restoreFetch = installFetchMock(fetchMock);
    const result = await llmMatchGame('某个奇怪游戏', null);
    expect(result).toEqual(null);
    restoreFetch();
    restoreFetch = null;
  });

  test('LLM 名搜索不到 → null（校验失败不采用）', async () => {
    fetchMock = createFetchMock({
      '/api/generate': () => ({ response: '{"name": "Nonexistent Game XYZ", "appid": null}' }),
      '/api/storesearch': { items: [] }
    });
    restoreFetch = installFetchMock(fetchMock);
    const result = await llmMatchGame('不存在游戏 XYZ', null);
    expect(result).toEqual(null);
    restoreFetch();
    restoreFetch = null;
  });

  test('失败结果缓存 24h（同标题不重复打 LLM）', async () => {
    fetchMock = createFetchMock({
      '/api/generate': () => ({ response: '{"name": "Nonexistent Game XYZ", "appid": null}' }),
      '/api/storesearch': { items: [] }
    });
    restoreFetch = installFetchMock(fetchMock);
    await llmMatchGame('缓存测试游戏 ABC', null);
    const before = fetchMock._calls.filter((u) => u.includes('/api/generate')).length;
    await llmMatchGame('缓存测试游戏 ABC', null);
    const after = fetchMock._calls.filter((u) => u.includes('/api/generate')).length;
    expect(after).toEqual(before); // 失败缓存命中，未再调 LLM
    restoreFetch();
    restoreFetch = null;
  });
});

// ============ v6.4.17：搜索引擎兜底（Bing） ============
describe('parseBingSearchAppIds（Bing HTML → appid 提取）', () => {
  const { parseBingSearchAppIds } = aiMod;

  test('提取 store.steampowered.com/app/{id}（去重）', () => {
    const html = `<a href="https://cn.bing.com/ck/a?u=a1b2c3"><h2>生化危机9 安魂曲</h2></a>
      <a href="https://store.steampowered.com/app/3764200/Resident_Evil_Requiem/">Steam 商店</a>
      <cite>https://store.steampowered.com/app/3764200</cite>
      <a href="https://store.steampowered.com/app/2050650/">旧作</a>`;
    expect(parseBingSearchAppIds(html)).toEqual(['3764200', '2050650']);
  });

  test('无结果 → 空数组', () => {
    expect(parseBingSearchAppIds('<html><body>没有游戏结果</body></html>')).toEqual([]);
    expect(parseBingSearchAppIds('')).toEqual([]);
  });
});

describe('webSearchFallback（Bing 搜索 → appdetails 校验）', () => {
  const { webSearchFallback } = aiMod;
  let fetchMock, restoreFetch;
  // v10.5.0 P1-C：bing 默认关闭，本组测试显式开启该数据源作为前置条件
  beforeAll(() => {
    seedSettings({ dataSources: { bing: true } });
  });

  test('搜索结果含正确 appid → 校验通过采用（109515 场景，无需 LLM 配置）', async () => {
    fetchMock = createFetchMock({
      'cn.bing.com/search': () =>
        '<html><a href="https://store.steampowered.com/app/2050650/">Resident Evil 4</a>' +
        '<a href="https://store.steampowered.com/app/3764200/Resident_Evil_Requiem/">正确</a></html>',
      '/api/appdetails': {
        2050650: { success: true, data: { name: 'Resident Evil 4' } },
        3764200: { success: true, data: { name: '生化危机 安魂曲' } }
      }
    });
    restoreFetch = installFetchMock(fetchMock);
    const result = await webSearchFallback('生化危机9 安魂曲|中字-国语', null);
    expect(result && result.appId).toEqual(3764200);
    expect(result && result.aiFallback).toEqual(true);
    restoreFetch();
    restoreFetch = null;
  });

  test('appdetails 校验失败（名字与标题零共同词）→ null', async () => {
    fetchMock = createFetchMock({
      'cn.bing.com/search': () => ({
        text: async () => '<html><a href="https://store.steampowered.com/app/123456/">完全不相关的游戏</a></html>'
      }),
      '/api/appdetails': {
        123456: { success: true, data: { name: 'Jrago III 夜之安魂曲' } }
      }
    });
    restoreFetch = installFetchMock(fetchMock);
    const result = await webSearchFallback('某个全新神秘游戏', null);
    expect(result).toEqual(null);
    restoreFetch();
    restoreFetch = null;
  });

  test('失败结果独立缓存（web: 键，不阻断 LLM match 缓存）', async () => {
    fetchMock = createFetchMock({
      'cn.bing.com/search': () => ({ text: async () => '<html>无结果</html>' })
    });
    restoreFetch = installFetchMock(fetchMock);
    await webSearchFallback('缓存测试 Web 游戏', null);
    const calls = fetchMock._calls.filter((u) => u.includes('cn.bing.com')).length;
    await webSearchFallback('缓存测试 Web 游戏', null);
    const calls2 = fetchMock._calls.filter((u) => u.includes('cn.bing.com')).length;
    expect(calls2).toEqual(calls);
    restoreFetch();
    restoreFetch = null;
  });
});

// ============ 未配置 LLM → 静默跳过 ============
describe('llmMatchGame 未配置 LLM', () => {
  test('useLLM=false → 直接返回 null（不触发任何网络）', async () => {
    seedSettings({ useLLM: false, llmConfig: {} });
    const fakeFetch = () => {
      throw new Error('不应发起网络请求');
    };
    const prev = globalThis.fetch;
    globalThis.fetch = fakeFetch;
    try {
      expect(await aiMod.llmMatchGame('任意游戏', null)).toEqual(null);
    } finally {
      globalThis.fetch = prev;
    }
  });
});

// ============ v7.1.0：GET_STATS 自助诊断字段 ============
describe('GET_STATS 诊断字段（网址索引规模/负缓存条数）', () => {
  test('返回 urlIndexSize 与 negativeCacheCount', async () => {
    const resp = await handleMessage({ action: 'GET_STATS' });
    expect(typeof resp.urlIndexSize).toEqual('number');
    expect(typeof resp.negativeCacheCount).toEqual('number');
    expect(resp.cacheStats && typeof resp.cacheStats.modules).toEqual('object');
  });
});

// ============ v10.5.0 P1-D：数据模块导出/导入与备份/恢复往返（data-modules/backups 覆盖） ============
describe('数据模块导出/导入与备份/恢复往返', () => {
  test('GET_DATA_MODULES 返回模块清单', async () => {
    storage._reset();
    const resp = await handleMessage({ action: 'GET_DATA_MODULES' });
    expect(Array.isArray(resp.modules)).toEqual(true);
    expect(resp.modules.some((m) => 'count' in m && 'key' in m)).toEqual(true);
  });
  test('导出 → 清空 → 导入往返（nameIndex 恢复）', async () => {
    storage._reset();
    await nameIdx.resetNameIndex();
    await nameIdx.recordNameIndex('往返游戏', '12345');
    await nameIdx.flushNameIndex();
    const ex = await handleMessage({ action: 'EXPORT_DATA' });
    expect(ex.success).toEqual(true);
    expect(ex.data && ex.data.modules && ex.data.modules.nameIndex).toBeTruthy();
    const clr = await handleMessage({ action: 'CLEAR_DATA' });
    expect(clr.success).toEqual(true);
    expect(await nameIdx.lookupAppIdByName('往返游戏')).toEqual(null);
    const im = await handleMessage({ action: 'IMPORT_DATA', data: ex.data });
    expect(im.success).toEqual(true);
    expect(im.imported).toContain('nameIndex');
    expect(await nameIdx.lookupAppIdByName('往返游戏')).toEqual('12345');
  });
  test('导入畸形 payload 被拒', async () => {
    const bad = await handleMessage({ action: 'IMPORT_DATA', data: { format: 'x', version: -1, modules: {} } });
    expect(bad.success).toEqual(false);
    expect(typeof bad.error).toEqual('string');
  });
  test('创建 → 列举 → 恢复 → 删除备份往返', async () => {
    storage._reset();
    await handleMessage({ action: 'SAVE_SETTINGS', settings: { enableRecommendations: true } });
    const create = await handleMessage({ action: 'CREATE_BACKUP' });
    expect(create.success).toEqual(true);
    const id = create.backup && create.backup.id;
    expect(!!id).toEqual(true);
    const list = await handleMessage({ action: 'GET_BACKUPS' });
    expect(Array.isArray(list.backups)).toEqual(true);
    expect(list.backups.some((b) => b.id === id)).toEqual(true);
    const restore = await handleMessage({ action: 'RESTORE_BACKUP', backupId: id });
    expect(restore.success).toEqual(true);
    const del = await handleMessage({ action: 'DELETE_BACKUP', backupId: id });
    expect(del.success).toEqual(true);
    const list2 = await handleMessage({ action: 'GET_BACKUPS' });
    expect(list2.backups.some((b) => b.id === id)).toEqual(false);
  });
});

// ============ v10.9.1：三层全无 action 补盲（LOG_PERF/SITE_ADAPTER_ALERT/
// GET_STEAM250_RANK/GET_ITAD_LOWEST/SEARCH_CACHED_GAMES/GET_STORAGE_HEALTH）============
describe('v10.9.1 补盲：冷门 handler 链路', () => {
  let denyFetch, restoreDeny;
  beforeAll(() => {
    // 拒绝一切出站（STEAM250 ensureLoaded 无网络也能走通"返回 null"路径）
    denyFetch = createFetchMock({});
    restoreDeny = installFetchMock(denyFetch);
  });
  afterAll(() => restoreDeny());

  test('LOG_PERF：缺字段/超长字符串不抛错', async () => {
    const r1 = await handleMessage({ action: 'LOG_PERF' });
    expect(r1 && r1.success).toEqual(true);
    // 超长 source 被契约拒绝（≤64）——防线行为断言
    const r2 = await handleMessage({
      action: 'LOG_PERF',
      source: 'x'.repeat(500),
      metric: 'boot',
      durationMs: 123
    });
    expect(r2.error).toContain('LOG_PERF');
    const r3 = await handleMessage({ action: 'LOG_PERF', source: 'probe', metric: 'boot', durationMs: 123 });
    expect(r3.success).toEqual(true);
  });

  test('SITE_ADAPTER_ALERT：正常告警 + 24h 限频 + 契约拒绝缺字段', async () => {
    const r1 = await handleMessage({ action: 'SITE_ADAPTER_ALERT', siteKey: 'testsite', host: 'test.example' });
    expect(r1.success).toEqual(true);
    expect(r1.throttled).toBeFalsy(); // 首次不节流
    const r2 = await handleMessage({ action: 'SITE_ADAPTER_ALERT', siteKey: 'testsite', host: 'test.example' });
    expect(r2.success).toEqual(true);
    expect(r2.throttled).toEqual(true); // 同站 24h 内节流
    // 缺 siteKey/host 被契约拒绝（站点告警必须可归因到站点）
    const r3 = await handleMessage({ action: 'SITE_ADAPTER_ALERT' });
    expect(r3.error).toContain('SITE_ADAPTER_ALERT');
  });

  test('GET_STEAM250_RANK：无榜单快照/网络拒绝时返回 {info:null, loaded:false} 不抛错（v14.21.0 补 loaded）', async () => {
    storage._reset();
    const r = await handleMessage({ action: 'GET_STEAM250_RANK', appId: '1213700' });
    expect(r).toEqual({ info: null, loaded: false });
  });

  test('GET_ITAD_LOWEST：未配置 Key 返回 {info:null, reason:"no-key"}（v14.28.12 B2-F3 四态可区分）', async () => {
    const r = await handleMessage({ action: 'GET_ITAD_LOWEST', appId: '1213700' });
    expect(r).toEqual({ info: null, reason: 'no-key' });
  });

  test('SEARCH_CACHED_GAMES：空缓存返回空结果；畸形 query 被契约拒绝', async () => {
    storage._reset();
    const r = await handleMessage({ action: 'SEARCH_CACHED_GAMES', query: '塞尔达' });
    expect(Array.isArray(r.results)).toEqual(true);
    expect(r.results.length).toEqual(0);
    const bad = await handleMessage({ action: 'SEARCH_CACHED_GAMES', query: 'x' });
    expect(bad.error).toContain('invalid-message');
  });

  test('GET_STORAGE_HEALTH：返回健康形状（Node 降级路径）', async () => {
    const r = await handleMessage({ action: 'GET_STORAGE_HEALTH' });
    expect(r && typeof r === 'object').toEqual(true);
  });

  test('TOGGLE_FAVORITE/GET_FAVORITES：handleMessage 链路往返', async () => {
    storage._reset();
    const on = await handleMessage({ action: 'TOGGLE_FAVORITE', appId: '1213700', name: '测试游戏' });
    expect(on.favorited).toEqual(true);
    const list = await handleMessage({ action: 'GET_FAVORITES' });
    expect(list.favorites['1213700'] && list.favorites['1213700'].name).toEqual('测试游戏');
  });
});

// ============ v10.9.2：负缓存穿透（自动匹配自愈链路） ============
describe('v10.9.2：负缓存穿透（ignoreNegativeCache 全链）', () => {
  // 完整真实标题（咸鱼单机实页）——相关性校验依赖 | 分段出的英文段
  const FULL_TITLE = '鬼泣HD合集|官方中文|支持手柄|Devil May Cry HD Collection|鬼泣1|鬼泣2|鬼泣3';

  let fetchMock2, restore2;
  beforeAll(() => {
    fetchMock2 = createFetchMock({
      '/api/storesearch': { items: [{ id: 631510, name: 'Devil May Cry HD Collection', type: 'app' }] },
      '/api/appdetails': {
        631510: {
          success: true,
          data: {
            steam_appid: 631510,
            name: 'Devil May Cry HD Collection',
            type: 'game',
            genres: [{ id: 1, description: '动作' }],
            supported_languages: '<strong>简体中文</strong>'
          }
        }
      },
      '/appreviews': {
        success: 1,
        query_summary: { total_reviews: 500, total_positive: 460, total_negative: 40, review_score: 9 },
        reviews: []
      }
    });
    restore2 = installFetchMock(fetchMock2);
  });
  afterAll(() => restore2());

  test('历史负缓存 → SEARCH_STEAM 干净返回 null（旧行为复现）', async () => {
    storage._reset();
    const nameIdx2 = await import('../../background/storage/name-index.js');
    await nameIdx2.recordNameIndex(FULL_TITLE, null); // 种下负缓存
    const r = await handleMessage({ action: 'SEARCH_STEAM', gameName: FULL_TITLE });
    expect(r.data).toEqual(null);
  });

  test('ignoreNegativeCache 穿透 → 自动匹配成功（v10.9.2 核心回归）', async () => {
    const r = await handleMessage({
      action: 'SEARCH_STEAM',
      gameName: FULL_TITLE,
      ignoreNegativeCache: true
    });
    // 后台 appId 为 storesearch 数字——跨边界由内容侧 escapeAttr/String 规范
    expect(String(r.data && r.data.appId)).toEqual('631510');
  });

  test('handleRefreshSteamCache 强制穿透负缓存（手动刷新语义）', async () => {
    const nameIdx3 = await import('../../background/storage/name-index.js');
    await nameIdx3.recordNameIndex(FULL_TITLE, null); // 再种负缓存
    const r = await handleMessage({ action: 'REFRESH_STEAM_CACHE', gameName: FULL_TITLE });
    expect(String(r.data && r.data.appId)).toEqual('631510');
  });
});

// ============ v10.9.3：SEARCH_STEAM 未命中原因诊断 ============
describe('v10.9.3：未命中原因（reason 字段）', () => {
  let resetApiMonitor;
  let resetAppDetailsDedup;
  beforeAll(async () => {
    ({ resetApiMonitor } = await import('../../background/core/api-monitor.js'));
    // v14.15.0 O1：appdetails 去重表是模块级短 TTL 缓存——跨用例残留会让
    // 上一用例的 mock 响应泄漏进本用例（断网/未命中语义被 10s 窗内旧命中顶掉）
    ({ resetAppDetailsDedupForTest: resetAppDetailsDedup } = await import('../../background/steam/api-details.js'));
  });
  beforeEach(() => {
    resetApiMonitor(); // 滑动窗口跨用例残留会让 reason 判定漂移
    resetAppDetailsDedup(); // 同理：去重表跨用例残留（O1）
  });
  test('网络异常 → reason = steam-api-unreachable', async () => {
    storage._reset();
    const origFetch = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error('ECONNRESET')); // 模拟断网（非 404 空结果）
    try {
      const r = await handleMessage({ action: 'SEARCH_STEAM', gameName: '鬼泣HD合集|官方中文|支持手柄' });
      expect(r.data).toEqual(null);
      expect(String(r.reason || '')).toContain('steam-api-unreachable');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('接口正常但无匹配 → reason = not-found', async () => {
    storage._reset();
    const fm2 = createFetchMock({
      '/api/storesearch': { items: [{ id: 999999, name: '完全无关的游戏 Totally Unrelated', type: 'app' }] },
      '/api/appdetails': {
        999999: {
          success: true,
          data: {
            steam_appid: 999999,
            name: '完全无关的游戏 Totally Unrelated',
            type: 'game',
            genres: [],
            supported_languages: ''
          }
        }
      },
      '/appreviews': {
        success: 1,
        query_summary: { total_reviews: 1, total_positive: 1, total_negative: 0, review_score: 9 },
        reviews: []
      }
    });
    const restore2 = installFetchMock(fm2);
    try {
      const r = await handleMessage({
        action: 'SEARCH_STEAM',
        gameName: '鬼泣HD合集|官方中文|支持手柄|Devil May Cry HD Collection'
      });
      expect(r.data).toEqual(null);
      expect(String(r.reason || '')).toContain('not-found');
    } finally {
      restore2();
    }
  });

  test('命中时 reason 为空', async () => {
    storage._reset();
    const fm3 = createFetchMock({
      '/api/storesearch': { items: [{ id: 631510, name: 'Devil May Cry HD Collection', type: 'app' }] },
      '/api/appdetails': {
        631510: {
          success: true,
          data: {
            steam_appid: 631510,
            name: 'Devil May Cry HD Collection',
            type: 'game',
            genres: [],
            supported_languages: '<strong>简体中文</strong>'
          }
        }
      },
      '/appreviews': {
        success: 1,
        query_summary: { total_reviews: 500, total_positive: 460, total_negative: 40, review_score: 9 },
        reviews: []
      }
    });
    const restore3 = installFetchMock(fm3);
    try {
      const r = await handleMessage({
        action: 'SEARCH_STEAM',
        gameName: '鬼泣HD合集|官方中文|支持手柄|Devil May Cry HD Collection|鬼泣1|鬼泣2|鬼泣3'
      });
      expect(r.data && String(r.data.appId)).toEqual('631510');
      expect(r.reason === null || r.reason === undefined).toEqual(true);
    } finally {
      restore3();
    }
  });
});

// ============ v14.25.0：使用证据档案报告（读侧接线） ============
describe('GET_USAGE_EVIDENCE_REPORT（使用证据档案）', () => {
  test('返回 success + report 结构（counters/durations/recentEvents7d/events）', async () => {
    const evidence = await import('../../background/storage/usage-evidence.js');
    evidence.resetUsageEvidence(); // 计数器为累计语义——同文件前置用例已落账，先归零再精确断言
    await globalThis.chrome.storage.local.remove('usageEvidence'); // reset 仅清内存——后端旧条目会被重载读回，一并清除
    evidence.recordUsageCounter('match.searchOk', 2);
    evidence.recordUsageEvent('platform', 'declared', { kind: 'console' });
    await evidence.flushUsageEvidence();
    const resp = await handleMessage({ action: 'GET_USAGE_EVIDENCE_REPORT' });
    expect(resp.success).toEqual(true);
    expect(resp.report.counters['match.searchOk']).toEqual(2);
    expect(Array.isArray(resp.report.events)).toEqual(true);
    expect(typeof resp.report.recentEvents7d).toEqual('object');
    expect(resp.report.durations).not.toEqual(null);
    evidence.resetUsageEvidence();
  });
});
