import { mode, resetMode, setMode } from 'mode-watcher';
import { setLocale } from '$lib/paraglide/runtime';
import type { UserSettings } from '$lib/settings';
import type { AppLanguageCode } from '$lib/settings/Base';
import type { AppThemeMode, AppThemeType, PonyName, StdTDName } from '$lib/settings/Theme';
import { applyPonyName, applyThemeType } from '$lib/theme/themeUtils';
import { updateName } from '$lib/theme/standard';
import { setNestedValue, type SettingKey, type SettingViewModel } from '$lib/settings-registry';

export type SettingHandlerContext = {
    settings: UserSettings;
};

export type SettingActionKey = SettingKey;
type SettingHandler = (
    entry: SettingViewModel,
    value: unknown,
    context: SettingHandlerContext
) => void;

/**
 * settings-page immediate effect state：同步写 UserSettings 并立即兑现 in-process effect。
 * `theme.data.four_colors.hue` 不在此列：它是 runtime-observed state，
 * 副作用唯一 owner 是 ThemeRuntime（见 docs/settings-system/design.md）。
 */
export const settingHandlers: Partial<Record<SettingActionKey, SettingHandler>> = {
    'base.langCode': (entry, value, { settings }) => {
        const langCode = value as AppLanguageCode;
        setNestedValue(settings as unknown as Record<string, unknown>, entry.key, langCode);
        setLocale(langCode);
    },
    'theme.mode': (entry, value, { settings }) => {
        const nextMode = value as AppThemeMode;
        setNestedValue(settings as unknown as Record<string, unknown>, entry.key, nextMode);

        if (nextMode === 'system') resetMode();
        else setMode(nextMode);
    },
    'theme.type': (entry, value, { settings }) => {
        const themeType = value as AppThemeType;
        setNestedValue(settings as unknown as Record<string, unknown>, entry.key, themeType);
        applyThemeType(themeType);
    },
    'theme.data.standard.name': (entry, value, { settings }) => {
        const themeName = value as StdTDName;
        updateName(themeName);
        setNestedValue(settings as unknown as Record<string, unknown>, entry.key, themeName);
    },
    'theme.data.pony.name': (entry, value, { settings }) => {
        const ponyName = value as PonyName;
        setNestedValue(settings as unknown as Record<string, unknown>, entry.key, ponyName);
        applyPonyName(ponyName);
    }
};

export function hasSettingHandler(name: SettingActionKey): boolean {
    return Boolean(settingHandlers[name]);
}

export function runSettingHandler(
    name: SettingActionKey,
    entry: SettingViewModel,
    value: unknown,
    context: SettingHandlerContext
) {
    const handler = settingHandlers[name];
    if (!handler) {
        console.warn(`Missing setting handler: ${name}`);
        return;
    }

    handler(entry, value, context);
}

export function getCurrentThemeMode() {
    return mode.current;
}
