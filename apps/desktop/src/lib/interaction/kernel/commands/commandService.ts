import { InjectionToken } from '$lib/utils/context';
import { DisposableStore, toDisposable, type Disposable } from '$lib/utils/disposable';
import type {
    AnyCommandDefinition,
    CommandBlockReason,
    CommandExecutionContext,
    CommandExecutionResult,
    CommandInspectionResult,
    CommandInvocation,
    CommandReference
} from './types';
import { getCommandInvocationArgs } from './invocation';
import { validateStandardSchemaSync } from './schema';

export const COMMAND_SERVICE_KEY_STR = 'CommandService' as const;
export const COMMAND_SERVICE = new InjectionToken<CommandService<any>>(COMMAND_SERVICE_KEY_STR);

type CommandArgsValidation =
    | {
          ok: true;
          args: unknown[];
      }
    | {
          ok: false;
          error?: Error;
      };

/**
 * 命令注册与 detailed execution 内核。
 * 不变量：执行前必须完成 context、参数与 canRun/inspectRun 预检。
 */
export class CommandService<Context extends CommandExecutionContext = CommandExecutionContext> {
    private readonly commands = new Map<string, AnyCommandDefinition<Context>>();

    constructor(private readonly context: Context) {}

    /** 注册单个命令，返回注销句柄。 */
    register(command: AnyCommandDefinition<Context>): Disposable {
        if (this.commands.has(command.id)) {
            handleDuplicateRegistration(`Overwriting command: ${command.id}`);
        }
        this.commands.set(command.id, command);

        return toDisposable(() => {
            if (this.commands.get(command.id) === command) {
                this.commands.delete(command.id);
            }
        });
    }

    /** 批量注册命令；任一注册失败会回滚本批次。 */
    registerAll(commands: readonly AnyCommandDefinition<Context>[]): Disposable {
        const disposables = new DisposableStore();

        try {
            commands.forEach((command) => disposables.add(this.register(command)));
            return disposables;
        } catch (error) {
            disposables.dispose();
            throw error;
        }
    }

    /** 返回当前已注册命令的快照。 */
    getCommands(): AnyCommandDefinition<Context>[] {
        return Array.from(this.commands.values());
    }

    /** 按命令 id 或 invocation 查找命令定义。 */
    findCommand(invocation: CommandInvocation): AnyCommandDefinition<Context> | undefined;
    findCommand(id: CommandReference): AnyCommandDefinition<Context> | undefined;
    findCommand(
        invocationOrId: CommandInvocation | CommandReference
    ): AnyCommandDefinition<Context> | undefined {
        const id = typeof invocationOrId === 'string' ? invocationOrId : invocationOrId.commandId;
        return this.commands.get(id);
    }

    /** 检查 invocation 是否可执行，不触发 handler。 */
    inspectInvocation(invocation: CommandInvocation): CommandInspectionResult {
        return this.inspectCommandWithArgs(invocation, getCommandInvocationArgs(invocation));
    }

    /** 执行 invocation，并返回完整执行结果模型。 */
    async executeInvocationDetailed(
        invocation: CommandInvocation
    ): Promise<CommandExecutionResult> {
        return this.executeCommandWithArgs(
            invocation.commandId,
            getCommandInvocationArgs(invocation)
        );
    }

    private async executeCommandWithArgs<T>(
        id: CommandReference,
        args: readonly unknown[]
    ): Promise<CommandExecutionResult<T>> {
        const command = this.commands.get(id);
        if (!command) {
            console.warn(`Missing command: ${id}`);
            return this.blocked<T>('missing_command');
        }

        const preflight = this.preflightCommand(command, args);
        if (!preflight.ok) {
            return preflight.result as CommandExecutionResult<T>;
        }

        let result: CommandExecutionResult<T>;
        try {
            result = command.runDetailed
                ? await command.runDetailed(this.context, ...preflight.args)
                : await this.runLegacyCommand<T>(command, preflight.args);
        } catch (error) {
            return {
                status: 'failed',
                reasonCode: 'handler_error',
                error,
                stage: 'handler'
            };
        }

        return this.validateDetailedResult(command, result);
    }

    private canExecuteCommandWithArgs(id: CommandReference, args: readonly unknown[]): boolean {
        return this.inspectCommandWithArgs({ commandId: id }, args).ok;
    }

