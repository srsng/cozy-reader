import { invoke } from '$lib/backend/ipc';
import { domainEvents } from '../events/bus';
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
import type { Comment } from '../generated/Comment';
import type { CommentPatch } from '../generated/CommentPatch';

/**
 * Rust 核心适配器：经 Tauri command 调用 cozy-core。
 * 与本地 TS 适配器实现同一端口契约（contract.test.ts 同一套件）。
 * 事件仍由进程内 bus 发出；阶段 2 后期改由核心经 channel 推送。
 */
export class CoreLibraryPort implements LibraryPort {
    async importBook(source: FileSource, meta?: BookImportMeta): Promise<BookId> {
        if (source.kind !== 'local-path') {
            throw new Error('Core adapter only supports local-path import');
        }
        const name = source.path.split(/[\\/]/).pop() ?? 'book';
        const ext = name.split('.').pop()?.toLowerCase() ?? '';
        const uuid = await invoke<string>('core_import_book', {
            path: source.path,
            title: meta?.title ?? name,
            format: meta?.format ?? ext
        });
        domainEvents.publish({ type: 'book_imported', bookId: uuid });
        return uuid;
    }

    async listBooks(_query?: BookQuery): Promise<Book[]> {
        return invoke<Book[]>('core_list_books');
    }

    async getBook(id: BookId): Promise<Book | null> {
        return invoke<Book | null>('core_get_book', { uuid: id });
    }

    async getBookByPath(path: string): Promise<Book | null> {
        return invoke<Book | null>('core_get_book_by_path', { path });
    }

    async updateBook(id: BookId, patch: BookPatch): Promise<void> {
        await invoke<void>('core_update_book', { uuid: id, patch });
    }

    async removeBook(id: BookId): Promise<void> {
        await invoke<void>('core_remove_book', { uuid: id });
        domainEvents.publish({ type: 'book_removed', bookId: id });
    }

    async uploadBookFile(_id: BookId, _file: File): Promise<void> {
        throw new Error('Book file upload requires a server; not available on this host');
    }

    async resolveFile(id: BookId): Promise<FileSource> {
        const book = await this.getBook(id);
        if (!book) throw new Error(`Book not found: ${id}`);
        return { kind: 'local-path', path: book.path };
    }
}

export class CoreProgressPort implements ProgressPort {
    async getProgress(id: BookId): Promise<ProgressState> {
        return invoke<ProgressState>('core_get_progress', { uuid: id });
    }

    async commitProgress(
        id: BookId,
        locator: Locator,
        device: DeviceId,
        progress?: ReadingProgress
    ): Promise<void> {
        await invoke<void>('core_commit_progress', { uuid: id, locator, device, progress });
        domainEvents.publish({ type: 'progress_changed', bookId: id, locator });
    }
}

async function bookRowId(id: BookId): Promise<number> {
    const book = await invoke<Book | null>('core_get_book', { uuid: id });
    if (!book) throw new Error(`Book not found: ${id}`);
    return book.id;
}

export class CoreAnnotationPort implements AnnotationPort {
    async snapshot(id: BookId): Promise<AnnotationSnapshot> {
        return invoke<AnnotationSnapshot>('core_annotation_snapshot', {
            book_id: await bookRowId(id)
        });
    }

    async applyOp(id: BookId, op: AnnotationOp): Promise<AnnotationSnapshot> {
        const bookId = await bookRowId(id);

        if (op.op === 'add') {
            await invoke<Comment>('core_annotation_add', {
                book_id: bookId,
                uuid: op.uuid,
                comment_type: op.commentType,
                locator: op.locator,
                selected_text: op.selectedText ?? null,
                content: op.content ?? '',
                color: op.color ?? null
            });
        } else if (op.op === 'delete') {
            await invoke<void>('core_annotation_delete', { book_id: bookId, uuid: op.uuid });
        } else {
            // 三态：undefined 字段省略（不改），显式 null 才清空
            const patch: CommentPatch = {};
            if (op.patch.content !== undefined) patch.content = op.patch.content;
            if (op.patch.commentType !== undefined) patch.commentType = op.patch.commentType;
            if (op.patch.locator !== undefined) patch.locator = op.patch.locator;
            if (op.patch.selectedText !== undefined) patch.selectedText = op.patch.selectedText;
            if (op.patch.color !== undefined) patch.color = op.patch.color;
            await invoke<Comment>('core_annotation_update', {
                book_id: bookId,
                uuid: op.uuid,
                patch
            });
        }

        const snap = await invoke<AnnotationSnapshot>('core_annotation_snapshot', {
            book_id: bookId
        });
        const event = domainEvents.publish({
            type: 'annotations_changed',
            bookId: id,
            annotations: snap.annotations
        });
        return { seq: event.seq, annotations: snap.annotations };
    }
}

export class CoreSearchPort implements SearchPort {
    async searchLibrary(query: SearchQuery): Promise<SearchHit[]> {
        return invoke<SearchHit[]>('core_search_library', {
            query: query.query,
            limit: query.limit ?? 20
        });
    }
}

export class CoreSettingsPort implements SettingsPort {
    async getBookSettings(id: BookId): Promise<SettingsPatch> {
        const book = await invoke<Book | null>('core_get_book', { uuid: id });
        if (!book) throw new Error(`Book not found: ${id}`);
        return (book.readerSettings as SettingsPatch) ?? {};
    }

    async setBookSettings(id: BookId, patch: SettingsPatch): Promise<void> {
        const current = await this.getBookSettings(id);
        await invoke<void>('core_update_book', {
            uuid: id,
            patch: { readerSettings: { ...current, ...patch } }
        });
    }
}

/** 桌面任务端口：经 Tauri command 调用核心 tasks 表。 */
export class CoreTaskPort implements TaskPort {
    async submit(task: TaskSpec): Promise<string> {
        return invoke<string>('core_submit_task', {
            kind: task.kind,
            book_id: task.bookId ?? null
        });
    }

    async snapshot(): Promise<TaskSnapshot> {
        return invoke<TaskSnapshot>('core_task_snapshot');
    }

    async pending(): Promise<TaskRecord[]> {
        return invoke<TaskRecord[]>('core_pending_tasks');
    }
}

export function createCorePorts() {
    return {
        library: new CoreLibraryPort(),
        progress: new CoreProgressPort(),
        annotations: new CoreAnnotationPort(),
        search: new CoreSearchPort(),
        settings: new CoreSettingsPort(),
        tasks: new CoreTaskPort(),
        events: domainEvents
    };
}

/** 探测 Rust 核心是否可用（不可用时回退 TS 本地适配器）。 */
export async function isCoreAvailable(): Promise<boolean> {
    try {
        return await invoke<boolean>('core_available');
    } catch {
        return false;
    }
}
