import type { UserSettings } from '$lib/settings';
import type { AppThemeEffects } from '$lib/settings/Theme';
import type { AppState } from '$lib/state/app-state';
import type { BgSettingsTab, SettingsTab } from '$lib/utils/route.svelte';
import type { Writable } from 'svelte/store';
import type {
    AnyCommandDefinition as KernelAnyCommandDefinition,
    CommandArgs,
    CommandDefinition as KernelCommandDefinition,
    CommandExecutionContext,
    CommandId,
    CommandReference,
    CommandResult,
    KnownCommandId
} from '$lib/interaction/kernel/commands';
import type { ContextKeyService } from '$lib/interaction/kernel/context';

export type {
    CommandArgs,
    CommandExecutionContext,
    CommandId,
    CommandInvocation,
    CommandPayload,
    CommandReference,
    CommandResult,
    CommandScope,
    CommandSpec,
    DynamicCommandId,
    KnownCommandId
} from '$lib/interaction/kernel/commands';
export { asDynamicCommandId, DEFAULT_COMMAND_SCOPE } from '$lib/interaction/kernel/commands';

export type WindowCommandActions = {
    close: () => void | Promise<void>;
    maximize: () => void | Promise<void>;
    minimize: () => void | Promise<void>;
    refresh: () => void | Promise<void>;
    requestUserAttention: () => void | Promise<void>;
    restoreState: () => void | Promise<void>;
    saveState: () => void | Promise<void>;
    setAlwaysOnTop: (value: boolean) => void | Promise<void>;
    toggleDevtools: () => void | Promise<void>;
    toggleFullscreen: () => void | Promise<void>;
};

export type ThemeCommandActions = {
    setEffect: (effect: AppThemeEffects) => void | Promise<void>;
};

export type NavigationCommandActions = {
    back: () => void;
    backgroundSettings: (tab?: BgSettingsTab) => void;
    canGoBack: () => boolean;
    home: () => void;
    settings: (tab?: SettingsTab) => void;
};

export type CommandContext = CommandExecutionContext & {
    appState: Writable<AppState>;
    contextKeys: ContextKeyService;
    navigation: NavigationCommandActions;
    theme: ThemeCommandActions;
    userSettings: Writable<UserSettings>;
    window: WindowCommandActions;
};

export type CommandDefinition<
    Args extends unknown[] = unknown[],
    Result = unknown,
    Id extends CommandReference = CommandReference
> = KernelCommandDefinition<CommandContext, Args, Result, Id>;

export type CommandDefinitionFor<Id extends CommandId> = CommandDefinition<
    CommandArgs<Id>,
    CommandResult<Id>,
    Id
>;

export type KnownCommandDefinition<Id extends KnownCommandId> = CommandDefinition<
    CommandArgs<Id>,
    CommandResult<Id>,
    Id
>;

export type AnyCommandDefinition = KernelAnyCommandDefinition<CommandContext>;
