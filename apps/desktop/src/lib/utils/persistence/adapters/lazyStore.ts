import { LazyStore } from '@tauri-apps/plugin-store';
import type { PersistenceAdapter } from '../types';

/**
 * LazyStore 最小接口。
 *
 * 测试和未来其他 LazyStore 包装实现只需要满足这个窄接口，不必依赖真实
 * Tauri store 实例。
 */
export type LazyStoreLike = {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    save(): Promise<void>;
};

export type LazyStorePersistenceAdapterOptions<T> = {
    key: string;
    fileName?: string;
    store?: LazyStoreLike;
    serialize?: (value: T) => unknown;
    deserialize?: (value: unknown) => unknown;
};

function requireFileName(fileName: string | undefined): string {
    if (!fileName) {
        throw new Error(
            'createLazyStorePersistenceAdapter requires fileName when store is omitted'
        );
    }

    return fileName;
}

function createStore(fileName: string): LazyStoreLike {
    return new LazyStore(fileName);
}

/**
 * 基于 Tauri LazyStore 的持久化 adapter。
 *
 * `save()` 只写入指定 key；`flush()` 才调用 LazyStore.save()，让上层可以
 * 区分“更新内存中的持久化对象”和“显式落盘”。
 */
export function createLazyStorePersistenceAdapter<T>(
    options: LazyStorePersistenceAdapterOptions<T>
): PersistenceAdapter<T> {
    const store = options.store ?? createStore(requireFileName(options.fileName));

    return {
        async load() {
            const value = await store.get(options.key);
            if (value === null || value === undefined) return undefined;
            return options.deserialize ? options.deserialize(value) : value;
        },
        async save(value) {
            await store.set(options.key, options.serialize ? options.serialize(value) : value);
        },
        async flush() {
            await store.save();
        }
    };
}
