import type { AppThemeEffects } from './Theme';

/**
 * interaction command 写入 command-backed UserSettings 字段的唯一窄端口。
 * 只导出类型；实现见 settings/commandPortAdapter.ts。
 * 不暴露完整 UserSettings，也不提供通用 update(mutator)。
 */
export type SettingsCommandPort = {
    getZoom(): number;
    setZoom(value: number): void;

    getAlwaysOnTop(): boolean;
    setAlwaysOnTop(value: boolean): void;

    getThemeEffect(): AppThemeEffects;
    setThemeEffect(value: AppThemeEffects): void;
};
