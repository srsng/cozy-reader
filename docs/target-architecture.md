# Cozy Reader 目标应用架构 —— 多端与服务端书库

## 文档定位

本文是 `docs/architecture-guidance.md` 的**续篇与具体化**，不是替代：

- guidance 回答"领域层缺什么"（身份 / Locator / 单一真相 / 事件 / 适配器 / FTS5），
  其 P0–P2 建议与"明确不做"清单**全部继续有效**，本文不重复论证，只引用。
- 本文回答"应用整体长什么样"：部署形态、客户端/服务端边界、领域端口契约、
  Rust 领域核心的宿主策略、web 端策略、同步模型，以及**分阶段迁移路线**。
- 触发本文的新事实：项目明确了两个终极目标——**可选 web 端**、**服务端让多端
  共享一个书库**；同时确认**没有摆脱 webview 的需求**，foliate-js 继续作为
  渲染引擎留在每个客户端本地。
- **流式读书不是需求**（明确排除）。web 端整文件下载后本地打开，不设计
  HTTP Range 流式阅读；Range 仅是未来可能的性能优化，不进架构。

写作日期：2026-12-05。对应仓库状态：`0eb8fb9`。
现状论断均附代码出处；接口均为**示意，非最终 API**；决策记录见 §12。

与既有文档的关系：

| 文档                                        | 职责                       | 与本文关系                                          |
| ------------------------------------------- | -------------------------- | --------------------------------------------------- |
| `interaction-architecture.md`               | 交互三层（已实施）         | 本文遵守其 Reader 边界；kernel 留在客户端 UI 层     |
| `architecture-guidance.md`                  | 领域层缺口与 P0–P2（前瞻） | 本文是其部署形态具体化；D4/4.7 被本文演进（见 §12） |
| `settings-system/design.md` + `progress.md` | settings 重构（在途）      | 本文 SettingsPort 与其对齐，不重新设计 settings     |
| `crates/_cozy-chat/DESIGN.md`               | axum+WS+broadcast 骨架     | 服务端 crate 复用其形态，不复用其 Matrix 业务       |

---

## 一、需求与边界

### 1.1 确认的需求

| #   | 需求                  | 含义                                                                           |
| --- | --------------------- | ------------------------------------------------------------------------------ |
| R1  | 可选 web 端           | 同一 Svelte 前端能在浏览器运行，访问服务端书库；web 是可选部署，不是桌面端重写 |
| R2  | 服务端共享书库        | 多客户端（桌面×N、web×N）共享同一书库：书文件、进度、批注、索引                |
| R3  | Rust 承担图书服务后端 | 领域与数据逻辑收敛到 Rust 核心，桌面进程内与服务端独立进程**同一份实现**       |
| R4  | 桌面离线优先          | 无服务端时桌面端完整可用（现状保持）；阅读秒开、翻页零 RPC                     |

### 1.2 确认的非需求（明确排除）

| 排除项                               | 理由                                                                                                                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 摆脱 webview / 替换渲染引擎          | foliate 的排版本质是浏览器引擎（CSS 多列 + `getClientRects`）；Servo 的 fragmentation RFC（servo/servo#22397）2019 年开至今 open，Blitz 自述 no-JS。换引擎 = 降级 + 重写 fork 的 31 个渲染层 commit |
| 流式读书（HTTP Range）               | 用户明确排除。web 端整文件 fetch → `File` → foliate，与桌面现有路径同构                                                                                                                             |
| web 端离线（PWA/IndexedDB 全量缓存） | web 端定义为服务端书库的在线视图；离线是桌面端的职责                                                                                                                                                |
| WASM 领域核心进浏览器                | web 端永远有服务端，不需要进程内核心；WASM 仅在"离线 web"成为真需求时另立项                                                                                                                         |
| 多用户 / 权限 / 认证体系             | 首期单用户多设备，但**预留 owner 维度**（§6.7）；权限/共享/账号系统独立立项（D11）。留维度不留功能                                                                                                  |
| 像素布局 / 渲染缓存同步              | guidance §五继续有效：排版依赖屏幕/字体/字号，换设备即失效                                                                                                                                          |
| 大爆炸式重写                         | 迁移一律 strangler（逐端口替换），见 §10                                                                                                                                                            |

### 1.3 关键不变量（全文遵守）

1. **渲染永远在视图本地。** foliate + webview 是每个客户端的渲染适配器；
   服务端与领域核心永不接触像素布局。
2. **核心不把 CFI 当 DOM。** Rust 核心将 `epub-cfi` 视为**不透明字符串 +
   TextQuote**，只做存储/排序/比较；CFI↔DOM 换算与重锚定永远在客户端
   （webview 有 DOM）。这是引入 Rust 后端后正确性的单点保障。
3. **翻页/滚动/选择零 RPC。** 交互延迟是阅读体验底线；领域调用是粗粒度
   命令（导入、提交进度、批注 CRUD），不是逐页请求。
4. **一份领域核心，两种宿主。** 桌面 = Tauri 进程内；服务端 = axum 独立进程。
   同一 crate、同一 schema、同一事件形状。
5. **一个端口契约，多份实现。** 本地适配器（Rust 核心）与远程适配器（服务端
   HTTP）实现同一 TS 端口接口；**同一套契约测试跑两份实现**（§5.4）。

---

## 二、部署形态

```text
形态 A：桌面单机（现状，离线优先）
  ┌─────────────────────────────────────────┐
  │ Tauri 桌面                               │
  │  Svelte UI + interaction kernel          │
  │  foliate-js（webview 内渲染）             │
  │  领域端口 → 本地适配器 → Rust 核心(进程内) │
  │  本地 SQLite + 本地书文件                 │
  └─────────────────────────────────────────┘

形态 B：桌面 + 服务端（共享书库 / 同步）
  ┌──────────────┐        HTTPS + WS        ┌──────────────────┐
  │ 桌面(形态 A)  │ ◄──────────────────────► │ cozy-server       │
  │ 本地核心仍权威 │   op log 同步 / 文件传输   │ axum + Rust 核心  │
  │ 离线可用      │                          │ cloud 书副本+FTS5 │
  └──────────────┘                          │ 同步中继          │
                                            └────────▲─────────┘
形态 C：web + 服务端（可选）                          │
  ┌──────────────┐        HTTPS + WS                 │
  │ 浏览器        │ ◄─────────────────────────────────┘
  │ 同一 Svelte SPA│   整文件下载书 → foliate 本地渲染
  │ foliate-js    │   在线-only，服务端即真相
  │ 端口 → 远程适配器│
  └──────────────┘
```

