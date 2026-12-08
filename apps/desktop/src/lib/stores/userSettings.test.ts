import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { DEFAULT_SETTINGS, type UserSettings } from '$lib/settings/user-settings';

type UserSettingsModule = typeof import('./userSettings');

const storeSet = vi.fn();
const storeSave = vi.fn();
const storeGet = vi.fn();
let userSettingsModule: UserSettingsModule;

vi.mock('mode-watcher', () => ({
    mode: { current: 'system' }
}));

vi.mock('$lib/apis/platform', () => ({
    getSystemLocale: vi.fn(() => Promise.resolve('zh-CN'))
}));

describe('user settings store', () => {
    beforeEach(async () => {
        vi.resetModules();
        // 动态 import 不受 vi.mock 拦截，用工厂注入假 store
        const { setLazyStoreFactory } = await import('$lib/utils/persistence/adapters/lazyStore');
        setLazyStoreFactory(async () => ({
            get: storeGet,
            set: storeSet,
            save: storeSave
        }));
        vi.useRealTimers();
        storeGet.mockResolvedValue(null);
        storeSet.mockResolvedValue(undefined);
        storeSave.mockResolvedValue(undefined);
        storeGet.mockClear();
        storeSet.mockClear();
        storeSave.mockClear();
        userSettingsModule = await import('./userSettings');
    });

    it('awaits pending debounced saves when saving manually', async () => {
        vi.useFakeTimers();
        const { loadUserSettings, saveUserSettingsManually, USER_SETTINGS_KEY_STR } =
            userSettingsModule;
        const settings = await loadUserSettings();

        settings.update((value) => ({
            ...value,
            base: {
                ...value.base,
                zoom: 1.25
            }
        }));

        const manualSave = saveUserSettingsManually(settings);

        expect(storeSave).not.toHaveBeenCalled();

        await manualSave;
        vi.advanceTimersByTime(10000);

        expect(storeSet).toHaveBeenCalledWith(
            USER_SETTINGS_KEY_STR,
            expect.objectContaining({
                base: expect.objectContaining({ zoom: 1.25 })
            })
        );
        expect(storeSave).toHaveBeenCalledOnce();
    });

    it('does not persist restored defaults during initialization', async () => {
        vi.useFakeTimers();
        const { loadUserSettings } = userSettingsModule;

        await loadUserSettings();
        await vi.advanceTimersByTimeAsync(10000);

        expect(storeSet).not.toHaveBeenCalled();
        expect(storeSave).not.toHaveBeenCalled();
    });

    it('does not schedule a save from the initial subscription of a missing-titlebar archive', async () => {
        vi.useFakeTimers();
        storeGet.mockResolvedValue({ base: { zoom: 1.1 } });
        const { loadUserSettings } = userSettingsModule;

        const settings = await loadUserSettings();
        // 初始订阅同步值不得进入 dirty save；titlebar 缺失只补空结构，不合成 contribution 布局。
        const unsubscribe = settings.subscribe(() => {});
        expect(get(settings).layout.layoutConfigs.titlebar).toEqual({
            left: [],
            center: [],
            right: []
        });
        expect(settings.isDirty()).toBe(false);

        await vi.advanceTimersByTimeAsync(10000);
        expect(storeSet).not.toHaveBeenCalled();
        expect(storeSave).not.toHaveBeenCalled();
        unsubscribe();
    });

    it('propagates manual save failures', async () => {
        vi.useFakeTimers();
        const { loadUserSettings, saveUserSettingsManually } = userSettingsModule;
        const settings = await loadUserSettings();
        storeSave.mockRejectedValueOnce(new Error('save failed'));

        settings.update((value) => ({
            ...value,
            base: {
                ...value.base,
                zoom: 1.5
            }
        }));

        await expect(saveUserSettingsManually(settings)).rejects.toThrow('save failed');
    });

    it('merges partial archives on restore without writing back (D1)', async () => {
        vi.useFakeTimers();
        storeGet.mockResolvedValue({
            base: { langCode: 'en', zoom: 1.1 },
            layout: {
                layoutConfigs: {
                    titlebar: { left: [{ type: 'home', enabled: true, order: 0 }] }
                }
            }
        });
        const { loadUserSettings } = userSettingsModule;
        const settings = await loadUserSettings();
        const value = get(settings);

        expect(value.base.zoom).toBe(1.1);
        expect(value.base.langCode).toBe('en');
        expect(value.keybindings.rules).toEqual(DEFAULT_SETTINGS.keybindings.rules);
        expect(value.background.global).toEqual(DEFAULT_SETTINGS.background.global);
        expect(value.layout.layoutConfigs.titlebar.left[0]).toMatchObject({
            id: 'navigate.home',
            contributionId: 'navigate.home'
        });

        await vi.advanceTimersByTimeAsync(10000);
        expect(storeSet).not.toHaveBeenCalled();
        expect(storeSave).not.toHaveBeenCalled();
    });

    it('normalizes first-run defaults from the system locale', async () => {
        const { loadUserSettings } = userSettingsModule;
        const settings = await loadUserSettings();

        expect(get(settings).base.langCode).toBe('zh-cn');
        expect(storeSet).not.toHaveBeenCalled();
    });

    it('does not overwrite an existing langCode on restore', async () => {
        storeGet.mockResolvedValue({ base: { langCode: 'en' } });
        const { loadUserSettings } = userSettingsModule;
        const settings = await loadUserSettings();

        expect(get(settings).base.langCode).toBe('en');
    });

    it('debounces explicit writes for 10 seconds', async () => {
        vi.useFakeTimers();
        const { loadUserSettings, USER_SETTINGS_KEY_STR } = userSettingsModule;
        const settings = await loadUserSettings();

        settings.update((value) => ({
            ...value,
            base: { ...value.base, zoom: 1.25 }
        }));

        await vi.advanceTimersByTimeAsync(9999);
        expect(storeSet).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(storeSet).toHaveBeenCalledOnce();
        expect(storeSet).toHaveBeenCalledWith(
            USER_SETTINGS_KEY_STR,
            expect.objectContaining({ base: expect.objectContaining({ zoom: 1.25 }) })
        );
        expect(storeSave).toHaveBeenCalledOnce();
    });

    it('does not re-merge defaults on explicit writes', async () => {
        vi.useFakeTimers();
        const { loadUserSettings, USER_SETTINGS_KEY_STR } = userSettingsModule;
        const settings = await loadUserSettings();

        const partial = { base: { zoom: 2 } } as unknown as UserSettings;
        settings.set(partial);
        await vi.advanceTimersByTimeAsync(10000);

        expect(storeSet).toHaveBeenCalledOnce();
        expect(storeSet).toHaveBeenCalledWith(USER_SETTINGS_KEY_STR, { base: { zoom: 2 } });
    });

    it('forceSave writes a clean snapshot', async () => {
        const { loadUserSettings, forceSaveUserSettings, USER_SETTINGS_KEY_STR } =
            userSettingsModule;
        const settings = await loadUserSettings();

        await forceSaveUserSettings(settings);

        expect(storeSet).toHaveBeenCalledOnce();
        expect(storeSet).toHaveBeenCalledWith(
            USER_SETTINGS_KEY_STR,
            expect.objectContaining({ base: expect.objectContaining({ langCode: 'zh-cn' }) })
        );
        expect(storeSave).toHaveBeenCalledOnce();
    });

    it('archives the legacy reader block then drops it from the runtime store', async () => {
        const legacyReader = { fontSize: 30, lineHeight: 180 };
        storeGet.mockResolvedValue({ reader: legacyReader, base: { zoom: 1.1 } });
        const { loadUserSettings, LEGACY_READER_ARCHIVE_KEY_STR } = userSettingsModule;
        const settings = await loadUserSettings();
        const value = get(settings) as UserSettings & { reader?: unknown };

        // 归档：原值写入同文件的 legacy-reader 键并落盘。
        expect(storeSet).toHaveBeenCalledWith(LEGACY_READER_ARCHIVE_KEY_STR, legacyReader);
        expect(storeSave).toHaveBeenCalled();
        // 契约变更：归档成功后运行时 store 不再保留 reader 键。
        expect(value.reader).toBeUndefined();
        expect('reader' in value).toBe(false);
        expect(value.base.zoom).toBe(1.1);
    });
});

