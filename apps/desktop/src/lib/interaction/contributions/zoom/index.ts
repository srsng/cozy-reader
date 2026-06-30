import * as z from 'zod';
import type { CommandSpec } from '$lib/interaction/kernel/commands';
import { ModifierKey } from '$lib/interaction/kernel/keybindings';
import { MenuId } from '$lib/interaction/kernel/menus';
import { defineActions, defineKnownAction, registerActionDefinitions } from '../actionManifest';
import { DEFAULT_ZOOM, ZOOM_STEP, getStoreValue, setZoom } from '../commandHelpers';
import { defineInteractionContribution } from '../types';

const noArgsSchema = z.tuple([]);

declare module '$lib/interaction/kernel/commands/types' {
    interface CommandRegistry {
        'zoom.in': CommandSpec<[], void>;
        'zoom.out': CommandSpec<[], void>;
        'zoom.reset': CommandSpec<[], void>;
    }
}

export const zoomActionDefinitions = defineActions([
    defineKnownAction({
        id: 'zoom.in',
        title: '放大',
        description: '增加应用程序缩放比例',
        category: 'zoom',
        keywords: ['zoom', '放大'],
        command: {
            argsSchema: noArgsSchema,
            run: (context) => {
                const settings = getStoreValue(context.userSettings);
                setZoom(context, settings.base.zoom + ZOOM_STEP);
            }
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 200,
                defaultShortcut: 'Ctrl+=',
                keepOpen: true
            }
        ],
        keybindings: [
            {
                combination: { key: '=', modifiers: [ModifierKey.Ctrl] },
                allowWhenCommandPaletteOpen: true
            }
        ]
    }),
    defineKnownAction({
        id: 'zoom.out',
        title: '缩小',
        description: '减少应用程序缩放比例',
        category: 'zoom',
        keywords: ['zoom', '缩小'],
        command: {
            argsSchema: noArgsSchema,
            run: (context) => {
                const settings = getStoreValue(context.userSettings);
                setZoom(context, settings.base.zoom - ZOOM_STEP);
            }
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 201,
                defaultShortcut: 'Ctrl+-',
                keepOpen: true
            }
        ],
        keybindings: [
            {
                combination: { key: '-', modifiers: [ModifierKey.Ctrl] },
                allowWhenCommandPaletteOpen: true
            }
        ]
    }),
    defineKnownAction({
        id: 'zoom.reset',
        title: '重置缩放',
        description: '重置应用程序缩放比例为100%',
        category: 'zoom',
        keywords: ['zoom', '重置'],
        command: {
            argsSchema: noArgsSchema,
            run: (context) => setZoom(context, DEFAULT_ZOOM)
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 202,
                defaultShortcut: 'Ctrl+0',
                keepOpen: true
            }
        ],
        keybindings: [
            {
                combination: { key: '0', modifiers: [ModifierKey.Ctrl] },
                allowWhenCommandPaletteOpen: true
            }
        ]
    })
]);

export const zoomContribution = defineInteractionContribution({
    id: 'zoom',
    register(builder) {
        registerActionDefinitions(builder, zoomActionDefinitions);
    }
});
