/**
 * 游戏雷达 Game Radar - 主机名 ↔ 站点域名匹配单源 / Host ↔ site-domain matching
 *
 * v14.43.1（复审 F4）：站点归属判断此前散落 6 处 `host.includes(domain)`——子串
 * 匹配是超集：`store.steampowered.com.evil.tld`、`notxdgame.com` 同样命中（追踪
 * 开关 / Steam 页功能 / 适配器规则选择 / 布局兜底全部被仿冒域触发）。规则 domains
 * 自 v10.5.0 起强制为裸主机名（background/core/rules.js SITE_DOMAIN_RE，注入面就
 * 按它拼 `*://<d>/*`），故正确语义 = **相等或子域、标签边界严格**——与
 * content/tracker.js 的 disabledSites 判断同式（经典脚本内联，真值表由
 * test-match-consensus 双向钉死）。内容侧 ESM 模块一律 import 本单源，勿再写
 * includes/endsWith 副本。
 *
 * Before v14.43.1 six call sites matched hosts with `includes()` — a superset
 * that also hits look-alike hosts. Rule domains are bare hostnames (validated
 * in background/core/rules.js) and are turned into `*://<d>/*` match patterns,
 * so the correct semantics is "equal or subdomain, strict label boundary" —
 * the same rule content/tracker.js applies inline for disabledSites.
 */

/**
 * 主机名是否属于站点域名（相等或子域；大小写与末尾点归一；空值一律 false）。
 * @param {unknown} host 页面主机名（location.hostname）
 * @param {unknown} site 站点域名（裸主机名，可带子域）
 * @returns {boolean}
 */
export function hostMatchesSite(host, site) {
  const h = typeof host === 'string' ? host.trim().toLowerCase().replace(/\.$/, '') : '';
  const s = typeof site === 'string' ? site.trim().toLowerCase().replace(/\.$/, '') : '';
  if (!h || !s) return false;
  return h === s || h.endsWith('.' + s);
}

/**
 * 主机名是否属于站点域名列表中的任一项（非数组一律 false；空数组的"全追踪"
 * 语义由调用方自行决定，本函数不做特例）。
 * @param {unknown} host
 * @param {unknown} sites
 * @returns {boolean}
 */
export function hostMatchesAny(host, sites) {
  return Array.isArray(sites) && sites.some((s) => hostMatchesSite(host, s));
}
