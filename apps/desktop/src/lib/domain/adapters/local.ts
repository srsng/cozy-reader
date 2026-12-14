import {
    BookService,
    CommentService,
    type Comment,
    type DatabaseResult
} from '@cozy-reader/database';
import { v7 as uuidv7 } from 'uuid';
import type {
    AnnotationOp,
    AnnotationPort,
    AnnotationSnapshot,
    Book,
    BookId,
    BookPatch,
    BookQuery,
    DeviceId,
    FileSource,
    BookImportMeta,
    LibraryPort,
    Locator,
    ProgressPort,
    ProgressState,
    ReadingProgress,
    SearchHit,
    SearchPort,
    SearchQuery,
    SettingsPort,
    SettingsPatch,
    TaskPort,
    TaskRecord,
    TaskSnapshot,
    TaskSpec
} from '../ports';
import { domainEvents } from '../events/bus';

function unwrap<T>(result: DatabaseResult<T>, action: string): T {
    if (!result.success) {
        throw new Error(`${action} failed: ${result.error}`);
    }
    return result.data as T;
}

async function resolveBookRow(id: BookId): Promise<Book> {
    const book = unwrap(await BookService.getByUuid(id), `Get book ${id}`);
    if (!book) throw new Error(`Book not found: ${id}`);
    return book;
}

/**
 * 本地 LibraryPort：包裹既有 BookService。
 * 文件解析/元数据提取仍走 foliate（BookImportService），此处只管库记录。
 */
export class LocalLibraryPort implements LibraryPort {
    async importBook(source: FileSource, meta?: BookImportMeta): Promise<BookId> {
        if (source.kind !== 'local-path') {
            throw new Error('Local adapter only supports local-path import');
        }
        const book = unwrap(await BookService.addBookByFsPath(source.path), 'Import book');
        if (meta?.title) {
            unwrap(await BookService.update(book.id, { title: meta.title }), 'Update book title');
        }
        domainEvents.publish({ type: 'book_imported', bookId: book.uuid });
        return book.uuid;
    }

    async listBooks(query?: BookQuery): Promise<Book[]> {
        return unwrap(await BookService.list(query), 'List books');
    }

    async getBook(id: BookId): Promise<Book | null> {
        return unwrap(await BookService.getByUuid(id), `Get book ${id}`);
    }

    async getBookByPath(path: string): Promise<Book | null> {
        return unwrap(await BookService.getByPath(path), `Get book by path ${path}`);
    }

    async updateBook(id: BookId, patch: BookPatch): Promise<void> {
        const book = await resolveBookRow(id);
        unwrap(await BookService.update(book.id, patch), `Update book ${id}`);
    }

    async removeBook(id: BookId): Promise<void> {
        const book = await resolveBookRow(id);
        unwrap(await BookService.softDelete(book.id), `Remove book ${id}`);
        domainEvents.publish({ type: 'book_removed', bookId: id });
    }

    async uploadBookFile(_id: BookId, _file: File): Promise<void> {
        throw new Error('Book file upload requires a server; not available on this host');
    }

    async resolveFile(id: BookId): Promise<FileSource> {
        const book = await resolveBookRow(id);
        return { kind: 'local-path', path: book.path };
    }
}

/**
 * 本地 ProgressPort：唯一真相 books.currentProgress。
 * commitProgress 落盘 + 发 progress_changed 事件。
 */
export class LocalProgressPort implements ProgressPort {
    async getProgress(id: BookId): Promise<ProgressState> {
        const book = await resolveBookRow(id);
        const progress = book.currentProgress ?? {};
        return {
            locator: progress.locator ?? null,
            progress,
            lastReadAt: book.lastReadAt ?? null
        };
    }

    async commitProgress(
        id: BookId,
        locator: Locator,
        _device: DeviceId,
        progress?: ReadingProgress
    ): Promise<void> {
        const book = await resolveBookRow(id);
        const now = Math.floor(Date.now() / 1000);
        unwrap(
            await BookService.update(book.id, {
                currentProgress: { ...(progress ?? book.currentProgress), locator },
                lastReadAt: now
            }),
            `Commit progress ${id}`
        );
        domainEvents.publish({ type: 'progress_changed', bookId: id, locator });
    }
}

/**
 * 本地 AnnotationPort：唯一真相 comments 表。
 * applyOp 返回全量快照（全量替换语义），并发 annotations_changed 事件。
 */
