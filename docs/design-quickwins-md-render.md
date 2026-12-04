# 设计：快赢批 + md 渲染优化

日期：2026-12-03。状态：已实施（2026-12-04 收尾）——批次 A 与 B 全部落地，自动化测试全绿
（desktop 405 例、database 170 例、svelte-check 0 错、prettier 全仓合规）；人工回归清单见文末，待真机验证。
来源：next-step-scout 调研（5 agent 只读核实）+ 主会话代码复核 + 对抗性审查修复轮。所有 file:line 以当前工作树为准。

## 范围

批次 A（S 级快赢）：

- A1 CI 补 cozy-reader check + 修正错误归因注释 + 清理嵌套 Cargo.lock
- A2 活路由补 `#gridcell-{bookKey}` 锚框（连带修复 Annotator 标注弹窗永不显示）
- A3 「重选背景图」按钮从 custom 页移到图片列表行操作区
- A4 TODO.md 证据修正（zoomLongPic / md 渲染机制描述 / CI 归因 / overlay 现状）

批次 B（md 渲染主线，TODO.md:113-117 四子项）：

- B1 徽标链接（S，独立）
- B2 内嵌视频：B2a autoplay 止血（S）→ B2b 成对 media 标签整块捕获 + Video renderer（M）
- B3 details/summary 整块捕获 + Details renderer（M，保守渲染版）
- B4 连续 html 块单换行拆分（M，tokenizer 实例包装）

不在本批：DOMPurify sanitize（新依赖，另行决策，见「遗留债务」）；脚注 tooltip 主线（M，另立）；
ThemePreview 清理 / Pony 决策（待用户定）；zoomLongPic 新功能（M 立项，另排）。

## A1 CI 补 cozy-reader check

证据（调研已核锁定版本源码）：

- frontendDist 检查仅发生在 `generate_context!` 的 release 分支（tauri-codegen-2.4.0 context.rs:187-191），
  且仅当启用 `custom-protocol` feature；本仓库无任何 crate/插件启用该 feature（tauri 2.8.5 default 不含），
  该 feature 只由 tauri CLI 在 build 时注入。裸 `cargo check -p cozy-reader` 理论上无需前端产物。
- tauri-build 2.4.1 对 frontendDist 只做条件性 rerun-if-changed，无存在性校验。

改动：

1. `.github/workflows/ci.yml:66-71`：删除「暂不纳入 check」注释，改为说明上述机制；
   `cargo check -p cozy-database -p cozy-database-codegen` 追加 `-p cozy-reader`。
2. 删除 `crates/cozy-reader-tauri/Cargo.lock`（git 跟踪中，monorepo 迁移遗留，锁 tauri 2.7.0；
   workspace 构建实际用根 Cargo.lock 2.8.5）。
3. 修正 TODO.md:159 归因（见 A4）。

验证：本机无 cargo 工具链（已确认 command not found），无法本地实测；
CI 首跑为真实验证点。若失败，回退方案：CI 中 `mkdir -p apps/desktop/build` stub 目录（S 级），
并在 TODO 记录实测结论。不引入 pnpm build / 产物缓存（前提不成立，已否决）。

## A2 锚框修复

证据：

- `Annotator.svelte:79-80` 与 `FootnotePopup.svelte:57,103` 均 `querySelector('#gridcell-' + bookKey)`，
  未命中即早退；活路由 `FoliateReader.svelte:1034-1039` 的 `.foliate-view-container`（已含 relative）无此 id。
- 唯一定义处 `BooksGrid.svelte:125` 是孤儿组件（全仓无挂载）。
- 后果：活路由 `trianglePosition` 永不赋值，Annotator 弹窗门禁（:288 附近）使其永不显示。

改动（最小修法，保留 DOM id 契约，不做传 rect 重构——那是脚注主线的事）：

- `FoliateReader.svelte:1034-1039` 容器 div 加 `id="gridcell-{bookKey}"`。
- 不改 Annotator / FootnotePopup / BooksGrid。

验证：pnpm check:desktop；人工——打开 EPUB 选中文字，标注弹窗应出现在选区附近；
滚动/翻页时弹窗重定位正常（repositionPopups 走同一锚框）。
风险：BooksGrid 若未来复活会与本 id 冲突（同 bookKey 双实例）——孤儿组件，暂不处理，脚注主线处置。

## A3 重选背景图按钮移位

