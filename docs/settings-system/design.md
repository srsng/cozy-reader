# Settings 系统边界重构设计

## 背景

本重构不是一次独立的设置页重写，也不是单纯删除 `settings-registry`。它是一轮以 settings 模块为核心、必要时调整 `interaction` 与 workbench 装配边界的重构。

当前系统里同时存在三类对象：

1. **持久化运行时状态**：`UserSettings`，启动时优先从 `settings.json` 恢复，运行期作为普通 runtime store 使用，并单向写回持久化。
2. **非持久化运行时状态**：`AppState`，只存在内存中，例如 fullscreen、devtools 可用性、窗口效果可用性。
3. **运行时副作用**：DOM zoom、Tauri window always-on-top、window effects、theme 初始化等。

现有代码的问题不是“settings 和 interaction 有耦合”本身，而是耦合方向和写入所有权不稳定：

1. `settings/Layout.ts` 知道太多 interaction contribution id、默认标题栏行为和图标映射。
2. `interaction/contributions` 直接读写 `Writable<UserSettings>`，命令拿到了过宽的全局 store。
3. `settings-registry` 直接复用 `interaction/kernel/context` 的 `ContextKeyService` 做设置项条件判断。
4. runtime 复用 `interaction/contributions` helper，例如 `ZoomRuntime` 从 contribution 导入 `setDomZoom()`。
5. effectful 设置的提交语义不统一，有些由设置页写，有些由 command 写，有些由 runtime 兑现。

目标不是追求“零耦合”，而是把 settings 子系统收敛成一个清晰模块。纯 settings 模型和 registry 不绑定 `interaction`；`interaction` 只通过窄端口表达用户意图；需要写入 `UserSettings` 的命令由 settings 模块内部的 command port adapter 统一接入。

目标模块边界：

```text
utils/persistence/     通用持久化能力：adapter、恢复、dirty、debounce、flush
settings/              统一 runtime state 模块：persisted slice、ephemeral slice、registry、command port
interaction/           命令、快捷键、菜单，通过 settings 窄端口表达用户意图
components/runtime/    观察 settings/app-state，兑现 DOM/Tauri/theme 副作用
```

目标不是把一个 settings 子系统拆到多个顶层目录。现有 `settings-registry/` 可以作为迁移起点短期保留，但不是最终结构；最终 registry 应并入 `settings/` 模块内部。

## 设计目标

1. settings core 文件保持为纯 runtime state 模型：类型、默认值、迁移、normalize、纯数据工具。
2. 持久化能力由公共 `utils/persistence/` 工具提供，settings 只把它挂到 persisted slice 上。
3. settings store 装配层负责消费公共 `utils/persistence` 工具；恢复、dirty、防抖保存和手动 flush 不再由外部 store 模块独占。
4. `app-state` 并入 settings 模块，作为不挂 persistence capability 的 ephemeral slice。
5. `interaction/contributions` 不直接读写完整 settings store，改为依赖 settings 窄端口。
6. effectful 设置按明确 owner 分类提交和兑现副作用，避免设置页、command、runtime 多处写同一字段。
7. registry 保留为 settings 模块内部的纯声明静态 registry，不直接依赖 `ContextKeyService`。
8. `settings/Layout.ts` 与 titlebar contribution registry 解耦。
9. 不引入运行时 mutable 插件注册。
10. 全局 settings registry 分阶段收缩：`reader.*` 暂不进入全局 registry；`layout.titlebar/header/footer` 可在专门 layout UI 完成前保留，避免入口丢失。
11. 不改变 `settings.json` 兼容格式，旧设置文件仍可加载和迁移。

## 非目标

1. 不一次性重写整个设置页。
2. 不把设置系统升级成插件式设置贡献系统。
3. 不引入大型表单框架、JSON schema 或新的全局状态框架。
4. 不把所有普通设置都强制改成 command。
5. 不把只需要内存态的字段放进 `UserSettings`。
6. 不规划或执行 git 提交、分支、reset 等操作。
7. 不把目录拆得过细；优先用 settings 模块下的少量聚合文件承载 registry、command port 和 adapter。

## 核心原则

### 一、运行时状态按持久化策略分层

`UserSettings` 和 `AppState` 都是运行时状态源。二者的差异只有持久化策略：

1. `UserSettings` 是 persisted runtime state：启动时从 `settings.json` 恢复；运行期地位等同于 `AppState`；之后只单向写回持久化，不再反向读取。
2. `AppState` 是 ephemeral runtime state：不从持久化恢复，也不写回持久化。
3. 同一个业务字段只能归属一个 store，不能为了命令或 UI 方便在 `UserSettings` 与 `AppState` 中复制。

应放入 `UserSettings` 的例子：

1. `base.zoom`
2. `base.alwaysOnTop`
3. `theme.effects`
4. `layout.layoutConfigs`

应放入 `AppState` 的例子：

1. `ui.commandPaletteOpen`
2. `ui.dialogOpen`
3. `ui.textInputFocus`
4. `window.fullscreen`
5. `window.devtoolsAvailable`
6. `theme.effectAvailability`
7. `platform`

如果未来确实需要表达“用户请求值”和“实际应用值”的差异，应该新增语义明确的字段，例如 `appState.theme.appliedEffect`，而不是复用 `settings.theme.effects` 或 context key 作为实际状态。

### 二、ContextKey 是投影视图，不是状态源

`contextSnapshot.ts` 可以继续把 `AppState + UserSettings` 投影给 command/menu/keybinding 使用。

规则：

1. UI 读取原始 source：`UserSettings` 或 `AppState`。
2. command/menu/keybinding 条件读取 `ContextKey`。
3. `ContextKey` 不作为业务状态源。
4. 设置页条件显示不直接依赖 `ContextKeyService`。

### 三、effectful 状态不能双写

effectful 状态必须同时明确两个 owner：

1. **状态提交 owner**：谁负责写入 `UserSettings` 或 `AppState`。
2. **副作用 owner**：谁负责兑现 DOM、Tauri、theme 等副作用。

错误模式：

```text
设置页 action 写 settings
  -> effect 调 workbench command
  -> command 又写 settings
```

这种模型会造成双写和旧 clone 覆盖新 store 的风险。

正确模型需要按 owner 拆开，而不是把所有 effectful 设置都塞进同一条链路：

