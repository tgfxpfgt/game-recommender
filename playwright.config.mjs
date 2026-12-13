import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
/**
 * 游戏雷达 Game Radar - Playwright Test runner 配置（B4 阶段 1，v14.34.6）
 *
 * 现役 E2E 验收入口 = `npm run e2e:pw`（v14.36.0 起 @playwright/test runner 全面
 * 接管；旧 tests/e2e/run.mjs 节管线编排层已于 v14.37.3 退役删除，节函数
 * section-*.mjs 与 helpers 由 runner 复用）。本 runner 提供：trace 失败保留 /
 * expect 自动等待 / 软断言报告；boot 冒烟在 tests/e2e-pw/boot.spec.mjs，整链
 * 串行编排在 tests/e2e-pw/pipeline.spec.mjs。gate 的 E2E 步骤 = 本入口（MOCK）。
 *
 * 语义锚点：
 * - GR_EXTENSION_DIR 默认 **dist**（验收对象 = 构建产物；源码树直跑撞 Preact 裸
 *   specifier——页面 .mjs 组件在源码形态静默失效）——helpers.mjs EXTENSION_DIR 单源消费。
 * - E2E_MOCK 默认 1（离线确定性契约；E2E_MOCK=0 显式关闭走真网络，不进门禁）——
 *   必须在 helpers.mjs 模块加载前设置（其 MOCK 常量在 import 时读取）。
 */
const ROOT = path.dirname(fileURLToPath(import.meta.url));
process.env.GR_EXTENSION_DIR = process.env.GR_EXTENSION_DIR || 'dist';
process.env.E2E_MOCK = process.env.E2E_MOCK ?? '1';

export default defineConfig({
  testDir: path.join(ROOT, 'tests/e2e-pw'),
  fullyParallel: false, // 扩展 + 共享 profile + SW 状态 → 串行（沿用原节管线口径）
  workers: 1,
  timeout: 60000,
  retries: 0, // MOCK 离线确定性——失败即失败，不重试掩蔽
  reporter: [['list']],
  outputDir: path.join(ROOT, 'test-results/e2e-pw')
  // trace 由 extension-fixture 手动管理（launchPersistentContext 自建上下文，
  // 不走 test 内置 browser fixture——trace: 'retain-on-failure' 不适用）
});
