# Workbench 模块说明

## 职责

`workbench` 目录负责应用级交互系统装配：

1. 为普通 UI 暴露 `WORKBENCH` facade
2. 为 UI 暴露只读 query facade
3. 隔离 runtime/bootstrap 装配入口，避免普通 UI 直接访问 raw services

## 公开接口

- `WORKBENCH`：向 Svelte 组件树提供 UI-facing workbench facade 的注入 token
- `createCommandPaletteQuery()`：创建命令面板查询接口，内部从 keybinding registry 派生展示 label
- `createTitleBarQuery()`：创建标题栏查询接口
- `titlebarRegistry.ts`：titlebar contribution 默认图标、出厂默认布局 `DefaultTitleBarConfig` 与默认 section 推断
- `completeTitleBarConfig()` / `synthesizeTitleBarConfig()`（`queries/titlebarLayout.ts`）：只读合成标题栏布局，缺失 contribution 补 disabled 项，空配置以出厂默认为种子，不写回 settings

`WORKBENCH` facade 提供：

- `inspectCommand(invocation)`
- `executeCommandDetailed(invocation)`
- `executeMenuContributionDetailed(contribution)`
- `dispatchKeybindingEvent(event)`
- `commandPaletteQuery`
- `titleBarQuery`

普通 UI 不直接注入底层 command/menu/context service token，也不导入 `WORKBENCH_RUNTIME`。

## 装配方式

- 根布局从 `workbench/runtime` 创建 app services，并 provide `WORKBENCH` facade。
- runtime/bootstrap 通过 `workbench/runtime` 深路径使用 `WORKBENCH_RUNTIME`。
- `workbench` public barrel 不导出 `createAppServices()`、`createDefaultCommandContext()` 或 `WORKBENCH_RUNTIME`。

## 依赖方向

- `workbench` 可以依赖 `interaction/kernel`、`interaction/contributions`、`state`、`stores`、`settings`、`platform`
- `UI components` 应优先通过 `workbench/queries` 获取只读展示数据
- `workbench` 不应被底层交互核心依赖
- `workbench` 不得 import 或静态感知 `reader`

## 不应放入本模块的内容

- 命令解析与执行内核实现
- 菜单解析与排序内核实现
- 快捷键解析内核实现
- feature contribution 定义
- reader 专用注册入口或 reader 专用特判
