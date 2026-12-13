import { test, expect, describe, beforeAll } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：存储层 / Storage Layer Tests
 *
 * v4.2.0：吸收原 test-wrong-reports（报错纠正知识库）+ 新增
 * learned-noise（阈值 3 生效）/ registry（记录与查询）/ behavior（500 上限
 * 与画像计数）/ settings deepMerge（权重 backfill）。统一使用
 * helpers/storage-mock.mjs（消除旧重复 chrome mock）。
 * v6.1.1：wrong-reports/learned-noise 节结构化——每 test 自包含准备
 *（check 线性脚本的顶层流程在 vitest 收集阶段全部提前执行，断言运行阶段
 * 读到最终状态；准备移入各 test 后检查点语义恢复）。
 */

import { createStorageMock, installChromeStorageMock } from '../helpers/storage-mock.mjs';

// OPFS 不可用 → dataStore 降级 chrome.storage.local（统一 mock）
const storage = createStorageMock();
const _restoreChrome = installChromeStorageMock(storage);

const wrongMod = await import(
  new URL('../../background/storage/wrong-reports.js', import.meta.url).href + '?t=' + Date.now()
);
const noiseMod = await import(
  new URL('../../background/storage/learned-noise.js', import.meta.url).href + '?t=' + Date.now()
);
const regMod = await import(new URL('../../background/storage/registry.js', import.meta.url).href + '?t=' + Date.now());
const behMod = await import(new URL('../../background/storage/behavior.js', import.meta.url).href + '?t=' + Date.now());
const setMod = await import(new URL('../../background/core/settings.js', import.meta.url).href + '?t=' + Date.now());

test('仅报错（无纠正）不返回纠正', async () => {
  storage._reset();
  wrongMod.resetWrongReports();
  await wrongMod.recordWrongReport('游戏A', { wrongAppId: 2001760, source: 'report' });
  await wrongMod.flushWrongReports();
  expect(await wrongMod.lookupWrongReportCorrection('游戏A')).toEqual(null);
});
test('纠正知识返回正确 appid', async () => {
  storage._reset();
  wrongMod.resetWrongReports();
  await wrongMod.recordWrongReport('游戏A', { wrongAppId: 2001760, source: 'report' });
  await wrongMod.recordWrongReport('游戏A', { correctAppId: 1213700, source: 'manual' });
  await wrongMod.flushWrongReports();
  const corr = await wrongMod.lookupWrongReportCorrection('游戏A');
  expect(corr && corr.correctAppId).toEqual('1213700');
});
test('纠正知识携带错误 appid（黑名单）', async () => {
  storage._reset();
  wrongMod.resetWrongReports();
  await wrongMod.recordWrongReport('游戏A', { wrongAppId: 2001760, source: 'report' });
  await wrongMod.recordWrongReport('游戏A', { correctAppId: 1213700, source: 'manual' });
  await wrongMod.flushWrongReports();
  const corr = await wrongMod.lookupWrongReportCorrection('游戏A');
  expect(corr && corr.wrongAppId).toEqual('2001760');
});
test('count 累计为 3', async () => {
  storage._reset();
  wrongMod.resetWrongReports();
  await wrongMod.recordWrongReport('游戏A', { wrongAppId: 2001760, source: 'report' });
  await wrongMod.recordWrongReport('游戏A', { correctAppId: 1213700, source: 'manual' });
  await wrongMod.recordWrongReport('游戏A', { wrongAppId: 730, source: 'report' });
  await wrongMod.flushWrongReports();
  expect((await wrongMod.getWrongReportsMemory()).get('游戏A').count).toEqual(3);
});
test('无记录返回 null', async () => {
  storage._reset();
  wrongMod.resetWrongReports();
  expect(await wrongMod.lookupWrongReportCorrection('不存在游戏')).toEqual(null);
});
test('持久化（重置后从存储恢复）', async () => {
  storage._reset();
  wrongMod.resetWrongReports();
  await wrongMod.recordWrongReport('游戏A', { wrongAppId: 2001760, source: 'report' });
  await wrongMod.recordWrongReport('游戏A', { correctAppId: 1213700, source: 'manual' });
  await wrongMod.flushWrongReports();
  wrongMod.resetWrongReports();
  expect((await wrongMod.lookupWrongReportCorrection('游戏A')).correctAppId).toEqual('1213700');
});

