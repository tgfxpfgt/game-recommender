import { test, expect } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：消息契约校验 / Message Contract Tests
 *
 * v4.0.0：验证 validateMessage 对 9 个高风险 action 的入参校验
 * （白名单 type、必填字段、数字 appId、类型约束），未契约化 action 放行。
 * Verifies validateMessage for the 9 high-risk actions (type whitelist,
 * required fields, numeric appId, type constraints); uncovered actions pass.
 */

const mod = await import(
  new URL('../../background/core/message-contract.js', import.meta.url).href + '?t=' + Date.now()
);
const { validateMessage } = mod;

test('合法 view_detail', () => {
  expect(validateMessage('TRACK_EVENT', { data: { type: 'view_detail', gameName: '游戏A' } }).ok).toEqual(true);
});
test('合法 view_list（无 gameName）', () => {
  expect(validateMessage('TRACK_EVENT', { data: { type: 'view_list', itemCount: 5 } }).ok).toEqual(true);
});
test('合法 steam_tags_update（keywords 数组）', () => {
  expect(
    validateMessage('TRACK_EVENT', { data: { type: 'steam_tags_update', gameName: '游戏B', keywords: ['RPG'] } }).ok
  ).toEqual(true);
});
test('未知 type 拒绝', () => {
  expect(validateMessage('TRACK_EVENT', { data: { type: 'hack' } }).ok).toEqual(false);
});
test('view_detail 缺 gameName 拒绝', () => {
  expect(validateMessage('TRACK_EVENT', { data: { type: 'view_detail' } }).ok).toEqual(false);
});
test('gameName 超 200 拒绝', () => {
  expect(validateMessage('TRACK_EVENT', { data: { type: 'click_detail', gameName: 'x'.repeat(201) } }).ok).toEqual(
    false
  );
});
test('keywords 非数组拒绝', () => {
  expect(
    validateMessage('TRACK_EVENT', { data: { type: 'click_download', gameName: 'A', keywords: 'RPG' } }).ok
  ).toEqual(false);
});
test('data 缺失拒绝', () => {
  expect(validateMessage('TRACK_EVENT', {}).ok).toEqual(false);
});
test('data 为数组拒绝', () => {
  expect(validateMessage('TRACK_EVENT', { data: [1, 2] }).ok).toEqual(false);
});

test('SEARCH_STEAM 合法', () => {
  expect(validateMessage('SEARCH_STEAM', { gameName: '艾尔登法环' }).ok).toEqual(true);
});
test('SEARCH_STEAM 空名拒绝', () => {
  expect(validateMessage('SEARCH_STEAM', { gameName: '  ' }).ok).toEqual(false);
});
test('SEARCH_STEAM 缺名拒绝', () => {
  expect(validateMessage('SEARCH_STEAM', {}).ok).toEqual(false);
});
test('REFRESH_STEAM_CACHE 合法', () => {
  expect(validateMessage('REFRESH_STEAM_CACHE', { gameName: '游戏' }).ok).toEqual(true);
});
test('REFRESH_STEAM_CACHE 缺名拒绝', () => {
  expect(validateMessage('REFRESH_STEAM_CACHE', {}).ok).toEqual(false);
});

test('GET_STEAM_BY_APPID 合法', () => {
  expect(validateMessage('GET_STEAM_BY_APPID', { appId: '275850' }).ok).toEqual(true);
});
test('GET_STEAM_BY_APPID 非数字拒绝', () => {
  expect(validateMessage('GET_STEAM_BY_APPID', { appId: 'abc' }).ok).toEqual(false);
});
test('GET_STEAM_BY_APPID 缺 appId 拒绝', () => {
  expect(validateMessage('GET_STEAM_BY_APPID', {}).ok).toEqual(false);
});
test('GET_STEAM_BY_APPID 超长拒绝', () => {
  expect(validateMessage('GET_STEAM_BY_APPID', { appId: '12345678901' }).ok).toEqual(false);
});
test('SAVE_MANUAL_MAPPING 合法', () => {
  expect(validateMessage('SAVE_MANUAL_MAPPING', { gameName: '游戏', appId: '123' }).ok).toEqual(true);
});
test('SAVE_MANUAL_MAPPING 缺 gameName 拒绝', () => {
  expect(validateMessage('SAVE_MANUAL_MAPPING', { appId: '123' }).ok).toEqual(false);
});
test('SAVE_MANUAL_MAPPING 非数字 appId 拒绝', () => {
  expect(validateMessage('SAVE_MANUAL_MAPPING', { gameName: '游戏', appId: '12x' }).ok).toEqual(false);
});

