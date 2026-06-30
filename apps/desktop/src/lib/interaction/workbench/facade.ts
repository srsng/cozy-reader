import { InjectionToken } from '$lib/utils/context';
import type {
    CommandExecutionResult,
    CommandInspectionResult,
    CommandInvocation
} from '$lib/interaction/kernel/commands';
import type { MenuContribution, MenuExecutionResult } from '$lib/interaction/kernel/menus';
import type { CommandPaletteQuery, ShortcutQuery, TitleBarQuery } from './queries';

/** 普通 UI 可访问的交互系统门面。 */
export type WorkbenchFacade = {
    shortcutQuery: ShortcutQuery;
    commandPaletteQuery: CommandPaletteQuery;
    titleBarQuery: TitleBarQuery;
    inspectCommand(invocation: CommandInvocation): CommandInspectionResult;
    executeCommandDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
    executeMenuContributionDetailed(contribution: MenuContribution): Promise<MenuExecutionResult>;
    dispatchKeybindingEvent(event: KeyboardEvent): void;
};

export const WORKBENCH = new InjectionToken<WorkbenchFacade>('InteractionWorkbench');
