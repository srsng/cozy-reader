import type {
    AnnotationOp,
    AnnotationSnapshot,
    AggregateId,
    AggregateSnapshot,
    Book,
    BookId,
    BookImportMeta,
    BookPatch,
    BookQuery,
    DeviceId,
    DomainEvent,
    FileSource,
    Locator,
    ProgressState,
    ReadingProgress,
    SearchHit,
    SearchQuery,
    SettingsPatch,
    TaskRecord,
    TaskSnapshot,
    TaskSpec
} from './types';

export * from './types';

export interface LibraryPort {
    importBook(source: FileSource, meta?: BookImportMeta): Promise<BookId>;
    /** 上传书文件到服务端（web 导入用）；本地宿主无服务端时抛错 */
    uploadBookFile(id: BookId, file: File): Promise<void>;
    listBooks(query?: BookQuery): Promise<Book[]>;
    getBook(id: BookId): Promise<Book | null>;
    getBookByPath(path: string): Promise<Book | null>;
    updateBook(id: BookId, patch: BookPatch): Promise<void>;
    removeBook(id: BookId): Promise<void>;
    resolveFile(id: BookId): Promise<FileSource>;
}

export interface ProgressPort {
    getProgress(id: BookId): Promise<ProgressState>;
    /** 快照替换展示字段，省略时保留原值。位置始终以 locator 参数为准。 */
    commitProgress(
        id: BookId,
        locator: Locator,
        device: DeviceId,
        progress?: ReadingProgress
    ): Promise<void>;
}

export interface AnnotationPort {
    snapshot(id: BookId): Promise<AnnotationSnapshot>;
    applyOp(id: BookId, op: AnnotationOp): Promise<AnnotationSnapshot>;
}

export interface SearchPort {
    searchLibrary(query: SearchQuery): Promise<SearchHit[]>;
}

export interface SettingsPort {
    getBookSettings(id: BookId): Promise<SettingsPatch>;
    setBookSettings(id: BookId, patch: SettingsPatch): Promise<void>;
}

export interface TaskPort {
    submit(task: TaskSpec): Promise<string>;
    snapshot(): Promise<TaskSnapshot>;
    /** 未完成任务（重启恢复用） */
    pending(): Promise<TaskRecord[]>;
}

export interface EventStream {
    snapshot(aggregate: AggregateId): Promise<AggregateSnapshot>;
    subscribe(aggregate: AggregateId, fromSeq: number): AsyncIterable<DomainEvent>;
}

export interface DomainPorts {
    library: LibraryPort;
    progress: ProgressPort;
    annotations: AnnotationPort;
    search: SearchPort;
    settings: SettingsPort;
    tasks: TaskPort;
    events: EventStream;
}
