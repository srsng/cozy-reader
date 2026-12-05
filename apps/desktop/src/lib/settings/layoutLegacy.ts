import type { TitleBarContributionId, TitleBarIconId } from './Layout';

/** 旧版标题栏按钮类型；仅用于旧 settings.json 迁移与 legacy UtilButton 映射。 */
export enum ButtonTypeEnum {
    Home = 'home',
    Back = 'back',
    Settings = 'settings',
    BackgroundSettings = 'background-settings',
    Refresh = 'refresh',
    Zoom = 'zoom',
    AppIcon = 'app-icon',
    AppTitle = 'app-title',
    AlwaysOnTop = 'always-on-top',
    Drag = 'drag',
    Minimize = 'minimize',
    Maximize = 'maximize',
    Fullscreen = 'fullscreen',
    Close = 'close',
    ThemeToggle = 'theme-toggle',
    Custom = 'custom'
}

export type ButtonType = `${ButtonTypeEnum}`;

export const ALL_BUTTON_TYPES = Object.values(ButtonTypeEnum);

export const ButtonType = ButtonTypeEnum;

export const buttonTypeLabels: Record<ButtonType, string> = {
    home: '主页',
    back: '返回',
    settings: '设置',
    refresh: '刷新',
    zoom: '缩放',
    'app-icon': '应用图标',
    'app-title': '应用标题',
    'always-on-top': '置顶',
    drag: '拖拽',
    minimize: '最小化',
    maximize: '最大化',
    fullscreen: '全屏',
    close: '关闭',
    'theme-toggle': '主题切换',
    custom: '自定义',
    'background-settings': '背景设置'
};

export const legacyButtonTypeToContributionId: Record<ButtonType, TitleBarContributionId> = {
    home: 'navigate.home',
    back: 'navigate.back',
    settings: 'navigate.settings',
    'background-settings': 'navigate.backgroundSettings',
    refresh: 'window.refresh',
    zoom: 'app.zoom',
    'app-icon': 'app.icon',
    'app-title': 'app.title',
    'always-on-top': 'window.toggleAlwaysOnTop',
    drag: 'window.dragRegion',
    minimize: 'window.minimize',
    maximize: 'window.maximize',
    fullscreen: 'window.toggleFullscreen',
    close: 'window.close',
    'theme-toggle': 'app.themeToggle',
    custom: 'legacy.custom'
};

export type LegacyButtonConfig = {
    name?: string;
    type?: ButtonType;
    enabled?: boolean;
    order?: number;
    mode?: undefined | 'icon' | 'text';
    customProps?: Record<string, any>;
    contributionId?: string;
    id?: string;
    iconId?: TitleBarIconId;
    titleOverride?: string;
};

export type LegacyBarConfig = {
    left?: LegacyButtonConfig[];
    center?: LegacyButtonConfig[];
    right?: LegacyButtonConfig[];
};
