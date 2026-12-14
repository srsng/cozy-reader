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

export interface RemoteConfig {
    /** 服务端基址，如 http://127.0.0.1:8787 */
    baseUrl: string;
    /** bearer token；loopback 无 token 部署可省略 */
    token?: string;
}

/**
 * 远程适配器：web 端与桌面连服务端共用。
 * 与本地/核心适配器实现同一端口契约（contract.test.ts 同一套件）。
 * 整文件 GET/PUT，无 Range（流式非需求）。
 */
export class RemoteClient {
    constructor(private config: RemoteConfig) {}

    url(path: string): string {
        return `${this.config.baseUrl.replace(/\/$/, '')}${path}`;
    }

    private headers(json: boolean): HeadersInit {
        const headers: Record<string, string> = {};
        if (json) headers['Content-Type'] = 'application/json';
        if (this.config.token) headers.Authorization = `Bearer ${this.config.token}`;
        return headers;
    }

    async request<T>(path: string, init?: RequestInit & { json?: boolean }): Promise<T> {
        const response = await fetch(this.url(path), {
            ...init,
            headers: { ...this.headers(init?.json ?? false), ...(init?.headers ?? {}) }
        });
        if (!response.ok) {
            let message = `${response.status} ${response.statusText}`;
            try {
                const body = (await response.json()) as { error?: string };
                if (body?.error) message = body.error;
            } catch {
                // 非 JSON 错误体，保留状态码描述
            }
            throw new Error(message);
        }
        if (response.status === 204) return undefined as T;
        const text = await response.text();
        return (text ? JSON.parse(text) : undefined) as T;
    }

    async get<T>(path: string): Promise<T> {
        return this.request<T>(path);
    }

    async post<T>(path: string, body: unknown): Promise<T> {
        return this.request<T>(path, {
            method: 'POST',
            json: true,
            body: JSON.stringify(body)
        });
    }

    async patch<T>(path: string, body: unknown): Promise<T> {
        return this.request<T>(path, {
            method: 'PATCH',
            json: true,
            body: JSON.stringify(body)
        });
    }

    async put<T>(path: string, body: unknown): Promise<T> {
        return this.request<T>(path, {
            method: 'PUT',
            json: true,
            body: JSON.stringify(body)
        });
    }

    async del<T>(path: string): Promise<T> {
        return this.request<T>(path, { method: 'DELETE' });
    }
}

export class RemoteLibraryPort implements LibraryPort {
    constructor(private client: RemoteClient) {}

    async importBook(source: FileSource, meta?: BookImportMeta): Promise<BookId> {
        if (source.kind !== 'local-path') {
            throw new Error('Remote adapter imports by server-side path only');
        }
        const name = source.path.split(/[\\/]/).pop() ?? 'book';
        const uuid = await this.client.post<string>('/api/books', {
            path: source.path,
            title: meta?.title ?? name,
            format: meta?.format ?? name.split('.').pop()?.toLowerCase() ?? ''
        });
        domainEvents.publish({ type: 'book_imported', bookId: uuid });
        return uuid;
    }

    async listBooks(_query?: BookQuery): Promise<Book[]> {
        return this.client.get<Book[]>('/api/books');
    }

    async getBook(id: BookId): Promise<Book | null> {
        return this.client.get<Book | null>(`/api/books/${encodeURIComponent(id)}`);
    }

    async getBookByPath(path: string): Promise<Book | null> {
        return this.client.get<Book | null>(`/api/books/by-path?path=${encodeURIComponent(path)}`);
    }

    async updateBook(id: BookId, patch: BookPatch): Promise<void> {
        await this.client.patch<void>(`/api/books/${encodeURIComponent(id)}`, patch);
    }

    async removeBook(id: BookId): Promise<void> {
        await this.client.del<void>(`/api/books/${encodeURIComponent(id)}`);
        domainEvents.publish({ type: 'book_removed', bookId: id });
    }

    async uploadBookFile(id: BookId, file: File): Promise<void> {
        // 上传前须置 cloud 策略（D12：本地优先，可选上云）
        await this.updateBook(id, { uploadPolicy: 'cloud' });
        await this.client.request<void>(`/api/books/${encodeURIComponent(id)}/file`, {
            method: 'PUT',
            body: await file.arrayBuffer()
        });
    }

    async resolveFile(id: BookId): Promise<FileSource> {
        // web 端整文件 GET（无流式）
        return { kind: 'url', url: this.client.url(`/api/books/${encodeURIComponent(id)}/file`) };
    }
}

