# 交互模块设计与架构

## 文档定位

本文描述 Cozy Reader 桌面端交互模块的当前设计与架构。重点是模块边界、分层职责、执行结果模型、错误传播路径、反馈策略和扩展方式。

本文不是过程记录；所有内容均以稳定架构和维护约束为准。

## 设计目标

1. 用 `kernel + contributions + workbench` 三层结构承载全局交互系统。
2. 用结构化 inspection / execution result 表达命令、菜单和快捷键的执行语义。
3. 让 UI 通过 `WORKBENCH` facade 和 query facade 消费交互能力，避免直连底层 raw services。
4. 保持 `interaction` 与 `reader` 的单向包边界：`reader -> interaction`。
5. 让错误分类、执行阶段、用户反馈和 runtime 装配职责各自停留在清晰层次内。

## 非目标

1. `kernel` 不负责 toast、弹窗、文案或用户反馈策略。
2. `interaction` 不包含 reader 专用命令、菜单、快捷键或 reader runtime。
3. `workbench` public facade 不暴露 raw command、menu、context、keybinding service。
4. 不引入全局反馈广播中心。
5. 不为未知插件系统、事务系统或完整运行时 effect reporter 预留额外抽象。

## 设计原则

1. KISS：每一层只承担当前明确职责，不用泛化抽象掩盖边界问题。
2. YAGNI：只保留当前代码已使用、测试可验证的扩展点。
3. DRY：命令执行、菜单执行和快捷键触发都复用同一套详细执行结果，而不是各自定义布尔语义。
4. SOLID：
    - `kernel` 只负责纯交互核心能力。
    - `contributions` 只负责 feature 交互声明。
    - `workbench` 只负责应用级装配、query 和 UI-facing facade。
    - UI 只负责展示、用户反馈和最终交互体验。

## Keybinding 与 Shortcut 命名边界

`keybinding` 是交互领域模型，负责按键组合注册、解析、优先级、用户覆盖、禁用、事件分发和命令执行。中文文档可称为“快捷键”，但代码中的交互领域命名应以 `keybinding` 为准。

`shortcut` 只表示 UI 组件或第三方组件 API 中的展示术语，不作为 `interaction` 领域模型名。

统一命名的动机是消除双事实来源：菜单贡献曾可手写 `defaultShortcut` 展示文本，与 action 注册的真实 keybinding 表达同一件事。一旦用户覆盖、禁用或平台选择了不同组合键，手写文本就会与真实绑定状态脱节。因此展示文本只能从合成后的 keybinding 集合派生；没有真实 keybinding 的命令不展示伪快捷键，这是预期行为而非回归。

约束：

1. `interaction` 领域层不提供 `ShortcutQuery`、`shortcutQuery` 或 `createShortcutQuery()`。
2. `WorkbenchFacade` 不暴露独立的 `shortcutQuery` 或无真实调用点的 `keybindingQuery`。
3. 命令面板条目字段使用 `keybindingLabel`，不使用 `shortcut`。
4. `MenuContribution` 和 action definition 不提供 `defaultShortcut`；菜单贡献不能手写快捷键展示兜底文本。
5. 快捷键展示文本只能从 `KeybindingManager` 合成后的有效 keybinding 集合派生。
6. UI 组件 API 可以保留 `Command.Shortcut` 等 slot / 组件命名；这是展示层 API，不改变领域模型命名。
7. WebView 中需要屏蔽的浏览器内建组合键按 keybinding 语义命名，例如 `blockedWebviewKeybindings` 和 `isBlockedWebviewKeybinding()`。
8. 检查命名边界时应以 `apps/desktop/src/lib/interaction/**` 等领域路径为准，不用全仓库 `rg shortcut` 作为硬性准入条件。

## 总体结构