证据：

- 现位置 `custom.svelte:82-104`（reselectBackgroundImage 函数）+ Card.Action 内 Upload 按钮（约 :276-286），
  受 :107-108 门控仅「激活的非 internal 图」可见。
- 目标位置 `images.svelte:316-338` 行操作区（Eye / imageTooltip / Trash2）。
  列表 :262 已过滤 internal（`filter((img) => !img.internal)`），无需额外门控。
- images.svelte 已 import askOpenImg（:10）、toast（:15）、USER_SETTINGS（:4）。

改动：

1. `images.svelte`：新增 `reselectBackgroundImage(imageId)`（逻辑照搬 custom.svelte:82-104：
   askOpenImg → 按 id 找 index → 只更新 filePath，其余配置不动 → toast 成功/失败）。
   行操作区在 Eye 之后、imageTooltip 之前插入 Upload 图标按钮（`variant="outline" class="size-8"`，
   title「重新选择图片」，与相邻按钮风格一致）。Upload 已在 import 列表（:9）。
2. `custom.svelte`：删除 reselectBackgroundImage 函数与 Card.Action 中的 Upload 按钮；
   Upload import 若无其他使用一并移除（实施时 grep 确认）。
3. 行为差异（有意）：重选不再要求图片处于激活态，任意非 internal 图可在列表中直接重选。
   filePath 更新经 BackgroundRuntime.svelte:43,384 既有响应链路生效，无需改 runtime。

验证：pnpm check:desktop；人工——设置→背景→图片列表行出现重选按钮；
对非激活图重选后路径更新、配置保留；对激活图重选后背景实时刷新；internal 图无此按钮。

## A4 TODO.md 证据修正

只改证据描述，不改任务勾选状态（除已完成项）：

1. TODO:28 zoomLongPic：字段与注释设置项已随 8646fa5 / 4cc586a 删除，现行 ReaderSettings 无长图字段；
   改注「按全新功能立项（M），非接通小项」。
2. TODO:115 视频：补注「实测 video 不在 marked 块级标签表，被拆为 paragraph 内两个 inline html token，
   开闭标签各进独立 figure，DOM 断裂；autoplay 开标签插入即播」。
3. TODO:116 details：补注「样例含空行时被 marked 拆成 开块/正文段落/闭块 三段，折叠内容漏到 details 之外；
   仅加 CSS 无法修复，需整块捕获」。
4. TODO:159 CI：改为「源码核实裸 cargo check 不启用 custom-protocol，无需前端产物；已直接加入 check」
   （A1 落地后勾选 [x]）。
5. TODO:127 上层 overlay：补注两个静态证实的失效面（滤镜无 backdrop-filter 只作用于遮罩自身；
   isolation:isolate + body portal 使 Dialog/Toaster 盖在遮罩上），「完全不可见」待运行时复现。
6. TODO:113-117 各子项完成后逐项勾选并附实现位置。

## B1 徽标链接

证据：`link.svelte:40` tokens 被弃用（`tokens: _tokens`），:49 固定 text-primary/hover:underline，
:62-65 无条件 LinkIcon。实测 `[![alt](img)](url)` 的 link token `tokens=[image]`，
已经 MarkdownContent.svelte:45-51 `{...rest}` 传入。

改动（方案 A，组件内判定）：

- `link.svelte`：接收 tokens（类型收窄为 `{ type: string; text?: string }[] | undefined`），
  `$derived` isBadge = tokens 过滤掉纯空白 text token 后恰有一个 `type === 'image'`。
  isBadge 时：不渲染 LinkIcon；class 去掉 `text-primary underline-offset-4 hover:underline`
  （保留 leading-[inherit] 与外部 className）；tooltip 与点击复制行为不变。
- 不改 MarkdownContent（tokens 已传入）。

测试：

- `link.svelte.test.ts`：现有用例（无 tokens）断言全部保留；新增徽标用例
  （tokens=[image]，断言无 size-3 图标、无 hover:underline、无 text-primary）。
- `Markdown.svelte.test.ts`：新增 `[![alt](https://img.shields.io/badge/x)](https://example.com)` SSR 用例，
  断言 img 在 a 内、无图标、无下划线类；普通链接用例（:114-130）不回归。

## B2a autoplay 止血

证据：`html.svelte:41` 直接 `{@html raw}`，无任何处理。

改动：