test('RESTORE_BACKUP 合法', () => {
  expect(validateMessage('RESTORE_BACKUP', { backupId: 'uuid-123' }).ok).toEqual(true);
});
test('RESTORE_BACKUP 缺 backupId 拒绝', () => {
  expect(validateMessage('RESTORE_BACKUP', {}).ok).toEqual(false);
});
test('DELETE_BACKUP 缺 backupId 拒绝', () => {
  expect(validateMessage('DELETE_BACKUP', {}).ok).toEqual(false);
});
test('CLAIM_FREE_GAME 合法', () => {
  expect(validateMessage('CLAIM_FREE_GAME', { gameId: 'epic-999' }).ok).toEqual(true);
});
test('CLAIM_FREE_GAME 缺 gameId 拒绝', () => {
  expect(validateMessage('CLAIM_FREE_GAME', {}).ok).toEqual(false);
});

test('SAVE_SETTINGS 合法', () => {
  expect(validateMessage('SAVE_SETTINGS', { settings: { enabled: true } }).ok).toEqual(true);
});
test('SAVE_SETTINGS 数组拒绝', () => {
  expect(validateMessage('SAVE_SETTINGS', { settings: [1] }).ok).toEqual(false);
});
test('SAVE_SETTINGS 缺 settings 拒绝', () => {
  expect(validateMessage('SAVE_SETTINGS', {}).ok).toEqual(false);
});
test('未契约化 action 放行', () => {
  expect(validateMessage('GET_STATS', {}).ok).toEqual(true);
});
test('未知 action 默认拒绝（fail-closed，v10.5.0 P2-D）', () => {
  const r = validateMessage('NO_SUCH_ACTION', {});
  expect(r.ok).toEqual(false);
  expect(String(r.error || '').includes('未契约化')).toEqual(true);
});
test('null 消息放行到分发层（missing action）', () => {
  expect(validateMessage('GET_STATS', null).ok).toEqual(true);
});

