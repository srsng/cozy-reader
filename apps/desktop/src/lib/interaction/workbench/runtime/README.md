# Workbench Runtime 子模块说明

## 职责

`runtime` 子模块负责应用级交互运行时装配，包括：

1. 创建命令服务
2. 创建命令路由
3. 管理 command scope
4. 创建并持有应用级 `KeybindingManager`
5. 装配 feature contributions
6. 注册默认 app contributions
7. 接入菜单服务与快捷键执行器
8. 装配应用上下文 projection

## 公开接口

- `createAppServices()`
- `WORKBENCH_RUNTIME`
- `WorkbenchRuntimeServices`

`createAppServices()` 返回 `{ facade, runtime, dispose }`，其中 `facade` 是不携带 raw services 的 `WorkbenchFacade`，`runtime` 是内部服务集合。普通 UI 只通过根布局注入 public `WORKBENCH` facade：

- `inspectCommand(invocation)`
- `executeCommandDetailed(invocation)`
- `executeMenuContributionDetailed(contribution)`
- `dispatchKeybindingEvent(event)`
- `shortcutQuery`
- `commandPaletteQuery`
- `titleBarQuery`

`WORKBENCH_RUNTIME` 是 runtime/bootstrap 内部 token，允许消费者包括 root layout provider、reader scope 装配、用户快捷键 runtime 和文本输入焦点 runtime。reader iframe 快捷键桥接通过 public `WORKBENCH` facade 的 `dispatchKeybindingEvent()` 适配，不直接注入 runtime token。普通 UI 不导入或注入该 token。

## 装配方式

- `createAppServices()` 创建 app scope、默认 command context、菜单服务、快捷键服务和 query facade。
- root load 不返回 app services；根 layout 组件本地创建 services，避免 raw runtime 通过 page data 泄漏给子路由。
- `registerContribution()` 接收通用 `InteractionContribution` 并注册命令、菜单、快捷键与 context projection。
- `registerCommandScope()` 为外部 feature 创建 scoped command service。
- scoped command 注册按 contribution action 的 `CommandExecutionContext` 泛型传递，不在注册点使用 `commands as any` 抹平类型。
- `dispose()` 统一释放 runtime 内注册的所有资源。
- `KeybindingManager` 绑定 detailed-only `CommandRouter` executor。

## 依赖方向

- 依赖 `interaction/workbench/adapters`
- 依赖 `interaction/kernel`、`interaction/contributions`、`state`、`settings`
- 不依赖 reader 包，reader 只能通过通用 scope 和 contribution 接口动态注册

## 不应放入本模块的内容

- 平台 API 细节实现
- feature contribution 定义
- UI 查询接口
- 旧路径兼容层
