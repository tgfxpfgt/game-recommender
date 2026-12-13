/**
 * 游戏雷达 Game Radar - 下载站搜索 / Download Site Search
 *
 * 多搜索词策略 + 跨语言匹配算法 + 链接匹配度评分；详情页元信息提取
 * （更新日期/版本/大小/网盘链接与提取码）；百度网盘链接拼接。
 * 正则提取统一走 utils.regexMatch / regexExecAll（纯正则匹配）。
 * Multi-term search with cross-language matching; detail-page meta extraction;
 * Baidu Pan URL concatenation. Regex extraction goes through the shared
 * regexMatch / regexExecAll helpers (pure regex matching).
 */
import { getDownloadSites } from '../core/rules.js';
import { fetchWithTimeout, regexMatch, regexExecAll } from '../core/utils.js';
import { cleanGameName, parseGameTitle } from '../core/title-parser.js';
import { recordDownloadUrl } from '../storage/download-urls.js';
import { getSearchCache, setSearchCache } from '../storage/search-cache.js';
import { Logger } from '../storage/logger.js';
import { hostMatchesSite } from '../../shared/site-host.js'; // v14.43.1：站点归属单源

// 链接匹配度评分（0-100）：规范化后全等/包含/分段/跨语言独立比较
// Link match score (0-100): normalized equality/inclusion/segments/cross-language
/** @param {string} linkText @param {string} searchName */
export function calcLinkMatchScore(linkText, searchName) {
  /** @param {string} s */
  const norm = (s) => (s || '').toLowerCase().replace(/[\s\-_:：|\/'!！?？\[\]()（）]/g, '');
  const nt = norm(linkText);
  const ns = norm(searchName);
  if (!nt || !ns || nt.length < 2 || ns.length < 2) return 0;
  if (nt === ns) return 100;
  if (nt.includes(ns)) return 85;
  if (ns.includes(nt) && nt.length >= 4) return 70;

  // 分段比较（按 | 和 / 拆分）/ Segment comparison
  const segments = linkText
    .split(/[|\/]/)
    .map((/** @type {string} */ s) => norm(s))
    .filter((/** @type {string} */ s) => s.length >= 2);
  for (const seg of segments) {
    if (seg === ns) return 95;
    if (seg.includes(ns)) return 80;
    if (ns.includes(seg) && seg.length >= 4) return 65;
  }

  // 跨语言匹配：按非目标字符分段提取中英文子串，独立比较。
  // v3.3.10 数字保护：搜索词段含数字而链接段不含 → 该段不匹配——
  // "spiritofthenorth2"(二代) 不再匹配 "spiritofthenorth"(一代页)，
  // 防续作检索错配（与 nameMatchesSearch 的续作防护同思路）。
  // Cross-language matching with sequel-number protection (v3.3.10): when the
  // search segment carries a digit the link segment lacks, the pair is rejected.
  /** @param {string} s */
  function splitLang(s) {
    const text = String(s || '');
    const en = text
      .split(/[^a-z0-9\s']+/i)
      .map(norm)
      .filter((m) => m.length >= 2);
    const cn = text.split(/[^\u4e00-\u9fff\u3400-\u4dbf]+/).filter((m) => m.length >= 2);
    return { en, cn };
  }

  const linkLang = splitLang(linkText);
  const searchLang = splitLang(searchName);

  // 数字保护：搜索词段有数字但链接段没有 → 拒绝该段（续作 vs 前作）
  // Digit guard: a search segment with digits must not match a digit-less link segment
  /** @param {string} se @param {string} le */
  function digitGapRejects(se, le) {
    return /\d/.test(se) && !/\d/.test(le);
  }

  let enScore = 0;
  let cnScore = 0;

  if (searchLang.en.length > 0 && linkLang.en.length > 0) {
    let bestEn = 0;
    for (const se of searchLang.en) {
      for (const le of linkLang.en) {
        if (digitGapRejects(se, le)) continue;
        if (le === se) {
          bestEn = Math.max(bestEn, 100);
        } else if (le.includes(se) && se.length >= 4) {
          bestEn = Math.max(bestEn, 85);
        } else if (se.includes(le) && le.length >= 4) {
          bestEn = Math.max(bestEn, 75);
        }
      }
    }
    enScore = bestEn;
  }

  if (searchLang.cn.length > 0 && linkLang.cn.length > 0) {
    let bestCn = 0;
    for (const sc of searchLang.cn) {
      for (const lc of linkLang.cn) {
        if (digitGapRejects(sc, lc)) continue;
        if (lc === sc) {
          bestCn = Math.max(bestCn, 100);
        } else if (lc.includes(sc) && sc.length >= 2) {
          bestCn = Math.max(bestCn, 85);
        } else if (sc.includes(lc) && lc.length >= 2) {
          bestCn = Math.max(bestCn, 75);
        }
      }
    }
    cnScore = bestCn;
  }

  if (enScore > 0 && cnScore > 0) {
    return Math.round((enScore + cnScore) / 2);
  }
  return Math.max(enScore, cnScore);
}

// 详情页元信息提取（更新日期/版本/大小/网盘链接与提取码）
// Detail-page meta extraction (date/version/size/pan URL & code)
// v10.7.0 批次4：第 2 参改传站点规则对象（读 features.detailMetaVersion 声明，
// 不再写死 siteKey === 'xdgame'；自定义站声明该 feature 即获得同款解析）
/** @param {string} html @param {any} site */
export function extractDetailMeta(html, site) {
  const features = (site && site.features) || {};
  const meta = { updateDate: '', version: '', size: '', panUrl: '', panCode: '' };
  if (!html) return meta;

  const h1Match = regexMatch(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h1Text = h1Match ? h1Match[1].replace(/<[^>]+>/g, '').trim() : '';

  // 更新日期
  const dateLabelMatch = regexMatch(
    html,
    /(?:更新时间|最近更新|发布日期)[^0-9]{0,15}([0-9]{4}[-\/年][0-9]{1,2}[-\/月][0-9]{1,2})/
  );
  if (dateLabelMatch) {
    meta.updateDate = dateLabelMatch[1].replace(/[年月]/g, '-').replace(/日$/, '');
  }

  // 版本 + 大小（按站点 feature 声明解析）
  if (features.detailMetaVersion === true) {
    const verIntroMatch = regexMatch(html, /版本介绍<\/h[0-9]>\s*<p>([\s\S]*?)<\/p>/i);
    if (verIntroMatch) {
      const verLine = verIntroMatch[1].replace(/<[^>]+>/g, '');
      const vMatch = regexMatch(verLine, /\b([Vv]?\d+(?:\.\d+)+)\b/) || regexMatch(verLine, /(Build\.?\d+)/i);
      if (vMatch) meta.version = vMatch[1];
      const sizeMatch = regexMatch(verLine, /容量\s*([0-9.]+\s*(?:GB|MB|TB|G\b|M\b))/i);
      if (sizeMatch) meta.size = sizeMatch[1].trim();
    }
  }

  if (!meta.version && h1Text) {
    const h1Ver = regexMatch(h1Text, /\b([Vv]\d+(?:\.\d+)+)\b/) || regexMatch(h1Text, /(Build\.?\d+)/i);
    if (h1Ver) meta.version = h1Ver[1];
  }

  // v4.2.0：通用"版本标签"提取（gamer520 等站的"游戏版本：V1.2.3"——
  // 此前仅 xdgame 的"版本介绍"段落与 h1 回退，其他站版本恒为空）
  // Generic version-label extraction (e.g. gamer520 "游戏版本：V1.2.3").
  if (!meta.version) {
    const verLabelMatch = regexMatch(html, /(?:游戏版本|版本号|游戏版本号)[：:]\s*([Vv]?\d+(?:\.\d+)+|Build\.?\d+)/i);
    if (verLabelMatch) meta.version = verLabelMatch[1];
  }

  if (!meta.size) {
    const sizeLabelMatch = regexMatch(html, /(?:容量|游戏大小|文件大小|资源大小)[^0-9]{0,10}([0-9.]+\s*(?:GB|MB|TB))/i);
    if (sizeLabelMatch) meta.size = sizeLabelMatch[1].trim();
  }

  // 提取网盘链接（百度/阿里/115/夸克/微云），支持 <a href> 与纯文本
  const panUrlPattern =
    /https?:\/\/(?:pan\.baidu\.com\/(?:s\/[\w-]+|share\/init\?surl=[\w-]+)|aliyundrive\.com\/s\/[\w]+|alipan\.com\/s\/[\w]+|115\.com\/s\/[\w-]+|quark\.cn\/s\/[\w]+|weiyun\.com\/[\w]+)/i;
  const panUrlMatch = regexMatch(html, panUrlPattern);
  if (panUrlMatch) {
    meta.panUrl = panUrlMatch[0].replace(/&amp;/g, '&');

    // 在网盘链接附近查找提取码
    const idx = html.indexOf(panUrlMatch[0]);
    const nearby = html.substring(Math.max(0, idx - 300), idx + panUrlMatch[0].length + 500);
    const codeMatch = regexMatch(nearby, /(?:提取码|密码|访问码|pwd|access\s*code)[：:\s]*([a-zA-Z0-9]{4,6})/i);
    if (codeMatch) meta.panCode = codeMatch[1];
  }

  return meta;
}

// 搜索指定游戏在各下载站的资源（siteKeys 为空时搜索全部）
// Search download sites for a game (siteKeys = null → all configured sites)
/**
 * 搜索指定游戏在各下载站的资源（siteKeys 为空时搜索全部）
 * @param {string} gameName
 * @param {string|number|null} [appId]
 * @param {Array<string>|null} [siteKeys]
 */
export async function searchDownloadSites(gameName, appId, siteKeys = null) {
  // v6.4.3：搜索结果缓存（24h——资源页变化慢，命中免去逐站逐词请求）
  const cached = await getSearchCache(gameName, appId, siteKeys);
  if (cached) return cached;
  let results = [];
  // 仅检索指定的站点
  const allSites = await getDownloadSites();
  const sitesToSearch = siteKeys ? allSites.filter((s) => siteKeys.includes(s.key)) : allSites;

  // 生成多个搜索词，按优先级排序：清洗主名 → parseGameTitle 候选 → 原始名
  /** @type {string[]} */
  const searchTerms = [];
  const seenTerms = new Set();
  function addTerm(/** @type {any} */ t) {
    t = String(t ?? ''); // v10.9：边界防御（gameName 异型不崩整条搜索链）
    const key = t.toLowerCase().trim();
    if (key.length >= 2 && !seenTerms.has(key)) {
      seenTerms.add(key);
      searchTerms.push(t);
    }
  }
  addTerm(cleanGameName(gameName) || gameName);
  parseGameTitle(gameName).forEach((t) => addTerm(t));
  addTerm(gameName);

  // v9.3.0：站点间并发搜索（每站词间保持串行 + 高分提前终止——网络礼貌与
  // 长尾改善兼顾；此前 N 站 × M 词全串行，反查耗时随站点数线性增长）
  const siteResults = await Promise.all(
    sitesToSearch.map(async (site) => {
      const primaryTerm = searchTerms[0];
      const result = {
        key: site.key,
        name: site.name,
        found: false,
        detailUrl: '',
        searchUrl: site.searchUrl(primaryTerm),
        updateDate: '',
        version: '',
        size: '',
        panUrl: '',
        panCode: ''
      };
      try {
        // 依次尝试每个搜索词，找到匹配就停止
        let bestUrl = '';
        let bestScore = 0;
        let usedTerm = primaryTerm;

        for (let termIdx = 0; termIdx < searchTerms.length; termIdx++) {
          const term = searchTerms[termIdx];
          const resp = await fetchWithTimeout(site.searchUrl(term), {
            headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' }
          });
          if (!resp.ok) continue;
          const html = await resp.text();

          // 提取候选详情链接：文本为空时回退 title 属性（WordPress 图片链接场景）
          // Candidate detail links; fall back to the title attribute when the
          // link text is empty (WordPress image-only links)
          const candidates = [];
          const linkMatches = regexExecAll(
            html,
            /<a([^>]*)href="([^"]*(?:\/\d+\.html?|\/game\/\d+[^"]*))"([^>]*)>([\s\S]*?)<\/a>/gi
          );
          for (const lm of linkMatches) {
            const href = lm[2];
            const text = lm[4]
              .replace(/<[^>]+>/g, '')
              .replace(/&[a-z]+;/gi, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            const titleAttr = regexMatch(lm[1] + lm[3], /title="([^"]*)"/i);
            const titleText = titleAttr
              ? titleAttr[1]
                  .replace(/&[a-z]+;/gi, ' ')
                  .replace(/\s+/g, ' ')
                  .trim()
              : '';
            candidates.push({ href, text: text || titleText });
          }

          // 按文本匹配度选出最符合游戏名的链接
          for (const c of candidates) {
            let maxScore = 0;
            for (const t of searchTerms) {
              maxScore = Math.max(maxScore, calcLinkMatchScore(c.text, t));
            }
            maxScore = Math.max(maxScore, calcLinkMatchScore(c.text, gameName));
            if (maxScore > bestScore) {
              bestScore = maxScore;
              bestUrl = c.href;
              usedTerm = term;
            }
          }

          // 已经找到高分匹配，不再尝试更多搜索词
          if (bestScore >= 80) break;
        }

        // 更新搜索URL为实际使用的那个
        result.searchUrl = site.searchUrl(usedTerm);

        if (bestUrl && bestScore >= 60) {
          const detailUrl = bestUrl.startsWith('http')
            ? bestUrl
            : site.base + (bestUrl.startsWith('/') ? '' : '/') + bestUrl;
          // v3.4.1：详情页链接同域白名单——搜索结果页 HTML 里的链接若被
          // 植入外站/伪协议地址（站点被黑或恶意规则），一律丢弃。
          // SSRF 校验（fetch/缓存写入）是第二道防线，这里拦在数据源头。
          // Same-origin whitelist for detail links: a compromised search page or
          // a malicious rule cannot smuggle off-site/javascript: URLs in.
          let safeDetailUrl = '';
          try {
            const baseHost = new URL(site.base).hostname;
            const detailHost = new URL(detailUrl).hostname;
            // v14.43.1（F4）：相等或子域判定收敛 shared/site-host 单源（原内联同式副本）
            if (hostMatchesSite(detailHost, baseHost)) {
              safeDetailUrl = detailUrl;
            }
          } catch {
            /* 无法解析即丢弃 */
          }
          if (!safeDetailUrl) {
            Logger.debug('Sites', `丢弃非本域详情链接: ${detailUrl.substring(0, 80)}`);
          }
          if (safeDetailUrl) {
            result.found = true;
            result.detailUrl = safeDetailUrl;
            // 记录到下载站网址缓存（以 appId 为键，30 天有效，新网址替代旧网址）。
            // v3.3.10：仅高分（≥80）结果写缓存——低分/模糊匹配不固化，
            // 防止误匹配结果污染 30 天缓存（如二代词匹配到一代页面 75 分）
            if (appId && bestScore >= 80) {
              await recordDownloadUrl(appId, site.key, site.name, safeDetailUrl);
            }
            try {
              const dResp = await fetchWithTimeout(safeDetailUrl, { headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' } });
              if (dResp.ok) {
                const dHtml = await dResp.text();
                const meta = extractDetailMeta(dHtml, site);
                // v6.4.4：搜索结果元数据合并进网址缓存（与上次调用合并）——
                // detail 页二次展示免重抓；recordDownloadUrl 同 url 时更新 meta + lastCalled
                if (appId && bestScore >= 80 && meta && (meta.updateDate || meta.version || meta.size || meta.panUrl)) {
                  await recordDownloadUrl(appId, site.key, site.name, safeDetailUrl, {
                    updateDate: meta.updateDate,
                    version: meta.version,
                    size: meta.size,
                    panUrl: meta.panUrl,
                    panCode: meta.panCode
                  });
                }
                result.updateDate = meta.updateDate;
                result.version = meta.version;
                result.size = meta.size;
                result.panUrl = meta.panUrl;
                result.panCode = meta.panCode;
                // 百度网盘自动拼接提取码
                if (result.panUrl && result.panCode && /pan\.baidu\.com/i.test(result.panUrl)) {
                  result.panUrl = buildBaiduPanUrlWithPwd(result.panUrl, result.panCode);
                }
              }
            } catch (e) {
              // 详情页元信息抓取失败不影响搜索结果
              Logger.debug('Sites', `获取${site.name}详情页元信息失败:`, String(e));
            }
          }
        }
      } catch (e) {
        Logger.debug('Sites', `搜索${site.name}失败:`, String(e));
      }
      return result;
    })
  );
  results = siteResults;
  // v6.4.3：写缓存（结果含 detailUrl/panUrl 等——资源页稳定，缓存安全）
  await setSearchCache(gameName, appId, siteKeys, results);
  return results;
}

// 百度网盘链接拼接提取码，支持自动填充 / Build Baidu Pan URL with extraction code
/** @param {string} url @param {string} pwd */
function buildBaiduPanUrlWithPwd(url, pwd) {
  if (!url || !pwd) return url;
  try {
    const u = new URL(url);
    // 安全检查：只允许百度网盘域名
    if (!/pan\.baidu\.com$/i.test(u.hostname)) {
      console.warn('buildBaiduPanUrlWithPwd: 非百度网盘链接被拒绝:', url);
      return url;
    }
    // 已经有pwd参数则不重复添加
    if (u.searchParams.has('pwd')) return url;
    u.searchParams.set('pwd', pwd);
    return u.toString();
  } catch {
    // URL解析失败，简单拼接
    if (url.includes('?')) {
      return url + '&pwd=' + encodeURIComponent(pwd);
    } else {
      return url + '?pwd=' + encodeURIComponent(pwd);
    }
  }
}
