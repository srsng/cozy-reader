import { describe, expect, it, vi } from 'vitest';
import { ContextKey } from '$lib/interaction/kernel/context';
import { MenuId, type MenuContribution, type MenuService } from '$lib/interaction/kernel/menus';
import { ModifierKey } from '$lib/interaction/kernel/keybindings';
import type {
    CommandExecutionResult,
    CommandInvocation,
    CommandPayload
} from '$lib/interaction/kernel/commands';
import {
    createAppCommandHarness,
    getStoreValue,
    registerTestContributions,
    setAppContextState,
    setSettingsContextState
} from '$lib/testing';

function createServices() {
    const harness = createAppCommandHarness({
        registerCommandExecutor: false,
        contextKeys: {
            [ContextKey.WindowDevtoolsAvailable]: true,
            [ContextKey.ThemeEffectBlurAvailable]: true,
            [ContextKey.ThemeEffectMicaAvailable]: true,
            [ContextKey.ThemeEffectAcrylicAvailable]: true
        }
    });

    const defaultActionsDisposable = registerTestContributions(harness);

    return {
        ...harness,
        defaultActionsDisposable
    };
}

type DetailedCommandExecutor = {
    inspectInvocation(invocation: CommandInvocation): { ok: boolean };
    executeInvocationDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
};

function createInvocation(commandId: string, args: CommandPayload[] = []): CommandInvocation {
    return args.length > 0 ? { commandId, args } : { commandId };
}

function isCommitted(result: CommandExecutionResult): boolean {
    return result.status === 'completed' || result.status === 'intent_committed';
}

async function executeCommandDetailed(
    commandService: DetailedCommandExecutor,
    commandId: string,
    ...args: CommandPayload[]
): Promise<CommandExecutionResult> {
    return commandService.executeInvocationDetailed(createInvocation(commandId, args));
}

async function expectCommandCommitted(
    commandService: DetailedCommandExecutor,
    commandId: string,
    ...args: CommandPayload[]
): Promise<void> {
    expect(isCommitted(await executeCommandDetailed(commandService, commandId, ...args))).toBe(
        true
    );
}

async function expectCommandNotCommitted(
    commandService: DetailedCommandExecutor,
    commandId: string,
    ...args: CommandPayload[]
): Promise<void> {
    expect(isCommitted(await executeCommandDetailed(commandService, commandId, ...args))).toBe(
        false
    );
}

async function expectMenuCommitted(
    menuService: MenuService,
    contribution: MenuContribution
): Promise<void> {
    const result = await menuService.executeDetailed(contribution);
    expect(result.source).toBe('command');
    if (result.source !== 'command') throw new Error('Expected command-layer menu result');
    expect(isCommitted(result.commandResult)).toBe(true);
}

