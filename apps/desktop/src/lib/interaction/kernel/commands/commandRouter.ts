import { InjectionToken } from '$lib/utils/context';
import { toDisposable, type Disposable } from '$lib/utils/disposable';
import type {
    AnyCommandDefinition,
    CommandExecutionResult,
    CommandInspectionResult,
    CommandInvocation,
    CommandReference,
    CommandScope
} from './types';
import { DEFAULT_COMMAND_SCOPE } from './types';

export const COMMAND_ROUTER = new InjectionToken<CommandRouter>('CommandRouter');

export type CommandRouteTarget = {
    findCommand(id: CommandReference): AnyCommandDefinition<any> | undefined;
    inspectInvocation(invocation: CommandInvocation): CommandInspectionResult;
    executeInvocationDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
};

/**
 * 按 command scope 分发命令。
 * 不变量：缺失 scope 必须返回 missing_scope，而不是压成普通 missing_command。
 */
export class CommandRouter {
    private readonly scopes = new Map<CommandScope, CommandRouteTarget>();

    /** 注册命令 scope 与其目标服务。 */
    registerScope(scope: CommandScope, commandService: CommandRouteTarget): Disposable {
        if (this.scopes.has(scope)) {
            handleDuplicateRegistration(`Overwriting command scope: ${scope}`);
        }

        this.scopes.set(scope, commandService);

        return toDisposable(() => {
            if (this.scopes.get(scope) === commandService) {
                this.scopes.delete(scope);
            }
        });
    }

    /** 按默认 scope 或 invocation scope 查找命令定义。 */
    findCommand(invocation: CommandInvocation): AnyCommandDefinition<any> | undefined;
    findCommand(id: CommandReference): AnyCommandDefinition<any> | undefined;
    findCommand(
        invocationOrId: CommandInvocation | CommandReference
    ): AnyCommandDefinition<any> | undefined {
        const invocation =
            typeof invocationOrId === 'string' ? { commandId: invocationOrId } : invocationOrId;
        return this.getScopeService(invocation)?.findCommand(invocation.commandId);
    }

    /** 检查 scoped invocation 是否可执行。 */
    inspectInvocation(invocation: CommandInvocation): CommandInspectionResult {
        const commandService = this.getScopeService(invocation);
        if (!commandService) {
            return {
                ok: false,
                invocation,
                reasonCode: 'missing_scope',
                referencedContextKeys: []
            };
        }

        return commandService.inspectInvocation(invocation);
    }

    /** 分发 scoped invocation，并保留 detailed execution result。 */
    async executeInvocationDetailed(
        invocation: CommandInvocation
    ): Promise<CommandExecutionResult> {
        const commandService = this.getScopeService(invocation);
        if (!commandService) {
            console.warn(`Missing command scope: ${scopeOf(invocation)}`);
            return {
                status: 'blocked',
                reasonCode: 'missing_scope',
                stage: 'preflight'
            };
        }

        return commandService.executeInvocationDetailed(invocation);
    }

    private getScopeService(invocation: CommandInvocation): CommandRouteTarget | undefined {
        return this.scopes.get(scopeOf(invocation));
    }
}

/** 解析 invocation 的 scope，缺省时回落到 app scope。 */
export function scopeOf(invocation: CommandInvocation): CommandScope {
    return invocation.scope ?? DEFAULT_COMMAND_SCOPE;
}

/** 开发和测试环境阻止重复注册，生产环境降级为告警。 */
function handleDuplicateRegistration(message: string): void {
    if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
        throw new Error(message);
    }

    console.warn(message);
}
