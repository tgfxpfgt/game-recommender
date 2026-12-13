/**
 * 游戏雷达 Game Radar - HTML 构建扫描词法器 / HTML-Build Scan Lexer
 *
 * v14.43.1（F3）：XSS 静态扫描此前以"含 .innerHTML = 的行"为入口——v15 阶段 3
 * 退役 innerHTML 后，HTML 改由模板助手 return `…` 经 dangerouslySetInnerHTML 注入，
 * 旧入口在生产代码命中 0 行（仅剩注释），检出恒 0 ≤ 基线 75 → 护栏失明（空转）。
 * 本模块提供**与注入方式无关**的词法层：把 JS 切成 token，取出全部模板字面量
 * （含嵌套）与"含 HTML 标签的字符串拼接链"的操作数，供 test-integrity-security
 * 判定插值防护。非 vitest 套件（不匹配 test-*.mjs）。
 *
 * Why no parser package: typescript@7 的 npm 包不暴露 JS 编译 API；acorn/espree/
 * @babel/parser 仅是传递依赖（未声明，门禁不得直接 import）。实现为"模板字面量 +
 * 字符串 + 注释 + 正则字面量"状态机；`/` 的正则/除法歧义按前一有效 token 判定
 * （前一 token 是标识符/字面量/`)`/`]` → 除法，否则正则）。落地前已对全部生产 JS
 * 与 acorn 逐字交叉校验：90 文件 / 337 模板，定位 0 差异（复审报告 F3 节）。
 */

import { createHash } from 'node:crypto';

// ———— 判定规则（白名单制：默认可疑，明确放行）————
// ① 转义函数完整包裹 / fully wrapped by an escape function
const SAFE_INTERP_RE = /^\s*(?:[\w.]*\.)?(?:esc|escA|esc2|escapeHtml|escapeAttr)\s*\([\s\S]*\)$/;
// ② 受控方法：输出格式确定的数值/日期格式化（内部无原始数据透出）
//    Controlled methods: numeric/date formatting whose output format is fixed
const CONTROLLED_RE =
  /^\s*(?:[\w.]+\.)?(?:toFixed|toLocaleDateString|toLocaleString|formatRelativeTime|formatElapsed|formatDate|encodeURIComponent|Number|parseInt|parseFloat|Math\.(?:round|floor|ceil|min|max|abs|trunc))\s*\([\s\S]*\)$/;
const CONTROLLED_BARE_RE = /^\s*Number\(\s*\)$/; // Number() 无实参形态
const NUMERIC_RESULT_RE = /\)\.toFixed\(\s*\d*\s*\)\s*$/; // `…).toFixed(1)` 结果必为数值串

export const HTML_TAG_RE = /<\/?[a-zA-Z][^>]*>/;

// ———— 词法器 / Lexer ————
const REGEX_AFTER_KEYWORD = new Set([
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'delete',
  'void',
  'instanceof',
  'new',
  'do',
  'else',
  'yield',
  'await',
  'throw'
]);
const IDENT_START_RE = /[A-Za-z_$\u0080-\uFFFF]/;
const IDENT_RE = /[A-Za-z_$\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*/y;
const NUM_RE =
  /0[xX][0-9a-fA-F_]+n?|0[oO][0-7_]+n?|0[bB][01_]+n?|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?[\d_]+)?n?|\.\d[\d_]*(?:[eE][+-]?[\d_]+)?/y;
// 多字符运算符（长在前）/ multi-char operators, longest first
const PUNCTS = [
  '>>>=',
  '===',
  '!==',
  '**=',
  '<<=',
  '>>=',
  '>>>',
  '&&=',
  '||=',
  '??=',
  '=>',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '%=',
  '&=',
  '|=',
  '^=',
  '**',
  '<<',
  '>>'
];

/**
 * 把源码区间切成 token / Slice a source range into tokens.
 * token.t: 'tpl'（模板字面量，带 quasis 与 exprs）/ 'str' / 'num' / 'ident' / 'regex' / 'punct'
 * @param {string} src
 * @param {number} from
 * @param {number} to
 * @returns {Array<Record<string, any>>}
 */
