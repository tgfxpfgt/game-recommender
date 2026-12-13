/**
 * 游戏雷达 Game Radar - ESLint 配置（v3.3.9 起；v4.1.2 增强）
 *
 * 浏览器扩展无构建体系：经典内容脚本（IIFE + 全局命名空间）与后台 ES module
 * 并存，故关闭未使用变量/全局命名空间相关规则，聚焦语法错误与常见隐患。
 * v4.1.2：no-unused-vars 升 error（当前代码 0 警告）；补零风险风格规则。
 * v10.5.0 P1-E：抽出共享 globals/rules，让 tests 目录下的 .mjs 测试文件也纳入
 * 错误级正确性规则（此前测试匹配不到规则块 = 完全不被 lint）。
 * Run: npm run lint
 */

// 浏览器 + 扩展 + Node 测试环境共享全局 / shared globals (browser + ext + node test)
const baseGlobals = {
  // 浏览器环境 / browser globals
  window: 'readonly',
  document: 'readonly',
  navigator: 'readonly',
  location: 'readonly',
  globalThis: 'readonly',
  console: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  fetch: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  DOMParser: 'readonly',
  MutationObserver: 'readonly',
  Event: 'readonly',
  NodeFilter: 'readonly',
  ResizeObserver: 'readonly',
  IntersectionObserver: 'readonly',
  AbortController: 'readonly',
  Element: 'readonly',
  KeyboardEvent: 'readonly', // v10.5.0 P1-E：tests/e2e/*.mjs 节函数使用
  alert: 'readonly',
  confirm: 'readonly',
  Blob: 'readonly',
  FileReader: 'readonly',
  TextEncoder: 'readonly',
  crypto: 'readonly',
  history: 'readonly', // v7.0.5：hub.js 使用（浏览器全局，此前漏声明致误报）
  // 现代内建（v14.5.1：与 minimum_chrome_version 109 特性基线对齐——
  // 手写窄表每引入新内建需同步在此登记，KNOWLEDGE §9 特性基线表为准）
  structuredClone: 'readonly',
  AbortSignal: 'readonly',
  Buffer: 'readonly', // v14.5.1：e2e helpers 图片占位（node 环境）
  // 扩展 API / extension APIs
  chrome: 'readonly',
  // v15 构建器 banner 注入的全局（dist 产物专用，源码模式未定义——typeof 保护）
  __GR_BUNDLE__: 'readonly',
  __GR_SITE_SCRIPTS__: 'readonly',
  // 内容脚本全局命名空间 / content-script namespaces
  __GR__: 'readonly',
  __OPTS__: 'readonly',
  __GAME_RECOMMENDER_SITES__: 'readonly',
  __GAME_RECOMMENDER_PLATFORMS__: 'readonly',
  __GAME_RECOMMENDER_SITE_XDGAME__: 'readonly',
  __GAME_RECOMMENDER_SITE_XIANYUDANJI__: 'readonly',
  __GAME_RECOMMENDER_SITE_GAMER520__: 'readonly',
  __GAME_RECOMMENDER_SITE_3DMGAME__: 'readonly',
  __GAME_RECOMMENDER_SITE_ALI213__: 'readonly',
  __GAME_RECOMMENDER_SITE_GAMERSKY__: 'readonly',
  __GAME_RECOMMENDER_PLATFORM_STEAM__: 'readonly',
  __GR_PATTERNS__: 'readonly',
  escapeHtml: 'readonly',
  escapeAttr: 'readonly',
  safeHref: 'readonly', // v14.43.1（F4）：href 协议白名单全局（shared/escape.js 单源）
  // Node 测试环境 / Node test env
  process: 'readonly',
  module: 'readonly',
  require: 'readonly',
  __dirname: 'readonly',
  vi: 'readonly', // v10.5.0 P1-E：test-content-sim.mjs 引用 vitest 的 vi
  performance: 'readonly',
  btoa: 'readonly', // v10.4.4：SW 内 base64 编码（二维码跨域取图）
  atob: 'readonly', // v10.6.0：crypto-utils 信封 base64 解码
  Image: 'readonly', // v10.4.4：内容脚本构造图片对象（跨域二维码 dataURL 解码）
  prompt: 'readonly', // v10.6.0 F5：加密备份导入口令输入（options 页）
  // 油猴脚本 GM API（v14.14.1：userscript/game-radar.user.js）
  GM_getValue: 'readonly',
  GM_setValue: 'readonly',
  GM_deleteValue: 'readonly',
  GM_listValues: 'readonly',
  GM_registerMenuCommand: 'readonly',
  GM_xmlhttpRequest: 'readonly',
  TextDecoder: 'readonly' // v10.6.0：crypto-utils 明文解码
};

