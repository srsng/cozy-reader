export type ContextKeyPrimitiveValue = boolean | number | string | null | undefined;

export type ContextKeyValue =
    | ContextKeyPrimitiveValue
    | readonly ContextKeyPrimitiveValue[]
    | Record<string, ContextKeyPrimitiveValue>;

export type ContextKeySnapshot = Record<string, ContextKeyValue>;

export type ContextKeyExpression = string | undefined;

/** 从外部运行时派生 context key 的投影。 */
export type ContextKeyProjection = {
    id: string;
    getSnapshot: () => ContextKeySnapshot;
    subscribe?: (emit: () => void) => (() => void) | { dispose(): void };
};

/** context 表达式检查结果。 */
export type ContextKeyInspection = {
    expression: ContextKeyExpression;
    matches: boolean;
    referencedKeys: readonly string[];
    snapshot: ContextKeySnapshot;
    error?: Error;
};

/** 应用级内置 context key。 */
export const ContextKey = {
    CommandPaletteOpen: 'commandPaletteOpen',
    DialogOpen: 'dialogOpen',
    Route: 'route',
    TextInputFocus: 'textInputFocus',
    ThemeEffects: 'themeEffects',
    IsWindows: 'isWindows',
    IsMac: 'isMac',
    IsLinux: 'isLinux',
    IsAndroid: 'isAndroid',
    IsIOS: 'isIOS',
    IsMobile: 'isMobile',
    IsDesktop: 'isDesktop',
    PlatformType: 'platform.type',
    PlatformName: 'platform.name',
    PlatformVersion: 'platform.version',
    WindowAlwaysOnTop: 'window.alwaysOnTop',
    WindowDevtoolsAvailable: 'window.devtoolsAvailable',
    WindowFullscreen: 'window.fullscreen',
    ThemeEffectBlurAvailable: 'theme.effect.blurAvailable',
    ThemeEffectMicaAvailable: 'theme.effect.micaAvailable',
    ThemeEffectAcrylicAvailable: 'theme.effect.acrylicAvailable'
} as const;

export type ContextKey = (typeof ContextKey)[keyof typeof ContextKey];