**真相模型（D12）：**

| 数据              | 桌面（A/B）                                                                              | web（C）                                    | 服务端                                    |
| ----------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------- |
| 书文件            | **本地 fs 永远权威**；按书 `uploadPolicy`（local / cloud）可选上传副本，上传后本地仍保留 | 不持久持有；仅可见 cloud 书，按需整文件下载 | 已上传书的副本（磁盘，D16）；非强制主副本 |
| 进度/批注         | 本地 SQLite 权威；B 下 op log 最终一致                                                   | 服务端即真相（仅 cloud 书）                 | 共享书库权威 + 同步中继（仅 cloud 书）    |
| 每书设置          | 本地 DB（`books.readerSettings`）                                                        | 服务端                                      | 同步                                      |
| 全局应用设置      | 本地 store（tauri-plugin-store）                                                         | localStorage / 服务端用户偏好               | 可选同步                                  |
| 像素布局/视图缓存 | 仅本地内存                                                                               | 仅本地内存                                  | **永不存储**                              |

B 与 C 可共存：同一服务端，多桌面 + 多 web。桌面离线时本地核心照常工作，
重连后 op log 追平（§9）。

**书可选上云、本地优先（D12）：** 每本书有 `uploadPolicy`（`local` | `cloud`，
默认 `local`）。`local` 书仅存本地、不同步、web 不可见；`cloud` 书上传副本到
服务端、参与同步、web 可下载。**上传是可选动作，不改变本地权威**——云端是
副本/共享通道，不是把书"搬走"。`storageType` 既有 `'cloud'` 枚举（`schema.ts:7`）
由此获得真实语义。web 端书库 = 服务端已上传书的集合（local 书对 web 不可见，
这是产品定义）。

---

## 三、目标架构总图

```text
┌─────────────────────── 客户端（桌面 / web 共用）───────────────────────┐
│ UI 层：Svelte 5 组件 / 路由 / 书架 / 阅读器 / 笔记本 / 设置              │
│ interaction 层：kernel / contributions / workbench（已实施，保持）      │
│   · UI 命令、keybinding、context key、detailed result —— 客户端本地    │
│   · 不跨进程；不是领域 API（见 §11 对 guidance 4.7 的演进）             │
├──────────────────────────────────────────────────────────────────────┤
│ 领域端口层（新增，本文主线）apps/desktop/src/lib/domain/ports/          │
│   LibraryPort / ProgressPort / AnnotationPort / SearchPort /           │
│   SettingsPort / TaskPort / EventStream / FileSource                   │
│   · 纯 TS 接口 + DTO（ts-rs 可生成），无 Tauri/HTTP 依赖                │
│   · UI 与 reader 服务只消费端口，不直连 plugin-sql / invoke / fetch     │
├───────────────▲──────────────────────────▲───────────────────────────┤
│ 本地适配器     │                          │ 远程适配器                 │
│ (桌面)        │                          │ (web / 桌面连服务端)       │
│ Tauri command │                          │ HTTP + WS                  │
│ → Rust 核心   │                          │ → cozy-server              │
├───────────────┴──────────┐   ┌───────────┴───────────────────────────┤
│ 渲染适配器（每客户端本地） │   │ 服务端 cozy-server（axum）             │
│ foliate-js + webview      │   │  同一 Rust 核心（独立进程宿主）         │
│ · CFI↔DOM / 重锚定        │   │  HTTP API + WS 事件 + 静态 SPA 托管    │
│ · 书内搜索（DOM range）    │   │  书库文件服务（整文件 GET/PUT）         │
│ · 分页 / overlayer / TTS  │   │  同步中继（op log）+ FTS5 跨书搜索      │
└──────────────────────────┘   └───────────────────────────────────────┘
                ┌──────────────────────────────────────┐
                │ crates/cozy-core（Rust 领域核心）      │
                │  身份 / Locator 存储 / 进度·批注状态机 │
                │  op log / 任务队列 / FTS5 / 格式解析   │
                │  SQLite（Drizzle schema，共享迁移）    │
                │  宿主无关：不依赖 tauri / axum         │
                └──────────────────────────────────────┘
```

分层纪律：

- **UI/interaction → 端口 → 适配器 → 核心/服务端**。禁止跨层直连。
- 渲染适配器与领域端口**正交**：foliate 只通过 reader 服务消费端口产出的
  语义数据（locator、批注锚点、设置意图），不反向写业务状态。
- `cozy-core` 是宿主无关 crate：Tauri 宿主（`cozy-reader-tauri`）与 axum 宿主
  （`cozy-server`）各自只做传输/事件桥接，不含领域逻辑。

---

## 四、现状事实（本文设计的出发点）

