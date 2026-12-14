# Cozy Reader

项目使用 pnpm 和 Cargo workspace。桌面端在 `apps/desktop`，Tauri 宿主在 `crates/cozy-reader-tauri`，领域逻辑和服务端分别在 `crates/cozy-core`、`crates/cozy-server`。

## 开发约定

- 使用 Svelte 5、SvelteKit 和 Tailwind CSS v4。runes 仅用于 `.svelte`、`.svelte.ts` 和 `.svelte.js`。
- 优先从 `$lib/components/ui` 或 `$ui` 复用桌面端组件。`packages/ui` 已停用。
- 组件采用 PascalCase，工具函数采用 lowerCamelCase。格式见 [.prettierrc](.prettierrc)。
- 交互模块的分层和注册入口见 [interaction](apps/desktop/src/lib/interaction/README.md)。

## 验证

- 前端改动运行 `pnpm check:desktop`，交互或逻辑变更加跑 `pnpm test:desktop`。
- 数据库改动运行 `pnpm check:database` 和 `pnpm test:database`。修改 schema、查询、序列化或校验时同步更新 `*.test.ts`。schema 变更后用 `pnpm db:gen` 生成迁移，运行 `cargo check -p cozy-database` 验证注册。
- `pnpm test` 覆盖桌面端和数据库包。完整检查见 [CI](.github/workflows/ci.yml)，开发和生成脚本见 [package.json](package.json)。
