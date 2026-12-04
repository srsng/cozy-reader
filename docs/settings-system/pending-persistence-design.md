# Pending Persistence 管理系统设计

## 背景

参考需求文档：

```text
D:/projects/rust/cozy-reader/.superpowers/2026-06-29-save-before-close-requirements.md
```

当前应用存在多处防抖或延时保存：

1. `stores/userSettings.ts`：用户设置写入 `settings.json`。
2. `reader/stores/readerSettings.ts`：全局 Reader 设置写入 `reader-settings.json`。
3. `reader/stores/readerStore.ts`：阅读进度、书籍级阅读设置和书籍配置写入数据库。
4. `reader/hooks/useProgressAutoSave*.ts`：额外的阅读进度/书籍配置延时保存。

这些路径都能减少高频写盘，但关闭应用时存在共同风险：最后一次运行时快照已经产生，但防抖 timer 尚未执行，应用就关闭了。

本设计采用方案 2：全局 `PendingPersistenceManager` + 各模块注册 `PendingSaveSource`。关闭流程只依赖统一 flush 结果，具体业务数据仍由各保存源自己保存。

## 选型结论

本轮采用全局 `PendingPersistenceManager` + 各模块注册 `PendingSaveSource`。

核心判断：

1. 关闭流程只应该知道“是否还有 pending 保存”和“统一 flush 是否成功”，不应该知道 settings、reader progress 或 book config 的业务保存细节。
2. 各模块仍然拥有自己的最终快照、保存函数和错误语义；pending manager 只做注册、查询、并发控制和统一 flush。
3. 正常运行时继续使用防抖保存；关闭前 flush 只是把已经产生的最终运行时快照强制落盘。
4. 后续新增保存源时只注册新的 source，不修改 `WindowRuntime` 或关闭主流程。

不采用的方案：

1. 不在关闭流程里逐个调用 `saveUserSettings()`、`saveProgress()`、`saveBookConfig()`。这种方式会让关闭流程持续膨胀，并把业务模块耦合进 runtime 组件。
2. 不把所有保存改成立即保存。需求要求保留防抖和合并写入，只在关闭前补齐 flush 能力。
3. 不引入事务框架、全局事件总线或全量状态管理重写。当前问题只需要“pending source 注册 + close 前统一 flush”。

## 目标

1. 关闭应用前统一发现所有 pending 保存源。
2. 关闭前立即 flush 所有 pending 保存源。
3. flush 全部成功后才允许真正关闭窗口。
4. flush 任一失败时保持应用打开，并报告错误。
5. 保留正常运行时的防抖保存，不改成立即保存。
6. 同一份数据连续修改时只保存最后快照。
7. 多次 close request 不并发启动多轮 flush。
8. 后续新增保存源只需要注册 source，不需要修改关闭主流程。

## 需求验收映射

| 需求                                             | 设计覆盖                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| 用户修改设置后立刻关闭，最后一次修改不丢失       | `settings.user` 作为 `PersistentWritable` source 注册，关闭前由 manager 统一 `flushAll('app-close')`                     |
| 阅读进度变化后立刻关闭，最后一次进度不丢失       | `reader.progress` 使用 keyed `PendingSaveController<number, BookProgress>`，同 bookId 只保留最终快照                     |
| 修改书籍级阅读设置后立刻关闭，最后一次设置不丢失 | `reader.bookConfig` 使用 keyed `PendingSaveController<string, BookConfigSaveSnapshot>`，只保存书籍级 readerSettings 差异 |
| 没有 pending 时关闭行为与现在一致                | manager 对非 pending source 标记 skipped，关闭协调器继续执行原窗口状态保存与 close                                       |
| 关闭前保存失败时应用不静默退出                   | source flush 必须 reject；manager 抛 `PendingFlushError`；关闭协调器保持窗口打开并报告错误                               |
| 多次触发关闭请求不会并发保存                     | manager 复用 in-flight `flushAll()` Promise；关闭协调器复用当前关闭流程                                                  |

