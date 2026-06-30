# Theme Contribution 说明

## 职责

`theme` contribution 负责主题效果相关交互：

1. 窗口效果切换命令
2. 命令面板中的具体效果条目
3. 基于 context key 的可见性与 toggled 状态

## 公开接口

- `themeActionDefinitions`
- `themeContribution`

## 装配方式

- 由 `createDefaultAppContributions()` 纳入默认 app contributions。
- 通过 app scope 命令上下文中的 user settings 与 context key 端口读取和更新主题效果状态。

## 依赖方向

- 依赖命令上下文中的设置端口与 context key 端口
- 不依赖 workbench 具体实现

## 不应放入本模块的内容

- 窗口控制
- 外部 feature 交互
- 应用导航
