# Settings 系统边界重构进度报告

## 当前状态

状态：settings 主体重构阶段 A–G 已全部完成并通过最终验收（2026-12-05）。公共持久化能力此前已落地到 `apps/desktop/src/lib/utils/persistence/`。

已完成：

1. 明确目标不是把 settings 拆成多个顶层根目录，而是收敛到 `apps/desktop/src/lib/settings/`。
2. 明确 registry 是 settings 模块内部的纯静态 contribution registry；现有 `settings-registry/` 只作为迁移期旧路径。
3. 明确不新增独立 runtime 根目录；端口类型放 `settings/commandPort.ts`，实现放 `settings/commandPortAdapter.ts`。
4. 明确 effectful settings 不进入 schema `onChange`，由 command、settings adapter、runtime 分工处理。
5. 明确优先保持目录紧凑：registry 先用少量文件，不默认拆成 `entries/base.ts` 等多级目录。
6. 明确 `settings/Layout.ts` 要拆掉 titlebar contribution 知识，但不改变 `settings.json` 结构。
7. 明确 `app.showCommands` / `app.closeCommands` 需要 `AppShellCommandActions`，不能在移除 `appState` 后悬空。
8. 明确 `loadUserSettings()` 初始订阅保存必须跳过，避免只读 titlebar 合成被写回。
9. 明确 `UserSettings` 与 `AppState` 都是 runtime state，差异只在持久化策略。
10. 明确全局 registry 暂不纳入 `reader.*`，但 `layout.titlebar/header/footer` 在专门 layout UI 接管前保留入口。
11. 明确 `theme.data.four_colors.hue` 由 `ThemeRuntime` 兑现副作用，`theme.data.pony.name` 需要 immediate handler 或迁移到 runtime-observed。
12. 新增公共 `utils/persistence` 工具，提供 adapter、恢复、dirty、防抖保存、flush 和 LazyStore adapter。

## 阶段状态

| 阶段                                  | 状态   | 核心结果                                                                                               | 验证                                     |
| ------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| A：静态 registry 模型                 | 已完成 | `settings/registry.ts` 提供 contribution/registry 创建逻辑，重复 key/group 抛错、稳定排序              | registry 测试 + check 通过               |
| B：registry 并入 settings             | 已完成 | `registryTypes.ts` / `registry.ts` / `registryEntries.ts` / `registryApi.ts`，旧路径纯 re-export       | 旧 entries 兼容测试不改即过              |
| C：收口 registry 纯度                 | 已完成 | registry 经中立 `$lib/conditions/expression` 求值；hue 归 ThemeRuntime、pony.name 有 immediate handler | registryStructure/settingsStructure 扫描 |
| D：settings/app-shell command port    | 已完成 | `SettingsCommandPort` 与 `AppShellCommandActions`，zoom/theme.effects/alwaysOnTop/app-shell 全迁移     | contribution 测试（clamp/post-commit）   |
| E：拆 `settings/Layout.ts` 与保存语义 | 已完成 | layout 纯持久化结构、`workbench/titlebarRegistry` + query 只读合成、初始订阅不保存                     | Layout/store/titlebar 测试通过           |
| F：清理反向依赖                       | 已完成 | kernel context 薄包装 conditions；runtime 组件本地化 zoomDom/windowEffects；结构扫描固化               | desktop 测试 + check 通过                |
| G：最终验收                           | 已完成 | check 0 错误 0 警告；58 文件/470 用例；workspace 全绿；grep 结构扫描干净                               | 见验证记录 2026-12-05                    |

## 执行清单

### 阶段 A：静态 registry 模型

