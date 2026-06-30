import type {
    CommandArgs,
    CommandContext,
    CommandPayload,
    CommandReference,
    CommandResult,
    KnownCommandId
} from './commandContext';
import type {
    AnyCommandDefinition,
    CommandDefinitionWithoutId,
    CommandExecutionContext,
    CommandScope
} from '$lib/interaction/kernel/commands';
import type { ContextKeyExpression } from '$lib/interaction/kernel/context';
import { resolveKeybindingWhen as resolveGuardedKeybindingWhen } from '$lib/interaction/kernel/keybindings';
import type {
    KeyCombination,
    KeybindingSource,
    PlatformKeybindingMap,
    StaticKeybinding
} from '$lib/interaction/kernel/keybindings';
import type { MenuCategory, MenuContribution, MenuId } from '$lib/interaction/kernel/menus';
import { DEFAULT_PLATFORM_INFO, type PlatformName } from '$lib/platform/types';
import type { InteractionBuilder } from './types';

export type ActionMenuContribution = Omit<
    MenuContribution,
    'id' | 'invocation' | 'title' | 'category'
> & {
    id?: string;
    title?: string;
    category?: MenuCategory;
    payload?: CommandPayload;
    args?: CommandPayload[];
    toggled?: MenuContribution['toggled'];
};

export type ActionKeybindingContribution = {
    id?: string;
    name?: string;
    description?: string;
    combination: KeyCombination;
    platforms?: PlatformKeybindingMap;
    when?: string;
    allowInTextInput?: boolean;
    allowWhenDialogOpen?: boolean;
    allowWhenCommandPaletteOpen?: boolean;
    source?: KeybindingSource;
    payload?: CommandPayload;
    args?: CommandPayload[];
};

export type ActionDefinition<
    Context extends CommandExecutionContext = CommandExecutionContext,
    Args extends unknown[] = unknown[],
    Result = unknown,
    Id extends CommandReference = CommandReference
> = {
    id: Id;
    title: string;
    description?: string;
    category: MenuCategory;
    keywords?: readonly string[];
    requires?: ContextKeyExpression;
    command: CommandDefinitionWithoutId<Context, Args, Result>;
    menus?: readonly ActionMenuContribution[];
    keybindings?: readonly ActionKeybindingContribution[];
};

export type AnyActionDefinition<Context extends CommandExecutionContext = CommandExecutionContext> =
    ActionDefinition<Context, any[], any, CommandReference>;

export type KnownActionDefinition<
    Id extends KnownCommandId,
    Context extends CommandExecutionContext = CommandContext
> = ActionDefinition<Context, CommandArgs<Id>, CommandResult<Id>, Id>;

export type RegisterActionContributionOptions = {
    commandScope?: CommandScope;
    platform?: PlatformName;
};

export type ActionRegistrationBuilder<Context extends CommandExecutionContext> = Omit<
    InteractionBuilder,
    'addCommands'
> & {
    addCommands(scope: CommandScope, commands: readonly AnyCommandDefinition<Context>[]): void;
};

/** 定义一个 action，并保留命令参数与返回值类型。 */
export function defineAction<
    Context extends CommandExecutionContext = CommandExecutionContext,
    const Id extends CommandReference = CommandReference,
    Args extends unknown[] = unknown[],
    Result = unknown
>(
    action: ActionDefinition<Context, Args, Result, Id>
): ActionDefinition<Context, Args, Result, Id> {
    return action;
}

/** 定义已登记到 CommandRegistry 的强类型 action。 */
export function defineKnownAction<const Id extends KnownCommandId>(
    action: KnownActionDefinition<Id, CommandContext>
): KnownActionDefinition<Id, CommandContext> {
    return action;
}

/** 定义一组 action，并保留字面量 id 与菜单/快捷键元数据。 */
export function defineActions<const Actions extends readonly AnyActionDefinition<any>[]>(
    actions: Actions
): Actions {
    return actions;
}

