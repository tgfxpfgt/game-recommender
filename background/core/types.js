/**
 * 游戏雷达 Game Radar - 核心类型定义 / Core Type Definitions
 *
 * v5.0.0：纯 JSDoc 类型定义（零运行时代码），供 background 各模块以
 * 类型标签标注引用。配合 tsconfig.json 的 checkJs（core/ 层起步）做编译期
 * 类型检查。JSDoc typedefs only (zero runtime); referenced via type tags.
 * v6.3.1：typedef 补全（MessagePayload 全字段 / AppSettings 精确化 /
 * 新增 GameResult 与 RecommendResult——strict 渐进的前置）。
 */

/**
 * Steam 缓存条目（模块化结构，steam-cache.js）
 * @typedef {Object} SteamCacheEntry
 * @property {Object} modules
 * @property {Object} [modules.meta] - appId/name/englishName/headerImage
 * @property {Object} [modules.rating] - positiveRate/ratingDesc/recentPositiveRate/recentTotalReviews/lastUpdate
 * @property {Object} [modules.detail] - url/genres/userTags/chineseSupported/releaseDate/description
 * @property {Object} [modules.spy] - steamdb / steamspy
 */

/**
 * 消息请求载荷（handlers/ 分发入口）
 * @typedef {Object} MessagePayload
 * @property {string} action - action 名（MESSAGE_HANDLERS 键）
 * @property {Object} [data] - TRACK_EVENT / RECORD_DOWNLOAD_URLS_BATCH / TRACK_DOWNLOAD_SITE_VISIT 负载
 * @property {Record<string, any>} [settings] - SAVE_SETTINGS 携带的设置
 * @property {Array<string>} [names] - 批量名称（GET_STEAM_RATINGS 等）
 * @property {Object} [appIds] - 批量 appId（名称 → appId，列表页封面直取）
 * @property {Object} [imageData] - 批量封面（名称 → {appId, cover}）
 * @property {string} [gameName] - 游戏名
 * @property {string|number} [appId] - appId（SAVE_MANUAL_MAPPING / CACHE_STEAM_PAGE 等）
 * @property {string} [backupId] - 备份 ID（RESTORE_BACKUP / DELETE_BACKUP）
 * @property {Object} [urls] - v7.0.2：批量详情页网址（名称 → url，GET_STEAM_RATINGS 网址索引第一候选）
 * @property {boolean} [cacheOnly] - v7.0.3：仅查缓存不搜索（SEARCH_DOWNLOAD_SITES）
 * @property {Record<string, string>} [covers] - v14.8.2：批量封面 URL（名称 → cover，PREFETCH_STEAM_RATINGS）
 * @property {any} [sender] - v15：消息发送方（isTrustedSender 判定） - v15：消息发送方（isTrustedSender 判定；JSDoc 引 chrome 命名空间）
 * @property {boolean} [ignoreNegativeCache] - v10.9.2：穿透负缓存（SEARCH_STEAM/RETRY_GAME_LOOKUP）
 * @property {string} [rawTitle] - v14.3.1：原始页面标题（EN 变体检索/置信度页面身份/EN 段提取）
 * @property {boolean} [manual] - v3.3.14：用户主动确认（GET_STEAM_BY_APPID 跳过名称相关性）
 * @property {boolean} [forceRefresh] - v14.24.0：强制刷新（跳缓存+先删后拉）
 * @property {string} [platform] - v14.19.0：机型声明（SET_MANUAL_PLATFORM，≤20 字符）
 * @property {string} [platformHint] - v14.18.0：分类页平台提示（GET_STEAM_RATINGS/PREFETCH_STEAM_RATINGS——规则 listPlatformHints 声明、内容侧按 URL 注入，phasePlatform 与标题拼接参与平台识别）
 * @property {any} [entries] - RECORD_DOWNLOAD_URLS_BATCH 条目（{appId, url}[]）/ IMPORT_WRONG_REPORTS 纠正映射
 * @property {Array<string>} [moduleKeys] - 备份/导出勾选模块
 * @property {string} [gameId] - 限免游戏 ID（CLAIM_FREE_GAME）
 * @property {number} [limit] - 日志/审计条数上限
 * @property {number} [page] - v6.4.19：缓存列表页码
 * @property {number} [pageSize] - v6.4.19：缓存列表页容量
 * @property {boolean} [force] - GET_FREE_GAMES 强制刷新
 * @property {string} [keyword] - GET_GAME_CACHE_LIST 过滤词
 * @property {string} [tag] - GET_GAME_CACHE_LIST 标签过滤
 * @property {string} [siteKey] - GET_GAME_CACHE_LIST 站点过滤
 * @property {string} [query] - searchCachedGames 跨缓存搜索过滤词
 * @property {Array<Object>} [events] - TRACK_EVENT_BATCH 批量事件
 * @property {string} [url] - FETCH_IMAGE_DATA_URL 单个详情页地址
 * @property {number} [maxKb] - FETCH_IMAGE_DATA_URL 压缩上限 KB
 * @property {string} [provider] - v14.43.1：TEST_LLM_CONNECTION 模型提供商（local/openai/custom）
 * @property {string} [endpoint] - v14.43.1：TEST_LLM_CONNECTION 端点
 * @property {string} [apiKey] - v14.43.1：TEST_LLM_CONNECTION 远程密钥（可选，≤500）
 * @property {string} [model] - v14.43.1：TEST_LLM_CONNECTION 模型名（可选，≤200）
 * @property {string} [host] - SITE_ADAPTER_ALERT 站点 host
 * @property {string} [source] - LOG_PERF 上报来源（content/page）
 * @property {string} [metric] - LOG_PERF 指标名
 * @property {number} [durationMs] - LOG_PERF 耗时毫秒
 * @property {string} [detail] - LOG_PERF 附加明细
 * @property {string|number} [excludeAppId] - 检索排除 appId（GET_SERIES_ENTRIES/系列聚合）
 * @property {string} [typeFilter] - GET_GAME_CACHE_LIST 类型过滤
 * @property {number} [minRating] - GET_GAME_CACHE_LIST 最低好评率
 * @property {string} [granularity] - GET_TRENDS 聚合粒度 day|week
 * @property {Object} [rules] - SAVE_ADAPTER_RULES 适配规则
 * @property {Array<Object>} [games] - GET_RECOMMENDATIONS 游戏候选（含 name）
 * @property {Array<Object>} [ratings] - STEAM_RATINGS_UPDATE 增量好评率
 * @property {Object} [data2] - 备用负载（预留）
 */

