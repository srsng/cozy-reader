# Cozy Reader 架构指导建议 —— 以 Rex 为参照

## 文档定位

本文是一份**前瞻性架构指导**，不是现状描述，也不是实施计划。它基于对 Superlogical Rex
（`rex.exe` 客户端 + `rex-server.exe` 服务端）的逆向分析结论，结合本仓库当前代码事实，
回答一个问题：**一个阅读 app 能从 Rex 的架构里参考什么，落到 Cozy Reader 应该怎么做。**

- 现状描述以 `docs/interaction-architecture.md`、`docs/settings-system/design.md`、
  各模块 `README.md` 为准；本文与它们冲突时，以它们描述的"已实施"事实为准。
- 本文所有"现状"论断均附代码出处，可复核；所有"建议"均标注优先级与落点。
- 参照物 Rex 的分析深度是 PE 结构 / 导入表 / 字符串 / 内嵌协议文档级别，
  未做函数级反编译；引用其设计时按"协议与模块边界"层面采信，不逐函数对齐。

写作日期：2026-12-05。对应仓库状态：`e2995ae`（settings 重构设计已收敛、公共持久化已落地、
settings 主体重构未开始；interaction kernel/workbench 已实施并有结构测试）。

---

## 一、Rex 给了什么可迁移的骨架

Rex 是一个"客户端 / 服务端分离的终端工作区"，其可迁移的不是终端本身，而是五条骨架：

| #   | Rex 的做法                                                                                                                                         | 可迁移到阅读 app 的形式                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| R1  | **长期状态与 UI 分离**：shell、session、布局在 server 常驻，GUI 只是视图                                                                           | 书库、进度、批注、任务独立于窗口存在；窗口崩溃/重开不丢状态                     |
| R2  | **控制面与数据面分离**：`rex.control.v1`（JSON 命令/事件）与 `rex.data.*.v1`（字节流）是不同通道                                                   | 命令/事件走小消息通道；章节正文、PDF 页图、音频、封面走可缓存、可续传的数据通道 |
| R3  | **快照 + 增量事件**：终端流先发 Ghostty snapshot，再发原始字节与增量控制消息；断线按已消费字节数 RESUME                                            | 阅读状态快照（locator + 排版参数 + 面板）+ 增量事件；恢复/晚加入/多端一致       |
| R4  | **稳定 ID + 可寻址对象 + 自描述 API**：session/window/block 永不复用 ID；`/api/help` 出 JSON Schema，`/llms.txt` 给 agent 读；`REX_BLOCK` 注入环境 | 书/章节/批注/会话稳定 ID；命令目录可枚举、可校验；AI 引用可回溯                 |
| R5  | **复用成熟引擎 + 显式扩展点**：Ghostty VT、AtlasEngine、OpenConsole、SQLite、Lua、block creator/flavor 插件                                        | 不自研渲染器（已做到：foliate-js）；格式适配器、词典、TTS、AI 走同一套贡献协议  |

同样重要的是 **Rex 不该被照搬的部分**（见第五节）：阅读 app 不需要常驻权威 server，
翻页不能走 RPC，像素布局不能进同步协议。

### Rex 概念 → Cozy Reader 概念映射

| Rex                     | Cozy Reader 对应                                  | 现状                                                    |
| ----------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| session                 | 阅读会话（`reading_sessions` 表已存在）           | ✅ 表已有，语义偏"统计区间"，可演进                     |
| window                  | 窗口 / 未来的多 tab                               | 🕓 TODO 已列多 webview-window / tablist                 |
| block                   | 阅读视图 pane：正文、笔记本、词典、翻译、TTS 控制 | 部分：`parallelViewStore` + `ViewState` 已是雏形        |
| client                  | 本机 app 实例 / 未来多设备                        | ❌ 无                                                   |
| creator / flavor        | 格式适配器（epub/pdf/mobi/cbz/fb2/md…）           | 部分：`DocumentLoader.open()` 硬编码分发                |
| layout                  | 单页/双页/滚动/分栏（**语义层**，非像素层）       | ✅ `BookLayout`/`ViewConfig` 已有                       |
| owner                   | "谁控制这本书的阅读位置"（多视图/多端跟随）       | 雏形：`ViewState.isPrimary`                             |
| action / command        | interaction kernel 的 command                     | ✅ 已实施，质量高                                       |
| event                   | 领域事件（进度/批注/导入/TTS 状态）               | ❌ 旧事件服务已移除，仅剩零散 CustomEvent（TODO 已列）  |
| snapshot + stream       | 阅读状态快照 + 事件流                             | ❌ 无统一模型                                           |
| SQLite + persist        | `packages/database` + `utils/persistence`         | ✅ 已实施                                               |
| Lua / block plugin      | 格式/词典/TTS/AI 扩展点                           | ❌ 无（interaction 设计明确非目标，见 §4.6 的边界讨论） |
| `/llms.txt` + `rex api` | 面向 agent 的工具层                               | ❌ 无（TODO "api系统" 未立项）                          |

---

## 二、Cozy Reader 现状盘点（代码事实）

### 2.1 已经做对的（保持，不要推倒）

1. **interaction 三层架构**（`apps/desktop/src/lib/interaction/`）：
   kernel / contributions / workbench，结构化 inspection / execution result
   （`completed | intent_committed | blocked | failed | partial_success`），
   facade 收口 + 结构测试固化边界（`remediationStructure.test.ts`）。
   这就是 Rex "action 是一等公民" 的本地版，**是未来 API 系统最该复用的资产**。
   出处：`docs/interaction-architecture.md`。

