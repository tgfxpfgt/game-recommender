import { test, expect, describe, beforeAll, afterAll, vi } from 'vitest';
/**
 * 游戏雷达 Game Radar - 测试：出站审计与限速 / Outbound Audit & Rate Limit Tests
 *
 * v3.4.1：验证 outbound-audit 环形缓冲/统计/限速窗口，以及
 * fetchWithTimeout 的审计接入（成功/网络错误/被拦截/被限速四条路径）。
 * v6.1.1：结构化重写——准备移入 beforeAll/各 test（check 线性脚本的
 * 顶层准备在 vitest 收集阶段全部提前执行，断言运行阶段读到最终状态）。
 * Verifies the audit ring buffer, stats, rate-limit window, and the four
 * fetchWithTimeout audit paths (ok / network error / blocked / rate-limited).
 */

// v14.43.1（复审 P3-3）：节 7 直测 handlers/settings.js 的 TEST_LLM_CONNECTION——
// 该文件静态导入 core/settings.js（→ dataStore → chrome），本套件无 chrome 桩，
// 故把设置模块整体替身（本节只关心探测 handler）。
vi.mock('../../background/core/settings.js', () => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  saveRatingFilterCfg: vi.fn()
}));

// 注意：outbound-audit 必须不带查询参数导入——utils.js 内部以静态 import
// 引用它（无参数 URL），带 ?t= 会生成独立模块实例，审计状态互不可见。
// The audit module must be imported WITHOUT a cache-busting query — utils.js
// references it via a static (parameter-less) import; a ?t= URL would create a
// second module instance whose audit state the tests cannot see.
const mod = await import(new URL('../../background/core/outbound-audit.js', import.meta.url).href);
const utils = await import(new URL('../../background/core/utils.js', import.meta.url).href + '?t=' + Date.now());
// 优化方案 P1-1：LLM 端点准入（?t= 隔离实例，避免与其他套件共享模块状态）
const llm = await import(new URL('../../background/core/llm-client.js', import.meta.url).href + '?t=' + Date.now());
const { AUDIT_MAX, RATE_WINDOW_MS, RATE_MAX, recordOutbound, getOutboundAudit, resetOutboundAudit, checkRateLimit } =
  mod;

// ============ 1. 审计环形缓冲与统计 ============

describe('1. 审计环形缓冲与统计', () => {
  beforeAll(() => {
    resetOutboundAudit();
    recordOutbound('api.steampowered.com', true, 120, 200);
    recordOutbound('store.steampowered.com', false, 0, 0);
    recordOutbound('store.steampowered.com', true, 80, 200);
  });

  test('entries 倒序（最新在前）', () => {
    const r = getOutboundAudit();
    expect(r.entries.map((e) => e.host)).toEqual([
      'store.steampowered.com',
      'store.steampowered.com',
      'api.steampowered.com'
    ]);
  });
  test('统计 total/failed', () => {
    const r = getOutboundAudit();
    expect([r.stats.total, r.stats.failed]).toEqual([3, 1]);
  });
  test('统计 failRate（33%）', () => {
    const r = getOutboundAudit();
    expect(r.stats.failRate).toEqual(33);
  });
  test('每主机聚合（按次数排序）', () => {
    const r = getOutboundAudit();
    expect(r.stats.hosts.map((h) => h.host + ':' + h.count)).toEqual([
      'store.steampowered.com:2',
      'api.steampowered.com:1'
    ]);
  });
  test('主机失败计数', () => {
    const r = getOutboundAudit();
    expect(r.stats.hosts[0].failed).toEqual(1);
  });
  test('limit 截断（取最近 2 条）', () => {
    expect(getOutboundAudit(2).entries.length).toEqual(2);
  });
});

// ============ 2. 环形缓冲上限（超限裁剪最旧） ============