test('GET_RECOMMENDATIONS 合法', () => {
  expect(validateMessage('GET_RECOMMENDATIONS', { games: [{ name: '游戏A', url: 'x', appId: 1 }] }).ok).toEqual(true);
});
test('GET_RECOMMENDATIONS 空数组合法', () => {
  expect(validateMessage('GET_RECOMMENDATIONS', { games: [] }).ok).toEqual(true);
});
test('GET_RECOMMENDATIONS 非数组拒绝', () => {
  expect(validateMessage('GET_RECOMMENDATIONS', {}).ok).toEqual(false);
});
test('GET_RECOMMENDATIONS 缺 name 拒绝', () => {
  expect(validateMessage('GET_RECOMMENDATIONS', { games: [{ appId: 1 }] }).ok).toEqual(false);
});
test('GET_STEAM_RATINGS 合法', () => {
  expect(validateMessage('GET_STEAM_RATINGS', { names: ['游戏A'], imageData: {} }).ok).toEqual(true);
});
test('GET_STEAM_RATINGS 空数组合法', () => {
  expect(validateMessage('GET_STEAM_RATINGS', { names: [] }).ok).toEqual(true);
});
test('GET_STEAM_RATINGS 非数组拒绝', () => {
  expect(validateMessage('GET_STEAM_RATINGS', {}).ok).toEqual(false);
});
test('PREFETCH_STEAM_RATINGS 合法', () => {
  expect(validateMessage('PREFETCH_STEAM_RATINGS', { names: ['A'], appIds: {} }).ok).toEqual(true);
});
test('CLEAR_CACHE_FOR_PAGE 合法', () => {
  expect(validateMessage('CLEAR_CACHE_FOR_PAGE', { names: ['A'], appIds: ['123'] }).ok).toEqual(true);
});
test('CLEAR_CACHE_FOR_PAGE 缺 appIds 拒绝', () => {
  expect(validateMessage('CLEAR_CACHE_FOR_PAGE', { names: [] }).ok).toEqual(false);
});
test('GET_GAME_CACHE_LIST 合法', () => {
  expect(validateMessage('GET_GAME_CACHE_LIST', { keyword: 'RPG', minRating: 70, page: 1 }).ok).toEqual(true);
});
test('GET_GAME_CACHE_LIST 空参合法', () => {
  expect(validateMessage('GET_GAME_CACHE_LIST', {}).ok).toEqual(true);
});
test('GET_GAME_CACHE_LIST 非法 minRating 拒绝', () => {
  expect(validateMessage('GET_GAME_CACHE_LIST', { minRating: 'x' }).ok).toEqual(false);
});
test('SEARCH_STEAM_CANDIDATES 合法', () => {
  expect(validateMessage('SEARCH_STEAM_CANDIDATES', { gameName: '游戏' }).ok).toEqual(true);
});
test('SEARCH_STEAM_CANDIDATES 缺名拒绝', () => {
  expect(validateMessage('SEARCH_STEAM_CANDIDATES', {}).ok).toEqual(false);
});
test('SEARCH_DOWNLOAD_SITES 合法', () => {
  expect(validateMessage('SEARCH_DOWNLOAD_SITES', { gameName: '游戏', appId: 123 }).ok).toEqual(true);
});
test('SEARCH_DOWNLOAD_SITES 缺名拒绝', () => {
  expect(validateMessage('SEARCH_DOWNLOAD_SITES', {}).ok).toEqual(false);
});
test('RECORD_DOWNLOAD_URLS_BATCH 合法', () => {
  expect(
    validateMessage('RECORD_DOWNLOAD_URLS_BATCH', {
      data: { domain: 'x', entries: [{ appId: 123, url: 'https://x' }] }
    }).ok
  ).toEqual(true);
});
test('RECORD_DOWNLOAD_URLS_BATCH 空 entries 合法', () => {
  expect(validateMessage('RECORD_DOWNLOAD_URLS_BATCH', { data: { entries: [] } }).ok).toEqual(true);
});
test('RECORD_DOWNLOAD_URLS_BATCH 缺 data 拒绝', () => {
  expect(validateMessage('RECORD_DOWNLOAD_URLS_BATCH', {}).ok).toEqual(false);
});
test('GET_DOWNLOAD_HISTORY 空参合法', () => {
  expect(validateMessage('GET_DOWNLOAD_HISTORY', {}).ok).toEqual(true);
});
test('GET_DOWNLOAD_HISTORY 带名合法', () => {
  expect(validateMessage('GET_DOWNLOAD_HISTORY', { gameName: '游戏' }).ok).toEqual(true);
});
test('GET_RUNTIME_LOGS limit 合法', () => {
  expect(validateMessage('GET_RUNTIME_LOGS', { limit: 200 }).ok).toEqual(true);
});
test('GET_RUNTIME_LOGS limit 超界拒绝', () => {
  expect(validateMessage('GET_RUNTIME_LOGS', { limit: 99999 }).ok).toEqual(false);
});
test('GET_OUTBOUND_AUDIT 空参合法', () => {
  expect(validateMessage('GET_OUTBOUND_AUDIT', {}).ok).toEqual(true);
});
test('HEAL_REGISTRY_NAMES 空参合法（调用方不发 msg）', () => {
  expect(validateMessage('HEAL_REGISTRY_NAMES', {}).ok).toEqual(true);
});
test('GET_FREE_GAMES force 合法', () => {
  expect(validateMessage('GET_FREE_GAMES', { force: true }).ok).toEqual(true);
});
test('GET_FREE_GAMES force 非布尔拒绝', () => {
  expect(validateMessage('GET_FREE_GAMES', { force: 'yes' }).ok).toEqual(false);
});
test('EXPORT_DATA moduleKeys 合法', () => {
  expect(validateMessage('EXPORT_DATA', { moduleKeys: ['behaviorLog'] }).ok).toEqual(true);
});
test('EXPORT_DATA 无 moduleKeys 合法', () => {
  expect(validateMessage('EXPORT_DATA', {}).ok).toEqual(true);
});
test('EXPORT_DATA moduleKeys 非数组拒绝', () => {
  expect(validateMessage('EXPORT_DATA', { moduleKeys: 'behaviorLog' }).ok).toEqual(false);
});
test('RESTORE_BACKUP 带 moduleKeys 合法', () => {
  expect(validateMessage('RESTORE_BACKUP', { backupId: 'b-1', moduleKeys: ['settings'] }).ok).toEqual(true);
});
test('RESTORE_BACKUP 缺 backupId 仍拒绝', () => {
  expect(validateMessage('RESTORE_BACKUP', { moduleKeys: ['settings'] }).ok).toEqual(false);
});