2. **持久化分层纪律**：`UserSettings`（persisted）vs `AppState`（ephemeral）vs
   reader stores（Settings/State 二分），context key 只是投影不是状态源，
   effectful 状态明确"提交 owner + 副作用 owner"。
   出处：`docs/settings-system/design.md`、`apps/desktop/src/lib/state/README.md`、
   `apps/desktop/src/lib/reader/stores/README.md`。

3. **统一 pending persistence**：`utils/persistence/`（adapter、dirty、防抖、flush、
   version 竞态处理），`readerStore` 的 progress / bookConfig 两条 save controller
   已经按 source 独占写入。出处：`apps/desktop/src/lib/utils/persistence/`、
   `readerStore.ts:120-131`。

4. **数据库工程化**：Drizzle schema + CHECK 约束 + 软删除 + 允许更新字段白名单 +
   codegen 迁移链（drizzle journal → Rust Migration → tauri-plugin-sql）。
   出处：`packages/database/drizzle/books/schema.ts`、`crates/cozy-database/README.md`。

5. **渲染引擎复用**：foliate-js（fork submodule）+ vendor pdf.js + marked/RaTeX，
   没有自研 EPUB/PDF 排版。这正是 Rex "复用 Ghostty/AtlasEngine" 的同款决策。
   出处：`.gitmodules`、`apps/desktop/src/lib/reader/document.ts`。

### 2.2 与 Rex 骨架对照的缺口（按影响排序）

**G1 · 身份体系脆弱：autoincrement 主键 + 路径唯一 + 双 ID 体系 + 死字段 bookHash**

- `books.id` 是 `integer autoIncrement`，`path` 唯一（`schema.ts:25-26`）。
  换机器、重装、文件移动、跨库合并时身份全部失效；`storageType` 枚举里已有
  `'cloud'`（`schema.ts:7`），但当前身份模型撑不起它。
- 运行时用字符串 `bookKey = "bookId-viewIndex"`，`readerStore.setProgress` 里
  `parseInt(key.split('-')[0])` 反解数字 ID（`readerStore.ts:662`）；
  `BookConfigSaveSnapshot` 同时携带 `bookId` 与 `bookIdStr` 两套
  （`readerStore.ts:95-104`）。这是 Rex 用稳定 UUID 一次性消灭的问题。
- `BookNote.bookHash` / `BookConfig.bookHash` 注释写"用于标识书籍版本"
  （`types.ts:440,535`），但**全仓没有任何计算/写入点**（grep 仅见读取），
  是 readest 移植残留的死字段。
- `comments.externalId` 存 foliate 字符串 ID，`commentConverter` 用
  `comment.externalId || String(comment.id)` 兜底（`commentConverter.ts:19`），
  意味着批注身份部分依赖渲染引擎的内部 ID 语义。

**G2 · 位置模型：运行时精确、落盘退化、无重锚定**

- 运行时 `BookProgress` 很好：CFI `location` + sectionId/href/label + 页信息 + 时间
  （`types.ts:560-577`）。
- 落盘 `ReadingProgress` 是开放索引签名的 grab-bag：`chapter/page/percentage/
scroll_position/cfi/xpointer/href/anchor + [key: string]: unknown`
  （`schema.ts:172-191`）；`PositionInfo = ReadingProgress` 同构复用。
- **批注只存 bare CFI**：`bookNoteToComment` 的 `positionInfo` 只有 `{ cfi }`
  （`commentConverter.ts:41-43`）；`selectedText` 存了原文但没有 prefix/suffix
  上下文，也没有重锚定（re-anchoring）逻辑。CFI 在 EPUB 重排、换版本、
  引擎升级后会漂移，届时高亮静默错位或丢失。
- Markdown/HTML/TXT 路径**无进度保存**（README 明示）；`location` 对这些格式
  没有定义语义。百分比 (`percentage`) 与页码对重排格式不可移植。

**G3 · 事件系统缺失，状态变更靠 store 直写 + 防抖落盘**

- TODO 明确："事件系统 - 事件列表 管理事件（旧事件服务已随 1bdeac9 移除；
  现存零散 CustomEvent）"（`TODO.md:135`）。
- `AnnotationService.saveAnnotation` 直接调 `CommentService`，失败只
  `console.warn` 后 return（`AnnotationService.ts:96-102`）；
  `loadAnnotationsFromDatabase` 同样吞错。UI 无从得知"批注没存上"。
- 没有领域事件 ⇒ 没有 snapshot+event 恢复模型 ⇒ 未来的多窗口/多端/agent
  都只能轮询 store。Rex 的 `block_event`/`ports_changed` 全量替换语义
  （"每个事件携带完整列表，别当 diff 应用"）值得直接抄。

**G4 · 双写进度：`books.currentProgress` 与 `BookConfig.location/progress` 两份**

- `readerStore.setProgress` 同时调度 `progressSaveController`（写
  `books.currentProgress`）与 `scheduleBookConfigSave`（写 config 里的
  `location/progress`）（`readerStore.ts:683-700`）。
- `BookConfig` 还内嵌 `booknotes?: BookNote[]`（`types.ts:543`）——批注既在
  `comments` 表又在 config JSON 里，`AnnotationService.getAnnotations` 读的是
  config 缓存（`AnnotationService.ts:86-89`）。两份真相，靠约定同步。