- `html.svelte`：`$derived` sanitizedRaw——在插入 DOM 前从 raw 中剥离 `autoplay` 属性
  （属性级正则，匹配 `<video`/`<audio` 开标签内的 autoplay，含 `autoplay="..."`/裸 autoplay 形态；
  不误伤文本内容与其他标签），并给媒体开标签补 `preload="metadata"`（已有 preload 则不覆盖）。
  `{@html}` 与源码视图均使用处理后字符串（源码视图展示实际渲染内容，保持一致）。
- 实现放独立纯函数 `stripMediaAutoplay(raw: string): string`（新文件
  `typography/html-utils.ts`），便于单测；html.svelte 只调用。
- 不用 mount 后 pause()（竞态）；不引 DOMPurify（另行决策）。

测试：`html-utils.test.ts` 纯函数单测（裸 autoplay / 带值 / 大小写 / 多媒体标签 /
文本中含 "autoplay" 字样不误伤 / 已有 preload 保留）；`Markdown.svelte.test.ts` SSR 断言
`<video ... autoplay>` 输入渲染后无 autoplay。
局限：真实播放行为需人工样例（node 环境无 DOM 媒体），见「人工回归」。

## B2b + B3 + B4 tokenizer 批（共享基建，同批实现互相回归）

总原则：全部改动收敛在 `reader/markdown/math.ts` 的 lexMarkdown 链路 + typography 新 renderer，
不改 marked 产物（minified，不可 patch）、不改 submodule。
已验证路线：Lexer 实例级 tokenizer 包装可行（node 探针）；构造器传部分 tokenizer 对象会崩、
marked.use 合并语义未验证——两条路均不走。

### B4 连续 html 块拆分（先做，B2b/B3 依赖其标签扫描基建）

- 最终实现（与初版设计的差异已修正）：在 `lexMarkdown` 创建 Lexer 后包装实例的
  `tokenizer.html`，对原实现产出的合并 token 做**标签配平扫描**；只返回首 piece——
  Lexer 按首 piece 的 `raw.length` 消费 src 后会重新 lex 剩余部分，尾部 piece 天然
  独立成 token，无需 continuation 携带（初版的 continuation 机制会产生重复，已弃用）。
- 扫描器要求（审查修复轮加固）：开标签逐字符消费，引号只在 `=` 之后开启
  （无引号值中的撇号是字面字符）；注释/CDATA/处理指令为不透明区间，内部假标签不计数；
  raw-content 标签（pre/script/style/textarea）在任意嵌套深度都进入不透明模式，
  闭标签回退 depth；多余闭标签视为结构畸形，整体放弃拆分保持原样。
- 不拆的情形（均有测试覆盖）：嵌套标签未配平；raw-content 内容；注释/CDATA 内部；
  属性值内假标签；B3 产出的 details 整块 token（type 不同天然豁免）。
- 与 markdown-copy 的关系：拆分只增加 figure 数量，BLOCK_TAG_NAMES 块级语义不变；
  markdown-copy.test.ts 全量回归通过。
- 段落中断：`startHtmlBlockCandidate` 注册为 block extension 的 start，文本行后单换行
  接 `<details>/<video>/<audio>` 时中断段落并走整块扩展。

### B3 details 整块捕获

- 仿 mathExtensions（math.ts:315-337）新增 block 级 `details` tokenizer 扩展：
  从 `<details` 起按嵌套计数匹配到配对 `</details>`，整块产出单 token（含内部空行），
  注册进 mathLexerExtensions.block（优先级在内置 html 规则之前，扩展先于内置执行）。
  未闭合则返回 undefined 回退内置行为。
- 渲染（保守版，控制本批范围）：新 token type `details` → 新 `typography/details.svelte`：
  内部 summary 与正文原样 `{@html}`（复用 B2a 的 stripMediaAutoplay），
  外层加阅读器适配样式（边框/marker/间距，Tailwind）；原生 `<details>/<summary>` 保留浏览器折叠交互。
  正文 md 递归渲染（方案 a）留作后续增强，本批不做——样例正文 `inline code` 暂以原样文本呈现，
  在 TODO 注明该取舍。
- details 整块 token 豁免于 B4 拆分（type 不同天然豁免；若实现为 html token 变体则显式跳过）。

### B2b 成对 media 标签整块捕获 + Video renderer