## 非目标

1. 不引入事务系统。
2. 不引入全局事件总线。
3. 不重写全量状态管理。
4. 不要求每次修改立即落盘。
5. 不要求重做数据库结构。
6. 不在 pending manager 中固化 settings、reader 或数据库类型。

## 模块位置

pending 能力属于公共持久化工具，放在 `utils/persistence` 下：

```text
apps/desktop/src/lib/utils/persistence/
  types.ts
  persistentWritable.ts
  pendingManager.ts
  pendingSaveController.ts
  adapters/
```

`pendingManager.ts` 只负责注册、查询和统一 flush。`pendingSaveController.ts` 负责可复用的“防抖最终快照保存”逻辑，供阅读进度、书籍级配置等 keyed 保存源使用。

## 核心类型

```ts
export type PendingFlushReason = 'app-close' | 'manual' | 'refresh' | 'debounce';

export type PendingFlushContext = {
    reason: PendingFlushReason;
};

export type PendingSaveSource = {
    id: string;
    label?: string;
    hasPending(): boolean;
    flush(context: PendingFlushContext): Promise<void>;
};

export type PendingFlushReport = {
    reason: PendingFlushReason;
    passes: number;
    flushed: string[];
    skipped: string[];
    failed: Array<{
        id: string;
        error: unknown;
    }>;
};
```

约束：

1. `id` 必须稳定且唯一，例如 `settings.user`、`reader.progress`。
2. `hasPending()` 只表达当前是否有未保存快照或进行中的保存。
3. `flush()` 必须保存该 source 的最终运行时快照。
4. `flush()` 失败必须 reject，不能吞错后假装成功。
5. source 可以内部保留防抖 timer，但关闭前 flush 必须取消 timer 并立即保存。

## PendingPersistenceManager

职责：

1. `register(source)`：注册保存源，返回 unregister/disposable。
2. `hasPending()`：任一 source pending 时返回 true。
3. `getPendingSources()`：返回当前 pending source 的只读列表，便于调试和错误提示。
4. `flushAll(reason)`：统一 flush 所有 pending source。
5. 防并发：同一时间只有一轮 `flushAll`；重复调用复用同一个 Promise。

建议 API：

```ts
export function createPendingPersistenceManager(
    options?: PendingPersistenceManagerOptions
): PendingPersistenceManager;

export type PendingPersistenceManagerOptions = {
    maxFlushPasses?: number;
};

export type PendingPersistenceManager = {
    register(source: PendingSaveSource): () => void;
    hasPending(): boolean;
    getPendingSources(): PendingSaveSource[];
    flushAll(reason: PendingFlushReason): Promise<PendingFlushReport>;
};
```

flush 规则：

1. 进入 flush 时读取当前 source 列表。
2. 对 `hasPending() === false` 的 source 记录为 skipped。
3. 对 pending source 执行 `flush({ reason })`。
4. 尽量 flush 所有 pending source，而不是首个失败后中断。
5. 如果失败列表非空，`flushAll()` reject 一个包含 report 的错误。
6. 如果一轮 flush 后仍有 source pending，`flushAll()` 必须继续执行下一轮，直到没有 pending 或出现失败。
7. report 的 `passes` 记录本次 flush 执行了几轮。
8. `maxFlushPasses` 默认值为 5；超过上限仍有 pending 时，`flushAll()` reject，避免关闭流程无限等待。
9. report 中的 `flushed` 和 `skipped` 都是 source id 去重后的集合；如果某个 source 后续被 flush，则不再算 skipped。

并发和注册规则：

1. 重复注册同一个 `id` 必须直接失败，避免关闭流程中同一份数据被两个 source 竞争保存。
2. `flushAll()` 进行中收到新的 `flushAll()` 调用时，直接复用第一轮调用创建的 Promise；`reason` 以第一轮为准。
3. 每一轮 flush 开始时读取当前已注册 source 快照。已 unregister 的 source 不参与下一轮。
4. source 在 unregister 前已经进入本轮 flush 的，manager 不尝试取消该 source 的 in-flight 保存。

