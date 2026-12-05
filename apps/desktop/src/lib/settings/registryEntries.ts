import { evaluateConditionExpression } from '$lib/conditions/expression';
import { DefaultBaseSettings, langCode2Name } from './Base';
import { DefaultLayoutSettings } from './Layout';
import {
    ALL_Pony_NAMES,
    ALL_Std_TD_NAMES,
    AppThemeMode2Str,
    AppThemeType2Str,
    DefaultThemeData
} from './Theme';
import { createSettingsRegistry, defineSettingsContribution } from './registry';
import type {
    SettingGroup,
    SettingPropertySchema,
    SettingsConditionEvaluator,
    SettingsContribution
} from './registryTypes';

function enumValuesFromRecord(record: Record<string, string>) {
    return Object.keys(record);
}

function enumLabelsFromRecord(record: Record<string, string>) {
    return Object.values(record);
}

/** 设置项条件求值：把 settings 快照投影成 config.* key 后交给中立表达式引擎。 */
const settingsConditionEvaluator: SettingsConditionEvaluator = {
    match(expression, settings) {
        return evaluateConditionExpression(
            expression,
            settingsRegistry.createSettingsContextSnapshot(settings)
        );
    }
};

export const baseSettingsContribution: SettingsContribution = defineSettingsContribution({
    id: 'base',
    groups: [
        // TODO: hidden settings for tmp
        // {
        //     id: 'base.language',
        //     tab: 'base',
        //     label: '语言设置',
        //     description: '选择应用程序的显示语言',
        //     order: 10
        // },
        {
            id: 'base.interface',
            tab: 'base',
            label: '界面设置',
            description: '控制应用程序界面的显示选项',
            order: 20
        }
        // TODO: hidden settings for tmp
        // {
        //     id: 'base.layout',
        //     tab: 'base',
        //     label: '窗口布局',
        //     description: '控制应用窗口的布局区域显示',
        //     order: 30
        // }
    ] satisfies SettingGroup[],
    settings: [
        {
            key: 'base.langCode',
            category: 'base',
            group: 'base.language',
            title: '语言',
            description: '选择应用程序的显示语言',
            type: 'string',
            default: DefaultBaseSettings.langCode,
            enum: enumValuesFromRecord(langCode2Name),
            enumItemLabels: enumLabelsFromRecord(langCode2Name),
            order: 10,
            tags: ['language', 'locale', 'base'],
            keywords: ['显示语言', '简体中文', 'English'],
            ui: { presentation: 'select' }
        },
        {
            key: 'base.uiOpacity',
            category: 'base',
            group: 'base.interface',
            title: 'UI不透明度',
            description: '调整整体界面不透明度',
            type: 'number',
            default: DefaultBaseSettings.uiOpacity,
            minimum: 0.1,
            maximum: 1,
            multipleOf: 0.01,
            order: 20,
            tags: ['appearance', 'opacity', 'base'],
            keywords: ['透明度', '界面透明度'],
            ui: { presentation: 'slider', format: 'ratio-percentage' }
        },
        {
            key: 'base.bodyTransparent',
            category: 'base',
            group: 'base.interface',
            title: '窗口背景层不透明度',
            description: '调整窗口背景层不透明度: 0~100%（1为完全不透明，0为完全透明）',
            type: 'number',
            default: DefaultBaseSettings.bodyTransparent,
            minimum: 0,
            maximum: 1,
            multipleOf: 0.02,
            order: 30,
            tags: ['appearance', 'opacity', 'window'],
            keywords: ['背景透明度', '窗口透明度', 'body transparent'],
            ui: { presentation: 'slider', format: 'ratio-percentage' }
        },
        {
            key: 'base.layoutControlsOutline',
            category: 'base',
            group: 'base.interface',
            title: '标题栏等布局控件外框线',
            description: '如果启用了窗口背景层不透明度，关闭该项可以提升沉浸感',
            type: 'boolean',
            default: DefaultBaseSettings.layoutControlsOutline,
            order: 40,
            tags: ['appearance', 'layout', 'base'],
            keywords: ['外框', '边框', 'outline'],
            ui: { presentation: 'switch' }
        },
        {
            key: 'base.zoom',
            category: 'base',
            group: 'base.interface',
            title: '缩放比例',
            description: '应用程序的整体缩放比例',
            type: 'number',
            default: DefaultBaseSettings.zoom,
            order: 50,
            tags: ['zoom', 'base'],
            keywords: ['放大', '缩小', '比例', '缩放'],
            ui: { presentation: 'custom', component: 'zoom' }
        },
        {
            key: 'base.alwaysOnTop',
            category: 'base',
            group: 'base.interface',
            title: '始终置顶',
            description: '让窗口始终保持在最前面',
            type: 'boolean',
            default: DefaultBaseSettings.alwaysOnTop,
            order: 60,
            tags: ['window', 'base'],
            keywords: ['置顶', 'always on top'],
            ui: { presentation: 'switch' }
        },
        {
            key: 'layout.titlebar',
            category: 'base',
            group: 'base.layout',
            title: '标题栏',
            description: '显示应用程序标题栏',
            type: 'boolean',
            default: DefaultLayoutSettings.titlebar,
            order: 70,
            tags: ['layout', 'window'],
            keywords: ['titlebar', '标题'],
            ui: { presentation: 'switch' }
        },
        {
            key: 'layout.header',
            category: 'base',
            group: 'base.layout',
            title: '页眉',
            description: '显示页面顶部导航栏',
            type: 'boolean',
            default: DefaultLayoutSettings.header,
            order: 80,
            tags: ['layout', 'navigation'],
            keywords: ['header', '顶部导航'],
            ui: { presentation: 'switch' }
        },
        {
            key: 'layout.footer',
            category: 'base',
            group: 'base.layout',
            title: '页脚',
            description: '显示页面底部信息栏',
            type: 'boolean',
            default: DefaultLayoutSettings.footer,
            order: 90,
            tags: ['layout', 'navigation'],
            keywords: ['footer', '底部信息'],
            ui: { presentation: 'switch' }
        }
    ] satisfies SettingPropertySchema[]
});

