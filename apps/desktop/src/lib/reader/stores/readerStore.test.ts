import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    loadBookContent: vi.fn(),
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
            loadBookContent: mocks.loadBookContent,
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
    await readerStore.initViewState(book, key, true, settings, config);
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
        mocks.loadBookContent.mockReset();
        mocks.loadBookContent.mockResolvedValue({
            metadata: { title: 'Book', author: 'Author', language: 'en' },
            dir: '',
            toc: []
        });
    });

    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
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
        const progressCalls = mocks.updateBook.mock.calls.filter(
            ([id, update]) => id === bookUuid && update && 'currentProgress' in update
        );

        expect(progressCalls).toHaveLength(1);
        expect(progressCalls[0][1].currentProgress).toEqual(
            expect.objectContaining({
                locator: { kind: 'epub-cfi', cfi: 'latest-location' },
                currentPage: 2,
                totalPages: 10
            })
        );
        expect(mocks.commitProgress).toHaveBeenCalledWith(
            bookUuid,
            { kind: 'epub-cfi', cfi: 'latest-location' },
            'test-device'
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

        await manager.flushAll('app-close');

        // bookConfig 快照只写设置意图，不写 currentProgress
        const settingsWrites = mocks.setBookSettings.mock.calls;
        for (const [, patch] of settingsWrites) {
            expect(patch).not.toHaveProperty('currentProgress');
        }
        const progressWrites = mocks.updateBook.mock.calls.filter(
            ([, update]) => update && 'currentProgress' in update
        );
        expect(progressWrites).toHaveLength(1);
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
        mocks.updateBook.mockRejectedValueOnce(new Error('progress failed'));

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
