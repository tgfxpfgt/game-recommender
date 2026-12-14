import { describe, it, expect, beforeEach, afterEach } from 'vitest';
/**
 * 游戏雷达 Game Radar - 发布产物链路单测 / Release artifact chain
 *
 * v14.43.1（P0 修复回归）：v14.38.0~v14.43.0 的 release zip 装的是源码树而
 * 发布门禁全绿。本套件锁三件事（scripts/zip.mjs + scripts/package.mjs 纯函数）：
 *   ① zip 读写：往返一致、字节级可复现、损坏（CRC/截断）必红、条目名防路径穿越；
 *   ② verifyZipMatchesDir：zip 逐字节等于目录；混入源码树标记/内容被改/反斜杠
 *      条目名（旧 Compress-Archive 回退的产物形态）均报错；
 *   ③ assertLoadableDist / packageDist：dist 版本须等于 package.json、tracker 须为
 *      打包形态、不得残留裸包名 preact；任一不满足拒绝打包。
 * 入口脚本本身（浏览器实装）由 scripts/package-smoke.mjs 在发版流程实跑，不在此层重复。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLoadableDist, packageDist } from '../../scripts/package.mjs';
import {
  assertSafeEntryName,
  crc32,
  listFilesRel,
  readZip,
  verifyZipMatchesDir,
  writeZip
} from '../../scripts/zip.mjs';

// 已知向量：CRC-32("123456789") = 0xCBF43926（IEEE 802.3 标准校验值）
it('crc32: 标准校验向量', () => {
  expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
  expect(crc32(Buffer.alloc(0))).toBe(0);
});

it('zip: 往返一致、条目名排序、空文件与二进制/中文名均保真', () => {
  const bin = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const entries = [
    { name: 'z/last.txt', data: 'last' },
    { name: 'a/先.txt', data: '中文内容' },
    { name: 'm/bin.dat', data: bin },
    { name: 'm/empty', data: '' }
  ];
  const zip = writeZip(entries);
  const out = readZip(zip); // 归档顺序 = 字节序排序，与传入顺序无关
  expect(out.map((e) => e.name)).toEqual(['a/先.txt', 'm/bin.dat', 'm/empty', 'z/last.txt']);
  expect(out[0].data.toString('utf-8')).toBe('中文内容');
  expect(Buffer.from(out[1].data).equals(bin)).toBe(true);
  expect(out[2].data.length).toBe(0);
  expect(out[3].data.toString()).toBe('last');
});

it('zip: 同输入字节级可复现（固定时间戳，与遍历顺序无关）', () => {
  const a = writeZip([
    { name: 'b.js', data: 'bbb' },
    { name: 'a.js', data: 'aaa' }
  ]);
  const b = writeZip([
    { name: 'a.js', data: 'aaa' },
    { name: 'b.js', data: 'bbb' }
  ]);
  expect(a.equals(b)).toBe(true);
});

it('zip: 数据被改（CRC）与截断必红', () => {
  const zip = writeZip([{ name: 'x.txt', data: 'hello world'.repeat(50) }]);
  const tampered = Buffer.from(zip);
  // 翻转压缩数据区中部一个字节（本地头 30 + 名 5 之后）
  tampered[40] ^= 0xff;
  expect(() => readZip(tampered)).toThrow(/损坏|校验|长度|inflate/);
  expect(() => readZip(zip.subarray(0, zip.length - 10))).toThrow(/损坏/);
});

it('zip: 条目名防路径穿越与反斜杠', () => {
  expect(() => assertSafeEntryName('../evil.js')).toThrow(/非法路径段/);
  expect(() => assertSafeEntryName('a\\b.js')).toThrow(/反斜杠/);
  expect(() => assertSafeEntryName('/abs.js')).toThrow(/相对路径/);
  expect(() => assertSafeEntryName('')).toThrow(/为空/);
  expect(assertSafeEntryName('content/tracker.js')).toBe('content/tracker.js');
});

describe('verifyZipMatchesDir（发布包 = dist 逐字节一致）', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-zip-verify-'));
    fs.mkdirSync(path.join(dir, 'background'));
    fs.mkdirSync(path.join(dir, 'content'));
    fs.writeFileSync(path.join(dir, 'manifest.json'), '{"version":"1.2.3"}');
    fs.writeFileSync(path.join(dir, 'background/service-worker.js'), 'console.log("sw")');
    fs.writeFileSync(path.join(dir, 'content/tracker.js'), 'const __GR_BUNDLE__ = true;');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const pack = (extra = []) =>
    writeZip([...listFilesRel(dir).map((f) => ({ name: f, data: fs.readFileSync(path.join(dir, f)) })), ...extra]);

  it('一致时零错误', () => {
    const r = verifyZipMatchesDir(pack(), dir);
    expect(r.errors).toEqual([]);
    expect(r.names).toContain('manifest.json');
  });

  it('混入源码树标记（package.json/scripts/）即红——v14.39.0 坏包形态', () => {
    const r = verifyZipMatchesDir(
      pack([
        { name: 'package.json', data: '{}' },
        { name: 'scripts/build.mjs', data: 'x' }
      ]),
      dir
    );
    expect(r.errors.some((e) => /源码树标记.*package\.json/.test(e))).toBe(true);
    expect(r.errors.some((e) => /条目集不一致/.test(e))).toBe(true);
  });

  it('条目内容与 dist 不一致（产物过期/被改）即红', () => {
    const zip = pack(); // 先按当前目录打包，再改目录内容（模拟 dist 重建后 zip 未重打）
    fs.writeFileSync(path.join(dir, 'content/tracker.js'), 'const __GR_BUNDLE__ = true; // rebuilt');
    const r = verifyZipMatchesDir(zip, dir);
    expect(r.errors.some((e) => /1 个条目内容与目录不一致/.test(e))).toBe(true);
  });

  it('反斜杠条目名（旧 Compress-Archive 回退产物）即红', () => {
    const zip = Buffer.from(writeZip([{ name: 'a/b.js', data: 'x' }])); // 本地头 + 中央目录共 2 处条目名
    const needle = Buffer.from('a/b.js');
    const bad = Buffer.from('a\\b.js');
    for (let at = zip.indexOf(needle); at !== -1; at = zip.indexOf(needle, at + 1)) bad.copy(zip, at);
    expect(zip.includes(needle)).toBe(false);
    const r = verifyZipMatchesDir(zip, dir);
    expect(r.errors.some((e) => /无法读回.*反斜杠/.test(e))).toBe(true);
  });

  it('dist 缺失时不得判绿', () => {
    const r = verifyZipMatchesDir(pack(), path.join(dir, 'nope'));
    expect(r.errors.some((e) => /对照目录不存在/.test(e))).toBe(true);
  });
});

describe('assertLoadableDist / packageDist（发布源必须是可装载的 dist）', () => {
  let dist;
  let out;
  beforeEach(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-dist-'));
    out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gr-rel-')), 'pkg.zip');
    fs.mkdirSync(path.join(dist, 'background'));
    fs.mkdirSync(path.join(dist, 'content'));
    fs.writeFileSync(path.join(dist, 'manifest.json'), '{"version":"1.2.3"}');
    fs.writeFileSync(path.join(dist, 'background/service-worker.js'), 'console.log("sw")');
    fs.writeFileSync(path.join(dist, 'content/tracker.js'), 'const __GR_BUNDLE__ = true;\n');
  });
  afterEach(() => {
    fs.rmSync(dist, { recursive: true, force: true });
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  });

  it('合格 dist：断言通过且 zip 与 dist 逐字节一致', () => {
    expect(assertLoadableDist(dist, '1.2.3')).toBe('1.2.3');
    const r = packageDist({ distDir: dist, outZip: out, expectedVersion: '1.2.3' });
    expect(fs.existsSync(out)).toBe(true);
    expect(verifyZipMatchesDir(fs.readFileSync(out), dist).errors).toEqual([]);
    expect(r.entryCount).toBe(3);
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('dist 版本落后于 package.json（过期 dist）即红', () => {
    expect(() => assertLoadableDist(dist, '1.2.4')).toThrow(/dist 过期/);
    expect(() => packageDist({ distDir: dist, outZip: out, expectedVersion: '1.2.4' })).toThrow(/dist 过期/);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('tracker 非打包形态（源码树冒充 dist）即红', () => {
    fs.writeFileSync(path.join(dist, 'content/tracker.js'), "if (typeof __GR_BUNDLE__ === 'undefined') {}\n");
    expect(() => assertLoadableDist(dist, '1.2.3')).toThrow(/非打包形态/);
  });

  it('打包产物残留裸包名 preact 即红；注释行不计', () => {
    fs.writeFileSync(path.join(dist, 'content/module-loaders.js'), "// 见 import('preact') 的说明\n");
    expect(() => assertLoadableDist(dist, '1.2.3')).not.toThrow();
    fs.mkdirSync(path.join(dist, 'content/core'));
    fs.writeFileSync(path.join(dist, 'content/core/preact-mount.js'), "import { h } from 'preact';\n");
    expect(() => assertLoadableDist(dist, '1.2.3')).toThrow(/裸包名 preact/);
  });

  it('dist 缺失或缺少 SW 即红', () => {
    expect(() => assertLoadableDist(path.join(dist, 'nope'), null)).toThrow(/缺 manifest\.json/);
    fs.rmSync(path.join(dist, 'background/service-worker.js'));
    expect(() => assertLoadableDist(dist, null)).toThrow(/缺 background\/service-worker\.js/);
  });
});

describe('版本号同步 / version sync（v14.43.2：锁文件根元数据也是发布面）', () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

  it('package-lock.json 根 name/version 与 package.json 一致（漏同步会让 npm 10 装包崩溃）', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf-8'));
    expect(lock.name).toBe(pkg.name);
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[''].version).toBe(pkg.version);
  });

  it('manifest / CHANGELOG / welcome 与 package.json 版本一致', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
    const changelogMd = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf-8');
    const welcome = fs.readFileSync(path.join(ROOT, 'welcome/changelog.js'), 'utf-8');
    expect(manifest.version).toBe(pkg.version);
    expect(changelogMd).toContain(`### v${pkg.version}（`);
    expect(welcome).toContain(`ver: '${pkg.version}'`);
  });
});