export const themeSettingsContribution: SettingsContribution = defineSettingsContribution({
    id: 'theme',
    groups: [
        {
            id: 'theme.mode',
            tab: 'theme',
            label: '主题模式',
            description: '选择应用程序的主题模式',
            order: 10
        },
        {
            id: 'theme.type',
            tab: 'theme',
            label: '主题类型',
            description: '选择主题的配色方案',
            order: 20
        },
        {
            id: 'theme.config',
            tab: 'theme',
            label: '主题配置',
            description: '配置当前主题类型的专属选项',
            order: 30
        },
        {
            id: 'theme.effects',
            tab: 'theme',
            label: '窗口效果',
            description: '设置窗口背景层效果',
            order: 40
        }
    ] satisfies SettingGroup[],
    settings: [
        {
            key: 'theme.mode',
            category: 'theme',
            group: 'theme.mode',
            title: '主题模式',
            description: '选择应用程序的主题模式',
            type: 'string',
            default: 'system',
            enum: enumValuesFromRecord(AppThemeMode2Str),
            enumItemLabels: enumLabelsFromRecord(AppThemeMode2Str),
            order: 100,
            tags: ['theme', 'appearance'],
            keywords: ['浅色', '深色', '跟随系统', 'light', 'dark', 'system'],
            ui: { presentation: 'button-group' }
        },
        {
            key: 'theme.type',
            category: 'theme',
            group: 'theme.type',
            title: '主题类型',
            description: '选择主题的配色方案',
            type: 'string',
            default: 'standard',
            enum: enumValuesFromRecord(AppThemeType2Str),
            enumItemLabels: enumLabelsFromRecord(AppThemeType2Str),
            order: 110,
            tags: ['theme', 'appearance'],
            keywords: ['标准', '四色', '友谊是魔法'],
            ui: { presentation: 'button-group' }
        },
        {
            key: 'theme.data.standard.name',
            category: 'theme',
            group: 'theme.config',
            title: '主题色',
            description: '选择标准主题的主题色',
            type: 'string',
            default: DefaultThemeData.standard.name,
            enum: ALL_Std_TD_NAMES,
            enumItemLabels: ALL_Std_TD_NAMES,
            order: 120,
            tags: ['theme', 'color'],
            keywords: ['标准', '主题色', '颜色'],
            when: {
                expression: 'config.theme.type == "standard"',
                disabledReason: '仅在标准主题下可用'
            },
            ui: { presentation: 'button-group' }
        },
        {
            key: 'theme.data.four_colors.hue',
            category: 'theme',
            group: 'theme.config',
            title: '色相值',
            description: '1~360°，每一个色相都是一个不同的主题',
            type: 'number',
            default: DefaultThemeData.four_colors.hue,
            minimum: 1,
            maximum: 360,
            multipleOf: 1,
            order: 130,
            tags: ['theme', 'color', 'hue'],
            keywords: ['色相', '四色', 'hue'],
            when: {
                expression: 'config.theme.type == "four_colors"',
                disabledReason: '仅在四色主题下可用'
            },
            ui: { presentation: 'slider', format: 'number', inlineInput: true }
        },
        {
            key: 'theme.data.pony.name',
            category: 'theme',
            group: 'theme.config',
            title: '小马主题',
            description: '选择友谊是魔法主题角色',
            type: 'string',
            default: DefaultThemeData.pony.name,
            enum: ALL_Pony_NAMES,
            enumItemLabels: ALL_Pony_NAMES,
            order: 140,
            tags: ['theme', 'pony'],
            keywords: ['小马', '友谊是魔法', '角色', 'pony'],
            when: {
                expression: 'config.theme.type == "pony"',
                disabledReason: '仅在友谊是魔法主题下可用'
            },
            ui: { presentation: 'button-group' }
        },
        {
            key: 'theme.effects',
            category: 'theme',
            group: 'theme.effects',
            title: '窗口效果',
            description: '设置窗口背景层效果，需要开启窗口背景层不透明度才有效果',
            type: 'string',
            default: 'none',
            enum: ['none', 'mica', 'acrylic', 'blur'],
            enumItemLabels: ['无', '云母', '亚克力', '模糊'],
            order: 150,
            tags: ['theme', 'window', 'effects'],
            keywords: ['窗口效果', '背景效果', 'mica', 'acrylic', 'blur'],
            ui: { presentation: 'custom', component: 'themeEffects' }
        }
    ] satisfies SettingPropertySchema[]
});

/**
 * 全局 settings registry：静态组合 base/theme contributions。
 * background 设置页与 reader.* 暂不进入全局 registry（见 docs/settings-system/design.md）。
 */
export const settingsRegistry = createSettingsRegistry(
    [baseSettingsContribution, themeSettingsContribution],
    settingsConditionEvaluator
);
