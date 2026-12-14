# Persistence 工具

`$lib/utils/persistence` 是公共持久化能力模块，不属于 settings 子系统。settings、reader、workspace 或后续其他模块都可以复用它。

业务模块提供文件名、存储键和迁移规则，持久化工具只在创建 store 时恢复数据。通过 `$lib/utils/persistence` 子路径导入，避免普通工具入口加载持久化依赖。

## 生命周期

`createPersistentWritable()` 的行为：

1. 先调用 `adapter.load()`。
2. 如果返回 `undefined`，使用 `defaults`。
3. 如果存在持久化值，先交给 `migrate()`，否则按目标类型使用。
4. 对恢复值执行 `normalize()`。
5. 创建运行时 writable。恢复阶段不会标记 dirty，也不会自动保存。
6. 只有显式 `set()` / `update()` 会标记 dirty 并按 `debounceMs` 排队保存。
7. `flush()` 只保存 dirty 变更，并取消已排队的防抖保存。
8. `forceSave()` 无论是否 dirty，都会保存当前运行时快照。

防抖后台保存失败时会调用 `onSaveError`，并保留 dirty 状态。手动 `flush()` 和 `forceSave()` 的错误会直接 reject 给调用方。

## 使用示例

```ts
import {
    createPersistentWritable,
    createLazyStorePersistenceAdapter
} from '$lib/utils/persistence';

type ReaderPrefs = {
    zoom: number;
};

const adapter = createLazyStorePersistenceAdapter<ReaderPrefs>({
    fileName: 'reader.json',
    key: 'reader-prefs'
});

export const readerPrefs = await createPersistentWritable<ReaderPrefs>({
    adapter,
    defaults: { zoom: 1 },
    normalize(value) {
        return {
            zoom: Math.min(Math.max(value.zoom, 0.5), 3)
        };
    },
    debounceMs: 1000
});
```

## 关闭前保存

[根布局](../../../routes/+layout.svelte) 创建一个 [PendingPersistenceManager](pendingManager.ts)，按唯一 ID 注册保存源，卸载时调用注册返回的清理函数。

- 用户设置和阅读器设置通过 [registerPersistentWritable()](pendingSources.ts) 复用 store 的 `isDirty()` 和 `flush()`。
- 阅读进度和书籍配置由 [readerStore](../../reader/stores/readerStore.ts) 分别注册。[PendingSaveController](pendingSaveController.ts) 按键保留最新快照，同一键串行写入，保存失败保留待写状态。

[窗口关闭流程](../../components/runtime/windowCloseCoordinator.ts) 调用 `flushAll('app-close')`。并发调用共享同一个 Promise。每轮并行保存所有待写源，期间有新变更就继续下一轮，默认最多五轮。任何源保存失败或超过轮数仍有待写数据时，管理器抛出 `PendingFlushError`，可通过 `report` 查看结果。

关闭流程再次检查 `hasPending()`，确认没有待写数据才保存窗口状态并关闭窗口。发生异常时调用 `reportError()`。
