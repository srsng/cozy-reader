import type {
    AnnotationOp,
    AnnotationSnapshot,
    AggregateId,
    AggregateSnapshot,
    Book,
    BookId,
    BookPatch,
    BookQuery,
    DeviceId,
    DomainEvent,
    FileSource,
    Locator,
    ProgressState,
    SearchHit,
    SearchQuery,
    SettingsPatch
} from './types';

export * from './types';

export interface LibraryPort {
    importBook(source: FileSource, meta?: { title?: string }): Promise<BookId>;
    listBooks(query?: BookQuery): Promise<Book[]>;
    getBook(id: BookId): Promise<Book | null>;
    getBookByPath(path: string): Promise<Book | null>;
    updateBook(id: BookId, patch: BookPatch): Promise<void>;
    removeBook(id: BookId): Promise<void>;
    resolveFile(id: BookId): Promise<FileSource>;
}

export interface ProgressPort {
    getProgress(id: BookId): Promise<ProgressState>;
    commitProgress(id: BookId, locator: Locator, device: DeviceId): Promise<void>;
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
    events: EventStream;
}
