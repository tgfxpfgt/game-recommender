/**
 * 游戏雷达 Game Radar - 无依赖 ZIP 读写 / Dependency-free ZIP writer & reader
 *
 * v14.43.1（P0 修复配套）：发布 zip 此前经外部 `zip` 命令产出，缺失时回退
 * PowerShell Compress-Archive——后者在 Windows 上可能写入反斜杠条目名
 * （macOS/Linux 解压后目录结构损坏），且产物依赖机器上恰好装了什么工具。
 * 本模块仅用 Node 内置 zlib 产出标准 deflate zip：
 *   - 条目名一律正斜杠、按路径字节序排序（与遍历顺序无关）；
 *   - 时间戳固定为 DOS 1980-01-01 00:00 → 同一份 dist 字节级可复现；
 *   - 读端逐条解压并校验 CRC32 与长度（读 = 验完整性）。
 * 生产发布包 < 100 文件 / < 4GB，不涉及 ZIP64。
 * Standard ZIP: local file header (0x04034b50) + data, central directory
 * (0x02014b50), end-of-central-directory (0x06054b50). No ZIP64 needed.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const VERSION = 20; // "2.0" — deflate / deflate 支持
const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;
const FLAG_UTF8 = 0x0800;
// DOS 时间 00:00:00；DOS 日期 1980-01-01（年份偏移 0 | 月 1<<5 | 日 1）
// Fixed DOS timestamp (1980-01-01 00:00) for reproducible output.
const DOS_TIME = 0;
const DOS_DATE = 0x0021;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32（IEEE 802.3 多项式，zip 标准校验）/ CRC-32 as used by ZIP */
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * 条目名校验：相对路径、正斜杠、无 `..` 段、无盘符/前导斜杠、非空。
 * ZIP 条目名在解压端直接拼文件路径——不安全名称 = 路径穿越（Zip Slip）。
 * Validate entry names: relative, forward slashes, no `..` (Zip Slip guard).
 * @param {string} name
 */
export function assertSafeEntryName(name) {
  if (typeof name !== 'string' || name.length === 0) throw new Error('zip 条目名为空');
  if (name.includes('\\')) throw new Error(`zip 条目名含反斜杠（须正斜杠）: ${name}`);
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) throw new Error(`zip 条目名须为相对路径: ${name}`);
  if (name.split('/').some((seg) => seg === '..' || seg === '')) throw new Error(`zip 条目名含非法路径段: ${name}`);
  return name;
}

/**
 * 写 zip / Serialize entries to a ZIP buffer.
 * @param {Array<{name: string, data: Buffer|string}>} entries
 * @returns {Buffer}
 */
export function writeZip(entries) {
  const list = [...entries]
    .map((e) => ({ name: assertSafeEntryName(e.name), data: Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data) }))
    .sort((a, b) => Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)));
  const chunks = [];
  const centrals = [];
  let offset = 0;
  for (const e of list) {
    const nameBuf = Buffer.from(e.name, 'utf-8');
    const crc = crc32(e.data);
    let comp = zlib.deflateRawSync(e.data, { level: 9 });
    // 压缩无收益（已压缩资源/极小文件）改 store，避免负收益
    // Fall back to STORE when deflate gains nothing.
    const method = comp.length < e.data.length ? METHOD_DEFLATE : METHOD_STORE;
    if (method === METHOD_STORE) comp = e.data;
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(VERSION, 4);
    local.writeUInt16LE(FLAG_UTF8, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    nameBuf.copy(local, 30);
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE(VERSION, 4); // version made by（低字节 0 = MS-DOS 属性语义）
    central.writeUInt16LE(VERSION, 6); // version needed
    central.writeUInt16LE(FLAG_UTF8, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42); // local header offset
    nameBuf.copy(central, 46);
    chunks.push(local, comp);
    centrals.push(central);
    offset += local.length + comp.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(list.length, 8);
  eocd.writeUInt16LE(list.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment len
  return Buffer.concat([...chunks, centralBuf, eocd]);
}

/** 从尾部定位 EOCD（兼容带注释的 zip）/ Locate the end-of-central-directory record. */
function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD && i + 22 + buf.readUInt16LE(i + 20) === buf.length) return i;
  }
  throw new Error('zip 结构损坏：未找到 EOCD（中央目录结束记录）');
}

/**
 * 读 zip（逐条解压 + CRC/长度校验，任一不符即抛错）/ Parse and verify a ZIP buffer.
 * @param {Buffer} buf
 * @returns {Array<{name: string, data: Buffer}>}
 */
