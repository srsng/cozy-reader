# Reader Interaction 模块说明

## 职责

`reader/interaction` 目录承载 reader 自身的交互定义：

1. reader scoped 命令、菜单、快捷键声明
2. reader context key 与 context projection
3. reader contribution 组装
4. reader 动态注册所需的 runtime 与 contribution factory

## 公开接口

- `ReaderCommandId`
- `READER_COMMAND_SCOPE`
- `ReaderContextKey`
- `createReaderCommandInvocation()`
- `executeReaderCommandDetailed()`
- `isCommandExecutionCommitted()`
- `createReaderCommandRuntime()`
- `createReaderContribution()`

## 依赖方向

- 依赖 `interaction/kernel` 与 `interaction/contributions` 的通用协议。
- 依赖 reader stores 与 reader runtime 状态
- 可以在路由层使用 `interaction/workbench` 暴露的通用注册接口。
- `interaction` 全局包不得反向依赖、导出或静态感知本模块。
- reader action 只依赖通用 `defineAction()` / `registerActionDefinitions()` 路径，不依赖 app `CommandContext`。

## 动态注册方式

- reader 路由注入内部 `WORKBENCH_RUNTIME`，用于注册 reader command scope 与 contribution
- reader 自己创建 runtime 与 contribution
- reader 注册自己的 command scope
- reader 通过通用 contribution 注册接口完成接入与销毁
- reader UI 执行入口通过 `WORKBENCH` facade 调用 `executeReaderCommandDetailed()`，不直接注入 `COMMAND_ROUTER`
- 本模块不提供绕开 workbench 的旧 activation 公共装配 helper 或等价公共装配 helper。

## 不应放入本模块的内容

- global app 默认 contributions
- workbench 运行时创建
- 非 reader feature 的交互定义
- app-bound `defineKnownAction()` 或 app `CommandContext` helper
- 为旧 reader command/action 路径保留的兼容层
- 直接创建 `CommandService`、直接注册 command scope、菜单或快捷键的第二套装配流程
