/**
 * 游戏雷达 Game Radar - handlers/image-fetch 单测
 *
 * v10.8 缺口4：二维码跨域代取图（v10.5.4 引入、v10.7.1 修复契约正则后唯一
 * 零覆盖业务模块）。直测 handler：https 校验/大小上限/content-type/异常降级。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fetchWithTimeout = vi.fn();
vi.mock('../../background/core/utils.js', () => ({ fetchWithTimeout: (...a) => fetchWithTimeout(...a) }));
const getSettings = vi.fn();
vi.mock('../../background/core/settings.js', () => ({ getSettings: (...a) => getSettings(...a) }));

const { handleFetchImageDataUrl, resolveMaxImageKb, readBodyWithLimit } =
  await import('../../background/handlers/image-fetch.js');

function fakeResp(status, contentType, bytes, extra = {}) {
  const r = {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      // v14.43.1：仅当显式给出 contentLength 才应答 content-length（生产语义），
      // 其余键一律回 contentType（既有桩行为）
      get: (k) => (k === 'content-length' && extra.contentLength != null ? String(extra.contentLength) : contentType)
    },
    arrayBuffer: async () => new ArrayBuffer(bytes)
  };
  if (extra.stream) r.body = extra.stream;
  return r;
}

/** 流式响应桩：chunkKb 大小的分块 × count 块；记录 read 次数与 cancel 调用 */
function fakeStream(chunkBytes, count) {
  const calls = { reads: 0, cancels: 0 };
  let i = 0;
  return {
    calls,
    getReader() {
      return {
        read: async () =>
          i < count ? (i++, calls.reads++, { done: false, value: new Uint8Array(chunkBytes) }) : { done: true },
        cancel: async () => {
          calls.cancels++;
        },
        releaseLock() {}
      };
    }
  };
}

