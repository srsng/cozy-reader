import { BookService } from '@cozy-reader/database';
import { verifyProgressSnapshot } from './progressContract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book, Comment, DatabaseResult } from '@cozy-reader/database';

const mocks = vi.hoisted(() => ({
    books: [] as Book[],
    comments: [] as Comment[],
    nextBookId: 1,
    nextCommentId: 1
}));

function ok<T>(data: T): DatabaseResult<T> {
    return { success: true, data };
}

vi.mock('@cozy-reader/database', () => {
    const findBook = (id: number) => mocks.books.find((b) => b.id === id && !b.deletedAt);
    const BookService = {
        getByUuid: vi.fn(async (uuid: string) =>
            ok(mocks.books.find((b) => b.uuid === uuid && !b.deletedAt) ?? null)
        ),
        getByPath: vi.fn(async (path: string) =>
            ok(mocks.books.find((b) => b.path === path && !b.deletedAt) ?? null)
        ),
        getById: vi.fn(async (id: number) => ok(findBook(id) ?? null)),
        list: vi.fn(async () => ok(mocks.books.filter((b) => !b.deletedAt))),
        addBookByFsPath: vi.fn(async (path: string) => {
            const book = makeBook(mocks.nextBookId++, path);
            mocks.books.push(book);
            return ok(book);
        }),
        update: vi.fn(async (id: number, patch: Record<string, unknown>) => {
            const book = findBook(id);
            if (!book) return { success: false, error: 'not found' };
            Object.assign(book, patch);
            return ok(book);
        }),
        softDelete: vi.fn(async (id: number) => {
            const book = findBook(id);
            if (book) book.deletedAt = Date.now();
            return ok(undefined);
        })
    };
    const CommentService = {
        listByBookId: vi.fn(async (bookId: number) =>
            ok(mocks.comments.filter((c) => c.bookId === bookId && !c.deletedAt))
        ),
        list: vi.fn(async (opts: { bookId?: number; uuid?: string }) =>
            ok(
                mocks.comments.filter(
                    (c) =>
                        !c.deletedAt &&
                        (opts.bookId === undefined || c.bookId === opts.bookId) &&
                        (opts.uuid === undefined || c.uuid === opts.uuid)
                )
            )
        ),
        create: vi.fn(async (input: Record<string, unknown>) => {
            const comment = {
                id: mocks.nextCommentId++,
                uuid: '',
                bookId: 0,
                commentType: 'note',
                positionInfo: null,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                deletedAt: null,
                tags: [],
                isPrivate: true,
                externalId: null,
                ownerId: 'local',
                color: null,
                selectedText: null,
                content: '',
                ...input
            } as unknown as Comment;
            mocks.comments.push(comment);
            return ok(comment);
        }),
        update: vi.fn(async (id: number, patch: Record<string, unknown>) => {
            const comment = mocks.comments.find((c) => c.id === id);
            if (!comment) return { success: false, error: 'not found' };
            Object.assign(comment, patch);
            return ok(comment);
        }),
        softDelete: vi.fn(async (id: number) => {
            const comment = mocks.comments.find((c) => c.id === id);
            if (comment) comment.deletedAt = Date.now();
            return ok(undefined);
        })
    };
    return { BookService, CommentService };
});

function makeBook(id: number, path: string): Book {
    return {
        id,
        uuid: `book-uuid-${id}`,
        path,
        title: `Book ${id}`,
        author: null,
        format: 'epub',
        cover: null,
        storageType: 'filesystem',
        ownerId: 'local',
        uploadPolicy: 'local',
        contentHash: null,
        addedAt: 1,
        lastReadAt: null,
        currentProgress: {},
        readerSettings: {},
        totalCharacters: 0,
        readCharacters: 0,
        readingTime: 0,
        fileSize: 0,
        status: 'not_started',
        tags: [],
        rating: null,
        notes: null,
        createdAt: 1,
        updatedAt: 1,
        deletedAt: null
    } as Book;
}

import { createLocalPorts, getDeviceId } from './adapters/local';
import { DomainEventBus, domainEvents } from './events/bus';
import type { DomainPorts } from './ports';

