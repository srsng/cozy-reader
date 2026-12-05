import type { ConditionSnapshot, ConditionValue } from '$lib/conditions/expression';
import type {
    SettingFormat,
    SettingGroup,
    SettingKey,
    SettingOption,
    SettingPresentation,
    SettingPropertySchema,
    SettingSearchToken,
    SettingViewModel,
    SettingsConditionEvaluator,
    SettingsContribution,
    SettingsSnapshot,
    SettingsTab
} from './registryTypes';

export function resolveNestedValue(obj: unknown, path: string): unknown {
    return path.split('.').reduce<unknown>((current, key) => {
        if (current && typeof current === 'object' && key in current) {
            return (current as Record<string, unknown>)[key];
        }
        return undefined;
    }, obj);
}

export function setNestedValue<T extends Record<string, unknown>>(
    obj: T,
    path: string,
    value: unknown
): T {
    const keys = path.split('.');
    const lastKey = keys.pop();

    if (!lastKey) return obj;

    let current: Record<string, unknown> = obj;
    for (const key of keys) {
        const next = current[key];
        if (!next || typeof next !== 'object') {
            current[key] = {};
        }
        current = current[key] as Record<string, unknown>;
    }

    current[lastKey] = value;
    return obj;
}

export function inferPresentation(schema: SettingPropertySchema): SettingPresentation {
    if (schema.ui?.presentation) return schema.ui.presentation;
    if (schema.ui?.component) return 'custom';
    if (schema.enum) return 'select';
    if (schema.type === 'boolean') return 'switch';
    if (schema.type === 'number') return 'slider';
    return 'input';
}

export function createSettingOptions(schema: SettingPropertySchema): SettingOption[] {
    if (!schema.enum) return [];

    return schema.enum.map((value, index) => ({
        value: String(value),
        label: schema.enumItemLabels?.[index] ?? String(value)
    }));
}

export function normalizeSettingValue(schema: SettingPropertySchema, value: unknown): unknown {
    if (schema.type === 'boolean') return Boolean(value);

    if (schema.type === 'number') {
        let nextValue = Number(value);
        if (Number.isNaN(nextValue)) nextValue = Number(schema.default ?? 0);
        if (typeof schema.minimum === 'number') nextValue = Math.max(schema.minimum, nextValue);
        if (typeof schema.maximum === 'number') nextValue = Math.min(schema.maximum, nextValue);
        return nextValue;
    }

    if (schema.enum?.length) {
        const nextValue = String(value ?? '');
        const allowedValues = schema.enum.map((item) => String(item));
        return allowedValues.includes(nextValue) ? nextValue : schema.default;
    }

    return String(value ?? '');
}

export function formatSettingValue(value: unknown, format?: SettingFormat): string {
    if (typeof value !== 'number') return String(value ?? '');

    if (format === 'ratio-percentage') return `${Math.round(value * 100)}%`;
    if (format === 'percentage') return `${value}%`;
    if (format === 'px') return `${value}px`;
    return String(value);
}

export function createSettingViewModel(
    schema: SettingPropertySchema,
    settingsSnapshot: SettingsSnapshot,
    evaluator: SettingsConditionEvaluator,
    options: { includeConditionallyHidden?: boolean } = {}
): SettingViewModel | undefined {
    const conditionMet = isConditionMet(schema, settingsSnapshot, evaluator);
    if (!conditionMet && !options.includeConditionallyHidden) return undefined;

    const presentation = inferPresentation(schema);
    const disabled = Boolean(schema.when && !conditionMet);

    return {
        key: schema.key,
        id: schema.key,
        tab: schema.category,
        group: schema.group,
        label: schema.title,
        description: schema.description,
        type: presentation,
        value: resolveNestedValue(settingsSnapshot, schema.key),
        defaultValue: schema.default,
        options: createSettingOptions(schema),
        min: schema.minimum,
        max: schema.maximum,
        step: schema.multipleOf,
        format: schema.ui?.format,
        placeholder: schema.ui?.placeholder,
        inputType: schema.ui?.inputType,
        component: schema.ui?.component,
        inlineInput: schema.ui?.inlineInput,
        condition: schema.when,
        disabled,
        disabledReason: disabled ? schema.when?.disabledReason : undefined,
        order: schema.order,
        schema
    };
}

export function isConditionMet(
    setting: SettingPropertySchema | SettingViewModel,
    settingsSnapshot: SettingsSnapshot,
    evaluator: SettingsConditionEvaluator
): boolean {
    const when = 'schema' in setting ? setting.condition : setting.when;
    if (!when) return true;
    return evaluator.match(when.expression, settingsSnapshot);
}