/**
 * 应用设置（DEFAULT_SETTINGS 全量形状，settings.js）
 * v14 B5：对照 DEFAULT_SETTINGS 补全遗漏键（showDebugPanel/highlightThreshold/
 * steamApiKey/enableSortByRating/enableVmFilter/vmFilterKeywords/detailFloat 系/
 * redTitleRating）与嵌套组子键（weights 四项/badgeVisibility.score/cacheTtls/
 * dataSources/steamApiModules/floatModules）
 * @typedef {Object} AppSettings
 * @property {boolean} enabled
 * @property {boolean} showDebugPanel - 调试面板开关
 * @property {number} highlightThreshold - 高亮阈值 0-1
 * @property {Object} weights - 十项权重和 1.0（v10.5.3 起含 sales/reviews/appStat 两项）
 * @property {number} weights.clickRate
 * @property {number} weights.downloadRate
 * @property {number} weights.keywordMatch
 * @property {number} weights.steamRating
 * @property {number} weights.playTime
 * @property {number} weights.heat
 * @property {number} weights.sales - SteamSpy 销量信号（v10.5.3）
 * @property {number} weights.reviews - SteamSpy 评论数信号（v10.5.3）
 * @property {number} weights.appStatDownload - a 对信号（v10.1.0）
 * @property {number} weights.appStatDetailView - b 对负信号（v10.1.0）
 * @property {Object} llmConfig - LLM 评分配置
 * @property {string} llmConfig.provider
 * @property {string} llmConfig.endpoint
 * @property {string} llmConfig.apiKey
 * @property {string} llmConfig.model
 * @property {number} llmConfig.temperature
 * @property {Object} cacheTtls - 每模块 TTL（value+unit；0 = 长期有效）
 * @property {{value: number, unit: string}} cacheTtls.steamDynamic
 * @property {{value: number, unit: string}} cacheTtls.detailSteam
 * @property {{value: number, unit: string}} cacheTtls.spySteam
 * @property {{value: number, unit: string}} cacheTtls.metaSteam
 * @property {{value: number, unit: string}} cacheTtls.registryConfirm
 * @property {{value: number, unit: string}} cacheTtls.downloadUrls
 * @property {{value: number, unit: string}} cacheTtls.negativeCache
 * @property {Object} badgeVisibility - 徽章显隐
 * @property {boolean} badgeVisibility.recent
 * @property {boolean} badgeVisibility.all
 * @property {boolean} badgeVisibility.update
 * @property {boolean} badgeVisibility.rec
 * @property {boolean} badgeVisibility.appstat
 * @property {boolean} badgeVisibility.score - 综合评分徽章（v10.5.3）
 * @property {boolean} [enableRecommendations] - 推荐值计算开关（v10.3.0）
 * @property {boolean} [downloadTrackingEnabled] - 下载追踪开关（v10.3.0）
 * @property {boolean} [appStatsEnabled] - a-b 行为统计开关（v10.3.0）
 * @property {boolean} [qrUnlockEnabled] - 二维码转链接开关（v10.3.0）
 * @property {boolean} [xdgridEnabled] - XDGAME 布局定制开关（v10.3.0）
 * @property {boolean} [notifyFreeGames] - 限免通知开关（v10.3.0）
 * @property {boolean} [freeGamesEnabled] - 限免监控开关（v10.6.0）
 * @property {boolean} [favoritePriceWatch] - 收藏折扣监控开关（v11.0 B3）
 * @property {number} [favoriteDiscountThreshold] - 收藏折扣阈值 50-100（v11.0 B3）
 * @property {Object} [floatModules] - 浮窗信息模块显隐（v12 B4）
 * @property {boolean} [floatModules.chips]
 * @property {boolean} [floatModules.tags]
 * @property {boolean} [floatModules.developers]
 * @property {boolean} [floatModules.description]
 * @property {boolean} [floatModules.spy]
 * @property {string[]} [floatModules.order] - v14.2.0：模块顺序（键序单源 shared/fm-keys.js）
 * @property {boolean} [weeklyDigestEnabled] - 周报 digest 通知开关（v13 B9）
 * @property {boolean} [themeAutoSwitch] - 主题定时切换开关（v10.6.0）
 * @property {string} [uiThemeDay] - 日间主题名（v10.6.0）
 * @property {string} [uiThemeNight] - 夜间主题名（v10.6.0）
 * @property {number} [uiThemeNightStart] - 夜间窗口起始小时（含，默认 19，v10.7.0）
 * @property {number} [uiThemeNightEnd] - 夜间窗口结束小时（不含，默认 7，v10.7.0）
 * @property {number} [ratingsBatchSize] - 列表评分批次大小（10-200，默认 60，v10.7.0）
 * @property {number} [ratingsItemSoftWarnMs] - 单条目看门狗软阈值（只告警留证，0=用默认，v14.28.6）
 * @property {number} [ratingsItemHardTimeoutMs] - 单条目看门狗硬阈值（放弃条目继续队列，0=用默认，v14.28.6）
 * @property {number} [qrImageMaxKb] - 二维码代取图片上限 KB（默认 3072，v10.7.0）
 * @property {number} [appStatDedupHours] - a-b 同站去重窗口小时（0=关闭，v10.3.0）
 * @property {number} [appStatDownloadCap] - a 对数封顶（v10.3.0）
 * @property {number} [appStatDetailViewCap] - b 对数封顶（v10.3.0）
 * @property {boolean} showStatusBar
 * @property {number} maxScanLinks
 * @property {number} [listCellScale] - 列表页游戏格子缩放 %（50-300，默认 150；v14.43.0）
 * @property {number} [listTextScale] - 列表页文字块缩放 %（50-300，默认 100，独立于格子；v14.43.0）
 * @property {Array<string>} trackedSites - 追踪下载站域名
 * @property {Array<string>} steamSiteSearch - Steam 详情页检索的下载站
 * @property {boolean} [useLLM] - 是否启用 LLM 评分
 * @property {boolean} [enableRatingFilter] - 总好评率过滤开关（浮窗滑块，v10.9）
 * @property {number} [minSteamRatingFilter] - 总好评率过滤阈值 0-100（浮窗滑块，v10.9）
 * @property {boolean} [enableRecentFilter] - 30 天好评率过滤（v6.4.4）
 * @property {number} [minRecentSteamRatingFilter] - 30 天好评率阈值
 * @property {string} [ratingFilterMode] - and|or|not（总/30天组合关系）
 * @property {boolean} [enableSortByRating] - 按好评率重排序（v6.4.4）
 * @property {boolean} [enableVmFilter] - 标题关键词过滤开关（v6.4.7）
 * @property {Array<string>} [vmFilterKeywords] - 旧关键词字段（兼容；filterRules 优先）
 * @property {string} [filterKeywords] - 通用标题关键词过滤（逗号分隔，v6.4.7）
 * @property {string} [filterMatchMode] - contains|exact（防误报整段匹配）
 * @property {Array<{keyword: string, exclude: string}>} [filterRules] - 关键词过滤规则（v6.4.8：每条含排除误报词）
 * @property {string} [steamApiKey] - 历史遗留键（无 UI 无消费方，保留数据兼容）
 * @property {string} [itadApiKey] - ITAD 二次校验 key（限免通知候选确认，v6.3.3；v6.4.19 起 profiles 优先）
 * @property {Array<{id: string, name: string, key: string, createdAt?: number}>} [itadProfiles] - ITAD 多套配置（v6.4.19）
 * @property {string} [itadActiveProfileId] - 激活的 ITAD 配置 id（v6.4.19）
 * @property {string} [uiTheme] - 界面皮肤：steam|vista|win31|win95|win98|winxp|win7|win8|win10|win11（v6.4.19）
 * @property {string} [customThemeCss] - 自定义主题 CSS（本地导入，v7.0.5）
 * @property {Object} [dataSources] - 数据源开关（v6.4.19）
 * @property {boolean} [dataSources.steam]
 * @property {boolean} [dataSources.epic]
 * @property {boolean} [dataSources.gog]
 * @property {boolean} [dataSources.gamerpower]
 * @property {boolean} [dataSources.steam250] - Steam250 排名行（v14.42.3）
 * @property {boolean} [dataSources.metacritic] - Metacritic 评分（v14.42.8）
 * @property {boolean} [dataSources.itad] - ITAD 最低价/收藏价（v14.42.3）
 * @property {boolean} [dataSources.bing]
 * @property {Object} [steamApiModules] - Steam 数据模块开关（v6.4.19）
 * @property {boolean} [steamApiModules.meta]
 * @property {boolean} [steamApiModules.rating]
 * @property {boolean} [steamApiModules.detail]
 * @property {boolean} [steamApiModules.spy]
 * @property {boolean} [detailFloatExpanded] - 详情浮窗默认展开（v10.4.0）
 * @property {string} [detailFloatSide] - 详情浮窗位置 left|right（v10.4.0）
 * @property {number} [redTitleRating] - 标题变红阈值（0 = 关闭，默认 95）
 * @property {number} [maxBehaviorLog] - 行为日志上限
 * @property {boolean} enableLog
 * @property {number} maxRuntimeLog
 * @property {boolean} autoBackup
 * @property {number} backupIntervalHours
 * @property {number} maxBackups
 * @property {string} logLevel - debug|info|warn|error
 * @property {number} logRetentionDays
 * @property {string} logStorage - ndjson|local
 */

