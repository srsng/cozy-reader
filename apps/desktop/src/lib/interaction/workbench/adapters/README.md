# Workbench Adapters 子模块说明

## 职责

`adapters` 子模块负责把应用宿主能力适配为命令运行时依赖。

1. 创建默认命令上下文
2. 接入导航、窗口、主题等宿主能力

## 公开接口

- `createDefaultCommandContext()`

## 装配方式

- `workbench/runtime` 调用 adapter 创建 app scope 的 command context。
- scoped feature 可以复用该 adapter 创建通用 app context，但 feature 自己负责注册 scope。

## 依赖方向

- 可以依赖 `state / stores / settings / platform API / route utils`
- 不应反向依赖 `workbench/runtime`
- 不应依赖 `reader`

## 不应放入本模块的内容

- 命令注册表实现
- 菜单服务实现
- 快捷键解析逻辑
- feature 级装配逻辑