## PendingSaveController

`PendingSaveController` 是给业务 source 使用的最终快照防抖工具。它不是 manager，也不直接参与关闭流程；它暴露 `hasPending()` 和 `flush()`，可包装成 `PendingSaveSource`。

建议 API：

```ts
export function createPendingSaveController<TKey, TValue>(
    options: PendingSaveControllerOptions<TKey, TValue>
): PendingSaveController<TKey, TValue>;

export type PendingSaveControllerOptions<TKey, TValue> = {
    debounceMs: number;
    save(key: TKey, value: TValue, context: PendingFlushContext): Promise<void>;
    onSaveError?: (error: unknown, key: TKey) => void;
};

export type PendingSaveController<TKey, TValue> = {
    schedule(key: TKey, value: TValue): void;
    hasPending(): boolean;
    flush(context: PendingFlushContext): Promise<void>;
    cancel(key: TKey): void;
    cancelAll(): void;
};
```

行为：

1. `schedule(key, value)` 只保留同一个 key 的最后快照。
2. 不同 key 独立 pending，例如多本书的进度都要保存。
3. 正常运行时按 `debounceMs` 保存。
4. `flush()` 取消所有 pending timer，立即保存所有最新快照。
5. 保存失败时保留对应 key 的 pending 快照，便于重试。
6. 保存过程中同一个 key 又 schedule 新值时，当前保存结束后该 key 仍保持 pending，并重新排队或等待下一次 flush。
7. `hasPending()` 必须把 in-flight 保存也视为 pending，关闭前 flush 需要等待正在落盘的保存完成。
8. 防抖后台保存失败必须调用 `onSaveError`，并保留对应 key 的 pending 快照。
9. 取消单个 key 使用 `cancel(key)`；取消全部必须显式调用 `cancelAll()`，避免误传空 key 时清空所有 pending。

这满足“最终快照”语义，不维护历史操作队列。

正常防抖 timer 触发保存时，controller 传入 `{ reason: 'debounce' }`。关闭、手动保存或刷新触发的 flush 使用调用方传入的 reason。

## 与 PersistentWritable 的关系

`PersistentWritable` 已有 `isDirty()` 和 `flush()`，可以直接注册为 source：

```ts
export function registerPersistentWritable<T>(
    manager: PendingPersistenceManager,
    options: {
        id: string;
        label?: string;
        store: PersistentWritable<T>;
    }
): () => void {
    return manager.register({
        id: options.id,
        label: options.label,
        hasPending: () => options.store.isDirty(),
        flush: () => options.store.flush()
    });
}
```

规则：

1. settings 不知道关闭流程，只暴露 pending source 能力。
2. manager 不知道 settings 类型。
3. 恢复阶段不 dirty，因此启动后不会因为注册 source 而触发保存。

## 保存源接入

### 用户设置

目标 source：

```text
id: settings.user
```

接入方式：

1. `loadUserSettings()` 使用 `createPersistentWritable<UserSettings>()`。
2. 创建后注册 `settings.user` source。
3. 原 `saveUserSettingsManually()` 语义改为调用 store `flush()`。
4. 原 `forceSaveUserSettings()` 语义保留为保存当前运行时快照。

### 全局 Reader 设置

目标 source：

```text
id: reader.settings
```

接入方式：

1. `loadReaderSettings()` 使用 `createPersistentWritable<ReaderSettings>()`。
2. 创建后注册 `reader.settings` source。
3. 修复现有 `saveReaderSettingsManually()` 未 await `forceSaveReaderSettings()` 的问题。

### 阅读进度

目标 source：

```text
id: reader.progress
```

接入方式：