test('达到阈值 3 的词生效', async () => {
  storage._reset();
  noiseMod.resetLearnedNoise();
  await noiseMod.recordNoiseCandidates(['抢先版', '抢先版', '抢先版']);
  expect((await noiseMod.getActiveNoiseWords()).includes('抢先版')).toEqual(true);
});
test('未达阈值的词不生效', async () => {
  storage._reset();
  noiseMod.resetLearnedNoise();
  await noiseMod.recordNoiseCandidates(['稀有词', '稀有词']); // 未达阈值
  expect((await noiseMod.getActiveNoiseWords()).includes('稀有词')).toEqual(false);
});
test('累计达标后生效', async () => {
  storage._reset();
  noiseMod.resetLearnedNoise();
  await noiseMod.recordNoiseCandidates(['稀有词', '稀有词']);
  await noiseMod.recordNoiseCandidates(['稀有词']); // 第三次 → 达阈值
  expect((await noiseMod.getActiveNoiseWords()).includes('稀有词')).toEqual(true);
});
test('重置后计数归零（单次不生效）', async () => {
  storage._reset();
  noiseMod.resetLearnedNoise();
  await noiseMod.recordNoiseCandidates(['新词']);
  expect((await noiseMod.getActiveNoiseWords()).includes('新词')).toEqual(false);
});

test('注册表记录名称', async () => {
  regMod.resetRegistry();
  await regMod.recordGameInRegistry('275850', {
    cnName: '无人深空',
    enName: "No Man's Sky",
    gameName: '无人深空',
    tags: ['开放世界']
  });
  await regMod.flushRegistry();
  const regEntry = await regMod.getGameRegistryEntry('275850');
  expect(regEntry && regEntry.cnName).toEqual('无人深空');
});
test('注册表记录标签', async () => {
  regMod.resetRegistry();
  await regMod.recordGameInRegistry('275850', {
    cnName: '无人深空',
    enName: "No Man's Sky",
    gameName: '无人深空',
    tags: ['开放世界']
  });
  await regMod.flushRegistry();
  const regEntry = await regMod.getGameRegistryEntry('275850');
  expect(regEntry && regEntry.tags[0]).toEqual('开放世界');
});
test('无记录返回 null', async () => {
  regMod.resetRegistry();
  expect(await regMod.getGameRegistryEntry('999999')).toEqual(null);
});

test('v9.7.0：删除注册条目落盘（dirty 置位回归——SW 重启后不复活）', async () => {
  storage._reset();
  regMod.resetRegistry();
  await regMod.recordGameInRegistry('275850', { cnName: '无人深空' });
  await regMod.flushRegistry();
  await regMod.deleteGameRegistryEntry('275850');
  await regMod.flushRegistry();
  // 绕过内存缓存直读存储（模拟 SW 重启后从磁盘加载）
  const ds = (await import(new URL('../../data/data-store.js', import.meta.url).href)).dataStore;
  const persisted = await ds.readModule('gameRegistry');
  expect(persisted && persisted['275850'] === undefined).toEqual(true);
});

test('v9.7.0：flush 写失败回滚 dirty（下次 flush 重试落盘）', async () => {
  storage._reset();
  regMod.resetRegistry();
  await regMod.recordGameInRegistry('730', { cnName: '反恐精英' });
  const ds = (await import(new URL('../../data/data-store.js', import.meta.url).href)).dataStore;
  const orig = ds.writeModule;
  ds.writeModule = async () => {
    throw new Error('boom');
  };
  try {
    await regMod.flushRegistry(); // 内部吞错并回滚 dirty
  } finally {
    ds.writeModule = orig;
  }
  // dirty 已回滚 → 再次 flush 必须真正落盘（修复前 dirty=false 直接跳过）
  await regMod.flushRegistry();
  const persisted = await ds.readModule('gameRegistry');
  expect(persisted && persisted['730'] && persisted['730'].cnName).toEqual('反恐精英');
});

test('行为日志 500 上限裁剪', async () => {
  for (let i = 0; i < 510; i++)
    await behMod.addBehaviorLog({ type: 'view_detail', gameName: `游戏${i % 3}`, timestamp: Date.now() + i });
  const log = await behMod.getBehaviorLog();
  expect(log.length).toEqual(500);
});
test('裁剪保留最新（末条为最后写入）', async () => {
  for (let i = 0; i < 510; i++)
    await behMod.addBehaviorLog({ type: 'view_detail', gameName: `游戏${i % 3}`, timestamp: Date.now() + i });
  const log = await behMod.getBehaviorLog();
  expect(log[log.length - 1].gameName).toEqual('游戏2');
});

