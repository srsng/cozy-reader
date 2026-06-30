import type { Writable } from 'svelte/store';
import type { UserSettings } from '$lib/settings';
import type { AppState } from '$lib/state/app-state';
import { registerAppContextProjection } from '$lib/state/contextSnapshot';
import { InjectionToken } from '$lib/utils/context';
import { DisposableStore, toDisposable, type Disposable } from '$lib/utils/disposable';
import type { CommandContext } from '$lib/interaction/contributions';
import {
    CommandRouter,
    CommandService,
    type AnyCommandDefinition,
    type CommandExecutionContext,
    type CommandScope
} from '$lib/interaction/kernel/commands';
import { ContextKeyService } from '$lib/interaction/kernel/context';
import { KeybindingManager } from '$lib/interaction/kernel/keybindings';
import { MenuService } from '$lib/interaction/kernel/menus';
import type { InteractionBuilder, InteractionContribution } from '$lib/interaction/contributions';
import { createDefaultAppContributions } from '$lib/interaction/contributions';
import {
    createCommandPaletteQuery,
    createShortcutQuery,
    createTitleBarQuery
} from '../queries';
import { createDefaultCommandContext } from '../adapters/defaultCommandContext';
import type { WorkbenchFacade } from '../facade';

type CreateAppServicesOptions = {
    appState: Writable<AppState>;
    userSettings: Writable<UserSettings>;
};

export const WORKBENCH_RUNTIME = new InjectionToken<WorkbenchRuntimeServices>(
    'InteractionWorkbenchRuntime'
);

export type WorkbenchRuntimeServices = {
    contextKeys: ContextKeyService;
    commandService: CommandService<CommandContext>;
    commandRouter: CommandRouter;
    menuService: MenuService;
    keybindingManager: KeybindingManager;
    registerCommandScope<Context extends CommandExecutionContext>(
        scope: CommandScope,
        createContext: () => Context
    ): Disposable;
    registerContribution(contribution: InteractionContribution): Disposable;
    registerContributions(contributions: readonly InteractionContribution[]): Disposable;
    dispose: () => void;
};

export type AppServices = {
    facade: WorkbenchFacade;
    runtime: WorkbenchRuntimeServices;
    dispose: () => void;
};

/**
 * 创建交互系统运行时。
 * 不变量：普通 UI 只拿 facade，raw services 只留在 WORKBENCH_RUNTIME。
 */
export function createAppServices({
    appState,
    userSettings
}: CreateAppServicesOptions): AppServices {
    const disposables = new DisposableStore();
    const contextKeys = new ContextKeyService();
    const commandScopes = new Map<CommandScope, unknown>();

    disposables.add(registerAppContextProjection(contextKeys, appState, userSettings));

    const commandService = new CommandService(
        createDefaultCommandContext({
            appState,
            contextKeys,
            userSettings
        })
    );
    const commandRouter = new CommandRouter();

    disposables.add(commandRouter.registerScope('app', commandService));
    commandScopes.set('app', commandService);

    const keybindingManager = new KeybindingManager();
    const menuService = new MenuService(commandRouter, contextKeys);
    const shortcutQuery = createShortcutQuery(keybindingManager);
    const commandPaletteQuery = createCommandPaletteQuery({
        menuService,
        shortcutQuery
    });
    const titleBarQuery = createTitleBarQuery(menuService);

    disposables.add(keybindingManager.setContextKeyService(contextKeys));
    disposables.add(keybindingManager.setCommandExecutor(commandRouter));
    disposables.add(
        toDisposable(() => {
            keybindingManager.destroy();
        })
    );
    const initialAppState = getStoreValue(appState);

    const registerContribution = (contribution: InteractionContribution): Disposable => {
        const contributionDisposables = new DisposableStore();
        const builder: InteractionBuilder = {
            addCommands<Context extends CommandExecutionContext>(
                scope: CommandScope,
                commands: readonly AnyCommandDefinition<Context>[]
            ) {
                const scopedCommandService = getCommandScope<Context>(commandScopes, scope);
                if (!scopedCommandService) {
                    throw new Error(`Missing workbench command scope: ${scope}`);
                }

                contributionDisposables.add(scopedCommandService.registerAll(commands));
            },
            addMenus(items) {
                contributionDisposables.add(menuService.registerAll(items));
            },
            addKeybindings(items) {
                contributionDisposables.add(
                    keybindingManager.registerKeybindings(Array.from(items))
                );
            },
            addContextProjection(projection) {
                contributionDisposables.add(contextKeys.registerProjection(projection));
            }
        };

        try {
            const disposable = contribution.register(builder);
            if (disposable) {
                contributionDisposables.add(disposable);
            }
            return disposables.add(contributionDisposables);
        } catch (error) {
            contributionDisposables.dispose();
            throw error;
        }
    };

    const registerContributions = (
        contributions: readonly InteractionContribution[]
    ): Disposable => {
        const contributionDisposables = new DisposableStore();

        try {
            contributions.forEach((contribution) =>
                contributionDisposables.add(registerContribution(contribution))
            );
            return contributionDisposables;
        } catch (error) {
            contributionDisposables.dispose();
            throw error;
        }
    };

    const registerCommandScope = <Context extends CommandExecutionContext>(
        scope: CommandScope,
        createContext: () => Context
    ): Disposable => {
        if (commandScopes.has(scope)) {
            throw new Error(`Overwriting workbench command scope: ${scope}`);
        }

        const scopedCommandService = new CommandService(createContext());
        const scopeDisposable = commandRouter.registerScope(scope, scopedCommandService);
        commandScopes.set(scope, scopedCommandService);

        return disposables.add(
            toDisposable(() => {
                if (commandScopes.get(scope) === scopedCommandService) {
                    commandScopes.delete(scope);
                }
                scopeDisposable.dispose();
            })
        );
    };

    disposables.add(
        registerContributions(
            createDefaultAppContributions({
                platform: initialAppState.platform.name
            })
        )
    );

    const runtime: WorkbenchRuntimeServices = {
        contextKeys,
        commandService,
        commandRouter,
        menuService,
        keybindingManager,
        registerCommandScope,
        registerContribution,
        registerContributions,
        dispose: () => disposables.dispose()
    };

    const facade: WorkbenchFacade = {
        shortcutQuery,
        commandPaletteQuery,
        titleBarQuery,
        inspectCommand: (invocation) => commandRouter.inspectInvocation(invocation),
        executeCommandDetailed: (invocation) => commandRouter.executeInvocationDetailed(invocation),
        executeMenuContributionDetailed: (contribution) => menuService.executeDetailed(contribution),
        dispatchKeybindingEvent: (event) => keybindingManager.dispatchKeyboardEvent(event)
    };

    return {
        facade,
        runtime,
        dispose: runtime.dispose
    };
}

/** 同步读取 Svelte store 当前值。 */
function getStoreValue<T>(store: Writable<T>): T {
    let value: T | undefined;
    const unsubscribe = store.subscribe((currentValue) => {
        value = currentValue;
    });
    unsubscribe();
    return value as T;
}

/** 从 scope 注册表中取回指定上下文类型的 CommandService。 */
function getCommandScope<Context extends CommandExecutionContext>(
    commandScopes: Map<CommandScope, unknown>,
    scope: CommandScope
): CommandService<Context> | undefined {
    const commandService = commandScopes.get(scope);
    if (!commandService) return undefined;

    return commandService as CommandService<Context>;
}