```text
UI / menu / shortcut
  -> command
  -> SettingsCommandPort 提交 UserSettings 状态
  -> runtime 观察 settings/app-state
  -> 兑现 DOM/Tauri/theme 副作用
```

上面只适用于 runtime-observed state，例如 `base.zoom` 和 `theme.effects`。

对 post-commit 型状态，command 本身拥有平台副作用和状态提交顺序：

```text
UI / menu / shortcut
  -> command
  -> platform side effect
  -> 成功后 SettingsCommandPort 提交 UserSettings 状态
```

`base.alwaysOnTop` 属于这一类。`WindowRuntime` 只负责启动时把已恢复的 `UserSettings` 状态同步到平台窗口，不负责用户修改时的 apply。

## 设置分类

### 一、纯持久化状态

纯持久化状态只改变 `UserSettings`，没有平台副作用。

示例：

1. `base.uiOpacity`
2. `base.bodyTransparent`
3. `base.layoutControlsOutline`
4. `layout.titlebar/header/footer` 可见性开关，除非后续迁入专门 layout UI

允许路径：

```text
设置页控件 -> typed setter / 同步 store update -> UserSettings
```

这些设置可以直接通过同步 store update 写入。禁止使用 async updater。

### 二、runtime-observed persisted state

runtime-observed persisted state 写入 `UserSettings` 后，由 runtime 组件观察并兑现副作用。它可以由 command 提交，也可以由设置页直接提交；关键是副作用 owner 只能是 runtime。

当前应列入：

1. `base.zoom`：command-backed，`ZoomRuntime` 兑现 DOM zoom。
2. `theme.effects`：command-backed，`ThemeRuntime` 根据平台能力兑现窗口效果。
3. `theme.data.four_colors.hue`：设置页直接写 `UserSettings`，`ThemeRuntime` 兑现 `applyFourColorsHue()`。

command-backed 字段的统一路径：

```text
设置页控件 / 菜单 / 快捷键 / 命令面板
  -> workbench.executeCommandDetailed(...)
  -> interaction contribution command
  -> SettingsCommandPort
  -> UserSettings
  -> runtime component
  -> DOM / Tauri / theme side effect
```

设置页直接提交但 runtime 兑现的路径：

```text
设置页控件
  -> typed setter / 同步 store update
  -> UserSettings
  -> runtime component
  -> theme side effect
```

### 三、post-commit command state

command 先执行平台副作用，成功后提交 `UserSettings` 状态。平台失败时不保存该状态。

当前应列入：

1. `base.alwaysOnTop`

统一路径：

```text
设置页控件 / 菜单 / 快捷键 / 命令面板
  -> workbench.executeCommandDetailed(...)
  -> window.setAlwaysOnTop command
  -> window.setAlwaysOnTop(value)
  -> 成功后 SettingsCommandPort.setAlwaysOnTop(value)
```

`WindowRuntime` 只在应用启动时执行 `window.setAlwaysOnTop(settings.base.alwaysOnTop)`，用于兑现已恢复状态。它不是用户修改 `alwaysOnTop` 时的副作用 owner。

以上字段设置页都不直接写。

### 四、settings-page immediate effect state

这些设置当前只在设置页出现，没有菜单、快捷键、命令面板统一入口；修改时会同步写入 `UserSettings` 并立即调用 in-process effect。

当前应列入：

1. `base.langCode`：写入 `settings.base.langCode`，并调用 `setLocale(langCode)`。
2. `theme.mode`：写入 `settings.theme.mode`，并调用 `mode-watcher` 的 `setMode()` / `resetMode()`。
3. `theme.type`：写入 `settings.theme.type`，并调用 `applyThemeType(type)`。
4. `theme.data.standard.name`：写入标准主题名，并调用 `updateName(name)`。
5. `theme.data.pony.name`：写入 pony 主题名，并调用 `applyPonyName(name)`。

允许短期保留现有 `setting-handlers.ts` 路径，但验收必须覆盖这些 key，避免它们在 registry 迁移后继续以未声明路径存在。

长期可选收口：

1. 如果某个设置需要菜单、快捷键或命令面板入口，再升级为 command-backed state。
2. 如果某个设置天然由 runtime 持续观察，改成 runtime-observed state。
3. 不要为所有设置预先创建 command，避免 YAGNI。

### 五、ephemeral runtime state

ephemeral runtime state 不持久化，归属 `AppState`。

示例：

1. `window.fullscreen`
2. `window.devtoolsAvailable`
3. `theme.effectAvailability`
4. `ui.commandPaletteOpen`
5. `ui.dialogOpen`
6. `ui.textInputFocus`

统一路径：

```text
runtime/platform event -> AppState -> context projection -> command/menu/keybinding condition
```

这些状态不进入 `UserSettings`。

## 模块边界

### `utils/persistence/`

`utils/persistence/` 是公共持久化能力工具，不属于 settings 子系统。settings、reader、workspace 或后续其他模块都可以复用它。

建议保持通用：

```text
utils/persistence/
  types.ts
  persistentWritable.ts
  adapters/
    lazyStore.ts
```

职责：

1. 定义通用 `PersistenceAdapter<T>`。
2. 提供 `createPersistentWritable()`，把 Svelte writable 与恢复、dirty、防抖保存、flush 组合起来。
3. 提供 LazyStore adapter 等平台适配。

禁止：

1. import settings 类型。
2. 知道 settings registry、command、workbench 或 UI。
3. 固化 `settings.json` / `user-settings` key。

### `settings/`

`settings/` 是统一 runtime state 模块。它内部允许有 persisted slice、ephemeral slice、registry 和 command port adapter，但不再把 registry/runtime 另起顶层模块。

建议保持紧凑：

```text
settings/
  state.ts
  Base.ts
  Theme.ts
  Layout.ts
  user-settings.ts        # persisted slice 类型、默认值、迁移、normalize
  app-state.ts            # ephemeral slice 类型、默认值
  store.ts                # 组合 persisted/ephemeral store，并消费 utils/persistence 工具
  registryTypes.ts
  registry.ts
  registryEntries.ts
  commandPort.ts
  commandPortAdapter.ts
  titlebar.ts              # 仅在拆 Layout 时确实需要再新增
```

职责：

