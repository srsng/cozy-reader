import {
    ConditionParseError,
    evaluateConditionExpression,
    inspectConditionExpression,
    type ConditionInspection,
    type ConditionSnapshot
} from '$lib/conditions/expression';

export { ConditionParseError as ContextKeyParseError };

/** 计算 context key 表达式是否匹配当前 snapshot。 */
export function evaluateContextKeyExpression(
    expression: string,
    context: ConditionSnapshot
): boolean {
    return evaluateConditionExpression(expression, context);
}

/** 检查 context key 表达式，并返回引用 key 与错误信息。 */
export function inspectContextKeyExpression(
    expression: string | undefined,
    context: ConditionSnapshot
): ConditionInspection {
    return inspectConditionExpression(expression, context);
}