/** 声明静态 settings contribution；不做运行时注册。 */
export function defineSettingsContribution<T extends SettingsContribution>(contribution: T): T {
    return contribution;
}

export type SettingsRegistry = {
    readonly groups: readonly SettingGroup[];
    readonly schemas: readonly SettingPropertySchema[];
    readonly keys: readonly SettingKey[];
    getSchemaByKey(key: SettingKey): SettingPropertySchema | undefined;
    getEntriesByTab(
        tab: SettingsTab,
        settingsSnapshot?: SettingsSnapshot,
        options?: { includeConditionallyHidden?: boolean }
    ): SettingViewModel[];
    getGroupsByTab(tab: SettingsTab): SettingGroup[];
    getSettingViewModelByKey(
        key: SettingKey,
        settingsSnapshot?: SettingsSnapshot
    ): SettingViewModel | undefined;
    searchEntries(
        query: string,
        settingsSnapshot?: SettingsSnapshot
    ): Map<SettingsTab, SettingViewModel[]>;
    getSearchResultCount(results: Map<SettingsTab, SettingViewModel[]>): number;
    createSettingsContextSnapshot(settingsSnapshot: SettingsSnapshot): ConditionSnapshot;
};

/**
 * 合并静态 contributions 并校验重复 key/group。
 * 排序规则：order 升序，同 order 按 key/id 字典序，保证与 contribution 输入顺序无关。
 */