| 事实                                                                                | 出处                                                                          | 对设计的影响                                              |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------- |
| Rust 侧仅 646 行、6 个 Tauri 命令（fs/sql 注册/devtools），无领域逻辑               | `crates/cozy-reader-tauri/src/lib.rs:34-41`                                   | 核心从零建，无历史包袱；平台命令保留                      |
| 持久层 5434 行 TS，直依赖 `@tauri-apps/plugin-sql`                                  | `packages/database/src/core/database/manager.ts:1`、`execution/executor.ts:6` | web 端不可用此路径；须被端口隔离，最终退役                |
| `readerStore` 1000 行串 view 事件→BookService→SQL，双写                             | `readerStore.ts:132,240,257`；`bookDataStore.ts:202`                          | guidance P0 4.3 先行；端口化后单一真相                    |
| `books.id` autoincrement + `path` unique；`storageType` 已含 `'cloud'` 但身份撑不起 | `schema.ts:25-26,7`                                                           | guidance P0 4.1 UUID 先行；cloud 枚举待服务端落地才有意义 |
| `bookHash` 死字段（仅 TS 类型，无计算点）                                           | `types.ts:440,535`                                                            | 导入时激活为 contentHash（Rust 侧计算，D2）               |
| 批注只存 bare CFI，`externalId` 兜底身份                                            | `commentConverter.ts:21,40-41`                                                | guidance P0 4.2 Locator+TextQuote 先行                    |
| `ReadingProgress` 开放索引签名 grab-bag                                             | `schema.ts:172-190`                                                           | 收敛为 Locator discriminated union                        |
| 17 个文件直 import `@tauri-apps/`（含组件/运行时/设置）                             | grep 统计（§13 附录）                                                         | web 适配工作量清单；结构测试冻结新增                      |
| `backend/backendService.svelte.ts` 是 62B 空类；`ipc.ts` 仅 invoke 薄封装           | 文件实测                                                                      | 端口层是新建，不是改造既有抽象                            |
| 前端已是 adapter-static SPA（`fallback: index.html`）                               | `apps/desktop/svelte.config.js`                                               | **web 构建产物已存在**，缺的是运行时适配而非构建改造      |
| 持久化已有 adapter 抽象（LazyStore）                                                | `utils/persistence/adapters/lazyStore.ts`                                     | web 设置存储 = 新增一个 adapter，自然扩展                 |
| foliate fork ahead 31 / behind 15，改动集中在 paginator/pdf/tts/overlayer           | GitHub compare API（2026-12-05）                                              | 渲染层投入留在客户端；核心不碰渲染                        |
| `cozy-database-codegen` 已从 Drizzle SQL 生成 Rust 迁移注册                         | `crates/cozy-database/src/db/books.rs`                                        | schema 单一真相可留在 Drizzle，Rust 共享迁移（D9）        |
| `_cozy-chat/DESIGN.md`：axum+WS+broadcast、独立进程                                 | 该文档                                                                        | 服务端 crate 形态参照                                     |
| CI 已有 web job + rust job                                                          | `TODO.md:158`                                                                 | 契约测试/迁移测试挂入既有流水线                           |

---

## 五、领域端口契约

### 5.1 端口清单（示意）

```ts
// apps/desktop/src/lib/domain/ports/ —— 纯接口 + DTO，无运行时依赖
// DTO 形状与 Rust 核心类型一一对应（ts-rs 生成，阶段 2 起）

interface LibraryPort {
    importBook(source: FileSource, meta?: ImportMeta): Promise<BookId>;
    listBooks(query?: BookQuery): Promise<Book[]>;
    getBook(id: BookId): Promise<Book | null>;
    updateBook(id: BookId, patch: BookPatch): Promise<void>;
    removeBook(id: BookId): Promise<void>; // 软删除墓碑（deletedAt 已有）
    resolveFile(id: BookId): Promise<FileSource>; // 本地路径 or 服务端 URL
}

interface ProgressPort {
    getProgress(id: BookId): Promise<ProgressState>;
    // 提交即事件：核心落盘 + 发 progress_changed（带 seq）
    commitProgress(id: BookId, locator: Locator, device: DeviceId): Promise<void>;
}

interface AnnotationPort {
    snapshot(id: BookId): Promise<AnnotationSnapshot>; // { seq, annotations[] }
    applyOp(id: BookId, op: AnnotationOp): Promise<AnnotationSnapshot>; // 全量替换返回
}

interface SearchPort {
    searchLibrary(query: SearchQuery): Promise<SearchHit[]>; // FTS5 跨书
    // 书内搜索不在此端口——留在 foliate（DOM range 高亮）
}

interface SettingsPort {
    getBookSettings(id: BookId): Promise<ReaderSettings>;
    setBookSettings(id: BookId, patch: SettingsPatch): Promise<void>;
    // 全局应用设置走 utils/persistence adapter，不在此端口（与 settings 重构对齐）
}

interface TaskPort {
    submit(task: TaskSpec): Promise<TaskId>; // 导入/索引/TTS
    snapshot(): Promise<TaskSnapshot>;
}

interface EventStream {
    snapshot(aggregate: AggregateId): Promise<{ seq: number; state: unknown }>;
    subscribe(aggregate: AggregateId, fromSeq: number): AsyncIterable<DomainEvent>;
}
```

### 5.2 FileSource：桌面/web 同构的关键

```ts
type FileSource =
    | { kind: 'local-path'; path: string } // 桌面：convertFileSrc → fetch → File
    | { kind: 'url'; url: string } // web/桌面连服务端：整文件 GET → File
    | { kind: 'file'; file: File }; // 拖拽/选择器：两宿主通用
```

`DocumentService.loadBookContent` 按 kind 分发，**三条路径最终都汇入现有
`new DocumentLoader(file).open()`**（`DocumentService.ts:48-49`）。web 端只是
把 `convertFileSrc(book.path)` 换成服务端 URL，其余代码不动。这是 R1 成本
最低的实现路径，也是"流式非需求"的直接体现：整文件 fetch，无 Range。

### 5.3 Locator 与事件（沿用 guidance，补充核心侧约束）

- `Locator` discriminated union + `TextQuote`（guidance §3.2）是落盘与同步的
  唯一位置货币。`epub-cfi` 是其中一种 kind。
- **核心侧约束（不变量 2）**：Rust 核心对 `epub-cfi` 只做不透明存储、
  字符串比较、按 quote 候选匹配；**不解析 CFI 路径、不接触 DOM**。
  CFI 的生成/解析/重锚定全部在客户端 foliate 侧。`text-offset` 等纯文本
  locator 核心可计算（无 DOM 依赖）。
- `DomainEvent`：snapshot + 单调 seq + 列表全量替换（guidance 4.4 语义不变）。
  新增 `DeviceId`（每安装一个 uuid，本地存储）用于 per-device lastLocator（§9）。
- 事件传输三态（§11）：进程内 TS bus（阶段 1 过渡）→ Tauri channel（桌面，
  阶段 2）→ WS（web/服务端，阶段 3）。**事件形状全程不变**。

### 5.4 契约测试：一份套件，两份实现

端口可互换的保障不是文档，是测试：

- `packages/` 或 `tests/` 下建**端口契约测试套件**（Vitest），只依赖端口接口。
- 同一套件分别跑：本地适配器（桌面，Rust 核心）与远程适配器（对测试服务端）。
- 断言：CRUD 语义、事件 seq 单调、snapshot-then-events 不丢状态、全量替换、
  墓碑、Locator 往返、错误形状（detailed result）。