1. `readerStore` 内部创建 keyed `PendingSaveController<number, BookProgress>`。
2. `setProgress()` 只负责更新运行时状态和 bookDataStore 快照，然后 schedule 最新进度。
3. controller 的 `save(bookId, progress)` 负责调用 `BookService.update(bookId, { currentProgress, lastReadAt })`。
4. 同一本书连续滚动只保存最后一次进度。
5. 多本书同时打开时按 bookId 分别 flush。

### 书籍级阅读设置和书籍配置

目标 source：

```text
id: reader.bookConfig
```

接入方式：

1. `readerStore` 或 `bookDataStore` 内部创建 keyed `PendingSaveController<string, BookConfigSaveSnapshot>`。
2. `BookConfigSaveSnapshot` 必须保存明确的数据库落盘意图，而不只是内存里的 `BookConfig`：
    - `bookId`
    - 最新 `BookConfig`
    - 可选 `readerSettingsPatch`
3. `setReaderSettings()`、`saveBookReaderSetting()` 修改书籍级 reader settings 时 schedule 最新 book config。
4. controller 的 `save(bookId, snapshot)` 只负责调用 `BookService.update(bookId, { readerSettings })`。
5. 同一本书只保存最新配置快照，避免旧 timer 覆盖新值。
6. 阅读进度由 `reader.progress` source 独占写入 `currentProgress` 和 `lastReadAt`；`reader.bookConfig` 不能再写 `currentProgress`，避免关闭前并行 flush 时用简化进度覆盖完整进度。

注意：

1. 当前 `readerStore` 里单个 `settingsSaveTimer` 会让不同书籍的配置保存互相覆盖，keyed controller 必须修复这个问题。
2. 现有 catch 后只 `console.error` 的保存路径需要改成 reject，source flush 失败必须能传回 manager。
3. `BookService.update()` 返回 `DatabaseResult`，source 必须检查 `success`，不能把 `{ success: false }` 当成保存成功。

## 关闭流程

关闭协调器放在 `WindowRuntime.svelte`，因为它已经监听窗口 close request。

目标流程：

```text
close-requested
  -> preventDefault()
  -> 如果 allowClose 为 true，直接返回并允许关闭
  -> 如果 closeFlushPromise 存在，复用当前关闭流程
  -> pendingManager.flushAll('app-close')
  -> saveWindowState()
  -> allowClose = true
  -> appWindow.close()
```

失败流程：

```text
pendingManager.flushAll('app-close') reject
  -> allowClose 保持 false
  -> 应用保持打开
  -> 记录错误
  -> 通过 toast/dialog 报告关闭前保存失败
```

约束：

1. 实现前必须确认 Tauri close requested API 是否提供 `preventDefault()`；如果当前 `listen('close-requested')` 不能阻止关闭，应切换到官方 `onCloseRequested` 或等价 API。
2. `allowClose` 只用于 flush 成功后的第二次 close。
3. 多次 close request 不能启动多轮 flush。
4. `window.close` command 不再直接假设可以关闭，它触发同一套窗口关闭流程。
5. `pendingManager.flushAll('app-close')` 返回后必须再次满足 `pendingManager.hasPending() === false`，否则不能继续 close。

为便于测试，关闭流程应抽成不依赖 Svelte 组件生命周期的协调函数：

```ts
export async function runCloseWithPendingFlush(deps: {
    pendingManager: PendingPersistenceManager;
    saveWindowState(): Promise<void>;
    closeWindow(): Promise<void>;
    reportError(error: unknown): void;
}): Promise<void>;
```

`WindowRuntime.svelte` 只负责监听 Tauri 事件、调用 `preventDefault()`、维护 `allowClose` 和调用该协调函数。

## Composition Root

根 layout 是 manager 的创建和注入位置：

```text
routes/+layout.ts
  load userSettings
  load readerSettings
  create pendingPersistenceManager

routes/+layout.svelte
  provide(PENDING_PERSISTENCE_MANAGER, pendingPersistenceManager)
  provide(USER_SETTINGS, userSettings)
  provide(READER_SETTINGS, readerSettings)
  <WindowRuntime />
```

