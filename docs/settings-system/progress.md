# Settings 系统边界重构进度报告

## 当前状态

状态：设计文档已收敛为单一 `settings/` 模块方案；公共持久化能力已落地到 `apps/desktop/src/lib/utils/persistence/`，settings 主体重构尚未开始。

本轮主线切换到公共持久化能力，先完成可复用工具抽象、模块移动、注释和 README。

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

| 阶段 | 状态 | 核心结果 | 验证 |
| --- | --- | --- | --- |
| A：静态 registry 模型 | 未开始 | `settings/registry.ts` 提供 contribution/registry 创建逻辑 | 待运行 settings 测试 |
| B：registry 并入 settings | 未开始 | `registryTypes.ts` / `registry.ts` / `registryEntries.ts` | 待运行兼容测试 |
| C：收口 registry 纯度 | 未开始 | registry 不依赖 interaction/context/workbench/store/platform | 待运行结构扫描 |
| D：settings/app-shell command port | 未开始 | `SettingsCommandPort` 与 `AppShellCommandActions` | 待运行 contribution 测试 |
| E：拆 `settings/Layout.ts` 与保存语义 | 未开始 | layout 数据结构、titlebar query、初始保存语义解耦 | 待运行 Layout/store/titlebar 测试 |
| F：清理反向依赖 | 未开始 | registry/context 与 runtime/contribution helper 反向依赖清零 | 待运行 desktop 测试 |
| G：最终验收 | 未开始 | check/test 全量通过 | 待运行 workspace 测试 |

## 执行清单

### 阶段 A：静态 registry 模型

- [ ] 新增 `settings/registryTypes.ts`
- [ ] 在 `settings/registry.ts` 实现 `defineSettingsContribution()`
- [ ] 在 `settings/registry.ts` 实现 `createSettingsRegistry()`
- [ ] registry 创建时合并 groups 与 settings
- [ ] registry 创建时检测重复 setting key
- [ ] registry 创建时检测重复 group id，或实现明确合并规则
- [ ] registry 创建后提供稳定排序
- [ ] 明确禁止运行时 `registerSetting()`
- [ ] 增加 registry 合并、重复 key、排序测试
- [ ] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`
- [ ] 运行 `pnpm check:desktop`

### 阶段 B：registry 并入 settings

- [ ] 新增 `settings/registryEntries.ts`
- [ ] 将现有 registry entry 声明迁入 `settings/registryEntries.ts`
- [ ] 暂不按领域拆 `entries/base.ts`、`entries/theme.ts` 等目录
- [ ] 全局 registry 暂时保留 `base`、`theme`、`background`
- [ ] `layout.titlebar/header/footer` 作为 base 下的简单可见性项保留，直到专门 layout UI 接管
- [ ] `reader.*` 暂不进入全局 registry
- [ ] `settings/registryEntries.ts` 静态组合 contributions
- [ ] 旧 `settings-registry/index.ts` 迁移期只 re-export settings registry public API
- [ ] 删除 `settings/index.ts` 中对 `$lib/settings-registry` 的 re-export
- [ ] 确认 `settings/registry*.ts` 只用相对路径导入 settings 类型和默认值
- [ ] 保持 `getEntriesByTab()` public API 不变
- [ ] 保持 `getGroupsByTab()` public API 不变
- [ ] 保持 `searchEntries()` public API 不变
- [ ] 保持 `getSettingViewModelByKey()` public API 不变
- [ ] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`
- [ ] 运行 `pnpm check:desktop`

### 阶段 C：收口 registry 纯度

