import { describe, expect, it } from 'vitest';
import { createTestSettings } from '$lib/testing';
import {
    createSettingsRegistry,
    defineSettingsContribution,
    normalizeSettingValue,
    setNestedValue
} from './registry';
import type {
    SettingGroup,
    SettingPropertySchema,
    SettingsConditionEvaluator,
    SettingsContribution
} from './registryTypes';

const alwaysTrueEvaluator: SettingsConditionEvaluator = {
    match: () => true
};

function createSchema(overrides: Partial<SettingPropertySchema> = {}): SettingPropertySchema {
    return {
        key: 'base.zoom',
        type: 'number',
        default: 1,
        title: '缩放',
        category: 'base',
        group: 'base.interface',
        order: 10,
        ...overrides
    };
}

function createGroup(overrides: Partial<SettingGroup> = {}): SettingGroup {
    return {
        id: 'base.interface',
        tab: 'base',
        label: '界面',
        order: 10,
        ...overrides
    };
}

function createContribution(overrides: Partial<SettingsContribution> = {}): SettingsContribution {
    return {
        id: 'test',
        groups: [createGroup()],
        settings: [createSchema()],
        ...overrides
    };
}

describe('defineSettingsContribution', () => {
    it('returns the same static declaration', () => {
        const contribution = createContribution();
        expect(defineSettingsContribution(contribution)).toBe(contribution);
    });
});

