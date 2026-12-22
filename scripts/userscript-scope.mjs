/**
 * 游戏雷达 Game Radar - 油猴移植范围与基线判定 / Userscript Port Scope & Baseline
 *
 * v14.43.3（复审 D6 落实）：油猴版的定位 = **核心子集移植**（列表徽章 / 详情
 * 浮窗 / 匹配管线；范围与有意差异写在脚本头注）。据此重订门禁口径——
 * 此前按"扩展与油猴的 minor 版本差"阻断（上限写死 14），等价于要求油猴随
 * 扩展每个 minor 联动，与"核心子集"的定位自相矛盾：扩展每 bump 一次 minor
 * 门禁必红，只能靠无意义地抬高 @version 消警（"零缺口"的误导由此而来）。
 *
 * 现行口径（纯函数，供 release-smoke 与单测共用）：
 *   · 阻断：@version 缺失 / 与脚本内 SCRIPT_VERSION 不一致 / 超前于扩展 /
 *     头注缺定位声明 PORT_SCOPE（范围漂移必须显式发生）；
 *   · 告警：minor 差距 > 3（提示按功能口径同步，不再阻断）。
 * 真正要防的"共享逻辑快照落后"由词表快照门禁负责（build-userscript 幂等 +
 * test-userscript-pure），与版本号差无关。
 *
 * Userscript port-scope gate: the userscript is a core-subset port, so a
 * growing minor-version gap is a warning, not a failure; a missing scope
 * declaration is a failure.
 */
export const PORT_SCOPE = 'core-subset';
/** 脚本头注中的定位声明（逐字匹配） */
export const SCOPE_MARK = `PORT_SCOPE: ${PORT_SCOPE}`;
/** minor 差距超过该值仅告警（不阻断） */
export const GAP_WARN = 3;

/** 单调 minor 序号（major*1000+minor），用于移植基线差距 / minor index */
export function minorIndexOf(v) {
  const [ma, mi] = String(v).split('.').map(Number);
  return (ma || 0) * 1000 + (mi || 0);
}

/** 版本三元组比较：a>b → 1，a<b → -1，相等 → 0 */
export function cmpVer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

/**
 * @param {{headerVer: string|undefined, constVer: string|undefined, manifestVer: string, source: string}} p
 * @returns {{errors: string[], warnings: string[], gap: number}}
 */
export function judgeUserscriptPort({ headerVer, constVer, manifestVer, source }) {
  const errors = [];
  const warnings = [];
  if (!headerVer) errors.push('油猴脚本缺 @version');
  if (constVer !== headerVer) {
    errors.push(`油猴 SCRIPT_VERSION (${constVer}) != @version (${headerVer})——内部不一致`);
  }
  if (headerVer && cmpVer(headerVer, manifestVer) > 0) {
    errors.push(`油猴 @version (${headerVer}) 超前于 manifest (${manifestVer})——油猴移植基线不得高于扩展当前版`);
  }
  if (!String(source || '').includes(SCOPE_MARK)) {
    errors.push(`油猴脚本头注缺定位声明「${SCOPE_MARK}」——移植范围（核心子集）必须显式声明，避免"全功能同步"的误导`);
  }
  const gap = headerVer ? minorIndexOf(manifestVer) - minorIndexOf(headerVer) : 0;
  if (headerVer && gap > GAP_WARN) {
    warnings.push(
      `油猴移植基线 ${headerVer} 落后扩展 ${gap} 个 minor——核心子集不随扩展 minor 联动；` +
        '仅在功能口径同步后递增 @version（词表快照另有门禁）'
    );
  }
  return { errors, warnings, gap };
}
