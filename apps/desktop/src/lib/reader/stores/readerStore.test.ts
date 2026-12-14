import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { debounce } from '../utils/debounce';
import type { Book } from '@cozy-reader/database';
import type { BookConfig, PageInfo, TimeInfo, TOCItem } from '../types';
import type { ReaderSettings } from '../settings';

const mocks = vi.hoisted(() => ({
    updateBook: vi.fn(),
    commitProgress: vi.fn(),
    getProgress: vi.fn(),
    getBookSettings: vi.fn(),
    setBookSettings: vi.fn(),
    resolveFile: vi.fn(),
    loadTextSource: vi.fn(),
    loadBookSource: vi.fn()
}));

vi.mock('$lib/domain', () => ({
    getPorts: () => ({
        library: { updateBook: mocks.updateBook, resolveFile: mocks.resolveFile },
        progress: { commitProgress: mocks.commitProgress, getProgress: mocks.getProgress },
        settings: { getBookSettings: mocks.getBookSettings, setBookSettings: mocks.setBookSettings }
    }),
    getDeviceId: () => 'test-device'
}));

vi.mock('../services/DocumentService', () => ({
    DocumentService: vi.fn(function DocumentService() {
        return {
            loadTextSource: mocks.loadTextSource,
            loadBookSource: mocks.loadBookSource
        };
    })
}));

type ReaderStoreModule = typeof import('./readerStore');
type BookDataStoreModule = typeof import('./bookDataStore');
type PersistenceModule = typeof import('$lib/utils/persistence');
type ReaderSettingsModule = typeof import('../settings');

type TestModules = {
    readerStore: ReaderStoreModule['readerStore'];
    bookDataStore: BookDataStoreModule['bookDataStore'];
    createPendingPersistenceManager: PersistenceModule['createPendingPersistenceManager'];
    DEFAULT_READER_SETTINGS: ReaderSettingsModule['DEFAULT_READER_SETTINGS'];
};