1. runtime state 类型、默认值、旧配置迁移。
2. persisted slice 的 normalize / migrate，以及 ephemeral slice 的默认快照。
3. 静态 settings contribution registry、分组、排序、搜索、条件显示。
4. command 访问 settings 的窄端口类型。
5. command port 实现和少量装配 glue。
6. 在 store 装配层把公共 `persistence` 能力挂到 `UserSettings` slice 上。

内部约束：

1. `Base.ts`、`Theme.ts`、`Layout.ts`、`user-settings.ts`、`registry*.ts`、`commandPort.ts` 必须保持纯净，不依赖 Svelte store、Tauri API、DOM、command 或 workbench。
2. `registry*.ts` 不能 import `WORKBENCH`、`CommandService`、`Writable<UserSettings>`、Tauri API、DOM API 或 `ContextKeyService`。
3. `commandPort.ts` 只能导出类型。
4. `commandPortAdapter.ts` 是 settings 模块内唯一允许接入 Svelte settings store 的文件。
5. `commandPortAdapter.ts` 不能反向污染 settings core：纯模型和 registry 不 import 它。
6. 不承担 async settings action；有副作用路径由 command/runtime 明确 owner。

`settings` core 可以提供同步纯函数，例如：

```ts
export function clampZoom(value: number): number;
export function normalizeThemeEffect(value: unknown): AppThemeEffects;
export function normalizeTitleBarConfig(config: unknown): BarConfig;
```

### settings persisted slice

职责：

1. 定义 `UserSettings` 类型。
2. 提供默认值、旧配置迁移和 normalize。
3. 不直接 import LazyStore 或 Tauri API。
4. 不直接创建 Svelte store。

禁止：

1. 承担业务副作用。
2. 调用 Tauri window API。
3. 知道 settings page tab、group 或控件类型。
4. 知道 command/menu/keybinding。

### settings ephemeral slice

职责：

1. 定义非持久化运行时状态类型。
2. 提供默认值和初始快照。
3. 保存平台能力与当前 UI/window 状态。

禁止：

1. 保存需要从 `settings.json` 恢复的状态。
2. 作为 `UserSettings` 的缓存副本。
3. 直接持久化。

### settings store composition

职责：

1. 组合 `UserSettings` persisted slice 与 `AppState` ephemeral slice。
2. 从 `$lib/utils/persistence` 导入 `createPersistentWritable()` 恢复并保存 `UserSettings`。
3. 提供手动 flush / force save 等持久化 hook。
4. 对外暴露 settings runtime store 或窄端口。

禁止：

1. 把 `utils/persistence` 工具做成 settings 专属实现。
2. 在加载阶段把 normalize 结果误判为 dirty 写回。
3. 反向读取持久化；启动恢复后只单向写回。

### `state/contextSnapshot.ts`

职责：

1. 把 `AppState + UserSettings` 投影成 command/menu/keybinding 的 context key。
2. 维护 interaction 条件判断需要的只读快照。

允许依赖：

1. `AppState`
2. `UserSettings`
3. `ContextKey`
4. platform context helpers

禁止：

1. 被设置页 registry 当作条件求值引擎直接使用。
2. 反向写入 settings 或 app-state。

### settings registry

registry 是 `settings/` 模块内部的纯元数据层，不是独立 settings 子系统根目录。

职责：

1. 设置项元数据。
2. 分组、排序、展示类型。
3. view model 创建。
4. 搜索索引。
5. 设置项条件显示。

现有 `settings-registry/` 可以作为迁移期旧路径保留，但目标结构应并入 `settings/registry*.ts`。迁移期间如果为了降低改动面保留旧 import，旧目录只能 re-export 或承载待搬迁代码，不能继续扩张。

禁止：

1. 直接依赖 `ContextKeyService`。
2. 直接依赖 interaction kernel。
3. 执行副作用。
4. 直接调用 Tauri、DOM 或 workbench。

条件判断应通过轻量端口：

```ts
export type SettingsConditionEvaluator = {
    match(expression: string, settings: UserSettings): boolean;
};
```

短期可以在 `settings/registry.ts` 内实现一个最小 evaluator，避免过早拆文件。长期如果要复用表达式语法，可以把 expression parser/evaluator 下沉到 `lib/conditions`：

```text
lib/conditions/
  expression.ts

interaction/kernel/context/
  ContextKeyService 基于 conditions

settings/
  registry.ts 基于 conditions
```

这样是共享底层表达式能力，而不是让 settings registry 依赖 interaction kernel。

### `interaction/contributions/**`

职责：

1. 声明 command、menu、keybinding。
2. 表达用户意图。
3. 通过窄端口提交用户意图，不直接持有完整 runtime store。

禁止：

1. 直接读写 `Writable<UserSettings>`。
2. 直接读写 `Writable<AppState>`。
3. 操作 DOM。
4. 暴露 runtime DOM helper 给 runtime 组件复用。

当前需要从 `CommandContext` 中移除或收窄：

```ts
userSettings: Writable<UserSettings>;
appState: Writable<AppState>;
```

目标改为：

```ts
type CommandContext = CommandExecutionContext & {
    settings: SettingsCommandPort;
    appShell: AppShellCommandActions;
    navigation: NavigationCommandActions;
    theme: ThemeCommandActions;
    window: WindowCommandActions;
};
```

`appShell` 是 ephemeral UI 状态的窄端口，不属于 settings 模块。它用于替代当前 app-shell contribution 直接写 `context.appState` 的路径：

```ts
export type AppShellCommandActions = {
    isCommandPaletteOpen(): boolean;
    setCommandPaletteOpen(open: boolean): void;
    toggleCommandPaletteOpen(): void;
};
```

迁移要求：

1. `app.showCommands` 调 `context.appShell.toggleCommandPaletteOpen()`。
2. `app.closeCommands` 调 `context.appShell.setCommandPaletteOpen(false)`。
3. `CommandContext` 删除 `appState: Writable<AppState>` 前必须先完成 app-shell 迁移。
4. `AppShellCommandActions` 类型放在 interaction contribution 可依赖的中立位置，例如 `interaction/contributions/appShellPort.ts` 或既有 command context 类型文件；不能放在 `interaction/workbench/**`。

### workbench composition root

职责：