- 同 B3 思路新增 block 级 `media` 扩展：匹配成对 `<video ...>...</video>` / `<audio ...>...</audio>`
  （含单行与跨行、内部空行），整块单 token，解决 inline 开闭标签断裂。
  自闭合/未闭合回退内置行为（B2a 止血仍兜底 autoplay）。
- 新 `typography/video.svelte`（audio 同组件或分支）：解析 src/width/controls 等属性，
  Svelte 原生 `<video controls preload="metadata">`（无 autoplay，点击播放），
  本地 src 复用 image-utils.ts `resolveMarkdownImageSource` + `shouldUseTauriAssetProtocol` + convertFileSrc
  （与 image.svelte:14-19 同范式）。无法解析的复杂内嵌（多 source 子标签等）回退整块 html 渲染（经 B2a 处理）。
- renderers 注册表（typography/index.ts:20-39）加 `details`、`media`（或 video）映射；
  MarkdownContent 无需改（走通用 `{...rest}` 分支）。

### 测试（tokenizer 批）

- `math.test.ts` 或新 `html-tokenizer.test.ts` lexer 单测：
  两 div 单换行 → 2 token；嵌套 div 不误拆；pre/script/注释不拆；
  details 含空行/嵌套 details/无空行 → 单 token 且 raw 完整；details 后接 div → 各自独立；
  video 单行/跨行/带 source 子标签 → 单 token；未闭合回退。
- `Markdown.svelte.test.ts` SSR：双 div → 两个 data-html-block figure；details 结构完整
  （summary 与正文都在 details 内）；video → controls、无 autoplay、src 解析。
- 全量回归：markdown-copy.test.ts、formula 系列、image-utils.test.ts、link.svelte.test.ts。
- 每步跑 pnpm check:desktop + pnpm test:desktop；批完成后跑 pnpm test（workspace 入口）。

## 审查修复轮（2026-12-04，对抗性审查后加固）

23 个审查发现经 step-5 分批验证全部成立（部分为同根因重复），已修复：

- html-utils.ts 重写为引号感知属性解析（parseAttributes）：autoplay 只在属性名位置删除，
  不再腐蚀 src/title 属性值；`preload` 误判、`<video-player>` 前缀碰撞、无引号值含撇号
  （title=it's）失配均修复。
- media.svelte 改用 parseAttributes 读取 src/width/height/poster/muted/loop，
  消除属性值内同名子串误匹配。
- html-blocks.ts 扫描器加固：注释/CDATA/处理指令为不透明区间；raw-content 标签任意深度
  进入不透明模式且闭标签回退 depth；多余闭标签整体放弃拆分；开标签引号感知扫描。
- matchPairedBlock 复用 scanTags + 跳过 fenced/inline code 区间，容忍 0-3 空格缩进；
  修复属性值内假闭标签、代码内 `<details>` 字面量、缩进 details 三类截断。
- 段落中断：startHtmlBlockCandidate 注册到 block extension start，文本行后单换行接
  媒体/details 不再走 inline 断裂路径。
- Annotator 移入 gridcell relative 容器（absolute 包含块对齐，修复 44px 级定位偏移）；
  images.svelte 行操作区 pr-28 → pr-36（4 按钮不再遮挡重命名按钮）。
- 测试加固：details 用完整子树匹配断言（断裂渲染必失败）、media 正向断言渲染非空与
  src 解析结果、html-blocks 34 例、html-utils 14 例覆盖上述全部边界。

## 人工验证反馈修复轮（2026-12-04，用户实测四项）

用户实测反馈四项，根因与修复：

1. `<hr>` 渲染为 HTML 容器（带「查看源码」外壳）。根因：marked 把 `<hr>` 归入块级 html
   token（type-6），走 Html renderer。修复：`lexMarkdown` 后处理 `convertStandaloneHrTokens`，
   整块仅一个 `<hr>` 的 html token 映射为 `hr` token，走与 `---` 相同的 Separator 渲染；
   嵌套在其它块内的保持原样。递归处理 tokens/items 以覆盖列表与引用内情形。
2. 单换行分隔的多个 html 块仍合并（`<div>a</div>\n<hr>\n<div>b</div>`）。根因：
   `nextLineStartsBlockTag` 只接受 `kind === 'open'` 且属块级标签表的标签，自闭合/void
   （`<hr>`、`<img>`）与 type-7 自定义元素被拒。修复：按 CommonMark 语义放宽——块级标签
   行首即开新块；注释（type-2）与其余完整标签独占一行（type-7）同样开新块；行首允许
   0-3 空格缩进（4 空格不算，避免误拆缩进代码）；标签后同一行还有内容时不算。
