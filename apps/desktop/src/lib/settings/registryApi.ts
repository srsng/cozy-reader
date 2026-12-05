import { evaluateConditionExpression, type ConditionSnapshot } from '$lib/conditions/expression';
import {
    createSettingViewModel as createSettingViewModelWith,
    isConditionMet as isConditionMetWith
} from './registry';
import { settingsRegistry } from './registryEntries';
import type {
    SettingGroup,
    SettingKey,
    SettingPropertySchema,
    SettingViewModel,
    SettingsConditionEvaluator,
    SettingsSnapshot,
    SettingsTab
} from './registryTypes';

export {
    createSettingOptions,
    formatSettingValue,
    inferPresentation,
    normalizeSettingValue,
    resolveNestedValue,
    setNestedValue
} from './registry';
export { settingsRegistry } from './registryEntries';

const evaluator: SettingsConditionEvaluator = {
    match: (expression, settings) =>
        evaluateConditionExpression(
            expression,
            settingsRegistry.createSettingsContextSnapshot(settings)
        )
};

export const settingsGroups: readonly SettingGroup[] = settingsRegistry.groups;
export const settingsConfiguration: readonly SettingPropertySchema[] = settingsRegistry.schemas;

export function createSettingsContextSnapshot(
    settingsSnapshot: SettingsSnapshot
): ConditionSnapshot {
    return settingsRegistry.createSettingsContextSnapshot(settingsSnapshot);
}

export function createSettingViewModel(
    schema: SettingPropertySchema,
    settingsSnapshot: SettingsSnapshot,
    options: { includeConditionallyHidden?: boolean } = {}
): SettingViewModel | undefined {
    return createSettingViewModelWith(schema, settingsSnapshot, evaluator, options);
}

export function isConditionMet(
    setting: SettingPropertySchema | SettingViewModel,
    settingsSnapshot: SettingsSnapshot
): boolean {
    return isConditionMetWith(setting, settingsSnapshot, evaluator);
}

export function getSettingsSchemaByKey(key: SettingKey): SettingPropertySchema | undefined {
    return settingsRegistry.getSchemaByKey(key);
}

export function getEntriesByTab(
    tab: SettingsTab,
    settingsSnapshot?: SettingsSnapshot,
    options: { includeConditionallyHidden?: boolean } = {}
): SettingViewModel[] {
    return settingsRegistry.getEntriesByTab(tab, settingsSnapshot, options);
}

export function getGroupsByTab(tab: SettingsTab): SettingGroup[] {
    return settingsRegistry.getGroupsByTab(tab);
}

export function getSettingViewModelByKey(
    key: SettingKey,
    settingsSnapshot?: SettingsSnapshot
): SettingViewModel | undefined {
    return settingsRegistry.getSettingViewModelByKey(key, settingsSnapshot);
}

export function searchEntries(
    query: string,
    settingsSnapshot?: SettingsSnapshot
): Map<SettingsTab, SettingViewModel[]> {
    return settingsRegistry.searchEntries(query, settingsSnapshot);
}

export function getSearchResultCount(results: Map<SettingsTab, SettingViewModel[]>): number {
    return settingsRegistry.getSearchResultCount(results);
}
