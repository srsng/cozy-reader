# Settings 目录说明

## 概述

`settings` 目录包含所有**持久化的用户配置**的定义。

在运行时通过`$lib/stores`实例化，显式 set/update 触发防抖持久化（`$lib/utils/persistence`）。

用户修改后自动保存到文件系统，并在应用启动时加载。

## 特点

- ✅ **持久化存储**：所有设置都会保存到文件系统（通过 `LazyStore`）
- ✅ **自动保存**：设置修改后会在 10 秒后自动保存（防抖机制）
- ✅ **类型安全**：每个设置都有明确的类型定义和默认值

## 文件结构

- `Base.ts` - 基础设置（语言、日志级别、缩放常量与 clampZoom 等）
- `Theme.ts` - 主题设置（模式、类型、效果等）
- `Layout.ts` - 布局持久化结构（BarConfig、normalize/migrate、纯 BarConfig 工具）
- `layoutLegacy.ts` - legacy button type 到 contribution id 的迁移映射
- `Keybindings.ts` - 用户快捷键设置与规则类型
- `background.ts` - 背景设置（全局背景、图片背景等）
- `user-settings.ts` - 用户设置主接口，组合所有子设置
- `registryTypes.ts` / `registry.ts` - 静态 settings contribution registry（schema/group/viewmodel、条件求值、搜索）
- `registryEntries.ts` - 内建 base/theme contributions 与全局 `settingsRegistry`
- `registryApi.ts` - 兼容 facade，供旧 `settings-registry` 路径 re-export
- `commandPort.ts` - `SettingsCommandPort` 窄端口类型（仅类型）
- `commandPortAdapter.ts` - 端口实现，settings 内唯一允许接 Svelte settings store 的文件
- `index.ts` - 导出所有设置类型和默认值

## 依赖方向

- 纯 core（Base/Theme/Layout/background/Keybindings/user-settings/commandPort）不依赖 interaction、components、stores、state、Tauri 或 DOM。
- `registry*.ts` 只依赖纯 core 与 `$lib/conditions/expression`，不依赖 store 或平台。
- titlebar contribution 知识（默认布局、图标映射）在 `interaction/workbench/titlebarRegistry.ts`，由 query 层只读合成，不写回 settings。
- `settings-registry/` 仅为迁移期 re-export facade。

## 使用方式

```typescript
import { inject } from '$lib/utils/context';
import { USER_SETTINGS } from '$lib/stores/userSettings';

const currentSettings = inject(USER_SETTINGS);

// 直接修改，会自动保存
$currentSettings.base.langCode = 'zh-cn';
```

## 注意事项

- 设置修改后会自动保存，无需手动调用保存函数
- 如需立即保存，可使用 `saveUserSettingsManually()`
- 所有设置都有默认值，确保向后兼容
- 旧版 reader 设置块已移除：启动时一次性归档到 settings.json 的 `legacy-reader` 键（见 `$lib/stores/userSettings`），归档成功后不再进入运行时设置；阅读器设置现由 `reader/settings` + `reader-settings.json` 承担