test('RESET_SETTINGS 合法', () => {
  expect(validateMessage('RESET_SETTINGS', {}).ok).toEqual(true);
});
test('CLEAR_DATA 合法', () => {
  expect(validateMessage('CLEAR_DATA', {}).ok).toEqual(true);
});
test('CLEAR_RUNTIME_LOGS 合法', () => {
  expect(validateMessage('CLEAR_RUNTIME_LOGS', {}).ok).toEqual(true);
});
test('CLEAR_OUTBOUND_AUDIT 合法', () => {
  expect(validateMessage('CLEAR_OUTBOUND_AUDIT', {}).ok).toEqual(true);
});
test('CLEAR_GAME_CACHE 合法', () => {
  expect(validateMessage('CLEAR_GAME_CACHE', {}).ok).toEqual(true);
});
test('DELETE_ADAPTER_RULES 合法', () => {
  expect(validateMessage('DELETE_ADAPTER_RULES', {}).ok).toEqual(true);
});
test('CLEAN_EXPIRED_CACHE 合法', () => {
  expect(validateMessage('CLEAN_EXPIRED_CACHE', {}).ok).toEqual(true);
});
test('DELETE_GAME_CACHE_ENTRY 合法', () => {
  expect(validateMessage('DELETE_GAME_CACHE_ENTRY', { appId: '275850' }).ok).toEqual(true);
});
test('DELETE_GAME_CACHE_ENTRY 非数字拒绝', () => {
  expect(validateMessage('DELETE_GAME_CACHE_ENTRY', { appId: 'x' }).ok).toEqual(false);
});
test('DELETE_GAME_CACHE_ENTRY 缺 appId 拒绝', () => {
  expect(validateMessage('DELETE_GAME_CACHE_ENTRY', {}).ok).toEqual(false);
});
test('REFRESH_GAME_CACHE_ENTRY 合法', () => {
  expect(validateMessage('REFRESH_GAME_CACHE_ENTRY', { appId: '123' }).ok).toEqual(true);
});
test('REFRESH_GAME_CACHE_ENTRY 非数字拒绝', () => {
  expect(validateMessage('REFRESH_GAME_CACHE_ENTRY', { appId: 'abc' }).ok).toEqual(false);
});
test('CACHE_STEAM_PAGE 合法（带可选 gameName）', () => {
  expect(validateMessage('CACHE_STEAM_PAGE', { appId: '1', gameName: '游戏' }).ok).toEqual(true);
});
test('CACHE_STEAM_PAGE 缺 appId 拒绝', () => {
  expect(validateMessage('CACHE_STEAM_PAGE', { gameName: '游戏' }).ok).toEqual(false);
});
test('TRACK_DOWNLOAD_SITE_VISIT 合法', () => {
  expect(
    validateMessage('TRACK_DOWNLOAD_SITE_VISIT', {
      data: { appId: 123, url: 'https://xdgame.com/1.html', domain: 'xdgame.com' }
    }).ok
  ).toEqual(true);
});
test('TRACK_DOWNLOAD_SITE_VISIT 缺 url 拒绝', () => {
  expect(validateMessage('TRACK_DOWNLOAD_SITE_VISIT', { data: { appId: 123 } }).ok).toEqual(false);
});
test('TRACK_DOWNLOAD_SITE_VISIT 缺 data 拒绝', () => {
  expect(validateMessage('TRACK_DOWNLOAD_SITE_VISIT', {}).ok).toEqual(false);
});
test('SAVE_ADAPTER_RULES 合法', () => {
  expect(validateMessage('SAVE_ADAPTER_RULES', { rules: { version: 1, sites: [] } }).ok).toEqual(true);
});
test('SAVE_ADAPTER_RULES 非对象拒绝', () => {
  expect(validateMessage('SAVE_ADAPTER_RULES', { rules: 'x' }).ok).toEqual(false);
});
test('REPORT_WRONG_APPID 合法（appId + gameName）', () => {
  expect(validateMessage('REPORT_WRONG_APPID', { appId: '730', gameName: '游戏' }).ok).toEqual(true);
});
test('REPORT_WRONG_APPID 仅 gameName 合法', () => {
  expect(validateMessage('REPORT_WRONG_APPID', { gameName: '游戏' }).ok).toEqual(true);
});
test('REPORT_WRONG_APPID 全空拒绝', () => {
  expect(validateMessage('REPORT_WRONG_APPID', {}).ok).toEqual(false);
});
test('REPORT_WRONG_APPID 非数字 appId 拒绝', () => {
  expect(validateMessage('REPORT_WRONG_APPID', { appId: 'x', gameName: '游戏' }).ok).toEqual(false);
});