3. 徽标链接仍显示链接图标。行内 markdown 图链 `[![alt](img)](url)` 探针未复现；
   找到真实复现：行内 HTML 形式 `[<img ...>](url)` 的子 token 是 `html` 而非 `image`，
   `isBadgeLink` 只认 `image`。修复：同时识别「单个 `<img ...>` 行内 html token」。
4. 多个徽标之间多出换行。根因两层：Tailwind preflight 令 `img` 为 `display: block`
   （img.svelte 原有 `items-center justify-between` 也不解决块级），相邻徽标因此上下堆叠；
   修复 `image.svelte` 改为 `inline-block`。另外 inline html token 此前一律套 HTML figure
   容器（块级），修复为 `html.svelte` 接受 `block` 属性，`block === false` 时直接
   `{@html}` 行内渲染；`MarkdownContent` 已透传 token 的 `block` 字段，无需额外改动。
   段落内相邻 token 间的纯空白由 `text.svelte` 的 span 承载，其 `mt-6` 只对块级兄弟生效，
   inline 场景下不产生视觉换行，本次未改动。

## 人工回归清单（node 环境无法自动化的部分）

基准样例 tests/reader/markdown-rendering-sample.md（153 行，含 4 个已知问题样例）：

1. ~~ffmpeg 生成 sample-video.mp4~~ 已完成（2 秒测试资产，20.5K，已入库）。
2. 徽标：无图标无下划线、整体可点击、Ctrl+点击跳转/普通点击复制；
   同一行多个徽标水平排列不换行；行内 HTML 形式 `[<img ...>](url)` 同样无图标。
3. 视频：打开不自动播放、点击播放、本地相对路径经 asset 协议可加载。
4. details：折叠/展开交互、内容不再漏到元素外、样式与阅读器协调。
5. 连续 div：两个独立 HTML 容器，各自「查看源码」切换正常；`<hr>` 与 `---` 外观一致，
   独立 `<hr>` 不再出现 HTML 外壳。
6. A2：EPUB 选中文字 → 标注弹窗出现且定位正确（含 Annotator 移入 gridcell 后的
   包含块对齐），滚动重定位正常。
7. A3：背景图列表重选按钮全流程（见 A3 验证）；行操作区 4 按钮不遮挡名称/重命名按钮。

## 提交划分

1. `test` BaseService 测试 —— 已完成（367ec22）。
2. `ci` A1：CI 补 cozy-reader check + 删嵌套 Cargo.lock + TODO 归因修正。
3. `fix` A2：锚框 id（连带修复标注弹窗）。
4. `refactor` A3：重选背景图按钮移位。
5. `doc` A4：TODO 证据修正（可与 2 合并 CI 部分）。
6. `fix` B1：徽标链接 + 测试。
7. `fix` B2a：autoplay 止血 + 测试。
8. `feat` B4+B3+B2b：tokenizer 批 + renderer + 测试（一个提交，共享基建互相回归；
   若体量过大拆 B4 / B3 / B2b 三个顺序提交）。
   每个提交前跑对应 check/test；全部完成后 pnpm test + pnpm exec prettier --check .。

## 遗留债务（本批不做，记录在案）

- `{@html raw}` 未 sanitize（html.svelte:41，reader 对 txt/md/html 统一走此链路）：
  DOMPurify 引入需用户决策（新依赖 + 白名单策略回归面，现有测试断言原始属性保留）。
- 脚注 tooltip 主线（M）：FootnoteHandler 接线 + 弹窗重写 + 格式门禁 + 失败回退 goTo；
  A2 已铺好锚框前置。嵌套 view 的样式串扰（TransformService display:none 会隐藏脚注内容）需独立样式表。
- ThemePreview 孤儿清理（S）/ Pony 主题决策（移除 S vs 补齐 M）：待用户定。
- zoomLongPic：按新功能 M 立项。
- 上层 overlay（TODO:127）：先运行时复现再 M 级重构；标题栏 DECORATIONS（TODO:12）：
  S 级改动但需受影响设备复现确认。
- 版本不一致：tauri.conf.json 1.0.1 vs Cargo.toml 0.0.0（CD 立项时一并定版本策略）。