- 阶段 1 先对 TS 本地适配器跑通；阶段 2 每切换一个端口到 Rust，同套件必须绿；
  阶段 3 服务端适配器接入同套件。**任何一份实现偏离契约即红**。

---

## 六、Rust 领域核心

### 6.1 crate 布局

```text
crates/
  cozy-core/          新增：宿主无关领域核心
    src/
      identity.rs     UUID v7 / contentHash / DeviceId / OwnerId（多用户留缝，§6.7）
      locator.rs      Locator 存储·比较·quote 候选匹配（不解析 CFI DOM）
      progress.rs     进度状态机（per-device last / global furthest）
      annotation.rs   批注 CRUD + op log
      events.rs       DomainEvent / seq / snapshot
      tasks.rs        导入·索引·TTS 任务队列（状态即事件）
      search.rs       FTS5 跨书索引
      storage.rs      SQLite 访问（迁移来自 cozy-database）
      formats/        格式解析（推迟，要用再说；现状 foliate JS 解析，§6.5）
  cozy-server/        新增：axum 宿主（§7）
  cozy-reader-tauri/  现有：桌面宿主，注册核心命令/事件桥
  cozy-database/      现有：Drizzle→Rust 迁移注册（保留，D9）
  cozy-database-codegen/ 现有：保留
  _cozy-chat/         现有骨架：形态参照，不复活 Matrix 业务
```

### 6.2 宿主策略

- **桌面**：`cozy-reader-tauri` 把核心暴露为粗粒度 Tauri command + event channel。
  本地适配器（TS）调 command；核心事件经 channel 推给 webview。
  `tauri-plugin-sql` 在端口逐个切换后退役（webview 不再直开 SQLite）。
- **服务端**：`cozy-server` 把同一核心暴露为 HTTP + WS（§7）。
- 核心 crate **不依赖 tauri / axum**；宿主只做传输桥接。这保证"一份实现两种
  宿主"不是口号，而是编译期事实。

### 6.3 schema 所有权（D9）

- **Drizzle 继续是 schema 单一真相**。P0 变更走既有 `pnpm db:gen` 链。
- Rust 核心通过 `cozy-database` 共享同一批迁移 SQL（`include_str!` 机制已存在，
  `books.rs` 即产物）。服务端二进制同样依赖 `cozy-database` 跑迁移。
- TS 类型：端口 DTO 由 `ts-rs` 从 Rust 类型生成（workspace 已有 ts-rs 10.1）。
  表行类型在 TS 数据库层退役前仍由 Drizzle 提供；退役后 schema SQL 文件可
  移入 crate、Drizzle 降级为纯迁移生成器或移除——**届时再决策，不提前反转**。
- 理由：避免双 schema 源漂移；复用既有 codegen 与 CI；P0 不被 Rust 进度阻塞。

### 6.4 SQLite 驱动（D15，已定）

- **定 `sqlx` 0.8**（sqlite feature）。它**已在依赖树**：`tauri-plugin-sql`
  2.3.0 依赖 sqlx 0.8.6（`Cargo.lock` 实测，含 sqlx-sqlite + libsqlite3-sys
  0.30.1）；rusqlite 不存在。选 sqlx 零新增驱动，且与 plugin-sql 同版本线。
- `cozy-core` 直接依赖 sqlx（`default-features = false, features =
["sqlite", "runtime-tokio", "migrate"]`），按需收窄 feature，不继承
  plugin-sql 带入的 mysql/postgres。offline mode（`sqlx-data.json`）编译期
  检查查询；FTS5 / WAL 支持。
- 桌面 `tauri-plugin-sql` 退役（§6.6）后，sqlx 由核心直接持有，版本线连续，
  无驱动切换成本。tokio/axum 与 sqlx async 自然契合。
- 不再需要驱动 spike（原开放项关闭）。

### 6.5 格式解析：推迟，要用再说（用户定案）

- **现状保持**：导入解析继续走 foliate JS（`DocumentLoader`），核心只存结果。
  格式解析 crate（`ebook-rs` / `rbook` 等）**不预选型、不 spike、不进路线图**，
  等真实需求（如服务端无 webview 环境下需独立解析）出现时再评估。生态快照
  见 §13 仅作备忘。
- 这意味着阶段 2 的核心**不含 formats/ 解析接管**；导入管线的解析仍在客户端
  foliate 侧，核心通过端口接收已解析的元数据/章节信息。服务端导入（web 上传）
  的解析方案届时随格式解析需求一并定（可能客户端解析后上传元数据，或服务端
  引入解析 crate——现在不预设）。
- 若未来评估：验收标准是 **manifest 等价**（与 foliate 输出逐字段 diff，真实
  书库语料），不是"能打开"；MOBI/KF8 边界最深，最后切。未编译验证任何候选。

### 6.6 strangler 迁移纪律

- TS 数据库层（5434 行）**冻结新功能**，只做 P0 必需变更。
- 核心逐服务实现端口：books → progress → annotations → search → tasks。
- 每实现一个，本地适配器切换该端口，契约测试必须绿，旧 TS 路径标记退役。
- 全部切换后：移除 `tauri-plugin-sql` 桌面依赖，TS 数据库层退出运行时
  （schema/迁移源保留）。**任何时刻桌面端可回退到上一个已绿端口组合**。

### 6.7 多用户留缝（D11）：单用户实现，owner 维度预留

目标：**现在不处理身份/权限/认证模型，但让未来加多用户是"加法"而非"重写"。**
原则是预留*维度*，不预留*功能*——owner 是一个贯穿数据模型的标识字段，
不是现在就要实现的共享/权限系统。

**预留的（低成本，阶段 0/2 落地）：**

1. **OwnerId 标识**：`identity.rs` 定义 `OwnerId`（uuid）。单用户阶段全系统
   只有一个 `LOCAL_OWNER` 常量（每安装一个，与 DeviceId 区分：owner 是数据
   归属，device 是同步来源）。所有聚合根（book / annotation / progress /
   settings）带 `owner_id` 列，默认 `LOCAL_OWNER`。
2. **存储路径含 owner 段**：服务端书文件路径 `{storage_root}/{owner_id}/
{content_hash}`，SQLite 查询一律带 `owner_id` 谓词（单用户阶段恒等于
   LOCAL_OWNER，但索引/查询形状已按多 owner 设计）。未来加用户 = 新增 owner
   值 + 路径段，不改表结构、不改查询形状。
