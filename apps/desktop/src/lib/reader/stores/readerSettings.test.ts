import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { isPersistentWritable } from '$lib/utils/persistence';
import { DEFAULT_READER_SETTINGS, type ReaderSettings } from '../settings';

type ReaderSettingsModule = typeof import('./readerSettings');

const storeSet = vi.fn();
const storeSave = vi.fn();
const storeGet = vi.fn();
let readerSettingsModule: ReaderSettingsModule;

describe('reader settings store', () => {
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
        readerSettingsModule = await import('./readerSettings');
    });

    it('restores saved values with a shallow merge and keeps unknown keys', async () => {
        storeGet.mockResolvedValue({ defaultFontSize: 20, legacyUnknownKey: 'keep-me' });
        const { loadReaderSettings } = readerSettingsModule;
        const settings = await loadReaderSettings();

        const value = get(settings) as ReaderSettings & { legacyUnknownKey?: string };
        expect(value.defaultFontSize).toBe(20);
        expect(value.gapPercent).toBe(DEFAULT_READER_SETTINGS.gapPercent);
        expect(value.scrolled).toBe(DEFAULT_READER_SETTINGS.scrolled);
        expect(value.legacyUnknownKey).toBe('keep-me');
    });

    it('does not write back during restore or after the debounce window (D1)', async () => {
        vi.useFakeTimers();
        storeGet.mockResolvedValue({ defaultFontSize: 20 });
        const { loadReaderSettings } = readerSettingsModule;
        const settings = await loadReaderSettings();

        expect(isPersistentWritable(settings) && settings.isDirty()).toBe(false);
        await vi.advanceTimersByTimeAsync(10000);

        expect(storeSet).not.toHaveBeenCalled();
        expect(storeSave).not.toHaveBeenCalled();
    });

    it('debounces explicit writes for 10 seconds', async () => {
        vi.useFakeTimers();
        const { loadReaderSettings, READER_SETTINGS_KEY_STR } = readerSettingsModule;
        const settings = await loadReaderSettings();

        settings.update((value) => ({ ...value, defaultFontSize: 18 }));

        await vi.advanceTimersByTimeAsync(9999);
        expect(storeSet).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(storeSet).toHaveBeenCalledOnce();
        expect(storeSet).toHaveBeenCalledWith(
            READER_SETTINGS_KEY_STR,
            expect.objectContaining({ defaultFontSize: 18 })
        );
        expect(storeSave).toHaveBeenCalledOnce();
    });

    it('saveManually flushes dirty state once and cancels the queued save', async () => {
        vi.useFakeTimers();
        const { loadReaderSettings, saveReaderSettingsManually } = readerSettingsModule;
        const settings = await loadReaderSettings();

        settings.update((value) => ({ ...value, defaultFontSize: 22 }));
        await saveReaderSettingsManually(settings);
        await vi.advanceTimersByTimeAsync(10000);

        expect(storeSet).toHaveBeenCalledOnce();
        expect(storeSet).toHaveBeenCalledWith(
            'reader-settings',
            expect.objectContaining({ defaultFontSize: 22 })
        );
        expect(storeSave).toHaveBeenCalledOnce();
    });

    it('saveManually is a no-op when nothing is dirty', async () => {
        vi.useFakeTimers();
        const { loadReaderSettings, saveReaderSettingsManually } = readerSettingsModule;
        const settings = await loadReaderSettings();

        await saveReaderSettingsManually(settings);
        await vi.advanceTimersByTimeAsync(10000);

        expect(storeSet).not.toHaveBeenCalled();
        expect(storeSave).not.toHaveBeenCalled();
    });

    it('forceSave writes a clean snapshot', async () => {
        const { loadReaderSettings, forceSaveReaderSettings, READER_SETTINGS_KEY_STR } =
            readerSettingsModule;
        const settings = await loadReaderSettings();

        await forceSaveReaderSettings(settings);

        expect(storeSet).toHaveBeenCalledOnce();
        expect(storeSet).toHaveBeenCalledWith(
            READER_SETTINGS_KEY_STR,
            expect.objectContaining({ defaultFontSize: DEFAULT_READER_SETTINGS.defaultFontSize })
        );
        expect(storeSave).toHaveBeenCalledOnce();
    });

    it('propagates forceSave failures', async () => {
        const { loadReaderSettings, forceSaveReaderSettings } = readerSettingsModule;
        const settings = await loadReaderSettings();
        storeSave.mockRejectedValueOnce(new Error('save failed'));

        await expect(forceSaveReaderSettings(settings)).rejects.toThrow('save failed');
    });

    it('strips undefined fields when serializing writes', async () => {
        vi.useFakeTimers();
        const { loadReaderSettings, READER_SETTINGS_KEY_STR } = readerSettingsModule;
        const settings = await loadReaderSettings();

        settings.set({
            ...DEFAULT_READER_SETTINGS,
            uiLanguage: undefined
        } as unknown as ReaderSettings);
        await vi.advanceTimersByTimeAsync(10000);

        const [key, saved] = storeSet.mock.calls[0] as [string, Record<string, unknown>];
        expect(key).toBe(READER_SETTINGS_KEY_STR);
        expect('uiLanguage' in saved).toBe(false);
        expect(saved.defaultFontSize).toBe(DEFAULT_READER_SETTINGS.defaultFontSize);
    });
});
