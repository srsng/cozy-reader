# Zoom Contribution 说明

## 职责

`zoom` contribution 负责应用缩放相关交互：

1. 放大
2. 缩小
3. 重置缩放

## 公开接口

- `zoomActionDefinitions`
- `zoomContribution`

## 装配方式

- 由 `createDefaultAppContributions()` 纳入默认 app contributions。
- 通过 app scope 命令上下文中的 user settings 端口更新缩放设置。
- 缩放命令复用 app command helper 更新设置与 DOM 字号；运行时组件监听设置变化并复用同一 helper 同步 DOM，不在 UI 中重复实现 DOM 操作。

## 依赖方向

- 依赖命令上下文中的用户设置端口
- 不依赖 workbench 具体实现

## 不应放入本模块的内容

- 窗口控制
- 主题效果
- 外部 feature scoped 交互