- [ ] 确认 `settings/registry*.ts` 不 import `WORKBENCH`
- [ ] 确认 `settings/registry*.ts` 不 import `CommandService`
- [ ] 确认 `settings/registry*.ts` 不 import `Writable<UserSettings>`
- [ ] 确认 `settings/registry*.ts` 不 import Tauri API 或 DOM API
- [ ] 将 setting condition 判断从直接 new `ContextKeyService` 改为纯 evaluator
- [ ] 确认 schema 不提供 `onChange`、command callback 或平台副作用
- [ ] 确认 `theme.data.four_colors.hue` 不再由 setting handler 直接调用 `applyFourColorsHue()`
- [ ] 确认 `theme.data.pony.name` 有明确 immediate handler 或 runtime-observed 提交策略，不再作为未声明路径存在
- [ ] 保持条件隐藏主题专属设置行为
- [ ] 保持搜索模式下返回 disabled 条目的行为
- [ ] 运行 registry 结构扫描
- [ ] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings`
- [ ] 运行 `pnpm check:desktop`

### 阶段 D：settings/app-shell command port

- [ ] 创建 `settings/commandPort.ts`
- [ ] 定义 `SettingsCommandPort`
- [ ] 创建 `settings/commandPortAdapter.ts`
- [ ] 在 `settings/commandPortAdapter.ts` 实现 `SettingsCommandPort`
- [ ] 定义 `AppShellCommandActions`
- [ ] 在 command context adapter 中实现 `AppShellCommandActions`
- [ ] 迁移 `zoom.in`
- [ ] 迁移 `zoom.out`
- [ ] 迁移 `zoom.reset`
- [ ] 迁移 `theme.effects.set`
- [ ] 迁移 `window.setAlwaysOnTop`
- [ ] 迁移 `window.toggleAlwaysOnTop`
- [ ] 迁移 `app.showCommands`
- [ ] 迁移 `app.closeCommands`
- [ ] 确认这些 command 不再直接读写完整 `Writable<UserSettings>`
- [ ] 确认 app-shell command 不再直接读写完整 `Writable<AppState>`
- [ ] 确认 `theme.effects.set` 只提交 `UserSettings` 状态，不直接应用 Tauri window effect
- [ ] 确认 `window.setAlwaysOnTop` 保留平台成功后提交 `UserSettings` 状态的语义
- [ ] 确认 `WindowRuntime` 只做启动同步，不接管用户修改 `alwaysOnTop`
- [ ] 测试平台失败时 alwaysOnTop 不提交 `UserSettings` 状态
- [ ] 测试 zoom command clamp 后提交
- [ ] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/interaction/contributions/defaultAppContributions.test.ts`
- [ ] 运行 `pnpm check:desktop`

### 阶段 E：拆 `settings/Layout.ts` 与保存语义

- [ ] 梳理 `settings/Layout.ts` 中的持久化数据结构、迁移逻辑、titlebar contribution 知识
- [ ] 保留 `LayoutSettings`、`LayoutConfigs`、`BarConfig`、`BarSection`、`TitleBarItemConfig`
- [ ] 保留 `normalizeTitleBarConfig()`、`migrateTitleBarConfig()` 与纯 BarConfig 工具
- [ ] 将默认 contribution id、默认图标、默认 section、label/category 迁到 titlebar/workbench registry 或现有 titlebar workbench 文件
- [ ] 将 titlebar 默认布局补全设计为 query 层只读合成，不在 load 阶段写回 settings
- [ ] 修改 `mergeUserSettingsWithDefaults()`，缺失 titlebar 不再经 `migrateTitleBarConfig(undefined)` 补成完整 contribution 布局
- [ ] 修改 `loadUserSettings()` 自动保存逻辑，跳过初始订阅同步值
- [ ] 引入 dirty flag 或封装 set/update，确保只有显式修改后才自动保存
- [ ] 明确 `forceSaveUserSettings()` 保存当前 runtime state，`saveUserSettingsManually()` flush 已排队 dirty save
- [ ] 保留 `layout.titlebar/header/footer` registry 入口，除非本阶段同时完成专门 layout UI
- [ ] 将 legacy button type 映射隔离到 legacy migration 文件
- [ ] 补充或更新 `settings/Layout.test.ts`
- [ ] 补充 `settings/store` 初始加载不保存测试
- [ ] 补充 titlebar registry/query 测试
- [ ] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings/Layout.test.ts`
- [ ] 运行 `pnpm --filter @cozy-reader/desktop exec vitest run src/lib/settings/store.test.ts`
- [ ] 运行 `pnpm check:desktop`

### 阶段 F：清理反向依赖

- [ ] 清理 registry 到 `interaction/kernel/context` 的依赖
- [ ] 清理 `components/runtime -> interaction/contributions` helper 复用
- [ ] 确认 settings 纯模型与 registry 文件不依赖 interaction、workbench、Svelte、Tauri 或 DOM
- [ ] 确认 `settings/commandPortAdapter.ts` 是 settings 模块内唯一允许接 Svelte settings store 的文件
- [ ] 增加或更新结构扫描测试
- [ ] 运行 `pnpm --filter @cozy-reader/desktop test`
- [ ] 运行 `pnpm check:desktop`

### 阶段 G：最终验收

- [ ] 运行 `rg "WORKBENCH|CommandService|Writable<UserSettings>|@tauri|document\\.|window\\." apps/desktop/src/lib/settings/registry*.ts`
- [ ] 运行 `rg "ContextKeyService" apps/desktop/src/lib/settings/registry*.ts`
- [ ] 运行 `rg "from '\\$lib/settings'" apps/desktop/src/lib/settings/registry*.ts`
- [ ] 运行 `rg "context\\.appState" apps/desktop/src/lib/interaction/contributions/app-shell`
- [ ] 运行 `rg "from '\\$lib/interaction/contributions'|from \"\\$lib/interaction/contributions\"" apps/desktop/src/lib/components/runtime`
- [ ] 确认扫描结果无不合理匹配
- [ ] 运行 `pnpm check:desktop`
- [ ] 运行 `pnpm test:desktop`
- [ ] 运行 `pnpm test`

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
