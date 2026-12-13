/**
 * Game Recommender - UI/内容层全局声明 / UI & Content Global Declarations
 *
 * v6.3.2（B1）：供 tsconfig.ui.json 的 checkJs 编译期检查——chrome API 与
 * 各命名空间全局（经典脚本注入的共享对象）。刻意宽松（any 级别）——
 * 形状由注入顺序与运行时保证，此处仅满足类型解析。
 * Loose declarations for UI/content checkJs: chrome API and namespace globals
 * injected by classic scripts. Deliberately any-typed.
 */

// 全局命名空间（globalThis.X 访问需 declare global）/ namespace globals
declare global {
  var __GR__: any; // 内容脚本命名空间（v6.0.0 起退场，兼容旧引用）
  var GR: any;
  var __GAME_RECOMMENDER_SITES__: any; // 适配规则（adapters 经典注入）
  var __GR_PATTERNS__: any; // 共享模式（shared/patterns.js 经典注入）
  // v14.34.5（noImplicitAny 收紧）：shared/ui-tokens.js 双形态 token 挂载——
  // classic 注入 window.__GR_TOKENS__，ESM 形态经 globalThis 重读（typeof 保护）
  var __GR_TOKENS__:
    | {
        PALETTE: Record<string, string>;
        THEME_LABELS: Record<string, string>;
      }
    | undefined;
  var __GR_PREACT__: {
    h: (...args: unknown[]) => any;
    render: (vnode: any, parent: Element | Document | ShadowRoot | DocumentFragment) => any;
    Fragment: any;
  }; // v15 阶段 3：preact 同步垫片（preact-globals.js 先于消费面 script 加载，恒非空） // v15 阶段 3：preact 同步垫片（preact-globals.js）
  // v14.39.0：shared/ui-text.js 双形态文案字典挂载（同 __GR_TOKENS__ 模式）
  var __GR_UI_TEXT__:
    | {
        TEXT: Record<string, any>;
        t: (key: string, vars?: Record<string, any>) => string;
      }
    | undefined;
  var __OPTS__: any; // 设置页命名空间（options 经典脚本共享）
  var __gameRecommenderTracker: boolean; // tracker 防重入守卫
  var __grBootPromise: Promise<any>; // v8.2.0：tracker boot 就绪信号（测试等待用）
  var __GR_MSG__: {
    sendMessage: (action: any, payload?: any, opts?: { timeout?: number }) => Promise<any>;
    toUserMessage: (e: unknown) => string;
  }; // v14 B8：+ toUserMessage
  interface Element {
    href?: any;
  } // 下载站链接元素（锚点属性宽松）
  var escapeHtml: (text: string) => string; // shared/escape.js 经典注入
  var __GR_SETTINGS_UTILS__: any; // shared/settings-utils.js（补丁保存/主题/跳转）
  var escapeAttr: (text: string) => string;
  var safeHref: (raw: unknown, base?: string) => string; // v14.43.1（F4）：href 协议白名单（shared/escape.js）
  // v15 构建器 banner 注入（dist 产物专用；源码模式未定义——typeof 保护访问）
  // Builder banner-injected globals (dist only; typeof-guarded in source mode)
  var __GR_BUNDLE__: boolean | undefined;
  var __GR_SITE_SCRIPTS__: string[] | undefined;
  // UI 层 DOM 访问宽松化（v6.3.2 决策）：UI 脚本风格代码中元素存在性/具体
  // 类型由浏览器运行时保证，此处降级 any 消除噪音——类型化价值聚焦业务
  // 字段与消息形状（DOM 语义检查放弃，注释记录决策）
  interface Document {
    querySelector(selectors: string): any;
    querySelectorAll(selectors: string): any;
    getElementById(elementId: string): any;
  }
  interface Node {
    querySelector(selectors: string): any;
    querySelectorAll(selectors: string): any;
    appendChild<T extends Node>(node: T): T;
    removeChild<T extends Node>(child: T): T;
  }
}

export {};

/** v15 阶段 3：preact 同步垫片（preact-globals.js 页面注入） */
