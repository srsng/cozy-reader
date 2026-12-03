import { describe, expect, it, vi } from 'vitest';
import { CommandService } from '$lib/interaction/kernel/commands';
import { ContextKey, ContextKeyService } from '$lib/interaction/kernel/context';
import { MenuId } from '$lib/interaction/kernel/menus';
import { ModifierKey, type StaticKeybinding } from '$lib/interaction/kernel/keybindings';
import { createAppCommandHarness, setAppContextState } from '$lib/testing';
import type { InteractionBuilder } from './types';
import { defineAction, registerActionDefinitions, type ActionDefinition } from './actionManifest';
import { DisposableStore, type Disposable } from '$lib/utils/disposable';
import type {
    CommandExecutionContext,
    CommandExecutionResult,
    CommandInvocation
} from '$lib/interaction/kernel/commands';

function createServices() {
    return createAppCommandHarness({ registerCommandExecutor: false });
}

type DetailedCommandExecutor = {
    executeInvocationDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
};

function isCommitted(result: CommandExecutionResult): boolean {
    return result.status === 'completed' || result.status === 'intent_committed';
}

async function expectCommitted(
    commandExecutor: DetailedCommandExecutor,
    invocation: CommandInvocation
) {
    expect(isCommitted(await commandExecutor.executeInvocationDetailed(invocation))).toBe(true);
}

async function expectNotCommitted(
    commandExecutor: DetailedCommandExecutor,
    invocation: CommandInvocation
) {
    expect(isCommitted(await commandExecutor.executeInvocationDetailed(invocation))).toBe(false);
}

type ActionTestServices = Pick<
    ReturnType<typeof createServices>,
    'commandService' | 'keybindingManager' | 'menuService'
>;

function registerAction(action: ActionDefinition, services: ActionTestServices): Disposable {
    const disposables = new DisposableStore();
    const builder: InteractionBuilder = {
        addCommands(scope, commands) {
            if (scope !== 'app') {
                throw new Error(`Unexpected test action scope: ${scope}`);
            }
            disposables.add(services.commandService.registerAll(commands as any));
        },
        addMenus(items) {
            disposables.add(services.menuService.registerAll(items));
        },
        addKeybindings(items) {
            disposables.add(services.keybindingManager.registerKeybindings(Array.from(items)));
        },
        addContextProjection() {
            throw new Error('Action manifest tests do not register context projections');
        }
    };

    try {
        registerActionDefinitions(builder, [action]);
        return disposables;
    } catch (error) {
        disposables.dispose();
        throw error;
    }
}

function registerScopedAction(
    action: ActionDefinition,
    services: ActionTestServices,
    commandScope: string,
    commandService: CommandService<any>
): Disposable {
    const disposables = new DisposableStore();
    const builder: InteractionBuilder = {
        addCommands(scope, commands) {
            if (scope !== commandScope) {
                throw new Error(`Unexpected test action scope: ${scope}`);
            }
            disposables.add(commandService.registerAll(commands as any));
        },
        addMenus(items) {
            disposables.add(services.menuService.registerAll(items));
        },
        addKeybindings(items) {
            disposables.add(services.keybindingManager.registerKeybindings(Array.from(items)));
        },
        addContextProjection() {
            throw new Error('Action manifest tests do not register context projections');
        }
    };

    try {
        registerActionDefinitions(builder, [action], { commandScope });
        return disposables;
    } catch (error) {
        disposables.dispose();
        throw error;
    }
}

