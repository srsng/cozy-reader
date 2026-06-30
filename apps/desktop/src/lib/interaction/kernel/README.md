# Kernel 模块说明

## 职责

`kernel` 目录承载交互系统的纯核心能力：

1. 命令注册、校验与路由
2. 菜单贡献注册与检查
3. 快捷键解析与事件分发
4. context key 表达式与快照服务

## 公开接口

- `commands/`：命令核心能力
- `menus/`：菜单核心能力
- `keybindings/`：快捷键核心能力
- `context/`：context key 核心能力
- `index.ts`：统一公共导出入口

## 装配方式

- `kernel` 不主动装配应用能力。
- `workbench/runtime` 创建 `CommandService`、`CommandRouter`、`MenuService`、`KeybindingManager` 与 `ContextKeyService` 实例。
- feature 只能通过 `contributions` 声明数据，再由 workbench 注入 kernel 服务。

## 依赖方向

- `kernel` 只依赖纯逻辑、通用工具和抽象接口。
- `kernel` 不依赖 `workbench`、`contributions`、`reader`、`state`、`stores` 的具体实现。

## 不应放入本模块的内容

- 应用级单例
- 默认应用命令与 feature 装配
- 路由、平台、窗口、reader 等宿主运行时创建逻辑
- 旧路径兼容导出
