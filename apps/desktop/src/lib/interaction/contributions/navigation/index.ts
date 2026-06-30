import * as z from 'zod';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { CommandSpec } from '$lib/interaction/kernel/commands';
import { ModifierKey } from '$lib/interaction/kernel/keybindings';
import { MenuId } from '$lib/interaction/kernel/menus';
import type { BgSettingsTab, SettingsTab } from '$lib/utils/route.svelte';
import { defineActions, defineKnownAction, registerActionDefinitions } from '../actionManifest';
import { defineInteractionContribution } from '../types';

const noArgsSchema = z.tuple([]);
const settingsTabSchema = z.enum(['base', 'theme', 'reader']);
const backgroundSettingsTabSchema = z.enum(['golbal', 'overlay', 'custom']);
const settingsNavigationArgsSchema = z
    .union([
        z.tuple([]),
        z.tuple([settingsTabSchema]),
        z.tuple([z.object({ tab: settingsTabSchema.optional() }).optional()])
    ])
    .transform((args): [SettingsTab?] => {
        const payload = args[0];
        if (typeof payload === 'string') return [payload];
        return [payload?.tab];
    }) as StandardSchemaV1<unknown, [SettingsTab?]>;
const backgroundSettingsNavigationArgsSchema = z
    .union([
        z.tuple([]),
        z.tuple([backgroundSettingsTabSchema]),
        z.tuple([z.object({ tab: backgroundSettingsTabSchema.optional() }).optional()])
    ])
    .transform((args): [BgSettingsTab?] => {
        const payload = args[0];
        if (typeof payload === 'string') return [payload];
        return [payload?.tab];
    }) as StandardSchemaV1<unknown, [BgSettingsTab?]>;

declare module '$lib/interaction/kernel/commands/types' {
    interface CommandRegistry {
        'navigate.home': CommandSpec<[], void>;
        'navigate.back': CommandSpec<[], void>;
        'navigate.settings': CommandSpec<[SettingsTab?], void>;
        'navigate.backgroundSettings': CommandSpec<[BgSettingsTab?], void>;
    }
}

export const navigationActionDefinitions = defineActions([
    defineKnownAction({
        id: 'navigate.home',
        title: '返回主页',
        description: '导航到主页',
        category: 'navigation',
        keywords: ['home', '主页'],
        command: {
            argsSchema: noArgsSchema,
            run: (context) => {
                context.navigation.home();
            }
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 90
            },
            {
                menu: MenuId.TitleBar,
                order: 0
            }
        ]
    }),
    defineKnownAction({
        id: 'navigate.back',
        title: '返回上一页',
        description: '返回历史记录中的上一页',
        category: 'navigation',
        keywords: ['back', '返回'],
        command: {
            argsSchema: noArgsSchema,
            canRun: (context) => context.navigation.canGoBack(),
            run: (context) => {
                context.navigation.back();
            }
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 91
            },
            {
                menu: MenuId.TitleBar,
                order: 99
            }
        ]
    }),
    defineKnownAction({
        id: 'navigate.settings',
        title: '打开设置',
        description: '导航到设置页面',
        category: 'navigation',
        keywords: ['settings', 'preferences', '配置'],
        command: {
            argsSchema: settingsNavigationArgsSchema,
            run: (context, tab?: SettingsTab) => {
                context.navigation.settings(tab);
            }
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 100,
                defaultShortcut: 'Ctrl+,'
            },
            {
                menu: MenuId.TitleBar,
                order: 1
            }
        ],
        keybindings: [
            {
                combination: { key: ',', modifiers: [ModifierKey.Ctrl] }
            }
        ]
    }),
    defineKnownAction({
        id: 'navigate.backgroundSettings',
        title: '打开背景设置',
        description: '导航到背景设置页面',
        category: 'navigation',
        keywords: ['background', '背景设置'],
        command: {
            argsSchema: backgroundSettingsNavigationArgsSchema,
            run: (context, tab?: BgSettingsTab) => {
                context.navigation.backgroundSettings(tab);
            }
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 101
            },
            {
                menu: MenuId.TitleBar,
                order: 2
            }
        ]
    })
]);

export const navigationContribution = defineInteractionContribution({
    id: 'navigation',
    register(builder) {
        registerActionDefinitions(builder, navigationActionDefinitions);
    }
});