1. composition root。
2. 持有真实 `Writable<UserSettings>` 和 `Writable<AppState>`。
3. 创建 command context。
4. 从 `settings/commandPortAdapter.ts` 创建 `SettingsCommandPort`，并注入 command context。
5. 创建 `AppShellCommandActions`，并注入 command context。
6. 连接 platform、DOM、Tauri window、route、stores、commands。

这里允许耦合，因为它负责装配。

### `settings/commandPortAdapter.ts`

职责：

1. 在 settings 模块内部实现 `SettingsCommandPort`。
2. 把 `Writable<UserSettings>` 和 settings 纯工具接起来。
3. 收口 command-backed `UserSettings` 状态提交语义。

建议形态：

```ts
export function createSettingsCommandPort(deps: SettingsCommandPortDeps): SettingsCommandPort;
```

约束：

1. 这是 settings 模块内唯一允许依赖 Svelte settings store 的文件。
2. 它可以 import `settings/commandPort.ts` 和 settings 纯工具。
3. `settings` 纯模型、registry、store load/save 不能 import `commandPortAdapter.ts`。
4. `commandPortAdapter.ts` 不做运行时 settings contribution 注册。

### `components/runtime/**`

职责：

1. 观察 `UserSettings` 和 `AppState`。
2. 兑现运行时副作用。
3. 监听平台事件并更新 app-state。

示例：

1. `ZoomRuntime` 观察 `settings.base.zoom`，调用 DOM zoom utility。
2. `ThemeRuntime` 观察 `settings.theme.effects` 和 `appState.theme.effectAvailability`，应用窗口效果。
3. `WindowRuntime` 初始化窗口状态、监听 fullscreen、更新 `AppState.window.fullscreen`。

## 核心端口设计

### `SettingsCommandPort`

`SettingsCommandPort` 是 interaction command 写入 command-backed `UserSettings` 字段的唯一入口。它不是通用 settings store API，不暴露完整 `UserSettings`，也不承担 settings schema 的 `onChange`。

端口类型不能定义在 `interaction/workbench/runtime` 或 `interaction/workbench/ports`。`CommandContext` 属于 `interaction/contributions` 层，而当前依赖方向是 `workbench -> interaction/contributions`；如果 contributions 反向 import workbench port，会形成层级反转。

建议位置：

```text
apps/desktop/src/lib/settings/commandPort.ts
```

约束：`settings/commandPort.ts` 只能导出类型，不得 import workbench、Svelte store、Tauri API 或 DOM API。interaction contribution 可以 type-only import 这个端口；`settings/commandPortAdapter.ts` 负责实现端口。

```ts
export type SettingsCommandPort = {
    getZoom(): number;
    setZoom(value: number): void;

    getAlwaysOnTop(): boolean;
    setAlwaysOnTop(value: boolean): Promise<void>;

    getThemeEffect(): AppThemeEffects;
    setThemeEffect(value: AppThemeEffects): Promise<void>;
};
```

实现约束：

1. 内部可以持有 `Writable<UserSettings>`。
2. `setZoom()` 必须 clamp。
3. `setThemeEffect()` 提交 `UserSettings` 状态；Tauri window effect 由 `ThemeRuntime` 观察 settings 后兑现。
4. `setAlwaysOnTop()` 只提交 `UserSettings` 状态；`window.setAlwaysOnTop` command 必须先完成平台调用再调用它，保持 post-commit 语义。
5. 不暴露 `update(mutator: UserSettings)`。迁移期如果确实需要宽写入，必须留在 adapter 内部，不进入 public port。

### Window / Theme 平台端口

平台副作用继续由窄端口提供：

```ts
export type WindowCommandActions = {
    close(): void | Promise<void>;
    maximize(): void | Promise<void>;
    minimize(): void | Promise<void>;
    refresh(): void | Promise<void>;
    requestUserAttention(): void | Promise<void>;
    restoreState(): void | Promise<void>;
    saveState(): void | Promise<void>;
    setAlwaysOnTop(value: boolean): void | Promise<void>;
    toggleDevtools(): void | Promise<void>;
    toggleFullscreen(): void | Promise<void>;
};
```

`ThemeCommandActions.setEffect()` 是否继续存在需要重新评估。如果 `theme.effects.set` 改为只提交 `UserSettings` 状态，平台效果应由 `ThemeRuntime` 兑现，command 不再需要 `theme.setEffect()`。

## effectful 设置设计

### Zoom

当前问题：

1. zoom command 通过 helper 直接修改 DOM 和 settings。
2. `ZoomRuntime` 从 `interaction/contributions` 导入 `setDomZoom()`。

目标路径：

```text
zoom.in / zoom.out / zoom.reset
  -> SettingsCommandPort.getZoom()
  -> SettingsCommandPort.setZoom(clamp(next))
  -> ZoomRuntime 观察 settings.base.zoom
  -> setDomZoom()
```

迁移要求：

1. `clampZoom()` 可以放在 `settings/Base.ts` 或独立纯工具中。
2. `setDomZoom()` 移到 runtime/platform utility，例如 `components/runtime/zoomDom.ts` 或 `platform/domZoom.ts`。
3. `interaction/contributions/zoom` 不再 import DOM helper。

### Always On Top

当前问题：

1. `window.setAlwaysOnTop` command 已经拥有平台调用和 settings 提交。
2. 如果设置页再通过 async action 写 settings，会形成双写。

目标语义：

```text
设置页 / 菜单 / 命令面板
  -> window.setAlwaysOnTop command
  -> command 调 window.setAlwaysOnTop(value)
  -> 成功后 SettingsCommandPort.setAlwaysOnTop(value)
```

说明：

1. `window.setAlwaysOnTop` command 是唯一写入 owner。
2. 设置页不直接写 `settings.base.alwaysOnTop`。
3. 不设计 async `settings.setAlwaysOnTop()` action。
4. 平台失败时不提交 `UserSettings` 状态，保持当前 detailed command 的 post-commit 语义。

明确不采用的语义：

不采用“先提交 `UserSettings`，再交给 `WindowRuntime` apply”的方案。该语义会改变当前失败语义：平台失败后状态仍会保存。本轮不接受这个变化。`WindowRuntime` 只做启动同步，不处理用户修改时的 `alwaysOnTop` apply。

### Theme Effects

当前实现已经接近目标：

```text
ThemeEffectsInput
  -> theme.effects.set command
  -> 写 settings.theme.effects
  -> ThemeRuntime 根据 settings + appState.effectAvailability 应用窗口效果
```