/**
 * 端口契约测试套件：只依赖端口接口。
 * 阶段 1 对本地适配器跑；阶段 2/3 Rust/远程适配器接入同一套件。
 */
function runContractSuite(name: string, createPorts: () => DomainPorts) {
    describe(`端口契约：${name}`, () => {
        let ports: DomainPorts;

        beforeEach(() => {
            mocks.books = [];
            mocks.comments = [];
            mocks.nextBookId = 1;
            mocks.nextCommentId = 1;
            ports = createPorts();
        });

        it('importBook 返回 uuid，getBook 可回查', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            expect(id).toBe('book-uuid-1');
            const book = await ports.library.getBook(id);
            expect(book?.path).toBe('/a.epub');
        });

        it('listBooks 不含软删除墓碑', async () => {
            const id1 = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            await ports.library.importBook({ kind: 'local-path', path: '/b.epub' });
            await ports.library.removeBook(id1);
            const books = await ports.library.listBooks();
            expect(books.map((b) => b.uuid)).toEqual(['book-uuid-2']);
        });

        it('removeBook 后 getBook 返回 null（墓碑）', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            await ports.library.removeBook(id);
            expect(await ports.library.getBook(id)).toBeNull();
        });

        it('resolveFile 返回 local-path', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            expect(await ports.library.resolveFile(id)).toEqual({
                kind: 'local-path',
                path: '/a.epub'
            });
        });

        it('getBookByPath 按路径回查，软删除后返回 null', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            expect((await ports.library.getBookByPath('/a.epub'))?.uuid).toBe(id);
            await ports.library.removeBook(id);
            expect(await ports.library.getBookByPath('/a.epub')).toBeNull();
        });

        it('完整快照替换展示字段，旧调用保留展示字段', () => verifyProgressSnapshot(ports));

        it('进度写入失败时不发布事件且不改变原进度', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/failed.epub' });
            const before = await ports.progress.getProgress(id);
            const publish = vi.spyOn(domainEvents, 'publish');
            try {
                vi.mocked(BookService.update).mockResolvedValueOnce({
                    success: false,
                    error: 'disk full'
                });
                const locator = { kind: 'epub-cfi' as const, cfi: 'epubcfi(/6/4!/2)' };
                await expect(
                    ports.progress.commitProgress(id, locator, 'dev', { currentPage: 2 })
                ).rejects.toThrow('disk full');
                expect(publish).not.toHaveBeenCalled();
                expect(await ports.progress.getProgress(id)).toEqual(before);
            } finally {
                publish.mockRestore();
            }
        });

        it('commitProgress 落盘 locator 并可回读（往返）', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            const locator = { kind: 'epub-cfi' as const, cfi: 'epubcfi(/6/4!/2)' };
            await ports.progress.commitProgress(id, locator, getDeviceId());
            const state = await ports.progress.getProgress(id);
            expect(state.locator).toEqual(locator);
            expect(state.lastReadAt).toBeGreaterThan(0);
        });

        it('批注 add/update/delete 全量替换语义', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            const locator = { kind: 'epub-cfi' as const, cfi: 'epubcfi(/6/4)' };

            const s1 = await ports.annotations.applyOp(id, {
                op: 'add',
                uuid: 'ann-1',
                commentType: 'highlight',
                locator,
                selectedText: 'text'
            });
            expect(s1.annotations).toHaveLength(1);
            expect(s1.annotations[0].uuid).toBe('ann-1');

            const s2 = await ports.annotations.applyOp(id, {
                op: 'update',
                uuid: 'ann-1',
                patch: { content: 'note' }
            });
            expect(s2.annotations).toHaveLength(1);
            expect(s2.annotations[0].content).toBe('note');
            expect(s2.seq).toBeGreaterThan(s1.seq);

            const s3 = await ports.annotations.applyOp(id, { op: 'delete', uuid: 'ann-1' });
            expect(s3.annotations).toHaveLength(0);
            expect(s3.seq).toBeGreaterThan(s2.seq);
        });

        it('snapshot 返回当前全量批注', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            await ports.annotations.applyOp(id, {
                op: 'add',
                uuid: 'ann-1',
                commentType: 'note',
                locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' },
                content: 'x'
            });
            const snap = await ports.annotations.snapshot(id);
            expect(snap.annotations.map((a) => a.uuid)).toEqual(['ann-1']);
        });

        it('事件 seq 单调递增', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            const s1 = await ports.annotations.applyOp(id, {
                op: 'add',
                uuid: 'a1',
                commentType: 'note',
                locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' }
            });
            const s2 = await ports.annotations.applyOp(id, {
                op: 'add',
                uuid: 'a2',
                commentType: 'note',
                locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' }
            });
            expect(s2.seq).toBeGreaterThan(s1.seq);
        });

        it('每书设置读写往返', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            await ports.settings.setBookSettings(id, { fontSize: 18 });
            expect(await ports.settings.getBookSettings(id)).toEqual({ fontSize: 18 });
            await ports.settings.setBookSettings(id, { theme: 'dark' });
            expect(await ports.settings.getBookSettings(id)).toEqual({
                fontSize: 18,
                theme: 'dark'
            });
        });

        it('补丁三态：缺省不改、显式 null 清空、有值设置', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            await ports.library.updateBook(id, { author: 'Author' });
            expect((await ports.library.getBook(id))?.author).toBe('Author');

            // 缺省 author：不改
            await ports.library.updateBook(id, { title: 'New' });
            const kept = await ports.library.getBook(id);
            expect(kept?.title).toBe('New');
            expect(kept?.author).toBe('Author');

            // 显式 null：清空
            await ports.library.updateBook(id, { author: null });
            expect((await ports.library.getBook(id))?.author).toBeNull();
        });

        it('批注补丁显式 null 清空 selectedText', async () => {
            const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
            const locator = { kind: 'epub-cfi' as const, cfi: 'epubcfi(/6/4)' };
            await ports.annotations.applyOp(id, {
                op: 'add',
                uuid: 'a1',
                commentType: 'highlight',
                locator,
                selectedText: 'text'
            });
            const snap = await ports.annotations.applyOp(id, {
                op: 'update',
                uuid: 'a1',
                patch: { selectedText: null }
            });
            expect(snap.annotations[0].selectedText).toBeNull();
            expect(snap.annotations[0].commentType).toBe('highlight');
        });

        it('不存在的书抛错（detailed error）', async () => {
            await expect(ports.library.getBook('missing')).resolves.toBeNull();
            await expect(
                ports.progress.commitProgress(
                    'missing',
                    { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' },
                    'dev'
                )
            ).rejects.toThrow(/not found/i);
        });
    });
}