3. **op log 带 owner**：`sync_ops` 含 `owner_id`，同步按 owner 分区。
   多用户时各 owner 独立 op log 流，互不干扰。
4. **端口签名不暴露 owner**：单用户阶段端口方法**不带** owner 参数（由适配器
   注入 LOCAL_OWNER），避免现在就把 owner 渗进每个调用点。未来多用户时
   适配器从认证上下文取 owner 注入——**端口接口不变，只换注入来源**。

**明确不做的（避免过度设计）：**

- **不把单值改数组**。`book.author` 该是字符串就是字符串；"未来可能多值"
  不是现在改 `string[]` 的理由——那是 YAGNI，且数组化会污染所有消费点。
  真正需要预留的是*归属维度*（owner），不是*每个字段的基数*。字段基数
  按当前语义定，未来真要改走正常迁移。
- **不建权限/角色/共享模型**：ACL、share token、协作冲突——多用户立项时
  再设计，现在一行不写。
- **不建认证/账号系统**：单用户阶段服务端 token 即"那个 owner"的凭证
  （§7.2）；账号/注册/登录流多用户时再加。
- **不做 owner 切换 UI**：现在没有"切换用户"概念，LOCAL_OWNER 是隐式常量。

**为什么这样够：** 多用户最难的不是"加个用户表"，而是*数据归属维度事后
补*——届时每张表、每条查询、每个文件路径、每条同步流都要回填 owner，
是侵入式重写。现在把 owner 作为*贯穿维度*埋进数据模型（列 + 路径段 +
查询谓词 + op log 分区），未来加用户只是"多几个 owner 值 + 认证上下文"，
数据层零迁移。这正是"不想过于单用户思路"的精确落点：**留维度，不留功能。**

---

## 七、服务端 cozy-server

### 7.1 形态

- axum + tokio，独立二进制（参照 `_cozy-chat/DESIGN.md` 形态，不复活其业务）。
- 单进程三职责：
    1. **HTTP API**：领域端口的远程暴露（与 Tauri command 同语义）。
    2. **WS 事件**：`DomainEvent` broadcast（tokio broadcast，同形状）。
    3. **静态 SPA 托管**：`pnpm build` 产物（adapter-static）由同一二进制伺服
       （tower-http ServeDir / rust-embed）。**一个二进制 = API + web UI**，
       部署最简。
- 书文件服务：整文件 `GET /books/:id/file`、`PUT`（**可选**上传，D12）。
  磁盘存储先行（D16），对象存储适配器后补。contentHash 去重。
  仅 `uploadPolicy = cloud` 的书上传；local 书永不出本地。

### 7.2 安全默认值（学 guidance/Rex 教训）

- 默认仅 loopback 监听；非 loopback 必须显式配置 + TLS。
- 认证：桌面 bearer token（每服务端实例签发，单用户阶段即 LOCAL_OWNER 的
  凭证）；web session cookie。**绝不默认匿名局域网可发现**。
- 写操作（导入/删书/批注）一律认证；读开放范围可配。
- 单用户多设备 + owner 维度预留（D11/§6.7）；账号/权限/共享独立立项。
- E2EE 可选后补（guidance 4.8）；首期 HTTPS + token 足够。

### 7.3 同步中继

- 服务端持有 op log 权威 seq（跨设备全序），桌面本地 seq 重连后追平。
- 只做中继与合并（LWW + 墓碑），**不做渲染、不存像素**。
- 冲突展示：两版笔记并存（guidance D6），不静默覆盖。

---

## 八、Web 客户端

### 8.1 已具备的

- adapter-static SPA 构建产物已存在（`svelte.config.js`），`pnpm build` 即得。
- foliate-js 原生浏览器运行，渲染层零改动。
- `DocumentLoader` 接受 `File`，web 整文件 fetch 后直接复用（§5.2）。

### 8.2 需适配的（17 个 `@tauri-apps/` 直依赖文件，按类别）

| 类别            | 现状出处                                                 | web 等价                                               |
| --------------- | -------------------------------------------------------- | ------------------------------------------------------ |
| SQL             | `packages/database` manager/executor                     | 远程适配器 → 服务端 API（TS 数据库层不进 web 运行时）  |
| fs / 文件信息   | `apis/fs.ts`、`DocumentService.ts`                       | FileSource url kind → 服务端整文件 GET                 |
| invoke/event    | `backend/ipc.ts`                                         | 远程适配器 HTTP + WS                                   |
| clipboard       | `backend/clipboard.ts`                                   | `navigator.clipboard`                                  |
| platform/os     | `apis/platform.ts`、`platform/types.ts`                  | `navigator.userAgent` 等浏览器 API                     |
| window/运行时   | `WindowRuntime.svelte.ts` 等                             | 浏览器 window（能力子集，缺失能力降级）                |
| dialog/文件选择 | `file-drop.svelte`、background images                    | HTML input / drag-drop（File kind 已通用）             |
| store/持久化    | `persistence/adapters/lazyStore.ts`、`settings/Theme.ts` | 新增 localStorage adapter（既有 adapter 抽象自然扩展） |
| 媒体/图片       | `typography/image.svelte`、`media.svelte`                | 标准 URL（服务端 or data URL）                         |

纪律：web 等价实现**只进适配器层**；结构测试禁止组件/服务新增
`@tauri-apps/` 直 import（既有 17 处随端口化逐步收口）。

### 8.3 web 端边界

- 在线-only：无服务端则 web 端无书库（明确产品定义，非缺陷）。
- 不做 PWA 离线、不做 IndexedDB 全量缓存、不做 WASM 核心（§1.2）。
- 书内搜索/批注/分页与桌面完全一致（同一 foliate、同一 reader 服务）。
- 跨书搜索走服务端 FTS5（SearchPort 远程适配器）。
- 多 tab：依赖单一真相 + 事件（guidance 已注）；WS 天然多订阅者，
  SharedWorker 去重后补，非首期。

---

## 九、同步模型（阶段 3，沿用 guidance 4.8）

前提检查清单（**不齐不动工**）：

- [ ] 稳定 UUID 身份（guidance 4.1）
- [ ] 统一 Locator + TextQuote（guidance 4.2）
- [ ] 领域事件 snapshot + seq（guidance 4.4）
- [ ] 软删除墓碑（已有 `deletedAt`）
- [ ] DeviceId（本文新增，每安装 uuid）

