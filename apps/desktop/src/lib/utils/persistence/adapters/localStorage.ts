import type { PersistenceAdapter } from '../types';
import type { LazyStoreLike } from './lazyStore';

export type LocalStorageAdapterOptions<T> = {
    key: string;
    /** 命名空间前缀，避免与其他应用键冲突 */
    namespace?: string;
    serialize?: (value: T) => unknown;
    deserialize?: (value: unknown) => unknown;
};

/**
 * 浏览器 localStorage 持久化 adapter（web 端等价于桌面 LazyStore）。
 * 与 LazyStore 同接口：save 只写内存态，flush 才落盘。
 */
export function createLocalStoragePersistenceAdapter<T>(
    options: LocalStorageAdapterOptions<T>
): PersistenceAdapter<T> {
    const prefix = options.namespace ?? 'cozy-reader';
    const storageKey = `${prefix}:${options.key}`;
    let pending: unknown;
    let dirty = false;

    const available = typeof localStorage !== 'undefined';

    return {
        async load() {
            if (!available) return undefined;
            const raw = localStorage.getItem(storageKey);
            if (raw === null) return undefined;
            try {
                const value = JSON.parse(raw) as unknown;
                return options.deserialize ? options.deserialize(value) : value;
            } catch {
                return undefined;
            }
        },
        async save(value) {
            pending = options.serialize ? options.serialize(value) : value;
            dirty = true;
        },
        async flush() {
            if (!available || !dirty) return;
            localStorage.setItem(storageKey, JSON.stringify(pending));
            dirty = false;
        }
    };
}

/** localStorage 版 LazyStoreLike，供 createLazyStorePersistenceAdapter 复用。 */
export function createLocalStorageStore(namespace = 'cozy-reader'): LazyStoreLike {
    const pending = new Map<string, unknown>();
    const available = typeof localStorage !== 'undefined';
    const keyOf = (key: string) => `${namespace}:${key}`;

    return {
        async get(key) {
            if (pending.has(key)) return pending.get(key);
            if (!available) return undefined;
            const raw = localStorage.getItem(keyOf(key));
            if (raw === null) return undefined;
            try {
                return JSON.parse(raw) as unknown;
            } catch {
                return undefined;
            }
        },
        async set(key, value) {
            pending.set(key, value);
        },
        async save() {
            if (!available) return;
            for (const [key, value] of pending) {
                localStorage.setItem(keyOf(key), JSON.stringify(value));
            }
            pending.clear();
        }
    };
}