- [x] 新增 `settings/registryTypes.ts`
- [x] 在 `settings/registry.ts` 实现 `defineSettingsContribution()`
- [x] 在 `settings/registry.ts` 实现 `createSettingsRegistry()`
- [x] registry 创建时合并 groups 与 settings
- [x] registry 创建时检测重复 setting key
- [x] registry 创建时检测重复 group id，或实现明确合并规则
- [x] registry 创建后提供稳定排序
- [x] 明确禁止运行时 `registerSetting()`
- [x] 增加 registry 合并、重复 key、排序测试
- [x] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`
- [x] 运行 `pnpm check:desktop`

### 阶段 B：registry 并入 settings

- [x] 新增 `settings/registryEntries.ts`
- [x] 将现有 registry entry 声明迁入 `settings/registryEntries.ts`
- [x] 暂不按领域拆 `entries/base.ts`、`entries/theme.ts` 等目录
- [x] 全局 registry 暂时保留 `base`、`theme`、`background`
- [x] `layout.titlebar/header/footer` 作为 base 下的简单可见性项保留，直到专门 layout UI 接管
- [x] `reader.*` 暂不进入全局 registry
- [x] `settings/registryEntries.ts` 静态组合 contributions
- [x] 旧 `settings-registry/index.ts` 迁移期只 re-export settings registry public API
- [x] 删除 `settings/index.ts` 中对 `$lib/settings-registry` 的 re-export
- [x] 确认 `settings/registry*.ts` 只用相对路径导入 settings 类型和默认值
- [x] 保持 `getEntriesByTab()` public API 不变
- [x] 保持 `getGroupsByTab()` public API 不变
- [x] 保持 `searchEntries()` public API 不变
- [x] 保持 `getSettingViewModelByKey()` public API 不变
- [x] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`
- [x] 运行 `pnpm check:desktop`

### 阶段 C：收口 registry 纯度

- [x] 确认 `settings/registry*.ts` 不 import `WORKBENCH`
- [x] 确认 `settings/registry*.ts` 不 import `CommandService`
- [x] 确认 `settings/registry*.ts` 不 import `Writable<UserSettings>`
- [x] 确认 `settings/registry*.ts` 不 import Tauri API 或 DOM API
- [x] 将 setting condition 判断从直接 new `ContextKeyService` 改为纯 evaluator
- [x] 确认 schema 不提供 `onChange`、command callback 或平台副作用
- [x] 确认 `theme.data.four_colors.hue` 不再由 setting handler 直接调用 `applyFourColorsHue()`
- [x] 确认 `theme.data.pony.name` 有明确 immediate handler 或 runtime-observed 提交策略，不再作为未声明路径存在
- [x] 保持条件隐藏主题专属设置行为
- [x] 保持搜索模式下返回 disabled 条目的行为
- [x] 运行 registry 结构扫描
- [x] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`
- [x] 运行 `pnpm check:desktop`

### 阶段 D：settings/app-shell command port

- [x] 创建 `settings/commandPort.ts`
- [x] 定义 `SettingsCommandPort`
- [x] 创建 `settings/commandPortAdapter.ts`
- [x] 在 `settings/commandPortAdapter.ts` 实现 `SettingsCommandPort`
- [x] 定义 `AppShellCommandActions`
- [x] 在 command context adapter 中实现 `AppShellCommandActions`
- [x] 迁移 `zoom.in`
- [x] 迁移 `zoom.out`
- [x] 迁移 `zoom.reset`
- [x] 迁移 `theme.effects.set`
- [x] 迁移 `window.setAlwaysOnTop`
- [x] 迁移 `window.toggleAlwaysOnTop`
- [x] 迁移 `app.showCommands`
- [x] 迁移 `app.closeCommands`
- [x] 确认这些 command 不再直接读写完整 `Writable<UserSettings>`
- [x] 确认 app-shell command 不再直接读写完整 `Writable<AppState>`
- [x] 确认 `theme.effects.set` 只提交 `UserSettings` 状态，不直接应用 Tauri window effect
- [x] 确认 `window.setAlwaysOnTop` 保留平台成功后提交 `UserSettings` 状态的语义
- [x] 确认 `WindowRuntime` 只做启动同步，不接管用户修改 `alwaysOnTop`
- [x] 测试平台失败时 alwaysOnTop 不提交 `UserSettings` 状态
- [x] 测试 zoom command clamp 后提交
- [x] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/interaction/contributions/defaultAppContributions.test.ts`
- [x] 运行 `pnpm check:desktop`

