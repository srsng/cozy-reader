import type { Writable } from 'svelte/store';
import { clampZoom } from './Base';
import type { SettingsCommandPort } from './commandPort';
import type { AppThemeEffects } from './Theme';
import type { UserSettings } from './user-settings';

export type SettingsCommandPortDeps = {
    userSettings: Writable<UserSettings>;
};

/** 同步读取 store 当前值。 */
function readStore<T>(store: Writable<T>): T {
    let value: T | undefined;
    const unsubscribe = store.subscribe((currentValue) => {
        value = currentValue;
    });
    unsubscribe();
    return value as T;
}

/** 基于结构化克隆提交单个字段，避免原地修改当前快照。 */
function commitField(store: Writable<UserSettings>, mutate: (draft: UserSettings) => void): void {
    store.update((currentValue) => {
        const nextValue = structuredClone(currentValue);
        mutate(nextValue);
        return nextValue;
    });
}

/**
 * settings 模块内唯一允许接入 Svelte settings store 的文件。
 * 只提交 UserSettings 状态；DOM/Tauri 副作用由 runtime 或 command 的平台步骤兑现。
 */
export function createSettingsCommandPort({
    userSettings
}: SettingsCommandPortDeps): SettingsCommandPort {
    return {
        getZoom() {
            return readStore(userSettings).base.zoom;
        },
        setZoom(value) {
            const zoom = clampZoom(value);
            commitField(userSettings, (settings) => {
                settings.base.zoom = zoom;
            });
        },
        getAlwaysOnTop() {
            return readStore(userSettings).base.alwaysOnTop;
        },
        setAlwaysOnTop(value) {
            commitField(userSettings, (settings) => {
                settings.base.alwaysOnTop = value;
            });
        },
        getThemeEffect() {
            return readStore(userSettings).theme.effects;
        },
        setThemeEffect(value: AppThemeEffects) {
            commitField(userSettings, (settings) => {
                settings.theme.effects = value;
            });
        }
    };
}
