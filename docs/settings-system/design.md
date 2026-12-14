# 设置状态与副作用

同一业务字段只由一个运行时 store 持有。`UserSettings` 从磁盘恢复，显式修改后防抖保存。`AppState` 管理临时状态，例如命令面板是否打开。上下文快照和展示数据从这些状态派生。

模块索引见 [settings](../../apps/desktop/src/lib/settings/README.md)，保存与关闭流程见 [persistence](../../apps/desktop/src/lib/utils/persistence/README.md)。

## 设置页如何生成

[静态注册表](../../apps/desktop/src/lib/settings/registryEntries.ts) 组合 `base` 和 `theme`，提供分组、排序、条件显示和搜索。背景图由独立设置页管理，阅读器设置使用独立的 store 和 `reader-settings.json`。

注册表只描述设置项。修改设置时，页面处理函数或命令提交状态，具体执行者取决于操作的失败语义。

| 设置                         | 提交路径                            | 生效时机                               |
| ---------------------------- | ----------------------------------- | -------------------------------------- |
| `base.zoom`                  | 缩放命令调用 `setZoom()`            | `ZoomRuntime` 观察变化并更新 DOM       |
| `theme.effects`              | 窗口效果命令调用 `setThemeEffect()` | `ThemeRuntime` 按平台能力应用效果      |
| `base.alwaysOnTop`           | 窗口命令先调用平台接口              | 调用成功后才写设置，平台失败时保留原值 |
| `theme.data.four_colors.hue` | 设置页更新状态                      | `ThemeRuntime` 统一应用色相            |
| `theme.data.pony.name`       | 设置页更新状态                      | 页面处理函数同步调用 `applyPonyName()` |

[SettingsCommandPort](../../apps/desktop/src/lib/settings/commandPort.ts) 的 setter 同步提交状态，返回 `void`。命令只接触需要的字段。[设置页处理函数](../../apps/desktop/src/lib/components/settings/setting-handlers.ts) 负责需要立即生效的页面操作。运行时组件已经观察的字段无需再次触发同一副作用。

## 标题栏布局

`settings/Layout.ts` 处理布局数据的规范化与旧格式迁移。默认布局、图标与可用操作来自 `interaction/workbench/titlebarRegistry.ts`。[布局查询](../../apps/desktop/src/lib/interaction/workbench/queries/titlebarLayout.ts) 合成展示结果。初次加载设置和补齐缺失按钮都不会触发保存，用户修改后才写回。
