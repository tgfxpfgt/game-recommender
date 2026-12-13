/**
 * 游戏雷达 Game Radar - 发布打包 / Release packaging
 *
 * v14.43.1（P0 修复）：打包源由仓库根（源码树）改为 **dist/**（构建产物）。
 * 事故回顾：v14.38.0（f008a91）起内容侧经裸包名 `import 'preact'` 取 Preact，
 * 只有经 esbuild 打包才成立——源码树装载时内容管线整体失败（徽章 0 个）。
 * 本脚本此前把仓库根的源码目录直接压成 release zip（v14.39.0 公开包即此
 * 形态）；E2E 只验收 dist、release-smoke 只查 zip 含 manifest/SW，三层门禁
 * 均未覆盖"zip 里装的是什么"。
 * 现行口径（发布包唯一来源 = dist，且 dist 必须可装载）：
 *   ① 默认先跑 scripts/build.mjs（--no-build 跳过，供刚构建过的调用方）；
 *   ② assertLoadableDist：dist manifest 版本 == package.json 版本（防过期 dist）、
 *      SW 存在、content/tracker.js 为打包形态（`__GR_BUNDLE__ = true`）、
 *      content/background 脚本无裸包名 preact 残留；
 *   ③ zip 由 scripts/zip.mjs 生成（正斜杠条目名、固定时间戳可复现、零外部工具）；
 *   ④ 产物逐字节等于 dist（release-smoke 读回校验）；浏览器实装验收见
 *      scripts/package-smoke.mjs。
 * Run: node scripts/package.mjs [--no-build]
 *   发布 zip：release/game-recommender-v<version>.zip
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFilesRel, writeZip } from './zip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 裸包名说明符（仅非注释行；打包产物不应残留任何裸包依赖）
// Bare package specifier on a non-comment line.
const BARE_PREACT = /(?:\bfrom|\bimport\()\s*['"]preact['"]|\brequire\(\s*['"]preact['"]\s*\)/;
const isCommentLine = (/** @type {string} */ line) => /^\s*(\/\/|\*|\/\*)/.test(line);

/**
 * dist 可装载性断言——不满足即抛错（发布包不允许携带不可装载产物）。
 * Assert the build output is loadable; throw otherwise.
 * @param {string} distDir
 * @param {string|null} [expectedVersion] package.json 版本（防过期 dist）
 */
export function assertLoadableDist(distDir, expectedVersion = null) {
  const errors = [];
  const manifestPath = path.join(distDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`dist 缺 manifest.json（${distDir}）——先 npm run build`);
  }
  const distVersion = String(JSON.parse(readFileSync(manifestPath, 'utf-8')).version || '');
  if (expectedVersion && distVersion !== expectedVersion) {
    errors.push(`dist/manifest.json 版本 ${distVersion} != package.json ${expectedVersion}（dist 过期）`);
  }
  for (const rel of ['background/service-worker.js', 'content/tracker.js']) {
    if (!existsSync(path.join(distDir, rel))) errors.push(`dist 缺 ${rel}`);
  }
  const trackerPath = path.join(distDir, 'content/tracker.js');
  if (existsSync(trackerPath)) {
    if (!/__GR_BUNDLE__\s*=\s*true/.test(readFileSync(trackerPath, 'utf-8'))) {
      errors.push('dist/content/tracker.js 非打包形态（缺 `__GR_BUNDLE__ = true`）——源码形态下内容管线不可用');
    }
  }
  for (const rel of listFilesRel(distDir)) {
    if (!rel.endsWith('.js') || !(rel.startsWith('content/') || rel.startsWith('background/'))) continue;
    const src = readFileSync(path.join(distDir, rel), 'utf-8');
    const hit = src.split('\n').findIndex((line) => !isCommentLine(line) && BARE_PREACT.test(line));
    if (hit >= 0) errors.push(`dist/${rel}:${hit + 1} 残留裸包名 preact 说明符（打包产物必须自包含）`);
  }
  if (errors.length > 0) {
    throw new Error(`dist 不可作为发布源：\n  - ${errors.join('\n  - ')}`);
  }
  return distVersion;
}

/**
 * 把 dist 打成发布 zip（先过可装载性断言）。
 * Package the build output into the release zip (after loadability checks).
 * @param {{distDir: string, outZip: string, expectedVersion?: string|null}} opts
 * @returns {{zipPath: string, entryCount: number, bytes: number, sha256: string, files: string[]}}
 */
export function packageDist({ distDir, outZip, expectedVersion = null }) {
  assertLoadableDist(distDir, expectedVersion);
  const files = listFilesRel(distDir);
  const entries = files.map((rel) => ({ name: rel, data: readFileSync(path.join(distDir, rel)) }));
  const zipBuf = writeZip(entries);
  mkdirSync(path.dirname(outZip), { recursive: true });
  writeFileSync(outZip, zipBuf);
  return {
    zipPath: outZip,
    entryCount: entries.length,
    bytes: zipBuf.length,
    sha256: createHash('sha256').update(zipBuf).digest('hex'),
    files
  };
}

function main() {
  const args = process.argv.slice(2);
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
  if (!args.includes('--no-build')) {
    console.log('▶ 构建 dist（发布包唯一来源）…');
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { cwd: ROOT, stdio: 'inherit' });
  }
  const zipPath = path.join(ROOT, 'release', `game-recommender-v${pkg.version}.zip`);
  const r = packageDist({ distDir: path.join(ROOT, 'dist'), outZip: zipPath, expectedVersion: pkg.version });
  console.log(
    `✅ 已打包 ${path.relative(ROOT, r.zipPath).split(path.sep).join('/')}：${r.entryCount} 个文件，` +
      `${(r.bytes / 1024).toFixed(0)} KB（sha256 ${r.sha256.slice(0, 16)}…）`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