describe('image-fetch handler（二维码跨域代取图）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSettings.mockResolvedValue({ qrImageMaxKb: 3072 });
  });

  it('https 图片 → 成功返回 dataURL（含路径 URL——P1 修复后的真实形态）', async () => {
    fetchWithTimeout.mockResolvedValue(fakeResp(200, 'image/png', 1024));
    const r = await handleFetchImageDataUrl({ url: 'https://img.example.com/uploads/qr-code.png' });
    expect(r.success).toEqual(true);
    expect(r.dataUrl.startsWith('data:image/png;base64,')).toEqual(true);
  });

  it('http URL 直接拒绝（不出网）', async () => {
    const r = await handleFetchImageDataUrl({ url: 'http://img.example.com/a.png' });
    expect(r.success).toEqual(false);
    expect(fetchWithTimeout).not.toHaveBeenCalled();
  });

  it('非 https 前缀（javascript: 等）拒绝', async () => {
    const r = await handleFetchImageDataUrl({ url: 'javascript:alert(1)' });
    expect(r.success).toEqual(false);
  });

  it('非 2xx → 携带状态码失败', async () => {
    fetchWithTimeout.mockResolvedValue(fakeResp(404, 'image/png', 10));
    const r = await handleFetchImageDataUrl({ url: 'https://x.com/a.png' });
    expect(r.success).toEqual(false);
    expect(r.error).toEqual('HTTP 404');
  });

  it('非 image/* content-type 拒绝', async () => {
    fetchWithTimeout.mockResolvedValue(fakeResp(200, 'text/html', 100));
    const r = await handleFetchImageDataUrl({ url: 'https://x.com/page' });
    expect(r.success).toEqual(false);
    expect(r.error).toEqual('非图片响应');
  });

  it('超默认上限（3072KB）拒绝', async () => {
    fetchWithTimeout.mockResolvedValue(fakeResp(200, 'image/png', 4 * 1024 * 1024));
    const r = await handleFetchImageDataUrl({ url: 'https://x.com/big.png' });
    expect(r.success).toEqual(false);
    expect(r.error).toEqual('图片超过大小上限');
  });

  it('maxKb 覆盖生效（预留参数纵深）', async () => {
    fetchWithTimeout.mockResolvedValue(fakeResp(200, 'image/png', 2048));
    const ok = await handleFetchImageDataUrl({ url: 'https://x.com/a.png', maxKb: 4 });
    expect(ok.success).toEqual(true);
    const fail = await handleFetchImageDataUrl({ url: 'https://x.com/a.png', maxKb: 1 });
    expect(fail.success).toEqual(false);
  });

  it('网络异常 → success:false 且不抛出', async () => {
    fetchWithTimeout.mockRejectedValue(new Error('timeout'));
    const r = await handleFetchImageDataUrl({ url: 'https://x.com/a.png' });
    expect(r.success).toEqual(false);
    expect(r.error).toContain('timeout');
  });

  // ---- v14.43.1（复审 P3-1）：大小上限加固 ----
  it('resolveMaxImageKb：显式 maxKb → 设置值 → 默认值，一律钳制到 [1, 30720]', () => {
    expect(resolveMaxImageKb(undefined, 3072)).toBe(3072);
    expect(resolveMaxImageKb(5000, 3072)).toBe(5000);
    expect(resolveMaxImageKb(0, undefined)).toBe(3072); // 非正数视同未提供 → 默认
    expect(resolveMaxImageKb(NaN, 100)).toBe(100);
    expect(resolveMaxImageKb(0.4, 3072)).toBe(1);
    // 硬顶：handler 层此前对 maxKb 无上界（仅契约层有）
    expect(resolveMaxImageKb(999999, 3072)).toBe(30720);
    expect(resolveMaxImageKb(undefined, 999999)).toBe(30720);
  });

  it('Content-Length 声明超限 → 一个字节都不读（不先吃内存再拒绝）', async () => {
    const bufSpy = vi.fn(async () => new ArrayBuffer(50 * 1024 * 1024));
    const resp = fakeResp(200, 'image/png', 0, { contentLength: 50 * 1024 * 1024 });
    resp.arrayBuffer = bufSpy;
    fetchWithTimeout.mockResolvedValue(resp);
    const r = await handleFetchImageDataUrl({ url: 'https://x.com/huge.png' });
    expect(r.success).toEqual(false);
    expect(r.error).toEqual('图片超过大小上限');
    expect(bufSpy).not.toHaveBeenCalled();
  });

  it('流式读取超限即中止：reader.cancel 被调用，后续分块不再读取', async () => {
    const KB = 1024;
    const stream = fakeStream(KB, 50); // 声明不了长度（分块传输），共 50KB
    fetchWithTimeout.mockResolvedValue(fakeResp(200, 'image/png', 0, { stream }));
    const r = await handleFetchImageDataUrl({ url: 'https://x.com/drip.png', maxKb: 2 });
    expect(r.success).toEqual(false);
    expect(r.error).toEqual('图片超过大小上限');
    expect(stream.calls.cancels).toBe(1);
    expect(stream.calls.reads).toBeLessThanOrEqual(3); // 2KB 上限：第 3 块即判超
  });

  it('流式读取未超限 → 分块完整拼接成 dataURL', async () => {
    const stream = fakeStream(512, 4); // 2KB
    fetchWithTimeout.mockResolvedValue(fakeResp(200, 'image/jpeg', 0, { stream }));
    const r = await handleFetchImageDataUrl({ url: 'https://x.com/multi.jpg', maxKb: 3 });
    expect(r.success).toEqual(true);
    expect(r.dataUrl.startsWith('data:image/jpeg;base64,')).toEqual(true);
    expect(stream.calls.cancels).toEqual(0);
    const decoded = Buffer.from(r.dataUrl.split(',')[1], 'base64');
    expect(decoded.byteLength).toEqual(2048);
  });

  it('readBodyWithLimit：无流式 body 的响应对象退回整体读取后判定', async () => {
    expect((await readBodyWithLimit(fakeResp(200, 'image/png', 1024), 2048)).byteLength).toEqual(1024);
    expect(await readBodyWithLimit(fakeResp(200, 'image/png', 4096), 2048)).toBeNull();
  });
});
