# Kernel Context 模块说明

## 职责

`interaction/kernel/context` 提供交互条件判断内核：

1. context key 快照存取
2. 表达式求值与诊断（解析引擎复用中立 `$lib/conditions/expression`）
3. projection 注册与冲突检查

## 公开接口

- `ContextKeyService`
- `CONTEXT_KEY_SERVICE`
- `ContextKey`
- `evaluateContextKeyExpression()`
- `inspectContextKeyExpression()`

## 装配方式

- `ContextKeyService` 由 `workbench/runtime` 创建。
- app context projection 由 `state/contextSnapshot` 注册。
- feature context projection 通过 contribution 或 feature 自己的动态注册流程接入。

## 依赖方向

- 仅依赖纯表达式逻辑与通用工具。
- 不依赖 `AppState`、`stores` 或 reader 状态同步实现。

## 不应放入本模块的内容

- 应用状态投影注册
- modal/dialog 等宿主状态写回逻辑