// v10.5.0 P2-A：游戏画像 LRU 上限（保留下载/不感兴趣高价值项）
const { DB_KEYS } = await import(new URL('../../background/core/constants.js', import.meta.url).href);
test('gameProfiles 超限 LRU 淘汰（下载/不感兴趣受保护）', async () => {
  const CAP = 5000;
  const big = {};
  for (let i = 0; i < CAP; i++)
    big['旧' + i] = { name: '旧' + i, views: 1, downloads: 0, keywords: [], lastSeen: 10000 + i };
  big['高价值下载'] = { name: '高价值下载', views: 1, downloads: 5, keywords: [], lastSeen: 1 }; // 最旧但有下载
  big['不感兴趣'] = { name: '不感兴趣', views: 1, downloads: 0, disliked: true, keywords: [], lastSeen: 2 }; // 最旧但不感兴趣
  storage._reset({ [DB_KEYS.GAME_PROFILES]: big });
  if (behMod.resetBehaviorMemory) behMod.resetBehaviorMemory();
  await behMod.updateGameProfile({ name: '新游戏', event: 'view' });
  const profs = await behMod.readProfiles();
  expect(Object.keys(profs).length).toEqual(CAP);
  expect(!!profs['新游戏']).toEqual(true);
  expect(!!profs['高价值下载']).toEqual(true);
  expect(!!profs['不感兴趣']).toEqual(true);
});

await behMod.updateGameProfile({ name: '无人深空', event: 'view' });
await behMod.updateGameProfile({ name: '无人深空', event: 'download' });

const defaults = {
  weights: { clickRate: 0.15, downloadRate: 0.3, keywordMatch: 0.2, steamRating: 0.15, playTime: 0.1, heat: 0.1 },
  llmConfig: { provider: 'local', apiKey: '', temperature: 0.3 }
};
test('旧设置缺新权重键 → 自动补默认', () => {
  expect(JSON.stringify(setMod.deepMergeSettings(defaults, { weights: { clickRate: 0.2 } }).weights)).toEqual(
    JSON.stringify({ ...defaults.weights, clickRate: 0.2 })
  );
});
test('类型不一致的畸形值 → 保留默认', () => {
  expect(setMod.deepMergeSettings(defaults, { weights: { playTime: '0.5' } }).weights.playTime).toEqual(0.1);
});
test('null 存储 → 返回默认', () => {
  expect(JSON.stringify(setMod.deepMergeSettings(defaults, null))).toEqual(JSON.stringify(defaults));
});
test('嵌套对象深合并', () => {
  expect(setMod.deepMergeSettings(defaults, { llmConfig: { temperature: 0.7 } }).llmConfig.temperature).toEqual(0.7);
});
test('undefined 值跳过', () => {
  expect(setMod.deepMergeSettings(defaults, { weights: { heat: undefined } }).weights.heat).toEqual(0.1);
});
test('新增键保留', () => {
  expect(setMod.deepMergeSettings(defaults, { maxScanLinks: 1000 }).maxScanLinks).toEqual(1000);
});
// ---- v14.43.1（复审 P3-7）：数组/对象形态判等 ----
test('数组与对象形态判等：{} 不能顶掉默认 []，[] 不能顶掉默认 {}', () => {
  const d = { list: [1, 2], group: { a: 1 } };
  // typeof {} === typeof [] === 'object'——旧实现此处会放行
  expect(JSON.stringify(setMod.deepMergeSettings(d, { list: { 0: 9 } }).list)).toEqual('[1,2]');
  expect(JSON.stringify(setMod.deepMergeSettings(d, { group: [1, 2] }).group)).toEqual('{"a":1}');
  expect(JSON.stringify(setMod.deepMergeSettings(d, { list: [3] }).list)).toEqual('[3]');
});
// ---- v14.43.1（复审 P3-5 / P3-4）：顶层键白名单 + getSettings 返回副本 ----
test('saveSettings 表外顶层键不落盘；getSettings 返回副本且不透出存量表外键', async () => {
  storage._reset({ settings: { enabled: true, __rogueKey: 'legacy' } });
  // 5s 缓存可能已被本套件更早的用例经同一模块实例预热（实测预热即假绿）——
  // 必须先失效再读，保证断言打到"存量脏读"路径
  setMod.resetSettingsCache();
  const s1 = await setMod.getSettings();
  expect('__rogueKey' in s1).toEqual(false); // 存量脏读：表外键不出现在结果中
  expect(s1.enabled).toEqual(true);
  // P3-4：就地修改不污染缓存（旧实现直接交出缓存对象本身）
  s1.enabled = false;
  expect((await setMod.getSettings()).enabled).toEqual(true);
  // P3-5：SAVE_SETTINGS 任意键整包落盘 → 表外键被丢弃
  await setMod.saveSettings({ enabled: true, __evilKey: 'x' });
  const persisted = /** @type {any} */ (storage._dump()).settings;
  expect('__evilKey' in persisted).toEqual(false);
  expect('__rogueKey' in persisted).toEqual(false);
  expect(persisted.enabled).toEqual(true);
});

