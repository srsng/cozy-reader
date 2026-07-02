# Persistence 工具

`$lib/utils/persistence` 是公共持久化能力模块，不属于 settings 子系统。settings、reader、workspace 或后续其他模块都可以复用它。

## 模块边界

职责：

1. 定义通用 `PersistenceAdapter<T>`。
2. 提供 `createPersistentWritable()`，把 Svelte writable 与恢复、dirty、防抖保存和手动 flush 组合起来。
3. 提供具体存储介质 adapter，例如 Tauri `LazyStore` adapter。

禁止：

1. import settings、reader 等业务类型。
2. 固化文件名、store key 或业务迁移规则。
3. 在运行期反向读取持久化数据。恢复只发生在创建 store 时，之后由运行时状态单向写回。

本模块不从 `$lib/utils` 主 barrel 导出。调用方应使用 `$lib/utils/persistence` 子路径，避免普通工具入口隐式拉入持久化依赖。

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

## 文件结构

```text
persistence/
  types.ts                # 公共 adapter 与 store 类型
  persistentWritable.ts   # writable + 恢复/dirty/防抖/flush
  adapters/
    lazyStore.ts          # Tauri LazyStore adapter
```

## 验证

```bash
pnpm --filter @cozy-reader/desktop exec vitest run src/lib/utils/persistence
```