export class RemoteProgressPort implements ProgressPort {
    constructor(private client: RemoteClient) {}

    async getProgress(id: BookId): Promise<ProgressState> {
        return this.client.get<ProgressState>(`/api/books/${encodeURIComponent(id)}/progress`);
    }

    async commitProgress(
        id: BookId,
        locator: Locator,
        device: DeviceId,
        progress?: ReadingProgress
    ): Promise<void> {
        await this.client.post<void>(`/api/books/${encodeURIComponent(id)}/progress`, {
            locator,
            device,
            progress
        });
        domainEvents.publish({ type: 'progress_changed', bookId: id, locator });
    }
}

export class RemoteAnnotationPort implements AnnotationPort {
    constructor(private client: RemoteClient) {}

    async snapshot(id: BookId): Promise<AnnotationSnapshot> {
        return this.client.get<AnnotationSnapshot>(
            `/api/books/${encodeURIComponent(id)}/annotations`
        );
    }

    async applyOp(id: BookId, op: AnnotationOp): Promise<AnnotationSnapshot> {
        const base = `/api/books/${encodeURIComponent(id)}/annotations`;

        if (op.op === 'add') {
            await this.client.post<Comment>(base, {
                uuid: op.uuid,
                commentType: op.commentType,
                locator: op.locator,
                selectedText: op.selectedText,
                content: op.content ?? '',
                color: op.color
            });
        } else if (op.op === 'delete') {
            await this.client.del<void>(`${base}/${encodeURIComponent(op.uuid)}`);
        } else {
            // 三态：undefined 省略（不改），显式 null 清空
            const patch: CommentPatch = {};
            if (op.patch.content !== undefined) patch.content = op.patch.content;
            if (op.patch.commentType !== undefined) patch.commentType = op.patch.commentType;
            if (op.patch.locator !== undefined) patch.locator = op.patch.locator;
            if (op.patch.selectedText !== undefined) patch.selectedText = op.patch.selectedText;
            if (op.patch.color !== undefined) patch.color = op.patch.color;
            await this.client.put<Comment>(`${base}/${encodeURIComponent(op.uuid)}`, patch);
        }

        const snap = await this.snapshot(id);
        const event = domainEvents.publish({
            type: 'annotations_changed',
            bookId: id,
            annotations: snap.annotations
        });
        return { seq: event.seq, annotations: snap.annotations };
    }
}

export class RemoteSearchPort implements SearchPort {
    constructor(private client: RemoteClient) {}

    async searchLibrary(query: SearchQuery): Promise<SearchHit[]> {
        const params = new URLSearchParams({
            query: query.query,
            limit: String(query.limit ?? 20)
        });
        return this.client.get<SearchHit[]>(`/api/search?${params}`);
    }
}

export class RemoteSettingsPort implements SettingsPort {
    constructor(private client: RemoteClient) {}

    async getBookSettings(id: BookId): Promise<SettingsPatch> {
        const book = await this.client.get<Book | null>(`/api/books/${encodeURIComponent(id)}`);
        if (!book) throw new Error(`Book not found: ${id}`);
        return (book.readerSettings as SettingsPatch) ?? {};
    }

    async setBookSettings(id: BookId, patch: SettingsPatch): Promise<void> {
        const current = await this.getBookSettings(id);
        await this.client.patch<void>(`/api/books/${encodeURIComponent(id)}`, {
            readerSettings: { ...current, ...patch }
        });
    }
}

export class RemoteTaskPort implements TaskPort {
    constructor(private client: RemoteClient) {}

    async submit(task: TaskSpec): Promise<string> {
        return this.client.post<string>('/api/tasks', {
            kind: task.kind,
            bookId: task.bookId ?? null
        });
    }

    async snapshot(): Promise<TaskSnapshot> {
        return this.client.get<TaskSnapshot>('/api/tasks');
    }

    async pending(): Promise<TaskRecord[]> {
        return this.client.get<TaskRecord[]>('/api/tasks/pending');
    }
}

export function createRemotePorts(config: RemoteConfig) {
    const client = new RemoteClient(config);
    return {
        library: new RemoteLibraryPort(client),
        progress: new RemoteProgressPort(client),
        annotations: new RemoteAnnotationPort(client),
        search: new RemoteSearchPort(client),
        settings: new RemoteSettingsPort(client),
        tasks: new RemoteTaskPort(client),
        events: domainEvents
    };
}
