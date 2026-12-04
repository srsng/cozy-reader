import { get, type Writable } from 'svelte/store';
import { getSystemLocale } from '$lib/apis/platform';
import {
    appLanguageCodeFromSystemLocale,
    createDefaultUserSettings,
    mergeUserSettingsWithDefaults,
    type UserSettings
} from '$lib/settings/user-settings';
import {
    createPersistentWritable,
    createLazyStorePersistenceAdapter,
    isPersistentWritable,
    type PersistenceAdapter,
    type PersistentWritable
} from '$lib/utils/persistence';
import { InjectionToken } from '$lib/utils/context';

export const USER_SETTINGS_KEY_STR = 'user-settings';
/** 旧版 reader 设置块的归档键，与 user-settings 同存于 settings.json。 */
export const LEGACY_READER_ARCHIVE_KEY_STR = 'legacy-reader';
// user settings context Key
export const USER_SETTINGS = new InjectionToken<PersistentWritable<UserSettings>>(
    USER_SETTINGS_KEY_STR
);

function clean(value: unknown): unknown {
    return JSON.parse(JSON.stringify(value));
}

const adapter = createLazyStorePersistenceAdapter<UserSettings>({
    fileName: 'settings.json',
    key: USER_SETTINGS_KEY_STR,
    serialize: clean,
    deserialize: clean
});

// 归档写的是旧 reader 块的原始形状，已不在 UserSettings schema 内。
const legacyReaderArchiveAdapter = createLazyStorePersistenceAdapter<unknown>({
    fileName: 'settings.json',
    key: LEGACY_READER_ARCHIVE_KEY_STR,
    serialize: clean
});

/**
 * 一次性归档旧版 reader 设置块：settings.json 中只要存在 reader 键，
 * 就把原值写入同文件的 legacy-reader 键并立即落盘。
 *
 * migrate 是同步钩子且恢复阶段不写盘，所以归档必须放在 createPersistentWritable
 * 之前的 load 装配层。归档成功后 migrate 丢弃 reader 键，下次启动 raw 不再含
 * reader 键，门控天然幂等；归档失败时本次保留 reader 原样（migrate 不丢弃），
 * 下次启动重试，不阻塞启动也不丢数据。
 *
 * 返回 true 表示归档失败（含无法读取存档），migrate 应保留 reader 原样。
 */
async function archiveLegacyReaderSettings(
    rawAdapter: PersistenceAdapter<UserSettings>,
    archiveAdapter: PersistenceAdapter<unknown>
): Promise<boolean> {
    let raw: unknown;
    try {
        raw = await rawAdapter.load();
    } catch (error) {
        // 无法读取存档时不能断言 reader 不存在；保留 reader 交由后续恢复流程处理。
        console.error('Failed to read settings for legacy reader archiving', error);
        return true;
    }

    if (raw === null || typeof raw !== 'object' || !('reader' in raw)) return false;

    try {
        await archiveAdapter.save((raw as Record<string, unknown>).reader);
        await archiveAdapter.flush?.();
        return false;
    } catch (error) {
        console.error('Failed to archive legacy reader settings', error);
        return true;
    }
}

function restoreUserSettings(value: unknown, keepLegacyReader: boolean): UserSettings {
    const saved = value as Partial<UserSettings> & { reader?: unknown };
    // 归档失败时保留 reader 原样，避免未归档就丢弃造成数据丢失。
    if (keepLegacyReader) return mergeUserSettingsWithDefaults(saved);

    const { reader: _legacyReader, ...rest } = saved;
    return mergeUserSettingsWithDefaults(rest);
}

export async function loadUserSettings(): Promise<PersistentWritable<UserSettings>> {
    const keepLegacyReader = await archiveLegacyReaderSettings(adapter, legacyReaderArchiveAdapter);
    return createPersistentWritable<UserSettings>({
        adapter,
        defaults: async () => {
            // OS locale is only a first-run default source; settings.base.langCode is the app UI language.
            return createDefaultUserSettings(
                appLanguageCodeFromSystemLocale(await getSystemLocale())
            );
        },
        // 合并只发生在恢复阶段；显式写入不再重新 merge。
        migrate: (value) => restoreUserSettings(value, keepLegacyReader),
        debounceMs: 10000,
        onSaveError: (error) => console.error('Failed to save user settings', error)
    });
}

/** 有未保存的显式变更时立即落盘，并取消排队中的防抖保存。 */
export async function saveUserSettingsManually(store: Writable<UserSettings>): Promise<void> {
    if (!isPersistentWritable(store)) return;
    await store.flush();
}

/** 强制立即保存用户设置（clean 快照也写盘）。 */
export async function forceSaveUserSettings(store: Writable<UserSettings>): Promise<void> {
    if (isPersistentWritable(store)) {
        await store.forceSave();
        return;
    }
    await adapter.save(get(store));
    await adapter.flush?.();
}