export function tokenize(src, from = 0, to = src.length) {
  /** @type {Array<Record<string, any>>} */
  const out = [];
  /** 帧栈：tpl 帧 = 反引号内；expr 帧 = `${` 之后按花括号配平
   * Frame stack: tpl = inside backticks; expr = after `${` until braces balance
   * @type {Array<{kind:'tpl',start:number,quasis:string[],exprs:Array<{start:number,end:number}>}|{kind:'expr',start:number,brace:number}>} */
  const stack = [];
  const inTpl = () => stack.length > 0 && stack[stack.length - 1].kind === 'tpl';
  let i = from;
  let valueLike = false; // 前一 token 是否"值"（标识符/字面量/`)`/`]`）——其后 / 是除法
  let lastWord = ''; // 前一 token 是关键字时记其名
  const push = (/** @type {string} */ t, /** @type {number} */ start, /** @type {number} */ end) => {
    out.push({ t, start, end, text: src.slice(start, end) });
  };
  const skipString = () => {
    const q = src[i];
    const s = i;
    i++;
    while (i < to) {
      const c = src[i];
      if (c === '\\') i += 2;
      else if (c === q) {
        i++;
        break;
      } else if (c === '\n')
        break; // 未闭合（语法错误）：停在行尾
      else i++;
    }
    push('str', s, Math.min(i, to));
    valueLike = true;
    lastWord = '';
  };
  const skipRegex = () => {
    const s = i;
    i++;
    let inClass = false;
    while (i < to) {
      const c = src[i];
      if (c === '\\') i += 2;
      else if (c === '[') {
        inClass = true;
        i++;
      } else if (c === ']') {
        inClass = false;
        i++;
      } else if (c === '/' && !inClass) {
        i++;
        break;
      } else if (c === '\n') break;
      else i++;
    }
    while (i < to && /[a-z]/i.test(src[i])) i++; // flags
    push('regex', s, Math.min(i, to));
    valueLike = true;
    lastWord = '';
  };
  if (from === 0 && src.startsWith('#!')) i = src.indexOf('\n') + 1 || to; // shebang

  while (i < to) {
    if (inTpl()) {
      const c = src[i];
      const cur = /** @type {any} */ (stack[stack.length - 1]);
      if (c === '\\') {
        cur.quasis[cur.quasis.length - 1] += src.slice(i, i + 2);
        i += 2;
      } else if (c === '`') {
        const f = /** @type {any} */ (stack.pop());
        out.push({
          t: 'tpl',
          start: f.start,
          end: i + 1,
          text: src.slice(f.start, i + 1),
          quasis: f.quasis,
          exprs: f.exprs
        });
        valueLike = true;
        lastWord = '';
        i++;
      } else if (c === '$' && src[i + 1] === '{') {
        cur.quasis.push('');
        stack.push({ kind: 'expr', start: i + 2, brace: 1 });
        i += 2;
      } else {
        cur.quasis[cur.quasis.length - 1] += c;
        i++;
      }
      continue;
    }
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < to && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 || e + 2 > to ? to : e + 2;
    } else if (c === "'" || c === '"') skipString();
    else if (c === '`') {
      stack.push({ kind: 'tpl', start: i, quasis: [''], exprs: [] });
      i++;
    } else if (c === '/') {
      if (valueLike || REGEX_AFTER_KEYWORD.has(lastWord)) {
        // 除法或 /= 赋值 / division (or /=)
        push('punct', i, src[i + 1] === '=' ? i + 2 : i + 1);
        i += src[i + 1] === '=' ? 2 : 1;
        valueLike = false;
        lastWord = '';
      } else skipRegex();
    } else if (c === '}' && stack.length > 0 && stack[stack.length - 1].kind === 'expr') {
      const f = /** @type {any} */ (stack.pop());
      /** @type {any} */ (stack[stack.length - 1]).exprs.push({ start: f.start, end: i });
      valueLike = true; // 表达式结果是"值"
      i++;
    } else if (/\s/.test(c)) i++;
    else if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      NUM_RE.lastIndex = i;
      const m = NUM_RE.exec(src);
      const end = m ? m[0].length + i : i + 1;
      push('num', i, end);
      i = end;
      valueLike = true;
      lastWord = '';
    } else if (IDENT_START_RE.test(c)) {
      IDENT_RE.lastIndex = i;
      const m = IDENT_RE.exec(src);
      const end = m ? m[0].length + i : i + 1;
      const word = src.slice(i, end);
      push('ident', i, end);
      i = end;
      valueLike = !REGEX_AFTER_KEYWORD.has(word);
      lastWord = valueLike ? '' : word;
    } else if (c === '{' && stack.length > 0 && stack[stack.length - 1].kind === 'expr') {
      /** @type {any} */ (stack[stack.length - 1]).brace++;
      push('punct', i, i + 1);
      valueLike = false;
      i++;
    } else {
      const p = PUNCTS.find((p) => src.startsWith(p, i)) || c;
      const end = i + p.length;
      push('punct', i, end);
      i = end;
      // `)`/`]`/`++`/`--` 之后是"值语境"——其后的 / 是除法
      valueLike = p === ')' || p === ']' || p === '++' || p === '--';
      lastWord = '';
    }
  }
  return out;
}