- 这违反 settings 设计文档自己定的"同一业务字段只能归属一个 store"原则
  （`design.md` 核心原则一），只是发生在 reader 域。

**G5 · 格式分发硬编码，`BookDoc` 接口被 epub 语义渗透**

- `DocumentLoader.open()` 按魔数/扩展名 if-else 分发（`document.ts:179-243`）。
- `BookDoc` 接口含 `resolveCFI/splitTOCHref/sections[].cfi` 等 epub 专属成员
  （`types.ts:107-139`），PDF/MOBI 路径靠 `as unknown as BookDoc` 强转。
  新增格式（djvu/kthoom，TODO 已列）要改核心文件而不是加适配器。
- Rex 的 creator/flavor 协议（`block_creator.list` 列出每个 creator 的方法与
  JSON Schema）对应的正是"格式适配器自描述能力"，当前完全缺失。

**G6 · 无 API 层，interaction kernel 的能力没有对外出口**

- TODO "api系统" 未立项（`TODO.md:133`）。Rust 侧 invoke handler 只有 6 个
  工具命令（`crates/cozy-reader-tauri/src/lib.rs`），业务全在前端 TS。
- interaction kernel 已经有命令注册、schema 校验、detailed result——
  这恰好是 Rex `/api/help` 的全部原料，但没有"枚举 + 调用 + 事件订阅"的
  对外面。CLI、脚本、AI agent 目前无法驱动阅读器。
- `crates/_cozy-chat` 是一份 Matrix 聊天 daemon 设计稿（axum + WS + broadcast），
  与阅读主线无关，但其"独立进程 + REST/WS + ts-rs 类型导出"的形态可以作为
  未来本地 API 服务的参考模板（见 §4.7）。

**G7 · 同步字段是占位符，没有同步协议**

- `BookConfig.lastSyncedAtConfig/lastSyncedAtNotes`（`types.ts:549-551`）
  只有字段没有协议；`storageType: 'cloud'` 同理。
- 没有 op log、没有墓碑合并规则（`deletedAt` 软删除已具备，是好基础）、
  没有设备身份。现在不需要做同步，但**schema 决策应该为它留门**（见 G1/G2）。

**G8 · TTS/翻译只有配置类型，没有引擎与事件**

- `TTSConfig/TranslatorConfig/TTSHighlightOptions` 类型齐全
  （`reader/index.ts` 导出），`ViewState.ttsEnabled` 存在，但全仓无
  speechSynthesis/引擎实现（grep 无命中）。TODO-reader 列了"自定义tts引擎"。
- Rex 的对应物是"程序状态上报（OSC 7501）→ 事件 → 通知/声音"，阅读版即
  "TTS/OCR/导入任务状态 → 事件 → UI 反馈"，依赖 G3 先落地。

### 2.3 一个结构性观察

本仓库的**交互层（interaction）和持久层（database/persistence）已经相当成熟**，
缺的是中间的**领域层**：稳定的对象身份、统一的位置语义、单一真相的状态源、
领域事件。Rex 的 server 本质就是这个领域层。Cozy Reader 不需要把它做成独立进程，
但需要把它做成**一个有明确边界的模块**——这是本文所有建议的主线。

---

## 三、目标架构

### 3.1 总图

```text
┌────────────────────────── UI 层（Svelte 5，保持现状）──────────────────────────┐
│ 书架 / 阅读器 / 笔记本侧栏 / 设置 / 命令面板 / 未来的词典·翻译·TTS 面板          │
│ 只消费：WORKBENCH facade + query facade + 领域事件订阅                          │
└──────────────▲─────────────────────────────────────────────────────────────────┘
               │ command（detailed result）        │ event（snapshot + 增量）
┌──────────────┴─────────────────────────────────────────────────────────────────┐
│ 领域核心层（新增，本文主线）  apps/desktop/src/lib/domain/ 或 packages/core     │
│  · 对象注册表：BookId / AnnotationId / SessionId（稳定 UUID）                   │
│  · Locator 服务：格式无关位置语义 + 重锚定                                      │
│  · 阅读状态机：单一真相（进度/批注/每书设置），snapshot + event log              │
│  · 格式适配器协议：FormatAdapter（creator/flavor 的阅读版）                     │
│  · 任务队列：导入 / 索引 / TTS / OCR，状态即事件                                │
└──────▲──────────────────────▲──────────────────────▲───────────────────────────┘
       │                      │                      │
┌──────┴───────┐   ┌──────────┴─────────┐   ┌────────┴──────────┐
│ interaction  │   │ packages/database  │   │ foliate-js /      │
│ kernel（已有）│   │ Drizzle+SQLite(已有)│   │ pdf.js / marked   │
│ 命令=API 原料 │   │ + FTS5（建议新增）  │   │ （渲染引擎，已有） │
└──────────────┘   └────────────────────┘   └───────────────────┘
       │
┌──────┴──────────────────────────────────────────────────────────┐
│ 对外面（远期，按需）：本地 API（loopback + token）/ CLI / agent 工具 │
│ 同步服务（远期，可选）：op log 中继，E2EE，不做渲染                  │
└──────────────────────────────────────────────────────────────────┘
```

关键取舍（与 Rex 的差异，理由见第五节）：

