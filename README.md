# Cozy Reader (WIP)

一款面向本地阅读的桌面应用。

旧版（v0.x.x）已迁移到 `Vue` 分支；当前新版基于 `Svelte 5 + SvelteKit + Tauri v2` 重新设计、开发。

## 阅读格式与进度

- Markdown、HTML 和 TXT 使用文本阅读器。滚动时按页面比例估算字符位置，重新打开时恢复到附近。图片加载和排版变化可能影响定位精度。
- EPUB、PDF、MOBI、AZW、AZW3、CBZ、FB2 和 FBZ 交给 Foliate 解析。具体排版和导航能力取决于文件格式及内容。
- CBR 仍在计划中。

开发时可查阅[书库接受的扩展名](packages/database/src/services/books/bookFormat.ts)和[阅读会话与进度保存](apps/desktop/src/lib/reader/stores/README.md)。

## Thanks

- [gitbutler](https://github.com/gitbutlerapp/gitbutler)
- [readest](https://github.com/readest/readest)
- [foliate.js](https://github.com/johnfactotum/foliate-js)