describe('createSettingsRegistry', () => {
    it('merges groups and settings from multiple contributions', () => {
        const registry = createSettingsRegistry(
            [
                createContribution({ id: 'a' }),
                createContribution({
                    id: 'b',
                    groups: [createGroup({ id: 'theme.mode', tab: 'theme', order: 20 })],
                    settings: [
                        createSchema({
                            key: 'theme.mode',
                            type: 'string',
                            default: 'system',
                            category: 'theme',
                            group: 'theme.mode',
                            order: 20
                        })
                    ]
                })
            ],
            alwaysTrueEvaluator
        );

        expect(registry.keys).toEqual(['base.zoom', 'theme.mode']);
        expect(registry.groups.map((group) => group.id)).toEqual(['base.interface', 'theme.mode']);
        expect(registry.getSchemaByKey('theme.mode')?.default).toBe('system');
        expect(registry.getSchemaByKey('base.langCode')).toBeUndefined();
    });

    it('rejects duplicate setting keys', () => {
        expect(() =>
            createSettingsRegistry(
                [createContribution({ id: 'a' }), createContribution({ id: 'b', groups: [] })],
                alwaysTrueEvaluator
            )
        ).toThrow('Duplicate setting key: base.zoom');
    });

    it('rejects duplicate group ids', () => {
        expect(() =>
            createSettingsRegistry(
                [
                    createContribution({ id: 'a' }),
                    createContribution({
                        id: 'b',
                        settings: [createSchema({ key: 'base.uiOpacity', order: 20 })]
                    })
                ],
                alwaysTrueEvaluator
            )
        ).toThrow('Duplicate settings group id: base.interface');
    });

    it('sorts by order then key/id regardless of contribution input order', () => {
        const first = createContribution({
            id: 'a',
            groups: [createGroup({ id: 'g.z', order: 10 }), createGroup({ id: 'g.a', order: 10 })],
            settings: [
                createSchema({ key: 'base.zoom', order: 10 }),
                createSchema({ key: 'base.uiOpacity', order: 10 })
            ]
        });
        const second = createContribution({
            id: 'b',
            groups: [createGroup({ id: 'g.m', order: 5 })],
            settings: [createSchema({ key: 'base.langCode', order: 5 })]
        });

        const forward = createSettingsRegistry([first, second], alwaysTrueEvaluator);
        const reversed = createSettingsRegistry([second, first], alwaysTrueEvaluator);

        expect(forward.keys).toEqual(['base.langCode', 'base.uiOpacity', 'base.zoom']);
        expect(reversed.keys).toEqual(forward.keys);
        expect(forward.groups.map((group) => group.id)).toEqual(['g.m', 'g.a', 'g.z']);
        expect(reversed.groups.map((group) => group.id)).toEqual(
            forward.groups.map((group) => group.id)
        );
    });

    it('evaluates conditions through the injected evaluator', () => {
        const evaluator: SettingsConditionEvaluator = {
            match: (expression, settings) =>
                expression === 'config.theme.type == "standard"' &&
                settings.theme.type === 'standard'
        };
        const registry = createSettingsRegistry(
            [
                createContribution({
                    settings: [
                        createSchema({
                            key: 'theme.data.standard.name',
                            type: 'string',
                            default: 'black',
                            category: 'theme',
                            group: 'theme.config',
                            when: {
                                expression: 'config.theme.type == "standard"',
                                disabledReason: '仅在标准主题下可用'
                            }
                        })
                    ]
                })
            ],
            evaluator
        );
        const settings = createTestSettings();

        settings.theme.type = 'standard';
        expect(registry.getEntriesByTab('theme', settings).map((entry) => entry.key)).toContain(
            'theme.data.standard.name'
        );

        settings.theme.type = 'pony';
        expect(registry.getEntriesByTab('theme', settings)).toEqual([]);

        const hiddenEntries = registry.getEntriesByTab('theme', settings, {
            includeConditionallyHidden: true
        });
        expect(hiddenEntries[0]?.disabled).toBe(true);
        expect(hiddenEntries[0]?.disabledReason).toBe('仅在标准主题下可用');
    });

    it('searches by key, tag, feature and modified tokens', () => {
        const registry = createSettingsRegistry(
            [
                createContribution({
                    groups: [createGroup({ label: '界面设置' })],
                    settings: [
                        createSchema({
                            tags: ['zoom'],
                            keywords: ['缩放']
                        }),
                        createSchema({
                            key: 'base.uiOpacity',
                            order: 20,
                            tags: ['opacity']
                        })
                    ]
                })
            ],
            alwaysTrueEvaluator
        );
        const settings = createTestSettings();
        settings.base.uiOpacity = 0.5;

        expect(registry.searchEntries('@id:base.zoom', settings).get('base')?.[0]?.key).toBe(
            'base.zoom'
        );
        expect(registry.searchEntries('@tag:opacity', settings).get('base')?.[0]?.key).toBe(
            'base.uiOpacity'
        );
        expect(registry.searchEntries('@feature:界面设置', settings).get('base')?.length).toBe(2);
        expect(registry.searchEntries('缩放', settings).get('base')?.[0]?.key).toBe('base.zoom');
        expect(
            registry
                .searchEntries('@modified', settings)
                .get('base')
                ?.map((entry) => entry.key)
        ).toEqual(['base.uiOpacity']);
        expect(registry.searchEntries('', settings).size).toBe(0);
        expect(
            registry.getSearchResultCount(registry.searchEntries('@tag:opacity', settings))
        ).toBe(1);
    });

    it('builds config-prefixed context snapshots from registry keys', () => {
        const registry = createSettingsRegistry([createContribution()], alwaysTrueEvaluator);
        const settings = createTestSettings();

        expect(registry.createSettingsContextSnapshot(settings)).toEqual({
            'config.base.zoom': settings.base.zoom
        });
    });
});

describe('registry value helpers', () => {
    it('normalizes numbers with bounds and enums with defaults', () => {
        const numberSchema = createSchema({ minimum: 0.1, maximum: 1 });
        const enumSchema = createSchema({
            key: 'theme.type',
            type: 'string',
            default: 'standard',
            enum: ['standard', 'pony']
        });

        expect(normalizeSettingValue(numberSchema, 999)).toBe(1);
        expect(normalizeSettingValue(numberSchema, 'abc')).toBe(1);
        expect(normalizeSettingValue(enumSchema, 'unknown')).toBe('standard');
        expect(normalizeSettingValue(enumSchema, 'pony')).toBe('pony');
    });

    it('sets nested values without mutating sibling branches', () => {
        const target = { theme: { type: 'standard', effects: 'none' } };
        setNestedValue(target as unknown as Record<string, unknown>, 'theme.type', 'pony');

        expect(target.theme.type).toBe('pony');
        expect(target.theme.effects).toBe('none');
    });
});