- **领域核心是进程内模块，不是 daemon。** 阅读必须离线、秒开、翻页零 RPC。
  Tauri 的 Rust 侧继续只做平台能力（fs/window/sql 插件），业务领域留在 TS，
  与现有 `backend/ipc.ts` 薄封装一致。
- **渲染永远在视图本地。** 领域层只存语义（locator、批注锚点、设置意图），
  不存像素布局。`ViewState`/`bookDataStore` 的运行时缓存定位不变。
- **事件先于同步。** 没有事件流就没有可靠的增量同步；顺序不能反。

### 3.2 领域核心的最小接口（示意，非最终 API）

```ts
// 稳定身份：一次分配，永不复用；path 降级为"当前挂载点"属性
type BookId = `book:${string}`; // uuid v7，导入时分配
type AnnotationId = `ann:${string}`;
type SessionId = `sess:${string}`;

// 格式无关 locator： discriminated union，落盘与同步的唯一位置货币
type Locator =
    | { kind: 'epub-cfi'; cfi: string; quote?: TextQuote }
    | { kind: 'pdf-page'; page: number; rect?: [number, number, number, number] }
    | { kind: 'text-offset'; chapter: string; offset: number; quote?: TextQuote }
    | { kind: 'comic-page'; page: number }
    | { kind: 'media-time'; chapter: string; seconds: number };

// W3C Web Annotation 风格的选择器，用于 CFI 失效后的重锚定
type TextQuote = { exact: string; prefix?: string; suffix?: string };

// 领域事件：全量替换语义（学 Rex ports_changed），带单调 seq
type DomainEvent =
    | { type: 'progress_changed'; bookId: BookId; locator: Locator; seq: number }
    | { type: 'annotations_changed'; bookId: BookId; annotations: Annotation[]; seq: number }
    | { type: 'book_imported'; bookId: BookId; seq: number }
    | { type: 'task_state'; taskId: string; state: TaskState; seq: number };
```

---

## 四、分项建议（按优先级）

优先级定义：**P0 = 影响数据正确性/未来迁移成本，应在下一轮 schema 变更前定案**；
P1 = 解锁后续功能的结构件；P2 = 功能成熟后再做。

### 4.1 【P0】稳定身份：UUID 主键 + 内容指纹，消灭双 ID 体系

**问题**：G1。autoincrement + path 唯一 + `parseInt(key.split('-'))` + 死字段 bookHash。

**建议**：

1. `books` 增加 `uuid TEXT NOT NULL UNIQUE`（uuid v7，时间有序，索引友好），
   作为对外唯一身份；`id` 保留为内部 rowid 兼容现有 FK，一个迁移期内双轨。
   所有跨模块引用（事件、API、未来的同步）一律用 uuid。
2. 激活 `bookHash`：导入时算内容指纹（xxhash64/sha256 截断即可，Rust 侧或
   WebCrypto），写入 `books.contentHash`。用途：同书多副本去重、换路径重识别、
   批注跨版本迁移的候选匹配。**先实现写入，再谈消费**——死字段比没有字段更糟。
3. `path` 从 UNIQUE 降为普通索引 + `mounts` 概念（一本书可有多个挂载点/副本），
   `storageType` 的 `'cloud'` 才有落脚点。此项可推迟，但 uuid 先行后它只是加法。
4. `bookKey` 改为 `${bookUuid}:${viewIndex}`，viewIndex 保留（多视图是真实需求），
   但反解不再 `parseInt`；`BookConfigSaveSnapshot` 的双 ID 字段合一。
5. `comments.externalId` 语义收窄为"foliate 引擎内部 ID 缓存"，批注对外身份
   一律用新增 `uuid`；`commentConverter` 不再拿 externalId 当主身份。

**落点**：`packages/database/drizzle/books/schema.ts`（走既有 db:gen 迁移链）、
`readerStore.ts`、`commentConverter.ts`、`BookImportService.ts`。

**验收**：结构测试禁止 `parseInt(.*split('-')` 模式回归；导入同一文件两次
（不同路径）产生两条 book 但同一 contentHash，批注可按 hash 提示合并。

**Rex 参照**：R4。Rex 所有对象 ID "never changes and is never reused"，
label 与 ID 严格分离——本仓库 `title` 可改而身份不动，正是同一原则。

### 4.2 【P0】Locator 统一 + 批注重锚定

**问题**：G2。bare CFI 落盘、无 quote 上下文、md/txt 无进度语义。

**建议**：

1. 定义 §3.2 的 `Locator` union 为**唯一落盘位置货币**，替换
   `ReadingProgress` 的开放索引签名。旧字段保留一个迁移期做读取兼容
   （`currentProgress` 是 JSON 列，迁移成本低），写入一律新形状。
   `percentage/page` 降级为**派生展示值**，不再是真相。
2. 批注 `positionInfo` 升级为 `{ locator, quote: TextQuote }`。
   `selectedText` 已有，补 prefix/suffix（各 ~32 字符）即可，
   在 `useTextSelector` 取选区时顺手采集。
3. 实现重锚定三级 fallback：CFI 精确命中 → quote.exact 全文搜索 →
   prefix/suffix 模糊匹配（编辑距离阈值），全部失败标记
   `orphaned` 而不是静默丢弃，笔记本里给"重新定位"入口。
   这是 W3C Web Annotation 的标准做法，也是 Hypothesis 的核心机制。
