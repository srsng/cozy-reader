import * as z from 'zod';
import { ContextKey } from '$lib/interaction/kernel/context';
import { ModifierKey } from '$lib/interaction/kernel/keybindings';
import type { CommandSpec } from '$lib/interaction/kernel/commands';
import { setAppCommandPaletteOpen, toggleAppCommandPaletteOpen } from '$lib/stores/appState';
import { defineActions, defineKnownAction, registerActionDefinitions } from '../actionManifest';
import { defineInteractionContribution } from '../types';

const noArgsSchema = z.tuple([]);

declare module '$lib/interaction/kernel/commands/types' {
    interface CommandRegistry {
        'app.showCommands': CommandSpec<[], void>;
        'app.closeCommands': CommandSpec<[], void>;
    }
}

export const appShellActionDefinitions = defineActions([
    defineKnownAction({
        id: 'app.showCommands',
        title: '切换命令面板',
        description: '打开或关闭命令面板',
        category: 'application',
        keywords: ['command', 'palette', '命令面板'],
        command: {
            argsSchema: noArgsSchema,
            run: (context) => {
                toggleAppCommandPaletteOpen(context.appState);
            }
        },
        keybindings: [
            {
                id: 'app.show-commands',
                combination: { key: 'p', modifiers: [ModifierKey.Ctrl] },
                allowInTextInput: true,
                allowWhenDialogOpen: true,
                allowWhenCommandPaletteOpen: true
            },
            {
                id: 'app.show-commands-f1',
                combination: { key: 'f1', modifiers: [] },
                allowInTextInput: true,
                allowWhenDialogOpen: true,
                allowWhenCommandPaletteOpen: true
            }
        ]
    }),
    defineKnownAction({
        id: 'app.closeCommands',
        title: '关闭命令面板',
        description: '关闭命令面板',
        category: 'application',
        keywords: ['command', 'palette', '命令面板'],
        command: {
            enablement: ContextKey.CommandPaletteOpen,
            argsSchema: noArgsSchema,
            run: (context) => {
                setAppCommandPaletteOpen(context.appState, false);
            }
        },
        keybindings: [
            {
                id: 'app.close-commands',
                combination: { key: 'Esc', modifiers: [] },
                allowInTextInput: true,
                allowWhenDialogOpen: true,
                allowWhenCommandPaletteOpen: true
            }
        ]
    })
]);

export const appShellContribution = defineInteractionContribution({
    id: 'app-shell',
    register(builder) {
        registerActionDefinitions(builder, appShellActionDefinitions);
    }
});