```text
apps/desktop/src/lib/interaction/
  kernel/
    commands/
    context/
    keybindings/
    menus/
  contributions/
    app-shell/
    navigation/
    theme/
    window/
    zoom/
  workbench/
    adapters/
    queries/
    runtime/

apps/desktop/src/lib/reader/interaction/
  ids.ts
  contextKeys.ts
  runtime.ts
  actions.ts
  contribution.ts
  index.ts
```

核心依赖方向：

```mermaid
flowchart LR
    UI["普通 UI"] --> Workbench["interaction/workbench\nWORKBENCH facade + queries"]
    Workbench --> Kernel["interaction/kernel"]
    Workbench --> Contributions["interaction/contributions"]
    Contributions --> Kernel

    ReaderRoute["reader route"] --> WorkbenchRuntime["workbench/runtime\nWORKBENCH_RUNTIME"]
    ReaderRoute --> ReaderInteraction["reader/interaction"]
    ReaderInteraction --> Contributions
    ReaderInteraction --> Kernel
```

约束：

1. `kernel` 不依赖 `workbench`、`contributions`、UI、reader 或应用运行时状态。
2. `contributions` 依赖 `kernel` 的通用协议，但不依赖 `workbench` 实例。
3. `workbench` 可以依赖 `kernel`、`contributions` 和应用运行时状态。
4. `interaction` 不得 import、导出或静态感知 `reader/interaction`。
5. `reader/interaction` 可以依赖 `interaction` 暴露的通用协议。

## 三层职责

### `interaction/kernel`

`kernel` 是纯交互内核，提供命令、菜单、快捷键和 context key 的基础能力。

职责：

1. 注册、检查和执行命令。
2. 解析 context key 表达式并返回 `ContextKeyInspection`。
3. 注册、检查和执行菜单贡献。
4. 解析、合成和分发快捷键。
5. 产出稳定的结构化执行结果和失败原因。

不负责：

1. 默认 app 命令或 reader 命令定义。
2. 应用状态投影注册。
3. UI 组件、toast、弹窗或文案。
4. 应用级 service 单例。

### `interaction/contributions`

`contributions` 保存全局内建 feature 的交互声明。

职责：

1. 定义全局 app-shell、navigation、theme、window、zoom 等 feature 的命令、菜单、快捷键和 context projection。
2. 提供 `InteractionContribution` / builder 协议。
3. 提供 app scope command helper，例如 `defineKnownAction()`。
4. 组合默认全局 contributions。

不负责：

1. 创建或持有运行时 service。
2. reader 专用贡献。
3. UI 查询模型。
4. 反馈策略。

### `interaction/workbench`

`workbench` 是应用级装配层，也是普通 UI 的交互入口。

职责：

1. 创建 app 级交互运行时。
2. 注册默认全局 contributions。
3. 暴露 `WORKBENCH` public facade。
4. 暴露 command palette、titlebar 等 query facade。
5. 隔离 runtime/bootstrap 所需 raw services。

不负责：

1. 改写 `kernel` 的失败语义。
2. 定义 feature 命令。
3. 持有 UI 组件构造器。
4. 直接内置 reader 特判。

## Public Facade 与 Runtime 边界

普通 UI 只能通过 `WORKBENCH` 注入 `WorkbenchFacade`。

`WorkbenchFacade` 当前暴露：

```ts
type WorkbenchFacade = {
    commandPaletteQuery: CommandPaletteQuery;
    titleBarQuery: TitleBarQuery;
    inspectCommand(invocation: CommandInvocation): CommandInspectionResult;
    executeCommandDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
    executeMenuContributionDetailed(contribution: MenuContribution): Promise<MenuExecutionResult>;
    dispatchKeybindingEvent(event: KeyboardEvent): void;
};
```

内部 runtime/bootstrap 才能使用 `WORKBENCH_RUNTIME`。

`WorkbenchRuntimeServices` 包含 raw services：

1. `contextKeys`
2. `commandService`
3. `commandRouter`
4. `menuService`
5. `keybindingManager`
6. `registerCommandScope()`
7. `registerContribution()`
8. `registerContributions()`

