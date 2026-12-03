# Interaction Architecture Guidelines

## 适用范围

本文件适用于：

- `apps/desktop/src/lib/interaction/**`
- `apps/desktop/src/lib/reader/interaction/**`

## 三层模型

交互系统固定采用以下三层：

1. `kernel`
2. `contributions`
3. `workbench`

新增交互能力时，必须先判断其职责归属，而不是直接把代码放进历史目录。

## 分层职责

### `kernel`

- 只承载纯交互核心能力：命令、菜单、快捷键、context 表达式与 projection。
- 可以依赖通用工具、纯逻辑和抽象接口。
- 不得依赖 `workbench`、`state`、`stores`、`platform`、`reader` 等具体应用运行时实现。
- 不得创建应用级单例。

### `contributions`

- 负责声明 feature 级命令、菜单、快捷键、context projection。
- 负责描述 feature 能力，不负责创建应用级服务。
- 可以依赖 `kernel` 和必要的 feature runtime 端口。
- 不得依赖 `workbench` 的具体实现。

### `workbench`

- 是唯一允许做应用级交互装配的层。
- 负责创建运行时服务、注册 command scope、装配 contributions、暴露 query facade。
- UI 需要的只读交互展示数据，应优先通过 `workbench/queries` 暴露。

## 依赖方向

必须保持单向依赖：

`interaction/kernel <- interaction/contributions <- interaction/workbench <- UI`

明确禁止：

- `kernel` 反向依赖 `contributions` 或 `workbench`
- `contributions` 依赖 `workbench` 具体实现
- UI 组件自行横跨多个底层交互服务拼装主要展示数据

## 旧结构规则

以下旧目录已移除，禁止重新创建兼容层或转发入口：

- `actions/`
- `commands/`
- `keybindings/`
- `menus/`
- `context-keys/`

规则：

1. 新的全局 feature 级交互定义，默认写入 `interaction/contributions/`
2. 新的纯交互内核逻辑，默认写入 `interaction/kernel/`
3. 新的应用级装配、查询和运行时持有逻辑，默认写入 `interaction/workbench/`
4. reader 自身的 scoped interaction 定义，默认写入 `reader/interaction/`
5. 不要在 reader 包边界外重新引入 reader 专用装配、全局单例或新的跨层耦合

## 运行时与 UI 规则

### 应用级实例归属

- 应用级 `KeybindingManager`、命令路由、菜单服务等实例，应由 `workbench runtime` 创建并持有。
- 不要通过旧路径重新导出全局运行时单例。
- Svelte 组件应通过 `WORKBENCH` facade 访问 UI-facing 查询与 detailed execution，不应直接获取 raw runtime service。

### UI 数据消费

- 命令面板、标题栏、快捷键展示等 UI，只读数据优先通过 query facade 获取。
- 如果组件需要跨 `menu + keybinding + context` 等多个交互子系统聚合展示数据，应先补 `workbench/queries`，再改 UI。
- 组件执行菜单贡献时应通过 `WORKBENCH.executeMenuContributionDetailed()`，并由调用点根据 detailed result 决定反馈策略。

## 文档要求

- 修改 `interaction/` 三层目录结构时，必须同步更新对应目录 README。
- 新建目录级模块时，必须提供 `README.md`。
- README 至少包含：
    - 模块职责
    - 公开接口
    - 依赖方向
    - 不应放入本模块的内容

## 测试与验收

- 交互系统结构性改动完成后，默认验收命令为：
    - `pnpm check:desktop`
    - `pnpm test:desktop`
    - `pnpm test`
- 如果改动涉及模块级可变状态、定时器、单例或测试基础设施，不要只看定向测试通过。
- 使用 `vi.resetModules()`、fake timers 或模块级状态的测试时，应优先在 `beforeEach` 或统一 setup 中完成模块重载与隔离，避免把模块重载成本和跨用例污染留在单个测试用例体内。
