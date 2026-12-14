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

/** 触发待保存数据落盘的来源，用于 source 区分关闭、手动保存和后台防抖。 */
export type PendingFlushReason = 'app-close' | 'manual' | 'refresh' | 'debounce';

export type PendingFlushContext = {
    /** 当前 flush 的触发原因。source 可以据此决定日志、错误提示或保存策略。 */
    reason: PendingFlushReason;
};

/**
 * 可被统一 flush 的待保存源。
 *
 * source 自己拥有业务快照和落盘逻辑；manager 只关心是否 pending 以及
 * flush 是否成功。
 */
export type PendingSaveSource = {
    /** 稳定唯一 ID，例如 settings.user、reader.progress。 */
    id: string;
    /** 面向日志或 UI 的可读名称。 */
    label?: string;
    /** 是否存在未落盘快照或进行中的保存。 */
    hasPending(): boolean;
    /** 立即保存最终运行时快照；失败必须 reject，不能吞错。 */
    flush(context: PendingFlushContext): Promise<void>;
};

/** 一次统一 flush 的结构化结果，失败时会被挂到 PendingFlushError 上。 */
export type PendingFlushReport = {
    reason: PendingFlushReason;
    /** manager 实际执行的 flush 轮数。 */
    passes: number;
    /** 成功执行过 flush 的 source id，去重。 */
    flushed: string[];
    /** 本次 flush 中被判定为无 pending 的 source id，去重。 */
    skipped: string[];
    /** flush 失败的 source 与原始错误。 */
    failed: Array<{
        id: string;
        error: unknown;
    }>;
};

export type PendingPersistenceManagerOptions = {
    /** 防止 source 在 flush 后继续产生 pending 导致关闭流程无限循环。 */
    maxFlushPasses?: number;
};

/** 统一管理所有待保存源的公共能力，不绑定任何业务模块。 */
export type PendingPersistenceManager = {
    /** 注册保存源，返回 unregister 函数。重复 id 会抛错。 */
    register(source: PendingSaveSource): () => void;
    /** 当前是否有任意 source pending。 */
    hasPending(): boolean;
    /** 返回当前 pending source 快照，主要用于调试和错误提示。 */
    getPendingSources(): PendingSaveSource[];
    /** 尝试 flush 所有 pending source；任一失败时 reject PendingFlushError。 */
    flushAll(reason: PendingFlushReason): Promise<PendingFlushReport>;
};

export type PendingSaveControllerOptions<TKey, TValue> = {
    /** 正常运行时防抖保存延迟。 */
    debounceMs: number;
    /** 保存某个 key 的最终快照。 */
    save(key: TKey, value: TValue, context: PendingFlushContext): Promise<void>;
    /** 后台防抖保存失败出口；flush 失败仍会直接 reject 给调用方。 */
    onSaveError?: (error: unknown, key: TKey) => void;
};

/**
 * keyed 最终快照保存控制器。
 *
 * 它适合阅读进度、书籍配置这类“同一个 key 只需要保存最后一次状态”的
 * 数据，不维护历史操作队列。
 */
export type PendingSaveController<TKey, TValue> = {
    /** 记录某个 key 的最新快照，并按 debounceMs 安排后台保存。 */
    schedule(key: TKey, value: TValue): void;
    /** 读取排队或写入中的最新快照，供视图在保存完成前重新打开。 */
    getPending(key: TKey): TValue | undefined;
    /** 是否还有 dirty 快照或正在进行的保存。 */
    hasPending(): boolean;
    /** 取消 timer 并立即保存所有 key 的最新快照。 */
    flush(context: PendingFlushContext): Promise<void>;
    /** 取消单个 key 的待保存快照。 */
    cancel(key: TKey): void;
    /** 取消全部 key 的待保存快照。 */
    cancelAll(): void;
};