### 阶段 E：拆 `settings/Layout.ts` 与保存语义

- [x] 梳理 `settings/Layout.ts` 中的持久化数据结构、迁移逻辑、titlebar contribution 知识
- [x] 保留 `LayoutSettings`、`LayoutConfigs`、`BarConfig`、`BarSection`、`TitleBarItemConfig`
- [x] 保留 `normalizeTitleBarConfig()`、`migrateTitleBarConfig()` 与纯 BarConfig 工具
- [x] 将默认 contribution id、默认图标、默认 section、label/category 迁到 titlebar/workbench registry 或现有 titlebar workbench 文件
- [x] 将 titlebar 默认布局补全设计为 query 层只读合成，不在 load 阶段写回 settings
- [x] 修改 `mergeUserSettingsWithDefaults()`，缺失 titlebar 不再经 `migrateTitleBarConfig(undefined)` 补成完整 contribution 布局
- [x] 修改 `loadUserSettings()` 自动保存逻辑，跳过初始订阅同步值
- [x] 引入 dirty flag 或封装 set/update，确保只有显式修改后才自动保存
- [x] 明确 `forceSaveUserSettings()` 保存当前 runtime state，`saveUserSettingsManually()` flush 已排队 dirty save
- [x] 保留 `layout.titlebar/header/footer` registry 入口，除非本阶段同时完成专门 layout UI
- [x] 将 legacy button type 映射隔离到 legacy migration 文件
- [x] 补充或更新 `settings/Layout.test.ts`
- [x] 补充 settings store 初始加载不保存测试（实际落在 `stores/userSettings.test.ts`，store 装配层未移动，见实现偏差）
- [x] 补充 titlebar registry/query 测试
- [x] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings/Layout.test.ts`
- [x] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/stores/userSettings.test.ts`（替代 `settings/store.test.ts`，见实现偏差）
- [x] 运行 `pnpm check:desktop`

### 阶段 F：清理反向依赖

- [x] 清理 registry 到 `interaction/kernel/context` 的依赖
- [x] 清理 `components/runtime -> interaction/contributions` helper 复用
- [x] 确认 settings 纯模型与 registry 文件不依赖 interaction、workbench、Svelte、Tauri 或 DOM
- [x] 确认 `settings/commandPortAdapter.ts` 是 settings 模块内唯一允许接 Svelte settings store 的文件
- [x] 增加或更新结构扫描测试
- [x] 运行 `pnpm --filter @cozy-reader/desktop test`
- [x] 运行 `pnpm check:desktop`

### 阶段 G：最终验收

- [x] 运行 `rg "WORKBENCH|CommandService|Writable<UserSettings>|@tauri|document\\.|window\\." apps/desktop/src/lib/settings/registry*.ts`
- [x] 运行 `rg "ContextKeyService" apps/desktop/src/lib/settings/registry*.ts`
- [x] 运行 `rg "from '\\$lib/settings'" apps/desktop/src/lib/settings/registry*.ts`
- [x] 运行 `rg "context\\.appState" apps/desktop/src/lib/interaction/contributions/app-shell`
- [x] 运行 `rg "from '\\$lib/interaction/contributions'|from \"\\$lib/interaction/contributions\"" apps/desktop/src/lib/components/runtime`
- [x] 确认扫描结果无不合理匹配（环境无 `rg`，等价改用 `grep -E`；唯一命中为 registryStructure.test.ts 自身的禁止模式定义，属合理匹配）
- [x] 运行 `pnpm check:desktop`
- [x] 运行 `pnpm test:desktop`
- [x] 运行 `pnpm test`

## 实现偏差记录（2026-12-05）