4. Markdown/HTML/TXT：`text-offset` locator（章节内字符偏移 + quote），
   进度保存即可解锁——这三个格式的渲染已在 `components/reader/markdown/`
   成熟，缺的只是位置语义，不是渲染能力。
5. `PositionInfo = ReadingProgress` 的别名拆开：批注锚点与阅读进度是
   两种语义（一个是"点"，一个是"当前位置"），共享类型会互相拖累演进。

**落点**：`reader/types.ts`、`schema.ts`、`commentConverter.ts`、
`reader/utils/sel.ts`、`useTextSelector.ts`、新增 `domain/locator/`。

**验收**：换字号/换主题后批注不漂移；人为改动 EPUB 章节内 DOM 后
quote fallback 能重锚定；md 书关闭重开进度恢复。

**Rex 参照**：R3。Rex 终端流的 snapshot 是"权威状态的可移植表示"，
locator+quote 就是阅读位置的同等物：**与渲染参数解耦的语义坐标**。

### 4.3 【P0】单一真相：拆掉进度/批注双写

**问题**：G4。`books.currentProgress` vs `BookConfig.location/progress`；
`comments` 表 vs `config.booknotes`。

**建议**：

1. 进度唯一真相 = `books.currentProgress`（新 Locator 形状）。
   `BookConfig` 删除 `location/progress/booknotes` 三个字段，
   config 只保留"每书设置意图"（readerSettings、searchConfig）。
   `readerStore.setProgress` 只调度一条 save controller。
2. 批注唯一真相 = `comments` 表。`bookDataStore` 的批注缓存改为
   **事件驱动的读模型**（见 4.4），不再由 AnnotationService 手工
   `updateBooknotes` 维护第二份。
3. 把 settings 设计文档的"同一业务字段只能归属一个 store"原则
   显式扩展到 reader 域，并加结构测试：`BookConfig` 类型不再含
   进度/批注字段（类型层面即可固化）。
4. `ViewState.isPrimary` 保留，但语义升级为 Rex 的 **owner**：
   "该书的进度写入权属于哪个视图"。parallelView 组内非 owner 视图
   只跟随不写盘——现在 `setProgress` 里 `if (viewState.isPrimary)`
   的分支已经是这个语义，给它一个正式名字和文档。

**落点**：`readerStore.ts`、`bookDataStore.ts`、`AnnotationService.ts`、
`types.ts`、`parallelViewStore.ts`。

**验收**：grep 全仓无 `config.booknotes` 写入点；关闭书→重开，
进度与批注各只有一条恢复路径。

**Rex 参照**：R1 + owner 模型。Rex 终端"有 owner 时尺寸颜色听 owner 的"，
多客户端 attach 同一 session 而不互相覆盖——阅读的多视图/未来多端同构。

### 4.4 【P1】领域事件系统：snapshot + 增量，全量替换语义

**问题**：G3。旧事件服务已移除，零散 CustomEvent，吞错静默。

**建议**：

1. 新建 `domain/events/`：一个**进程内 typed event bus**（不是全局广播中心，
   遵守 interaction 设计"不引入全局反馈广播中心"的非目标——事件是领域数据流，
   反馈仍归 UI）。事件形状见 §3.2，带单调 `seq`。
2. 每个聚合（book/annotations/tasks）提供 `getSnapshot()`；订阅者先拿 snapshot
   再应用 `seq > snapshot.seq` 的事件。**晚订阅不丢状态**——这是 Rex
   "session list is a snapshot taken after events start" 的原文语义。
3. 列表类事件（annotations_changed）携带**完整列表**，消费方整体替换，
   不做 diff 合并。Rex 文档原话："Every event carries the whole list.
   Replace the list you have with the one in the event."
   单机 SQLite 场景下这几乎零成本，却把未来同步/多窗口的合并难题提前消灭。
4. `AnnotationService` 的吞错改为：失败产出 `task_state`/错误事件 +
   detailed result（复用 interaction 的 `CommandExecutionResult` 语义），
   UI 决定 toast。批注保存失败用户必须可见。
5. 触摸翻页等遗留 CustomEvent（TODO 已列断链）迁移到同一 bus，
   命名走 domain 事件而非 DOM 事件。
6. **不做**：跨进程事件、持久化 event log、CRDT。单机阶段事件是内存态，
   持久化真相仍在 SQLite；event log 是同步阶段（4.8）才引入的东西。

**落点**：新增 `domain/events/`；改造 `AnnotationService`、`readerStore`、
`BookImportService`；`notebookStore` 改为订阅读模型。

**验收**：notebook 打开时先 snapshot 后事件，批注增删改实时一致；
保存失败有 UI 反馈；结构测试禁止 service 层 `console.warn` 后静默 return。

**Rex 参照**：R3 + `block_event` 协议。注意 Rex 把"事件"与"命令结果"分开：
命令结果是 detailed result（已有），事件是状态广播（缺失）——两者不要合并。

### 4.5 【P1】格式适配器协议：把 DocumentLoader 变成 creator 注册表

**问题**：G5。if-else 分发 + epub 语义渗透 BookDoc + as unknown 强转。

**建议**：

