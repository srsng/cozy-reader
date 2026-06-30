import type { CommandExecutionResult, CommandInvocation } from '$lib/interaction/kernel/commands';
import {
    READER_COMMAND_SCOPE,
    ReaderCommandId as ReaderCommandIds,
    type ReaderCommandId as ReaderCommandIdType,
    type ReaderCommandPayload
} from './ids';

export { READER_COMMAND_SCOPE };
export const ReaderCommandId = ReaderCommandIds;
export type ReaderCommandId = ReaderCommandIdType;
export type { ReaderCommandPayload };

type ReaderCommandExecutor = {
    executeInvocationDetailed?: (invocation: CommandInvocation) => Promise<CommandExecutionResult>;
    executeCommandDetailed?: (invocation: CommandInvocation) => Promise<CommandExecutionResult>;
};

/**
 * 创建 reader scope 命令调用。
 * 不变量：reader UI 不直接拼 scope，统一经由本 helper。
 */
export function createReaderCommandInvocation(
    commandId: ReaderCommandId,
    payload?: ReaderCommandPayload
): CommandInvocation {
    return payload === undefined
        ? { scope: READER_COMMAND_SCOPE, commandId }
        : { scope: READER_COMMAND_SCOPE, commandId, payload };
}

/**
 * 执行 reader 命令并保留 detailed result。
 * 不变量：不得重新引入只返回 boolean 的 reader 执行入口。
 */
export function executeReaderCommandDetailed(
    commandService: ReaderCommandExecutor,
    commandId: ReaderCommandId,
    payload?: ReaderCommandPayload
): Promise<CommandExecutionResult> {
    const invocation = createReaderCommandInvocation(commandId, payload);
    if (commandService.executeInvocationDetailed) {
        return commandService.executeInvocationDetailed(invocation);
    }
    if (commandService.executeCommandDetailed) {
        return commandService.executeCommandDetailed(invocation);
    }
    throw new Error('Reader command executor does not support detailed execution');
}

/** 判断命令是否已经完成或至少提交了用户意图。 */
export function isCommandExecutionCommitted(result: CommandExecutionResult): boolean {
    return result.status === 'completed' || result.status === 'intent_committed';
}