describe('registerAction', () => {
    it('registers command, menu contribution, and keybinding together', async () => {
        const { commandService, menuService, keybindingManager } = createServices();
        const run = vi.fn();
        const action: ActionDefinition = {
            id: 'zoom.in',
            title: '放大',
            description: '增加缩放',
            category: 'zoom',
            keywords: ['zoom'],
            command: { run },
            menus: [
                {
                    menu: MenuId.CommandPalette,
                    order: 1
                }
            ],
            keybindings: [
                {
                    combination: { key: '=', modifiers: [ModifierKey.Ctrl] }
                }
            ]
        };

        registerAction(action, { commandService, menuService, keybindingManager });

        await expectCommitted(commandService, { commandId: 'zoom.in' });
        expect(run).toHaveBeenCalledOnce();
        expect(menuService.getVisibleItems(MenuId.CommandPalette)[0].title).toBe('放大');
        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'zoom.in' })
        ).toHaveLength(1);
    });

    it('disposes all contributions registered by an action', async () => {
        const { commandService, menuService, keybindingManager } = createServices();
        const action: ActionDefinition = {
            id: 'zoom.in',
            title: '放大',
            category: 'zoom',
            command: { run: vi.fn() },
            menus: [
                {
                    menu: MenuId.CommandPalette
                }
            ],
            keybindings: [
                {
                    combination: { key: '=', modifiers: [ModifierKey.Ctrl] }
                }
            ]
        };

        const disposable = registerAction(action, {
            commandService,
            menuService,
            keybindingManager
        });
        disposable.dispose();

        await expectNotCommitted(commandService, { commandId: 'zoom.in' });
        expect(menuService.getVisibleItems(MenuId.CommandPalette)).toHaveLength(0);
        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'zoom.in' })
        ).toHaveLength(0);
    });

    it('registers commands, keybindings, and menus in query-safe order', () => {
        const calls: string[] = [];
        const exposedKeybindings: StaticKeybinding[] = [];
        const action: ActionDefinition = {
            id: 'zoom.in',
            title: '放大',
            category: 'zoom',
            command: { run: vi.fn() },
            menus: [
                {
                    menu: MenuId.CommandPalette
                }
            ],
            keybindings: [
                {
                    combination: { key: '=', modifiers: [ModifierKey.Ctrl] }
                }
            ]
        };

        registerActionDefinitions(
            {
                addCommands() {
                    calls.push('commands');
                },
                addKeybindings(items) {
                    calls.push('keybindings');
                    exposedKeybindings.push(...items);
                },
                addMenus(items) {
                    calls.push('menus');
                    expect(items).toHaveLength(1);
                    expect(
                        exposedKeybindings.some(
                            (keybinding) => keybinding.commandId === 'zoom.in'
                        )
                    ).toBe(true);
                },
                addContextProjection() {}
            },
            [action]
        );

        expect(calls).toEqual(['commands', 'keybindings', 'menus']);
    });

    it('rolls back command registration when menu registration fails', () => {
        const { commandService, menuService, keybindingManager } = createServices();
        const firstAction: ActionDefinition = {
            id: 'zoom.in',
            title: '放大',
            category: 'zoom',
            command: { run: vi.fn() },
            menus: [{ menu: MenuId.CommandPalette }]
        };
        const secondAction: ActionDefinition = {
            id: 'zoom.out',
            title: '缩小',
            category: 'zoom',
            command: { run: vi.fn() },
            menus: [{ id: 'zoom.in', menu: MenuId.CommandPalette }],
            keybindings: [{ combination: { key: '-', modifiers: [ModifierKey.Ctrl] } }]
        };

        registerAction(firstAction, { commandService, menuService, keybindingManager });

        expect(() =>
            registerAction(secondAction, { commandService, menuService, keybindingManager })
        ).toThrow('Overwriting menu contribution: commandPalette:zoom.in');

        expect(commandService.findCommand('zoom.out')).toBeUndefined();
        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'zoom.out' })
        ).toHaveLength(0);
    });

    it('adds text input, dialog, and command palette guards to action keybindings by default', () => {
        const { commandService, menuService, keybindingManager, context } = createServices();
        keybindingManager.setContextKeyService(context.contextKeys);
        const action: ActionDefinition = {
            id: 'window.toggleDevtools',
            title: '打开开发者工具',
            category: 'window',
            command: {
                enablement: ContextKey.WindowDevtoolsAvailable,
                run: vi.fn()
            },
            keybindings: [
                {
                    combination: { key: 'i', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] }
                }
            ]
        };

        registerAction(action, { commandService, menuService, keybindingManager });
        setAppContextState(context.appState, ContextKey.WindowDevtoolsAvailable, true);
        setAppContextState(context.appState, ContextKey.TextInputFocus, false);
        setAppContextState(context.appState, ContextKey.DialogOpen, false);
        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, false);

        const combination = { key: 'i', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] };
        expect(keybindingManager.inspect(combination).matched?.commandId).toBe(
            'window.toggleDevtools'
        );

        setAppContextState(context.appState, ContextKey.TextInputFocus, true);
        expect(keybindingManager.inspect(combination).matched).toBeNull();

        setAppContextState(context.appState, ContextKey.TextInputFocus, false);
        setAppContextState(context.appState, ContextKey.DialogOpen, true);
        expect(keybindingManager.inspect(combination).matched).toBeNull();

        setAppContextState(context.appState, ContextKey.DialogOpen, false);
        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, true);
        expect(keybindingManager.inspect(combination).matched).toBeNull();
    });

    it('can opt action keybindings into command palette execution', () => {
        const { commandService, menuService, keybindingManager, context } = createServices();
        keybindingManager.setContextKeyService(context.contextKeys);
        const action: ActionDefinition = {
            id: 'zoom.in',
            title: '放大',
            category: 'zoom',
            command: { run: vi.fn() },
            keybindings: [
                {
                    combination: { key: '=', modifiers: [ModifierKey.Ctrl] },
                    allowWhenCommandPaletteOpen: true
                }
            ]
        };

        registerAction(action, { commandService, menuService, keybindingManager });
        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, true);
        setAppContextState(context.appState, ContextKey.TextInputFocus, true);

        expect(
            keybindingManager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched
                ?.commandId
        ).toBe('zoom.in');

        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, false);

        expect(
            keybindingManager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched
        ).toBeNull();
    });

    it('adds command scope to menu and keybinding invocations', async () => {
        const { commandRouter, commandService, context, menuService, keybindingManager } =
            createServices();
        const readerCommandService = new CommandService(context);
        commandRouter.registerScope('reader', readerCommandService);
        const run = vi.fn();
        const action: ActionDefinition = {
            id: 'reader.page.next',
            title: '下一页',
            category: 'reader',
            command: { run },
            menus: [{ menu: MenuId.CommandPalette }],
            keybindings: [
                {
                    combination: { key: 'Right', modifiers: [] }
                }
            ]
        };

        registerScopedAction(
            action,
            { commandService, menuService, keybindingManager },
            'reader',
            readerCommandService
        );

        expect(menuService.getItem(MenuId.CommandPalette, 'reader.page.next')?.invocation).toEqual({
            scope: 'reader',
            commandId: 'reader.page.next',
            payload: undefined,
            args: undefined
        });
        expect(
            keybindingManager.getKeybindingsForInvocation({
                scope: 'reader',
                commandId: 'reader.page.next'
            })
        ).toHaveLength(1);
        await expectCommitted(commandRouter, { scope: 'reader', commandId: action.id });
        expect(run).toHaveBeenCalledOnce();
    });

    it('registers scoped actions with a non-app command context', async () => {
        type PanelContext = CommandExecutionContext & {
            panel: {
                reveal: () => void;
            };
        };
        const panel = {
            reveal: vi.fn()
        };
        const context: PanelContext = {
            contextKeys: new ContextKeyService(),
            panel
        };
        const commandService = new CommandService(context);
        const menus = vi.fn();
        const keybindings = vi.fn();
        const action = defineAction<PanelContext>({
            id: 'panel.reveal',
            title: '显示面板',
            category: 'panel',
            command: {
                run: (commandContext) => commandContext.panel.reveal()
            }
        });

        registerActionDefinitions(
            {
                addCommands(scope, commands) {
                    expect(scope).toBe('panel');
                    commandService.registerAll(commands);
                },
                addMenus: menus,
                addKeybindings: keybindings,
                addContextProjection() {}
            },
            [action],
            { commandScope: 'panel' }
        );

        await expectCommitted(commandService, { commandId: 'panel.reveal' });
        expect(panel.reveal).toHaveBeenCalledOnce();
    });

    it('accepts externally owned menu categories without declaring them as global features', () => {
        const { commandService, menuService, keybindingManager } = createServices();
        const action: ActionDefinition = {
            id: 'plugin.custom.run',
            title: '外部功能',
            category: 'plugin.custom',
            command: { run: vi.fn() },
            menus: [{ menu: MenuId.CommandPalette }]
        };

        registerAction(action, { commandService, menuService, keybindingManager });

        expect(menuService.getItem(MenuId.CommandPalette, 'plugin.custom.run')?.category).toBe(
            'plugin.custom'
        );
    });

    it('merges action requirements into command, menu, and keybinding conditions', async () => {
        const { commandService, menuService, keybindingManager, context } = createServices();
        const action: ActionDefinition = {
            id: 'window.toggleDevtools',
            title: '打开开发者工具',
            category: 'window',
            requires: ContextKey.WindowDevtoolsAvailable,
            command: { run: vi.fn() },
            menus: [{ menu: MenuId.CommandPalette }],
            keybindings: [
                {
                    combination: { key: 'i', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] },
                    allowWhenCommandPaletteOpen: true
                }
            ]
        };

        registerAction(action, { commandService, menuService, keybindingManager });
        const combination = { key: 'i', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] };

        setAppContextState(context.appState, ContextKey.WindowDevtoolsAvailable, false);
        await expectNotCommitted(commandService, { commandId: 'window.toggleDevtools' });
        expect(menuService.getVisibleItems(MenuId.CommandPalette)).toHaveLength(0);
        expect(keybindingManager.inspect(combination).matched).toBeNull();

        setAppContextState(context.appState, ContextKey.WindowDevtoolsAvailable, true);
        await expectCommitted(commandService, { commandId: 'window.toggleDevtools' });
        expect(menuService.getVisibleItems(MenuId.CommandPalette)).toHaveLength(1);
        expect(keybindingManager.inspect(combination).matched?.commandId).toBe(
            'window.toggleDevtools'
        );
    });

    it('keeps action requirements when keybindings define their own conditions', () => {
        const { commandService, menuService, keybindingManager, context } = createServices();
        keybindingManager.setContextKeyService(context.contextKeys);
        const action: ActionDefinition = {
            id: 'window.toggleDevtools',
            title: '打开开发者工具',
            category: 'window',
            requires: ContextKey.WindowDevtoolsAvailable,
            command: { run: vi.fn() },
            keybindings: [
                {
                    combination: { key: 'i', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] },
                    when: ContextKey.CommandPaletteOpen,
                    allowWhenCommandPaletteOpen: true
                }
            ]
        };

        registerAction(action, { commandService, menuService, keybindingManager });
        const combination = { key: 'i', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] };

        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, true);
        setAppContextState(context.appState, ContextKey.WindowDevtoolsAvailable, false);
        expect(keybindingManager.inspect(combination).matched).toBeNull();

        setAppContextState(context.appState, ContextKey.WindowDevtoolsAvailable, true);
        expect(keybindingManager.inspect(combination).matched?.commandId).toBe(
            'window.toggleDevtools'
        );
    });

    it('selects platform-specific keybinding combinations', () => {
        const { commandService, menuService, keybindingManager } = createServices();
        const action: ActionDefinition = {
            id: 'navigate.settings',
            title: '打开设置',
            category: 'navigation',
            command: { run: vi.fn() },
            keybindings: [
                {
                    combination: { key: ',', modifiers: [ModifierKey.Ctrl] },
                    platforms: {
                        macos: { key: ',', modifiers: [ModifierKey.Meta] }
                    }
                }
            ]
        };

        const disposable = new DisposableStore();
        registerActionDefinitions(
            {
                addCommands(_scope, commands) {
                    disposable.add(commandService.registerAll(commands as any));
                },
                addMenus(items) {
                    disposable.add(menuService.registerAll(items));
                },
                addKeybindings(items) {
                    disposable.add(keybindingManager.registerKeybindings(Array.from(items)));
                },
                addContextProjection() {}
            },
            [action],
            { platform: 'macos' }
        );

        expect(
            keybindingManager.inspect({ key: ',', modifiers: [ModifierKey.Ctrl] }).matched
        ).toBeNull();
        expect(
            keybindingManager.inspect({ key: ',', modifiers: [ModifierKey.Meta] }).matched
                ?.commandId
        ).toBe('navigate.settings');
    });

    it('skips platform-disabled keybindings', () => {
        const { commandService, menuService, keybindingManager } = createServices();
        const action: ActionDefinition = {
            id: 'navigate.settings',
            title: '打开设置',
            category: 'navigation',
            command: { run: vi.fn() },
            keybindings: [
                {
                    combination: { key: ',', modifiers: [ModifierKey.Ctrl] },
                    platforms: { linux: false }
                }
            ]
        };

        registerActionDefinitions(
            {
                addCommands(_scope, commands) {
                    commandService.registerAll(commands as any);
                },
                addMenus(items) {
                    menuService.registerAll(items);
                },
                addKeybindings(items) {
                    keybindingManager.registerKeybindings(Array.from(items));
                },
                addContextProjection() {}
            },
            [action],
            { platform: 'linux' }
        );

        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'navigate.settings' })
        ).toHaveLength(0);
    });
});