目标语义：

1. `theme.effects` 是 command-backed runtime-observed state。
2. `ThemeEffectsInput` 可以长期作为 command-backed 控件存在。
3. command 只提交 `UserSettings` 状态，不直接应用 Tauri window effect。
4. `ThemeRuntime` 是窗口效果兑现 owner。
5. `appState.theme.effectAvailability` 是能力源。

验收要求：

1. 设置页不直接写 `settings.theme.effects`。
2. command 不调用 Tauri effect API。
3. runtime 根据平台能力降级到实际可用效果。

### Theme Data

当前问题：

1. `theme.data.four_colors.hue` 当前既可能由设置页 handler 立即调用 `applyFourColorsHue()`，又会被 `ThemeRuntime` 持续观察并调用同一副作用。
2. `theme.data.pony.name` 已在 registry 中声明，但现有 `setting-handlers.ts` 没有覆盖它，容易成为未声明提交路径。

目标语义：

1. `theme.data.four_colors.hue` 归入 runtime-observed persisted state：设置页只提交 `UserSettings`，`ThemeRuntime` 是唯一副作用 owner。
2. `theme.data.pony.name` 短期归入 settings-page immediate effect state：设置页 handler 同步写 `UserSettings` 并调用 `applyPonyName(name)`。
3. 如果后续 `ThemeRuntime` 开始持续观察 pony name，则必须先移除 immediate handler 中的 `applyPonyName()`，保持副作用 owner 唯一。

## `settings/Layout.ts` 拆分设计

当前 `settings/Layout.ts` 混合了两类东西：

1. 持久化布局数据结构与迁移。
2. titlebar contribution id、默认图标、默认标题栏布局、legacy button type 映射。

目标拆分：

```text
settings/Layout.ts
  LayoutSettings
  LayoutConfigs
  BarConfig
  BarSection
  TitleBarItemConfig
  normalizeTitleBarConfig()
  migrateTitleBarConfig()
  move/update/toggle/remove 等纯 BarConfig 工具

interaction/workbench/titlebarRegistry.ts
  titlebar contribution descriptors
  contributionId -> default icon
  contributionId -> default section
  contributionId -> label/category

interaction/workbench/queries/titlebarQuery.ts 或 titlebarLayout.ts
  completeTitleBarConfig()
  synthesizeTitleBarConfig()

settings/layoutLegacy.ts 或 titlebarLegacy.ts
  legacy ButtonType -> contributionId 映射
  legacy config migration helpers
```

### 默认 titlebar 配置装配语义

默认 titlebar 布局不能在 `settings/Layout.ts` 拆分后继续依赖 workbench contribution registry，也不能让 settings store 装配层 import workbench。最终语义如下：

1. `DefaultLayoutSettings` 只提供持久化结构默认值，不负责感知当前可用 contribution 集合。
2. `mergeUserSettingsWithDefaults()` 和 `migrateTitleBarConfig()` 只做旧数据结构迁移、section/order/id normalize，不补全缺失 contribution。
3. titlebar query 层使用当前 contribution descriptors 对已保存配置做只读合成：

```text
saved layout config + titlebar contribution descriptors
  -> synthesizeTitleBarConfig()
  -> UI 读取完整 titlebar view
```

4. 应用启动和 settings load 阶段不因为缺失 contribution 自动写回 `settings.json`。
5. 只有用户在标题栏配置页显式保存配置时，才把合成后的 `BarConfig` 写回 `settings.layout.layoutConfigs.titlebar`。

store 层必须配合这个语义：

1. `loadUserSettings()` 订阅 `Writable<UserSettings>` 时必须跳过初始同步值，不能在加载后立即安排保存。
2. 自动保存只能由显式 `set()` / `update()` 后的 dirty 状态触发；可以通过 `skipInitialSubscribe`、dirty flag 或封装写入 API 实现。
3. `forceSaveUserSettings()` 保存当前 runtime state；`saveUserSettingsManually()` 用于 flush 已排队的 dirty save。二者都不能把加载阶段 normalize 产生的初始快照误判为用户修改。
4. `mergeUserSettingsWithDefaults()` 不能再用 `migrateTitleBarConfig(undefined)` 把缺失 titlebar 补成包含默认 contribution 的完整配置。
5. 缺失 titlebar 配置应只补结构性默认值，或保留为可被 query 层合成的空/缺省状态；当前可用 contribution 集合只在 titlebar query 层参与。

选择 query 层只读合成的原因：

1. 保持 settings core 不依赖 workbench 或 interaction contribution。
2. 避免应用启动时隐式修改用户配置。
3. 新增 contribution 后无需立即污染用户持久化配置，UI 仍可展示可添加项。
4. 测试边界更清晰：settings 测迁移，titlebar query 测合成。

保守迁移策略：

1. 第一阶段只移动默认 contribution/icon/section 映射。
2. legacy 映射可以短期留在迁移文件。
3. `LayoutSettings` 的持久化结构不变。
4. 迁移阶段如果 `DefaultTitleBarConfig` 暂时仍留在 `settings/Layout.ts`，必须在阶段 B 的验收中标记为待移除，不允许作为最终结构。

## settings registry 收口设计

本轮保留 registry 的能力，但不把它作为独立顶层模块继续扩张。目标是把它并入 `settings/` 模块，作为 settings 内部的纯元数据层。

核心约束：

1. 使用静态 contribution 数组组合 registry。
2. 不做运行时 mutable 插件注册。
3. 不提供全局 `registerSetting()`。
4. 保持现有 public API 兼容，调用方暂时继续使用 `getEntriesByTab()`、`getGroupsByTab()`、`searchEntries()`。
5. 现有 `settings-registry/` 只作为迁移期旧路径；最终应删除。

目标形态：

```ts
export const settingsRegistry = createSettingsRegistry([
    baseSettingsContribution,
    themeSettingsContribution,
    backgroundSettingsContribution
]);
```

静态 contribution 比到处调用 `registerSetting()` 更可追踪、可测试，也符合当前项目复杂度。

临时范围：