边界规则：

1. 根布局创建 app services 后，只把 `facade` 作为 `WORKBENCH` provide 给普通 UI。
2. `WORKBENCH_RUNTIME` 只允许 runtime/bootstrap 文件使用。
3. `$lib/interaction/workbench` public barrel 不导出 `WORKBENCH_RUNTIME` 或 `createAppServices()`。
4. 普通 UI 不注入 `COMMAND_SERVICE`、`COMMAND_ROUTER`、`MENU_SERVICE`、`CONTEXT_KEY_SERVICE` 或 `WORKBENCH_RUNTIME`。
5. UI 如果需要只读展示数据，应通过 query facade，而不是自行组合 raw services。

## Reader 边界

`reader/interaction` 是 reader 自身的交互包。

职责：

1. 定义 reader command id 与 reader command scope。
2. 定义 reader context key。
3. 创建 reader command runtime。
4. 创建 reader contribution。
5. 提供 reader command invocation helper 和 detailed execution helper。

公开接口包括：

1. `ReaderCommandId`
2. `READER_COMMAND_SCOPE`
3. `ReaderContextKey`
4. `createReaderCommandInvocation()`
5. `executeReaderCommandDetailed()`
6. `isCommandExecutionCommitted()`
7. `createReaderCommandRuntime()`
8. `createReaderContribution()`

装配方式：

1. reader route 注入内部 `WORKBENCH_RUNTIME`。
2. reader 自己创建 runtime。
3. reader 通过 `registerCommandScope()` 注册 reader scope。
4. reader 通过 `registerContribution()` 注册 reader contribution。
5. reader 卸载时 dispose scope 与 contribution。

约束：

1. `interaction` 不依赖 reader。
2. reader UI 执行命令时走 `WORKBENCH` facade + `executeReaderCommandDetailed()`。
3. reader 不提供绕开 workbench 的第二套公共装配入口。
4. reader 不提供只返回 `boolean` 的执行 helper。

## Context 模型

`ContextKeyService` 管理 context key 快照、表达式求值和 expression inspection。

核心思想是：表达式解析或求值问题不直接抛给普通调用方，而是进入结构化 inspection 结果。

`CommandExecutionContext.contextKeys` 必须提供：

```ts
type CommandContextKeyAccessor = {
    match(expression: ContextKeyExpression): boolean;
    inspect(expression: ContextKeyExpression): ContextKeyInspection;
    getSnapshot(): ContextKeySnapshot;
};
```

约束：

1. `inspect()` 是命令和菜单诊断的基础。
2. `referencedContextKeys` 来自 `ContextKeyInspection.referencedKeys`。
3. 普通 UI 不直接持有可写的 `ContextKeyService`。
4. 应用状态和 reader 状态只通过 projection 写入 context key 层。

## 命令模型

### 命令调用

命令通过 `CommandInvocation` 表达：

```ts
type CommandInvocation = {
    scope?: CommandScope;
    commandId: CommandReference;
    payload?: CommandPayload;
    args?: CommandPayload[];
};
```

`CommandService` 管理单个 scope 内的命令，`CommandRouter` 管理多 scope 路由。

### 命令检查

命令检查使用 `inspectInvocation()`，返回 `CommandInspectionResult`。

可恢复的阻塞原因：

1. `missing_scope`
2. `missing_command`
3. `disabled`
4. `invalid_args`
5. `rejected`

检查规则：

1. inspection 只读，不执行命令。
2. enablement 不满足返回 `disabled`。
3. 参数 schema 校验失败返回 `invalid_args`。
4. `canRun()` 或 `inspectRun()` 拒绝返回 `rejected`。
5. scope 缺失由 `CommandRouter` 表达为 `missing_scope`。

### 命令执行

命令执行使用 `executeInvocationDetailed()`，返回 `CommandExecutionResult`。

