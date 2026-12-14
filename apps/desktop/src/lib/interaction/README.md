# 桌面端交互

组件通过 `WORKBENCH` 查询和执行交互。全局功能在 [contributions](contributions/index.ts) 声明，阅读器功能在 [reader/interaction](../reader/interaction/README.md) 声明，由阅读器路由在挂载时注册，卸载时释放。全局模块无需导入阅读器代码。

## 按任务找入口

| 任务                       | 入口                                                              | 说明                                                                                         |
| -------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 添加全局命令、菜单或快捷键 | [contributions](contributions/index.ts)                           | 用 `defineKnownAction()` 描述操作，在 `createDefaultAppContributions()` 中注册               |
| 添加独立作用域             | [workbench/runtime](workbench/runtime/appServices.ts)             | 用 `defineAction()` 描述操作，通过 `registerCommandScope()` 和 `registerContribution()` 接入 |
| 接入宿主能力               | [workbench/adapters](workbench/adapters/defaultCommandContext.ts) | `createDefaultCommandContext()` 提供导航、窗口、设置等接口                                   |
| 修改命令面板或标题栏数据   | [workbench/queries](workbench/queries/index.ts)                   | 聚合菜单状态、快捷键标签与图标 ID，组件负责渲染                                              |
| 修改交互机制               | [kernel](kernel/index.ts)                                         | 处理命令校验和路由、菜单、快捷键解析、上下文表达式与快照，独立于应用状态和宿主               |

## 内置功能

- [app-shell](contributions/app-shell/index.ts) 通过 `AppShellCommandActions` 打开和关闭命令面板。
- [navigation](contributions/navigation/index.ts) 处理返回、主页、设置和背景设置导航。
- [theme](contributions/theme/index.ts) 与 [zoom](contributions/zoom/index.ts) 通过 `SettingsCommandPort` 提交设置，运行时组件应用变化。
- [window](contributions/window/index.ts) 处理置顶、全屏和最大化等窗口操作。多步命令用 `runDetailed()` 区分平台调用和后续提交，部分成功时返回 `partial_success` 和 `completedSteps`。

## 从注册到执行

根布局调用 `createAppServices()` 创建内核服务并注册默认操作。装配代码使用 `WORKBENCH_RUNTIME` 管理注册和释放，组件使用 [WORKBENCH](workbench/facade.ts) 提供的接口。

- `commandPaletteQuery` 从生效的快捷键规则派生标签。`titleBarQuery` 将保存的布局和[默认配置](workbench/titlebarRegistry.ts)合成展示数据，查询不会写回设置。
- `inspectCommand()` 检查可执行性。`executeCommandDetailed()`、`executeMenuContributionDetailed()` 返回执行结果，由调用方决定如何反馈。
- `dispatchKeybindingEvent()` 分发键盘事件。卸载功能时保留用户覆盖规则，同 ID 功能重新注册后恢复生效。

命令结果、快捷键优先级、错误处理和扩展示例见[交互架构](../../../../../docs/interaction-architecture.md)。
