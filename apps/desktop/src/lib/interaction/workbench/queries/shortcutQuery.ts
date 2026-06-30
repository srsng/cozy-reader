import type { CommandInvocation } from '$lib/interaction/kernel/commands';
import { KeybindingUtils, type StaticKeybinding } from '$lib/interaction/kernel/keybindings';

type ShortcutKeybindingRegistry = {
    getKeybindingsForInvocation(invocation: CommandInvocation): readonly StaticKeybinding[];
};

/** 快捷键展示查询接口。 */
export type ShortcutQuery = {
    getPrimaryShortcut(invocation: CommandInvocation): string | undefined;
};

/** 创建快捷键查询，返回 invocation 的首选展示快捷键。 */
export function createShortcutQuery(
    keybindingRegistry: ShortcutKeybindingRegistry
): ShortcutQuery {
    return {
        getPrimaryShortcut(invocation) {
            const keybinding = keybindingRegistry.getKeybindingsForInvocation(invocation)[0];
            if (!keybinding) return undefined;
            return KeybindingUtils.combinationToString(keybinding.combination);
        }
    };
}