```ts
type CommandExecutionStatus =
    | 'completed'
    | 'intent_committed'
    | 'blocked'
    | 'failed'
    | 'partial_success';
```

状态语义：

1. `completed`：命令完成，返回 `value`。
2. `intent_committed`：本地意图已提交，但后续 runtime effect 或 post commit 阶段仍可能异步发生。
3. `blocked`：命令未进入 handler，失败发生在 `preflight`。
4. `failed`：命令进入执行阶段后失败，例如 handler 抛错或 result schema 非法。
5. `partial_success`：多步副作用完成了部分步骤，但整体语义未完成。

失败原因：

1. `blocked.reasonCode` 使用 `CommandBlockReason`。
2. `failed.reasonCode` 为 `handler_error` 或 `invalid_result`。
3. `partial_success.reasonCode` 固定为 `partial_success`。

执行阶段：

```ts
type CommandExecutionStage =
    | 'preflight'
    | 'handler'
    | 'state_commit'
    | 'runtime_effect'
    | 'post_commit';
```

约束：

1. `status` 是命令结果的主 discriminant。
2. UI 不以 `boolean` 判断命令结果。
3. handler 抛错保留原始错误并返回 `handler_error`。
4. `resultSchema` 校验失败返回 `invalid_result`。
5. 普通 `run()` 只会被保守映射为 `completed` 或 `intent_committed`。
6. 精确阶段、`partial_success` 和多步副作用必须由 `runDetailed()` 显式产出。
7. `runDetailed()` 不能绕过参数、enablement、`canRun()` / `inspectRun()` 和 `resultSchema` 校验。

## 副作用提交模型

命令不是同一种副作用模型。架构显式区分三类：

### 纯运行时调用

命令直接调用运行时或平台能力，不先提交本地状态。

典型例子：

1. `navigate.home`
2. `navigate.back`
3. `window.close`
4. `window.minimize`
5. reader 翻页、章节跳转

这类命令成功通常返回 `completed`，失败返回 `failed`。

### 本地意图提交

命令先提交本地状态，外部效果由 runtime 后续异步兑现。

典型例子：

1. `theme.effects.set`
2. `zoom.in`
3. `zoom.out`
4. `zoom.reset`

这类命令可返回 `intent_committed`。该状态只说明本地意图已经提交，不承诺后续 runtime effect 一定成功。

### 多步副作用串联

命令串行执行多个副作用步骤。

典型例子：

1. `window.maximize`
2. `window.toggleFullscreen`
3. `window.setAlwaysOnTop`
4. `window.toggleAlwaysOnTop`

这类命令由 `runDetailed()` 显式表达阶段和完成步骤。若前一步成功、后一步失败，返回 `partial_success` 并携带 `completedSteps`。

## 菜单模型

`MenuService` 管理菜单贡献注册、可见性、启用态、toggled 状态和菜单执行。

菜单检查使用 `inspect()`，返回 `MenuContributionInspection`。

检查结果包含：

1. `visible`
2. `enabled`
3. `toggled`
4. `commandExists`
5. `commandInspection`
6. `visibility`
7. `enablement`
8. `toggledInspection`

菜单执行使用 `executeDetailed()`，返回 `MenuExecutionResult`。

`MenuExecutionResult` 分两类：

1. `source: 'menu'`：菜单层阻塞。
2. `source: 'command'`：菜单层通过，结果来自命令执行。

菜单层阻塞原因：

1. `menu_hidden`：`when` 不满足。
2. `menu_disabled`：菜单自身 `enablement` 不满足。

约束：

1. `executeDetailed()` 面向 UI，执行时尊重 `when`。
2. 菜单层通过后，命令缺失、命令 disabled、参数非法、handler 失败都进入 `source: 'command'`。
3. 执行结果携带同一次 preflight 的 inspection，UI 不需要重新调用 `inspect()`。
4. 菜单内核不依赖具体 UI、标题栏组件或命令面板组件。

## 快捷键模型

