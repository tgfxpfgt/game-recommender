/**
 * 游戏雷达 Game Radar - 发布产物一致性门禁 / Release artifact consistency gate
 *
 * v14.15.0（功能建议报告 O4 执行期替位项）：版本号纪律（每次改动 bump
 * manifest/package/CHANGELOG/welcome 四处，v14.14.1 起油猴脚本为第 5 落点）此前
 * 全靠人工核对——v14.6.3 曾漏 README 条目（版本流水当时还在 README）。本脚本
 * 机器化四处同步断言：
 *   ① manifest.version == package.json.version
 *   ② CHANGELOG.md 头条版本 == manifest.version（v14.28.0 起版本流水自 README 拆出）
 *   ③ welcome/changelog.js 头条版本 == manifest.version
 *   ④ 油猴 @version == 脚本内 SCRIPT_VERSION（内部一致）且 ≤ manifest.version，
 *      且头注带定位声明 PORT_SCOPE: core-subset（v14.43.3，判定单源 userscript-scope.mjs）
 *   ⑤ release zip 存在且**逐字节等于 dist/**（根部含 manifest/SW/tracker，
 *      无源码树标记；v14.43.1 起由 scripts/zip.mjs 读回校验）
 * Run: node scripts/release-smoke.mjs（发版流程 package 之后；CI release-smoke job 同源调用）
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyZipMatchesDir } from './zip.mjs';
import { judgeUserscriptPort } from './userscript-scope.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

const manifest = JSON.parse(readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
const ver = manifest.version;

// ① manifest == package.json
if (pkg.version !== ver) {
  errors.push(`package.json.version (${pkg.version}) != manifest.version (${ver})`);
}

// ② CHANGELOG.md 头条 == manifest.version
// v14.28.0（S3 P2-2）：版本流水自 README 拆到 CHANGELOG.md（README ≤ 400 行），
// 头条断言随之改读 CHANGELOG.md
const readme = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf-8');
const readmeHead = readme.match(/^### v(\d+\.\d+\.\d+)/m);
if (!readmeHead) {
  errors.push('CHANGELOG.md 未找到头条版本（### vX.Y.Z）');
} else if (readmeHead[1] !== ver) {
  errors.push(`CHANGELOG 头条 v${readmeHead[1]} != manifest ${ver}（版本号纪律：bump 须同步 CHANGELOG.md）`);
}

// ③ welcome/changelog.js 头条 == manifest.version
const changelogSrc = readFileSync(path.join(ROOT, 'welcome/changelog.js'), 'utf-8');
const changelogHead = changelogSrc.match(/ver:\s*'(\d+\.\d+\.\d+)'/);
if (!changelogHead) {
  errors.push('welcome/changelog.js 未找到头条版本（ver:）');
} else if (changelogHead[1] !== ver) {
  errors.push(
    `welcome changelog 头条 v${changelogHead[1]} != manifest ${ver}（版本号纪律：bump 须同步 welcome changelog）`
  );
}

// ④ 油猴脚本：内部一致 + 不超前于 manifest + 定位声明（判定单源 userscript-scope.mjs）
const userscriptPath = path.join(ROOT, 'userscript/game-radar.user.js');
if (!existsSync(userscriptPath)) {
  errors.push('userscript/game-radar.user.js 缺失');
} else {
  const us = readFileSync(userscriptPath, 'utf-8');
  const headerVer = (us.match(/@version\s+(\d+\.\d+\.\d+)/) || [])[1];
  const constVer = (us.match(/const SCRIPT_VERSION = '(\d+\.\d+\.\d+)'/) || [])[1];
  // v14.43.3（复审 D6 落实）：油猴定位 = 核心子集移植——门禁口径由"minor 差距
  // 超上限即红"改为"定位声明必须存在 + 版本内部一致且不超前"，差距只告警
  //（旧口径等价于要求油猴随扩展每个 minor 联动，与核心子集定位矛盾，且每到
  // minor bump 必红）。
  const port = judgeUserscriptPort({ headerVer, constVer, manifestVer: ver, source: us });
  errors.push(...port.errors);
  for (const w of port.warnings) console.warn(`⚠️ ${w}`);
}

// ⑤ release zip（存在时校验内容；package 之前运行则跳过并提示）
// v14.43.1（P0 修复）：此前只查"含 manifest/SW + 无 node_modules/tests"——
// v14.39.0 公开包装的是源码树（本就不含 tests/node_modules），恰好全过。
// 现改为 **zip 逐字节等于 dist/**（发布包唯一来源）：必需文件在根部、无源码树
// 标记、条目集与每个条目内容均与 dist 一致（实现单源 scripts/zip.mjs）。
// The release zip must mirror dist/ byte-for-byte (single source: zip.mjs).
const zipPath = path.join(ROOT, `release/game-recommender-v${ver}.zip`);
if (!existsSync(zipPath)) {
  console.log(`ℹ️ 未找到 ${path.basename(zipPath)}——跳过 zip 校验（发版流程 npm run package 后重跑本脚本）`);
} else {
  const { errors: zipErrors, names } = verifyZipMatchesDir(readFileSync(zipPath), path.join(ROOT, 'dist'));
  errors.push(...zipErrors);
  if (zipErrors.length === 0) console.log(`✓ release zip 与 dist 逐字节一致（${names.length} 个条目）`);
}

if (errors.length > 0) {
  console.error('❌ 发布产物一致性门禁失败：');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(
  `✅ 发布产物一致性通过：manifest=${ver}（manifest/package/CHANGELOG.md/welcome 四处同步 + 油猴 @version ≤ manifest）`
);
