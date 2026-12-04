/**
 * Reader 设置 Store
 * 基于 $lib/utils/persistence 的显式 set/update 防抖持久化（10 秒）。
 */

import { get, type Writable } from 'svelte/store';
import {
    createPersistentWritable,
    createLazyStorePersistenceAdapter,
    isPersistentWritable,
    type PersistentWritable
} from '$lib/utils/persistence';
import { DEFAULT_READER_SETTINGS, type ReaderSettings } from '../settings';
import { InjectionToken } from '$lib/utils/context';

export const READER_SETTINGS_KEY_STR = 'reader-settings';
// reader settings context Key
export const READER_SETTINGS = new InjectionToken<PersistentWritable<ReaderSettings>>(
    READER_SETTINGS_KEY_STR
);

function clean(value: unknown): unknown {
    return JSON.parse(JSON.stringify(value));
}

const adapter = createLazyStorePersistenceAdapter<ReaderSettings>({
    fileName: 'reader-settings.json',
    key: READER_SETTINGS_KEY_STR,
    serialize: clean,
    deserialize: clean
});

/**
 * 加载 Reader 设置：恢复时按默认值浅合并补缺字段，未知键原样保留。
 */
export async function loadReaderSettings(): Promise<PersistentWritable<ReaderSettings>> {
    return createPersistentWritable<ReaderSettings>({
        adapter,
        defaults: DEFAULT_READER_SETTINGS,
        migrate: (value) => ({
            ...DEFAULT_READER_SETTINGS,
            ...(value as Partial<ReaderSettings>)
        }),
        debounceMs: 10000,
        onSaveError: (error) => console.error('Failed to save reader settings', error)
    });
}

/** 有未保存的显式变更时立即落盘，并取消排队中的防抖保存。 */
export async function saveReaderSettingsManually(store: Writable<ReaderSettings>): Promise<void> {
    if (!isPersistentWritable(store)) return;
    await store.flush();
}

/** 强制立即保存 Reader 设置（clean 快照也写盘）。 */
export async function forceSaveReaderSettings(store: Writable<ReaderSettings>): Promise<void> {
    if (isPersistentWritable(store)) {
        await store.forceSave();
        return;
    }
    await adapter.save(get(store));
    await adapter.flush?.();
}