`KeybindingManager` 管理快捷键注册、用户覆盖、禁用规则、事件分发和执行结果上报。

### 命名与展示派生

命令面板展示快捷键时，不维护第二套 shortcut 数据源。`CommandPaletteQuery` 直接从 keybinding registry 的窄接口读取：

```ts
type CommandPaletteKeybindingRegistry = {
    getKeybindingsForInvocation(invocation: CommandInvocation): readonly StaticKeybinding[];
    onDidChange(listener: () => void): Disposable;
};
```

展示字段为：

```ts
keybindingLabel?: string;
```

派生规则：

1. 对每个菜单项的 command invocation 调用 `getKeybindingsForInvocation(invocation)`。
2. 使用返回集合中的第一个 keybinding 作为 primary。
3. `keybindingLabel` 由 primary keybinding 的组合键格式化得到。
4. 没有有效 keybinding 时不展示 label。
5. 用户禁用 primary 后，如果同一 invocation 仍有其他有效 keybinding，则按合成结果自然 fallback；如果没有，则不展示 label。

`getKeybindingsForInvocation()` 的排序语义同时决定展示 primary：`user` 优先于 `feature/default/legacy`，同 source 下后注册优先。命令面板展示的是“命令绑定了哪些按键”，不按当前 context 或 `when` 过滤；即使某个 keybinding 在命令面板打开时被 keydown pipeline guard 阻止，命令面板仍可以展示它的 label。

### 生命周期分层

快捷键分两层管理：

1. `feature/default` 层：由默认全局 contributions 和动态 feature 注册。
2. `user rules` 层：保存用户覆盖与禁用规则。

合成规则：

1. 用户覆盖优先于同 id 的 feature/default 快捷键。
2. 用户禁用规则屏蔽同 id 的 feature/default 快捷键。
3. 动态 feature dispose 只移除 feature/default 层。
4. 用户规则保留，等待同 id feature 重新注册后继续生效。
5. 没有对应 feature/default 的纯用户规则应使用 `user-` 或 `user.` 前缀 id。

### 用户规则来源

用户 keybinding 规则的唯一持久化来源是 `UserSettings.keybindings.rules`：

```ts
keybindings: {
    rules: UserKeybindingRule[];
}
```

settings store 通过 runtime projection 应用到 `KeybindingManager`。`KeybindingManager` 保存的用户规则只是运行时派生状态，用于解析、屏蔽和展示查询；它不负责加载、保存或定义第二套 keybinding store。

### 变更事件

`KeybindingManager.onDidChange()` 是 invalidation 信号，只表示调用方应重新读取 keybinding 派生数据。

触发规则：

1. `register()` 成功写入后触发。
2. register disposable 真实删除当前注册对象时触发。
3. `unregister(id)` 只有实际删除了 id 时触发。
4. `applyUserKeybindingRules(rules)` 设置新 rules 后触发，不做深比较。
5. user rules disposable 只有真实回滚当前 rules 时触发。
6. `registerKeybindings()` 复用单个 `register()` 的语义，批量注册期间允许多次触发。
7. `destroy()` 只做 teardown，不触发 change，并清理 listener。

明显 no-op 不触发 change，例如注销不存在的 id、旧 disposable 尝试删除已被覆盖的注册对象、过期 user rules disposable 回滚失败、listener 自身已 dispose。

### Action 注册与查询可见性

action definition 装配顺序为：

1. commands
2. keybindings
3. menus

该顺序只保证菜单贡献对 query 可见时，对应 keybinding 已经注册并可被命令面板读取。它不引入 action 注册事务、跨服务批处理或 query 层 microtask coalescing。`onDidChange()` 仍只是 invalidation；调用方不能依赖某次 keybinding change 发生时菜单已经可见。

取舍理由：命令是菜单与 keybinding 的共同依赖，必须先注册；菜单注册会立即触发 query change，因此 keybinding 必须早于菜单，否则菜单可见瞬间读不到 label。事务或批处理能把装配收敛为单次通知，但会把装配语义扩散到多个 kernel service，复杂度超过展示派生本身的需要。

