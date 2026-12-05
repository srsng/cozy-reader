import { describe, expect, it, vi } from 'vitest';
import { createTestSettings } from '$lib/testing';
import { getSettingViewModelByKey } from '$lib/settings-registry';

vi.mock('mode-watcher', () => ({
    mode: { current: 'system' },
    resetMode: vi.fn(),
    setMode: vi.fn()
}));

vi.mock('$lib/paraglide/runtime', () => ({
    setLocale: vi.fn()
}));

vi.mock('$lib/theme/themeUtils', () => ({
    applyThemeType: vi.fn(),
    applyPonyName: vi.fn()
}));

vi.mock('$lib/theme/standard', () => ({
    updateName: vi.fn()
}));

import { resetMode, setMode } from 'mode-watcher';
import { setLocale } from '$lib/paraglide/runtime';
import { applyPonyName, applyThemeType } from '$lib/theme/themeUtils';
import { updateName } from '$lib/theme/standard';
import { hasSettingHandler, runSettingHandler, settingHandlers } from './setting-handlers';

function commit(key: Parameters<typeof runSettingHandler>[0], value: unknown) {
    const settings = createTestSettings();
    const entry = getSettingViewModelByKey(key, settings);
    if (!entry) throw new Error(`Missing setting entry: ${key}`);
    runSettingHandler(key, entry, value, { settings });
    return settings;
}

describe('setting handlers', () => {
    it('covers every settings-page immediate effect key', () => {
        expect(Object.keys(settingHandlers).sort()).toEqual([
            'base.langCode',
            'theme.data.pony.name',
            'theme.data.standard.name',
            'theme.mode',
            'theme.type'
        ]);
    });

    it('does not handle runtime-observed or command-backed keys', () => {
        expect(hasSettingHandler('theme.data.four_colors.hue')).toBe(false);
        expect(hasSettingHandler('base.zoom')).toBe(false);
        expect(hasSettingHandler('base.alwaysOnTop')).toBe(false);
        expect(hasSettingHandler('theme.effects')).toBe(false);
    });

    it('commits langCode and applies locale', () => {
        const settings = commit('base.langCode', 'en');
        expect(settings.base.langCode).toBe('en');
        expect(setLocale).toHaveBeenCalledWith('en');
    });

    it('commits theme mode and switches mode-watcher', () => {
        commit('theme.mode', 'dark');
        expect(setMode).toHaveBeenCalledWith('dark');

        commit('theme.mode', 'system');
        expect(resetMode).toHaveBeenCalled();
    });

    it('commits theme type and applies it', () => {
        const settings = commit('theme.type', 'four_colors');
        expect(settings.theme.type).toBe('four_colors');
        expect(applyThemeType).toHaveBeenCalledWith('four_colors');
    });

    it('commits standard theme name and applies it', () => {
        const settings = commit('theme.data.standard.name', 'orange');
        expect(settings.theme.data.standard.name).toBe('orange');
        expect(updateName).toHaveBeenCalledWith('orange');
    });

    it('commits pony name and applies it', () => {
        const settings = commit('theme.data.pony.name', 'rd');
        expect(settings.theme.data.pony.name).toBe('rd');
        expect(applyPonyName).toHaveBeenCalledWith('rd');
    });
});