test('GET_SETTINGS 合法', () => {
  expect(validateMessage('GET_SETTINGS', {}).ok).toEqual(true);
});
test('GET_STATS 合法', () => {
  expect(validateMessage('GET_STATS', {}).ok).toEqual(true);
});
test('GET_STEAM_RECOMMENDATIONS 合法', () => {
  expect(validateMessage('GET_STEAM_RECOMMENDATIONS', {}).ok).toEqual(true);
});
test('GET_DATA_MODULES 合法', () => {
  expect(validateMessage('GET_DATA_MODULES', {}).ok).toEqual(true);
});
test('GET_BACKUPS 合法', () => {
  expect(validateMessage('GET_BACKUPS', {}).ok).toEqual(true);
});
test('GET_ADAPTER_RULES 合法', () => {
  expect(validateMessage('GET_ADAPTER_RULES', {}).ok).toEqual(true);
});
test('GET_API_STATUS 合法', () => {
  expect(validateMessage('GET_API_STATUS', {}).ok).toEqual(true);
});
test('EXPORT_LOGS 合法', () => {
  expect(validateMessage('EXPORT_LOGS', {}).ok).toEqual(true);
});
test('GET_TRENDS day 合法', () => {
  expect(validateMessage('GET_TRENDS', { granularity: 'day' }).ok).toEqual(true);
});
test('GET_TRENDS week 合法', () => {
  expect(validateMessage('GET_TRENDS', { granularity: 'week' }).ok).toEqual(true);
});
test('GET_TRENDS 缺参合法（默认 day）', () => {
  expect(validateMessage('GET_TRENDS', {}).ok).toEqual(true);
});
test('GET_TRENDS 非法 granularity 拒绝', () => {
  expect(validateMessage('GET_TRENDS', { granularity: 'month' }).ok).toEqual(false);
});

// v10.5.0 P2-B：SAVE_SETTINGS.weights 值必须是有限数值
test('SAVE_SETTINGS 合法权重', () => {
  expect(validateMessage('SAVE_SETTINGS', { settings: { weights: { clickRate: 0.2, heat: 0.1 } } }).ok).toEqual(true);
});
test('SAVE_SETTINGS 无 weights 仍合法', () => {
  expect(validateMessage('SAVE_SETTINGS', { settings: { theme: 'dark' } }).ok).toEqual(true);
});
test('SAVE_SETTINGS 字符串权重被拒', () => {
  expect(validateMessage('SAVE_SETTINGS', { settings: { weights: { clickRate: '0.5' } } }).ok).toEqual(false);
});
test('SAVE_SETTINGS 非有限权重（Infinity）被拒', () => {
  expect(validateMessage('SAVE_SETTINGS', { settings: { weights: { heat: Infinity } } }).ok).toEqual(false);
});