// 注：不 restore chrome——learned-noise 等模块的防抖写入可能延迟到恢复后
// 才触发（与旧 test-wrong-reports 行为一致；run-tests 后续套件各自安装）

// ============ 并入：设置深路径工具（v6.4.11，v7.0.5 合并自 test-settings-utils） ============
import '../../shared/settings-utils.js';
const utils = globalThis.__GR_SETTINGS_UTILS__;
const { deepSet, getByPath, applyPatch } = utils;

describe('settings-utils deepSet', () => {
  test('点号路径深写入已存在嵌套 / deep set into existing nested object', () => {
    const obj = { badgeVisibility: { recent: true, all: true }, llmConfig: { provider: 'local' } };
    deepSet(obj, 'badgeVisibility.recent', false);
    expect(obj.badgeVisibility.recent).toBe(false);
    expect(obj.badgeVisibility.all).toBe(true); // 兄弟字段不受影响
    expect(Object.keys(obj)).not.toContain('badgeVisibility.recent'); // 不残留字面量键
  });

  test('中间层不存在时自动创建 / intermediate objects are created', () => {
    const obj = {};
    deepSet(obj, 'llmConfig.endpoint', 'http://localhost:11434');
    expect(obj.llmConfig.endpoint).toBe('http://localhost:11434');
    expect(obj.llmConfig).toEqual({ endpoint: 'http://localhost:11434' });
  });

  test('单层键等同普通赋值 / single-level key behaves like plain assign', () => {
    const obj = { enabled: true };
    deepSet(obj, 'enabled', false);
    expect(obj.enabled).toBe(false);
  });

  test('三层路径 / three-level path', () => {
    const obj = {};
    deepSet(obj, 'a.b.c', 42);
    expect(obj.a.b.c).toBe(42);
  });
});

describe('settings-utils getByPath', () => {
  test('读取嵌套值 / read nested value', () => {
    const obj = { llmConfig: { temperature: 0.3 } };
    expect(getByPath(obj, 'llmConfig.temperature')).toBe(0.3);
  });

  test('缺失路径返回 fallback / missing path returns fallback', () => {
    expect(getByPath({}, 'a.b.c', 7)).toBe(7);
    expect(getByPath(null, 'a.b', 'x')).toBe('x');
  });

  test('值为 undefined 时返回 fallback / undefined value falls back', () => {
    expect(getByPath({ a: undefined }, 'a', 1)).toBe(1);
  });
});

describe('settings-utils applyPatch', () => {
  test('点号键与普通键混合合并 / dotted and plain keys merge together', () => {
    const obj = { enabled: true, badgeVisibility: { recent: true } };
    applyPatch(obj, { enabled: false, 'badgeVisibility.recent': false, 'llmConfig.model': 'qwen2.5:7b' });
    expect(obj.enabled).toBe(false);
    expect(obj.badgeVisibility.recent).toBe(false);
    expect(obj.llmConfig.model).toBe('qwen2.5:7b');
    // 不得残留字面量点号键 / no literal dotted keys remain
    expect(Object.keys(obj)).not.toContain('badgeVisibility.recent');
    expect(Object.keys(obj)).not.toContain('llmConfig.model');
  });

  test('空补丁不改变对象 / empty patch is a no-op', () => {
    const obj = { a: 1 };
    applyPatch(obj, {});
    expect(obj).toEqual({ a: 1 });
  });
});

// ============ 并入：详情页网址索引（v7.0.2，v7.0.5 合并自 test-url-index） ============
const idxMod = await import(new URL('../../background/storage/url-index.js', import.meta.url).href);

describe('url-index 详情页网址索引（v7.0.2，v7.0.5 合并自 test-url-index）', () => {
  beforeAll(async () => {
    storage._reset({});
    await idxMod.resetUrlIndex();
  });

  test('set 后 get 命中', async () => {
    await idxMod.setUrlAppId('https://www.gamer520.com/109515.html', 3764200);
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/109515.html')).toEqual(3764200);
  });

  test('URL 规范化：hash/query 不影响命中（同一页面同一缓存）', async () => {
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/109515.html#comment')).toEqual(3764200);
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/109515.html?from=nav')).toEqual(3764200);
  });

  test('无记录返回 null', async () => {
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/999999.html')).toEqual(null);
    expect(await idxMod.getAppIdByUrl('')).toEqual(null);
  });

  test('覆盖更新：同一 URL 重新匹配后指向新 appId', async () => {
    await idxMod.setUrlAppId('https://www.gamer520.com/109515.html', 4021140);
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/109515.html')).toEqual(4021140);
    await idxMod.setUrlAppId('https://www.gamer520.com/109515.html', 3764200);
  });

  test('reset 清空', async () => {
    await idxMod.resetUrlIndex();
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/109515.html')).toEqual(null);
  });
});

