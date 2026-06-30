# Kernel Commands 模块说明

## 职责

`interaction/kernel/commands` 提供命令系统内核：

1. 命令调用结构与基础类型
2. 单个 scope 内的命令注册与执行
3. 多 scope 的命令路由
4. 参数与返回值 schema 校验

## 公开接口

- `CommandService`
- `CommandRouter`
- `COMMAND_SERVICE`
- `COMMAND_ROUTER`
- `getCommandInvocationKey()`
- `getCommandInvocationArgs()`
- `validateStandardSchemaSync()`
- `CommandExecutionResult`
- `CommandInspectionResult`

## 执行语义

- 调用方使用 `inspectInvocation()` 与 `executeInvocationDetailed()`。
- `CommandService` 在执行前统一做 `enablement`、参数 schema、`canRun()` / `inspectRun()` 预检。
- 预检失败返回 `status: 'blocked'`，不会调用 handler。
- handler 抛错返回 `status: 'failed'`、`reasonCode: 'handler_error'`。
- `resultSchema` 校验失败返回 `status: 'failed'`、`reasonCode: 'invalid_result'`。
- `CommandRouter` 负责把缺失 scope 表达为 `reasonCode: 'missing_scope'`。

## 命令定义

- `run` 与 `runDetailed` 至少提供一个。
- 同时提供时，detailed execution 使用 `runDetailed`。
- `runDetailed` 不能绕过参数、enablement、`canRun()` / `inspectRun()` 和 `resultSchema` 校验。
- `executionModel: { kind: 'intent_commit' }` 只用于普通 `run()` 的保守映射，表达“本地意图已提交、后续 runtime 异步兑现”。

## 装配方式

- `CommandService` 管理单个 scope 内的命令。
- `CommandRouter` 管理多个 scope 并按 invocation 路由执行。
- app scope 由 `workbench/runtime` 创建；外部 scope 通过 workbench 的通用注册接口创建。
- 命令上下文的 `contextKeys` 必须提供 `match()`、`inspect()` 与 `getSnapshot()`，inspection 的 referenced keys 来自 `ContextKeyInspection`。
- 普通 `run()` 只会被保守映射为 `completed` 或 `intent_committed`。
- 精确阶段、`partial_success` 和多步副作用需要命令显式提供 `runDetailed()`；当前执行器不从 `executionModel` 推导多步结果。

## 依赖方向

- 仅依赖纯类型、schema 接口与通用工具。
- 不依赖默认命令、应用状态、路由和窗口运行时。

## 不应放入本模块的内容

- 默认 app commands
- app command helpers
- 应用命令上下文默认实现
- reader 命令定义