// v10.7.1 P1 回归：FETCH_IMAGE_DATA_URL 契约——原正则排除 '/' 导致一切带路径
// 的图片 URL（即全部真实二维码图）被拒、跨域解码失效；此处钉死修复
test('FETCH_IMAGE_DATA_URL 带路径 https 图 URL 合法（P1 回归钉死）', () => {
  expect(validateMessage('FETCH_IMAGE_DATA_URL', { url: 'https://cdn.example.com/path/qr.png' }).ok).toEqual(true);
});
test('FETCH_IMAGE_DATA_URL 查询串/锚点清除后的路径仍合法', () => {
  expect(
    validateMessage('FETCH_IMAGE_DATA_URL', {
      url: 'https://img.gamers520.com/wp-content/uploads/2024/05/qr.jpg'
    }).ok
  ).toEqual(true);
});
test('FETCH_IMAGE_DATA_URL http 拒绝', () => {
  expect(validateMessage('FETCH_IMAGE_DATA_URL', { url: 'http://cdn.example.com/a.png' }).ok).toEqual(false);
});
test('FETCH_IMAGE_DATA_URL 缺 url 拒绝', () => {
  expect(validateMessage('FETCH_IMAGE_DATA_URL', {}).ok).toEqual(false);
});
test('FETCH_IMAGE_DATA_URL 带空白 URL 拒绝', () => {
  expect(validateMessage('FETCH_IMAGE_DATA_URL', { url: 'https://cdn.example.com/a b.png' }).ok).toEqual(false);
});
test('FETCH_IMAGE_DATA_URL maxKb 预留参数界内合法', () => {
  expect(validateMessage('FETCH_IMAGE_DATA_URL', { url: 'https://x.com/a.png', maxKb: 2048 }).ok).toEqual(true);
});
test('FETCH_IMAGE_DATA_URL maxKb 超界拒绝', () => {
  expect(validateMessage('FETCH_IMAGE_DATA_URL', { url: 'https://x.com/a.png', maxKb: 40000 }).ok).toEqual(false);
});

// ============ v10.9：新窄化 action 与空串豁免 ============
test('SAVE_RATING_FILTER_CFG 合法载荷', () => {
  expect(validateMessage('SAVE_RATING_FILTER_CFG', { enabled: true, minRating: 60 }).ok).toEqual(true);
  expect(validateMessage('SAVE_RATING_FILTER_CFG', { enabled: false, minRating: 0 }).ok).toEqual(true);
});
test('SAVE_RATING_FILTER_CFG 越界/异型拒绝', () => {
  expect(validateMessage('SAVE_RATING_FILTER_CFG', { enabled: true, minRating: 120 }).ok).toEqual(false);
  expect(validateMessage('SAVE_RATING_FILTER_CFG', { enabled: 'yes', minRating: 60 }).ok).toEqual(false);
  expect(validateMessage('SAVE_RATING_FILTER_CFG', {}).ok).toEqual(false);
});
test('REPORT_WRONG_APPID 空串 appId 视同缺省（v10.9 豁免）', () => {
  expect(validateMessage('REPORT_WRONG_APPID', { appId: '', gameName: '游戏' }).ok).toEqual(true);
  expect(validateMessage('REPORT_WRONG_APPID', { appId: '' }).ok).toEqual(false); // 全空仍拒
});
test('GET_ITAD_LOWEST 合法（v10.9 白名单修复的契约侧回归锚）', () => {
  expect(validateMessage('GET_ITAD_LOWEST', { appId: '1213700' }).ok).toEqual(true);
  expect(validateMessage('GET_ITAD_LOWEST', {}).ok).toEqual(false);
});