describe('2. 环形缓冲上限（超限裁剪最旧）', () => {
  beforeAll(() => {
    resetOutboundAudit();
    for (let i = 0; i < AUDIT_MAX + 20; i++) recordOutbound('host.example.com', true, 1, 200, 1000 + i);
  });

  test('缓冲不超上限', () => {
    expect(getOutboundAudit().stats.total).toEqual(AUDIT_MAX);
  });
  test('最旧 20 条被裁剪（最早保留第 21 条 t=1020）', () => {
    const all = getOutboundAudit(AUDIT_MAX).entries; // 取全量（默认 limit=100）
    expect(all[all.length - 1].t).toEqual(1020);
  });
  test('最新一条保留（t=1319）', () => {
    const all = getOutboundAudit(AUDIT_MAX).entries;
    expect(all[0].t).toEqual(1319);
  });
});

// ============ 3. 每主机滑动窗口限速 ============

describe('3. 每主机滑动窗口限速', () => {
  test('窗口放行上限与第 RATE_MAX+1 次拒绝', () => {
    resetOutboundAudit();
    const t0 = 1_000_000;
    let allowed = 0;
    for (let i = 0; i < RATE_MAX; i++) if (checkRateLimit('steam.example.com', t0 + i)) allowed++;
    expect(allowed).toEqual(RATE_MAX);
    expect(checkRateLimit('steam.example.com', t0 + RATE_MAX)).toEqual(false);
  });
  test('窗口滑动后恢复（过期时间戳过滤）', () => {
    resetOutboundAudit();
    const t0 = 1_000_000;
    for (let i = 0; i < RATE_MAX; i++) checkRateLimit('steam.example.com', t0 + i);
    expect(checkRateLimit('steam.example.com', t0 + RATE_MAX + RATE_WINDOW_MS)).toEqual(true);
  });
  test('不同主机互不影响', () => {
    resetOutboundAudit();
    const t0 = 1_000_000;
    for (let i = 0; i < RATE_MAX; i++) checkRateLimit('steam.example.com', t0 + i);
    expect(checkRateLimit('other.example.com', t0)).toEqual(true);
  });
  test('reset 后限速计数清空', () => {
    resetOutboundAudit();
    const t0 = 1_000_000;
    for (let i = 0; i < RATE_MAX; i++) checkRateLimit('steam.example.com', t0 + i);
    resetOutboundAudit();
    expect(checkRateLimit('steam.example.com', t0)).toEqual(true);
  });
  test('空 host 不限制', () => {
    resetOutboundAudit();
    const t0 = 1_000_000;
    expect(checkRateLimit('', t0)).toEqual(true);
  });
});

// ============ 4. fetchWithTimeout 审计接入（mock fetch） ============
// 每条路径独立 reset + 独立 mock，test 自包含（无顺序依赖）

describe('4. fetchWithTimeout 审计接入（mock fetch）', () => {
  const realFetch = globalThis.fetch;
  const fakeResp = (status) => ({ status, headers: { has: () => false }, url: 'https://mock.example.com/x' });
  afterAll(() => {
    globalThis.fetch = realFetch;
    resetOutboundAudit();
  });

  test('成功请求返回 200 且审计成功路径', async () => {
    resetOutboundAudit();
    globalThis.fetch = async () => fakeResp(200);
    const resp = await utils.fetchWithTimeout('https://api.example.com/games', {}, 2000);
    expect(resp.status).toEqual(200);
    const a = getOutboundAudit().entries[0];
    expect([a.host, a.ok, a.status]).toEqual(['api.example.com', true, 200]);
  });

  test('网络错误上抛且审计失败路径', async () => {
    resetOutboundAudit();
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    let threw = false;
    try {
      await utils.fetchWithTimeout('https://api.example.com/games', {}, 2000);
    } catch (e) {
      threw = /network down/.test(e.message);
    }
    expect(threw).toEqual(true);
    const a = getOutboundAudit().entries[0];
    expect([a.host, a.ok]).toEqual(['api.example.com', false]);
  });

  test('内网地址被拦截且审计 localhost', async () => {
    resetOutboundAudit();
    let threw = false;
    try {
      await utils.fetchWithTimeout('http://localhost:11434/api/generate', {}, 2000);
    } catch (e) {
      threw = /blocked-url/.test(e.message);
    }
    expect(threw).toEqual(true);
    const a = getOutboundAudit().entries[0];
    expect([a.host, a.ok]).toEqual(['localhost', false]);
  });

  test('超限请求被拒绝且审计失败路径', async () => {
    resetOutboundAudit();
    globalThis.fetch = async () => fakeResp(200);
    for (let i = 0; i < RATE_MAX; i++) await utils.fetchWithTimeout('https://rate.example.com/games', {}, 2000);
    let threw = false;
    try {
      await utils.fetchWithTimeout('https://rate.example.com/games', {}, 2000);
    } catch (e) {
      threw = /rate-limited/.test(e.message);
    }
    expect(threw).toEqual(true);
    const a = getOutboundAudit().entries[0];
    expect(a.ok).toEqual(false);
  });

  test('其他主机不受限速影响', async () => {
    resetOutboundAudit();
    globalThis.fetch = async () => fakeResp(200);
    const resp2 = await utils.fetchWithTimeout('https://other.example.com/games', {}, 2000);
    expect(resp2.status).toEqual(200);
  });
});