1. store 装配层保留在 `stores/userSettings.ts`，未新建 `settings/store.ts`；`createPersistentWritable` 消费与初始订阅跳过逻辑都在原位置实现，初始加载不保存测试落在 `stores/userSettings.test.ts`。
2. `AppState` 保留在 `state/app-state.ts` + `stores/appState.ts`，未并入 `settings/`；符合决策七（二者都是 runtime state，差异只在持久化策略），无需物理合并。
3. `SettingsCommandPort` 的 setter 为同步 `void`，与设计草图的 Promise 签名不同：端口只负责提交 `UserSettings` 状态，平台调用（如 `setAlwaysOnTop`）在 command 内先行执行，成功后才经端口提交；post-commit 语义由 command 层测试固化。
4. 全局 registry 实际只纳入 `base`、`theme` 两个 contribution（15 项）；`background` 设置块保留在 core 但无设置页 schema 条目，与旧 entries 一致，`reader.*` 不进入。
5. 阶段 G 的 `rg` 扫描在本环境不可用，改用 `grep -E` 等价执行；G2 唯一命中是结构扫描测试文件自身的禁止模式字符串，非违规。

## 验证记录

日期：2026-07-02
阶段：公共持久化工具
命令：`pnpm --filter @cozy-reader/desktop exec vitest run src/lib/utils/persistence`
结果：通过，2 个测试文件、6 个测试用例通过。
备注：覆盖 `createPersistentWritable()` 与 LazyStore adapter。

日期：2026-07-02
阶段：公共持久化工具
命令：`pnpm check:desktop`
结果：失败，`svelte-check` 报 33 个既有错误。
备注：错误集中在缺失 `$lib/paraglide/*`、`foliate-js/*` 生成物或依赖，以及旧 `settings-registry` reader tab 类型不匹配；未指向 `utils/persistence`。

日期：2026-12-05
阶段：A 静态 registry 模型
命令：`pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`、`pnpm check:desktop`
结果：通过。
备注：`registry.test.ts` 覆盖合并、重复 key/group 抛错、稳定排序；2026-12-05 收尾定向复跑（settings + contributions + stores + workbench）13 个测试文件、111 个用例通过。

日期：2026-12-05
阶段：B registry 并入 settings
命令：`pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`、`pnpm check:desktop`
结果：通过。
备注：旧 `settings-registry/entries.test.ts` 6 个用例不改即过；`settings/index.ts` 不再 re-export settings-registry，无循环依赖。

日期：2026-12-05
阶段：C 收口 registry 纯度
命令：`pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`、`pnpm check:desktop`
结果：通过。
备注：条件求值改走 `$lib/conditions/expression`；`registryStructure.test.ts` / `settingsStructure.test.ts` 固化纯度；hue 副作用唯一 owner 为 ThemeRuntime，pony.name 走 immediate handler（`setting-handlers.test.ts` 覆盖恰好 5 个 immediate key）。

日期：2026-12-05
阶段：D settings/app-shell command port
命令：`pnpm --filter @cozy-reader/desktop exec vitest run src/lib/interaction/contributions/defaultAppContributions.test.ts`、`pnpm check:desktop`
结果：通过。
备注：zoom clamp（0.375–4）、alwaysOnTop 平台失败不提交、appShell 三方法 spy 用例均通过；`theme.effects.set` 只提交状态，平台 effect 由 ThemeRuntime 兑现。

日期：2026-12-05
阶段：E 拆 Layout 与保存语义
命令：`pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings/Layout.test.ts src/lib/stores/userSettings.test.ts src/lib/interaction/workbench/queries/titlebarLayout.test.ts`、`pnpm check:desktop`
结果：通过。
备注：初始订阅不保存用例断言 titlebar 空结构、`isDirty()` false、10s 后无 set/save；query 合成不回写 store；legacy `settings.json` 迁移测试不改即过。