/**
 * 将 action manifest 展开为命令、菜单和快捷键贡献。
 * 不变量：requires 必须同时约束命令 enablement、菜单和快捷键 when。
 */
export function registerActionDefinitions<Context extends CommandExecutionContext>(
    builder: ActionRegistrationBuilder<Context>,
    actions: readonly AnyActionDefinition<Context>[],
    options: RegisterActionContributionOptions = {}
): void {
    const commandScope = options.commandScope ?? 'app';
    const platform = options.platform ?? DEFAULT_PLATFORM_INFO.name;

    builder.addCommands(
        commandScope,
        actions.map((action) => ({
            id: action.id,
            ...action.command,
            enablement: combineContextExpressions(action.requires, action.command.enablement)
        }))
    );

    const menus = actions.flatMap<MenuContribution>((action) =>
        (action.menus ?? []).map((menu) => {
            const commandEnablement = combineContextExpressions(
                action.requires,
                action.command.enablement
            );
            const menuEnablement = combineContextExpressions(
                action.requires,
                menu.enablement ?? commandEnablement
            );

            return {
                id: menu.id ?? action.id,
                menu: menu.menu,
                title: menu.title ?? action.title,
                description: menu.description ?? action.description,
                category: menu.category ?? action.category,
                keywords: menu.keywords ?? action.keywords,
                defaultShortcut: menu.defaultShortcut,
                when: combineContextExpressions(action.requires, menu.when),
                enablement: menuEnablement,
                keepOpen: menu.keepOpen,
                order: menu.order,
                source: menu.source,
                toggled: menu.toggled,
                invocation: {
                    scope: commandScope,
                    commandId: action.id,
                    payload: menu.payload,
                    args: menu.args
                }
            };
        })
    );
    if (menus.length > 0) {
        builder.addMenus(menus);
    }

    const keybindings: StaticKeybinding[] = [];
    actions.forEach((action) => {
        const commandEnablement = combineContextExpressions(
            action.requires,
            action.command.enablement
        );

        (action.keybindings ?? []).forEach((keybinding) => {
            const combination = resolvePlatformKeybinding(keybinding, platform);
            if (!combination) return;

            keybindings.push({
                id: keybinding.id ?? action.id,
                name: keybinding.name ?? action.title,
                description: keybinding.description ?? action.description ?? action.title,
                combination,
                when: resolveKeybindingWhen(keybinding, commandEnablement),
                source: keybinding.source ?? 'default',
                commandScope,
                commandId: action.id,
                payload: keybinding.payload,
                args: keybinding.args
            });
        });
    });
    if (keybindings.length > 0) {
        builder.addKeybindings(keybindings);
    }
}

/** 合并命令启用条件与快捷键触发条件。 */
function resolveKeybindingWhen(
    keybinding: ActionKeybindingContribution,
    commandEnablement: string | undefined
): string {
    return resolveGuardedKeybindingWhen(
        combineContextExpressions(commandEnablement, keybinding.when),
        {
            allowInTextInput: keybinding.allowInTextInput,
            allowWhenDialogOpen: keybinding.allowWhenDialogOpen,
            allowWhenCommandPaletteOpen: keybinding.allowWhenCommandPaletteOpen
        }
    );
}

/** 解析当前平台可用的快捷键组合。 */
function resolvePlatformKeybinding(
    keybinding: ActionKeybindingContribution,
    platform: PlatformName | undefined
): KeyCombination | null {
    if (!platform || !keybinding.platforms || !(platform in keybinding.platforms)) {
        return keybinding.combination;
    }

    const platformCombination = keybinding.platforms[platform];
    if (platformCombination === false) return null;
    return platformCombination ?? keybinding.combination;
}

/** 将多个 context 表达式合并为一个与条件。 */
function combineContextExpressions(
    ...expressions: readonly ContextKeyExpression[]
): ContextKeyExpression {
    const parts = expressions
        .filter((expression): expression is string => Boolean(expression?.trim()))
        .map((expression) => `(${expression})`);

    if (parts.length === 0) return undefined;
    return parts.join(' && ');
}