1. 全局 settings registry 暂时纳入 `base`、`theme`、`background`，其中 `base` contribution 可以继续承载 `layout.titlebar/header/footer` 这类简单可见性开关。
2. `layout.layoutConfigs.titlebar` 不进入全局 settings registry；标题栏配置走专门的 layout/titlebar UI 与 query 层。
3. `reader.*` 不进入全局 settings registry；阅读器设置保留在 `UserSettings`，后续由阅读器域内 UI 或独立 registry 接管。
4. `layout.titlebar/header/footer` 只有在专门 layout UI 接管后才能从全局 registry 移除，避免设置入口丢失。
5. 这只是设置页展示/registry 范围收缩，不改变 `settings.json` 中的 `layout`、`reader` 持久化结构。

建议结构：

```text
settings/
  registryTypes.ts
  registry.ts
  registryEntries.ts
```

说明：

1. `registryTypes.ts` 放 `SettingsContribution`、entry/group 类型和 condition 类型。
2. `registry.ts` 提供 `defineSettingsContribution()`、`createSettingsRegistry()`，并承载合并、重复 key 检测、排序、搜索、条件显示、值规范化等纯逻辑。
3. `registryEntries.ts` 声明 `base/theme/background` 的静态 contribution，并组合出 `settingsRegistry`；`base` 内可暂存简单 layout 可见性项。
4. 不默认拆 `entries/base.ts`、`entries/theme.ts` 这类目录；只有 `registryEntries.ts` 明显失控时再按领域拆分。
5. 不预先拆出 `conditions.ts`、`viewModel.ts`、`search.ts`，除非 `registry.ts` 明显变大。

barrel 与 import 策略：

1. `settings/registry*.ts` 内部类型必须用相对路径，例如 `import type { UserSettings } from './user-settings'`，不能从 `$lib/settings` barrel 导入。
2. `settings/registryEntries.ts` 引用默认值和枚举时直接从 `./Base`、`./Theme`、`./background` 导入，不能经 `$lib/settings` barrel。
3. 迁移期先删除 `settings/index.ts` 中的 `export * from '$lib/settings-registry'`，避免 `$lib/settings -> settings-registry -> settings/registry -> $lib/settings` 循环。
4. 旧 `settings-registry/index.ts` 只作为兼容 facade，直接 re-export `$lib/settings/registry`、`$lib/settings/registryTypes`、`$lib/settings/registryEntries` 的 public API。
5. 在旧 `settings-registry/` 删除前，`settings/index.ts` 不再导出 registry API；旧 facade 删除后，再决定是否把 registry API 显式纳入 `$lib/settings` barrel。

职责划分：

1. schema、group、tab、排序。
2. 搜索索引与搜索评分。
3. 条件显示。
4. 值规范化和默认值比较。
5. schema + settings snapshot 到 UI view model 的转换。

禁止：

1. import `WORKBENCH`、`CommandService`、`Writable<UserSettings>`、Tauri API、DOM API。
2. 直接 import 或 new `ContextKeyService`。
3. schema 带 `onChange`、command id callback 或平台副作用。
4. 设置项提交逻辑进入 registry。

条件判断：

1. 短期可以保留字符串表达式，但 evaluator 必须是 `settings/registry.ts` 内部纯实现，或依赖中立 `lib/conditions`。
2. 不允许 registry 依赖 `interaction/kernel/context`。

设置项提交分流由设置页 / command / settings command port adapter 处理，不进入 schema：

```text
纯持久化状态
  -> 设置页 typed setter / 同步 store update

command-backed state
  -> workbench command

settings-page immediate effect state
  -> 显式 commit handler
  -> 同步 store update
  -> in-process effect
```

`SettingItemRenderer` 可以短期保留，但必须知道某些 key 是 command-backed。长期可以把提交策略从 renderer 提出去：

```ts
type SettingCommitHandler = {
    canHandle(key: SettingKey): boolean;
    commit(value: unknown): Promise<void> | void;
};
```

## 分阶段实施计划

### 阶段 A：建立静态 settings contribution registry

目标：

1. 在 `settings/registry.ts` 新增 `defineSettingsContribution()`。
2. 在 `settings/registry.ts` 新增 `createSettingsRegistry()`。
3. registry 创建时完成贡献合并、重复 key 检测、group 排序和 setting 排序。
4. 不提供运行时 `registerSetting()`。
5. 不改变现有设置页 public API。

测试：

1. 多个 contribution 能合并出完整 registry。
2. 重复 setting key 直接失败。
3. 重复 group id 直接失败，或按明确规则合并。
4. tab/group/order 排序稳定。
5. contribution 输入顺序变化不影响同 order 下的稳定排序规则。

验证：

```bash
pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings
pnpm check:desktop
```

### 阶段 B：把 registry 收回 settings 模块

目标：

1. 新增 `settings/registryTypes.ts`、`settings/registry.ts`、`settings/registryEntries.ts`。
2. 把现有 registry entry 声明迁入 `settings/registryEntries.ts`，先不按领域拆成多个目录。
3. 全局 registry 暂时迁入 `base`、`theme`、`background`；`layout.titlebar/header/footer` 作为 base 下的简单可见性项保留，`reader.*` 暂不进入全局 settings registry。
4. `settings/registry*.ts` 内部只使用相对 import，不从 `$lib/settings` barrel 导入。
5. 删除 `settings/index.ts` 对 `$lib/settings-registry` 的 re-export，避免循环导出。
6. 旧 `settings-registry/index.ts` 迁移期只 re-export `settings/registry*` 的 public API，降低调用方改动面。
7. `settings/registryEntries.ts` 只组合静态 contribution 数组。
8. 继续导出 `getEntriesByTab()`、`getGroupsByTab()`、`searchEntries()`、`getSettingViewModelByKey()` 等现有入口。
9. 设置页调用方不在本阶段改动。

测试：

1. `getEntriesByTab()` 对保留的 `base/theme/background` 设置结果与拆分前一致。
2. `searchEntries()` 对保留的 `base/theme/background` 设置结果与拆分前一致。
3. 条件隐藏和 disabled search entry 行为保持。
4. `@modified` 行为保持。
5. registry public API 不经 `$lib/settings -> $lib/settings-registry -> settings/registry` 形成循环。
6. `layout.titlebar/header/footer` 仍可通过设置页访问，直到专门 layout UI 接管。
7. `reader.*` 不出现在全局 settings registry 结果中。

验证：

```bash
pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings
pnpm check:desktop
```

### 阶段 C：保持 public API 兼容并收口 registry 纯度

目标：