// ============ 5. LLM 端点准入（优化方案 P1-1） ============
// openai 兼容分支不得把 Bearer 密钥发往本机/私有地址；本地 Ollama 分支保持放行

describe('5. LLM 端点准入（openai 拒绝私有地址）', () => {
  const realFetch = globalThis.fetch;
  afterAll(() => {
    globalThis.fetch = realFetch;
    resetOutboundAudit();
  });

  const okResp = () => ({
    status: 200,
    ok: true,
    headers: { has: () => false },
    url: 'https://mock.example.com/x',
    json: async () => ({ response: 'local-ok', choices: [{ message: { content: 'remote-ok' } }] })
  });

  test('openai 分支 https 私有 IP 被拒且不发出请求', async () => {
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      return okResp();
    };
    let msg = '';
    try {
      await llm.callLlm({ provider: 'openai', endpoint: 'https://127.0.0.1:8443/v1/chat', apiKey: 'sk-x' }, {}, 2000);
    } catch (e) {
      msg = e.message;
    }
    expect(/llm-endpoint-blocked/.test(msg)).toEqual(true);
    expect(called).toEqual(false);
  });

  test('openai 分支非 https 被拒', async () => {
    let msg = '';
    try {
      await llm.callLlm({ provider: 'openai', endpoint: 'http://api.example.com/v1/chat', apiKey: 'sk-x' }, {}, 2000);
    } catch (e) {
      msg = e.message;
    }
    expect(/llm-endpoint-insecure/.test(msg)).toEqual(true);
  });

  test('openai 分支公网 https 放行并取 choices 文本', async () => {
    globalThis.fetch = async () => okResp();
    const out = await llm.callLlm({ provider: 'openai', endpoint: 'https://api.example.com/v1/chat' }, {}, 2000);
    expect(out).toEqual('remote-ok');
  });

  test('local 分支仍允许本机端点（Ollama 正常用法）', async () => {
    globalThis.fetch = async () => okResp();
    const out = await llm.callLlm({ provider: 'local', endpoint: 'http://localhost:11434/api/generate' }, {}, 2000);
    expect(out).toEqual('local-ok');
  });
});

// ============ 6. v14.43.1（复审 P3-2）：跨源重定向剥离凭据头 ============
// fetchWithTimeout 自 v3.4.1 起手动逐跳跟随重定向（防 302 → 内网 SSRF），但每一跳
// 原样复用调用方 headers——LLM / ITAD 密钥会随跨源 302 发往第三方域。