// ============ v14.29.0：同站冲突检测 + 仲裁写入（逻辑不变式防线） ============
// 不变式：同站点两个不同页面在逻辑上至多一侧指向同一款游戏——两页标题检索
// 命中同一 appId 时至少一侧错配（用户实证：xianyudanji.gg/107968.html 与
// /107966.html 被匹配到同一 appId）。防线 = 冲突检测（findHostUrlConflict）
// + 仲裁写入（推测不覆盖已有不同绑定；冲突不固化第二侧；确认级才允许换绑）。
describe('url-index 同站冲突检测 + 仲裁写入（v14.29.0）', () => {
  const H = (s) => s; // 测试内直接用可读哈希串（生产侧传 gameKeyOf 产物）

  beforeAll(async () => {
    storage._reset({});
    await idxMod.resetUrlIndex();
    // 预置：xianyudanji 107968 → 1245620（哈希 hA）；gamer520 109515 → 3764200
    await idxMod.setUrlAppIdArbitrated('https://www.xianyudanji.gg/107968.html', 1245620, {
      confidence: 'confirmed',
      titleHash: H('hA')
    });
    await idxMod.setUrlAppIdArbitrated('https://www.gamer520.com/109515.html', 3764200, {
      confidence: 'confirmed',
      titleHash: H('hB')
    });
  });

  test('同站不同页同 appId → 冲突（用户实证 107968/107966 场景）', async () => {
    const c = await idxMod.findHostUrlConflict('https://www.xianyudanji.gg/107966.html', 1245620, H('hC'));
    expect(c).not.toEqual(null);
    expect(c.url).toEqual('https://www.xianyudanji.gg/107968.html');
  });

  test('同标题哈希（同站转载重发）→ 豁免不判冲突', async () => {
    expect(await idxMod.findHostUrlConflict('https://www.xianyudanji.gg/107966.html', 1245620, H('hA'))).toEqual(null);
  });

  test('不同 appId / 同一页 / 跨站同 appId → 均非冲突', async () => {
    expect(await idxMod.findHostUrlConflict('https://www.xianyudanji.gg/107966.html', 999999, H('hC'))).toEqual(null);
    expect(await idxMod.findHostUrlConflict('https://www.xianyudanji.gg/107968.html', 1245620, H('hC'))).toEqual(null);
    // 跨站：同一游戏在另一站有页面是正常收录，不是冲突
    expect(await idxMod.findHostUrlConflict('https://www.gamer520.com/107966.html', 1245620, H('hC'))).toEqual(null);
  });

  test('仲裁写入：fresh 落对象形态，getAppIdByUrl 读回纯 appId', async () => {
    // 4021140 在该 host 无其他页面绑定 → 非冲突，允许首次落绑
    const r = await idxMod.setUrlAppIdArbitrated('https://www.xianyudanji.gg/107966.html', 4021140, {
      confidence: 'confirmed',
      titleHash: H('hC')
    });
    expect(r.written).toEqual(true);
    expect(r.reason).toEqual('fresh');
    expect(await idxMod.getAppIdByUrl('https://www.xianyudanji.gg/107966.html')).toEqual(4021140);
  });

  test('仲裁写入：同站冲突 → 拒绝写入（不固化第二侧）', async () => {
    // 同站另一页也命中 1245620（107968 已绑）→ 冲突拒写
    const r = await idxMod.setUrlAppIdArbitrated('https://www.xianyudanji.gg/107960.html', 1245620, {
      confidence: 'confirmed',
      titleHash: H('hD')
    });
    expect(r.written).toEqual(false);
    expect(r.reason).toEqual('host-conflict');
    expect(await idxMod.getAppIdByUrl('https://www.xianyudanji.gg/107960.html')).toEqual(null);
  });

  test('仲裁写入：推测级不得覆盖已有不同绑定（防漂移钉死）', async () => {
    // gamer520 109515 已绑 3764200；推测级换绑 4021140 → 拒绝且旧绑定保持
    const r = await idxMod.setUrlAppIdArbitrated('https://www.gamer520.com/109515.html', 4021140, {
      confidence: 'suspected',
      titleHash: H('hE')
    });
    expect(r.written).toEqual(false);
    expect(r.reason).toEqual('suspected-keep');
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/109515.html')).toEqual(3764200);
    // 确认级（人工确认/更强证据）→ 允许换绑
    const ok = await idxMod.setUrlAppIdArbitrated('https://www.gamer520.com/109515.html', 4021140, {
      confidence: 'confirmed',
      titleHash: H('hE')
    });
    expect(ok.written).toEqual(true);
    expect(ok.reason).toEqual('confirmed-overwrite');
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/109515.html')).toEqual(4021140);
  });

  test('旧形态兼容：纯值条目读取正常，冲突判定保守参与（无哈希不豁免）', async () => {
    await idxMod.setUrlAppId('https://www.gamer520.com/107960.html', 4021140); // 原语 = 纯值
    expect(await idxMod.getAppIdByUrl('https://www.gamer520.com/107960.html')).toEqual(4021140);
    // 另一 gamer520 页命中 4021140（无哈希可豁免）→ 保守判冲突
    const c = await idxMod.findHostUrlConflict('https://www.gamer520.com/107961.html', 4021140, H('hF'));
    expect(c).not.toEqual(null);
  });
});

