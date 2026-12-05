# Kernel Keybindings 模块说明

## 职责

`interaction/kernel/keybindings` 提供快捷键系统内核：

1. 键盘事件监听与组合解析
2. 快捷键注册、冲突解析与用户规则合成
3. iframe 键盘桥接

## 生命周期模型

`KeybindingManager` 内部按两层管理快捷键：

1. `feature/default` 层：由全局默认 contributions 和动态 scoped feature 注册。
2. `user rules` 层：保存用户覆盖和禁用规则，不直接覆盖 `feature/default` 层。

读取、匹配、触发和查询快捷键时，管理器即时合成有效结果：

1. 用户覆盖规则优先于同 id 的 `feature/default` 快捷键。
2. 用户禁用规则会屏蔽同 id 的 `feature/default` 快捷键。
3. 动态 feature dispose 只移除 feature 层；用户规则保留，待同 id feature 重新注册后继续生效。
4. 曾经属于 feature 的用户规则，在对应 feature 卸载后不会单独残留为有效快捷键。
5. 没有匹配 `feature/default` 快捷键的纯用户规则，需使用 `user-` 或 `user.` 前缀 id，避免被误判为尚未挂载的 feature override。

## 公开接口

- `KeybindingManager`
- `KeybindingResolver`
- `KeybindingListener`
- `KeybindingUtils`
- `resolveKeybindingWhen()`
- `joinContextExpressions()`
- `isBlockedWebviewKeybinding()`
- `attachIframeKeybindingBridge()`
- `parseUserKeybindingRules()`
- `userKeybindingRuleToStaticKeybinding()`
- `KeybindingExecutionReport`
- `KeybindingExecutionReporter`
- 快捷键类型、平台差异映射与用户快捷键规则类型（`UserKeybindingPayload` / `UserKeybindingRule` / `KeybindingSettings` 归属 `settings/Keybindings.ts`，本模块 type-only 导入并 re-export）

`KeybindingManager.onDidChange()` 只表示合成后的 keybinding 集合需要重新读取。它是 invalidation 信号，不承诺精确事件次数；`destroy()` 属于 teardown，只清理注册状态与 listener，不触发 change。

## 执行语义

- `KeybindingManager` 只接受 detailed command executor：`inspectInvocation()` 与 `executeInvocationDetailed()`。
- `setExecutionReporter()` 是可选执行结果 hook，可上报命令快捷键和 handler-only 快捷键结果；当前生产 runtime 尚未装配统一 reporter。
- 命令快捷键上报 `kind: 'command'`，包含 invocation 与 `CommandExecutionResult`。
- handler-only 快捷键上报 `kind: 'handler'`，成功为 `status: 'completed'`，同步/异步异常为 `status: 'failed'`、`reasonCode: 'handler_error'`、`stage: 'handler'`。
- 本模块仍不负责 toast 或用户文案，反馈策略由 runtime/UI 决定。

## 装配方式

- `KeybindingManager` 由 `workbench/runtime` 创建并绑定 context key service 与 command executor。
- `workbench/runtime` 是 raw keybinding manager 的允许消费者；普通 UI 不应通过 `WORKBENCH` public facade 获取它。
- 默认快捷键由全局 contributions 注册。
- scoped feature 可以通过通用 contribution 注册 feature 快捷键。
- 用户快捷键设置由运行时解析为 `UserKeybindingRule` 后交给 `applyUserKeybindingRules()`，不应直接注册为 feature 快捷键。

## 依赖方向

- 依赖命令调用抽象与 context key 核心能力。
- 不导出应用级快捷键单例。

## 不应放入本模块的内容

- 应用级单例实例
- 默认动作装配
- 与具体组件生命周期耦合的运行时初始化
- reader 快捷键定义