协议：

- **op log**（add/update/delete，字段级 LWW），不整本覆盖；定期 compaction
  成 snapshot。表 `sync_ops`（seq, owner_id, device, aggregate, op, payload, ts），
  按 owner 分区（§6.7）。
- 进度分 **per-device lastLocator** 与 **global furthestLocator**，不互相覆盖。
- 批注冲突：LWW + 两版并存展示（D6）。CRDT 仅在真实并发编辑冲突后评估。
- 书文件：**按书 `uploadPolicy` 可选上传**（contentHash 去重）；按需整文件
  下载。**不流式**。local 书不参与同步、web 不可见（D12）。
- 同步范围：**仅 cloud 书**的元数据、进度、批注、每书设置、tags/rating/notes。
  local 书的一切仅本地。
- **永不同步**：像素布局、渲染缓存、视图状态、本地窗口状态。
- 传输：HTTPS + WS + token；E2EE 可选后补。不内嵌 VPN/Tailscale（guidance §五）。

---

## 十、迁移路线

```text
阶段 0（P0，TS，guidance 4.1–4.3）—— 一切的前置
  UUID 身份 + contentHash 激活 / Locator+TextQuote+重锚定 / 拆双写
  owner_id 列（默认 LOCAL_OWNER）+ uploadPolicy 列（默认 local）随本轮 schema 一并加（D11/D12）
  schema 变更走 db:gen；首次行使多版本迁移路径（旧库→新库测试）
  退出：结构测试禁 parseInt 反解 / 禁双写；批注带 quote；进度单一真相
        │
阶段 1（端口，TS）—— 边界立起来，语言仍是 TS
  domain/ports/ 接口 + DTO；本地适配器包裹既有服务；远程适配器 stub
  FileSource 三 kind；EventStream 进程内 bus（guidance 4.4）
  契约测试套件对本地适配器绿；web 构建 smoke（SPA 加载，无 Tauri 优雅降级）
  结构测试冻结新增 @tauri-apps 直 import
  退出：UI/reader 服务只消费端口；契约测试绿；web 产物可加载
        │
阶段 2（Rust 核心，strangler）—— 逐端口替换，可回退
  cozy-core crate；sqlx 0.8（已在依赖树，D15 已定，无 spike）
  查询/路径/op log 一律带 owner_id 谓词（§6.7，单用户恒等 LOCAL_OWNER）
  books → progress → annotations → search(FTS5) → tasks 逐端口实现
  每切换一个：契约测试绿 + 桌面回归；TS 数据库层冻结→退役
  导入解析仍走 foliate JS（格式解析 crate 推迟，§6.5）；核心只存解析结果
  退出：桌面本地适配器全量走 Rust 核心；plugin-sql 移除；契约测试绿
        │
阶段 3（服务端 + web）—— 多端共享书库落地
  cozy-server（axum）：HTTP API + WS + 静态 SPA + 文件服务 + 认证
  远程适配器对测试服务端跑同一契约套件
  web 适配器完成（§8.2）；桌面同步客户端（op log + DeviceId）
  退出：形态 B/C 可用；多设备进度/批注最终一致；web 整文件读书端到端绿
        │
阶段 4（可选扩展，各自独立立项）
  第二渲染适配器（电纸书/原生，非替换主路径）/ TTS 管线 / agent API /
  E2EE / 多用户 / 对象存储 / 离线 web（若成为真需求）
```

依赖与并行：

- 阶段 0 → 1 → 2 → 3 严格串行（每阶段是下一阶段的前置）。
- **settings 主体重构**（在途，阶段 A–G 未开始）与阶段 0/1 并行；
  SettingsPort 与其 commandPort 设计对齐，不重复造持久化。
- **格式解析 crate 推迟**（§6.5，要用再说）：阶段 2 导入解析仍走 foliate JS，
  核心只存结果；不预选型、不 spike。
- **多窗口/多 tab**（TODO）依赖阶段 1 单一真相 + 事件，先于它们做多窗口
  会复制双写问题（guidance 已注）。
- turborepo 改造（TODO）与本文正交；`domain/ports` 若抽成 `packages/core`，
  turborepo 任务图有真实消费者。

每阶段验证纪律（沿用 AGENTS.md 与 guidance §六）：

- schema：`pnpm db:gen` → `cargo check -p cozy-database` → 迁移测试（旧→新）。
- 前端：`pnpm check:desktop` + `pnpm test:desktop`；结构测试
  （`remediationStructure.test.ts` 同款）固化边界。
- Rust：`cargo check` / `cargo test`；核心 crate 宿主无关性用编译依赖检查
  （禁 tauri/axum 出现在 cozy-core 依赖树）。
- 契约测试：一份套件两份实现，CI web job + rust job 各跑一遍。
- 服务端：集成测试对测试实例跑契约套件 + 同步追平测试。

---

## 十一、事件与 API 面的演进（对 guidance 的修订）

### 11.1 事件：一个形状，三种传输

guidance 4.4 的 snapshot + seq + 全量替换语义**不变**。传输随宿主演进：

| 阶段 | 桌面                                | web          | 形状                    |
| ---- | ----------------------------------- | ------------ | ----------------------- |
| 1    | 进程内 TS bus                       | —（stub）    | DomainEvent（TS 定义）  |
| 2    | Tauri event channel（核心→webview） | —            | 同形状（ts-rs 生成 TS） |
| 3    | channel + 同步 op log               | WS broadcast | 同形状                  |

晚订阅不丢状态（snapshot-then-events）全程保持。服务端 WS 用 tokio broadcast
（`_cozy-chat` 形态），多订阅者天然支持。

### 11.2 API 面：领域端口即跨客户端 API（修订 guidance 4.7 / D7）

guidance 4.7 建议"进程内 facade 复用 interaction kernel 注册表"，其前提是
领域层在 TS、第二客户端未出现。**本文两个前提都变了**：

- 第二客户端（web）已是声明目标 → HTTP API 正当，不再是"负债"。
- 领域核心在 Rust → 领域操作的自然注册表是**核心端口**，不是 TS kernel。

修订后的边界：