describe('6. P3-2 跨源重定向剥离凭据头', () => {
  const realFetch = globalThis.fetch;
  afterAll(() => {
    globalThis.fetch = realFetch;
    resetOutboundAudit();
  });

  test('headersForRedirect 纯函数：同源保留 / 跨源剥离凭据类头 / 三种 HeadersInit', () => {
    expect(utils.isSameOriginUrl('https://a.com/x', 'https://a.com/y/z')).toEqual(true);
    expect(utils.isSameOriginUrl('https://a.com/x', 'https://b.com/x')).toEqual(false);
    expect(utils.isSameOriginUrl('https://a.com:8443/x', 'https://a.com/x')).toEqual(false);
    expect(utils.isSameOriginUrl('bad url', 'https://a.com/x')).toEqual(false);
    const obj = { Authorization: 'Bearer k', 'ITAD-API-Key': 'v', 'Content-Type': 'application/json', Accept: '*/*' };
    expect(utils.headersForRedirect(obj, 'https://a.com/x', 'https://a.com/y')).toBe(obj); // 同源原样
    expect(utils.headersForRedirect(obj, 'https://a.com/x', 'https://b.com/y')).toEqual({
      'Content-Type': 'application/json',
      Accept: '*/*'
    });
    // 小写键名（数组形态）同样识别；保留项沿用原键名大小写
    expect(
      utils.headersForRedirect(
        [
          ['x-api-key', 'v'],
          ['x-trace', 't']
        ],
        'https://a.com/',
        'https://b.com/'
      )
    ).toEqual({
      'x-trace': 't'
    });
    expect(utils.headersForRedirect(undefined, 'https://a.com/', 'https://b.com/')).toEqual(undefined);
    expect(utils.headersForRedirect(null, 'https://a.com/', 'https://b.com/')).toEqual(null);
  });

  test('fetchWithTimeout：302 跨源 → 第二跳请求不再携带 Authorization / *-API-Key', async () => {
    resetOutboundAudit();
    /** @type {{url: string, init: any}[]} */
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url: String(url), init });
      if (seen.length === 1) {
        return {
          status: 302,
          ok: false,
          url: String(url),
          headers: {
            has: (/** @type {string} */ k) => k === 'location',
            get: () => 'https://cdn.other.example/landing'
          }
        };
      }
      return fakeRespLike(200, String(url));
    };
    const resp = await utils.fetchWithTimeout(
      'https://api.example.com/probe',
      { headers: { Authorization: 'Bearer sk-secret', 'ITAD-API-Key': 'itad-secret', Accept: 'application/json' } },
      2000
    );
    expect(resp.status).toEqual(200);
    expect(seen.length).toEqual(2);
    expect(seen[0].init.headers).toEqual({
      Authorization: 'Bearer sk-secret',
      'ITAD-API-Key': 'itad-secret',
      Accept: 'application/json'
    });
    expect(seen[1].url).toEqual('https://cdn.other.example/landing');
    expect(seen[1].init.headers).toEqual({ Accept: 'application/json' });
    expect(JSON.stringify(seen[1].init)).not.toMatch(/secret/);
  });

  test('fetchWithTimeout：302 同源 → 请求头原样保留', async () => {
    resetOutboundAudit();
    /** @type {{url: string, init: any}[]} */
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url: String(url), init });
      if (seen.length === 1) {
        return {
          status: 302,
          ok: false,
          url: String(url),
          headers: { has: (/** @type {string} */ k) => k === 'location', get: () => '/v2/probe' }
        };
      }
      return fakeRespLike(200, String(url));
    };
    await utils.fetchWithTimeout('https://same.example.com/probe', { headers: { Authorization: 'Bearer k' } }, 2000);
    expect(seen[1].url).toEqual('https://same.example.com/v2/probe');
    expect(seen[1].init.headers).toEqual({ Authorization: 'Bearer k' });
  });
});

function fakeRespLike(status, url) {
  return { status, ok: status >= 200 && status < 300, headers: { has: () => false }, url };
}

// ============ 7. v14.43.1（复审 P3-3）：LLM 连接测试走后台（与推理链路同准入） ============