    private inspectCommandWithArgs(
        invocation: CommandInvocation,
        args: readonly unknown[]
    ): CommandInspectionResult {
        const command = this.commands.get(invocation.commandId);
        if (!command) {
            return {
                ok: false,
                invocation,
                reasonCode: 'missing_command',
                referencedContextKeys: []
            };
        }

        const contextInspection = this.context.contextKeys.inspect(command.enablement);
        if (contextInspection.error) {
            return {
                ok: false,
                invocation,
                reasonCode: 'disabled',
                referencedContextKeys: contextInspection.referencedKeys,
                contextInspection,
                error: contextInspection.error
            };
        }

        if (!contextInspection.matches) {
            return {
                ok: false,
                invocation,
                reasonCode: 'disabled',
                referencedContextKeys: contextInspection.referencedKeys,
                contextInspection
            };
        }

        const validation = this.validateCommandArgs(command, args);
        if (!validation.ok) {
            return {
                ok: false,
                invocation,
                reasonCode: 'invalid_args',
                referencedContextKeys: contextInspection.referencedKeys,
                contextInspection,
                error: validation.error
            };
        }

        const runInspection = this.inspectRun(command, validation.args);
        if (!runInspection.ok) {
            return {
                ok: false,
                invocation,
                reasonCode: 'rejected',
                referencedContextKeys: contextInspection.referencedKeys,
                contextInspection,
                error: runInspection.error
            };
        }

        return {
            ok: true,
            invocation,
            referencedContextKeys: contextInspection.referencedKeys,
            contextInspection
        };
    }

    private preflightCommand(
        command: AnyCommandDefinition<Context>,
        args: readonly unknown[]
    ):
        | {
              ok: true;
              args: unknown[];
          }
        | {
              ok: false;
              result: CommandExecutionResult;
          } {
        const contextInspection = this.context.contextKeys.inspect(command.enablement);
        if (contextInspection.error) {
            return {
                ok: false,
                result: this.blocked('disabled', contextInspection.error)
            };
        }
        if (!contextInspection.matches) return { ok: false, result: this.blocked('disabled') };

        const validation = this.validateCommandArgs(command, args);
        if (!validation.ok) {
            return {
                ok: false,
                result: this.blocked('invalid_args', validation.error)
            };
        }

        const runInspection = this.inspectRun(command, validation.args);
        if (!runInspection.ok) {
            return { ok: false, result: this.blocked('rejected', runInspection.error) };
        }
        return { ok: true, args: validation.args };
    }

    private inspectRun(command: AnyCommandDefinition<Context>, args: unknown[]) {
        try {
            if (command.inspectRun) return command.inspectRun(this.context, ...args);
            if (command.canRun && !command.canRun(this.context, ...args)) {
                return { ok: false as const, reasonCode: 'rejected' as const };
            }
            return { ok: true as const };
        } catch (error) {
            return {
                ok: false as const,
                reasonCode: 'rejected' as const,
                error: error instanceof Error ? error : new Error(String(error))
            };
        }
    }

    private async runLegacyCommand<T>(
        command: AnyCommandDefinition<Context>,
        args: unknown[]
    ): Promise<CommandExecutionResult<T>> {
        if (!command.run) {
            return {
                status: 'failed',
                reasonCode: 'handler_error',
                error: new Error(`Command ${command.id} has no run handler`),
                stage: 'handler'
            };
        }

        const value = (await command.run(this.context, ...args)) as T;
        if (command.executionModel?.kind === 'intent_commit') {
            return {
                status: 'intent_committed',
                value,
                stage: 'state_commit',
                pendingStage: command.executionModel.pendingStage
            };
        }

        return {
            status: 'completed',
            value,
            stage: 'handler'
        };
    }

    private validateCommandArgs(
        command: AnyCommandDefinition<Context>,
        args: readonly unknown[]
    ): CommandArgsValidation {
        if (!command.argsSchema) {
            return {
                ok: true,
                args: Array.from(args)
            };
        }

        const validation = validateStandardSchemaSync(
            command.argsSchema,
            Array.from(args),
            `Command ${command.id} arguments`
        );

        if (!validation.ok) {
            return { ok: false, error: validation.error };
        }

        return {
            ok: true,
            args: validation.value
        };
    }

    private validateCommandResult(command: AnyCommandDefinition<Context>, value: unknown): unknown {
        if (!command.resultSchema) return value;

        const validation = validateStandardSchemaSync(
            command.resultSchema,
            value,
            `Command ${command.id} result`
        );

        if (!validation.ok) {
            throw validation.error;
        }

        return validation.value;
    }

    private validateDetailedResult<T>(
        command: AnyCommandDefinition<Context>,
        result: CommandExecutionResult<T>
    ): CommandExecutionResult<T> {
        if (result.status !== 'completed' && result.status !== 'intent_committed') return result;

        try {
            const value = this.validateCommandResult(command, result.value) as T;
            return {
                ...result,
                value
            };
        } catch (error) {
            return {
                status: 'failed',
                reasonCode: 'invalid_result',
                error,
                stage: result.stage
            };
        }
    }

    private blocked<Result = unknown>(
        reasonCode: CommandBlockReason,
        error?: Error
    ): CommandExecutionResult<Result> {
        return {
            status: 'blocked',
            reasonCode,
            stage: 'preflight',
            error
        };
    }

}

/** 开发和测试环境阻止重复注册，生产环境降级为告警。 */
function handleDuplicateRegistration(message: string): void {
    if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
        throw new Error(message);
    }

    console.warn(message);
}
