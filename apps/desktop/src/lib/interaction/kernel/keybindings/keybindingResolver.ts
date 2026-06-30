import { getCommandInvocationKey } from '$lib/interaction/kernel/commands';
import type { CommandInvocation, CommandReference } from '$lib/interaction/kernel/commands';
import { ContextKey, type ContextKeyService } from '$lib/interaction/kernel/context';
import type { KeyCombination, KeybindingResolution, StaticKeybinding } from './types';
import { KeybindingUtils } from './keybindingListener';

/** 基于组合键、context 和优先级解析快捷键。 */
export class KeybindingResolver {
    constructor(private readonly contextKeyService?: ContextKeyService) {}

    /** 返回当前 context 下匹配的最高优先级快捷键。 */
    resolve(
        keybindings: Iterable<StaticKeybinding>,
        combination: KeyCombination
    ): StaticKeybinding | null {
        return this.inspect(keybindings, combination).matched;
    }

    /** 返回组合键解析详情，包括跳过项和冲突项。 */
    inspect(
        keybindings: Iterable<StaticKeybinding>,
        combination: KeyCombination
    ): KeybindingResolution {
        const sameCombination = Array.from(keybindings).filter((keybinding) =>
            KeybindingUtils.combinationsEqual(combination, keybinding.combination)
        );
        const candidates = sameCombination.map((keybinding, index) => ({
            keybinding,
            whenMatched: this.matchesWhen(keybinding),
            sourcePriority: sourcePriority(keybinding),
            registrationOrder: registrationOrder(keybinding, index)
        }));
        const matches = candidates
            .filter((candidate) => candidate.whenMatched)
            .sort(
                (a, b) =>
                    b.sourcePriority - a.sourcePriority || b.registrationOrder - a.registrationOrder
            );
        const matched = matches[0]?.keybinding ?? null;

        return {
            combination,
            matched,
            candidates,
            skipped: candidates.filter((candidate) => !candidate.whenMatched),
            conflicts: matches.slice(1).map((candidate) => candidate.keybinding)
        };
    }

    /** 返回指定命令 id 的有效快捷键，按优先级排序。 */
    getKeybindingsForCommand(
        keybindings: Iterable<StaticKeybinding>,
        commandId: CommandReference
    ): StaticKeybinding[] {
        return Array.from(keybindings)
            .map((keybinding, index) => ({
                keybinding,
                sourcePriority: sourcePriority(keybinding),
                registrationOrder: registrationOrder(keybinding, index)
            }))
            .filter((candidate) => candidate.keybinding.commandId === commandId)
            .sort(
                (a, b) =>
                    b.sourcePriority - a.sourcePriority || b.registrationOrder - a.registrationOrder
            )
            .map((candidate) => candidate.keybinding);
    }

    /** 返回指定 invocation 的有效快捷键。 */
    getKeybindingsForInvocation(
        keybindings: Iterable<StaticKeybinding>,
        invocation: CommandInvocation
    ): StaticKeybinding[] {
        const invocationKey = getCommandInvocationKey(invocation);
        return this.getKeybindingsForCommand(keybindings, invocation.commandId).filter(
            (keybinding) =>
                getCommandInvocationKey({
                    scope: keybinding.commandScope,
                    commandId: keybinding.commandId!,
                    payload: keybinding.payload,
                    args: keybinding.args
                }) === invocationKey
        );
    }

    private matchesWhen(keybinding: StaticKeybinding): boolean {
        if (!this.contextKeyService) {
            return !keybinding.when;
        }

        return this.contextKeyService.match(
            keybinding.when ??
                `!${ContextKey.TextInputFocus} && !${ContextKey.DialogOpen} && !${ContextKey.CommandPaletteOpen}`
        );
    }
}

/** 读取快捷键注册顺序。 */
function registrationOrder(keybinding: StaticKeybinding, fallback: number): number {
    return keybinding.registrationOrder ?? fallback;
}

/** 计算快捷键来源优先级。 */
function sourcePriority(keybinding: StaticKeybinding): number {
    switch (keybinding.source) {
        case 'user':
            return 3;
        case 'feature':
            return 2;
        case 'default':
            return 1;
        case 'legacy':
        default:
            return 0;
    }
}