describe('7. P3-3 TEST_LLM_CONNECTION 探测（probeLlmConnection + handler）', () => {
  const realFetch = globalThis.fetch;
  const probeResp = (status, url, body) => ({
    status,
    ok: status >= 200 && status < 300,
    headers: { has: () => false },
    url,
    json: async () => body
  });
  beforeAll(() => resetOutboundAudit());
  afterAll(() => {
    globalThis.fetch = realFetch;
    resetOutboundAudit();
  });

  test('openai 分支 http 端点被准入拒绝，且不发请求（页面旧裸 fetch 会照发 Bearer）', async () => {
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      return probeResp(200, 'https://api.example.com/v1/chat', {});
    };
    let msg = '';
    try {
      await llm.probeLlmConnection(
        { provider: 'openai', endpoint: 'http://api.example.com/v1/chat', apiKey: 'sk-x' },
        2000
      );
    } catch (e) {
      msg = e.message;
    }
    expect(/llm-endpoint-insecure/.test(msg)).toEqual(true);
    expect(called).toEqual(false);
  });

  test('local 分支探测 GET /api/tags 且允许本机地址', async () => {
    /** @type {{url: string, init: any}[]} */
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url: String(url), init });
      return probeResp(200, String(url), { models: [{ name: 'qwen2.5:latest' }] });
    };
    const r = await llm.probeLlmConnection(
      { provider: 'local', endpoint: 'http://localhost:11434/api/generate', model: 'qwen' },
      2000
    );
    expect(r.ok).toEqual(true);
    expect(r.data.models[0].name).toEqual('qwen2.5:latest');
    expect(seen[0].url).toEqual('http://localhost:11434/api/tags');
    expect(seen[0].init.method).toEqual('GET');
    expect(seen[0].init.allowPrivateHosts).toEqual(true);
    expect(seen[0].init.headers).toEqual(undefined);
  });

  test('openai 分支公网 https：POST + Bearer + max_tokens=5，返回 {ok,status,data}', async () => {
    /** @type {{url: string, init: any}[]} */
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url: String(url), init });
      return probeResp(200, String(url), { response: 'local-ok', choices: [{ message: { content: 'remote-ok' } }] });
    };
    const r = await llm.probeLlmConnection(
      { provider: 'openai', endpoint: 'https://api.example.com/v1/chat', apiKey: 'sk-x', model: 'gpt' },
      2000
    );
    expect(r).toEqual({
      ok: true,
      status: 200,
      data: { response: 'local-ok', choices: [{ message: { content: 'remote-ok' } }] }
    });
    expect(seen[0].init.method).toEqual('POST');
    expect(seen[0].init.headers.Authorization).toEqual('Bearer sk-x');
    expect(JSON.parse(seen[0].init.body)).toEqual({
      model: 'gpt',
      temperature: 0,
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 5
    });
  });

  test('handler：成功 → success:true 透传 ok/status/data；准入拒绝 → success:false + 可读 error', async () => {
    const { settingsHandlers } = await import(
      new URL('../../background/handlers/settings.js', import.meta.url).href + '?t=' + Date.now()
    );
    globalThis.fetch = async (url) => probeResp(401, String(url), { error: { message: 'bad key' } });
    const bad = await settingsHandlers.TEST_LLM_CONNECTION({
      provider: 'openai',
      endpoint: 'https://api.example.com/v1/chat',
      apiKey: 'sk-bad',
      model: 'gpt'
    });
    expect(bad.success).toEqual(true);
    expect([bad.ok, bad.status, bad.data.error.message]).toEqual([false, 401, 'bad key']);
    const rejected = await settingsHandlers.TEST_LLM_CONNECTION({
      provider: 'openai',
      endpoint: 'http://10.0.0.5/v1/chat',
      apiKey: 'k'
    });
    expect(rejected.success).toEqual(false);
    expect(/https/.test(rejected.error)).toEqual(true);
    expect('ok' in rejected).toEqual(false);
  });
});
