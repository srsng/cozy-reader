# Conditions 模块说明

## 职责

中立条件表达式引擎：解析与求值 `key == "value" && !otherKey` 一类表达式。

## 公开接口

- `evaluateConditionExpression()` / `inspectConditionExpression()`
- `ConditionParseError`
- `ConditionSnapshot` / `ConditionValue` / `ConditionInspection` 等类型

## 依赖方向

- 纯逻辑，不依赖 interaction、settings、stores、platform 或 DOM。
- `interaction/kernel/context` 与 `settings/registry` 共用本实现，二者互不依赖。

## 不应放入本模块的内容

- context key 投影、订阅或应用状态读取
- settings schema、registry 或条件端口的装配逻辑