runContractSuite('本地适配器', () => createLocalPorts());

describe('DomainEventBus snapshot-then-events', () => {
    it('晚订阅不丢状态：先 snapshot 后 subscribe(fromSeq)', async () => {
        const bus = new DomainEventBus();
        const agg = { kind: 'annotations' as const, id: 'b1' };
        bus.publish({ type: 'annotations_changed', bookId: 'b1', annotations: [] });
        const snap = await bus.snapshot(agg);
        expect(snap.seq).toBe(1);

        const received: number[] = [];
        const iter = bus.subscribe(agg, snap.seq)[Symbol.asyncIterator]();
        const next = iter.next();
        bus.publish({ type: 'annotations_changed', bookId: 'b1', annotations: [] });
        const result = await next;
        received.push(result.value!.seq);
        expect(received).toEqual([2]);
        await iter.return?.();
    });

    it('subscribe(fromSeq=0) 回放历史事件', async () => {
        const bus = new DomainEventBus();
        const agg = { kind: 'annotations' as const, id: 'b1' };
        bus.publish({ type: 'annotations_changed', bookId: 'b1', annotations: [] });
        bus.publish({ type: 'annotations_changed', bookId: 'b1', annotations: [] });
        const iter = bus.subscribe(agg, 0)[Symbol.asyncIterator]();
        expect((await iter.next()).value!.seq).toBe(1);
        expect((await iter.next()).value!.seq).toBe(2);
        await iter.return?.();
    });
});