describe('legacy reader archiving', () => {
    // 用 key 感知的假 store 模拟 settings.json：set 更新内存，save 才落盘。
    let disk: Record<string, unknown>;
    let pending: Record<string, unknown>;
    let failArchiveWrite: boolean;

    beforeEach(async () => {
        vi.resetModules();
        // 动态 import 不受 vi.mock 拦截，用工厂注入假 store
        const { setLazyStoreFactory } = await import('$lib/utils/persistence/adapters/lazyStore');
        setLazyStoreFactory(async () => ({
            get: storeGet,
            set: storeSet,
            save: storeSave
        }));
        vi.useRealTimers();
        disk = {};
        pending = {};
        failArchiveWrite = false;
        storeGet.mockReset();
        storeSet.mockReset();
        storeSave.mockReset();
        storeGet.mockImplementation(async (key: string) => disk[key] ?? null);
        storeSet.mockImplementation(async (key: string, value: unknown) => {
            if (key === 'legacy-reader' && failArchiveWrite) {
                throw new Error('archive write failed');
            }
            pending[key] = value;
        });
        storeSave.mockImplementation(async () => {
            Object.assign(disk, pending);
            pending = {};
        });
        userSettingsModule = await import('./userSettings');
    });

    it('writes the original reader value to the legacy-reader key on load', async () => {
        const legacyReader = { fontFamily: 'Serif', fontSize: 24, scrollBarVisable: true };
        disk['user-settings'] = { reader: legacyReader, base: { zoom: 1 } };
        const { loadUserSettings, LEGACY_READER_ARCHIVE_KEY_STR } = userSettingsModule;

        const settings = await loadUserSettings();

        expect(disk[LEGACY_READER_ARCHIVE_KEY_STR]).toEqual(legacyReader);
        expect(get(settings)).not.toHaveProperty('reader');
    });

    it('does not re-archive on a second load once reader is gone from disk', async () => {
        disk['user-settings'] = { reader: { fontSize: 30 }, base: { zoom: 1 } };
        const { loadUserSettings, LEGACY_READER_ARCHIVE_KEY_STR } = userSettingsModule;

        const first = await loadUserSettings();
        expect(disk[LEGACY_READER_ARCHIVE_KEY_STR]).toEqual({ fontSize: 30 });

        // 模拟归档后的下次启动：user-settings 已不含 reader（migrate 丢弃后写回的形态）。
        disk['user-settings'] = { base: { zoom: 1 } };
        storeSet.mockClear();
        storeSave.mockClear();

        const second = await loadUserSettings();

        // 门控：raw 无 reader 键，不再触发归档写。
        expect(storeSet).not.toHaveBeenCalled();
        expect(storeSave).not.toHaveBeenCalled();
        expect(get(second)).not.toHaveProperty('reader');
    });

    it('keeps reader verbatim when archiving fails and retries next load', async () => {
        const legacyReader = { fontSize: 30 };
        disk['user-settings'] = { reader: legacyReader, base: { zoom: 1 } };
        failArchiveWrite = true;
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { loadUserSettings, LEGACY_READER_ARCHIVE_KEY_STR } = userSettingsModule;

        const failed = await loadUserSettings();
        const failedValue = get(failed) as UserSettings & { reader?: unknown };

        // 归档失败不阻塞启动，本次保留 reader 原样，避免数据丢失。
        expect(failedValue.reader).toEqual(legacyReader);
        expect(disk[LEGACY_READER_ARCHIVE_KEY_STR]).toBeUndefined();
        expect(errorSpy).toHaveBeenCalled();

        // 下次启动归档成功，reader 被丢弃。
        failArchiveWrite = false;
        const retried = await loadUserSettings();
        expect(disk[LEGACY_READER_ARCHIVE_KEY_STR]).toEqual(legacyReader);
        expect(get(retried)).not.toHaveProperty('reader');
        errorSpy.mockRestore();
    });

    it('does not trigger an archive write when no reader key exists', async () => {
        disk['user-settings'] = { base: { zoom: 1.2 } };
        const { loadUserSettings, LEGACY_READER_ARCHIVE_KEY_STR } = userSettingsModule;

        const settings = await loadUserSettings();

        expect(storeSet).not.toHaveBeenCalledWith(LEGACY_READER_ARCHIVE_KEY_STR, expect.anything());
        expect(disk[LEGACY_READER_ARCHIVE_KEY_STR]).toBeUndefined();
        expect(get(settings).base.zoom).toBe(1.2);
    });
});
