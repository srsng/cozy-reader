# Navigation Contribution 说明

## 职责

`navigation` contribution 负责应用导航相关交互：

1. 返回主页
2. 返回上一页
3. 打开设置与背景设置

## 公开接口

- `navigationActionDefinitions`
- `navigationContribution`

## 装配方式

- 由 `createDefaultAppContributions()` 纳入默认 app contributions。
- 通过 app scope 命令上下文中的 `navigation` 端口执行实际导航。

## 依赖方向

- 依赖命令上下文中的导航端口
- 不依赖 workbench 具体实现

## 不应放入本模块的内容

- 窗口控制
- 缩放逻辑
- 外部 feature 行为
