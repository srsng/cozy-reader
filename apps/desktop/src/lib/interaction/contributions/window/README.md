# Window Contribution 说明

## 职责

`window` contribution 负责窗口级交互：

1. 窗口状态切换
2. 标题栏和命令面板中的窗口操作入口
3. 相关快捷键声明

## 公开接口

- `windowActionDefinitions`
- `windowContribution`

## 装配方式

- 由 `createDefaultAppContributions()` 纳入默认 app contributions。
- 通过 app scope 命令上下文中的 `window` 端口调用宿主窗口能力。
- 标题栏与命令面板入口均由同一组 action definitions 派生。
- `window.setAlwaysOnTop`、`window.toggleAlwaysOnTop`、`window.toggleFullscreen`、`window.maximize` 使用 `runDetailed()` 表达 runtime effect 与 post-commit 阶段。
- 多步窗口命令在 runtime effect 已完成但保存/提交状态失败时返回 `partial_success`，并携带 `completedSteps`。

## 依赖方向

- 依赖命令上下文中的窗口端口与设置端口
- 不依赖 workbench 具体实现

## 不应放入本模块的内容

- 外部 feature 交互
- 应用导航
- 主题效果切换