/** 行号（1 起）/ 1-based line number of an offset */
export function lineOf(src, pos) {
  return src.slice(0, pos).split('\n').length;
}

/** 空白归一（哈希键口径）/ whitespace-normalized text (the hash key) */
export const normalizeExpr = (/** @type {string} */ s) => s.replace(/\s+/g, ' ').trim();

/** 登记键：归一化表达式 sha256 前 12 位 / allowlist key: 12 hex of sha256 */
export function hashOf(/** @type {string} */ normalized) {
  return createHash('sha256').update(normalized).digest('hex').slice(0, 12);
}

// ———— 插值防护判定 / Interpolation safety ————
/**
 * 顶层三元拆分（`?` 与配对的 `:` 均在括号深度 0）；非三元返回 null。
 * Split a top-level ternary; null when the expression is not one.
 * @param {Array<Record<string, any>>} toks
 * @returns {{yes: string, no: string} | null}
 */
function splitTernary(toks) {
  const at = (/** @type {number} */ k) => (toks[k].t === 'punct' ? toks[k].text : '');
  let depth = 0;
  let q = -1;
  for (let k = 0; k < toks.length; k++) {
    const p = at(k);
    if (p === '(' || p === '[' || p === '{') depth++;
    else if (p === ')' || p === ']' || p === '}') depth--;
    else if (p === '?' && depth === 0) {
      q = k;
      break;
    }
  }
  if (q < 0) return null;
  depth = 0;
  let nested = 0;
  for (let k = q + 1; k < toks.length; k++) {
    const p = at(k);
    if (p === '(' || p === '[' || p === '{') depth++;
    else if (p === ')' || p === ']' || p === '}') depth--;
    else if (p === '?' && depth === 0) nested++;
    else if (p === ':' && depth === 0) {
      if (nested === 0) {
        const text = (/** @type {number} */ a, /** @type {number} */ b) =>
          toks
            .slice(a, b)
            .map((t) => t.text)
            .join(' ');
        return { yes: text(q + 1, k), no: text(k + 1, toks.length) };
      }
      nested--;
    }
  }
  return null;
}

const isOpen = (/** @type {string} */ p) => p === '(' || p === '[' || p === '{';
const isClose = (/** @type {string} */ p) => p === ')' || p === ']' || p === '}';

/** 文本是否被一对括号整体包住（且不含顶层逗号）/ fully wrapped by one bracket pair */
function isWrapped(text) {
  const toks = tokenize(text);
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== 'punct') continue;
    const p = toks[k].text;
    if (isOpen(p)) depth++;
    else if (isClose(p)) {
      depth--;
      if (depth === 0 && k !== toks.length - 1) return false;
    } else if (depth === 0 && (p === ',' || p === ';')) return false;
  }
  return depth === 0;
}

/**
 * 表达式是否"按语法可证安全"（无需登记）。能证明的只有四类：
 * ① 转义函数完整包裹 ② 受控数值/日期格式化 ③ 仅由字面量（不含 HTML 标签）与括号组成
 * ④ 三元表达式且两个分支各自可证安全。其余一律判"待登记"（默认可疑）。
 * 含内嵌模板的表达式委托给模板扫描（该子模板被独立受检）。
 * Prove safety purely from syntax: escape-wrapped, controlled formatting,
 * literal-only, or a ternary whose branches are both provably safe.
 * @param {string} text
 * @param {number} depth
 * @returns {boolean}
 */
