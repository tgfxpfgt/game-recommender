/**
 * 游戏雷达 Game Radar - 构建生成物登记表 / Generated Artifacts Registry
 *
 * v14.43.2（F8 续）：干净检出（CI）与开发者工作区的差异只有一个来源——
 * `npm run build` 在仓库内写出的产物。任何"扫描仓库目录"的门禁都必须
 * 对这些路径有明确口径，否则结论取决于本机是否 build 过（v14.43.1 的
 * check:refs、v14.43.2 的 check:modules 都栽在这上面）。
 *
 * 单源原则：本表是唯一登记处，check:refs（引用豁免 + 生成脚本痕迹校验）
 * 与 gen-module-index（索引扫描跳过）共同消费。
 *
 * Single source of truth for build outputs that exist only after `npm run build`.
 */
export const GENERATED_ARTIFACTS = new Map([
  [
    'shared/preact-globals.js',
    {
      generator: 'scripts/build.mjs',
      reason: 'esbuild 产出的 preact 同步垫片 IIFE（源 = scripts/vendor-preact.mjs），npm run build 时写出'
    }
  ]
]);