### 执行语义

`KeybindingManager` 只接受 detailed command executor：

```ts
type CommandExecutor = {
    inspectInvocation(invocation: CommandInvocation): CommandInspectionResult;
    executeInvocationDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
};
```

执行结果可通过 `KeybindingExecutionReporter` 上报：

1. 命令快捷键：`kind: 'command'`，包含 invocation 与 `CommandExecutionResult`。
2. handler-only 快捷键：`kind: 'handler'`，成功为 `completed`，异常为 `handler_error`。

约束：

1. 快捷键内核不负责 toast。
2. 快捷键 handler 异常不能只停留在日志里。
3. handler-only 快捷键必须通过 discriminated result 表达失败。
4. reader iframe 快捷键桥接通过 `WorkbenchFacade.dispatchKeybindingEvent()` 分发事件，不直接获取 raw keybinding manager。

## Query Facade

`interaction/workbench/queries` 为 UI 提供只读查询模型。

当前 query：

1. `commandPaletteQuery`
2. `titleBarQuery`

规则：

1. query 返回 UI 可消费的纯 descriptor / query model。
2. query 不 import `$lib/components/**`。
3. 标题栏静态组件注册表留在 UI 层。
4. UI 聚合展示数据时优先使用 query facade，而不是自行读取多个 kernel service。
5. `commandPaletteQuery` 同时订阅 menu 与 keybinding 变更，并在任一来源变化时通知调用方重新读取。
6. `commandPaletteQuery` 可以依赖 keybinding registry 的窄接口，但普通 UI 不能直接访问 raw `KeybindingManager`。
7. 不新增独立 shortcut query；只有出现第二个真实 keybinding 展示调用点时，才考虑抽出新的 query facade。

## 错误分类

### 装配错误

装配错误代表系统接线错误或开发态不变量破坏，应直接抛异常。

例子：

1. 重复注册 command、menu、scope 或 context projection。
2. contribution 注册时引用不存在的 command scope。
3. projection 冲突。

这类错误不能伪装成普通执行失败。

### 可恢复阻塞

命令没有进入 handler，返回 `blocked`。

例子：

1. scope 缺失。
2. 命令缺失。
3. context 不满足。
4. 参数非法。
5. runtime 预检拒绝。

### 执行失败

命令已进入执行阶段，但未正常完成。

例子：

1. handler 抛错。
2. result schema 校验失败。

这类结果保留原始错误，交由上层决定日志和反馈。

### 部分成功

多步副作用执行了部分步骤，但整体未完成。

例子：

1. 平台状态已改变，但本地状态保存失败。
2. 前置副作用成功，post commit 失败。

这类结果不能压成普通失败或普通成功，必须返回 `partial_success`。

## 错误传播路径

### UI 直接触发

命令面板、标题栏按钮、菜单按钮、设置页控件和 reader 设置入口通过 `WORKBENCH` facade 或 reader detailed helper 执行。

传播顺序：

1. `kernel` 返回结构化 inspection / execution result。
2. `workbench` facade 透传结果。
3. 调用方根据 `status`、`source`、`reasonCode` 和入口语境决定 UI 行为。

### 快捷键触发

快捷键没有稳定的组件调用点，因此通过执行 reporter 或 workbench runtime 收口。

传播顺序：

1. `KeybindingManager` 解析键盘事件。
2. 命令快捷键调用 detailed executor。
3. handler-only 快捷键捕获同步或异步异常。
4. 执行结果通过 discriminated report 暴露给上层。

## 反馈策略

基础原则：

1. `kernel` 不产出用户文案。
2. `reasonCode` 表达语义，不绑定 UI 文案。
3. 同一失败原因在不同入口可以有不同反馈。
4. UI 或 runtime feedback adapter 才能决定是否 toast、记录日志或静默。

默认建议：