// 错误级正确性规则（源码 + 测试共用）/ shared correctness rules
const baseRules = {
  'no-undef': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-func-assign': 'error',
  'no-cond-assign': ['error', 'except-parens'],
  eqeqeq: ['error', 'smart'],
  'no-var': 'error',
  'prefer-const': 'error',
  'no-extra-semi': 'error'
};

export default [
  {
    // v10.2.0：第三方 vendored 库（lib/vendor/**）豁免 lint——压缩产物不适用
    // 源码风格规则（no-var/eqeqeq 等）
    // v14.22.2：dist/** 本地构建产物（外部工具链输出，git-ignored）豁免 lint——
    // 压缩包体不适用源码规则，存在即把错误计数冲至上万
    // v10.2.0：第三方 vendored 库（lib/vendor/**）豁免 lint——压缩产物不适用
    // 源码风格规则（no-var/eqeqeq 等）
    // v14.22.2：dist/** 本地构建产物（外部工具链输出，git-ignored）豁免 lint——
    // 压缩包体不适用源码规则，存在即把错误计数冲至上万
    // v15：next/**（game-radar v2 绿地树，TS strict 自治）豁免根 lint——其质量
    // 门禁 = 自带 tsc --noEmit strict（根配置无 TS parser，强扫必 133 错）
    ignores: ['lib/vendor/**', 'dist/**', '**/shared/preact-globals.js']
  },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest', // v14.5.1：与 tests 块对齐（新语法解析不再落后）
      sourceType: 'module',
      globals: baseGlobals
    },
    rules: {
      ...baseRules,
      // v4.1.2 增强：未使用变量升 error（代码已 0 警告，防新污染）
      'no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_', argsIgnorePattern: '^_' }]
      // 注：curly 未启用——项目单行语句花括号风格混合（约 196 处），
      // 强制规则需大规模自动修复制造 diff 噪音，暂以现状为准
    }
  },
  // v10.5.0 P1-E：测试文件（.mjs）纳入错误级正确性规则——此前 `**/*.js` 不匹配
  // .mjs、旧测试块无 rules，导致测试完全不被 lint。正确性规则全开；
  // 仅 no-unused-vars 降 warn（测试惯用临时 mock/未用断言变量较多，容忍之）。
  // Lint test files with correctness rules; relax unused-vars to warn only.
  {
    files: ['tests/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: baseGlobals
    },
    rules: {
      ...baseRules,
      'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_', argsIgnorePattern: '^_' }]
    }
  },
  {
    // v14.31.1（安全扫描链路替代，用户裁决 B+C）：eslint-plugin-security 接入
    // ——Mimosa 钩子禁用（2026-11-14）后的日常安全面门禁，与 Semgrep 发版深度
    // 扫描互补。**精选低误报规则集**而非 recommended 全开：
    // - detect-object-injection off——动态属性访问在本库是常态模式
    //  （steam-cache 字段路由/模块注册表/缓存键），误报淹没真实信号；
    // - detect-non-literal-regexp off——词表编译（retrieval-vocab）受控输入
    //   构造正则是设计用途，非注入面。
    // 其余 recommended 规则全开（eval/new Function/子进程/fs 路径/定时攻击/
    // 伪随机/不安全正则）。零警告纪律：新增告警 = 门禁红。
    // Security plugin with a curated low-noise rule set (object-injection and
    // non-literal-regexp are off with rationale — legit patterns in this repo).
    files: [
      'background/**/*.js',
      'content/**/*.js',
      'shared/**/*.js',
      'popup/**/*.js',
      'options/**/*.js',
      'dashboard/**/*.js',
      'hub/**/*.js',
      'freegames/**/*.js',
      'welcome/**/*.js',
      'adapters/**/*.js',
      'data/**/*.js'
    ],
    plugins: {
      security: (await import('eslint-plugin-security')).default // CJS 插件——ESM namespace 需取 default（否则 rules 表挂不上）
    },
    rules: {
      'security/detect-bidi-characters': 'error',
      'security/detect-invisible-characters': 'error',
      'security/detect-child-process': 'error',
      'security/detect-eval-with-expression': 'error',
      'security/detect-new-buffer': 'error',
      'security/detect-non-literal-fs-filename': 'error',
      'security/detect-non-literal-require': 'error',
      'security/detect-possible-timing-attacks': 'error',
      'security/detect-pseudoRandomBytes': 'error',
      'security/detect-object-injection': 'off', // 动态键访问为本库常态（字段路由/注册表）——误报大户，见块注释
      'security/detect-non-literal-regexp': 'off', // 词表编译受控输入构造正则=设计用途（retrieval-vocab），见块注释
      'security/detect-unsafe-regex': 'off' // v14.31.1 初装实测 13 处全为有界量词保守误报（{1,3}/{0,61} 线性形态）——逐条定性已登记 docs/reports/security-scan-v14.31.0；择批经 Semgrep ReDoS 规则复核后决定是否局部启用
    }
  }
];