export function readZip(buf) {
  const eocdPos = findEocd(buf);
  const count = buf.readUInt16LE(eocdPos + 10);
  let p = buf.readUInt32LE(eocdPos + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error(`zip 结构损坏：中央目录项 ${i} 签名不符`);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf-8');
    if (buf.readUInt32LE(localOff) !== SIG_LOCAL) throw new Error(`zip 结构损坏：${name} 本地头签名不符`);
    const dataStart = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
    const comp = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === METHOD_STORE) {
      data = Buffer.from(comp);
    } else if (method === METHOD_DEFLATE) {
      data = zlib.inflateRawSync(comp);
    } else {
      throw new Error(`zip 条目 ${name} 使用不支持的压缩方法 ${method}`);
    }
    if (data.length !== uncompSize)
      throw new Error(`zip 条目 ${name} 长度不符（声明 ${uncompSize}，实得 ${data.length}）`);
    if (crc32(data) !== crc) throw new Error(`zip 条目 ${name} CRC 校验失败（文件损坏）`);
    out.push({ name, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/**
 * 递归收集目录下全部文件（相对路径、正斜杠、字节序排序）。
 * List all files under a directory as sorted forward-slash relative paths.
 * @param {string} dir
 * @returns {string[]}
 */
export function listFilesRel(dir) {
  /** @param {string} d @param {string} prefix @returns {string[]} */
  const walk = (d, prefix) =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const rel = prefix + e.name;
      return e.isDirectory() ? walk(path.join(d, e.name), rel + '/') : [rel];
    });
  return walk(dir, '').sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

// 发布包不得出现的源码树标记（根相对）——出现即说明打包源不是 dist。
// Source-tree markers that must never appear in a release zip.
const SOURCE_TREE_MARKERS = [
  'package.json',
  'package-lock.json',
  'eslint.config.js',
  'tsconfig.json',
  'scripts/',
  'tests/',
  'node_modules/',
  'docs/',
  '.github/',
  '.githooks/',
  'userscript/'
];

/**
 * 校验 zip 与目录逐字节一致（发布包唯一来源 = dist 的机器断言）。
 * Verify a ZIP buffer mirrors a directory byte-for-byte.
 * @param {Buffer} zipBuf
 * @param {string} dir
 * @returns {{errors: string[], names: string[]}}
 */
export function verifyZipMatchesDir(zipBuf, dir) {
  const errors = [];
  let entries;
  try {
    entries = readZip(zipBuf);
    entries.forEach((e) => assertSafeEntryName(e.name));
  } catch (e) {
    return {
      errors: [`zip 无法读回（结构/CRC/条目名校验失败）: ${String(e && e.message ? e.message : e)}`],
      names: []
    };
  }
  const names = entries.map((e) => e.name);
  for (const required of ['manifest.json', 'background/service-worker.js', 'content/tracker.js']) {
    if (!names.includes(required)) errors.push(`zip 根部缺 ${required}`);
  }
  const leaked = names.filter((n) => SOURCE_TREE_MARKERS.some((m) => (m.endsWith('/') ? n.startsWith(m) : n === m)));
  if (leaked.length > 0) {
    errors.push(`zip 含源码树标记（发布包只装 dist）：${leaked.slice(0, 5).join(', ')}${leaked.length > 5 ? '…' : ''}`);
  }
  const disk = existsSync(dir) ? listFilesRel(dir) : null;
  if (!disk) {
    errors.push(`对照目录不存在：${dir}（先 npm run package）`);
    return { errors, names };
  }
  const zipSet = new Set(names);
  const diskSet = new Set(disk);
  const onlyZip = names.filter((n) => !diskSet.has(n));
  const onlyDisk = disk.filter((n) => !zipSet.has(n));
  if (onlyZip.length > 0 || onlyDisk.length > 0) {
    errors.push(
      `zip 与目录条目集不一致（仅 zip: ${onlyZip.slice(0, 5).join(', ') || '无'}；仅目录: ${onlyDisk.slice(0, 5).join(', ') || '无'}）`
    );
  }
  let diff = 0;
  for (const e of entries) {
    const f = path.join(dir, e.name);
    if (existsSync(f) && !readFileSync(f).equals(e.data)) diff++;
  }
  if (diff > 0) errors.push(`zip 有 ${diff} 个条目内容与目录不一致（产物过期或被改动——重新 npm run package）`);
  return { errors, names };
}