1. `settings/registry*.ts` 不 import `WORKBENCH`、`CommandService`、`Writable<UserSettings>`、Tauri API、DOM API。
2. `settings/registry*.ts` 不直接 import 或 new `ContextKeyService`。
3. schema 不提供 `onChange` 或 command callback。
4. 条件判断由 registry 内部纯 evaluator 或中立 `lib/conditions` 提供。

测试：

1. 条件显示。
2. 搜索。
3. 默认值比较。
4. 值规范化。
5. 结构扫描覆盖禁止依赖。

验证：

```bash
pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings
pnpm check:desktop
```

### 阶段 D：抽出 effectful settings 的 command port 与 adapter

目标：

1. 新增 `settings/commandPort.ts`，定义 `SettingsCommandPort`。
2. 新增 `settings/commandPortAdapter.ts`，在 settings 模块内部实现端口。
3. 新增 `AppShellCommandActions` 窄端口，替代 app-shell contribution 直接写 `context.appState`。
4. 先迁移 `zoom.*`、`theme.effects.set`、`window.setAlwaysOnTop`、`window.toggleAlwaysOnTop`、`app.showCommands`、`app.closeCommands`。
5. 不一次性重写所有 command。
6. 设置页 effectful 控件通过 workbench command 路径触发，不直接写 store。

测试：

1. `zoom.*` 通过 port 更新 settings，DOM zoom 由 runtime 观察兑现。
2. `theme.effects.set` 只提交 `UserSettings` 状态，不直接应用 Tauri effect。
3. `window.setAlwaysOnTop` 平台失败时不提交 `UserSettings` 状态。
4. `window.toggleAlwaysOnTop` 保持 detailed result 语义。
5. `app.showCommands` / `app.closeCommands` 通过 `context.appShell` 写命令面板状态，不访问 `context.appState`。

验证：

```bash
pnpm --filter @cozy-reader/desktop exec vitest run src/lib/interaction/contributions/defaultAppContributions.test.ts
pnpm check:desktop
```

### 阶段 E：优先拆 `settings/Layout.ts`

目标：

1. `settings/Layout.ts` 只保留持久化 layout 数据结构、normalize、migrate、纯 BarConfig 工具。
2. titlebar contribution registry 迁到 workbench/titlebar 或 layout/titlebar 模块。
3. titlebar query 层只读合成缺失 contribution，不在 load 阶段写回 settings。
4. 旧 `settings.json` 中的 titlebar config 仍能迁移。
5. settings store 装配层通过公共 `utils/persistence` 工具跳过初始恢复保存，只有显式 set/update 后才进入 dirty save。
6. `mergeUserSettingsWithDefaults()` 不再把缺失 titlebar 自动补成完整 contribution 布局。
7. 本阶段只处理 `layout.layoutConfigs.titlebar` 的配置结构；`layout.titlebar/header/footer` 可见性开关保留在 registry，除非同时落地专门 layout UI。

测试：

1. `settings/Layout.test.ts`
    - legacy config migrate
    - normalize section/order/id
    - 不依赖 titlebar registry 也能规范化已有配置

2. titlebar registry/query 测试
    - 默认 contribution layout
    - icon 映射
    - 缺失 contribution 只读合成
    - query 合成不触发 settings store 写回
    - load 后初始订阅不触发 `settings.json` 保存
    - 显式保存标题栏配置时才写回合成后的 `BarConfig`

验证：

```bash
pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings/Layout.test.ts
pnpm check:desktop
```

### 阶段 F：清理反向依赖与 runtime helper 复用

目标：

1. registry 到 `interaction/kernel/context` 的依赖清零。
2. `runtime -> interaction/contributions` helper 复用清零。
3. `interaction/contributions` 不直接读写完整 `Writable<UserSettings>`。
4. `settings` 纯文件不依赖 interaction、workbench、Svelte、Tauri 或 DOM。
5. `settings/commandPortAdapter.ts` 是唯一允许接 Svelte settings store 的 settings 文件。

测试：

1. 结构扫描覆盖禁止依赖。
2. runtime boundary 测试阻止 components/runtime 从 interaction/contributions 导入 DOM/platform helper。
3. desktop interaction 与 registry 测试通过。

验证：

```bash
pnpm --filter @cozy-reader/desktop test
pnpm check:desktop
```

### 阶段 G：最终验收

目标：

1. 保持 `settings.json` 兼容。
2. 保持现有设置页 public API 兼容。
3. effectful 设置不存在“设置页直接改 store，但 runtime/command 状态不同步”的分叉。

结构扫描：

```bash
rg "WORKBENCH|CommandService|Writable<UserSettings>|@tauri|document\\.|window\\." apps/desktop/src/lib/settings/registry*.ts
rg "ContextKeyService" apps/desktop/src/lib/settings/registry*.ts
rg "from '\\$lib/settings'" apps/desktop/src/lib/settings/registry*.ts
rg "context\\.appState" apps/desktop/src/lib/interaction/contributions/app-shell
rg "from '\\$lib/interaction/contributions'|from \"\\$lib/interaction/contributions\"" apps/desktop/src/lib/components/runtime
```

期望：无不合理匹配。若仍有匹配，必须有明确豁免和删除计划。

验证：

```bash
pnpm check:desktop
pnpm test:desktop
pnpm test
```

## 测试策略

### settings 测试

保留并扩展：

1. `settings/user-settings.test.ts`
    - 默认值
    - merge defaults
    - 旧配置兼容

2. `settings/Layout.test.ts`
    - layout migrate
    - titlebar normalize
    - legacy config 兼容

3. titlebar query / registry 测试
    - contribution descriptors 默认 layout
    - 已保存配置与 descriptors 的只读合成
    - 合成不写回 `UserSettings`

### interaction 测试

重点覆盖：

1. command 通过 `SettingsCommandPort` 修改 `UserSettings` 状态。
2. effectful command 的 detailed result 语义。
3. 平台失败时是否提交 `UserSettings` 状态。
4. theme.effects 的能力检查来自 app-state/context projection。
5. `interaction/contributions` 不直接读写完整 `Writable<UserSettings>`。
6. app-shell command 通过 `AppShellCommandActions` 修改命令面板状态，不直接读写完整 `Writable<AppState>`。

### runtime 测试

重点覆盖：