- **interaction kernel 留在客户端 UI 层**：keybinding、context key、UI 命令、
  detailed result。不跨进程，不是领域 API。遵守 `interaction-architecture.md`
  Reader 边界（reader 命令走 WORKBENCH facade）。
- **领域端口（Rust 核心）是跨客户端 API**：桌面 Tauri command 与服务端 HTTP
  暴露同一组操作。自描述（`/api/help` 等价物）由端口 DTO schema 导出
  （ts-rs 类型 + JSON Schema），不依赖 kernel 注册表。
- guidance 4.7 的安全默认值（loopback/token/写审批/读开放）**全部保留**，
  落点从"未来 Rust axum crate"变为阶段 3 的 cozy-server。
- agent 上下文注入（`COZY_BOOK_ID/COZY_LOCATOR`）与 AI 写审批留阶段 4。

这不是推翻 guidance，是其前提变化后的自然演进；决策记录见 D13。

---

## 十二、决策记录

继承 guidance D1–D7（继续有效）。本文新增/修订：

| #   | 决策点              | 本文推荐                                                                                                                                                                      | 备选 / 说明                                                                         |
| --- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| D8  | 领域核心语言与宿主  | Rust crate，两种宿主（Tauri 进程内 / axum 服务端）；TS 领域模块是过渡非终态                                                                                                   | 修订 guidance D4（TS domain 先行）：第二客户端已声明，Rust 单实现避免双语言双份逻辑 |
| D9  | schema 所有权       | Drizzle 继续单一真相；Rust 共享迁移；DTO 走 ts-rs                                                                                                                             | 反转（Rust 拥有 schema）留到 TS 层退役后再决策，避免双源漂移                        |
| D10 | web 端模型          | 在线-only，服务端背书，整文件下载                                                                                                                                             | 排除流式 / PWA 离线 / WASM 核心（用户明确）                                         |
| D11 | 用户范围            | **单用户多设备实现，但预留 OwnerId 缝**（§6.7）：聚合根带 `owner_id`（默认 local owner）、存储路径含 owner 段、op log 带 owner；**不**把单值改数组、**不**现在建权限/认证模型 | 多用户/权限/共享独立立项；留缝使未来加 owner 维度是加法非重写                       |
| D12 | 真相模型            | **本地优先 + 书可选上云**：每书 `uploadPolicy`（local/cloud，默认 local）；本地 fs 永远权威，云端是可选副本/共享通道；web 仅见 cloud 书                                       | 服务端权威（桌面纯缓存）违背 R4；强制全量上云违背"可选"，均不取                     |
| D13 | 跨客户端 API 注册表 | 领域端口（Rust 核心）；interaction kernel 留 UI 本地                                                                                                                          | 修订 guidance 4.7/D7：前提（TS 领域、无第二客户端）已变                             |
| D14 | 事件传输            | 一个 DomainEvent 形状；TS bus→Tauri channel→WS                                                                                                                                | 形状全程不变，传输随宿主演进                                                        |
| D15 | SQLite 驱动         | **sqlx 0.8（已定）**：已随 tauri-plugin-sql 在 Cargo.lock（0.8.6），零新增驱动                                                                                                | rusqlite 不在依赖树，不取；原 spike 关闭                                            |
| D16 | 服务端书文件存储    | 本地磁盘先行                                                                                                                                                                  | 对象存储适配器后补（S3/R2/GCS），接口先抽象                                         |
| D18 | TTS 朗读            | **已规划不设排期**（§十二·补）；立项时倾向系统 speechSynthesis 先行、引擎走 adapter                                                                                           | 云端/本地神经引擎后评估；现状零引擎零 UI                                            |
| D19 | 桌面端口偏好        | 默认 auto（核心可用即切）；可锁 core/ts 作逃生阀（localStorage cozy-reader:port-preference）                                                                                  | 锁 core 不可用时抛错不静默降级                                                      |
| D17 | 认证                | 桌面 bearer token / web session cookie；loopback 默认；非 loopback 强制 TLS                                                                                                   | 匿名局域网监听明确禁止（Rex 反面教材）                                              |

---

## 十二·补、TTS 朗读规划（已规划，**不设排期**）

用户定案：TTS 先不做，规划留档，不排期、不占阶段。以下为将来立项时的技术底稿。

### 现状盘点（代码事实）

| 已有                                                                                | 缺失                                          |
| ----------------------------------------------------------------------------------- | --------------------------------------------- |
| `TTSConfig` 类型完整（ttsRate/ttsVoice/ttsLocation/showTTSBar/ttsHighlightOptions） | **无任何 TTS UI 组件**                        |
| `ViewState.ttsEnabled` 状态位、`readerStore.setTTSEnabled`                          | **无引擎调用**：`speechSynthesis` 全仓零引用  |
| foliate `view.initTTS(granularity, highlight)` / `startMediaOverlay()` 接口         | 无任务队列接入（TTS 应为 `tasks.kind='tts'`） |
| foliate `tts.js`：分句、SSML 产出、`ssml:ph`/`ssml:alphabet` 支持                   | `tts.js` **只产 SSML 不发声**，需外接引擎     |

关键事实：foliate 的 TTS 模块是**文本准备层**（按 blockTags 分段、标注语言/读音、
产出 SSML 文档），发声与播放控制完全在库外。所以"接 TTS"= 接一个语音引擎 +
播放状态机 + 跟随高亮，不是打开一个开关。

### 引擎选型（立项时再定）

| 方案                                 | 优点                                             | 代价                                                         |
| ------------------------------------ | ------------------------------------------------ | ------------------------------------------------------------ |
| 浏览器 `speechSynthesis`             | 零依赖、离线可用、桌面 webview 与 web 端同一 API | 音色依系统、中文效果参差、无 SSML 支持（需降级为纯文本分句） |
| 云端 TTS（如 Azure/Google/国内厂商） | 音色好、支持 SSML（可直接喂 foliate 产出）       | 要网要钱、隐私（书内容外发）、需 token 管理                  |
| 本地神经 TTS（如 Piper/onnx）        | 离线 + 音色可控                                  | 模型体积、Rust 侧推理集成、跨平台打包                        |

**倾向**：先 `speechSynthesis` 打通链路（零依赖、两宿主同构），音色不满意再换引擎；
引擎走 adapter 协议（与格式适配器同款），换引擎不改消费方。

### 落点（立项时）

