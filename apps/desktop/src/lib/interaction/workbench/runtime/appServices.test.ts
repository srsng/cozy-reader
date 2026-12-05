import { describe, expect, it, vi, beforeEach } from 'vitest';
import { writable } from 'svelte/store';
import { createDefaultAppState } from '$lib/state/app-state';
import {
    createTestCommandContext,
    createTestSettings,
    getStoreValue,
    setAppContextState
} from '$lib/testing';
import { ContextKey } from '$lib/interaction/kernel/context';
import { ModifierKey, KeybindingManager } from '$lib/interaction/kernel/keybindings';
import { MenuId, type MenuContribution } from '$lib/interaction/kernel/menus';
import { defineInteractionContribution } from '$lib/interaction/contributions';
import { toDisposable } from '$lib/utils/disposable';
import { WORKBENCH_RUNTIME, createAppServices } from './appServices';
import type { CommandContext } from '$lib/interaction/contributions';

const { createDefaultCommandContextMock } = vi.hoisted(() => ({
    createDefaultCommandContextMock: vi.fn()
}));

vi.mock('../adapters/defaultCommandContext', () => ({
    createDefaultCommandContext: createDefaultCommandContextMock
}));

describe('createAppServices', () => {
    beforeEach(() => {
        createDefaultCommandContextMock.mockReset();
    });

    it('assembles default app interaction services through the workbench runtime', async () => {
        const { context, appState, userSettings } = createTestCommandContext({
            projectAppContext: true
        });
        createDefaultCommandContextMock.mockReturnValue(context);

        const services = createAppServices({
            appState,
            userSettings
        });

        try {
            expect(createDefaultCommandContextMock).toHaveBeenCalledOnce();
            expect(services.runtime.keybindingManager).toBeInstanceOf(KeybindingManager);
            await expect(
                services.facade.executeCommandDetailed({ commandId: 'window.restoreState' })
            ).resolves.toMatchObject({ status: 'completed' });
            expect(context.window.restoreState).toHaveBeenCalledOnce();
            expect(services.facade.inspectCommand({ commandId: 'zoom.in' }).ok).toBe(true);
            expect(
                services.runtime.menuService.getItem(MenuId.CommandPalette, 'zoom.in')
            ).toBeDefined();
            expect(
                services.facade.commandPaletteQuery.getItems().some((item) => item.id === 'zoom.in')
            ).toBe(true);
            expect(services.facade.titleBarQuery.getContribution('navigate.home')?.kind).toBe(
                'menu'
            );
        } finally {
            services.dispose();
        }
    });

    it('projects app context and wires default actions through the workbench runtime', async () => {
        const { context, appState, userSettings } = createTestCommandContext({
            projectAppContext: true
        });
        createDefaultCommandContextMock.mockReturnValue(context);

        const services = createAppServices({
            appState,
            userSettings
        });

        try {
            setAppContextState(appState, ContextKey.WindowDevtoolsAvailable, true);

            await expect(
                services.facade.executeCommandDetailed({ commandId: 'zoom.in' })
            ).resolves.toMatchObject({ status: 'completed' });
            expect(getStoreValue(userSettings).base.zoom).toBe(1.0625);
            expect(
                services.runtime.menuService
                    .getVisibleItems(MenuId.CommandPalette)
                    .some((item) => item.id === 'window.toggleDevtools')
            ).toBe(true);
        } finally {
            services.dispose();
        }
    });

    it('exposes thin command inspection and detailed execution facade methods', async () => {
        const { context, appState, userSettings } = createTestCommandContext({
            projectAppContext: true
        });
        createDefaultCommandContextMock.mockReturnValue(context);

        const services = createAppServices({
            appState,
            userSettings
        });

        try {
            expect(services.facade.inspectCommand({ commandId: 'zoom.in' })).toMatchObject({
                ok: true,
                referencedContextKeys: []
            });
            await expect(
                services.facade.executeCommandDetailed({ commandId: 'zoom.in' })
            ).resolves.toMatchObject({
                status: 'completed'
            });
            expect(getStoreValue(userSettings).base.zoom).toBe(1.0625);
            expect(services.facade.inspectCommand({ commandId: 'missing.command' })).toMatchObject({
                ok: false,
                reasonCode: 'missing_command'
            });
            const zoomMenu = services.runtime.menuService.getItem(
                MenuId.CommandPalette,
                'zoom.in'
            ) as MenuContribution;
            await expect(
                services.facade.executeMenuContributionDetailed(zoomMenu)
            ).resolves.toMatchObject({
                source: 'command',
                commandResult: {
                    status: 'completed'
                }
            });
        } finally {
            services.dispose();
        }
    });

    it('exposes runtime-only raw services for bootstrap consumers', async () => {
        const { context, appState, userSettings } = createTestCommandContext({
            projectAppContext: true
        });
        createDefaultCommandContextMock.mockReturnValue(context);

        const services = createAppServices({
            appState,
            userSettings
        });

        try {
            expect(WORKBENCH_RUNTIME.description).toBe('InteractionWorkbenchRuntime');
            expect(services.runtime.contextKeys).toBeDefined();
            expect(services.runtime.commandRouter).toBeDefined();
            expect('runtime' in services.facade).toBe(false);
            expect('commandRouter' in services.facade).toBe(false);
            expect('keybindingManager' in services.facade).toBe(false);
            expect(['short', 'cutQuery'].join('') in services.facade).toBe(false);
            expect('keybindingQuery' in services.facade).toBe(false);
            expect(services.runtime.keybindingManager.trigger('zoom.in')).toBe(true);
            await Promise.resolve();
            expect(getStoreValue(userSettings).base.zoom).toBe(1.0625);
            const focusUpdater = vi.fn();
            const disposable =
                services.runtime.keybindingManager.setTextInputFocusUpdater(focusUpdater);
            disposable.dispose();
        } finally {
            services.dispose();
        }
    });

    it('exposes only a narrow keybinding dispatch facade for iframe bridges', async () => {
        const { context, appState, userSettings } = createTestCommandContext({
            projectAppContext: true
        });
        createDefaultCommandContextMock.mockReturnValue(context);

        const services = createAppServices({
            appState,
            userSettings
        });

        try {
            const dispatchKeyboardEvent = vi.spyOn(
                services.runtime.keybindingManager,
                'dispatchKeyboardEvent'
            );
            const event = { key: 'Escape' } as KeyboardEvent;

            services.facade.dispatchKeybindingEvent(event);

            expect(dispatchKeyboardEvent).toHaveBeenCalledWith(event);
        } finally {
            services.dispose();
        }
    });

    it('registers scoped commands, menus, keybindings, and projections through workbench contributions', async () => {
        const { context, appState, userSettings } = createTestCommandContext({
            projectAppContext: true
        });
        const { context: scopedContext } = createTestCommandContext({ projectAppContext: true });
        createDefaultCommandContextMock.mockReturnValue(context);
        const contributionDisposed = vi.fn();
        const services = createAppServices({
            appState,
            userSettings
        });

        try {
            const scopeDisposable = services.runtime.registerCommandScope(
                'panel',
                () => scopedContext
            );
            const contributionDisposable = services.runtime.registerContribution(
                defineInteractionContribution({
                    id: 'panel.test',
                    register(builder) {
                        builder.addCommands('panel', [
                            {
                                id: 'panel.test.command',
                                run: async (commandContext: CommandContext) => {
                                    await commandContext.window.restoreState();
                                }
                            }
                        ]);
                        builder.addMenus([
                            {
                                id: 'panel.test.command',
                                menu: MenuId.CommandPalette,
                                title: 'Panel Test',
                                category: 'application',
                                invocation: {
                                    scope: 'panel',
                                    commandId: 'panel.test.command'
                                }
                            }
                        ]);
                        builder.addKeybindings([
                            {
                                id: 'panel.test.command',
                                name: 'Panel Test',
                                description: 'Panel Test',
                                combination: { key: 'f9', modifiers: [ModifierKey.Alt] },
                                source: 'feature',
                                commandScope: 'panel',
                                commandId: 'panel.test.command'
                            }
                        ]);
                        builder.addContextProjection({
                            id: 'panel.test',
                            getSnapshot: () => ({ 'panel.test.enabled': true })
                        });

                        return toDisposable(contributionDisposed);
                    }
                })
            );

            expect(
                await services.runtime.commandRouter.executeInvocationDetailed({
                    scope: 'panel',
                    commandId: 'panel.test.command'
                })
            ).toMatchObject({ status: 'completed' });
            expect(scopedContext.window.restoreState).toHaveBeenCalledOnce();
            expect(
                services.runtime.menuService.getItem(MenuId.CommandPalette, 'panel.test.command')
            ).toBeDefined();
            expect(
                services.runtime.keybindingManager.getKeybindingsForInvocation({
                    scope: 'panel',
                    commandId: 'panel.test.command'
                })
            ).toHaveLength(1);
            expect(services.runtime.contextKeys.get('panel.test.enabled')).toBe(true);

            contributionDisposable.dispose();

            expect(
                services.runtime.menuService.getItem(MenuId.CommandPalette, 'panel.test.command')
            ).toBeUndefined();
            expect(
                services.runtime.keybindingManager.getKeybindingsForInvocation({
                    scope: 'panel',
                    commandId: 'panel.test.command'
                })
            ).toHaveLength(0);
            expect(services.runtime.contextKeys.get('panel.test.enabled')).toBeUndefined();
            expect(contributionDisposed).toHaveBeenCalledOnce();

            scopeDisposable.dispose();
        } finally {
            services.dispose();
        }
    });
});
