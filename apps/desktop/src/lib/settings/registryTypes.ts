import type { UserSettings } from './user-settings';

// TODO: hidden settings for tmp
// export type SettingsTab = 'base' | 'theme' | 'reader';
export type SettingsTab = 'base' | 'theme';
export type SettingPrimitiveType = 'boolean' | 'number' | 'string';
export type SettingPresentation =
    | 'switch'
    | 'slider'
    | 'input'
    | 'select'
    | 'button-list'
    | 'button-group'
    | 'custom';
export type SettingFormat = 'ratio-percentage' | 'percentage' | 'px' | 'number';
export type SettingCustomComponent = 'zoom' | 'themeEffects';

export type SettingKey =
    | 'base.langCode'
    | 'base.uiOpacity'
    | 'base.bodyTransparent'
    | 'base.layoutControlsOutline'
    | 'base.zoom'
    | 'base.alwaysOnTop'
    | 'layout.titlebar'
    | 'layout.header'
    | 'layout.footer'
    | 'theme.mode'
    | 'theme.type'
    | 'theme.data.standard.name'
    | 'theme.data.four_colors.hue'
    | 'theme.data.pony.name'
    | 'theme.effects';

export type SettingOption<Value extends string = string> = {
    value: Value;
    label: string;
};

export type SettingUISchema = {
    presentation?: SettingPresentation;
    component?: SettingCustomComponent;
    format?: SettingFormat;
    inlineInput?: boolean;
    placeholder?: string;
    inputType?: 'text' | 'number';
};

export type SettingWhen = {
    expression: string;
    disabledReason?: string;
};

export type SettingPropertySchema<T = unknown> = {
    key: SettingKey;
    type: SettingPrimitiveType;
    default: T;
    title: string;
    description?: string;
    markdownDescription?: string;
    enum?: readonly T[];
    enumItemLabels?: readonly string[];
    minimum?: number;
    maximum?: number;
    multipleOf?: number;
    category: SettingsTab;
    group: string;
    order: number;
    tags?: readonly string[];
    keywords?: readonly string[];
    when?: SettingWhen;
    ui?: SettingUISchema;
};

export type SettingGroup = {
    id: string;
    tab: SettingsTab;
    label: string;
    description?: string;
    order: number;
};

export type SettingViewModel = {
    key: SettingKey;
    id: SettingKey;
    tab: SettingsTab;
    group: string;
    label: string;
    description?: string;
    type: SettingPresentation;
    value: unknown;
    defaultValue: unknown;
    options: SettingOption[];
    min?: number;
    max?: number;
    step?: number;
    format?: SettingFormat;
    placeholder?: string;
    inputType?: 'text' | 'number';
    component?: SettingCustomComponent;
    inlineInput?: boolean;
    condition?: SettingWhen;
    disabled: boolean;
    disabledReason?: string;
    order: number;
    schema: SettingPropertySchema;
};

export type SettingsSnapshot = UserSettings;

/** 静态 settings contribution：一组分组与设置项声明。 */
export type SettingsContribution = {
    id: string;
    groups?: readonly SettingGroup[];
    settings: readonly SettingPropertySchema[];
};

export type SettingSearchToken =
    | { kind: 'text'; value: string }
    | { kind: 'id'; value: string }
    | { kind: 'tag'; value: string }
    | { kind: 'feature'; value: string }
    | { kind: 'modified' };

/** 设置项条件求值端口：只依赖 settings 快照的纯实现。 */
export type SettingsConditionEvaluator = {
    match(expression: string, settings: SettingsSnapshot): boolean;
};