1. `domain/tts/`：引擎 adapter 接口（`speak(text, opts)` / `pause` / `resume` / `stop` /
   `voices()`），系统引擎先行。
2. TTS 状态机（idle/reading/paused/error）走领域事件（§11.1 同形状），
   UI 反馈归 UI 层，不引入全局广播中心。
3. 播放位置 = `Locator`（epub-cfi），与阅读进度**分离存储**：TTS 位置不应覆盖
   用户手动阅读位置（`device_progress` 已按设备分离，可复用）。
4. 跟随高亮：foliate `initTTS` 的 highlight 回调 → overlayer 绘制，
   与批注 overlayer 共存但不同 key 前缀。
5. 长任务走 `tasks.kind='tts'`（§4.9 队列已就绪），失败可见。
6. `capabilities.supportsTTS` 按格式声明：md/txt/epub 可，扫描版 PDF 不可。

### 明确不做

- 不做 TTS 音频缓存/预生成（体积与版权风险，按需实时合成）
- 不做云端引擎的账号体系（单用户阶段 token 直配）
- 不为 TTS 引入常驻后台进程（桌面离线秒开原则不变）

---

## 十三、附录

### A. 代码事实速查（本文引用）

| 论断                              | 出处                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| Rust 侧 6 命令、无领域逻辑        | `crates/cozy-reader-tauri/src/lib.rs:34-41`                                        |
| 持久层直依赖 plugin-sql           | `packages/database/src/core/database/manager.ts:1`、`core/execution/executor.ts:6` |
| 进度双写                          | `readerStore.ts:132,240,257`；`bookDataStore.ts:202`                               |
| parseInt 反解 bookId              | `readerStore.ts:662`                                                               |
| books autoincrement + path unique | `packages/database/drizzle/books/schema.ts:25-26`                                  |
| storageType 含 cloud              | `schema.ts:7`                                                                      |
| bookHash 死字段                   | `apps/desktop/src/lib/reader/types.ts:440,535`                                     |
| 批注 externalId 兜底 / bare CFI   | `commentConverter.ts:21,40-41`                                                     |
| ReadingProgress grab-bag          | `schema.ts:172-190`                                                                |
| backendService 空类 / ipc 薄封装  | `backend/backendService.svelte.ts`（62B）、`backend/ipc.ts`                        |
| adapter-static SPA                | `apps/desktop/svelte.config.js`                                                    |
| 持久化 adapter 抽象               | `utils/persistence/adapters/lazyStore.ts`                                          |
| Drizzle→Rust 迁移 codegen         | `crates/cozy-database/src/db/books.rs`                                             |
| axum+WS+broadcast 骨架            | `crates/_cozy-chat/DESIGN.md`                                                      |
| CI web/rust job                   | `TODO.md:158`                                                                      |
| 结构测试范式                      | `apps/desktop/src/lib/interaction/remediationStructure.test.ts`                    |
| 17 个 @tauri-apps 直依赖文件      | grep `@tauri-apps/`（排除 test），清单见 §8.2 类别                                 |

### B. 生态核实快照（2026-12-05，crates.io / GitHub API）

| 项目            | 版本   | 许可       | 状态                                                                | 用途                                                                                  |
| --------------- | ------ | ---------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| ebook-rs        | 0.21.0 | MIT        | 2026-08-05 创建，4 个月 21 个 minor，19 stars，MSRV 1.88            | 格式解析候选（EPUB/MOBI/AZW3/KFX/FB2/CBZ/PDF）；**未编译验证**，README 功能矩阵为自述 |
| rbook           | 0.7.13 | Apache-2.0 | 9.4 万下载，2026-11-13 更新                                         | EPUB 解析候选（更稳，不含 MOBI/FB2/CBZ）                                              |
| epub            | 2.1.6  | GPL-3.0    | 2026-11-01 更新                                                     | 备选（API 偏旧，整文件读入）；与本仓库 GPL-3.0 兼容                                   |
| mobi            | 0.8.0  | MIT        | 2022-12 后未更新，18 open issues                                    | 不推荐（KF8 覆盖不足）                                                                |
| fb2             | 0.4.4  | —          | 2023-10 后未更新                                                    | 不推荐                                                                                |
| epubcfi         | —      | —          | crates.io 无此 crate                                                | CFI 纯算法若需 Rust 侧自写（核心不解析 DOM，仅不透明存储，见不变量 2）                |
| Servo           | —      | —          | fragmentation RFC #22397 自 2019 open；2026-11 仍在修 multicol 相关 | 原生渲染路线不成熟的证据（§1.2）                                                      |
| Blitz           | —      | —          | README 自述 no-JS，无 JS 绑定                                       | foliate（纯 JS）无法运行其上（§1.2）                                                  |
| foliate-js fork | —      | MIT        | srsng/foliate-js ahead 31 / behind 15，改动集中渲染层               | 渲染投入留客户端；核心不碰渲染                                                        |

### C. 与 guidance 的对照

| guidance 项       | 本文处理                                                                      |
| ----------------- | ----------------------------------------------------------------------------- |
| P0 4.1–4.3        | 阶段 0，原样继承，是一切前置                                                  |
| P1 4.4 事件       | 阶段 1 立 bus；§11.1 演进传输                                                 |
| P1 4.5 格式适配器 | 客户端 FormatAdapter 不变；核心侧 formats/ 解析接管**推迟**（§6.5），两者正交 |
| P1 4.6 FTS5       | 阶段 2 进核心 search.rs；桌面/服务端共享                                      |
| P2 4.7 API 面     | §11.2 修订：端口即 API，kernel 留 UI                                          |
| P2 4.8 同步       | 阶段 3，§9 具体化（+DeviceId）                                                |
| P2 4.9 TTS/任务   | 阶段 2 tasks.rs + 阶段 4 TTS 管线                                             |
| §五 不做清单      | 全部继承；§1.2 追加本文排除项                                                 |
| D1–D7             | 继承；D4/D7 被 D8/D13 修订（前提变化）                                        |

---

_本文是目标架构设计，不是实施计划。每阶段启动前应以当时代码事实复核 §四，
并按 §十 验证纪律执行。接口示意非最终 API；D15 已定（sqlx 0.8，已在依赖树），
格式解析 crate 推迟、要用再说（§6.5）。_
