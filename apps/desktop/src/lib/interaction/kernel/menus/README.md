# Kernel Menus 模块说明

## 职责

`interaction/kernel/menus` 提供菜单贡献的纯内核实现：

1. 菜单贡献注册
2. 可见性、可执行性与 toggled 检查
3. 菜单项排序与执行入口

## 公开接口

- `MenuService`
- `MENU_SERVICE`
- `MenuId`
- `MenuCategory`
- `MenuContribution`
- `MenuContributionInspection`
- `MenuExecutionResult`

## 执行语义

- 调用方使用 `executeDetailed()`。
- `inspect()` 会同时返回菜单层 visibility / enablement / toggled 诊断和命令层 `commandInspection`。
- `executeDetailed()` 面向 UI，先检查 `when`，再检查 menu `enablement`，最后执行命令 detailed API。
- `when` 不满足返回 `source: 'menu'`、`reasonCode: 'menu_hidden'`。
- menu `enablement` 不满足返回 `source: 'menu'`、`reasonCode: 'menu_disabled'`。
- 菜单层通过后，命令缺失、命令 disabled、参数非法、handler 失败都进入 `source: 'command'`。
- 最终执行语义尊重菜单 `when`；不再保留跳过 visibility 的旧 `execute()` 入口。

## 装配方式

- `MenuService` 由 `workbench/runtime` 创建，并通过 `CommandRouter` 执行 menu invocation。
- 默认菜单由全局 contributions 注册。
- `MenuCategory` 是开放字符串类型，外部 feature 可以注册自有分类；global kernel 不声明 reader 专用分类。

## 依赖方向

- 依赖命令调用抽象与 context key 核心能力。
- 不依赖具体 UI、标题栏实现或命令面板组件。

## 不应放入本模块的内容

- UI 渲染逻辑
- 应用级菜单装配
- feature 级菜单声明