1. `disabled`、`rejected`、`invalid_args` 通常不 toast，应优先通过禁用态、隐藏态或输入校验表达。
2. `missing_scope`、`missing_command`、`invalid_result` 更接近装配或实现问题，优先记录日志。
3. `handler_error` 和 `partial_success` 可以根据入口展示用户可见失败反馈。
4. `intent_committed` 不代表后续 runtime effect 成功；若要展示异步 effect 失败，需要独立 runtime effect reporter 设计。

## Raw Service 访问规则

普通 UI 禁止直接访问：

1. `COMMAND_SERVICE`
2. `COMMAND_ROUTER`
3. `MENU_SERVICE`
4. `CONTEXT_KEY_SERVICE`
5. `WORKBENCH_RUNTIME`

允许访问 raw runtime service 的位置应限于：

1. 根布局 provider。
2. reader route runtime 装配。
3. `lib/components/runtime/**` 中的 runtime 组件。
4. `interaction/workbench/runtime/**`。
5. `interaction/kernel/**` 内部实现。

这个规则的目的不是隐藏能力，而是保证 UI-facing 语义只有一套：`WORKBENCH` facade + detailed result + query facade。

## 扩展方式

### 新增全局命令

1. 在对应 feature contribution 中定义 command。
2. 使用 `defineKnownAction()` 或通用 action DSL 绑定命令、菜单、快捷键。
3. 如果命令需要参数或返回值校验，补充 schema。
4. 如果命令有 runtime 预检，使用 `canRun()` 或 `inspectRun()`。
5. 如果命令涉及本地意图提交或多步副作用，使用 `executionModel` 或 `runDetailed()` 明确结果语义。

### 新增菜单项

1. 在 contribution 中注册 `MenuContribution`。
2. 用 `when` 控制可见性。
3. 用 `enablement` 控制菜单层可执行性。
4. 用 command inspection 表达命令层不可执行原因。
5. UI 执行时调用 `executeMenuContributionDetailed()`。
6. 不在菜单贡献中手写快捷键 label；需要展示快捷键时，必须注册真实 keybinding，由 query 从合成结果派生。

### 新增快捷键

1. 在 contribution 中注册 feature/default 快捷键。
2. 关联 `commandId` / `commandScope`，优先使用命令快捷键。
3. 只有必须直接处理事件时才使用 handler-only 快捷键。
4. handler-only 快捷键需要保证异常能进入 `KeybindingExecutionReport`。

### 新增 Reader 交互

1. 在 `reader/interaction` 中定义 reader command id、context key 和 runtime 行为。
2. 通过 `createReaderContribution()` 暴露 reader contribution。
3. 在 reader route 使用 `WORKBENCH_RUNTIME` 注册 reader scope 与 contribution。
4. UI 执行 reader 命令时使用 `executeReaderCommandDetailed()`。

## 结构性保护

当前架构通过结构测试固化关键边界：

1. `interaction` 实现与测试代码不得 import reader 模块。
2. `interaction/workbench` 实现与测试代码不得 import UI 组件。
3. scoped command 注册不得通过 `as any` 抹平类型边界。
4. 根布局不得 provide raw interaction service token 给普通 UI。
5. 根布局 data 不暴露 app interaction services。
6. 普通 UI 模块不得使用 raw tokens 或 `WORKBENCH_RUNTIME`。

修改交互模块时，至少需要根据影响范围运行：

1. `pnpm check:desktop`
2. `pnpm test:desktop`
3. `pnpm test`

涉及特定子系统时，应优先补充或运行对应测试：

1. commands：`commandService.test.ts`、`commandRouter.test.ts`
2. menus：`menuService.test.ts`
3. keybindings：`keybindingManager.test.ts`、`keybindingResolver.test.ts`
4. workbench runtime：`appServices.test.ts`
5. reader interaction：`reader/interaction/*.test.ts`
6. structure：`interaction/remediationStructure.test.ts`