export function isSafeInterp(text, depth = 0) {
  let t = text.trim();
  if (!t) return true;
  if (SAFE_INTERP_RE.test(t) || CONTROLLED_RE.test(t) || CONTROLLED_BARE_RE.test(t)) return true;
  if (NUMERIC_RESULT_RE.test(t)) return true;
  // 外层括号剥离后再判（`(a ? 'x' : 'y')`）——原文本须被一对括号整体包住
  for (let guard = 0; guard < 4 && t.startsWith('(') && t.endsWith(')'); guard++) {
    if (!isWrapped(t)) break;
    const strip = t.slice(1, -1);
    if (isSafeInterp(strip, depth)) return true;
    t = strip;
  }
  const toks = tokenize(t);
  if (toks.some((k) => k.t === 'tpl')) return true; // 委托：子模板独立受检
  const literalOnly = toks.every(
    (k) =>
      k.t === 'num' ||
      (k.t === 'str' && !HTML_TAG_RE.test(k.text)) ||
      (k.t === 'punct' && (k.text === '(' || k.text === ')'))
  );
  if (literalOnly) return true;
  if (depth >= 4) return false;
  const tern = splitTernary(toks);
  if (!tern) return false;
  return isSafeInterp(tern.yes, depth + 1) && isSafeInterp(tern.no, depth + 1);
}

// ———— 扫描入口 / Scans ————
/** 一条待登记检出 / one finding awaiting allowlist registration */
function finding(/** @type {string} */ file, /** @type {number} */ line, /** @type {string} */ raw) {
  const expr = normalizeExpr(raw);
  return { file, line, expr, h: hashOf(expr) };
}

/**
 * 一个插值表达式在 HTML 语境下的待登记检出（递归）。
 * - 转义函数完整包裹 → 整体已转义（含其内嵌模板），不下钻；
 * - 含内嵌模板 → 委托：对子模板的每个插值递归受检（无标签的子模板不会被顶层
 *   模板扫描单独看到，必须在此接力，否则 `${cond ? `${raw}` : ''}` 漏检），
 *   并对表达式文本再跑一遍拼接链扫描（表达式内部的字符串拼接同样受检）；
 * - 其余：按语法可证安全 → 放行；否则计一条。
 * Findings for one interpolation in an HTML context (recursive).
 * @param {string} expr
 * @param {string} file
 * @param {number} line
 * @param {number} depth
 * @returns {Array<{file: string, line: number, expr: string, h: string}>}
 */
function interpFindings(expr, file, line, depth = 0) {
  const t = expr.trim();
  if (!t) return [];
  if (SAFE_INTERP_RE.test(t)) return [];
  const toks = tokenize(t);
  if (!toks.some((k) => k.t === 'tpl')) return isSafeInterp(t) ? [] : [finding(file, line, t)];
  if (depth >= 4) return [];
  const out = scanConcatOperands(t, file, depth + 1, line);
  for (const k of toks) {
    if (k.t !== 'tpl') continue;
    for (const e of k.exprs) out.push(...interpFindings(t.slice(e.start, e.end), file, line, depth + 1));
  }
  return out;
}

/**
 * 模板插值扫描：含 HTML 标签的模板字面量（含嵌套）里，每个 `${…}` 的待登记检出。
 * Scan HTML-bearing templates (nested included); every interpolation that is
 * not provably safe from syntax becomes a finding.
 * @param {string} src
 * @param {string} file
 * @returns {Array<{file: string, line: number, expr: string, h: string}>}
 */
export function scanTemplateInterps(src, file) {
  const out = [];
  for (const k of tokenize(src)) {
    if (k.t !== 'tpl' || !HTML_TAG_RE.test(k.quasis.join(''))) continue;
    for (const e of k.exprs) {
      const raw = src.slice(e.start, e.end);
      out.push(...interpFindings(raw, file, lineOf(src, e.start + (raw.match(/^\s*/) || [''])[0].length)));
    }
  }
  return out;
}

