# Contributions 模块说明

## 职责

`interaction/contributions` 目录负责声明 feature 级交互贡献：

1. 定义 feature 的命令、菜单、快捷键和 context projection
2. 通过统一 contribution 接口向 workbench 暴露能力
3. 避免 feature 直接操作底层交互服务

## 公开接口

- `InteractionContribution`
- `InteractionBuilder`
- `defineInteractionContribution()`
- `defineAction()`、`defineKnownAction()`、`defineActions()`
- `registerActionDefinitions()`
- `CommandContext`（含 `settings: SettingsCommandPort`、`appShell: AppShellCommandActions` 窄端口）与 app 级 command helper
- `AppShellCommandActions`（`appShellPort.ts`，ephemeral UI 窄端口）
- `createDefaultAppContributions()`
- `defaultAppContributions`
- 全局内建 feature contribution 与 action definitions

## 装配方式

- 每个全局 feature 只导出 action definitions 与 contribution 描述。
- `createDefaultAppContributions()` 将全局内建 feature 组合成默认 contribution 列表。
- `workbench/runtime` 负责把 contribution 注册到 kernel 服务。
- `defineAction()` 是通用 action DSL，默认只要求 `CommandExecutionContext`，可用于 scoped feature。
- `defineKnownAction()` 与 `CommandContext` 是 app scope 绑定 helper，只应服务全局 app contributions。
- `commandHelpers.ts` 只保留 `getStoreValue()` / `updateStore()` 泛型 helper；设置状态提交经 `context.settings` 端口，ephemeral UI 经 `context.appShell` 端口。

## 依赖方向

- `contributions` 依赖 `interaction/kernel` 和全局内建 feature 所需的 runtime 端口协议
- 设置类 command 通过 `settings/commandPort` 窄端口读写，不直接持有 `Writable<UserSettings>` / `Writable<AppState>`
- `contributions` 不依赖 `interaction/workbench` 的具体实现

## 不应放入本模块的内容

- 应用级交互服务创建
- UI 查询聚合逻辑
- 交互内核的具体实现
- reader feature 的交互定义
- 要求 scoped feature 静态绑定 app `CommandContext` 的 helper
- 旧 actions/commands 目录的兼容转发