export function createSettingsRegistry(
    contributions: readonly SettingsContribution[],
    evaluator: SettingsConditionEvaluator
): SettingsRegistry {
    const groups: SettingGroup[] = [];
    const schemas: SettingPropertySchema[] = [];
    const seenGroupIds = new Set<string>();
    const seenKeys = new Set<SettingKey>();

    for (const contribution of contributions) {
        for (const group of contribution.groups ?? []) {
            if (seenGroupIds.has(group.id)) {
                throw new Error(`Duplicate settings group id: ${group.id}`);
            }
            seenGroupIds.add(group.id);
            groups.push(group);
        }

        for (const schema of contribution.settings) {
            if (seenKeys.has(schema.key)) {
                throw new Error(`Duplicate setting key: ${schema.key}`);
            }
            seenKeys.add(schema.key);
            schemas.push(schema);
        }
    }

    groups.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    schemas.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));

    const schemaByKey = new Map(schemas.map((schema) => [schema.key, schema]));
    const groupById = new Map(groups.map((group) => [group.id, group]));
    const keys = schemas.map((schema) => schema.key);

    function createDefaultSettingViewModel(schema: SettingPropertySchema): SettingViewModel {
        return {
            key: schema.key,
            id: schema.key,
            tab: schema.category,
            group: schema.group,
            label: schema.title,
            description: schema.description,
            type: inferPresentation(schema),
            value: schema.default,
            defaultValue: schema.default,
            options: createSettingOptions(schema),
            min: schema.minimum,
            max: schema.maximum,
            step: schema.multipleOf,
            format: schema.ui?.format,
            placeholder: schema.ui?.placeholder,
            inputType: schema.ui?.inputType,
            component: schema.ui?.component,
            inlineInput: schema.ui?.inlineInput,
            condition: schema.when,
            disabled: false,
            order: schema.order,
            schema
        };
    }

    const defaultViewModelByKey = new Map(
        schemas.map((schema) => [schema.key, createDefaultSettingViewModel(schema)])
    );

    function groupSearchText(groupId: string): string {
        const group = groupById.get(groupId);
        return `${group?.label ?? ''} ${group?.description ?? ''}`.toLowerCase();
    }

    function isModified(
        schema: SettingPropertySchema,
        settingsSnapshot?: SettingsSnapshot
    ): boolean {
        if (!settingsSnapshot) return false;
        const entry = createSettingViewModel(schema, settingsSnapshot, evaluator, {
            includeConditionallyHidden: true
        });
        return JSON.stringify(entry?.value) !== JSON.stringify(schema.default);
    }

    function scoreTextMatch(schema: SettingPropertySchema, token: string): number {
        const key = schema.key.toLowerCase();
        const title = schema.title.toLowerCase();
        const description = (schema.description ?? '').toLowerCase();
        const markdownDescription = (schema.markdownDescription ?? '').toLowerCase();
        const tags = (schema.tags ?? []).join(' ').toLowerCase();
        const keywords = (schema.keywords ?? []).join(' ').toLowerCase();
        const enumText = [...(schema.enum ?? []), ...(schema.enumItemLabels ?? [])]
            .join(' ')
            .toLowerCase();
        const featureText =
            `${schema.category} ${schema.group} ${groupSearchText(schema.group)}`.toLowerCase();

        if (key === token) return 1000;
        if (key.includes(token)) return 800;
        if (title.includes(token)) return 700;
        if (keywords.includes(token)) return 600;
        if (tags.includes(token)) return 500;
        if (enumText.includes(token)) return 400;
        if (featureText.includes(token)) return 300;
        if (`${description} ${markdownDescription}`.includes(token)) return 200;
        return 0;
    }

    function matchSearchToken(
        schema: SettingPropertySchema,
        token: SettingSearchToken,
        settingsSnapshot?: SettingsSnapshot
    ): number {
        if (token.kind === 'modified') return isModified(schema, settingsSnapshot) ? 100 : 0;
        if (token.kind === 'id') return schema.key.toLowerCase().includes(token.value) ? 1000 : 0;
        if (token.kind === 'tag')
            return (schema.tags ?? []).some((tag) => tag.toLowerCase().includes(token.value))
                ? 500
                : 0;
        if (token.kind === 'feature') {
            const featureText =
                `${schema.category} ${schema.group} ${groupSearchText(schema.group)}`.toLowerCase();
            return featureText.includes(token.value) ? 300 : 0;
        }
        return scoreTextMatch(schema, token.value);
    }

    return {
        groups,
        schemas,
        keys,
        getSchemaByKey(key) {
            return schemaByKey.get(key);
        },
        getEntriesByTab(tab, settingsSnapshot, options = {}) {
            return schemas
                .filter((schema) => schema.category === tab)
                .filter((schema) => {
                    if (options.includeConditionallyHidden || !settingsSnapshot) return true;
                    return isConditionMet(schema, settingsSnapshot, evaluator);
                })
                .map((schema) => {
                    if (!settingsSnapshot) return defaultViewModelByKey.get(schema.key);
                    return createSettingViewModel(schema, settingsSnapshot, evaluator, options);
                })
                .filter((entry): entry is SettingViewModel => Boolean(entry))
                .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
        },
        getGroupsByTab(tab) {
            return groups
                .filter((group) => group.tab === tab)
                .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
        },
        getSettingViewModelByKey(key, settingsSnapshot) {
            const schema = schemaByKey.get(key);
            if (!schema) return undefined;
            if (!settingsSnapshot) return defaultViewModelByKey.get(key);
            return createSettingViewModel(schema, settingsSnapshot, evaluator, {
                includeConditionallyHidden: true
            });
        },
        searchEntries(query, settingsSnapshot) {
            const tokens = parseSearchTokens(query);
            const results = new Map<SettingsTab, SettingViewModel[]>();

            if (tokens.length === 0) return results;

            const matches = schemas
                .map((schema) => {
                    const score = tokens.reduce((total, token) => {
                        const tokenScore = matchSearchToken(schema, token, settingsSnapshot);
                        if (tokenScore === 0) return Number.NEGATIVE_INFINITY;
                        return total + tokenScore;
                    }, 0);
                    return { schema, score };
                })
                .filter((match) => Number.isFinite(match.score))
                .sort(
                    (a, b) =>
                        b.score - a.score ||
                        a.schema.order - b.schema.order ||
                        a.schema.key.localeCompare(b.schema.key)
                );

            for (const match of matches) {
                const entry = settingsSnapshot
                    ? createSettingViewModel(match.schema, settingsSnapshot, evaluator, {
                          includeConditionallyHidden: true
                      })
                    : defaultViewModelByKey.get(match.schema.key);
                if (!entry) continue;

                const tabResults = results.get(entry.tab) ?? [];
                tabResults.push(entry);
                results.set(entry.tab, tabResults);
            }

            return results;
        },
        getSearchResultCount(results) {
            return Array.from(results.values()).reduce(
                (count, entries) => count + entries.length,
                0
            );
        },
        createSettingsContextSnapshot(settingsSnapshot) {
            return Object.fromEntries(
                keys.map((key) => [
                    `config.${key}`,
                    resolveNestedValue(settingsSnapshot, key) as ConditionValue
                ])
            );
        }
    };
}

function parseSearchTokens(query: string): SettingSearchToken[] {
    return query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map((token) => {
            if (token === '@modified') return { kind: 'modified' };
            if (token.startsWith('@id:')) return { kind: 'id', value: token.slice(4) };
            if (token.startsWith('@tag:')) return { kind: 'tag', value: token.slice(5) };
            if (token.startsWith('@feature:')) return { kind: 'feature', value: token.slice(9) };
            return { kind: 'text', value: token };
        });
}
