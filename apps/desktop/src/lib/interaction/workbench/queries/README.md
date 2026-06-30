# Queries 模块说明

## 职责

`queries` 目录负责为 UI 提供只读交互查询接口。

当前包含：

1. `ShortcutQuery`：读取命令调用的主快捷键展示文本
2. `CommandPaletteQuery`：为命令面板聚合可直接渲染的数据
3. `TitleBarQuery`：为标题栏运行态与配置页聚合纯 descriptor 与菜单状态

## 公开接口

- `createShortcutQuery()`
- `createCommandPaletteQuery()`
- `createTitleBarQuery()`

## 装配方式

- `workbench/runtime` 创建 query facade 并随 `WORKBENCH` 暴露给 UI。
- query 只读取 kernel 服务当前状态，不负责注册 contribution。
- UI 需要跨命令、菜单、快捷键聚合展示时，应先扩展 query facade。
- `TitleBarQuery` 只返回 id、标题、分类、iconId、菜单状态等纯数据，不持有 Svelte 组件或图标组件。

## 依赖方向

- `queries` 可以依赖 `kernel` 暴露的服务与 `workbench runtime` 创建的运行时对象
- `UI components` 应优先依赖 `queries`，而不是自行横跨多个交互服务拼装展示数据
- `queries` 不得静态依赖 feature 包或 reader 包
- `queries` 不得静态依赖 `$lib/components/**`；标题栏静态组件注册表属于 UI 层。

## 不应放入本模块的内容

- 命令执行逻辑
- 菜单注册逻辑
- 快捷键注册逻辑
- feature contribution 定义
- Svelte 组件、组件注册表或 UI 图标组件