// ============ 并入：备份管理（v6.3.0，v7.0.5 合并自 test-backups） ============
const backups = await import(new URL('../../background/storage/backups.js', import.meta.url).href);

describe('备份管理', () => {
  test('创建全量备份（含数据快照与密钥剔除）', async () => {
    storage._reset({
      settings: { enabled: true, maxBackups: 7, llmConfig: { provider: 'local', apiKey: 'sk-secret' } },
      behaviorLog: [{ t: 1000, type: 'view_detail', gameName: '游戏A' }]
    });
    const backup = await backups.createBackup(false);
    expect(!!backup && !!backup.id).toEqual(true);
    expect(backup.manual).toEqual(false);
    expect(backup.modules.includes('settings')).toEqual(true);
    // v9.3.0：默认备份为核心子集——可重建的日志类（behaviorLog）不备份
    expect(backup.modules.includes('behaviorLog')).toEqual(false);
    expect(backup.data.settings.llmConfig.apiKey).toEqual('');
    // 原始存储不受影响（仅备份副本剔除）
    expect(storage._dump().settings.llmConfig.apiKey).toEqual('sk-secret');
    // 显式 moduleKeys 全量备份仍可用
    const full = await backups.createBackup(false, ['settings', 'behaviorLog']);
    expect(full.modules.includes('behaviorLog')).toEqual(true);
    expect(full.data.behaviorLog.length).toEqual(1);
  });

  test('勾选模块备份（moduleKeys 过滤）', async () => {
    storage._reset({ behaviorLog: [{ t: 1 }], gameRegistry: { a: 1 } });
    const backup = await backups.createBackup(true, ['behaviorLog']);
    expect(backup.modules).toEqual(['behaviorLog']);
    expect(backup.data.behaviorLog).toBeDefined();
    expect(backup.data.gameRegistry).toBeUndefined();
  });

  test('备份数量上限裁剪（maxBackups）', async () => {
    storage._reset({ settings: { enabled: true }, behaviorLog: [{ t: 1 }] });
    // settings 有内存缓存，用 saveSettings 走业务路径更新 maxBackups
    const setMod = await import(new URL('../../background/core/settings.js', import.meta.url).href);
    await setMod.saveSettings({ enabled: true, maxBackups: 3 });
    for (let i = 0; i < 5; i++) await backups.createBackup(false);
    const list = await backups.getBackupList();
    expect(list.length).toEqual(3);
  });

  test('恢复备份（安全网备份 + 数据还原）', async () => {
    storage._reset({
      settings: { enabled: true, maxBackups: 7 },
      behaviorLog: [{ t: 1000, type: 'view_detail', gameName: '游戏A' }],
      gameRegistry: { 275850: { cnName: '无人深空' } }
    });
    // v9.3.0：恢复测试显式全量（默认备份为核心子集不含 behaviorLog）
    const backup = await backups.createBackup(false, ['settings', 'behaviorLog', 'gameRegistry']);
    // 修改数据
    await storage._data.set('behaviorLog', [{ t: 9999, type: 'view_detail', gameName: '被改' }]);
    const restored = await backups.restoreBackup(backup.id);
    expect(restored.success).toEqual(true);
    const log = storage._dump().behaviorLog;
    expect(log[0].gameName).toEqual('游戏A'); // 已还原
    // 安全网备份已创建（恢复前的状态被保护）
    const list = await backups.getBackupList();
    expect(list.length >= 2).toEqual(true);
  });

  test('恢复不存在的备份返回失败', async () => {
    storage._reset({ settings: { enabled: true, maxBackups: 7 } });
    const r = await backups.restoreBackup('no-such-id');
    expect(r.success).toEqual(false);
  });

  test('删除备份', async () => {
    storage._reset({ settings: { enabled: true, maxBackups: 7 }, behaviorLog: [{ t: 1 }] });
    const backup = await backups.createBackup(false);
    const r = await backups.deleteBackup(backup.id);
    expect(r.success).toEqual(true);
    const list = await backups.getBackupList();
    expect(list.find((b) => b.id === backup.id)).toBeUndefined();
  });
});

