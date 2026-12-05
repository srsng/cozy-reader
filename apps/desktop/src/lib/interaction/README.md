# Interaction 模块说明

## 职责

`interaction` 目录承载应用交互系统的目标三层结构：

1. `kernel`：纯交互核心能力
2. `contributions`：feature 级交互贡献
3. `workbench`：应用级交互装配与查询入口

## 公开接口

- `kernel/`：纯交互核心能力入口
- `contributions/`：feature 级交互贡献入口
- `workbench/`：应用级交互装配入口

## 模块依赖图

以下图中的箭头含义为：`依赖方 --> 被依赖方`。虚线表示允许的窄接口访问，仅限类型、小型 helper 或 bridge，不包含 raw service token 或执行入口。

### 内外模块边界

```mermaid
flowchart LR
    subgraph External["interaction 外部模块"]
        AppRoute["routes/+layout\napp 根布局"]
        UI["routes/components\nUI 展示与执行入口"]
        AppRuntime["state/stores/settings/platform\n应用运行时状态"]
        SettingsPort["settings/commandPort\nSettingsCommandPort 窄端口"]
        Conditions["conditions/expression\n中立条件表达式引擎"]
        ReaderRoute["routes/reader/+layout\nreader 路由装配"]
        ReaderInteraction["reader/interaction\nreader feature 包"]
        ReaderRuntime["reader stores/runtime\nreader 运行时状态"]
    end

    subgraph Interaction["interaction 全局包"]
        Kernel["kernel\n纯交互内核"]
        Contributions["contributions\n全局 feature 贡献声明"]
        Workbench["workbench\n应用级装配与查询"]
    end

    AppRoute --> Workbench
    AppRoute --> AppRuntime
    UI --> Workbench
    UI -. "类型 / helper / bridge" .-> Kernel
    Workbench --> Contributions
    Workbench --> Kernel
    Workbench --> AppRuntime
    Contributions --> Kernel
    Contributions -. "仅类型" .-> SettingsPort
    KContext --> Conditions

    ReaderRoute --> Workbench
    ReaderRoute --> ReaderInteraction
    ReaderInteraction --> Contributions
    ReaderInteraction --> Kernel
    ReaderInteraction --> ReaderRuntime

    ReaderRoute -. "registerCommandScope / registerContribution" .-> Workbench
```

边界规则：

- `interaction` 是全局包边界，只能暴露通用交互能力。
- `reader/interaction` 是 reader 包边界，可以依赖 `interaction` 的通用协议。
- `interaction` 不得依赖、导出或静态感知 `reader/interaction`。
- 新的 UI 聚合展示数据应优先经由 `workbench/queries`，避免组件横跨多个 kernel 服务自行组装模型。

### interaction 内部子模块

```mermaid
flowchart LR
    subgraph Kernel["kernel"]
        KCommands["commands\n命令注册、校验、路由原语"]
        KContext["context\ncontext key 表达式与快照"]
        KMenus["menus\n菜单贡献注册与过滤"]
        KKeybindings["keybindings\n快捷键解析与分发"]
    end

    subgraph Contributions["contributions"]
        CTypes["types\nInteractionContribution / Builder"]
        CAction["actionManifest\nActionDefinition 转换注册"]
        CHelpers["commandContext / commandHelpers\napp command helper"]
        CShellPort["appShellPort\nephemeral UI 窄端口"]
        CFeatures["app-shell / navigation / theme / window / zoom\n全局内建 feature"]
        CDefault["createDefaultAppContributions\n默认全局贡献组合"]
    end

    subgraph Workbench["workbench"]
        WAdapters["adapters\n默认 CommandContext 适配"]
        WTitlebarRegistry["titlebarRegistry\n默认图标 / 出厂布局 / section 推断"]
        WQueries["queries\ncommand palette / titlebar / titlebarLayout 合成"]
        WRuntime["runtime\ncreateAppServices / WORKBENCH"]
    end

    KMenus --> KCommands
    KMenus --> KContext
    KKeybindings --> KCommands
    KKeybindings --> KContext

    CTypes --> KCommands
    CTypes --> KContext
    CTypes --> KMenus
    CTypes --> KKeybindings
    CAction --> CTypes
    CAction --> KCommands
    CAction --> KContext
    CAction --> KMenus
    CAction --> KKeybindings
    CHelpers --> KCommands
    CHelpers --> KContext
    CHelpers --> CShellPort
    CFeatures --> CAction
    CFeatures --> CShellPort
    CFeatures --> KCommands
    CFeatures --> KContext
    CFeatures --> KMenus
    CFeatures --> KKeybindings
    CDefault --> CFeatures

    WAdapters --> CHelpers
    WAdapters --> KContext
    WQueries --> KCommands
    WQueries --> KMenus
    WQueries --> KKeybindings
    WQueries --> WTitlebarRegistry
    WRuntime --> WAdapters
    WRuntime --> WQueries
    WRuntime --> CDefault
    WRuntime --> CTypes
    WRuntime --> KCommands
    WRuntime --> KContext
    WRuntime --> KMenus
    WRuntime --> KKeybindings
```

## 装配方式

- 全局 app 启动时由 `workbench/runtime` 创建交互运行时。
- 全局内建 feature 由 `contributions/createDefaultAppContributions()` 注册。
- 外部 feature 只能通过 workbench 暴露的通用 contribution 注册接口接入。

## 依赖方向

- `interaction` 的下层模块不应依赖上层运行时装配实现。
- `kernel` 不应依赖 `workbench` 和具体应用状态实现。
- `contributions` 依赖 `kernel`，但不依赖 `workbench` 的具体实现。
- `workbench` 可以依赖 `kernel`、`contributions` 以及既有应用运行时模块。
- `interaction` 不得依赖、导出或静态感知 `reader`。

## 不应放入本模块的内容

- 与交互系统无关的业务逻辑
- 直接业务状态存储
- 平台无关的通用工具函数
- reader 自身的交互定义
- 为旧路径保留的兼容转发层