function createBook(id: number): Book {
    return {
        id,
        uuid: `00000000-0000-7000-8000-${String(id).padStart(12, '0')}`,
        path: `D:/books/book-${id}.epub`,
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

function createConfig(overrides: Partial<BookConfig> = {}): BookConfig {
    return {
        updatedAt: 1,
        ...overrides
    };
}

function createPageInfo(current: number, total: number): PageInfo {
    return {
        current,
        next: current + 1,
        total
    };
}

function createTimeInfo(): TimeInfo {
    return {
        section: 1,
        total: 10
    };
}

function createTocItem(id: number): TOCItem {
    return {
        id,
        href: `chapter-${id}.xhtml`,
        label: `Chapter ${id}`
    };
}

async function loadTestModules(): Promise<TestModules> {
    const [{ readerStore }, { bookDataStore }, { createPendingPersistenceManager }, settings] =
        await Promise.all([
            import('./readerStore'),
            import('./bookDataStore'),
            import('$lib/utils/persistence'),
            import('../settings')
        ]);

    return {
        readerStore,
        bookDataStore,
        createPendingPersistenceManager,
        DEFAULT_READER_SETTINGS: settings.DEFAULT_READER_SETTINGS
    };
}

async function initBook(
    readerStore: TestModules['readerStore'],
    id: number,
    settings: ReaderSettings,
    config: BookConfig = createConfig()
): Promise<string> {
    const book = createBook(id);
    const key = `${book.uuid}:0`;
    await readerStore.initViewState(book, key, {
        renderer: 'foliate',
        globalReaderSettings: settings,
        bookConfig: config
    });
    return key;
}

describe('readerStore pending persistence sources', () => {
    const now = new Date('2026-07-02T10:00:00Z');

    beforeEach(() => {
        vi.resetModules();
        vi.useFakeTimers();
        vi.setSystemTime(now);
        mocks.updateBook.mockReset();
        mocks.updateBook.mockResolvedValue(undefined);
        mocks.commitProgress.mockReset();
        mocks.commitProgress.mockResolvedValue(undefined);
        mocks.getProgress.mockReset();
        mocks.getProgress.mockResolvedValue({ locator: null, progress: {}, lastReadAt: null });
        mocks.getBookSettings.mockReset();
        mocks.getBookSettings.mockResolvedValue({});
        mocks.setBookSettings.mockReset();
        mocks.setBookSettings.mockResolvedValue(undefined);
        mocks.resolveFile.mockReset();
        mocks.resolveFile.mockImplementation(async (uuid: string) => ({
            kind: 'local-path',
            path: `D:/books/${uuid}.epub`
        }));
        mocks.loadBookSource.mockReset();
        mocks.loadBookSource.mockResolvedValue({
            metadata: { title: 'Book', author: 'Author', language: 'en' },
            dir: '',
            toc: []
        });
        mocks.loadTextSource.mockReset();
        mocks.loadTextSource.mockResolvedValue('第一章');
    });

    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('同书的两个会话独立释放文档，副视图不提交进度', async () => {
        const { readerStore, createPendingPersistenceManager, DEFAULT_READER_SETTINGS } =
            await loadTestModules();
        const first = { destroy: vi.fn(), rendition: { layout: 'pre-paginated' } };
        const second = { destroy: vi.fn() };
        mocks.loadBookSource.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
        const primary = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        const book = createBook(1);
        const extra = book.uuid + ':1';
        await readerStore.initViewState(book, extra, {
            renderer: 'foliate',
            isPrimary: false,
            globalReaderSettings: DEFAULT_READER_SETTINGS
        });
        const manager = createPendingPersistenceManager();
        readerStore.registerPendingSources(manager);
        readerStore.setProgress(
            extra,
            'secondary',
            null,
            createPageInfo(1, 1),
            createPageInfo(1, 1),
            createTimeInfo()
        );
        expect(manager.hasPending()).toBe(false);
        expect(readerStore.getProgress(extra)?.location).toBe('secondary');
        expect(readerStore.getViewState(primary)?.capabilities).toEqual({
            fixedLayout: true,
            continuousScroll: false
        });
        expect(readerStore.getViewState(extra)?.capabilities).toEqual({
            fixedLayout: false,
            continuousScroll: true
        });
        readerStore.setHoveredBookKey(primary);
        readerStore.clearViewState(primary);
        readerStore.clearViewState(primary);
        expect(first.destroy).toHaveBeenCalledTimes(1);
        expect(second.destroy).not.toHaveBeenCalled();
        expect(readerStore.getBookKeys()).toEqual([extra]);
        expect(readerStore.getHoveredBookKey()).toBeNull();
        expect(readerStore.getViewState(extra)?.bookDoc).toBe(second);
        readerStore.clearViewState(extra);
        expect(second.destroy).toHaveBeenCalledTimes(1);
    });

    it('同 key 重开后，迟到的旧文档只能释放，不能覆盖新会话', async () => {
        const { readerStore, DEFAULT_READER_SETTINGS } = await loadTestModules();
        const stale = { destroy: vi.fn() };
        const current = { destroy: vi.fn() };
        let finish!: (value: typeof stale) => void;
        let started!: () => void;
        const loading = new Promise<void>((resolve) => {
            started = resolve;
        });
        mocks.loadBookSource
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finish = resolve;
                        started();
                    })
            )
            .mockResolvedValueOnce(current);
        const old = initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        await loading;
        const key = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        finish(stale);
        await old;
        expect(stale.destroy).toHaveBeenCalledTimes(1);
        expect(readerStore.getViewState(key)?.bookDoc).toBe(current);
        expect(readerStore.getBookKeys()).toEqual([key]);
        readerStore.clearViewState(key);
        expect(current.destroy).toHaveBeenCalledTimes(1);
    });

    it('重试期间关闭会话会取消定时器，不会重新打开书籍', async () => {
        const { readerStore, DEFAULT_READER_SETTINGS } = await loadTestModules();
        mocks.loadBookSource.mockRejectedValueOnce(new Error('network'));
        const opening = initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        await vi.advanceTimersByTimeAsync(0);
        const key = createBook(1).uuid + ':0';
        expect(mocks.loadBookSource).toHaveBeenCalledTimes(1);
        readerStore.clearViewState(key);
        await opening;
        expect(vi.getTimerCount()).toBe(0);
        expect(readerStore.getViewState(key)).toBeNull();
        expect(readerStore.getBookKeys()).toEqual([]);
    });

    it('文本视图在防抖落盘前重开时从最新快照恢复，不保留 DOM Range', async () => {
        const { readerStore, DEFAULT_READER_SETTINGS, createPendingPersistenceManager } =
            await loadTestModules();
        const book = createBook(1);
        const key = book.uuid + ':0';
        const locator = { kind: 'text-offset' as const, chapter: 'main', offset: 81 };
        const open = () =>
            readerStore.initViewState(book, key, {
                renderer: 'text',
                globalReaderSettings: DEFAULT_READER_SETTINGS
            });
        await open();
        const manager = createPendingPersistenceManager();
        readerStore.registerPendingSources(manager);
        readerStore.setProgress(
            key,
            '',
            null,
            createPageInfo(1, 1),
            createPageInfo(25, 100),
            createTimeInfo(),
            {} as Range,
            locator
        );
        readerStore.clearViewState(key);
        await open();
        const restored = readerStore.getProgress(key);
        expect(readerStore.getViewState(key)?.textContent).toBe('第一章');
        expect(readerStore.getViewState(key)?.capabilities?.continuousScroll).toBe(true);
        expect(restored?.locator).toEqual(locator);
        expect(restored?.range).toBeUndefined();
        expect(restored?.pageinfo.current).toBe(25);
        expect(mocks.getProgress).toHaveBeenCalledTimes(1);
        expect(mocks.loadBookSource).not.toHaveBeenCalled();
        await manager.flushAll('app-close');
        expect(mocks.commitProgress).toHaveBeenCalledWith(
            book.uuid,
            locator,
            'test-device',
            expect.objectContaining({ locator, percentage: 25 })
        );
        expect(mocks.commitProgress.mock.calls[0][3]).not.toHaveProperty('range');
    });

    it('关闭窗口时先收集组件防抖中的最后一次翻页，再提交快照', async () => {
        const { readerStore, DEFAULT_READER_SETTINGS, createPendingPersistenceManager } =
            await loadTestModules();
        const book = createBook(1);
        const key = book.uuid + ':0';
        const manager = createPendingPersistenceManager();
        readerStore.registerPendingSources(manager);
        const input = debounce((location: string) => {
            readerStore.setProgress(
                key,
                location,
                null,
                createPageInfo(1, 1),
                createPageInfo(2, 3),
                createTimeInfo()
            );
        }, 150);
        await readerStore.initViewState(book, key, {
            renderer: 'foliate',
            globalReaderSettings: DEFAULT_READER_SETTINGS,
            progressInput: input
        });
        input('first');
        input('last');
        expect(manager.hasPending()).toBe(true);
        await manager.flushAll('app-close');
        expect(manager.hasPending()).toBe(false);
        expect(mocks.commitProgress.mock.calls[0][1]).toEqual({ kind: 'epub-cfi', cfi: 'last' });
        readerStore.clearViewState(key);
        await vi.runAllTimersAsync();
        expect(mocks.commitProgress).toHaveBeenCalledTimes(1);
    });

    it('flushes only the latest reading progress snapshot before app close', async () => {
        const { readerStore, createPendingPersistenceManager, DEFAULT_READER_SETTINGS } =
            await loadTestModules();
        const key = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        const manager = createPendingPersistenceManager();

        readerStore.registerPendingSources(manager);

        readerStore.setProgress(
            key,
            'old-location',
            createTocItem(1),
            createPageInfo(1, 3),
            createPageInfo(1, 10),
            createTimeInfo()
        );
        readerStore.setProgress(
            key,
            'latest-location',
            createTocItem(2),
            createPageInfo(2, 3),
            createPageInfo(2, 10),
            createTimeInfo()
        );

        await manager.flushAll('app-close');

        const bookUuid = createBook(1).uuid;
        const locator = { kind: 'epub-cfi', cfi: 'latest-location' };
        expect(mocks.updateBook).not.toHaveBeenCalled();
        expect(mocks.commitProgress).toHaveBeenCalledTimes(1);
        expect(mocks.commitProgress).toHaveBeenCalledWith(
            bookUuid,
            locator,
            'test-device',
            expect.objectContaining({ locator, currentPage: 2, totalPages: 10, percentage: 20 })
        );
    });

    it('does not let book config persistence overwrite full reading progress', async () => {
        const { readerStore, createPendingPersistenceManager, DEFAULT_READER_SETTINGS } =
            await loadTestModules();
        const key = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        const manager = createPendingPersistenceManager();

        readerStore.registerPendingSources(manager);

        readerStore.setProgress(
            key,
            'latest-location',
            createTocItem(2),
            createPageInfo(2, 3),
            createPageInfo(2, 10),
            createTimeInfo()
        );

        await readerStore.saveBookReaderSetting(key, 'theme', 'dark', DEFAULT_READER_SETTINGS);
        await manager.flushAll('app-close');

        expect(mocks.setBookSettings).toHaveBeenCalledWith(createBook(1).uuid, { theme: 'dark' });
        expect(mocks.updateBook).not.toHaveBeenCalled();
        expect(mocks.commitProgress).toHaveBeenCalledTimes(1);
    });

    it('flushes pending book config snapshots for different books independently', async () => {
        const { readerStore, createPendingPersistenceManager, DEFAULT_READER_SETTINGS } =
            await loadTestModules();
        const firstKey = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        const secondKey = await initBook(readerStore, 2, DEFAULT_READER_SETTINGS);
        const manager = createPendingPersistenceManager();

        readerStore.registerPendingSources(manager);

        await readerStore.saveBookReaderSetting(firstKey, 'theme', 'dark', DEFAULT_READER_SETTINGS);
        await readerStore.saveBookReaderSetting(
            secondKey,
            'theme',
            'sepia',
            DEFAULT_READER_SETTINGS
        );

        await manager.flushAll('app-close');

        const readerSettingsCalls = mocks.setBookSettings.mock.calls.map(([id, patch]) => [
            id,
            patch
        ]);

        expect(readerSettingsCalls).toEqual(
            expect.arrayContaining([
                [createBook(1).uuid, { theme: 'dark' }],
                [createBook(2).uuid, { theme: 'sepia' }]
            ])
        );
    });

    it('keeps failed book config saves pending so they can be retried', async () => {
        const { readerStore, createPendingPersistenceManager, DEFAULT_READER_SETTINGS } =
            await loadTestModules();
        const key = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        const manager = createPendingPersistenceManager();
        const saveError = new Error('save failed');

        readerStore.registerPendingSources(manager);
        mocks.setBookSettings.mockRejectedValueOnce(saveError);

        await readerStore.saveBookReaderSetting(key, 'theme', 'dark', DEFAULT_READER_SETTINGS);

        await expect(manager.flushAll('manual')).rejects.toMatchObject({
            report: {
                failed: [
                    {
                        id: 'reader.bookConfig',
                        error: saveError
                    }
                ]
            }
        });
        expect(manager.hasPending()).toBe(true);

        await manager.flushAll('manual');

        expect(manager.hasPending()).toBe(false);
    });

    it('keeps failed progress saves pending when the database returns a failure result', async () => {
        const { readerStore, createPendingPersistenceManager, DEFAULT_READER_SETTINGS } =
            await loadTestModules();
        const key = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        const manager = createPendingPersistenceManager();

        readerStore.registerPendingSources(manager);
        mocks.commitProgress.mockRejectedValueOnce(new Error('progress failed'));

        readerStore.setProgress(
            key,
            'latest-location',
            createTocItem(2),
            createPageInfo(2, 3),
            createPageInfo(2, 10),
            createTimeInfo()
        );

        await expect(manager.flushAll('manual')).rejects.toMatchObject({
            report: {
                failed: [
                    {
                        id: 'reader.progress',
                        error: expect.objectContaining({
                            message: expect.stringContaining('progress failed')
                        })
                    }
                ]
            }
        });
        expect(manager.hasPending()).toBe(true);

        await manager.flushAll('manual');

        expect(manager.hasPending()).toBe(false);
    });

    it('keeps failed book config saves pending when the database returns a failure result', async () => {
        const { readerStore, createPendingPersistenceManager, DEFAULT_READER_SETTINGS } =
            await loadTestModules();
        const key = await initBook(readerStore, 1, DEFAULT_READER_SETTINGS);
        const manager = createPendingPersistenceManager();

        readerStore.registerPendingSources(manager);
        mocks.setBookSettings.mockRejectedValueOnce(new Error('book config failed'));

        await readerStore.saveBookReaderSetting(key, 'theme', 'dark', DEFAULT_READER_SETTINGS);

        await expect(manager.flushAll('manual')).rejects.toMatchObject({
            report: {
                failed: [
                    {
                        id: 'reader.bookConfig',
                        error: expect.objectContaining({
                            message: expect.stringContaining('book config failed')
                        })
                    }
                ]
            }
        });
        expect(manager.hasPending()).toBe(true);

        await manager.flushAll('manual');

        expect(manager.hasPending()).toBe(false);
    });
});