/**
 * 行为趋势桶（trends.js）
 * @typedef {Object} TrendBucket
 * @property {string} date - YYYY-MM-DD（周聚合为周一日期）
 * @property {number} views
 * @property {number} downloads
 * @property {number} rate - 0-100
 */

/**
 * 出站审计条目（outbound-audit.js）
 * @typedef {Object} AuditEntry
 * @property {number} t - 时间戳
 * @property {string} host
 * @property {boolean} ok
 * @property {number} ms - 耗时
 * @property {number} status - HTTP 状态码（0=网络异常）
 */

/**
 * Steam 搜索结果（searchSteamAppId 返回，api-search.js）
 * @typedef {Object} SteamSearchResult
 * @property {string|number} appId
 * @property {string} name
 * @property {string|null} [englishName] - v14.13 B1：phaseSearch 直取路径为
 *   null（调用方 5.5 步按 pickRegistryEnName 补齐）
 * @property {boolean} [aiFallback] - v6.4.16：经 AI/LLM 兜底匹配的结果标记
 */

/**
 * 完整 Steam 详情结果（fetchSteamFullDetailsByAppId / buildSteamResult 返回）
 * @typedef {Object} GameResult
 * @property {string|number} appId
 * @property {string} type - game/dlc/demo/bundle
 * @property {string} name
 * @property {string} englishName
 * @property {boolean} isDemo
 * @property {string} url
 * @property {string} steamdbUrl
 * @property {number|null} rating - 评分（review_score）
 * @property {string|null} ratingDesc
 * @property {number} totalReviews
 * @property {number|null} positiveRate - 0-100
 * @property {number|null} recentPositiveRate - 近 30 天好评率
 * @property {number} recentTotalReviews
 * @property {number|null} lastUpdate - 最近公告日期时间戳
 * @property {Array<string>} genres
 * @property {Array<string>} userTags
 * @property {boolean} chineseSupported
 * @property {boolean} simplifiedChinese
 * @property {boolean} chineseHasAudio
 * @property {boolean} chineseHasSubtitles
 * @property {string} releaseDate
 * @property {Array<string>} developers
 * @property {string} description
 * @property {string} headerImage
 * @property {Object|null} steamspy - SteamSpy 补充数据
 * @property {string} [matchConfidence] - v14.28.6：匹配置信度（confirmed/suspected，详情管线附）
 * @property {string} [matchName] - 匹配到的 Steam 标题
 * @property {string} [matchSource] - 匹配来源标签
 * @property {string} [matchPlatform] - 平台判定标签
 * @property {string} [matchNote] - 置信度依据说明
 * @property {boolean} [matchConflict] - v14.29.0：同站 appId 冲突标记（降级推测 + 不回写 URL 索引）
 */

/**
 * 推荐评分结果（engine.js computeGameScore 返回）
 * @typedef {Object} RecommendResult
 * @property {number} score - 0-100
 * @property {Object} breakdown
 * @property {number} breakdown.clickScore
 * @property {number} breakdown.downloadScore
 * @property {number} breakdown.keywordScore
 * @property {number} breakdown.steamScore
 * @property {number} breakdown.playTimeScore
 * @property {number} breakdown.heatScore
 * @property {string} method
 */

export {};