1. 定义 `FormatAdapter` 接口（Rex creator/flavor 的阅读版）：

    ```ts
    interface FormatAdapter {
        readonly id: string; // 'epub' | 'pdf' | 'markdown' ...
        readonly flavors: string[]; // 'reflowable' | 'fixed-layout' ...
        detect(file: File): Promise<boolean>; // 魔数/扩展名探测
        open(file: File): Promise<AdapterDoc>; // 引擎文档对象
        capabilities: {
            locatorKinds: Locator['kind'][]; // 自描述：支持哪些位置语义
            supportsSearch: boolean;
            supportsAnnotations: boolean;
            supportsTTS: boolean;
        };
    }
    ```

2. `AdapterDoc` 只保留格式无关成员（metadata/toc/getCover/destroy）；
   `resolveCFI/splitTOCHref` 等 epub 专属能力下沉到 epub adapter 的
   扩展接口，消费方按 `capabilities` 探测而不是强转。
3. `DocumentLoader.open()` 改为遍历注册表 detect；新增格式 = 新增一个
   adapter 文件 + 注册一行，不改核心。djvu/kthoom（TODO 已列）按此接入。
4. **不做运行时第三方插件加载**。interaction 设计明确"不为未知插件系统预留
   额外抽象"，本文遵守：adapter 是**编译期注册表**，第三方插件（WASM/沙箱）
   是 P2 之后的独立立项，届时 manifest/权限模型另写设计文档。
5. `capabilities` 就是未来 `/api/help` 里 block 方法列表的原料——
   自描述从第一天开始，但出口后开。

**落点**：`reader/document.ts` 拆分、`reader/types.ts`、新增 `domain/formats/`。

**验收**：新增一个 mock adapter 不改 DocumentLoader；PDF 路径无
`as unknown as BookDoc`；md adapter 声明 `text-offset` 能力。

**Rex 参照**：R5 + creator/flavor。Rex "no loaded plugin offers flavor %q"
的错误语义说明 flavor 是显式注册的能力声明，不是隐式 if-else。

### 4.6 【P1】全文搜索：SQLite FTS5，搜索与 AI 共用索引

**问题**：当前 `SearchService` 是书内搜索（foliate `view.search`），
无跨书全文检索；`comments` 有 LIKE 查询（`buildSearchCondition`）但无正文索引。

**建议**：

1. `packages/database` 新增 FTS5 虚表（books 正文分章节入索引 + comments），
   导入任务异步填充（依赖 4.4 的 task 事件报告进度）。
   SQLite 已在栈内（tauri-plugin-sql），FTS5 是零新依赖。
2. 中文分词：FTS5 默认 unicode61 对中文按字切分效果差，评估
   simple tokenizer（wangfenjin/simple）或 ICU；**先按字切分上线，
   分词器作为可替换组件**，不要为分词阻塞搜索落地。
3. 书内搜索保持 foliate 引擎（渲染层高亮需要 DOM range），
   跨书搜索走 FTS5——两条路径，一个 `SearchService` 门面。
4. 索引与 AI 检索（4.7）共用：agent 的 `library.search` 就是 FTS5 查询，
   不另建向量库。**先关键词，后语义**；embedding 是 P2 独立立项。

**落点**：`packages/database/drizzle/books/`（新迁移）、
`reader/services/SearchService.ts`、导入任务。

**Rex 参照**：R4 的"可寻址"前提是可检索。Rex 的 `target.resolve/complete`
按 label/ID 模糊定位对象，阅读版即"按内容定位到 chapter+locator"。

### 4.7 【P2】对外 API 面：interaction kernel 的出口，而非新系统

**问题**：G6。TODO "api系统" 未立项；kernel 能力无对外出口。

**建议**（顺序严格）：

1. **先做进程内 API facade**：`domain/api/` 暴露
   `listCommands() / describeCommand(id) / invoke(id, args) / subscribe(events)`，
   底层直接复用 interaction kernel 的注册表与 schema 校验、
   `CommandExecutionResult`。**不新造命令系统**——这是 Rex
   "每个客户端用同一套 API" 的本地版：UI、未来的 CLI、agent 走同一门面。
2. 命令目录自描述：kernel 已有 args schema（zod），导出为 JSON Schema
   即得 `/api/help` 等价物。给每个命令补 `description` 字段
   （contribution 定义处），这是 `/llms.txt` 的原料。
3. **本地 HTTP/WS 出口暂缓**，直到出现真实第二客户端（CLI 或 agent）。
   届时参考 `_cozy-chat/DESIGN.md` 的 axum+WS+broadcast 形态，
   但安全默认值学 Rex：仅 loopback、每次启动随机 token、
   写操作（批注/删书）需显式授权；**绝不默认局域网可发现**
   （Rex 的 `dangerously_allow_anonymous_connections` 是反面教材式警告）。
4. agent 上下文注入：书内 TTS/脚本场景提供 `COZY_BOOK_ID/COZY_LOCATOR`
   等价物（Rex 的 `REX_BLOCK/REX_SESSION`），让外部工具知道"当前在哪"。
5. AI 写操作（加批注、改笔记）一律走 detailed result + 用户审批 UI，
   审计日志落 `reading_sessions` 同级的新表。**读开放、写审批**。

**落点**：新增 `domain/api/`；interaction contribution 补 description；
远期 Rust 侧 axum crate（可复活 `_cozy-chat` 骨架）。

**Rex 参照**：R4 全套。注意 Rex 的 API revision 协商是**多客户端长生命周期**
的产物；Cozy 单机阶段用 `schemaVersion` + 迁移即可，不要提前造翻译层。

