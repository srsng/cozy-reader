# 阅读会话与进度保存

## 打开和关闭一本书

1. [阅读路由](../../../routes/reader/%5Bbook_id%5D/+page.ts) 按 UUID 查询书籍。[渲染器选择](../engine/selectRenderer.ts) 在桌面端优先使用文件检测结果，在 Web 端优先使用扩展名。
2. [readerStore](readerStore.ts) 为每个 `bookUuid:viewId` 创建一个 [ReadingSession](../session/ReadingSession.ts)。会话恢复设置和进度，通过 `LibraryPort.resolveFile()` 获取本地路径、远程 URL 或内存文件。
3. [文档引擎](../engine/documentEngine.ts) 返回文本内容或 Foliate 文档，并声明固定布局和连续滚动能力。视图从 `viewStates[key].capabilities` 读取这些能力。远程文件保留原文件名，供依赖扩展名的解析器识别。
4. 组件卸载时移除 DOM 和监听器，调用 `clearViewState()` 结束会话。会话收集最后一次位置更新、取消加载和重试、释放文档。同一视图重新打开后，旧请求即使晚到也不会覆盖新会话。

## 状态归属

- [readerSettings](readerSettings.ts) 管理全局默认值，保存到 `reader-settings.json`。初始化视图时，每书的 `books.readerSettings` 覆盖同名全局设置。
- [bookDataStore](bookDataStore.ts) 按书籍 UUID 共享元数据、配置和批注缓存。各视图独立持有文档和运行时位置，只有主视图提交阅读进度。
- [readerCommandState](readerCommandState.ts) 保存活动视图和设置面板状态。[sidebarStore](sidebarStore.ts)、[notebookStore](notebookStore.ts) 和 [parallelViewStore](parallelViewStore.ts) 分别管理侧栏、笔记和并行视图状态。

## 进度如何落盘

翻页和滚动先经过组件的短防抖，再进入按书籍 UUID 合并的[保存队列](../../utils/persistence/README.md)。关闭窗口时先收集尚未送入队列的输入，再写入数据库。写入失败的快照可重试。防抖期间重新打开同一本书时，优先恢复队列里的最新位置。

[ProgressPort.commitProgress](../../domain/ports/index.ts) 一次提交定位信息和页码、章节等展示字段。显式传入的 `locator` 决定恢复位置。传入完整快照会替换展示字段，省略快照时保留已有字段。普通书籍更新不再负责提交进度。

- [Rust 核心](../../../../../../crates/cozy-core/src/progress.rs) 在同一事务中写入书籍进度和设备位置。服务端还在该事务内追加同步日志，提交成功后再广播事件。桌面本地写入不会追加对外同步日志。
- [TypeScript 回退适配器](../../domain/adapters/local.ts) 更新书籍进度和最近阅读时间，不维护设备位置或同步日志。

[会话测试](readerStore.test.ts) 覆盖快速重开、资源释放和关闭前保存。[进度契约](../../domain/progressContract.ts) 验证快照兼容性，[事务测试](../../../../../../crates/cozy-core/tests/sync.rs) 验证同步日志写入失败时的回滚。