describe('default actions', () => {
    it('registers zoom action command, menu item, and keybinding', async () => {
        const { commandService, menuService, keybindingManager, userSettings } = createServices();

        await expectCommandCommitted(commandService, 'zoom.in');
        expect(getStoreValue(userSettings).base.zoom).toBe(1.0625);
        const zoomInContribution = menuService.getItem(MenuId.CommandPalette, 'zoom.in');
        const zoomOutContribution = menuService.getItem(MenuId.CommandPalette, 'zoom.out');
        const zoomResetContribution = menuService.getItem(MenuId.CommandPalette, 'zoom.reset');

        expect(zoomInContribution).toBeDefined();
        expect(zoomInContribution?.keepOpen).toBe(true);
        expect(zoomOutContribution?.keepOpen).toBe(true);
        expect(zoomResetContribution?.keepOpen).toBe(true);
        expect(zoomInContribution?.toggled).toBeUndefined();
        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'zoom.in' })
        ).toHaveLength(1);
    });

    it('allows zoom keybindings while the command palette input is focused', () => {
        const { keybindingManager, appState } = createServices();
        const zoomIn = { key: '=', modifiers: [ModifierKey.Ctrl] };
        const zoomOut = { key: '-', modifiers: [ModifierKey.Ctrl] };
        const zoomReset = { key: '0', modifiers: [ModifierKey.Ctrl] };

        setAppContextState(appState, ContextKey.CommandPaletteOpen, true);
        setAppContextState(appState, ContextKey.TextInputFocus, true);

        expect(keybindingManager.inspect(zoomIn).matched?.commandId).toBe('zoom.in');
        expect(keybindingManager.inspect(zoomOut).matched?.commandId).toBe('zoom.out');
        expect(keybindingManager.inspect(zoomReset).matched?.commandId).toBe('zoom.reset');

        setAppContextState(appState, ContextKey.CommandPaletteOpen, false);

        expect(keybindingManager.inspect(zoomIn).matched).toBeNull();
        expect(keybindingManager.inspect(zoomOut).matched).toBeNull();
        expect(keybindingManager.inspect(zoomReset).matched).toBeNull();
    });

    it('blocks ordinary keybindings while the command palette is open', () => {
        const { keybindingManager, appState } = createServices();
        const openSettings = { key: ',', modifiers: [ModifierKey.Ctrl] };

        expect(keybindingManager.inspect(openSettings).matched?.commandId).toBe(
            'navigate.settings'
        );

        setAppContextState(appState, ContextKey.CommandPaletteOpen, true);

        expect(keybindingManager.inspect(openSettings).matched).toBeNull();
    });

    it('registers navigation action through all contribution channels', async () => {
        const { commandService, menuService, keybindingManager, context } = createServices();

        await expectCommandCommitted(commandService, 'navigate.home');
        expect(context.navigation.home).toHaveBeenCalledOnce();
        await expectCommandCommitted(commandService, 'navigate.settings');
        expect(context.navigation.settings).toHaveBeenCalledWith(undefined);
        await expectCommandCommitted(commandService, 'navigate.settings', 'theme');
        expect(context.navigation.settings).toHaveBeenLastCalledWith('theme');
        await expectCommandCommitted(commandService, 'navigate.backgroundSettings', 'overlay');
        expect(context.navigation.backgroundSettings).toHaveBeenLastCalledWith('overlay');
        expect(
            isCommitted(
                await commandService.executeInvocationDetailed({
                    commandId: 'navigate.settings',
                    payload: { tab: 'reader' }
                })
            )
        ).toBe(true);
        expect(context.navigation.settings).toHaveBeenLastCalledWith('reader');
        expect(
            isCommitted(
                await commandService.executeInvocationDetailed({
                    commandId: 'navigate.settings',
                    payload: { tab: 'invalid' }
                })
            )
        ).toBe(false);
        expect(
            menuService
                .getVisibleItems(MenuId.CommandPalette)
                .some((item) => item.id === 'navigate.settings')
        ).toBe(true);
        expect(menuService.getItem(MenuId.TitleBar, 'navigate.home')).toBeDefined();
        expect(menuService.getItem(MenuId.TitleBar, 'navigate.settings')).toBeDefined();
        expect(menuService.getItem(MenuId.TitleBar, 'navigate.backgroundSettings')).toBeDefined();
        expect(menuService.getItem(MenuId.CommandPalette, 'navigate.settings')?.keepOpen).toBe(
            undefined
        );
        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'navigate.settings' })
        ).toHaveLength(1);
    });

    it('disposes default action commands, menu items, and keybindings', async () => {
        const { commandService, menuService, keybindingManager, defaultActionsDisposable } =
            createServices();

        defaultActionsDisposable.dispose();

        await expectCommandNotCommitted(commandService, 'zoom.in');
        expect(menuService.getItem(MenuId.CommandPalette, 'zoom.in')).toBeUndefined();
        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'zoom.in' })
        ).toHaveLength(0);
    });

    it('registers always-on-top as command, menu item, and keybinding', async () => {
        const { commandService, menuService, keybindingManager, context, userSettings } =
            createServices();

        await expectCommandCommitted(commandService, 'window.toggleAlwaysOnTop');
        expect(getStoreValue(userSettings).base.alwaysOnTop).toBe(true);
        expect(context.window.setAlwaysOnTop).toHaveBeenCalledWith(true);
        expect(
            menuService
                .getVisibleItems(MenuId.CommandPalette)
                .some((item) => item.id === 'window.toggleAlwaysOnTop')
        ).toBe(true);
        expect(
            keybindingManager.getKeybindingsForInvocation({
                commandId: 'window.toggleAlwaysOnTop'
            })
        ).toHaveLength(1);
    });

    it('does not update always-on-top state when toggling fails', async () => {
        const { commandService, context, userSettings } = createServices();
        setSettingsContextState(userSettings, ContextKey.WindowAlwaysOnTop, false);
        vi.mocked(context.window.setAlwaysOnTop).mockRejectedValue(new Error('platform failed'));

        await expect(
            executeCommandDetailed(commandService, 'window.toggleAlwaysOnTop')
        ).resolves.toMatchObject({
            status: 'failed',
            reasonCode: 'handler_error'
        });

        expect(getStoreValue(userSettings).base.alwaysOnTop).toBe(false);
        expect(context.contextKeys.get(ContextKey.WindowAlwaysOnTop)).toBe(false);
    });

    it('reports partial success when always-on-top state commit fails after platform effect', async () => {
        const { commandService, context, userSettings } = createServices();
        const commitError = new Error('settings commit failed');
        setSettingsContextState(userSettings, ContextKey.WindowAlwaysOnTop, false);
        vi.spyOn(userSettings, 'update').mockImplementation(() => {
            throw commitError;
        });

        await expect(
            commandService.executeInvocationDetailed({
                commandId: 'window.setAlwaysOnTop',
                args: [true]
            })
        ).resolves.toMatchObject({
            status: 'partial_success',
            reasonCode: 'partial_success',
            stage: 'post_commit',
            completedSteps: ['runtime_effect'],
            error: commitError
        });
        await expect(
            commandService.executeInvocationDetailed({ commandId: 'window.toggleAlwaysOnTop' })
        ).resolves.toMatchObject({
            status: 'partial_success',
            reasonCode: 'partial_success',
            stage: 'post_commit',
            completedSteps: ['runtime_effect'],
            error: commitError
        });

        expect(context.window.setAlwaysOnTop).toHaveBeenCalledTimes(2);
    });

    it('registers concrete theme effect menu entries for the parameterized action', async () => {
        const { commandService, menuService, context, userSettings } = createServices();

        const blurThemeContribution = menuService
            .getVisibleItems(MenuId.CommandPalette)
            .find((contribution) => contribution.id === 'theme.effects.blur');

        expect(commandService.inspectInvocation({ commandId: 'theme.effects.set' }).ok).toBe(false);
        expect(
            isCommitted(
                await commandService.executeInvocationDetailed({ commandId: 'theme.effects.set' })
            )
        ).toBe(false);
        expect(
            commandService.inspectInvocation({
                commandId: 'theme.effects.set',
                payload: { effect: 'invalid' }
            }).ok
        ).toBe(false);
        expect(
            isCommitted(
                await commandService.executeInvocationDetailed({
                    commandId: 'theme.effects.set',
                    payload: { effect: 'invalid' }
                })
            )
        ).toBe(false);
        expect(blurThemeContribution).toBeDefined();
        await expectMenuCommitted(menuService, blurThemeContribution!);
        expect(getStoreValue(userSettings).theme.effects).toBe('blur');
        // theme.effects 只提交状态；平台效果由 ThemeRuntime 兑现，command 无平台端口。
    });

    it('updates theme effect intent without applying platform effects directly', async () => {
        const { commandService, context, userSettings } = createServices();
        setSettingsContextState(userSettings, ContextKey.ThemeEffects, 'none');

        await expectCommandCommitted(commandService, 'theme.effects.set', 'blur');

        expect(getStoreValue(userSettings).theme.effects).toBe('blur');
        expect(context.contextKeys.get(ContextKey.ThemeEffects)).toBe('blur');
        // theme.effects 只提交状态；平台效果由 ThemeRuntime 兑现，command 无平台端口。
    });

    it('registers window chrome actions in the command palette', async () => {
        const { commandService, menuService, context, appState } = createServices();
        setAppContextState(appState, ContextKey.WindowDevtoolsAvailable, true);

        await expect(
            commandService.executeInvocationDetailed({ commandId: 'window.maximize' })
        ).resolves.toMatchObject({
            status: 'completed',
            stage: 'post_commit'
        });
        expect(context.window.maximize).toHaveBeenCalledOnce();
        expect(context.window.saveState).toHaveBeenCalledOnce();
        await expectCommandCommitted(commandService, 'window.toggleDevtools');
        expect(context.window.toggleDevtools).toHaveBeenCalledOnce();
        expect(
            menuService
                .getVisibleItems(MenuId.CommandPalette)
                .some((item) => item.id === 'window.toggleDevtools')
        ).toBe(true);
    });

    it('reports partial success when window post-commit state save fails', async () => {
        const { commandService, context } = createServices();
        const saveStateError = new Error('save state failed');
        vi.mocked(context.window.saveState).mockRejectedValue(saveStateError);

        await expect(
            commandService.executeInvocationDetailed({ commandId: 'window.maximize' })
        ).resolves.toMatchObject({
            status: 'partial_success',
            reasonCode: 'partial_success',
            stage: 'post_commit',
            completedSteps: ['runtime_effect']
        });
        await expect(
            executeCommandDetailed(commandService, 'window.maximize')
        ).resolves.toMatchObject({
            status: 'partial_success',
            completedSteps: ['runtime_effect']
        });
        expect(context.window.maximize).toHaveBeenCalledTimes(2);
    });

    it('reports post-commit completion for fullscreen and always-on-top detailed commands', async () => {
        const { commandService, context, userSettings } = createServices();
        setSettingsContextState(userSettings, ContextKey.WindowAlwaysOnTop, false);

        await expect(
            commandService.executeInvocationDetailed({ commandId: 'window.toggleFullscreen' })
        ).resolves.toMatchObject({
            status: 'completed',
            stage: 'post_commit'
        });
        await expect(
            commandService.executeInvocationDetailed({
                commandId: 'window.setAlwaysOnTop',
                args: [true]
            })
        ).resolves.toMatchObject({
            status: 'completed',
            stage: 'post_commit'
        });
        expect(context.window.toggleFullscreen).toHaveBeenCalledOnce();
        expect(context.window.saveState).toHaveBeenCalledOnce();
        expect(context.window.setAlwaysOnTop).toHaveBeenCalledWith(true);
        expect(getStoreValue(userSettings).base.alwaysOnTop).toBe(true);
    });

    it('routes refresh keybindings through the window refresh command', () => {
        const { keybindingManager, context, appState } = createServices();
        const ctrlR = { key: 'r', modifiers: [ModifierKey.Ctrl] };
        const f5 = { key: 'f5', modifiers: [] };

        expect(keybindingManager.inspect(ctrlR).matched?.commandId).toBe('window.refresh');
        expect(keybindingManager.inspect(f5).matched?.commandId).toBe('window.refresh');
        expect(
            keybindingManager.getKeybindingsForInvocation({ commandId: 'window.refresh' })
        ).toHaveLength(2);

        setAppContextState(appState, ContextKey.TextInputFocus, true);
        setAppContextState(appState, ContextKey.DialogOpen, true);
        setAppContextState(appState, ContextKey.CommandPaletteOpen, true);

        expect(keybindingManager.inspect(ctrlR).matched?.commandId).toBe('window.refresh');
        expect(keybindingManager.inspect(f5).matched?.commandId).toBe('window.refresh');
    });

    it('hides and disables DevTools when the runtime capability is unavailable', async () => {
        const { commandService, menuService, context, appState } = createServices();
        setAppContextState(appState, ContextKey.WindowDevtoolsAvailable, false);

        expect(commandService.inspectInvocation({ commandId: 'window.toggleDevtools' }).ok).toBe(
            false
        );
        await expectCommandNotCommitted(commandService, 'window.toggleDevtools');
        expect(context.window.toggleDevtools).not.toHaveBeenCalled();
        expect(
            menuService
                .getVisibleItems(MenuId.CommandPalette)
                .some((item) => item.id === 'window.toggleDevtools')
        ).toBe(false);
    });

    it('hides and disables unavailable concrete theme effects', async () => {
        const { commandService, menuService, context, appState } = createServices();
        setAppContextState(appState, ContextKey.ThemeEffectBlurAvailable, false);

        expect(
            menuService
                .getVisibleItems(MenuId.CommandPalette)
                .some((item) => item.id === 'theme.effects.blur')
        ).toBe(false);
        expect(
            commandService.inspectInvocation({
                commandId: 'theme.effects.set',
                args: ['blur']
            }).ok
        ).toBe(false);
        await expectCommandNotCommitted(commandService, 'theme.effects.set', 'blur');
        expect(
            commandService.inspectInvocation({
                commandId: 'theme.effects.set',
                args: ['none']
            }).ok
        ).toBe(true);
    });

    it('toggles the command palette from text inputs, dialogs, and the open palette', async () => {
        const { commandService, keybindingManager, context, appState } = createServices();
        const showCommands = { key: 'p', modifiers: [ModifierKey.Ctrl] };
        const showCommandsF1 = { key: 'f1', modifiers: [] };
        const closeCommands = { key: 'Esc', modifiers: [] };

        expect(context.contextKeys.get(ContextKey.CommandPaletteOpen)).toBe(false);

        await expectCommandCommitted(commandService, 'app.showCommands');
        expect(context.contextKeys.get(ContextKey.CommandPaletteOpen)).toBe(true);

        await expectCommandCommitted(commandService, 'app.showCommands');
        expect(context.contextKeys.get(ContextKey.CommandPaletteOpen)).toBe(false);

        setAppContextState(appState, ContextKey.TextInputFocus, true);
        setAppContextState(appState, ContextKey.DialogOpen, true);

        expect(keybindingManager.inspect(showCommands).matched?.commandId).toBe('app.showCommands');
        expect(keybindingManager.inspect(showCommandsF1).matched?.commandId).toBe(
            'app.showCommands'
        );

        setAppContextState(appState, ContextKey.CommandPaletteOpen, true);

        expect(keybindingManager.inspect(showCommands).matched?.commandId).toBe('app.showCommands');
        expect(keybindingManager.inspect(showCommandsF1).matched?.commandId).toBe(
            'app.showCommands'
        );
        expect(keybindingManager.inspect(closeCommands).matched?.commandId).toBe(
            'app.closeCommands'
        );
    });

    it('lets command palette close keybindings work while text inputs or dialogs are active', () => {
        const { keybindingManager, appState } = createServices();
        const closeCommands = { key: 'Esc', modifiers: [] };

        setAppContextState(appState, ContextKey.TextInputFocus, true);
        setAppContextState(appState, ContextKey.DialogOpen, true);

        setAppContextState(appState, ContextKey.CommandPaletteOpen, true);

        expect(keybindingManager.inspect(closeCommands).matched?.commandId).toBe(
            'app.closeCommands'
        );
    });

    it('registers window titlebar contributions for titlebar buttons', async () => {
        const { menuService, context, userSettings } = createServices();

        const closeContribution = menuService.getItem(MenuId.TitleBar, 'window.close');
        const alwaysOnTopContribution = menuService.getItem(
            MenuId.TitleBar,
            'window.toggleAlwaysOnTop'
        );

        expect(closeContribution).toBeDefined();
        expect(alwaysOnTopContribution).toBeDefined();
        expect(menuService.getItem(MenuId.CommandPalette, 'window.close')).toBeDefined();
        await expectMenuCommitted(menuService, closeContribution!);
        expect(context.window.close).toHaveBeenCalledOnce();
        await expectMenuCommitted(menuService, alwaysOnTopContribution!);
        expect(getStoreValue(userSettings).base.alwaysOnTop).toBe(true);
        expect(context.window.setAlwaysOnTop).toHaveBeenCalledWith(true);
    });

    it('reflects toggled state for window and theme contributions', async () => {
        const { commandService, menuService, context, appState, userSettings } = createServices();

        const alwaysOnTopContribution = menuService.getItem(
            MenuId.TitleBar,
            'window.toggleAlwaysOnTop'
        )!;
        const fullscreenContribution = menuService.getItem(
            MenuId.TitleBar,
            'window.toggleFullscreen'
        )!;
        const micaThemeContribution = menuService.getItem(
            MenuId.CommandPalette,
            'theme.effects.mica'
        )!;

        expect(menuService.isToggled(alwaysOnTopContribution)).toBe(false);
        expect(menuService.isToggled(fullscreenContribution)).toBe(false);
        expect(menuService.isToggled(micaThemeContribution)).toBe(false);

        setSettingsContextState(userSettings, ContextKey.WindowAlwaysOnTop, true);
        setAppContextState(appState, ContextKey.WindowFullscreen, true);
        setSettingsContextState(userSettings, ContextKey.ThemeEffects, 'mica');

        expect(menuService.isToggled(alwaysOnTopContribution)).toBe(true);
        expect(menuService.getDisplayTitle(alwaysOnTopContribution)).toBe('取消置顶');
        expect(menuService.inspect(alwaysOnTopContribution).toggled).toBe(true);
        expect(menuService.isToggled(fullscreenContribution)).toBe(true);
        expect(menuService.getDisplayTitle(fullscreenContribution)).toBe('退出全屏');
        expect(menuService.isToggled(micaThemeContribution)).toBe(true);
    });

    it('clamps zoom through the settings command port before committing', async () => {
        const { commandService, userSettings } = createServices();

        for (let i = 0; i < 80; i += 1) {
            await expectCommandCommitted(commandService, 'zoom.in');
        }
        expect(getStoreValue(userSettings).base.zoom).toBe(4);

        for (let i = 0; i < 100; i += 1) {
            await expectCommandCommitted(commandService, 'zoom.out');
        }
        expect(getStoreValue(userSettings).base.zoom).toBe(0.375);

        await expectCommandCommitted(commandService, 'zoom.reset');
        expect(getStoreValue(userSettings).base.zoom).toBe(1);
    });

    it('does not commit always-on-top state when the platform call fails', async () => {
        const { commandService, context, userSettings } = createServices();
        setSettingsContextState(userSettings, ContextKey.WindowAlwaysOnTop, false);
        vi.mocked(context.window.setAlwaysOnTop).mockRejectedValue(new Error('platform failed'));

        await expect(
            executeCommandDetailed(commandService, 'window.setAlwaysOnTop', true)
        ).resolves.toMatchObject({
            status: 'failed',
            reasonCode: 'handler_error',
            stage: 'runtime_effect'
        });

        expect(getStoreValue(userSettings).base.alwaysOnTop).toBe(false);
        expect(context.contextKeys.get(ContextKey.WindowAlwaysOnTop)).toBe(false);
    });

    it('routes app-shell commands through the narrow appShell port', async () => {
        const { commandService, context, appState } = createServices();
        const toggleSpy = vi.spyOn(context.appShell, 'toggleCommandPaletteOpen');
        const setSpy = vi.spyOn(context.appShell, 'setCommandPaletteOpen');

        await expectCommandCommitted(commandService, 'app.showCommands');
        expect(toggleSpy).toHaveBeenCalledOnce();
        expect(getStoreValue(appState).ui.commandPaletteOpen).toBe(true);

        await expectCommandCommitted(commandService, 'app.closeCommands');
        expect(setSpy).toHaveBeenCalledWith(false);
        expect(getStoreValue(appState).ui.commandPaletteOpen).toBe(false);
    });
});