// ———— 拼接链操作数边界（深度 0 上除 `.` 与括号外的任何 token 均为边界）————
/** `+` 右侧操作数的 token 下标区间 / token index range of the operand right of `+` */
function operandRight(toks, j) {
  let depth = 0;
  let b = j - 1;
  const a = j;
  for (; j < toks.length; j++) {
    const t = toks[j];
    if (t.t !== 'punct') {
      b = j;
      continue;
    }
    if (isOpen(t.text)) depth++;
    else if (isClose(t.text)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && t.text !== '.') break;
    b = j;
  }
  return b >= a ? { a, b } : null;
}

/** `+` 左侧操作数的 token 下标区间 / token index range of the operand left of `+` */
function operandLeft(toks, j) {
  let depth = 0;
  let a = j + 1;
  const b = j;
  for (; j >= 0; j--) {
    const t = toks[j];
    if (t.t === 'ident' && REGEX_AFTER_KEYWORD.has(t.text)) break; // return x + …
    if (t.t !== 'punct') {
      a = j;
      continue;
    }
    if (isClose(t.text)) depth++;
    else if (isOpen(t.text)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && t.text !== '.') break;
    a = j;
  }
  return a <= b ? { a, b } : null;
}

/**
 * 字符串拼接链扫描：形如 '<div>' + x + '</div>'（HTML 以引号字符串拼接构建——
 * 模板扫描看不见）。一条链 = 由 `+` 连接的最大操作数序列；链内只要有一个
 * 含 HTML 标签的字符串字面量，链上每个非"纯字面量"操作数都按 interpFindings 判定。
 * Scan string-concatenation HTML builders: within one `+`-chain that contains at
 * least one HTML-bearing string literal, every non-literal operand is checked.
 * @param {string} src
 * @param {string} file
 * @param {number} depth 嵌套深度（由 interpFindings 递归传入；顶层为 0）
 * @param {number} [lineOverride] 嵌套调用时行号取外层插值所在行（表达式文本内算不出真实行号）
 * @returns {Array<{file: string, line: number, expr: string, h: string}>}
 */
export function scanConcatOperands(src, file, depth = 0, lineOverride) {
  const toks = tokenize(src);
  const out = [];
  const seen = new Set();
  for (let p = 0; p < toks.length; p++) {
    if (toks[p].t !== 'punct' || toks[p].text !== '+') continue;
    // 向左走到链头 / walk left to the chain head
    let q = p;
    let head = null;
    for (let guard = 0; q > 0 && guard < 500; guard++) {
      const span = operandLeft(toks, q - 1);
      if (!span) break;
      head = span;
      const prev = toks[span.a - 1];
      if (!prev || prev.t !== 'punct' || prev.text !== '+') break;
      q = span.a - 1;
    }
    if (!head) continue;
    const headStart = toks[head.a].start; // 链头首 token 起点 = 链的唯一标识
    if (seen.has(headStart)) continue;
    seen.add(headStart);
    // 整条链的操作数 / every operand of the chain
    const ops = [head];
    let tail = head;
    for (let guard = 0; guard < 500; guard++) {
      const plus = toks[tail.b + 1];
      if (!plus || plus.t !== 'punct' || plus.text !== '+') break;
      const next = operandRight(toks, tail.b + 2);
      if (!next) break;
      ops.push(next);
      tail = next;
    }
    const hasHtml = toks.slice(head.a, tail.b + 1).some((t) => t.t === 'str' && HTML_TAG_RE.test(t.text));
    if (!hasHtml) continue;
    for (const s of ops) {
      const parts = toks.slice(s.a, s.b + 1);
      const start = parts[0].start;
      const raw = src.slice(start, parts[parts.length - 1].end);
      const line = lineOverride ?? lineOf(src, start + (raw.match(/^\s*/) || [''])[0].length);
      // 纯字符串/数值字面量操作数：静态文本
      if (parts.every((t) => t.t === 'str' || t.t === 'num')) continue;
      out.push(...interpFindings(raw, file, line, depth));
    }
  }
  return out;
}
