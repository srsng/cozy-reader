import type { Writable } from 'svelte/store';

/**
 * 把具体存储介质适配成持久化能力。
 *
 * adapter 只负责读写原始数据位置，不负责默认值、迁移、运行时 dirty
 * 判断或防抖策略。`load()` 返回 `undefined` 表示没有可恢复值。
 */
export type PersistenceAdapter<T> = {
    load(): Promise<unknown | undefined>;
    save(value: T): Promise<void>;
    /** 将底层存储显式刷到稳定介质，例如 LazyStore.save()。 */
    flush?(): Promise<void>;
};

/**
 * 带持久化钩子的 Svelte writable。
 *
 * 它首先仍是运行时 store；`flush()`、`forceSave()` 和 `isDirty()` 只是
 * 给需要保存当前状态的装配层使用。
 */
export type PersistentWritable<T> = Writable<T> & {
    /** 只在存在 dirty 变更时立即保存，并取消已排队的防抖保存。 */
    flush(): Promise<void>;
    /** 即使当前不 dirty，也把运行时快照写入 adapter。 */
    forceSave(): Promise<void>;
    /** 当前运行时值是否有尚未成功写入 adapter 的显式变更。 */
    isDirty(): boolean;
};

/**
 * 创建持久化 writable 的通用配置。
 *
 * consumer 负责提供领域迁移和规范化逻辑；本工具不 import 业务类型，
 * 也不固化文件名、key 或持久化格式。
 */
export type PersistentWritableOptions<T> = {
    adapter: PersistenceAdapter<T>;
    defaults: T | (() => T | Promise<T>);
    /** 将旧版本或未知持久化数据迁移为当前运行时类型。 */
    migrate?: (value: unknown) => T;
    /** 对恢复值和显式写入值做最终规范化。 */
    normalize?: (value: T) => T;
    debounceMs?: number;
    /** 防抖后台保存失败时的错误出口；手动 flush/forceSave 失败会直接 reject。 */
    onSaveError?: (error: unknown) => void;
};
