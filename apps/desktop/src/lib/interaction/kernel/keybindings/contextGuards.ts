import { ContextKey } from '$lib/interaction/kernel/context';

/** 快捷键默认 context guard 开关。 */
export type KeybindingGuardOptions = {
    allowInTextInput?: boolean;
    allowWhenDialogOpen?: boolean;
    allowWhenCommandPaletteOpen?: boolean;
};

/** 合并快捷键自身 when 与默认 UI 阻断条件。 */
export function resolveKeybindingWhen(
    expression: string | undefined,
    options: KeybindingGuardOptions = {}
): string {
    return joinContextExpressions([
        expression,
        resolveTextInputGuard(options),
        options.allowWhenDialogOpen ? undefined : `!${ContextKey.DialogOpen}`,
        options.allowWhenCommandPaletteOpen ? undefined : `!${ContextKey.CommandPaletteOpen}`
    ]);
}

/** 用逻辑与连接多个 context 表达式。 */
export function joinContextExpressions(expressions: readonly (string | undefined)[]): string {
    return expressions
        .filter((expression): expression is string => Boolean(expression?.trim()))
        .map(parenthesizeExpression)
        .join(' && ');
}

/** 为 context 表达式添加括号。 */
function parenthesizeExpression(expression: string): string {
    return `(${expression})`;
}

/** 解析文本输入焦点相关 guard。 */
function resolveTextInputGuard(options: KeybindingGuardOptions): string | undefined {
    if (options.allowInTextInput) return undefined;
    if (options.allowWhenCommandPaletteOpen) {
        return `!${ContextKey.TextInputFocus} || ${ContextKey.CommandPaletteOpen}`;
    }

    return `!${ContextKey.TextInputFocus}`;
}
