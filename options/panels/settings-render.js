/**
 * 游戏雷达 Game Radar - 设置面板渲染器 / Settings Panel Renderers
 *
 * v14.3.0（第五轮 B3）：由 settings.js 拆分——renderSettings 区渲染 +
 * 站点管理渲染 + UI 切换 + 权重总和。事件绑定在 settings-bind.js，浮窗
 * 模块顺序在 settings.js；全部经 window.__OPTS__ 命名空间协作（classic
 * 脚本共享全局，options.html 按序加载）。
 * Section renderers split from settings.js; bindings live in
 * settings-bind.js, FM-order UI in settings.js — collaborating through
 * the __OPTS__ namespace.
 */
(function (global) {
  'use strict';

  const OPTS = (global.__OPTS__ = global.__OPTS__ || {});

  // v15 阶段 3：Preact 垫片惰性访问器（classic 页面脚本——加载序在垫片之前）
  /** @returns {{h: Function, render: Function, Fragment: any}} */
  function P() {
    return /** @type {any} */ (globalThis).__GR_PREACT__;
  }

  // ============ Render Settings / 渲染设置 ============
  /** @param {Record<string, any>} settings */
  function renderSettings(settings) {
    // 基本设置 / Basic settings
    document.getElementById('enabled').checked = settings.enabled;
    document.getElementById('showStatusBar').checked = settings.showStatusBar !== false;
    document.getElementById('showDebugPanel').checked = settings.showDebugPanel === true;
    document.getElementById('threshold').value = settings.highlightThreshold * 100;
    document.getElementById('thresholdVal').textContent = `${settings.highlightThreshold * 100}%`;
    document.getElementById('maxLog').value = settings.maxBehaviorLog;

    // Steam 好评率过滤 / Steam rating filter
    document.getElementById('ratingFilterEnabled').checked = settings.enableRatingFilter || false;
    document.getElementById('minRating').value = settings.minSteamRatingFilter || 0;
    document.getElementById('minRatingVal').textContent = `${settings.minSteamRatingFilter || 0}%`;
    // v6.4.4：30 天好评过滤 + 与/或/非 + 重排序
    document.getElementById('recentFilterEnabled').checked = settings.enableRecentFilter || false;
    document.getElementById('minRecentRating').value = settings.minRecentSteamRatingFilter || 0;
    document.getElementById('minRecentRatingVal').textContent = `${settings.minRecentSteamRatingFilter || 0}%`;
    document.getElementById('ratingFilterMode').value = settings.ratingFilterMode || 'and';
    document.getElementById('sortByRatingEnabled').checked = settings.enableSortByRating || false;

    // 徽章显示开关（v3.3.8，默认全开；v10.5.3 新增 score 综合评分）
    const bv = settings.badgeVisibility || {};
    document.getElementById('badgeScore').checked = bv.score !== false; // v10.5.3
    document.getElementById('badgeRecent').checked = bv.recent !== false;
    document.getElementById('badgeAll').checked = bv.all !== false;
    document.getElementById('badgeUpdate').checked = bv.update !== false;
    document.getElementById('badgeRec').checked = bv.rec !== false;
    // v14.43.0：MC 徽章组开关回显（默认全开）
    document.getElementById('badgeMcPlatform').checked = bv.mcPlatform !== false;
    document.getElementById('badgeMcMedia').checked = bv.mcMedia !== false;
    document.getElementById('badgeMcUser').checked = bv.mcUser !== false;
    document.getElementById('badgeMcRelease').checked = bv.mcRelease !== false;
    // 列表页链接扫描上限（v3.3.9）
    document.getElementById('maxScanLinks').value = settings.maxScanLinks || 500;
    // v14.43.0：列表页格子/文字缩放回显（50-300，默认 150/100）
    document.getElementById('listCellScale').value = settings.listCellScale ?? 150;
    document.getElementById('listTextScale').value = settings.listTextScale ?? 100;
    // v10.7.0 批次5：评分批次大小 / 二维码图片上限回显
    document.getElementById('ratingsBatchSize').value = settings.ratingsBatchSize ?? 60;
    document.getElementById('qrImageMaxKb').value = settings.qrImageMaxKb ?? 3072;

    // v6.4.19：关键词过滤（纯规则列表；旧简单关键词输入已移除——规则由
    // 编辑器维护；uiTheme 皮肤回显）
    document.getElementById('vmFilterEnabled').checked = settings.enableVmFilter || false;
    document.getElementById('uiTheme').value = settings.uiTheme || 'steam';
    if (typeof (/** @type {Record<string, any>} */ (window)['__renderRules']) === 'function')
      /** @type {Record<string, any>} */ (window)['__renderRules'](settings.filterRules || []);

    // 权重设置 / Algorithm weights
    // v3.4.1：畸形/缺失权重不再崩溃（toFixed 前兜底为 0）
    const w = settings.weights || {};
    const pct2 = (/** @type {number} */ n) => (Number.isFinite(n) ? n * 100 : 0).toFixed(2);
    document.getElementById('weightClick').value = pct2(w.clickRate);
    document.getElementById('weightClickVal').textContent = pct2(w.clickRate);
    document.getElementById('weightDownload').value = pct2(w.downloadRate);
    document.getElementById('weightDownloadVal').textContent = pct2(w.downloadRate);
    document.getElementById('weightKeyword').value = pct2(w.keywordMatch);
    document.getElementById('weightKeywordVal').textContent = pct2(w.keywordMatch);
    document.getElementById('weightSteam').value = pct2(w.steamRating);
    document.getElementById('weightSteamVal').textContent = pct2(w.steamRating);
    // v4.0.0：SteamSpy 时长/热度权重（旧设置缺 key 时经 deepMerge 补默认值）
    document.getElementById('weightPlayTime').value = pct2(w.playTime);
    document.getElementById('weightPlayTimeVal').textContent = pct2(w.playTime);
    document.getElementById('weightHeat').value = pct2(w.heat);
    document.getElementById('weightHeatVal').textContent = pct2(w.heat);
    // v10.5.3 任务3：销量/评论数权重（heat 已改 CCU 口径）
    document.getElementById('weightSales').value = pct2(w.sales);
    document.getElementById('weightSalesVal').textContent = pct2(w.sales);
    document.getElementById('weightReviews').value = pct2(w.reviews);
    document.getElementById('weightReviewsVal').textContent = pct2(w.reviews);
    // v10.1.0：AppID 行为统计权重（a 下载正向 / b 未下载惩罚）
    document.getElementById('weightAppStatDownload').value = pct2(w.appStatDownload);
    document.getElementById('weightAppStatDownloadVal').textContent = pct2(w.appStatDownload);
    document.getElementById('weightAppStatDetailView').value = pct2(w.appStatDetailView);
    document.getElementById('weightAppStatDetailViewVal').textContent = pct2(w.appStatDetailView);
    updateWeightSum();

    // v10.3.0：内容功能开关 + a-b 计算参数回显（缺 key 经 deepMerge 补默认）
    document.getElementById('enableRecommendations').checked = settings.enableRecommendations !== false;
    document.getElementById('downloadTrackingEnabled').checked = settings.downloadTrackingEnabled !== false;
    document.getElementById('appStatsEnabled').checked = settings.appStatsEnabled !== false;
    document.getElementById('qrUnlockEnabled').checked = settings.qrUnlockEnabled !== false;
    document.getElementById('xdgridEnabled').checked = settings.xdgridEnabled !== false;
    document.getElementById('notifyFreeGames').checked = settings.notifyFreeGames !== false;
    // v11.0 B3：收藏折扣监控回显
    document.getElementById('favoritePriceWatch').checked = settings.favoritePriceWatch !== false;
    document.getElementById('favoriteDiscountThreshold').value = settings.favoriteDiscountThreshold ?? 80;
    document.getElementById('weeklyDigestEnabled').checked = settings.weeklyDigestEnabled !== false; // v13 B9
    document.getElementById('freeGamesEnabled').checked = settings.freeGamesEnabled !== false;
    document.getElementById('themeAutoSwitch').checked = settings.themeAutoSwitch === true;
    document.getElementById('uiThemeDay').value = settings.uiThemeDay || 'steam';
    document.getElementById('uiThemeNight').value = settings.uiThemeNight || 'oled';
    // v10.7.0 批次5：夜间窗口小时数回显
    document.getElementById('uiThemeNightStart').value = settings.uiThemeNightStart ?? 19;
    document.getElementById('uiThemeNightEnd').value = settings.uiThemeNightEnd ?? 7;
    document.getElementById('badgeAppstat').checked = (settings.badgeVisibility || {}).appstat !== false;
    document.getElementById('appStatDedupHours').value = settings.appStatDedupHours ?? 24;
    document.getElementById('appStatDownloadCap').value = settings.appStatDownloadCap ?? 100;
    document.getElementById('appStatDetailViewCap').value = settings.appStatDetailViewCap ?? 100;

    // v10.4.0：详情页浮窗形态 + 红标题阈值回显
    document.getElementById('detailFloatExpanded').checked = settings.detailFloatExpanded !== false;
    document.getElementById('detailFloatSide').value = settings.detailFloatSide || 'left';
    // v12 B4：浮窗模块显隐回显
    const fm = settings.floatModules || {};
    document.getElementById('fmChips').checked = fm.chips !== false;
    document.getElementById('fmTags').checked = fm.tags !== false;
    document.getElementById('fmDevelopers').checked = fm.developers !== false;
    document.getElementById('fmDescription').checked = fm.description !== false;
    document.getElementById('fmSpy').checked = fm.spy !== false;
    OPTS.renderFmOrder(fm.order); // v14.1.0：模块顺序回显（settings.js 模块，经命名空间协作）
    document.getElementById('redTitleRating').value = settings.redTitleRating ?? 95;

    // LLM 设置 / LLM settings
    const llm = settings.llmConfig || {};
    document.getElementById('useLLM').checked = settings.useLLM;
    document.getElementById('llmProvider').value = llm.provider || 'local';
    document.getElementById('llmEndpoint').value = llm.endpoint || '';
    document.getElementById('llmApiKey').value = llm.apiKey || '';
    document.getElementById('llmModel').value = llm.model || '';
    const tempPct = Number.isFinite(llm.temperature) ? llm.temperature * 100 : 30;
    const tempEl = document.getElementById('llmTemp');
    tempEl.value = tempPct;
    // v14.43.1（UI 真机验证修复）：回显标签此前误用百分数（显示"30.0"而非"0.3"），
    // 与滑块 input 处理器（/100）及 HTML 静态默认"0.3"不一致——单测曾把错误值锁成基线。
    // 标签取滑块回显后的实际值：range 输入按 step 吸附（如 42 → 40），标签须与
    // 滑块/保存值（val('llmTemp')/100）一致，而非原始设置值。
    // The echoed label used the raw percent (showed "30.0" instead of "0.3"). It is
    // now derived from the slider's post-assignment value (range inputs snap to
    // step), so the label matches what the slider shows and what gets saved.
    const tempShown = Number(tempEl.value);
    document.getElementById('llmTempVal').textContent = (
      (Number.isFinite(tempShown) ? tempShown : tempPct) / 100
    ).toFixed(1);
    // v6.4.19：ITAD 多套配置由 options.js renderItadProfiles 渲染（旧单输入已移除）
    toggleLLMSettings();
    toggleApiKeyRow();

    // 下载站与追踪管理（合并展示）
    renderSiteManagement(settings);

    // 缓存有效期（value + 单位，兼容旧数字格式；0 = 长期有效；v3.3.7 每模块独立）
    // Cache TTLs (value + unit; legacy numbers supported; 0 = forever; per-module)
    const ttls = settings.cacheTtls || {};
    OPTS.TTL_FIELDS.forEach((/** @type {any} */ f) => setTtlControl(f.id, ttls[f.key], f.defaultUnit));

    // 日志配置 / Logging config
    document.getElementById('logEnabled').checked = settings.enableLog !== false;
    document.getElementById('logLevel').value = settings.logLevel || 'info';
    document.getElementById('logRetentionDays').value = settings.logRetentionDays ?? 7;
    document.getElementById('logStorage').value = settings.logStorage || 'ndjson';
    document.getElementById('maxRuntimeLog').value = settings.maxRuntimeLog || 300;
    // v6.4.11：自动备份配置回显
    document.getElementById('autoBackup').checked = settings.autoBackup !== false;
    document.getElementById('backupIntervalHours').value = settings.backupIntervalHours ?? 24;
    document.getElementById('maxBackups').value = settings.maxBackups ?? 7;
    // v14.43.1（UI 真机验证修复）：回显后同步滑块手输框
    syncRangeInputs();
  }

  /**
   * v14.43.1（UI 真机验证修复）：把每个滑块的手输框（`<id>Input`）同步为滑块值。
   * bindRangeNumberInputs 仅在滑块 input 事件后同步——首载 / 恢复默认 / 导入配置后
   * 手输框一直为空（真机实测：#llmTempInput / #minRatingInput 均空），直到拖动滑块。
   * Sync every slider's manual number box with the slider value (previously only
   * synced on slider input, leaving the boxes empty after load / reset / import).
   * @returns {void}
   */
  function syncRangeInputs() {
    if (typeof document.querySelectorAll !== 'function') return;
    document.querySelectorAll('input[type="range"]').forEach((/** @type {HTMLInputElement} */ range) => {
      const input = document.getElementById(range.id + 'Input');
      if (input) input.value = range.value;
    });
  }

  // 设置单个 TTL 控件（value + 单位）/ Set a TTL control (value + unit)
  /** @param {string} inputId @param {any} val @param {string} [defaultUnit] */
  function setTtlControl(inputId, val, defaultUnit) {
    const v =
      typeof val === 'object' && val !== null
        ? val
        : { value: val === null || val === undefined ? 0 : val, unit: defaultUnit };
    const input = document.getElementById(inputId);
    const unitSel = document.getElementById(inputId + 'Unit');
    if (input) input.value = v.value ?? 0;
    if (unitSel) unitSel.value = v.unit || defaultUnit;
  }

  // ============ 下载站与追踪管理渲染 / Sites & Tracking Management ============
  /** @param {Record<string, any>} settings */
  function renderSiteManagement(settings) {
    const container = document.getElementById('siteManageList');
    if (!container) return;
    // v10.9：规则 domains 异型守卫（坏规则包曾打崩设置页半初始化）
    const rules = /** @type {Record<string, any>} */ ((OPTS.siteRules || {}).sites || []).map(
      (/** @type {any} */ r) => ({
        ...r,
        domains: Array.isArray(r && r.domains) ? r.domains : []
      })
    );
    const tracked = settings.trackedSites || [];
    const steamSearch = settings.steamSiteSearch || [];

    // v15 阶段 3 全量迁移：站点管理行 Preact h() 渲染（innerHTML 退役；
    // collectSitesSettings 依赖的 .track-site-check/.steam-site-check 选择器与
    // data-domain/data-site 属性在 Preact 渲染下保持同形）
    const PP = P();
    const rows = rules.map((/** @type {any} */ s) => {
      const isTracked = s.domains.some((/** @type {string} */ d) => tracked.includes(d));
      const canSearch = !!s.searchUrl;
      return PP.h(
        'div',
        { class: 'site-manage-row', key: String(s.key || s.domains[0]) },
        PP.h('span', { class: 'site-manage-name' }, s.name + ' ', PP.h('small', null, String(s.domains[0] ?? ''))),
        PP.h(
          'label',
          { class: 'gr-check', title: '追踪该站点的浏览行为' },
          PP.h('input', {
            type: 'checkbox',
            class: 'track-site-check',
            'data-domain': String(s.domains[0] ?? ''),
            checked: isTracked
          }),
          PP.h('span', null, '追踪行为')
        ),
        canSearch
          ? PP.h(
              'label',
              { class: 'gr-check', title: '在 Steam 详情页与缓存更新中检索该站点资源' },
              PP.h('input', {
                type: 'checkbox',
                class: 'steam-site-check',
                'data-site': String(s.key),
                checked: steamSearch.includes(s.key)
              }),
              PP.h('span', null, 'Steam 检索')
            )
          : PP.h('span', { class: 'no-search-hint' }, '无站内搜索')
      );
    });
    PP.render(PP.h(PP.Fragment, null, rows), container);

    renderCustomSiteList(tracked, rules);
  }

  // 自定义追踪站点标签（可删除）/ Custom tracked-site tags (removable)
  /** @param {any[]} tracked @param {any[]} rules */
  function renderCustomSiteList(tracked, rules) {
    const container = document.getElementById('siteList');
    if (!container) return;
    const isRuleDomain = (/** @type {string} */ d) =>
      rules.some(
        (/** @type {any} */ s) =>
          Array.isArray(s.domains) && s.domains.some((/** @type {string} */ x) => d === x || d.includes(x))
      );
    const custom = tracked.filter((/** @type {string} */ d) => !isRuleDomain(d));
    // v15 阶段 3 全量迁移：自定义站点标签 Preact h() 渲染（移除 onClick prop 直连）
    const PP = P();
    PP.render(
      PP.h(
        PP.Fragment,
        null,
        custom.map((/** @type {any} */ site) =>
          PP.h(
            'div',
            { class: 'site-item', key: String(site) },
            PP.h('span', null, String(site)),
            PP.h(
              'button',
              {
                class: 'remove-site',
                onClick: () => {
                  const domain = String(site);
                  OPTS.currentSettings.trackedSites = /** @type {any} */ (
                    OPTS.currentSettings.trackedSites || []
                  ).filter((/** @type {string} */ d) => d !== domain);
                  // v14.27.0（P2-5）：移除站点即回收按需授予的该域权限——授予面随列表收缩，
                  // 不留"已删除站点仍持有访问权"的残留（remove 可随时调用，无需手势）
                  const perms = globalThis.chrome && globalThis.chrome.permissions;
                  if (perms && perms.remove) {
                    perms.remove({ origins: [`http://${domain}/*`, `https://${domain}/*`] }).catch(() => {});
                  }
                  renderSiteManagement(OPTS.currentSettings);
                  OPTS.scheduleAutoSave();
                }
              },
              '✕'
            )
          )
        )
      ),
      container
    );
  }

  // ============ UI Toggles / UI 切换 ============
  function toggleLLMSettings() {
    const useLLM = document.getElementById('useLLM').checked;
    document.getElementById('llmSettings').style.display = useLLM ? 'block' : 'none';
  }

  function toggleApiKeyRow() {
    const provider = document.getElementById('llmProvider').value;
    document.getElementById('apiKeyRow').style.display = provider === 'local' ? 'none' : 'flex';
  }

  // ============ Weight Sum Indicator / 权重总和指示器 ============
  function updateWeightSum() {
    // v10.5.3：全量十项——v10.1.0 的 appStat 两项此前漏计（默认和显示 0.89
    // 误报 warn），新增 sales/reviews 一并纳入后默认和恰为 1.00
    // All ten weights: the two appStat sliders were missing here (sum showed
    // 0.89 by default); sales/reviews join the sum, which is 1.00 by default.
    const ids = [
      'weightClick',
      'weightDownload',
      'weightKeyword',
      'weightSteam',
      'weightPlayTime',
      'weightHeat',
      'weightSales',
      'weightReviews',
      'weightAppStatDownload',
      'weightAppStatDetailView'
    ];
    const sum = ids.reduce((acc, id) => acc + (parseInt(document.getElementById(id).value, 10) || 0), 0) / 100;
    const el = document.getElementById('weightSum');
    if (!el) return;
    el.textContent = sum.toFixed(2);
    const dev = Math.abs(sum - 1);
    el.classList.remove('warn', 'bad');
    if (dev >= 0.15) el.classList.add('bad');
    else if (dev >= 0.05) el.classList.add('warn');
  }

  OPTS.renderSettings = renderSettings;
  OPTS.renderSiteManagement = renderSiteManagement;
  OPTS.toggleLLMSettings = toggleLLMSettings;
  OPTS.toggleApiKeyRow = toggleApiKeyRow;
  OPTS.updateWeightSum = updateWeightSum;
  OPTS.syncRangeInputs = syncRangeInputs;
})(typeof globalThis !== 'undefined' ? globalThis : this);