### 4.8 【P2】同步：op log + 墓碑，事件先行

**问题**：G7。`lastSyncedAt*` 占位字段无协议。

**建议**（仅在多设备需求真实出现后启动）：

1. 前提检查清单：4.1 稳定 ID ✅、4.2 locator ✅、4.4 事件 ✅、
   软删除墓碑 ✅（已有）。**四项不齐不动工**。
2. 批注/进度同步用 **op log**（add/update/delete 操作流，字段级 LWW），
   不用整本覆盖；`deletedAt` 墓碑已就位。定期 compaction 成 snapshot。
3. 进度分"每设备 lastLocator"与"全局 furthestLocator"，
   不互相覆盖（Rex owner 模型的多端版）。
4. 同步服务只做中继，可选 E2EE；**像素布局、渲染缓存永不同步**。
5. CRDT 仅在出现真实并发编辑冲突后评估；LWW + 冲突展示（两版笔记并存）
   对阅读批注足够。

**Rex 参照**：R1/R3 的远端形态。Rex 用 Tailscale/SSH 做传输，
Cozy 不需要内嵌 VPN——那是终端 daemon 常驻场景的需求，阅读同步是间歇性的。

### 4.9 【P2】TTS / 任务流水线

**问题**：G8。配置类型齐全，无引擎无事件。

**建议**：

1. TTS 引擎走 adapter 协议（4.5 同款）：系统 speechSynthesis 先行，
   自定义引擎（TODO-reader 已列）后接；`capabilities.supportsTTS`
   按格式声明（md/txt/epub 可，扫描版 PDF 不可）。
2. TTS 状态（idle/reading/paused/error）走 4.4 事件，
   UI 反馈与 Rex 的"程序状态→通知/声音"同构。
3. 导入/索引/TTS 统一为 `domain/tasks/` 队列：任务状态即事件，
   失败可见（detailed result），重启可恢复（任务表落 SQLite）。
4. OCR（扫描版 PDF）是独立 P2+ 立项，依赖任务队列与 Rust 侧能力，
   不在本文展开。

---

## 五、明确不做的事（反 Rex 照搬清单）

| 不做                                 | 理由                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------- |
| 常驻权威 server / daemon 化领域层    | 阅读必须离线秒开；Rex 的 server 常驻是因为 shell 进程要活着，书不需要  |
| 翻页/滚动/选择走 RPC                 | 交互延迟是阅读体验底线；Rex 终端渲染也在客户端本地做，输入才走 server  |
| 像素布局进持久化/同步                | 排版依赖屏幕/字体/字号，换设备即失效；只同步语义 locator               |
| 百分比当阅读位置真相                 | 重排格式下不可移植；percentage 只做派生展示                            |
| API revision 翻译层                  | 单机单客户端阶段是纯负债；schemaVersion + 迁移足够                     |
| 运行时第三方插件加载                 | interaction 设计明确非目标；adapter 编译期注册表先行，沙箱插件另立项   |
| 内嵌 Tailscale/VPN 式传输            | 终端远程常驻场景的需求；阅读同步间歇性，普通 HTTPS + E2EE 足够         |
| 本地 API 默认局域网监听              | Rex 把匿名监听做成显式危险选项；Cozy 默认 loopback + token，写操作审批 |
| 自研 EPUB/PDF 渲染器                 | 已正确复用 foliate-js/pdf.js，保持                                     |
| 全局反馈广播中心                     | interaction 设计非目标；领域事件 ≠ UI 反馈，反馈仍归 UI 层             |
| 为同步提前引入 CRDT/event log 持久化 | 单机阶段内存事件 + SQLite 真相足够；同步立项时再引入                   |

---

## 六、路线图与依赖

```text
P0（下一轮 schema 变更前定案，互相独立可并行）
  4.1 稳定身份 ──┐
  4.2 Locator  ──┼──► P1
  4.3 单一真相 ──┘      4.4 领域事件 ──► 4.5 格式适配器 ──► 4.6 FTS5
                              │
                              ▼
                        P2（按需，出现真实需求才启动）
                        4.7 API 面（第二客户端出现时）
                        4.8 同步（多设备需求出现时，前提：4.1+4.2+4.4+墓碑）
                        4.9 TTS/任务（4.4+4.5 就绪后）
```

与在途工作的衔接：

- **settings 主体重构**（`docs/settings-system/progress.md` 阶段 A–G 未开始）：
  本文 P0 不依赖它，可并行；但 4.3 的"单一真相"原则与它的核心原则一同源，
  建议重构验收时把 reader 域的双写检查一并纳入结构测试。
- **TODO "事件系统"**：即本文 4.4，建议按本文的 snapshot+全量替换语义立项，
  而不是恢复旧事件服务。
- **TODO "api系统"**：即本文 4.7，建议先做进程内 facade（成本低、复用 kernel），
  HTTP 出口等第二客户端。
- **多 tab / 多 webview-window**（TODO 已列）：依赖 4.3 的 owner 语义与
  4.4 的事件，先于它们做多窗口会复制当前双写问题。
- **turborepo 改造**（TODO super hard）：与本文正交；若 `domain/` 最终抽成
  `packages/core`，turborepo 的任务图会有真实消费者，两件事可互相成就。

### 每步的验证纪律（沿用仓库既有规范）

