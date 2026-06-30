# App Shell Contribution 说明

## 职责

`app-shell` contribution 负责应用壳级交互能力：

1. 命令面板打开与关闭
2. 对应的全局快捷键入口

## 公开接口

- `appShellActionDefinitions`
- `appShellContribution`

## 装配方式

- 由 `createDefaultAppContributions()` 纳入默认 app contributions。
- 通过 `registerActionDefinitions()` 注册 app scope 命令、菜单与快捷键。

## 依赖方向

- 依赖命令上下文中的应用壳状态接口
- 不依赖 workbench 具体实现

## 不应放入本模块的内容

- 路由导航
- 窗口控制
- 外部 feature scoped 交互
