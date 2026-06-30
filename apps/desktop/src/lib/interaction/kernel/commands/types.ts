import type { StandardSchemaV1 } from '@standard-schema/spec';
import type {
    ContextKeyExpression,
    ContextKeyInspection,
    ContextKeySnapshot
} from '$lib/interaction/kernel/context';

export interface CommandRegistry {}

export type CommandSpec<Args extends unknown[] = unknown[], Result = unknown> = {
    args: Args;
    result: Result;
};

export type KnownCommandId = Extract<keyof CommandRegistry, string>;

declare const dynamicCommandIdBrand: unique symbol;

export type DynamicCommandId = string & {
    readonly [dynamicCommandIdBrand]: true;
};

export type CommandId = KnownCommandId | DynamicCommandId;
export type CommandReference = string;
export type CommandScope = string;

export const DEFAULT_COMMAND_SCOPE = 'app' as const satisfies CommandScope;

export type CommandArgs<Id extends CommandId> = Id extends KnownCommandId
    ? CommandRegistry[Id] extends CommandSpec<infer Args, unknown>
        ? Args
        : never
    : unknown[];

export type CommandResult<Id extends CommandId> = Id extends KnownCommandId
    ? CommandRegistry[Id] extends CommandSpec<unknown[], infer Result>
        ? Result
        : never
    : unknown;

export type CommandPayload =
    | boolean
    | number
    | string
    | null
    | undefined
    | CommandPayload[]
    | { [key: string]: CommandPayload };

export type CommandInvocation = {
    scope?: CommandScope;
    commandId: CommandReference;
    payload?: CommandPayload;
    args?: CommandPayload[];
};

export type CommandContextKeyAccessor = {
    match(expression: ContextKeyExpression): boolean;
    inspect(expression: ContextKeyExpression): ContextKeyInspection;
    getSnapshot(): ContextKeySnapshot;
};

export type CommandExecutionContext = {
    contextKeys: CommandContextKeyAccessor;
};

export type CommandBlockReason =
    | 'missing_scope'
    | 'missing_command'
    | 'disabled'
    | 'invalid_args'
    | 'rejected';

export type CommandRunInspectionResult =
    | {
          ok: true;
          referencedRuntimeState?: readonly string[];
      }
    | {
          ok: false;
          reasonCode: 'rejected';
          referencedRuntimeState?: readonly string[];
          error?: Error;
      };

export type CommandInspectionResult =
    | {
          ok: true;
          invocation: CommandInvocation;
          referencedContextKeys: readonly string[];
          contextInspection?: ContextKeyInspection;
      }
    | {
          ok: false;
          invocation: CommandInvocation;
          reasonCode: CommandBlockReason;
          referencedContextKeys: readonly string[];
          contextInspection?: ContextKeyInspection;
          error?: Error;
      };

export type CommandExecutionStage =
    | 'preflight'
    | 'handler'
    | 'state_commit'
    | 'runtime_effect'
    | 'post_commit';

export type CommandExecutionStatus =
    | 'completed'
    | 'intent_committed'
    | 'blocked'
    | 'failed'
    | 'partial_success';

export type CommandExecutionResult<Result = unknown> =
    | {
          status: 'completed';
          value: Result;
          stage: 'handler' | 'post_commit';
      }
    | {
          status: 'intent_committed';
          value: Result;
          stage: 'state_commit';
          pendingStage: 'runtime_effect' | 'post_commit';
      }
    | {
          status: 'blocked';
          reasonCode: CommandBlockReason;
          stage: 'preflight';
          error?: Error;
      }
    | {
          status: 'failed';
          reasonCode: 'handler_error' | 'invalid_result';
          error: unknown;
          stage: CommandExecutionStage;
      }
    | {
          status: 'partial_success';
          reasonCode: 'partial_success';
          error: unknown;
          stage: CommandExecutionStage;
          completedSteps: readonly string[];
      };

export type CommandExecutionModel =
    | {
          kind: 'handler';
      }
    | {
          kind: 'intent_commit';
          pendingStage: 'runtime_effect' | 'post_commit';
      }
    | {
          kind: 'multi_step';
      };

/**
 * 命令定义的公共契约。
 * 不变量：partial_success 与 post_commit 必须由命令显式声明，内核不猜测。
 */
type CommandDefinitionBase<
    Context extends CommandExecutionContext = CommandExecutionContext,
    Args extends unknown[] = unknown[],
    Result = unknown,
    Id extends CommandReference = CommandReference
> = {
    id: Id;
    enablement?: string;
    argsSchema?: StandardSchemaV1<unknown, Args>;
    resultSchema?: StandardSchemaV1<unknown, Result>;
    canRun?: (context: Context, ...args: Args) => boolean;
    inspectRun?: (context: Context, ...args: Args) => CommandRunInspectionResult;
    executionModel?: CommandExecutionModel;
};

type CommandDefinitionHandlers<
    Context extends CommandExecutionContext = CommandExecutionContext,
    Args extends unknown[] = unknown[],
    Result = unknown
> =
    | {
          run: (context: Context, ...args: Args) => Result | Promise<Result>;
          runDetailed?: (
              context: Context,
              ...args: Args
          ) => Promise<CommandExecutionResult<Result>>;
      }
    | {
          run?: never;
          runDetailed: (context: Context, ...args: Args) => Promise<CommandExecutionResult<Result>>;
      };

export type CommandDefinitionWithoutId<
    Context extends CommandExecutionContext = CommandExecutionContext,
    Args extends unknown[] = unknown[],
    Result = unknown
> = Omit<CommandDefinitionBase<Context, Args, Result>, 'id'> &
    CommandDefinitionHandlers<Context, Args, Result>;

export type CommandDefinition<
    Context extends CommandExecutionContext = CommandExecutionContext,
    Args extends unknown[] = unknown[],
    Result = unknown,
    Id extends CommandReference = CommandReference
> = CommandDefinitionBase<Context, Args, Result, Id> &
    CommandDefinitionHandlers<Context, Args, Result>;

export type CommandDefinitionFor<
    Id extends CommandId,
    Context extends CommandExecutionContext = CommandExecutionContext
> = CommandDefinition<Context, CommandArgs<Id>, CommandResult<Id>, Id>;

export type KnownCommandDefinition<
    Id extends KnownCommandId,
    Context extends CommandExecutionContext = CommandExecutionContext
> = CommandDefinitionFor<Id, Context>;

export type AnyCommandDefinition<
    Context extends CommandExecutionContext = CommandExecutionContext
> = CommandDefinition<Context, any[], any, CommandReference>;

/** 将运行时字符串标记为动态命令 id。 */
export function asDynamicCommandId(id: string): DynamicCommandId {
    return id as DynamicCommandId;
}

/** 定义命令并保留 id、参数和返回值类型。 */
export function defineCommand<
    Context extends CommandExecutionContext,
    const Id extends CommandReference,
    Args extends unknown[] = unknown[],
    Result = unknown
>(
    command: CommandDefinition<Context, Args, Result, Id>
): CommandDefinition<Context, Args, Result, Id> {
    return command;
}

/** 定义已登记到 CommandRegistry 的强类型命令。 */
export function defineKnownCommand<
    Context extends CommandExecutionContext,
    const Id extends KnownCommandId
>(command: KnownCommandDefinition<Id, Context>): KnownCommandDefinition<Id, Context> {
    return command;
}

/** 定义命令集合并保留每个命令的字面量类型。 */
export function defineCommands<
    Context extends CommandExecutionContext,
    const Commands extends readonly AnyCommandDefinition<Context>[]
>(commands: Commands): Commands {
    return commands;
}
