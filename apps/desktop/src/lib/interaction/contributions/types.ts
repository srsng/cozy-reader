import type {
    AnyCommandDefinition,
    CommandExecutionContext,
    CommandScope
} from '$lib/interaction/kernel/commands';
import type { ContextKeyProjection } from '$lib/interaction/kernel/context';
import type { StaticKeybinding } from '$lib/interaction/kernel/keybindings';
import type { MenuContribution } from '$lib/interaction/kernel/menus';
import type { Disposable } from '$lib/utils/disposable';

/** contribution 注册命令、菜单、快捷键和 context projection 的装配接口。 */
export type InteractionBuilder = {
    addCommands<Context extends CommandExecutionContext>(
        scope: CommandScope,
        commands: readonly AnyCommandDefinition<Context>[]
    ): void;
    addMenus(items: readonly MenuContribution[]): void;
    addKeybindings(items: readonly StaticKeybinding[]): void;
    addContextProjection(projection: ContextKeyProjection): void;
};

/** 交互功能贡献单元。 */
export type InteractionContribution = {
    id: string;
    register(builder: InteractionBuilder): Disposable | void;
};

/** 定义 contribution 并保留字面量类型。 */
export function defineInteractionContribution<T extends InteractionContribution>(
    contribution: T
): T {
    return contribution;
}