可选方式：

1. 在 `+layout.ts` 创建 manager 并传入 loader。
2. 或在 `+layout.svelte` 创建 manager 并传给各注册函数。

推荐在 `+layout.svelte` 创建和 provide manager，因为注册 source 依赖前端运行时对象，不需要进入 SvelteKit load 返回数据。

## 错误处理

`flushAll()` 失败时抛出 `PendingFlushError`：

```ts
export class PendingFlushError extends Error {
    readonly report: PendingFlushReport;
}
```

UI 策略：

1. 第一阶段可以 `console.error` + toast。
2. 后续可以加 dialog 展示失败 source label。
3. 失败后窗口保持打开，用户可再次尝试关闭。

错误不应被 source 静默吞掉。source 可以记录日志，但最终必须让 `flush()` reject。

## 测试策略

### PendingPersistenceManager

1. 注册 source 后 `hasPending()` 能反映 pending 状态。
2. `flushAll()` 只 flush pending source。
3. 多个 source 全部成功时返回 flushed report。
4. 一个 source 失败时仍尝试 flush 其他 source，并 reject `PendingFlushError`。
5. 并发调用 `flushAll()` 只执行一轮 source flush。
6. unregister 后 source 不再参与 flush。

### PendingSaveController

1. 同 key 连续 schedule，只保存最后快照。
2. 不同 key 的快照都会被保存。
3. 防抖期间调用 `flush()` 会立即保存并取消 timer。
4. 保存失败后对应 key 仍 pending。
5. 保存过程中 schedule 新值，不会被旧保存覆盖。

### PersistentWritable source

1. dirty store 执行 flush。
2. 非 dirty store 被 skipped。
3. flush 失败向 manager 传播。

### WindowRuntime

1. close request 有 pending 时先 flush，再 save window state，再 close。
2. flush 失败时不 close。
3. 没有 pending 时关闭行为与当前一致。
4. 重复 close request 不并发 flush。

### 覆盖需求验收

1. 用户修改设置后立刻关闭，最后设置会保存。
2. 阅读进度变化后立刻关闭，最后进度会保存。
3. 书籍级阅读设置变化后立刻关闭，最后配置会保存。
4. 没有 pending 时关闭流程不额外保存业务数据。
5. 保存失败时应用不静默退出。
6. 多次 close request 只触发一轮统一 flush。

## 分阶段实施

### 阶段 A：公共 pending 能力

1. 实现 `pendingManager.ts`。
2. 实现 `pendingSaveController.ts`。
3. 实现 `registerPersistentWritable()`。
4. 补齐单元测试。

### 阶段 B：settings 类 store 接入

1. `UserSettings` 接入 `createPersistentWritable()`。
2. `ReaderSettings` 接入 `createPersistentWritable()`。
3. 注册 `settings.user` 和 `reader.settings` source。
4. 保持现有手动保存 API 兼容。

### 阶段 C：reader 保存源接入

1. 阅读进度接入 keyed controller。
2. 书籍级阅读设置/书籍配置接入 keyed controller。
3. 清理 `readerStore` 和 `useProgressAutoSave*.ts` 中重复 timer。

### 阶段 D：关闭流程接入

1. `WindowRuntime` 注入 manager。
2. close request 阻止默认关闭。
3. flush 成功后保存窗口状态并关闭。
4. flush 失败时保持打开并提示。

### 阶段 E：验收

1. 跑 persistence 单元测试。
2. 跑 settings/reader 相关测试。
3. 覆盖 close request 关键路径。
4. 记录 `pnpm check:desktop` 的既有失败或修复状态。

## 设计不变量

1. pending manager 是公共能力，不 import 业务类型。
2. 业务 source 自己知道如何保存最终快照。
3. manager 不维护历史操作队列。
4. 防抖保存仍存在，关闭前 flush 是兜底收口。
5. close 成功依赖统一 flush 成功。
6. flush 失败不能静默关闭。