// ============ v7.1.0：缓存命中率分模块统计 ============
console.log('9b. 分模块缓存命中率 getCacheStats');
test('getSteamCacheEntry 带 moduleKey 按模块计数', async () => {
  storage._reset({});
  const scMod = await import(
    new URL('../../background/storage/steam-cache.js', import.meta.url).href + '?t=' + Date.now()
  );
  await scMod.setSteamCacheEntry('100', { appId: 100, name: '测试', positiveRate: 90 });
  await scMod.flushSteamCache();
  // 命中 rating 模块（positiveRate 属 rating 模块）
  const hit = await scMod.getSteamCacheEntry('100', 'rating');
  expect(!!hit).toEqual(true);
  const stats = scMod.getCacheStats();
  expect(stats.modules.rating.hits).toEqual(1);
  expect(stats.modules.rating.misses).toEqual(0);
  // 未命中 rating 模块
  await scMod.getSteamCacheEntry('999', 'rating');
  const stats2 = scMod.getCacheStats();
  expect(stats2.modules.rating.misses).toEqual(1);
  // 不带 moduleKey → 全局计数
  await scMod.getSteamCacheEntry('100');
  const stats3 = scMod.getCacheStats();
  expect(stats3.hits).toEqual(1);
  expect(stats3.modules.rating.hits).toEqual(1); // 分模块不受全局影响
});

// ============ v9.6.0：首次启动优先加载离线备份 ============
test('settings 缺失 + 存在备份 → 自动恢复最新', async () => {
  storage._reset({ settings: { enabled: true, maxBackups: 3 } });
  await backups.createBackup(false, ['settings']);
  storage._data.delete('settings'); // 模拟数据丢失（settings 缺失）
  const r = await backups.restoreLatestIfFresh();
  expect(r.restored).toEqual(true);
  expect(!!storage._dump().settings).toEqual(true);
});
test('settings 已存在 → 跳过恢复', async () => {
  storage._reset({ settings: { enabled: true } });
  await backups.createBackup(false, ['settings']);
  const r = await backups.restoreLatestIfFresh();
  expect(r.restored).toEqual(false);
  expect(r.reason).toEqual('settings-exists');
});
test('无备份 → 跳过恢复', async () => {
  storage._reset({});
  const r = await backups.restoreLatestIfFresh();
  expect(r.restored).toEqual(false);
  expect(r.reason).toEqual('no-backups');
});

// ============ v10.7.1 回归：registry 变更才落盘（写放大防线） ============
describe('registry dirty 语义（v10.7.1 回归）', () => {
  test('未变更的重复 confirm 不再触发落盘', async () => {
    storage._reset();
    regMod.resetRegistry();
    await regMod.recordGameInRegistry('275850', { cnName: '无人深空', enName: "No Man's Sky" });
    await regMod.flushRegistry();
    const ds = (await import(new URL('../../data/data-store.js', import.meta.url).href)).dataStore;
    let writes = 0;
    const orig = ds.writeModule;
    ds.writeModule = async (...args) => {
      writes++;
      return orig.apply(ds, args);
    };
    try {
      // 同 appId 同数据重复 confirm（纯缓存命中场景）→ 不得置 dirty
      await regMod.recordGameInRegistry('275850', { cnName: '无人深空', enName: "No Man's Sky" });
      await regMod.flushRegistry();
      expect(writes).toEqual(0);
    } finally {
      ds.writeModule = orig;
    }
  });

  test('字段实际变更 → 落盘且 lastConfirmed 更新', async () => {
    storage._reset();
    regMod.resetRegistry();
    await regMod.recordGameInRegistry('275850', { cnName: '无人深空' });
    await regMod.flushRegistry();
    const firstTs = (await regMod.getGameRegistryEntry('275850')).lastConfirmed; // 快照数值（内存是活引用）
    await new Promise((r) => setTimeout(r, 5));
    await regMod.recordGameInRegistry('275850', { cnName: '无人深空', type: 'game' });
    await regMod.flushRegistry();
    const ds = (await import(new URL('../../data/data-store.js', import.meta.url).href)).dataStore;
    const persisted = await ds.readModule('gameRegistry');
    expect(persisted && persisted['275850'] && persisted['275850'].type).toEqual('game');
    expect(persisted['275850'].lastConfirmed).toBeGreaterThan(firstTs);
  });
});