// ============ v14.43.1（复审 P3-3）：TEST_LLM_CONNECTION（设置页"测试连接"走后台）============
test('TEST_LLM_CONNECTION 三种 provider + http(s) 端点合法', () => {
  expect(
    validateMessage('TEST_LLM_CONNECTION', {
      provider: 'local',
      endpoint: 'http://localhost:11434/api/generate',
      model: 'qwen'
    }).ok
  ).toEqual(true);
  expect(
    validateMessage('TEST_LLM_CONNECTION', {
      provider: 'openai',
      endpoint: 'https://api.example.com/v1/chat/completions',
      apiKey: 'sk-x',
      model: 'gpt'
    }).ok
  ).toEqual(true);
  expect(validateMessage('TEST_LLM_CONNECTION', { provider: 'custom', endpoint: 'https://x.y/z' }).ok).toEqual(true);
});
test('TEST_LLM_CONNECTION 异型拒绝（provider 白名单 / 非 URL / 超长密钥）', () => {
  expect(validateMessage('TEST_LLM_CONNECTION', { provider: 'evil', endpoint: 'https://x.y/z' }).ok).toEqual(false);
  expect(validateMessage('TEST_LLM_CONNECTION', { provider: 'openai', endpoint: 'not a url' }).ok).toEqual(false);
  expect(
    validateMessage('TEST_LLM_CONNECTION', { provider: 'openai', endpoint: 'https://x.y/z', apiKey: 'k'.repeat(501) })
      .ok
  ).toEqual(false);
  expect(validateMessage('TEST_LLM_CONNECTION', {}).ok).toEqual(false);
});
test('TEST_LLM_CONNECTION 不对内容侧开放（仅扩展页）', () => {
  expect(mod.CONTENT_ALLOWED_ACTIONS.has('TEST_LLM_CONNECTION')).toEqual(false);
});

// ============ v10.9.1：IMPORT_DATA 大载荷契约收紧（关 fail-open 面）============
test('IMPORT_DATA 缺 data 拒绝（此前放行到 handler）', () => {
  expect(validateMessage('IMPORT_DATA', {}).ok).toEqual(false);
  expect(validateMessage('IMPORT_DATA', { moduleKeys: ['settings'] }).ok).toEqual(false);
});
test('IMPORT_DATA 合法形态（data 对象 + 可选 moduleKeys）', () => {
  expect(validateMessage('IMPORT_DATA', { data: { format: 'x' } }).ok).toEqual(true);
  expect(validateMessage('IMPORT_DATA', { data: { format: 'x' }, moduleKeys: ['settings'] }).ok).toEqual(true);
  expect(validateMessage('IMPORT_DATA', { data: { format: 'x' }, moduleKeys: 'settings' }).ok).toEqual(false);
});

// ============ v14.19.0：手动主机机型声明（SET_MANUAL_PLATFORM） ============
test('SET_MANUAL_PLATFORM 合法形态', () => {
  expect(validateMessage('SET_MANUAL_PLATFORM', { gameName: '宝可梦传说：阿尔宙斯', platform: 'switch' }).ok).toEqual(
    true
  );
  expect(
    validateMessage('SET_MANUAL_PLATFORM', { gameName: '某游戏', platform: 'emu', rawTitle: '标题|English Name' }).ok
  ).toEqual(true);
});
test('SET_MANUAL_PLATFORM 参数缺失/异型拒绝', () => {
  expect(validateMessage('SET_MANUAL_PLATFORM', {}).ok).toEqual(false); // 缺 gameName+platform
  expect(validateMessage('SET_MANUAL_PLATFORM', { gameName: '某游戏' }).ok).toEqual(false); // 缺 platform
  expect(validateMessage('SET_MANUAL_PLATFORM', { gameName: '', platform: 'switch' }).ok).toEqual(false); // 空 gameName
  expect(validateMessage('SET_MANUAL_PLATFORM', { gameName: '某游戏', platform: 123 }).ok).toEqual(false); // 异型 platform
  expect(validateMessage('SET_MANUAL_PLATFORM', { gameName: '某游戏', platform: 'switch', rawTitle: 9 }).ok).toEqual(
    false
  ); // 异型 rawTitle
});