export class LocalAnnotationPort implements AnnotationPort {
    async snapshot(id: BookId): Promise<AnnotationSnapshot> {
        const book = await resolveBookRow(id);
        const comments = unwrap(
            await CommentService.listByBookId(book.id),
            `List annotations ${id}`
        );
        const snap = await domainEvents.snapshot({ kind: 'annotations', id });
        return { seq: snap.seq, annotations: comments };
    }

    async applyOp(id: BookId, op: AnnotationOp): Promise<AnnotationSnapshot> {
        const book = await resolveBookRow(id);

        if (op.op === 'add') {
            unwrap(
                await CommentService.create({
                    uuid: op.uuid,
                    bookId: book.id,
                    commentType: op.commentType,
                    positionInfo: { locator: op.locator },
                    selectedText: op.selectedText ?? null,
                    content: op.content ?? '',
                    color: op.color ?? null
                }),
                `Add annotation ${op.uuid}`
            );
        } else {
            const existing = unwrap(
                await CommentService.list({ bookId: book.id, uuid: op.uuid }),
                `Find annotation ${op.uuid}`
            );
            const row = existing[0];
            if (!row) throw new Error(`Annotation not found: ${op.uuid}`);

            if (op.op === 'delete') {
                unwrap(await CommentService.softDelete(row.id), `Delete annotation ${op.uuid}`);
            } else {
                const patch: Record<string, unknown> = {};
                if (op.patch.content !== undefined) patch.content = op.patch.content;
                if (op.patch.commentType !== undefined) patch.commentType = op.patch.commentType;
                if (op.patch.locator !== undefined)
                    patch.positionInfo = { locator: op.patch.locator };
                if (op.patch.selectedText !== undefined) patch.selectedText = op.patch.selectedText;
                if (op.patch.color !== undefined) patch.color = op.patch.color;
                unwrap(await CommentService.update(row.id, patch), `Update annotation ${op.uuid}`);
            }
        }

        const comments = unwrap(
            await CommentService.listByBookId(book.id),
            `List annotations ${id}`
        );
        const event = domainEvents.publish({
            type: 'annotations_changed',
            bookId: id,
            annotations: comments
        });
        return { seq: event.seq, annotations: comments };
    }
}

/**
 * 本地 SearchPort：FTS5 未建（阶段 2），先返回空。
 * 书内搜索留在 foliate，不在此端口。
 */
export class LocalSearchPort implements SearchPort {
    async searchLibrary(_query: SearchQuery): Promise<SearchHit[]> {
        return [];
    }
}

/**
 * 本地 SettingsPort：每书设置意图存 books.readerSettings。
 */
export class LocalSettingsPort implements SettingsPort {
    async getBookSettings(id: BookId): Promise<SettingsPatch> {
        const book = await resolveBookRow(id);
        return (book.readerSettings as SettingsPatch) ?? {};
    }

    async setBookSettings(id: BookId, patch: SettingsPatch): Promise<void> {
        const book = await resolveBookRow(id);
        unwrap(
            await BookService.update(book.id, {
                readerSettings: { ...(book.readerSettings as SettingsPatch), ...patch }
            }),
            `Set book settings ${id}`
        );
    }
}

/**
 * 本地过渡适配器的任务端口：TS 侧无任务表，明确不支持而非假装成功。
 * 任务能力由 Rust 核心提供（CoreTaskPort / RemoteTaskPort）。
 */
export class LocalTaskPort implements TaskPort {
    async submit(_task: TaskSpec): Promise<string> {
        throw new Error('Task queue requires the Rust core; not available in the TS fallback');
    }

    async snapshot(): Promise<TaskSnapshot> {
        return { tasks: [] };
    }

    async pending(): Promise<TaskRecord[]> {
        return [];
    }
}

/** 每安装一个的设备身份（本地持久化；无 localStorage 环境退化为内存态） */
let memoryDeviceId: DeviceId | null = null;

export function getDeviceId(): DeviceId {
    const KEY = 'cozy-reader.device-id';
    if (typeof localStorage === 'undefined') {
        memoryDeviceId ??= uuidv7();
        return memoryDeviceId;
    }
    let id = localStorage.getItem(KEY);
    if (!id) {
        id = uuidv7();
        localStorage.setItem(KEY, id);
    }
    return id;
}

export function createLocalPorts() {
    return {
        library: new LocalLibraryPort(),
        progress: new LocalProgressPort(),
        annotations: new LocalAnnotationPort(),
        search: new LocalSearchPort(),
        settings: new LocalSettingsPort(),
        tasks: new LocalTaskPort(),
        events: domainEvents
    };
}