// ============ v10.7.1 回归：备份单源闭环（幽灵键排除 + legacy 键纳入与还原） ============
describe('备份 legacy 键（v10.7.1 回归）', () => {
  test('默认备份不含幽灵键 behavior，含 legacy manualMappings 快照', async () => {
    storage._reset({
      settings: { enabled: true, maxBackups: 7 },
      manualMappings: { 游戏A: '12345' }
    });
    const backup = await backups.createBackup(false);
    expect(backup.modules.includes('behavior')).toEqual(false); // 幽灵键永不出现
    expect(backup.data.manualMappings && backup.data.manualMappings['游戏A']).toEqual('12345');
  });

  test('还原备份时 legacy 键写回 storage.local', async () => {
    storage._reset({
      settings: { enabled: true, maxBackups: 7 },
      manualMappings: { 游戏A: '12345' }
    });
    const backup = await backups.createBackup(false);
    // 模拟数据丢失（manualMappings 被清）——保留备份记录本身（backups 键）
    storage._reset({ settings: { enabled: true }, backups: storage._dump().backups });
    const r = await backups.restoreBackup(backup.id);
    expect(r.success).toEqual(true);
    expect(storage._dump().manualMappings && storage._dump().manualMappings['游戏A']).toEqual('12345');
  });
});

// ============ v10.8 B-2：保存侧数值范围钳制 ============
describe('clampNumericSettings（B-2 纵深防御）', () => {
  test('越界值回默认、界内值保留、非数值跳过', async () => {
    const setMod = await import(new URL('../../background/core/settings.js', import.meta.url).href);
    const clamped = setMod.clampNumericSettings({
      ratingsBatchSize: 999,
      qrImageMaxKb: 1,
      uiThemeNightStart: 25,
      uiThemeNightEnd: 6,
      maxScanLinks: 500,
      redTitleRating: 'x',
      unknownKey: 12345
    });
    expect(clamped.ratingsBatchSize).toEqual(60); // 超上界 → 默认
    expect(clamped.qrImageMaxKb).toEqual(3072); // 低于下界 → 默认
    expect(clamped.uiThemeNightStart).toEqual(19);
    expect(clamped.uiThemeNightEnd).toEqual(6); // 界内保留
    expect(clamped.maxScanLinks).toEqual(500); // 界内保留
    expect(clamped.redTitleRating).toEqual('x'); // 非数值跳过（类型回退归 deepMerge）
    expect(clamped.unknownKey).toEqual(12345); // 未知键透传
  });
});

// ============ v14.11 B7：flush 快照式脏标记（报告 D P1-3 丢失窗口） ============
test('flush 期间并发写入的模块保留脏标记（下次 flush 收走）', async () => {
  storage._reset({});
  const scMod = await import(new URL('../../background/storage/steam-cache.js', import.meta.url).href + '?t=flushsnap');
  await scMod.setSteamCacheEntry('200', { appId: 200, name: '首批', positiveRate: 80 });
  // 拦截 writeModule：首批写入落盘的"await 窗口"内并发更新同一模块
  // 注意：data-store 必须与 steam-cache 的依赖图同实例（无 ?t=——query 会
  // 实例分裂，拦截打在影子实例上）
  const dsMod = await import(new URL('../../data/data-store.js', import.meta.url).href);
  // rating 模块走追加式落盘（v14 B7 appendModuleEntries）——拦截两路写
  const origAppend = dsMod.dataStore.appendModuleEntries.bind(dsMod.dataStore);
  const origWrite = dsMod.dataStore.writeModule.bind(dsMod.dataStore);
  let intercepted = false;
  const poke = async () => {
    if (intercepted) return;
    intercepted = true;
    // flush 在途——并发 setSteamCacheEntry（真实时序：评分批次并发写缓存）
    await scMod.setSteamCacheEntry('201', { appId: 201, name: '并发写', positiveRate: 70 });
  };
  dsMod.dataStore.appendModuleEntries = async (key, entries) => {
    const r = await origAppend(key, entries);
    await poke();
    return r;
  };
  dsMod.dataStore.writeModule = async (key, data) => {
    const r = await origWrite(key, data);
    await poke();
    return r;
  };
  await scMod.flushSteamCache();
  dsMod.dataStore.appendModuleEntries = origAppend;
  dsMod.dataStore.writeModule = origWrite;
  // 并发写入的模块必须保留脏标记：手动触发二次 flush 后落盘
  await scMod.flushSteamCache();
  const hit = await scMod.getSteamCacheEntry('201', 'rating');
  expect(!!hit, '并发写条目应已落盘并可读回').toEqual(true);
});
