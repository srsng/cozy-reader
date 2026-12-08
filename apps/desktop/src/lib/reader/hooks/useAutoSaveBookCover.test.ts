import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '@cozy-reader/database';
import type { BookDoc } from '../types';

const portMocks = vi.hoisted(() => ({
    updateBook: vi.fn()
}));

vi.mock('$lib/domain', () => ({
    getPorts: () => ({
        library: { updateBook: portMocks.updateBook }
    })
}));

vi.mock('../stores/bookDataStore', () => ({
    bookDataStore: {
        getBookData: vi.fn(),
        setBookData: vi.fn()
    }
}));

vi.mock('../utils/cover', () => ({
    extractCoverDataUrl: vi.fn()
}));

import { bookDataStore } from '../stores/bookDataStore';
import { extractCoverDataUrl } from '../utils/cover';
import { useAutoSaveBookCover } from './useAutoSaveBookCover';

const updateBook = portMocks.updateBook;
const getBookData = vi.mocked(bookDataStore.getBookData);
const setBookData = vi.mocked(bookDataStore.setBookData);
const extractCover = vi.mocked(extractCoverDataUrl);

const BOOK_KEY = '7-view-1';
const BOOK_UUID = '00000000-0000-7000-8000-000000000007';

function createBookData(overrides: { cover?: string | null } = {}) {
    return {
        id: BOOK_UUID,
        book: { id: 7, uuid: BOOK_UUID, cover: overrides.cover ?? null } as Book,
        file: null,
        config: null,
        bookDoc: null
    };
}

function createBookDoc(): BookDoc {
    return { getCover: vi.fn() } as unknown as BookDoc;
}

/** 推进 fake timers 并冲刷异步保存链路 */
async function flushSave() {
    await vi.advanceTimersByTimeAsync(1000);
}

describe('useAutoSaveBookCover', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        updateBook.mockReset();
        getBookData.mockReset();
        setBookData.mockReset();
        extractCover.mockReset();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('应该在 1 秒延迟后提取封面并写入数据库与 bookDataStore', async () => {
        const bookData = createBookData();
        getBookData.mockReturnValue(bookData);
        extractCover.mockResolvedValue('data:image/png;base64,abc');
        const updatedBook = { ...bookData.book, cover: 'data:image/png;base64,abc' } as Book;
        updateBook.mockResolvedValue(undefined);
        const bookDoc = createBookDoc();

        useAutoSaveBookCover(BOOK_KEY, bookDoc);

        await vi.advanceTimersByTimeAsync(999);
        expect(extractCover).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(extractCover).toHaveBeenCalledWith(bookDoc);
        expect(updateBook).toHaveBeenCalledWith(BOOK_UUID, { cover: 'data:image/png;base64,abc' });
        expect(setBookData).toHaveBeenCalledWith(BOOK_KEY, { book: updatedBook });
    });

    it('应该在书籍已有封面时跳过提取与保存', async () => {
        getBookData.mockReturnValue(createBookData({ cover: 'data:image/png;base64,old' }));

        useAutoSaveBookCover(BOOK_KEY, createBookDoc());
        await flushSave();

        expect(extractCover).not.toHaveBeenCalled();
        expect(updateBook).not.toHaveBeenCalled();
        expect(setBookData).not.toHaveBeenCalled();
    });

    it('应该在 bookDoc 为空时不调度保存', async () => {
        useAutoSaveBookCover(BOOK_KEY, null);
        await flushSave();

        expect(getBookData).not.toHaveBeenCalled();
        expect(updateBook).not.toHaveBeenCalled();
    });

    it('应该在缺少书籍数据或书籍 ID 时安全跳过', async () => {
        getBookData.mockReturnValue(null);

        useAutoSaveBookCover(BOOK_KEY, createBookDoc());
        await flushSave();

        expect(extractCover).not.toHaveBeenCalled();
        expect(updateBook).not.toHaveBeenCalled();
    });

    it('应该在提取不到封面时不写数据库', async () => {
        getBookData.mockReturnValue(createBookData());
        extractCover.mockResolvedValue(null);

        useAutoSaveBookCover(BOOK_KEY, createBookDoc());
        await flushSave();

        expect(extractCover).toHaveBeenCalledTimes(1);
        expect(updateBook).not.toHaveBeenCalled();
        expect(setBookData).not.toHaveBeenCalled();
    });

    it('应该在数据库返回失败时不更新 bookDataStore', async () => {
        getBookData.mockReturnValue(createBookData());
        extractCover.mockResolvedValue('data:image/png;base64,abc');
        updateBook.mockRejectedValue(new Error('db locked'));

        useAutoSaveBookCover(BOOK_KEY, createBookDoc());
        await flushSave();

        expect(updateBook).toHaveBeenCalledTimes(1);
        expect(setBookData).not.toHaveBeenCalled();
    });

    it('应该在提取抛错时记录日志且不中断', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        getBookData.mockReturnValue(createBookData());
        const failure = new Error('extract failed');
        extractCover.mockRejectedValue(failure);

        useAutoSaveBookCover(BOOK_KEY, createBookDoc());
        await flushSave();

        expect(errorSpy).toHaveBeenCalledWith('Failed to auto-save book cover:', failure);
        expect(updateBook).not.toHaveBeenCalled();
    });

    it('应该在 cleanup 后不再保存', async () => {
        getBookData.mockReturnValue(createBookData());
        extractCover.mockResolvedValue('data:image/png;base64,abc');

        const cleanup = useAutoSaveBookCover(BOOK_KEY, createBookDoc());
        cleanup();
        await flushSave();

        expect(extractCover).not.toHaveBeenCalled();
        expect(updateBook).not.toHaveBeenCalled();
        expect(setBookData).not.toHaveBeenCalled();
    });
});
