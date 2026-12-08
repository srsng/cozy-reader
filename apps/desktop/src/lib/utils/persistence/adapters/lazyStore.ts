import type { PersistenceAdapter } from '../types';
import { isTauriHost } from '$lib/platform/host';
import { createLocalStorageStore } from './localStorage';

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

/**
 * 桌面 store 工厂。可注入以便测试隔离（动态 import 不受 vi.mock 拦截）。
 * 默认实现按宿主分发：桌面 Tauri LazyStore，web localStorage。
 */
let storeFactory: (fileName: string) => Promise<LazyStoreLike> = async (fileName) => {
    if (!isTauriHost()) return createLocalStorageStore(fileName);
    const { LazyStore } = await import('@tauri-apps/plugin-store');
    return new LazyStore(fileName);
};

/** 测试用：替换 store 工厂；传 null 恢复默认。 */
export function setLazyStoreFactory(
    factory: ((fileName: string) => Promise<LazyStoreLike>) | null
): void {
    storeFactory =
        factory ??
        (async (fileName) => {
            if (!isTauriHost()) return createLocalStorageStore(fileName);
            const { LazyStore } = await import('@tauri-apps/plugin-store');
            return new LazyStore(fileName);
        });
}

async function createStore(fileName: string): Promise<LazyStoreLike> {
    return storeFactory(fileName);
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
    const storePromise = options.store
        ? Promise.resolve(options.store)
        : createStore(requireFileName(options.fileName));

    return {
        async load() {
            const store = await storePromise;
            const value = await store.get(options.key);
            if (value === null || value === undefined) return undefined;
            return options.deserialize ? options.deserialize(value) : value;
        },
        async save(value) {
            const store = await storePromise;
            await store.set(options.key, options.serialize ? options.serialize(value) : value);
        },
        async flush() {
            const store = await storePromise;
            await store.save();
        }
    };
}