- schema 变更：`pnpm db:gen` → `cargo check -p cozy-database` → 迁移测试
  （目前仅 0000 一个版本，**P0 落地时正好首次行使多版本升级路径**，
  务必补"旧库→新库"迁移测试，这是 TODO 已标注的待验证项）。
- 前端：`pnpm check:desktop` + `pnpm test:desktop`；结构边界用
  `remediationStructure.test.ts` 同款结构测试固化（禁止双写、禁止裸 parseInt、
  禁止 service 吞错）。
- 本文建议不改变 AGENTS.md 的任何既有规则；新增模块遵守
  "runes 只进 .svelte/.svelte.ts"、组件 PascalCase、测试 `*.test.ts` 约定。

---

## 七、决策记录（待确认项）

以下取舍本文给了推荐，但属于产品决策，实施前应确认：

| #   | 决策点                            | 本文推荐                            | 备选                                                    |
| --- | --------------------------------- | ----------------------------------- | ------------------------------------------------------- |
| D1  | 书身份：uuid 新增列 vs 直接换主键 | 新增列双轨过渡                      | 直接换主键（迁移成本高，FK 全动）                       |
| D2  | 内容指纹算法                      | xxhash64（快，去重够用）            | sha256（抗碰撞强，可对外引用）                          |
| D3  | md/txt 进度语义                   | 章节内字符偏移 + quote              | 滚动百分比（不可移植，不推荐）                          |
| D4  | 领域核心位置                      | `apps/desktop/src/lib/domain/` 先行 | 直接 `packages/core`（为多端预留，但当前无第二消费者）  |
| D5  | FTS5 中文分词                     | 先 unicode61 按字切分上线           | simple tokenizer（引入 native 依赖，需评估 Tauri 打包） |
| D6  | 批注冲突策略（同步阶段）          | LWW + 冲突两版并存展示              | CRDT（复杂度高，阅读批注并发低）                        |
| D7  | API 出口形态                      | 进程内 facade 先行                  | 直接本地 HTTP（无第二客户端时是负债）                   |

---

## 附录 A：Rex 证据索引（供复核）

本文引用的 Rex 设计均来自以下可复核证据（分析日期 2026-12-05）：

- `rex.exe`：PE32+ GUI，Odin 源码路径（`D:/a/rex-win32/rex-win32/src/*.odin`）、
  libghostty/AtlasEngine/AccessKit/miniaudio 字符串、内嵌 ZIP
  （rex-server.exe + OpenConsole.exe + LICENSE）、
  hello 消息 `{"type":"hello","client":{"kind":"app",...},"api_revision":21}`。
- `rex-server.exe`（`%LOCALAPPDATA%/Superlogical/Rex/bin/`）：Go 1.27.4 buildinfo、
  依赖表（libghostty cgo、go-sqlite3、coder/websocket、gopher-lua、tailscale、
  cobra）、包符号（`internal/session`、`internal/pty`、`blocks/terminal`、
  `internal/blockplugin`、`internal/server/persist`）。
- 内嵌 API 文档（`/llms.txt` 模板）：领域模型四对象、控制/数据端点表、
  snapshot+RESUME 协议、`ports_changed` 全量替换语义、API revision 协商、
  `block_created/closed` 事件形状、危险匿名监听警告原文。
- `default_config.ini`：owner/remote_control、server channel、
  `dangerously_allow_anonymous_connections` 注释。
- 未做函数级反编译（本机无 Ghidra/IDA/Kuna 配置）；输入事件精确编码、
  OpenConsole 调用入口等细节按字符串+文档推断，本文未依赖这些细节。

## 附录 B：本文现状论断的代码出处速查

| 论断                      | 出处                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| autoincrement + path 唯一 | `packages/database/drizzle/books/schema.ts:25-26`                                            |
| ReadingProgress grab-bag  | 同上 `:172-191`                                                                              |
| 批注只存 bare CFI         | `apps/desktop/src/lib/reader/utils/commentConverter.ts:41-43`                                |
| bookHash 无写入点         | 全仓 grep 仅 `types.ts`/`commentConverter.ts`/`notebookStore.ts`/`AnnotationService.ts` 读取 |
| parseInt 反解 bookKey     | `apps/desktop/src/lib/reader/stores/readerStore.ts:662`                                      |
| 进度双写                  | 同上 `:683-700`                                                                              |
| config 内嵌 booknotes     | `apps/desktop/src/lib/reader/types.ts:543`                                                   |
| AnnotationService 吞错    | `apps/desktop/src/lib/reader/services/AnnotationService.ts:53-79,96-102`                     |
| 事件服务已移除            | `TODO.md:135`                                                                                |
| 格式 if-else 分发         | `apps/desktop/src/lib/reader/document.ts:179-243`                                            |
| BookDoc epub 渗透         | `apps/desktop/src/lib/reader/types.ts:107-139`                                               |
| Rust 侧仅 6 个工具命令    | `crates/cozy-reader-tauri/src/lib.rs`                                                        |
| 同步占位字段              | `apps/desktop/src/lib/reader/types.ts:549-551`                                               |
| TTS 仅类型无实现          | 全仓 grep speechSynthesis/edge-tts 无命中                                                    |
| interaction 三层已实施    | `docs/interaction-architecture.md` + `interaction/remediationStructure.test.ts`              |
| settings 重构未开始       | `docs/settings-system/progress.md` 阶段表                                                    |
| 迁移链仅 0000 版本        | `TODO.md:156`                                                                                |