日期：2026-12-05
阶段：F 清理反向依赖
命令：`pnpm --filter @cozy-reader/desktop test`、`pnpm check:desktop`
结果：通过。
备注：kernel context 改为 conditions 薄包装；runtime 组件改用本地 `zoomDom.ts` / `windowEffects.ts`；结构扫描测试全部通过。

日期：2026-12-05
阶段：G 最终验收
命令：`pnpm check:desktop`、`pnpm test:desktop`、`pnpm test`、grep 结构扫描（替代 rg）
结果：全部通过。check 0 错误 0 警告；desktop 58 个测试文件、470 个用例（基线 53/422）；database 10 个文件、170 个用例；结构扫描干净。
备注：prettier 全仓 `--check` 通过；G2 唯一命中为扫描测试自身的禁止模式定义，属合理匹配。

后续每完成一个阶段，需要在本节追加：

```text
日期：
阶段：
命令：
结果：
备注：
```

## 决策记录

### 决策一：settings 子系统使用单一模块根目录

原因：

1. settings、registry、command port、command port adapter 属于同一业务子系统，不应拆成多个顶层根目录。
2. 单一模块更容易维护边界：纯 core、registry、adapter 的依赖规则都在 `settings/` 内部表达。
3. 现有 `settings-registry/` 只作为迁移期旧路径，最终删除或变成 re-export。

### 决策二：使用静态 settings contribution registry

原因：

1. 当前项目没有运行时第三方插件设置贡献需求。
2. 静态数组组合比到处调用 `registerSetting()` 更可追踪、可测试。
3. registry 先用 `registryTypes.ts`、`registry.ts`、`registryEntries.ts`，避免目录过碎。

### 决策三：保持 registry 纯净

原因：

1. registry 应只描述 schema、group、排序、搜索、值规范化和条件显示。
2. schema 不应执行 command、平台 API 或 store 写入。
3. registry 不处理副作用；状态提交通过设置页、command 或 `settings/commandPortAdapter.ts`，副作用由 command 或 runtime owner 处理。
4. 全局 registry 暂时承载 base/theme/background；`layout.titlebar/header/footer` 可作为 base 下简单可见性项保留，`reader.*` 不进入全局设置页。

### 决策四：effectful settings 走 command/runtime

原因：

1. UI、菜单、快捷键、命令面板需要共享同一套语义的设置走 command。
2. `zoom` 和 `theme.effects` 由 command 提交 `UserSettings` 状态、runtime 观察兑现。
3. `theme.data.four_colors.hue` 由设置页提交 `UserSettings` 状态、`ThemeRuntime` 观察兑现。
4. `alwaysOnTop` 由 command 先执行平台副作用，成功后提交 `UserSettings` 状态。
5. 可以避免设置页直接改 store 但运行时副作用 owner 不同步。

### 决策五：优先拆 `settings/Layout.ts`

原因：

1. 它当前混合了持久化 layout 数据、legacy migration、titlebar contribution、图标映射和默认布局。
2. 这是 settings core 知道 interaction 细节最明显的位置。
3. 拆分后可以保持 `settings.json` 兼容，同时降低模块耦合。
4. store 初始订阅保存必须同步处理，否则缺失 titlebar 会在 load 后被自动写回。

### 决策六：补齐 app-shell 运行态端口

原因：

1. `app.showCommands` / `app.closeCommands` 当前需要写命令面板运行态。
2. 删除 `CommandContext.appState` 前必须提供 `AppShellCommandActions`。
3. 该端口只处理 ephemeral UI 状态，不进入 settings 模块。

### 决策七：UserSettings 与 AppState 都是运行时状态

原因：

1. `UserSettings` 从持久化恢复后，在运行期地位等同于 `AppState`。
2. 二者差异只在持久化策略：`UserSettings` 启动恢复并单向写回，`AppState` 不持久化。
3. 边界规则不是“偏好与运行时状态分离”，而是同一业务字段只能归属一个 runtime store。
4. 公共 `persistence` 工具提供恢复、dirty、防抖保存和 flush 等能力；settings store 装配层只消费它。
