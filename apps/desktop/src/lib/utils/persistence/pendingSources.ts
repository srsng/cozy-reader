import type { PendingPersistenceManager, PersistentWritable } from './types';

/**
 * 将 PersistentWritable 适配为 PendingSaveSource。
 *
 * 适用于 settings 这类已经自带 dirty/flush 语义的运行时 store。
 * reader progress、book config 等 keyed 保存源不走这里，而是直接注册自己的 source。
 */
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