1. runtime helper 不从 interaction/contributions 导入。
2. ZoomRuntime 根据 settings 兑现 DOM zoom。
3. ThemeRuntime 根据 settings + app-state 能力应用窗口效果，并作为 `theme.data.four_colors.hue` 的唯一副作用 owner。
4. WindowRuntime 更新 ephemeral app-state。
5. WindowRuntime 只在启动时同步已恢复的 `alwaysOnTop`，用户修改路径由 command post-commit 覆盖。

### registry 测试

重点覆盖：

1. 条件显示。
2. 搜索。
3. 默认值比较。
4. registry 合并。
5. 重复 key / group 检测。
6. 不直接依赖 `ContextKeyService`。
7. settings-page immediate effect state 有明确 commit handler 覆盖。
8. `reader.*` 不进入全局 settings registry。
9. `layout.titlebar/header/footer` 在专门 layout UI 接管前仍保留入口。
10. registry 文件不通过 `$lib/settings` barrel 导入 settings 类型或默认值。

## 风险与应对

### 风险一：alwaysOnTop 语义漂移

风险：

1. 从 command post-commit 改成 runtime apply 会改变失败时是否提交 `UserSettings` 状态。

决策：

1. 本轮保持现有语义：平台成功后提交 `UserSettings` 状态。
2. command 是唯一写入 owner。
3. 设置页调用 command，不本地写 settings。
4. `WindowRuntime` 只做启动同步，不作为用户修改时的 apply owner。

### 风险二：端口过度抽象

风险：

1. 为所有 settings 字段做 getter/setter 会变成胖接口。

应对：

1. 只为 command 实际需要的 effectful settings 建端口方法。
2. 最终 `SettingsCommandPort` 不暴露通用 `update()`。
3. 不为所有 settings 字段预先生成 getter/setter。
4. 后续按使用收敛，而不是预先覆盖所有 settings。

### 风险三：端口定义位置导致依赖方向反转

风险：

1. 如果把 `SettingsCommandPort` 放到 `interaction/workbench/runtime`，`interaction/contributions` 为了定义 `CommandContext` 会反向依赖 workbench。

应对：

1. 端口类型定义在 `settings/commandPort.ts`，该文件只导出类型。
2. `settings/commandPortAdapter.ts` 实现端口，不让 settings core 或 registry 反向依赖 workbench。
3. 结构测试阻止 `settings/registry*.ts`、`settings/Base.ts`、`settings/Theme.ts`、`settings/Layout.ts` import `settings/commandPortAdapter.ts` 或 `interaction/workbench/**`。

### 风险四：registry 被保留后复杂度继续扩散

风险：

1. 保留 registry 可能让旧的 schema/handler/view model 问题继续存在。

应对：

1. 本轮只允许 registry 做静态 contribution 合并、元数据、view model、搜索、条件显示和值规范化。
2. 提交策略外置。
3. 不提供运行时 `registerSetting()`。
4. 条件判断保持纯实现。
5. 后续再评估是否局部替换设置页 UI。

### 风险五：UserSettings 与 AppState 字段边界再次混淆

风险：

1. 为了命令方便，把同一业务字段同时复制进 `UserSettings` 和 `AppState`。

应对：

1. 文档明确 `UserSettings` 和 `AppState` 都是 runtime state，差异只在持久化策略。
2. context projection 是唯一允许合并 `UserSettings` 和 `AppState` 的只读层。
3. 测试覆盖 projection。

## 最终验收标准

1. `settings` 纯模型与 registry 文件不依赖 interaction、stores、Svelte、Tauri 或 DOM；唯一例外是 `settings/commandPortAdapter.ts`。
2. `settings/Layout.ts` 不包含当前 titlebar contribution registry、默认图标映射和默认 contribution 布局。
3. `settings/store.ts` 通过公共 `utils/persistence` 工具创建 persisted slice，并处理恢复、dirty、防抖保存和手动 flush。
4. `AppState` 不保存需要从 `settings.json` 恢复的字段；`UserSettings` 与 `AppState` 不重复保存同一业务字段。
5. `interaction/contributions` 不直接读写完整 `Writable<UserSettings>`。
6. `SettingsCommandPort` 类型不定义在 `interaction/workbench/**`，由 `settings/commandPort.ts` 导出类型，由 `settings/commandPortAdapter.ts` 实现。
7. `app.showCommands` / `app.closeCommands` 通过 `AppShellCommandActions` 写命令面板状态，不访问完整 `Writable<AppState>`。
8. `settings/registry*.ts` 使用静态 contribution registry，不存在运行时 `registerSetting()`。
9. `settings/registry*.ts` 不 import `WORKBENCH`、`CommandService`、`Writable<UserSettings>`、Tauri API、DOM API。
10. `settings/registry*.ts` 不从 `$lib/settings` barrel 导入类型或默认值，避免循环导出。
11. `settings/index.ts` 不再 re-export `$lib/settings-registry`，旧 `settings-registry/index.ts` 只作为兼容 facade。
12. 全局 settings registry 暂不包含 `reader.*`；`layout.titlebar/header/footer` 在专门 layout UI 接管前仍保留入口。
13. `base.zoom` 与 `theme.effects` 是 runtime-observed command state。
14. `theme.data.four_colors.hue` 是 runtime-observed persisted state，副作用 owner 是 `ThemeRuntime`。
15. `base.alwaysOnTop` 是 post-commit command state，`WindowRuntime` 只做启动同步。
16. `base.langCode`、`theme.mode`、`theme.type`、`theme.data.standard.name`、`theme.data.pony.name` 有明确 settings-page immediate effect handler 或已迁移为 command-backed/runtime-observed state。
17. `ZoomRuntime` 等 runtime 组件不从 `interaction/contributions` 复用 DOM/platform helper。
18. `settings/registry*.ts` 不直接依赖 `ContextKeyService`。
19. titlebar 默认 contribution 布局由 query 层只读合成，不在 settings load 阶段写回。
20. `loadUserSettings()` 初始订阅不触发自动保存；只有显式 set/update 后才进入 dirty save。
21. 旧 `settings.json` 能正常加载并迁移。
22. registry 合并、重复 key 检测、排序、搜索、条件显示有测试覆盖。
23. `pnpm check:desktop` 通过。
24. `pnpm test:desktop` 通过。
25. `pnpm test` 通过。
