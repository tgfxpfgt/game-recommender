/**
 * 游戏雷达 Game Radar - 版本更新记录数据 / Release Notes Data
 *
 * v14.6.1：更新模式（source=update）的欢迎页按本表动态渲染"版本更新记录"
 * ——此前 updateSection 为 v7.4.0 硬编码，9 个大版本未更新（用户报告：
 * 更新后打开的是陈年欢迎页）。发版流程新增一步：bump 版本时同步在
 * versions 头部插入一条（3-6 条要点，与 README 更新日志同源精简）。
 * Release-notes data for the update view; prepend one entry per release.
 */
'use strict';

(function (global) {
  /** @type {any} */ (global).__GR_CHANGELOG__ = {
    // 完整记录（GitHub Releases）
    releasesUrl: 'https://github.com/tgfxpfgt/game-recommender/releases',
    // 最近版本（新版本在前；页面默认渲染最近 3 版）
    versions: [
      {
        ver: '14.43.3',
        date: '2026-12-20',
        items: [
          '变异回放硬杀自愈：写入变异前先落盘原件备份，门禁进程被硬杀后下次运行先还原源码再继续（clean / restored / corrupt / unrecoverable 四态判定，6 条单测 + 缺陷回放登记）',
          '油猴定位明确为核心子集移植（复审 D6）：脚本头注声明 PORT_SCOPE，发布门禁由版本差距上限改为定位声明 + 版本内部一致且不超前，与扩展的 minor 差距只告警不阻断',
          '手动映射的平台徽章与自动识别统一为短码（NS / NS2 / X1 / X360）：此前同一机型自动识别显示 NS、手动声明显示 Switch；存量映射在显示时归一，用户数据不改写；体积预算按实测重锁（后台静态图与详情闭包各 +884 字节）',
          'CI 八个作业加 15 分钟超时保护（实测各作业 26 到 159 秒，默认 360 分钟）；CI Node 版本与依赖升级留待下一批',
          '仓库卫生：.trae 规格文件取消跟踪并加入忽略；删除落后于现行流程的 scripts/release.mjs；docs/reports 的 HTML 报告归档到 archive-html；清理 4 个旧 worktree，本地 tag 与远端对齐',
          '挂账台账统一维护：HANDOVER 第 8 节逐条登记复审报告 9.4 的全部条目与状态；preact vendoring 决策为不做（源码树直载本就不是受支持形态）'
        ]
      },
      {
        ver: '14.43.2',
        date: '2026-12-14',
        items: [
          'CI 静态门禁：引用路径检查对构建产物（shared/preact-globals.js）改为生成物豁免，并校验生成脚本仍产出该文件——此前本机 build 过所以绿，CI 干净检出必红',
          'CI 静态门禁二连修：模块索引不再把同一构建产物算作模块（本机 build 过 190、CI 干净检出 189，check:modules 必红）；生成物登记表收为单源 scripts/generated-artifacts.mjs，索引与引用检查共用',
          'CI 发布冒烟作业补上打包步骤（先 npm run package，再验 zip 与 dist 逐字节一致 + 真实 Chromium 实装）',
          '依赖安全：vitest / @vitest/coverage-v8 升至 4.1.12，vite 8.4.2、js-yaml 4.3.3、cross-spawn 7.1.2、brace-expansion 1.1.22、source-map-js 1.3.0（npm audit 8 漏洞含 1 critical → 0）',
          '看门狗软阈值单测放宽计时容差（Node 计时器可比设定值早约 1ms 触发，CI 实测 19ms/20ms 边界偶发红）',
          'CI 测试耗时预算按实测重锁 90 → 150 秒（单进程全量 vitest，CI 实测 112 秒；本地 Windows 约 170–178 秒，只按 CI 口径锁）',
          'bump 脚本同步 package-lock.json 根 name/version（此前锁文件停在 v14.35.0，npm 10 在该状态下 install/update 直接崩溃）；新增版本同步单测'
        ]
      },
      {
        ver: '14.43.1',
        date: '2026-12-14',
        items: [
          'P0 修复：发布包的打包源改为构建产物 dist（v14.39.0 至 v14.43.0 的 zip 实为未构建的源码目录，装载后列表/详情/徽章不可用）；release:smoke 升级为版本四处同步 + zip 与 dist 逐字节一致 + 真实 Chromium 实装验收（列表好评率徽章不少于 1 个）',
          '扩展被直接装载自源码目录时，页面右上角显示横幅提示（评分/推荐不可用，指引加载 dist）',
          '门禁有效性：全量门禁的缺陷回放改为全量范围（此前文档类提交上只回放 0 条却显示通过）；覆盖率门禁的基线回退分支可达，基线算不出时判红；test:changed 指向真实选测器',
          'CI 重写为与本地门禁同构（test / static-gates / coverage-gate / release-smoke / perf / e2e / visual / security）；pr-agent 固定到 commit SHA',
          '安全门禁：XSS 插值扫描改为 HTML 词法器，命中集与登记白名单双向精确相等；DOM sink 基线改为精确相等并纳入 dangerouslySetInnerHTML',
          '纵深防御：站点主机名归属判定单源（相等或子域，原 includes 子串匹配会命中仿冒域）；URL 进入 href 前过协议白名单；跨源重定向逐跳剥离凭据头；图片代取上限钳制并流式读取；设置顶层键白名单与缓存深拷贝',
          '设置页的「测试连接」改走后台 LLM 连通性探测（与真实推理同一准入与超时：非 https 远程端点直接提示原因，端点挂起不再永驻「测试中...」）',
          '构建层：装载桥清单派生自 module-manifest；.js 模块脚本并入 classic bundle（修复设置页模块顺序双重执行）；视觉回归与 E2E 统一验收 dist',
          '选测器修正：退出码透传、多变更面累积、夹具到套件的映射（空匹配不再视为通过）',
          '平台提示改按大类判断（具体机型标签保留显示）',
          '设置页回显修复：LLM Temperature 标签按 0 到 1 标度显示；14 组滑块的手输框随回显同步（此前为空）',
          '文档对齐：AGENTS / CONTRIBUTING / playbooks / HANDOVER / README（安装方式改为只能加载 dist）；缺陷回放登记由 11 条增至 45 条',
          '墙钟预算按实测重锁：全量门禁 615 秒 → 1185 秒（缺陷回放 45 条按全量范围回放约 5 分钟，旧基线未计入这一步）；端到端测试 105 秒 → 130 秒（隔离实测 85.5 秒）；新增文件覆盖率门 40 秒 → 60 秒（本批新增文件较多，实测 37.8 秒，贴近旧上限）',
          '门禁收尾的耗时异常告警改为只与同模式门禁的历史比较（此前每次全量门禁都会把缺陷回放与快速门禁的历史混比而误报）'
        ]
      },
      {
        ver: '14.43.0',
        date: '2026-11-24',
        items: [
          '具体平台单源 specificPlatformTag（shared/platform-detect.js）：标题机型/ROM 格式标记（NS2/PS5/XSX/NSP→NS 等）→ Metacritic 平台列表兜底（跳过 PC/移动端）→ 回退大类「主机」；两管线 platformTag 统一装配（铁律 18），旧笼统「主机/模拟器」标签在标题含机型时升级为具体机型',
          '列表非 Steam MC 徽章组默认 4 块：具体平台 → MC 媒体分 → MC 用户分 → 发售日期（缺值「—」占位如实，不虚挂）；mcReleaseDate 两管线透出',
          'badgeVisibility 新增 mcPlatform/mcMedia/mcUser/mcRelease 4 键（默认全开）——options/popup 双层开关 + 保存映射/reset-defaults 同步（铁律 10 四处齐）',
          '详情浮窗标题按数据身份显示具体平台：「🎮 NS2 游戏信息」替代笼统「平台游戏信息」'
        ]
      },
      {
        ver: '14.42.17',
        date: '2026-11-24',
        items: [
          '列表页徽章改占标题上方独立一行（.gr-badge-row，badge-base ensureBadgeRow 单源；两档布局：标题元素独立于链接→标题前一兄弟，否则链接内封面之后）——标题行 DOM 保持原版；防重复守卫/等待徽章/推荐徽章/平台徽章/a-b 徽章/重查清除全部迁入行内，守卫统一走 itemQuerySelector',
          '顺序修正：推荐徽章因批次竞态先到时评分族仍保持其左侧（insertBadges 显式锚定 rec 徽章前，旧实现靠 prepend 语义隐式保证）',
          '回归用例 sim-badges 8f（徽章全在行内 + 标题文本节点原样 + 格子 150%/文字补偿乘积=100%）；既有徽章断言经 badgeKids 适配行结构'
        ]
      },
      {
        ver: '14.42.16',
        date: '2026-11-23',
        items: [
          'MC 评论原文（用户指令：详情页浮窗增加一次评论原文请求并展示；列表页保持现状）：fetchMetacriticReviews 抓 critic-reviews 子页解析 ≤5 条摘录（原文/分数/来源，锚点 review-quote-text + Metascore title），详情兜底路径一次请求，随负缓存 meta 两管线持久化复用；MC 卡新增「媒体评论摘录」区',
          '列表页格子缩放（并行会话批次）：listCellScale/listTextScale 设置键 + 面板/绑定/reset-defaults 同步 + badge 行缩放实现（zoom 格子 + 文字补偿）——ironrule 10 四处齐',
          '并行批次协调：stash 拆分-恢复 + lint 中间态修复 + 双批统一 bump'
        ]
      },
      {
        ver: '14.42.15',
        date: '2026-11-23',
        items: [
          'MC 卡新增：封面图（ld+json image）+ 年龄分级（contentRating）+ 首截图（screenshot[0]）——同一次抓取免费获得零新增请求；平台/发行日期事实行保持显著',
          '浮窗标题动态化：steamMissing→「游戏信息 · Metacritic」/平台条目→「平台游戏信息」/Steam 条目保持「Steam 信息」——修正非 Steam 游戏浮窗名不副实',
          'MC 数据源开关（v14.42.14）同批生效：dataSources.metacritic 关闭=全 MC 请求停'
        ]
      },
      {
        ver: '14.42.14',
        date: '2026-11-23',
        items: [
          'dataSources 加 metacritic 键（constants/types/面板「游戏平台与辅助站」区第四处同步）+ api-metacritic 消费守卫——关闭 = 全 MC 请求停（fetchMetacriticDetails 首行闸，各消费点经既有「MC 无分」语义优雅降级，无新失败形态）；MC 请求闸回归用例（零出站断言）'
        ]
      },
      {
        ver: '14.42.13',
        date: '2026-11-23',
        items: [
          'tracker 源模式守卫（__GR_BUNDLE__ 未定义时 console.error + storage 落 sourceTreeLoad 标记）+ dashboard 自检卡首行 ⚠「扩展装载自源码树——列表/详情/徽章管线不可用，请加载 dist/」；sim-harness 置标记免噪声。收口『仓库根装载自检全绿而内容管线死』的迷惑面（e2e-dist 教训的根目录版）'
        ]
      },
      {
        ver: '14.42.12',
        date: '2026-11-22',
        items: [
          'page-init 列表分支处理后写 {time, url, host, adapter, itemCount} 快照；dashboard 自检卡新增「最近列表页」行——无徽章分流：itemCount=0=提取失败（结构×选择器不匹配）>0=渲染/消息层（1 小时无记录=列表流程未跑）'
        ]
      },
      {
        ver: '14.42.11',
        date: '2026-11-22',
        items: [
          'tracker 注入心跳：内容脚本一经注入即写 {time, host, ver}（60s 限频）——dashboard 自检卡新增「注入心跳」行（超 15 分钟无记录 ⚠），诊断包补 extLastInjectedVersion/contentInjectLastSeen 字段——注入是否发生不再依赖用户开 DevTools'
        ]
      },
      {
        ver: '14.42.10',
        date: '2026-11-22',
        items: [
          'welcome.js ensureWlPreact 定义块前移（原位在渲染块之后，常显后顶层执行流先过渲染块→同步读 let 绑定触发 TDZ ReferenceError→日志恒空）：真机复验 v14.42.9 条目正确渲染、pageerror 归零',
          'test-integrity 新增 TDZ 行序守卫用例（此前扫描器对异步回调内引用后置 let 不可见的漏报面收口）+ mutations 登记 tdz-welcome-changelog（verify 放回即红实证 41s）'
        ]
      },
      {
        ver: '14.42.9',
        date: '2026-11-22',
        items: [
          'welcome 页 changelog 区块移出 updateSection 常显——此前 install 分支（手动打开/引导页）整区 hidden，「空日志」实为区块未渲染而非数据缺失',
          'dashboard 自检卡新增注入记录行：extLastInjectedVersion = 内容脚本注入成功的持久证明，缺失 = 内容管线从未运行（与零徽章同根因的强信号）——直击用户环境与探针环境的分叉面'
        ]
      },
      {
        ver: '14.42.8',
        date: '2026-11-22',
        items: [
          '跟踪站点白名单×内置站点域名覆盖度检查：存量名单若是老域名时代所存（站点换过域），名单外站点内容脚本在 page-init 直接早退（零徽章且 SW 无报错）——缺域名 ⚠ + 一键补全（并入全部内置域名，匹配语义与 page-init 同款子串判定）',
          '自检卡新增「复制诊断包」：版本/开关态/白名单/数据源/导入规则/最近 WARN+ERROR 日志一键复制剪贴板（SW 不可达时原样内联展示）——剩余未知面的取证闭环'
        ]
      },
      {
        ver: '14.42.7',
        date: '2026-11-22',
        items: [
          'scripts/audit-settings.mjs：DEFAULT_SETTINGS 键 × 代码消费 × 面板 UI 三面交叉审计（--strict 可门禁）——实测 122 键 0 死键 0 假开关，报告落 docs/reports/settings-audit.md（4 个 NO_UI 复核均有合理解释：steamApiKey 历史遗留登记键；关键词过滤三键为 filterRules 回退默认值，语义已被规则列表 UI 覆盖）',
          '🩺运行自检卡一键修复：总开关一键开启 / 徽章可见性一键全开 / 导入规则包一键删除恢复内置（现成 action，修复后自刷新）'
        ]
      },
      {
        ver: '14.42.6',
        date: '2026-11-22',
        items: [
          '诊断页新增🩺运行自检卡：扩展版本 / 总开关 enabled / 徽章可见性 / 跟踪站点名单 / 数据源态 / 导入规则包覆盖提示（含生效 xdgame titleLink 快照）/ SW 存活——任一 ⚠ 即三站无徽章的直接原因（现成消息组装零新契约）'
        ]
      },
      {
        ver: '14.42.5',
        date: '2026-11-22',
        items: [
          'MC 双分：api-metacritic 升级 fetchMetacriticDetails 单次抓取（媒体分 ld+json + 用户分 aria-label 锚——global-score-value testid 被媒体分块复用不可用作锚，双页现网取证）；列表徽章双块（MC 媒体分级色 + 用户分蓝紫 mcUserBadge 入 ui-tokens 单源）；主机/模拟器/steamMissing 三路径全透出用户分',
          'steamMissing 详情页全新 MC 详情卡：双分徽章 + 评论数 + 类型/平台/发行日期/发行商/简介（ld+json 结构化）+ MC 链接；负缓存 notFoundMeta 扩展详情字段（截断有界），两管线直返零重复请求',
          '双失败如实（议题③）：MC 兜底未命中落 attempted 标记 → notfound 文案升级「Steam 与 Metacritic 均无收录记录」——绝不虚挂分数（用户指令：不凑数）',
          '回归：test-handlers fixture 升级真实 MC 形态 + 双失败新用例 + consensus ④ 详情字段守卫 + 四套件 165 绿'
        ]
      },
      {
        ver: '14.42.4',
        date: '2026-11-22',
        items: [
          '两管线模拟器条目接 MC 兜底：与主机共用路径（精确 slug、mcBudget 有界、miss 如实落「MC —」平台标签，不做模糊凑数）；零网络早退退役',
          'dataSources 加 steam250/itad 两键 + 设置页数据源分类两开关（types/面板/浮窗行填充/ITAD 收藏价监控四处同步）——关闭即不抓取不显示',
          '测试基建假绿修复：test-ratings-resume platformHint 用例裸奔真网穿透（PLA 真实 MC 83 改写形状致红）——补用例级 mock 锁「miss 如实」语义；fetch-mock 字符串 payload 语义修正（HTML 端点按原文返回）'
        ]
      },
      {
        ver: '14.42.3',
        date: '2026-11-22',
        items: [
          '两管线模拟器条目接 MC 兜底：与主机共用路径（deriveMetacriticSlug 精确 slug、mcBudget 有界、miss 如实落「MC —」平台标签，不做模糊凑数）——零网络早退退役',
          'dataSources 加 steam250/itad 两键 + 设置页数据源分类两开关：关闭即不填充浮窗排名/最低价行；ITAD 关闭同时停收藏价监控（与 epic/gog 同语义）',
          '回归：test-settings-sync 键面一次过 + 受影响 5 套件 162 绿'
        ]
      },
      {
        ver: '14.42.2',
        date: '2026-11-22',
        items: [
          "规则合并（议题治理）：getAllRules 整包覆盖退役——同 key 站点字段级合并（导入覆盖保留意图，内置新字段穿透），自定义站追加/内置独有站保留；修复'导入过规则包后新站点适配永久失效'（用户环境徽章消失的头号嫌疑）",
          'steamMissing 双管线（用户需求三分类②）：详情确认 Steam 无值→单次 Metacritic 兜底（EN 段推 slug）→MC 分+「Steam 未发售」标签；元数据落负缓存 notFoundMeta，列表管线直返零新增请求；构造单源 orchestrator-shared（铁律 18）',
          'steamMissing 详情 MC 视图文案分支（区别手动声明语气）；列表徽章零改动复用 gr-mc-badge',
          '回归：test-rules-cleanup 合并语义 2 例 + test-handlers steamMissing 组 2 例 + test-match-consensus ④单源/接线守卫 + fetch-mock 字符串 payload 语义修正',
          'playbooks §6c 规则与机制三级分类表（L1 通用/L2 共用机制·站点规则/L3 站点专属）+ 游戏三分类管线语义登记'
        ]
      },
      {
        ver: '14.42.1',
        date: '2026-11-22',
        items: [
          '探针 EXTENSION_DIR 默认 dist（与 e2e:dist 验收对象同纪律），--ext 保留源码树装载诊断口；修复 argv TDZ',
          '真机复验三用户报告页（xdgame/list1=25 徽章、xianyudanji/pcdj=50、gamer520/pcplay=20）——v14.42.0 产物全绿，用户侧无徽章=装载陈旧产物/源码树所致'
        ]
      },
      {
        ver: '14.42.0',
        date: '2026-11-22',
        items: [
          'XDGAME 改版取证修复：新增 /list/2/ 移植聚合专列与 /game/118~122/ 细分分类（pl-card 新列表结构 a.pl-title，平台标注在标题外）——listPlatformHints 补 6 条 + listItem 双选择器，修复列表页/详情页不工作（此前名称被平台标签污染/整页误走 PC 检索）',
          'gamer520 /yzb-2「移植P」分类 hint + 详情 meta-category 标注选择器',
          '详情页平台识别补链：SEARCH_STEAM 契约新增 platformHint（candidates 提取器：站点徽章/面包屑逐段语义校验去噪），URL 先行守卫与 phaseDetailPlatform 同拼接语义——专列页详情不再误挂 Steam 错误徽章',
          '词表扩充（现网取证）：裸 ps 段/移植P/任天堂段；Windows移植分类刻意不注入（实抓为 PC 复刻，Steam 有数据）',
          'perf-budget 重锁（并账 v14.41.0 usage 埋点遗留 +4.3KB/109 文件）+ 模块索引重生成 + playbooks §6b 站点适配配方'
        ]
      },
      {
        ver: '14.41.0',
        date: '2026-11-21',
        items: [
          'background/core/feature-usage.js 单源（USAGE_KEYS 20 键）+ track-event 管线全 type 埋点 + 页面 boot 幂等上报（applyPageTheme 公共入口）+ 备份/导入导出/xdgrid/Steam页浮窗动作埋点',
          'scripts/gen-module-tiers.mjs：读 GET_RUNTIME_METRICS usage.* 快照与 docs/module-tiers.md 现表对比，输出调级建议（只建议不自动改表——T 级投入变化须人工裁决+CHANGELOG 可追溯）'
        ]
      },
      {
        ver: '14.40.0',
        date: '2026-11-21',
        items: [
          '模块分级台账 docs/module-tiers.md（T0核心/T1活跃/T2低频默认不管/T3冻结）——测试面与审查深度按级分配',
          'visual 基线 11→5 张（只留默认主题 steam——主题变量块属构建单源产物，非默认主题回归手动抽查兜底）',
          '工作流纪律（记忆持久化）：简单改动免全量门禁/能不测就不测交给用户验证/时间参数10倍加速'
        ]
      },
      {
        ver: '14.39.0',
        date: '2026-11-21',
        items: [
          'CI visual 永久 advisory（Linux 字体恒差非瞬时噪声，E4 升级阻断退役——CI 恒红 8+ 连根治）+ 基线去版本号（bump 不再重钉）+ ios17 终判阈值 bug 修复',
          'sim harness waitForSignal 等待期 30s 周期状态快照（vitest timeout kill 也留现场——双流竞态诊断性）',
          'freegames 月历/游戏卡 h() 组件化（trusted 串注入退役）+ StatusLine 双重转义修复 + 重复接线块清理',
          '文案集中层首域：shared/ui-text.js 字典单源（t() 点路径+{var} 替换）+ badges/queue/status/finish 四域迁移 + 完整性门禁测试'
        ]
      },
      {
        ver: '14.38.0',
        date: '2026-11-21',
        items: [
          '内容域+页面域全量 Preact 化（30 文件 84 sink 退役，基线 85→1 唯一残留=preact-globals vendor 产物）',
          'content/core/preact-mount.js 单源助手（mountView 共享容器清场纪律）',
          'sim-list 竞态：探针 20 连绿未捕获，retry:2 绷带恢复 + 证据登记（复现率约1/15 隔离运行，根因待后续专项）',
          '测试基建：test-sidebar-rows/test-sidepanel/test-options-render 手写 DOM 桩退役换 happy-dom 真实 DOM'
        ]
      },
      {
        ver: '14.37.4',
        date: '2026-11-21',
        items: [
          '23 处 uses 引用从可变 tag pin 到 commit SHA（checkout/setup-node/codeql/cache/upload-artifact/gitleaks——供应链纵深防御，Scorecard 同款检查项；@v4 注释保留版本可读）',
          'pr-agent.yml（另一会话进行中工作）不在本批；semgrep p/secrets 复扫可变 tag 0 findings'
        ]
      },
      {
        ver: '14.37.3',
        date: '2026-11-20',
        items: [
          '删 tests/e2e/run.mjs + tests/e2e-smoke.mjs + scripts/e2e-dist.mjs（编排层退役——@playwright/test runner v14.36.0 全面接管且双跑验证绿，回退面过稳定期）；节函数 section-*.mjs 与 helpers.mjs 保留（runner 复用单源），e2e-probe 真机诊断不受影响',
          '引用面同步：calibrate-budgets e2eMock 校准命令 e2e:dist → e2e:pw（否则下次校准跑已删脚本）、coverage-gate 注释、gate.mjs/AGENTS 回退面表述、npm 脚本 e2e:dist 删除'
        ]
      },
      {
        ver: '14.37.2',
        date: '2026-11-20',
        items: [
          'AGENTS 测试约定节 + 常用命令、CONTRIBUTING 环境准备三处 E2E 入口描述随 v14.36.0 gate 切换对齐（文档腐烂=AI 读错上下文的首要来源——check:agents-docs 引用校验之外的语义面补齐）；新增检查项仍写 section-*.mjs（runner 桥接自动获得）；旧入口保留运行能力回退面登记'
        ]
      },
      {
        ver: '14.37.1',
        date: '2026-11-20',
        items: [
          'dash-stats 四处数据渲染 innerHTML 退役：下载方式/站点 Top5/游戏明细表/行为日志表（含组件化+插值天然转义）',
          'DOWNLOAD_METHODS/SITES_TOP/LOG_TYPE_NAMES 展示映射迁入组件模块'
        ]
      },
      {
        ver: '14.37.0',
        date: '2026-11-20',
        items: [
          'docs/reports/B5-WXT构建层评估-2026-11-20.md：WXT 非模块入口 IIFE 输出可行，但无「多文件 classic concat 保真」原生语义（Vite HTML classic script 不进依赖图）——迁移=架构范式重写（50+ 页面脚本 ESM 化+三单源派生面重建）非构建器替换',
          '结论：暂缓迁移，v15 构建器继续演进；WXT 转观察项——页面脚本 ESM 化（全量 TS 化后续自然阶段）完成后迁移成本大降再评估；与清单原始判断的差异已在报告登记'
        ]
      },
      {
        ver: '14.36.0',
        date: '2026-11-20',
        items: [
          '阶段 2 薄适配层移植：节函数零重写（runInstall…runCustomSite 原样复用语义零漂移），每节一个 serial test；state.check 桥接 expect.soft（软断言=失败继续跑完+终态红，精确对应旧 check 汇总语义）；12/12 全绿 1.3 分钟（4 boot + 8 节管线：评分波次/滚动批次/持久化重启/自定义站点全跑通）',
          '阶段 3 gate 切换：gate E2E 冒烟步骤 e2e:dist → e2e:pw（内聚 build——验收对象 dist 产物语义保持）；@playwright/test 获得逐节 trace 失败保留/软断言/分节报告/超时即红留 trace',
          '旧管线 tests/e2e/run.mjs 保留运行能力作回退面（npm run e2e:dist），退役删除留后续清理批；suite-budgets e2eMock label 更新（cap 105s 覆盖新口径 78s 实测）'
        ]
      },
      {
        ver: '14.35.1',
        date: '2026-11-20',
        items: [
          'welcome-status.preact.mjs：ChangelogBox/SiteStatus/Dots 组件——六处 innerHTML 退役',
          '主题选择按钮（guideState 状态交互）保留原实现另批'
        ]
      },
      {
        ver: '14.35.0',
        date: '2026-11-20',
        items: [
          '@playwright/test runner 基建：playwright.config.mjs + tests/e2e-pw 扩展 fixtures（复用 helpers 单源语义零复制）+ boot.spec 4 用例 4.9s 全绿（SW 装载/popup 冒烟/options 零 console error/fixture 页环境）',
          'trace 失败保留（trace viewer 回放替代单次跑数排障）；GR_EXTENSION_DIR 默认 dist、E2E_MOCK 默认 1（离线确定性）',
          'harness 缺陷修复：launchOpts 补 --no-proxy-server——系统代理下 host-resolver-rules 对代理连接不生效（fixture 导航撞真实站点 4xx），同机开关对照实证',
          '@playwright/test 与 playwright-core 锁 1.63.0（chromium-1243 缓存内，免下载）',
          '补登 b220d93 freegames 限免页状态区块 Preact 化批次（该提交未走 bump，本条目为其补记）'
        ]
      },
      {
        ver: '14.34.5',
        date: '2026-11-19',
        items: [
          '三域 tsconfig 删除 noImplicitAny:false / ui 域 strictNullChecks:false 显式豁免——strict 开关组全开，JSDoc 形态下完整 strict 覆盖达成',
          ' fallout 32 处一次修净：ui 域隐式 any 家族 12 处（dash-stats 参数注解/rules.js/__GR_TOKENS__ globals.d.ts 单源声明）+ strictNullChecks 20 处（files 可选链/preact 装载器返回类型收口/tabId·at(-1)·customThemeCss 断言与守卫）——行为等价由既有测试背书',
          '类型债棘轮基线三域降至 0（只降不升，隐式 any 回流直接红）'
        ]
      },
      {
        ver: '14.34.4',
        date: '2026-11-19',
        items: [
          'calibrate-budgets.mjs：hyperfine ≥3 轮 mean 口径回写 suite-budgets.json（单次采样定基线的抖动固化风险消除——sim 实证旧基线偏低 13%，cap 45000→50000）',
          'Windows 执行三坑入库：hyperfine 位置参数=逐条命令须整串引号成单 argv / npm·npx .cmd shim 裸名 CreateProcess 不解析须包 cmd /c / 2.x export-json 为逐轮 measurements[].time_wall_clock 原始值无预聚合字段',
          'CONTRIBUTING 增 PR 流与独立评审位节（评审位文件随 v14.34.3 入库，首启清单+批次流）'
        ]
      },
      {
        ver: '14.34.3',
        date: '2026-11-19',
        items: [
          'shared/themes-data.js 主题变量数据单源（19 套变量块/标题/设计注记提取入库）',
          'build.mjs generateThemeCss：锚点区变量块构建再生（幂等；主题专属手写规则区保留）',
          '新增主题 = 数据加对象 + VALID_THEMES/THEME_LABELS 各一行后跑 build'
        ]
      },
      {
        ver: '14.34.2',
        date: '2026-11-19',
        items: [
          'ast-grep 0.51.3 devDep + sgconfig/rules 四规则：后台动态 import 禁令（铁律2）、长延时与 fetchWithTimeout 超时零字面量（铁律13）、JS 侧内联事件处理器静态护栏（铁律1）',
          '精度升级实证：老正则对首参含逗号的 setTimeout 漏检，AST 模式当场抓到 list-page.js 真实违例（2000ms 箭头函数首参）→ PRELOAD_NEXT_PAGE_DELAY_MS 具名常量',
          'gate:fast 新步骤 check:ast（872ms）；渐进迁移期原正则扫描双跑保留',
          'perf-budget SW 基线纠偏 +10B（v14.34.1 锁值低于 HEAD 终态实测，stash 纯净复测实证非本批增长）'
        ]
      },
      {
        ver: '14.34.1',
        date: '2026-11-19',
        items: [
          'knip 6.46.0 devDep + knip.json 入口配置（适配 esbuild concat 全局语义/getURL 动态装载面豁免——32 unused files 误报全定性豁免）',
          '清理 5 处真死代码：baseline-crawl.mjs 死文件 + warmupSiteAlertPersist/rollbackRetrievalVocab/happyWindow 死导出 + ONE_DAY 重复副本单源化（manager 改 import fetch）',
          '常态化 = npm run knip 手动盘点（不入 gate:fast——全仓扫描耗时，渐进迁移期豁免面大）；回归 93 用例全绿'
        ]
      },
      {
        ver: '14.34.0',
        date: '2026-11-19',
        items: [
          'check:agents-docs 活规则保鲜门禁（AGENTS/CONTRIBUTING/playbooks 引用命令与路径存在性 53 处——规则腐烂=AI 带失效指令工作）',
          'check:dom-sinks DOM sink 基线锁（29 文件/121 点只减不增——铁律 1 机器化常态防线）+ .semgrep/gr-dom-sinks.yml 自定义规则入发版扫描（非字面量 sink 80 findings 人工定性）',
          'Chrome 官方安全清单对照审计报告（10 项达标 + http 注入域/全域 optional_host 两项功能性权衡登记 + B4 dependency-review 不采纳判定——无 PR 流程属装饰性 job）'
        ]
      },
      {
        ver: '14.33.1',
        date: '2026-11-18',
        items: [
          'AGENTS.md 发布流程细节指针化到 playbooks §7（去双源重复）+ 新增「先问再做」边界档（GitHub 2500 仓三级边界经验）',
          'E2E 验收入口切 e2e:dist（源码树直跑撞 Preact 裸 specifier——阶段 3 遗留）；SW 等待改 Playwright 官方 waitForEvent 事件模式（轮询兜底）',
          '构建器修复：.mjs 组件不再并入 classic bundle（require 泄漏防线入 verifyDist）；dash-stats 三连修（h 漏导出/mountAt 参数错位/实参快照陷阱——dashboard 空态真实生产缺陷）'
        ]
      },
      {
        ver: '14.33.0',
        date: '2026-11-17',
        items: [
          '提交信息升级 Conventional Commits 1.0.0 全量校验（commit-lint.mjs：类型白名单/scope 单词字符集/subject≤72/结尾禁句号/body 空行/! 与 BREAKING CHANGE 一致性）',
          'bump 支持 auto 级别推导（区间提交类型 semver 推导）+ major + 显式低于推导拦截（--force 兜底）+ CHANGELOG 条目日期化 + 每版一 tag 纪律',
          'CHANGELOG.md 近 10 版日期回填；补打 v14.31.1~v14.32.3 七个 tag（manifest 变更提交锚定）；CONTRIBUTING 提交规范节 + AGENTS 指针'
        ]
      },
      {
        ver: '14.32.3',
        date: '2026-11-16',
        items: [
          'CHANGELOG 拆档（近 10 版主文件 + archive 归档）+ 陈旧脚本清理',
          'APP_NAME 显示名单源 + background 域 console 前缀接引（数据兼容面标识符冻结）',
          'AGENTS.md 按 v15 新形态重写（构建形态/happy-dom 测试约定/铁律 19 名字提取防复发）'
        ]
      },
      {
        ver: '14.32.2',
        date: '2026-11-16',
        items: [
          'scripts/build-userscript.mjs：retrieval-vocab 单源→油猴 VOCAB 快照生成（GR-GENERATED 锚点幂等刷新）',
          '词表防漂移从手工对齐升级为构建期生成+门禁双保险'
        ]
      },
      {
        ver: '14.32.1',
        date: '2026-11-16',
        items: [
          'UI 设计 token 单源（ui-tokens + tokens.css 构建生成）',
          'popup API 状态区/dashboard 状态区块 Preact 组件化（innerHTML 8 处退役）',
          'build 链支持 type=module 页面脚本（esbuild ESM bundle）'
        ]
      },
      {
        ver: '14.32.0',
        date: '2026-11-14',
        items: [
          'scripts/build.mjs 双策略构建器：页面顺序 concat（classic 全局语义 100% 保真）+ content ESM 模块图 esbuild bundle（module-loaders 装载桥 19 条相对 import）+ background ESM 单文件；构建 277ms',
          'dist 镜像：manifest 模板化（WAR 43→1、content_scripts 7×7 文件→7×1）+ HTML script 折叠单 tag + 静态资产镜像；e2e:dist 51/51 全绿（GR_EXTENSION_DIR 参数化 helpers/visual）',
          'tracker 装载桥单点收敛（5 处 getURL import→loadOne）；sidebar 两处按需 getURL 改静态 import；site-scripts 双模式清单（banner 注入）',
          '门禁适配：gen-war 派生含装载桥单源、coverage 豁免生成桥、perf-budget 四处实测重锁、visual 基线重钉、eslint/globals.d.ts 补 banner 全局声明'
        ]
      },
      {
        ver: '14.31.3',
        date: '2026-11-14',
        items: [
          "43 个测试文件删除 ('use strict') 无用表达式（ESM 惰性指令）；orchestrator-detail 删重搜路径无用 appIdTrusted 赋值；search-candidates 去冗余恒真条件；detect-name/search 字符类双单引号 ×4",
          'test-changed.mjs git() execSync 拼接改 execFileSync 数组参数 + git ref 白名单校验（CLI 注入面消除）；coverage-snapshot TOCTOU 改 try/catch 直读；test-cost-history 临时文件名加随机段',
          '52 处误报 dismiss 带理由归档（dashboard 经典脚本跨文件全局 ×19/URL 子串防御检查 ×15/油猴 textContent 边界 ×3/实体单遍解码等）——Security 面板 open 告警清零'
        ]
      },
      {
        ver: '14.31.2',
        date: '2026-11-14',
        items: [
          'CodeQL 深度分析（javascript-typescript security-and-quality）随 push/PR/每周自动跑——结果进 GitHub Security 面板，与本地双工具链互补',
          'detect-unsafe-regex 13 处实证复核：对抗输入实测 11/11 全 SAFE（最坏 0.3ms/446KB，有界量词线性形态）——redos-review.md 入库，规则维持 off 证据在案',
          'gate GATE_VITEST_ENV 信号超时 20000→30000（满载竞态绷带加固，仍低于 harness 默认 60s）'
        ]
      },
      {
        ver: '14.31.1',
        date: '2026-11-14',
        items: [
          'eslint-plugin-security 4.2.1 常态入 lint 门禁（精选 10 条 error 规则；object-injection/non-literal-regexp/unsafe-regex 三条 off 理由登记）',
          'Semgrep OSS 1.185.0 出具 v14.31.0 发版深度扫描报告（焦点 31 文件 0 findings/全库 3 findings 全数定性误报）——seal sha256:e0a98c4d…fab11 补入 release notes 与 CHANGELOG',
          'AGENTS.md 发布流程第 4 步改写：扫描链路主源改双工具链（Mimosa MCP 可用时保留）；detect-unsafe-regex 13 处有界量词误报挂账择批 ReDoS 复核'
        ]
      },
      {
        ver: '14.31.0',
        date: '2026-11-14',
        items: [
          '置信度字段装配单源 attachMatchConfidence（match-confidence.js——列表 matchConflict 强制降级内聚，两管线同函数装配，新增字段只改一处）',
          'MC 分级色单源 __GR_PATTERNS__.mcColorFor（列表 gr-mc-badge 与详情 MC 视图同一把尺，两处字面量副本退场）',
          '详情 SEARCH_STEAM 未命中响应补结构化 errorType（network/notfound，与列表 networkFailed 哨兵同名同义）——内容侧优先消费结构化字段，reason 正则兼容保留',
          '防脱节规则：铁律 18 登记 + playbooks 配方 + test-match-consensus 一致性门禁组（5 用例：同输出/冲突降级/纠正强制确认/色带等价+无双副本/三态源码守卫）；有意差异登记（MC 视图无新游标签、matchConflict 仅列表接线）'
        ]
      },
      {
        ver: '14.30.0',
        date: '2026-11-14',
        items: [
          'MC 评分根治：manifest 补 metacritic.com host_permissions（缺失致 MV3 SW fetch 被 CORS 静默拦截，v14.10.0 起功能从未生效）+ 失败 Logger.warn 可诊断 + 超时单源新键 fetchTimeoutMetacriticMs + first-run 真实证据回填',
          '详情页平台预检：searchSteamGame 接入 phaseDetailPlatform（与列表 phasePlatform 同优先序：映射>模拟器>主机MC>PC），主机整合/模拟器/移植版条目不再先发整套 Steam 检索；URL 索引先行加平台守卫',
          '词表补「移植版/移植」裸段（PC guard 优先不变）；手动选择面板恢复「主机/模拟器」入口按钮（面板内直达机型专页，与 ⚙ 菜单同路径）'
        ]
      },
      {
        ver: '14.29.1',
        date: '2026-11-13',
        items: [
          'coverage:gate 改 vitest related（117.7s→24s，补 untracked 漏检）；verify:mutations 按变更面选异（76.9s→0.2-15s，STALE 恒检，full 开关保留）；pre-push 降为 lint+typecheck+test:changed（去与 gate:fast 的重复全量）',
          'sim-list 节 12 纳入 retry 绷带口径（节 2/2b 同签名竞态）'
        ]
      },
      {
        ver: '14.29.0',
        date: '2026-11-13',
        items: [
          '排队检查点升级整队信封：SW 被杀不再丢排队任务（多下载站同开丢队根治）；同 tab 旧任务自动顶替；任务边界实时推送排队位置',
          '进度本页视角：等待徽章显示「排队中·前方 N 页·前方约 M 项·本页 N 项」；45s 强制收尾排队感知顺延（帽 10 分钟）+ 旧任务定时器身份校验',
          '同站 appId 冲突防线：同站不同页命中同一 appId 判冲突（至少一侧错配）——强制「推测」+ 跳写名称索引；URL 索引仲裁写入（推测不覆盖已有绑定，同标题转载与 DLC 折叠豁免）',
          '登记 4 条缺陷回放（整队恢复/同 tab 顶替/推测换绑/冲突固化）；perf-budget 按实测重锁'
        ]
      },
      {
        ver: '14.28.13',
        date: '2026-11-12',
        items: [
          'E-3 落地：node scripts/test-cost-history.mjs --report 出门禁执行历史战果报告（各步骤次数/失败率/耗时分布——执行分母）',
          'coverage:gate 空集跳过（gate:fast 推送后确定性空转 112s→0；computeNewFiles 单源导出，行为保持非削弱断言）',
          'P1-2：人工纠正来源强制 confirmed（rateMatchConfidence 单源分支——用户确认优先于相似度/平台/年份门，两管线同覆盖）',
          'G-2 收窄：raw 备源真实校验 HEAD 200/20,247,815B 与主源一致（first-run 注记更新；产品回退路径取证仍待真实故障）'
        ]
      },
      {
        ver: '14.28.12',
        date: '2026-11-12',
        items: [
          '评论获取失败不再固化 72h「无评论」——reviewsFailed 信号透传 + cnReviewsFetchedAt 失败不写标记（恢复后自动回填）+ 浮窗评论区失败行（B2-F1）',
          '好评率获取失败与「暂无评测」文案区分（ratingFailed，B2-F5）；ITAD 行四态化——未配置/失效/暂不可用/无记录各有灰行文案（{info,reason}，B2-F3）',
          'GET_STEAM_BY_APPID 失败响应补 reason（与「无数据」可区分，候选浮窗文案透出，B2-F4）；Steam250 消息级失败渲染保底榜单链接行（B2-F6）；限免页全源失败显示「上次成功数据」提示行（fetchErrorAt 消费，B2-F2）'
        ]
      },
      {
        ver: '14.28.11',
        date: '2026-11-12',
        items: [
          '新增用户指令两条纪律入 AGENTS.md：每批工作闭环做完不留半成品（留未完成须先确认）/ 测试开销要有记录异常及时发现',
          'gate 每步骤耗时自动记录 scripts/.gate-costs.jsonl（gitignored）+ 收尾滚动中位数对比，超 1.5× 中位数告警（拦静态预算 cap 之下的缓慢漂移）；新套件 test-cost-history 6 用例',
          'mutation-check 改异步 spawn + 超时进程树击杀（taskkill /T /F）——根治 spawnSync 只杀直属子进程遗留孤儿导致的楔死级联（实测 network 变异间歇 240s 超时 3 次）'
        ]
      },
      {
        ver: '14.28.10',
        date: '2026-11-11',
        items: [
          'F-2：全库 v14.29.x 漂移注释归位（批次落地时以 v14.29.x 命名、实际随 v14.28.2–.9 发布；grep 归零验证）+ CHANGELOG 补记 v14.28.8 缓存完整性与 adapter 延迟装配、v14.28.9 A–G 门禁',
          'P1-1：首波缓存 miss 分桶落证据档案（match.wave1Miss 七类 kind）——热载未命中定位先拿数据再改缓存键',
          'P2-1：限免刷新节奏分文件 freeGamesMeta（约 20B/次），内容不变跳过 23KB 全量重写；四源失败可见化 + 全源失败保留旧库（B-2 审计链路 2 数据销毁修复）'
        ]
      },
      {
        ver: '14.28.9',
        date: '2026-11-11',
        items: ['阶段/失败类别/缓存层进入诊断包', '新增首次运行证据门禁']
      },
      {
        ver: '14.28.8',
        date: '2026-11-11',
        items: [
          '停滞期进度由约40s提前到约20s（边沿触发，非轮询）',
          '断网/限流失败渲染为独立「网络异常」徽章，不再误报「未找到」',
          'appListIndex 目录源修正为 master 分支并加 raw 备源（附首次成功取用实证）'
        ]
      },
      {
        ver: '14.28.7',
        date: '2026-11-11',
        items: [
          '重写匹配置信度规则（平台不一致最优先、年份一侧缺失不降级、标题相似度主门槛 0.75 + 序号护栏）',
          '详情面板/浮窗/内嵌卡展示推测徽章与依据（命中标题/来源/平台判定），B 项收口'
        ]
      },
      {
        ver: '14.28.6',
        date: '2026-11-11',
        items: [
          '匹配改三要素判定：平台+标题+发行年份一致才「确认」，否则「推测」+ 琥珀徽章与悬停依据',
          '单条目两级看门狗：软阈值 20s 只告警留证（条目/阶段/耗时），硬阈值 120s 才放弃并继续队列',
          '新增模块索引 docs/modules/INDEX.md（职责/依赖/导出/不变式）与漂移/豁免登记门禁',
          '新增 check:stubs 门禁：占位实现与契约→handler 缺口；豁免须带原因标记并登记索引'
        ]
      },
      {
        ver: '14.28.5',
        date: '2026-11-11',
        items: [
          'LLM 兜底超时降至 25s（避开 MV3 SW 的 30s fetch 终止阈值）并新增超时组静态门禁',
          '站点脚本注册移出 SW 冷启动（persistAcrossSessions 默认保留），改锚 onInstalled/onStartup/规则保存',
          'content_scripts 按站点拆 7 条：单页注入 45.4KB→36.5~38.4KB；perf-budget 改锁单页最坏量',
          'WAR 覆盖门禁扩展到 module-manifest + getURL 字面量全部动态入口'
        ]
      },
      {
        ver: '14.28.4',
        date: '2026-11-11',
        items: [
          '修复详情浮窗菜单插入崩溃（insertBefore 参照未挂载，v14.24.0 起浮窗不渲染）',
          'E2E 限免 fixture 主机名对齐 www.*，限免卡片恢复通过',
          '日志连续写入落盘上界 10s，防崩溃前整窗日志丢失',
          '覆盖率门禁基线改纯 git 推导，release:smoke 去掉 unzip 依赖'
        ]
      },
      {
        ver: '14.28.3',
        date: '2026-11-11',
        items: [
          '确定性 miss 不再触发第二轮重打，重试轮改退避 6s + 单并发',
          '日志 flush 批量追加（N 条一次写）并复用日志配置快照',
          '单次检索内 Steam 缓存读 3 次降为 1 次；体积预算按实测重锁'
        ]
      },
      {
        ver: '14.28.2',
        date: '2026-11-11',
        items: [
          'Logger warn/error 镜像控制台，替代散落的 console 双写',
          'service-worker 11 处 console.* 改为 Logger（启动横幅与存储未就绪兜底保留）'
        ]
      },
      {
        ver: '14.28.1',
        date: '2026-11-11',
        items: [
          'E2E 全链路 newPage/goto/evaluate/close 加超时兜底（SW 饱和期浏览器失联不再白等 120s）',
          '5a/4/5b/终局转储超时用既有断言判红，放宽断言为零'
        ]
      },
      {
        ver: '14.28.0',
        date: '2026-11-11',
        items: [
          'README 版本流水拆分到 CHANGELOG.md（README 327 行）',
          '根目录迭代文档归档 docs/reports/archive/ + docs/INDEX.md 索引',
          '新增 check:docs 文档版本/索引门禁与油猴移植基线差距门禁',
          '内容白名单补 ⊆ 规则表反向断言',
          'perf-budget 打印方案目标差距（目标判定不可达，基线锁定实测值）'
        ]
      },
      {
        ver: '14.27.0',
        date: '2026-11-11',
        items: [
          'Steam 注入面收窄至 store.steampowered.com，WAR 改为 module-manifest 单源派生（gen-war --check 入门禁/CI）',
          '自定义站点按域申请可选权限并在拒绝时降级，删除站点回收该域权限',
          'api-search 拆分为候选/共识/兜底三模块，导出面与逐值行为不变（golden 测试冻结）',
          '新增 options 保存/渲染与 dashboard 诊断 DOM 单测，全局行覆盖 44.7%→46.1%'
        ]
      },
      {
        ver: '14.26.0',
        date: '2026-11-10',
        items: [
          '日志与诊断包脱敏：URL 裁至 origin+path、递归剔除密钥字段',
          '远程 LLM 端点强制 https 且禁止私有地址（本地 Ollama 分支不变）',
          'localhost/127.0.0.1 改为按需授权（不再安装即持有本机权限）',
          'ITAD Key 移出 URL 查询参数（改请求头单源构造）',
          '内容脚本按页面场景分流装载（列表 258KB / 详情 256KB，原 381KB）',
          '消息超时单源化 + 批量评分显式长超时，迟到推送补徽章',
          '冷启动故障可观测：Boot 日志 + Dashboard 启动故障计数',
          '门禁新增未跟踪静态导入与引用路径存在性检查'
        ]
      },
      {
        ver: '14.25.0',
        date: '2026-11-10',
        items: [
          '新增使用证据档案（usage-evidence）——三层有界记录全本地：计数器（15 键 allowlist：缓存先行命中/检索命中/未命中/强制刷新/机型声明/手动映射等关键路径累计）、耗时环形（检索/直取 p50/p90）、高信号事件 FIFO（未命中原因/好评率回退层级/评论结构漂移/人工报错，近 7 天分布）',
          '读侧：GET_USAGE_EVIDENCE_REPORT（扩展页）+ 一键诊断包同源附带 usageEvidence 字段——后续优化会话读报告即可量化定位问题/调默认参数（docs/playbooks.md §0 已写读法配方）',
          '埋点 18 处全在后台（菜单动作经既有 action 落账，内容侧零改动）：SEARCH_STEAM 四出口/直取/强制刷新/名称刷新/重查/强制清页/手动映射/机型声明/人工报错/好评率回退三级+活端点/社区评论成功失败+结构漂移/评论回填/错题采集',
          '顺带修真 bug：记录 API fire-and-forget 与 flush 竞态——flush 不等在途 apply 会丢记录（单测实证），apply 串行队列 + flush 先排空（铁律 6 同源）',
          '隐私边界：不记录页面 URL 与游戏标题（仅类别/结果码/appId）；有界（计数键 allowlist/环形 50/事件 300）；随清除数据清理、随备份导出'
        ]
      },
      {
        ver: '14.24.1',
        date: '2026-11-10',
        items: [
          '白名单单源升级改定向验证——related + 扫描器套件（契约/设置同步/完整性）替代全量 npm test（100-270s→~20s），测试基建例外仍全量；大批次 >15 文件仍全量',
          'coverage:gate 基线标记 .coverage-gate-base（上次已门禁 HEAD）——消除未推送提交堆积导致的每批全量覆盖率重跑（~4min→瞬时）；修复 cmd.exe 吃 ^ 字符致标记恒失效',
          'gate:fast visual 按变更面跳过（触发面 = 扩展页/样式/图标/shared/manifest——基线只渲染四个扩展页），纯后台/工具批次省 ~30-60s',
          'sim 信号超时默认 20s→60s（推送抖动 ~40% 假红提额即稳，v14.17 先例）+ 节2/2b retry:2 绷带（Vitest 4 嫌疑专项前保 gate 可用）+ Vitest 4 死配置 poolOptions 清理 + test:sim 固化 include 顺序',
          'docs/playbooks.md 任务类型配方（浮窗/管线/设置键/action/存储/词表/发版 7 类触点查表）+ AGENTS.md 指针——探索式读码改查表直达'
        ]
      },
      {
        ver: '14.24.0',
        date: '2026-11-10',
        items: [
          "浮窗提速（用户报告'有缓存也慢'）——详情页 URL 索引命中路径此前完全绕过缓存每次全量拉取（appdetails×2+商店页+评测+spy+公告 ~6 出站请求），现缓存先行：完整有效条目（含好评率重取/倒挂自愈/评论回填标记/名称相关性四重判定，与列表页 tryCacheServed 同口径）直接合并返回零出站，未命中才转全量",
          "动作迁入 ⚙ 菜单（用户需求）——手动更新/重新检索/选择机型三项进右上角菜单（data-menu-action 标记，点击自管 busy 反馈），浮窗底部两按钮移除；'选择主机机型'菜单直达机型专页（candidates 主视图入口按钮同步移除，openPlatformView 参数）",
          "评论回填自愈（用户报告'依旧没有具体评论'）——cnReviewsFetchedAt 标记：v14.21.2 前旧缓存条目 reviews 恒空且被缓存命中永久顶住，现缺标记条目自动转完整拉取一次回填社区评论正文（标记在位且 reviews 空 = 确实无评论，不循环重取）",
          "真实清缓存（用户需求'重新检索就该清掉缓存即使没找到新信息'）——GET_STEAM_BY_APPID 新增 forceRefresh：手动更新/重新检索带标记跳缓存直取并预删该 appId 缓存，拉取失败也不留旧数据（旧实现缓存有效时直接回旧缓存 = 更新按钮无效）",
          '缓存池扩容（用户需求）——STEAM_CACHE_MAX_ENTRIES 1200→3000（4 分文件写放大已控，LRU 语义不变）'
        ]
      },
      {
        ver: '14.23.1',
        date: '2026-11-10',
        items: [
          '分层门禁——gate:fast 改为受影响测试选择（vitest related + sim 显式路径映射），宽爆炸半径单源白名单（constants/settings/契约/存储层/shared 等）触碰自动升级全量 vitest，全量 gate 保留发布触发点',
          '版本四处一键 bump——npm run bump patch|minor "标题" "要点"一次完成 manifest/package/README/welcome 同步（油猴 @version 仍为移植基线不动）',
          'AGENTS.md 新增最小必要变更纪律（分层门禁/样板一键化/最小 diff）+ 测试最小必要规则（就近回归用例、不三层重复铺）'
        ]
      },
      {
        ver: '14.23.0',
        date: '2026-11-10',
        items: [
          '⚙ <b>浮窗下拉菜单</b>——折叠按钮升级为 ⚙ 菜单：折叠/展开、内容缩放（80%–140%）、重置位置与大小；Steam 浮窗菜单附当前缓存信息（条目/命中率/负缓存）',
          '↔ <b>右缘拖拽调宽</b>——浮窗右缘拖拽即可调整宽度（260–640px），位置/宽度/缩放全部按浮窗记忆自动恢复，旧坐标出屏时自动拉回可视区',
          '🛠 <b>折叠按钮修复</b>——修复 v10.6.0 起折叠按钮点击无反应的回归（切换条件把当前状态当目标状态传入）',
          '🎮 <b>主机机型入口按钮化</b>——检索错误浮窗的机型选择改为入口按钮 + 专页（厂商分组 + 返回/Esc），不再平铺占位'
        ]
      },
      {
        ver: '14.22.2',
        date: '2026-11-09',
        items: [
          '🏆 <b>Steam250 排名行修复 + 整行可点</b>——关闭 SteamSpy 模块不再连带丢失 Steam250 排名/系列作品/ITAD/收藏四行（锚点解耦为常驻块）；排名行整体可点击跳转该游戏 steam250 专属页，榜单快照不可用时保底显示可点榜单链接'
        ]
      },
      {
        ver: '14.22.1',
        date: '2026-11-09',
        items: [
          '🔗 <b>Steam250 排名深链</b>——浮窗排名行跳转改为该游戏专属 steam250 页（未入前 250 也可看扩展排名），"未入榜"提示行同步带链接'
        ]
      },
      {
        ver: '14.22.0',
        date: '2026-11-09',
        items: [
          '🔎 <b>steam250 游戏页接入</b>——club.steam250.com 游戏详情页现注入下载站资源检索浮窗（复用 Steam 商品页管线）+ Steam 商店页跳转链接，缓存预热同步（榜单页不受影响）'
        ]
      },
      {
        ver: '14.21.2',
        date: '2026-11-09',
        items: [
          '💬 <b>具体评论回归</b>——Steam 评论文本接口死亡后，浮窗"简体中文评测"区改从 Steam 社区评论页抓取（免登录，每页 10 条完整评论，DLC 自动归属本体）'
        ]
      },
      {
        ver: '14.21.1',
        date: '2026-11-09',
        items: ['🛠 <b>解析收尾</b>——商店页评论三级取用与 Steam250 新结构的类型收窄补齐（v14.21.0 执行期修正）']
      },
      {
        ver: '14.21.0',
        date: '2026-11-09',
        items: [
          '🕹 <b>复古平台补齐</b>——手动选择通用组新增 GB/GBC/Neo Geo/PC Engine/Mega CD/Atari 2600/WonderSwan（按 Metacritic 分类口径，总名册 35 项）',
          '🏆 <b>Steam250 排名行回归</b>——steam250 页面改版致排名静默消失，解析器适配新结构（真实页面 250/250 全解析）；未入前 250 亦显示提示行',
          '📝 <b>浮窗评论解析修复</b>——Steam 商店页已无"全部评测"行，旧回退误把最近 30 天当全时段（总体/简体中文评价数倒挂）；改行块解析 + 行语义分级，污染缓存自动重取纠正'
        ]
      },
      {
        ver: '14.20.0',
        date: '2026-11-09',
        items: [
          '🎮 <b>全主机机型</b>——手动选择扩展至任天堂/索尼/微软/世嘉全系（Switch/PS5/Xbox Series/DC 等 28 项，按厂商分组），声明后转 Metacritic 评分并长期记忆'
        ]
      },
      {
        ver: '14.19.1',
        date: '2026-11-08',
        items: [
          '🎮 <b>修复</b>——"信息有误？重新检索"路径的手动面板现在同样显示主机机型选项（匹配错误的场景必经该路径，上一版漏接）'
        ]
      },
      {
        ver: '14.19.0',
        date: '2026-11-08',
        items: [
          '🎮 <b>手动选择主机机型</b>——详情页匹配错误时可选 Switch/PS5/Xbox/模拟器等机型，转 Metacritic 评分并长期记忆（列表页同步纠正）',
          '💬 <b>浮窗评论修复</b>——Steam 接口变更导致的中文评价摘要缺失已修复（自动回退新通道，端点恢复后评论全文自动回归）',
          '🔁 <b>列表页即时纠正</b>——声明主机后列表页不再显示错误 Steam 徽章（第一波预检 + 就地重试双修复）'
        ]
      },
      {
        ver: '14.18.0',
        date: '2026-11-07',
        items: [
          '🏷 <b>分类页平台提示</b>——咸鱼单机"模拟器版"/XDGAME"模拟器整合"分类页整页条目不再误走 Steam 检索（标签在标题外的新识别通道，按站点规则声明）',
          '🧩 <b>词表补齐</b>——RetroArch/KEmulator/Kawaks 整合包与"整合模拟器版"语序变体识别（两站真实标题实证）'
        ]
      },
      {
        ver: '14.17.0',
        date: '2026-11-07',
        items: [
          '🕹 <b>民间移植识别</b>——Switch/Yuzu/Ryujinx/NSP/XCI 等主机与模拟器整合条目不再误走 Steam 检索（词表扩充+组合段识别+EN 段平台词剥离），评分优先 Metacritic',
          '⏱ <b>排队不再卡住</b>——多标签页同时打开时任务限时推进（硬截止+降速总额），关掉的页面不再拖住其他页面的检索',
          '🔁 <b>收尾可重试</b>——超时未返回的条目转"点击重查"徽章（此前永远停在排队文案）；迟到数据仍会自动补上'
        ]
      },
      {
        ver: '14.16.0',
        date: '2026-11-07',
        items: [
          '🧭 <b>匹配升级</b>——目录层受控模糊匹配（下架游戏覆盖）+ 词表导入回放门（坏包整包拒绝）+ 负缓存剩余时间动态显示',
          '🔔 <b>通知中心</b>——限免/折扣/告警站内可追溯（未读角标）；限免可导出系统日历；列表页一键批量重试未找到项',
          '🖥 <b>平台兼容</b>——macOS/Linux 徽章；浮窗新增系列作品行（前作/续作直达）；油猴脚本与扩展纯函数双侧对齐门禁'
        ]
      },
      {
        ver: '14.15.0',
        date: '2026-11-05',
        items: [
          '🧠 <b>匹配兜底</b>——候选面板可直接绑定 AppID（下架/搜不到游戏的唯一手动入口）；纠正映射一键导出/导入（劳动成果可迁移）',
          '📈 <b>口碑走势</b>——浮窗好评率走势迷你图（数据随使用积累，零新增请求）；一键诊断包导出（报障 issue 一来一回）',
          '🛡 <b>门禁落地</b>——版本四处同步机器门禁 + E2E MOCK 覆盖审计（实测抓出 4 个真网络泄漏并修复）；appdetails 同请求去重（批量更快）'
        ]
      },
      {
        ver: '14.14.1',
        date: '2026-11-04',
        items: [
          '🐒 <b>油猴版发布</b>——扩展核心功能重制为单文件 Tampermonkey 脚本（好评率徽章/详情浮窗/智能匹配管线），扩展本体无功能变化'
        ]
      },
      {
        ver: '14.14.0',
        date: '2026-11-04',
        items: [
          '🧹 <b>重构收官</b>——类型债棘轮全家族化（12 码只降不升）+ 三处长函数拆分（布局面板/详情检索管线/Steam 浮窗），行为不变、锚点全绿'
        ]
      },
      {
        ver: '14.13.0',
        date: '2026-11-03',
        items: ['🧩 <b>交互修复</b>——候选面板键盘导航不再跳变（监听器累积修复）；被过滤游戏调低阈值后正确恢复显示']
      },
      {
        ver: '14.12.0',
        date: '2026-11-03',
        items: [
          '🧹 <b>单源加固</b>——缓存 TTL/端点/LLM 超时/LRU 裁剪多处重复实现收敛单源，后续维护只改一处',
          '🛡 <b>护栏真实化</b>——存储模块对称性、键表一致性、主题 API 调用点三道新门禁（漂移即红）',
          '🔧 <b>体验修复</b>——刷新按钮失败不再假成功；权重保存失败有提示；设置页日夜定时主题生效'
        ]
      },
      {
        ver: '14.11.0',
        date: '2026-11-02',
        items: [
          '🔐 <b>安全收口</b>——导出/备份补剔 ITAD 密钥（此前明文外流）、规则包搜索链接协议白名单（javascript: 注入封堵）、收藏并发丢失修复',
          '💾 <b>设置保存修复</b>——详情浮窗形态/位置、红标题阈值的修改此前被静默丢弃，现已正常保存并加写路径门禁防复发',
          '🩹 <b>缓存丢失窗口修复</b>——评分缓存 flush 期间并发更新不再被抹标记，SW 重启不再丢缓存；批量任务超时后不再无限唤醒后台',
          '🔇 <b>通知防重</b>——收藏折扣提醒同一折扣只推一次；设置页重复 id 清理（规则管理面板恢复显示）'
        ]
      },
      {
        ver: '14.10.1',
        date: '2026-11-01',
        items: [
          '💬 <b>浮窗无评价原因</b>——详情页 Steam 信息浮窗显示评分缺失原因（评测不足/无用户评测）与发售日期',
          '🏷 <b>列表徽章状态标签</b>——AppID 徽章带新游/未发售/无评测/评测少标记，一眼知道为什么暂无好评率',
          '🔁 <b>自动拾取</b>——游戏评测数攒够后，冷却周期自动刷新为好评率徽章'
        ]
      },
      {
        ver: '14.10.0',
        date: '2026-11-01',
        items: [
          '🎮 <b>主机/模拟器条目支持</b>——主机游戏显示「主机」标签并优先展示 Metacritic 媒体评分（MC 分徽章），模拟器/ROM 整合显示「模拟器」标签不再误检索',
          '🛡 <b>防误判</b>——游戏名内含"模拟器"等词的 PC 游戏不受影响；PC/主机双平台条目仍走 Steam 好评率'
        ]
      },
      {
        ver: '14.9.1',
        date: '2026-10-31',
        items: [
          '🏷 <b>低评测游戏可见提示</b>——AppID 徽章追加状态标签（新游/未发售/无评测/评测少），悬停显示发售日期，一眼知道为什么暂无好评率'
        ]
      },
      {
        ver: '14.9.0',
        date: '2026-10-31',
        items: [
          '🧭 <b>匹配质量</b>——跨词共识评分（"寂静岭"不再错配黎明杀机等联动条目）+ 新游戏检索盲区自愈（自动回捞站点详情页 AppID 信号）',
          '📊 <b>低评测游戏评分修复</b>——评测数不足 10 篇的游戏不再显示失败，正确显示评测计数与 Steam 官方语义；游戏攒够评测后自动变为好评率徽章',
          '⚡ <b>请求减负</b>——评价接口死亡快路径（观测到 302 后直接走商店页回退，批量检索每项省 2 次请求）'
        ]
      },
      {
        ver: '14.8.0',
        date: '2026-10-31',
        items: [
          '🔁 <b>自愈体系完成</b>——未找到/等待徽章点击就地重查、负缓存分级退避（15 分钟即可重试）、网络故障期详情页自动重查、多标签页不再互相卡死',
          '⏳ <b>等待检测透明化</b>——等待徽章实时显示当前队列（检索中 N/M · 排队任务数 · 限流降速），不再只有静态"等待检索"',
          '⚡ <b>性能与稳定</b>——批量检索并发重叠、Service Worker 首消息快路径、预热分层、目录索引流式解析',
          '📖 <b>匹配修正</b>——三站列表页基准回放校准、EN 重音标题完整识别、DLC/版本条目排除、站点噪声词规则化（词表与代码分离）',
          '🛡 <b>好评数据回退</b>——Steam 评价接口变更后自动切换商店页解析，好评率显示不中断'
        ]
      },
      {
        ver: '14.7.0',
        date: '2026-10-30',
        items: [
          '🚑 <b>匹配管线加固</b>——元素直取 appId 相关性护栏、变体搜索熔断短路、熔断器半开单探测（批次不再被拖死）、限速预约制收尾',
          '🔁 <b>自愈体系</b>——未找到/等待徽章点击就地重查、负缓存分级退避（15 分钟即可重试）、网络故障期详情页自动重查、跳过轻选项',
          '⚡ <b>性能</b>——批量检索 worker pool（等待重叠）、SW 首消息快路径、预热分层、目录索引流式解析（不再阻塞页面）',
          '📊 <b>可见性</b>——批次进度条目级显示、降速提示、性能基准脚本入库'
        ]
      },
      {
        ver: '14.6.3',
        date: '2026-10-25',
        items: [
          '🚑 <b>全面审查修复</b>——匹配校验护栏收窄（年份/单数字碰撞不再错配）、列表页负缓存守卫、纠正知识库覆盖缓存命中、批量任务续跑入队串行、Steam 限速预约制 + 突发视界（并发不再同毫秒放行）',
          '🧩 <b>内容侧修复</b>——消息排队冲放还原、统计重显修复、批次死锁解除、三处转义补齐',
          '🧹 注释/死代码清理，错题库回放测试上线（4 样例锁定）'
        ]
      },
      {
        ver: '14.6.2',
        date: '2026-10-25',
        items: [
          '🚑 <b>稳定性修复</b>——社区搜索兜底失败不再打穿主检索链路（此前其失败会误触发熔断与降速，导致大量"未找到/等待检索"）；目录索引源不可用时 6 小时内不再反复重试',
          '🧹 硬编码全量消除——16 处长延时/超时统一入单源常量，新增自动护栏防回流'
        ]
      },
      {
        ver: '14.6.1',
        date: '2026-10-24',
        items: [
          '🎯 <b>匹配修复</b>——数字序号对齐放行：中文俗称标题（如"生化危机4 重制版"）在 Steam 中文索引缺失时，不再错配到系列最新作，正确命中带同序号的正主',
          '📖 <b>更新页改造</b>——扩展更新后打开的是真实"版本更新记录"页（本页），首次安装才显示功能导览'
        ]
      },
      {
        ver: '14.6.0',
        date: '2026-10-24',
        items: [
          '📚 <b>全量目录离线索引</b>——已下架/老游戏恢复可匹配（在线搜索搜不到它们），目录命中免网络往返',
          '🔎 <b>社区搜索英文兜底</b>——免 Key 秒级英文检索，接在英文重搜之后、Bing 之前',
          '🛡️ 数据源双保险（社区每日镜像 + 官方接口），双失败自动降级不影响主流程'
        ]
      },
      {
        ver: '14.5.0',
        date: '2026-10-23',
        items: [
          '⚡ <b>后台修复</b>——内存预热/批量好评率续跑/周报自 v7.0.4 起静默失效，本版首次真正生效',
          '📦 游戏画像写合并（磁盘写 10→1）、详情页模块按需加载（列表页每页少 2 个请求）',
          '🎚️ 批次大小设置接线修复（此前设置页配置不生效）'
        ]
      },
      {
        ver: '14.4.0',
        date: '2026-10-11',
        items: [
          '🧪 测试巨文件重组（sim/e2e 拆分），运行提速一倍',
          '🎨 19 套主题按需加载，SidePanel 实时跟随换肤',
          '🔀 franchise 区分策略（中文命中英文词覆盖交叉验证）'
        ]
      }
    ]
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
