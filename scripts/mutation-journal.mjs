/**
 * 游戏雷达 Game Radar - 变异回放日志与自愈 / Mutation Journal & Self-heal
 *
 * v14.43.3（挂账清偿：进程被硬杀后变异残留）：mutation-check 的还原依赖
 * finally + SIGINT 钩子——两者在进程被**硬杀**时都不执行（2026-12-14 实证：
 * 门禁进程被工具超时杀掉，background/handlers/image-fetch.js 留着一条未还原的
 * 变异，下一次门禁在 lint 处红，根因却被误读成代码问题）。
 *
 * 机制：每条变异落盘前，先把**原文备份 + 日志（文件路径 / 原文指纹 / 变异 id）**
 * 写入 scripts/.mutation-journal/（gitignored）；正常结束即清除。下次任何一次
 * mutation-check 启动时先做自愈：
 *   · 文件指纹 = 日志指纹  → 上次已还原，只是日志没清 → 清日志；
 *   · 指纹不符且备份完好  → 用备份还原并提示；
 *   · 指纹不符且备份缺失/损坏、或日志本身损坏 → **不猜**：保留现场并判红，
 *     提示人工 `git diff` / `git checkout -- <file>`。
 * 先写备份、后写日志——日志一旦存在，备份必然已完整落盘。
 *
 * Mutation journal with start-up self-heal: a hard-killed run (no finally /
 * SIGINT) used to leave a mutated file behind. The original is backed up before
 * the mutation is written; the next run restores it, or fails loudly when the
 * backup itself is unusable. 不支持多个 mutation-check 实例并行（日志为单槽）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** 日志目录（仓库根相对；.gitignore 已排除） */
export const JOURNAL_DIR = 'scripts/.mutation-journal';
const JOURNAL_FILE = 'journal.json';
const ORIGINAL_FILE = 'original.txt';

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

/**
 * 开始一条变异：备份原文并写日志。调用方须在本函数返回**之后**才写入变异内容。
 * @param {string} root 仓库根
 * @param {{id: string, file: string, original: string, check: string}} info
 * @returns {{id: string, file: string, check: string, sha1: string, pid: number, startedAt: string}}
 */
export function beginMutation(root, info) {
  const dir = path.join(root, JOURNAL_DIR);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ORIGINAL_FILE), info.original, 'utf-8');
  const entry = {
    id: info.id,
    file: info.file,
    check: info.check,
    sha1: sha1(info.original),
    pid: process.pid,
    startedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(dir, JOURNAL_FILE), JSON.stringify(entry, null, 2) + '\n', 'utf-8');
  return entry;
}

/** 正常结束：清除日志与备份（备份先删后删日志亦可，目录整体移除）。 */
export function endMutation(root) {
  fs.rmSync(path.join(root, JOURNAL_DIR), { recursive: true, force: true });
}

/**
 * 启动自愈（纯函数化：读写器可注入，供单测在临时目录验证）。
 * @param {string} root
 * @param {(abs: string) => string} [readFile]
 * @param {(abs: string, data: string) => void} [writeFile]
 * @returns {null | {verdict: 'clean' | 'restored' | 'corrupt' | 'unrecoverable', entry?: any, error?: string}}
 */
export function recoverIfStranded(
  root,
  readFile = (abs) => fs.readFileSync(abs, 'utf-8'),
  writeFile = (abs, data) => fs.writeFileSync(abs, data, 'utf-8')
) {
  const dir = path.join(root, JOURNAL_DIR);
  const journalPath = path.join(dir, JOURNAL_FILE);
  if (!fs.existsSync(journalPath)) return null;
  /** @type {any} */
  let entry = null;
  try {
    entry = JSON.parse(fs.readFileSync(journalPath, 'utf-8'));
  } catch {
    return { verdict: 'corrupt', error: '日志不是合法 JSON' };
  }
  if (
    !entry ||
    typeof entry.file !== 'string' ||
    !entry.file ||
    typeof entry.sha1 !== 'string' ||
    !/^[0-9a-f]{40}$/.test(entry.sha1)
  ) {
    return { verdict: 'corrupt', entry, error: '日志缺 file / sha1 字段' };
  }
  /** @type {string|null} */
  let current = null;
  try {
    current = readFile(path.join(root, entry.file));
  } catch {
    current = null; // 目标文件缺失同样按指纹不符处理
  }
  if (current !== null && sha1(current) === entry.sha1) {
    endMutation(root);
    return { verdict: 'clean', entry };
  }
  const backupPath = path.join(dir, ORIGINAL_FILE);
  /** @type {string|null} */
  let backup = null;
  try {
    backup = fs.readFileSync(backupPath, 'utf-8');
  } catch {
    backup = null;
  }
  if (backup !== null && sha1(backup) === entry.sha1) {
    try {
      writeFile(path.join(root, entry.file), backup);
    } catch (e) {
      return { verdict: 'unrecoverable', entry, error: `备份还原写入失败：${String(e)}` };
    }
    endMutation(root);
    return { verdict: 'restored', entry };
  }
  return { verdict: 'unrecoverable', entry, error: '备份缺失或与日志指纹不符' };
}
