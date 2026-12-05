/**
 * BookDataStore - 书籍数据存储
 * 管理书籍配置、元数据和搜索配置的持久化
 */

import { writable, type Writable, get } from 'svelte/store';
import type { Book } from '@cozy-reader/database';
import type { BookDoc, BookConfig, BookNote, BookSearchConfig } from '../types';
import { parseBookUuid } from '../utils/bookKey';

/**
 * 书籍数据接口
 * 持久化数据，同一本书的不同视图共享
 */
export interface BookData {
    /** 书籍 ID */
    id: string;
    /** 书籍对象 */
    book: Book | null;
    /** 文件对象（如果可用） */
    file: File | null;
    /** 书籍配置 */
    config: BookConfig | null;
    /** 书籍文档对象 */
    bookDoc: BookDoc | null;
    /** 是否为固定布局 */
    isFixedLayout?: boolean;
}

/**
 * BookDataStore 状态接口
 */
interface BookDataStoreState {
    /** 书籍数据映射，key 为书籍 uuid */
    booksData: Record<string, BookData>;
    /** 批注读模型，key 为书籍 uuid；唯一真相是 comments 表，此处仅缓存 */
    booknotes: Record<string, BookNote[]>;
}

/**
 * 创建初始状态
 */
function createInitialState(): BookDataStoreState {
    return {
        booksData: {},
        booknotes: {}
    };
}

/**
 * BookDataStore 类
 * 提供书籍数据管理和配置持久化
 */
class BookDataStore {
    private store: Writable<BookDataStoreState>;

    constructor() {
        const initialState = createInitialState();
        this.store = writable(initialState);
    }

    /**
     * 订阅状态变化
     */
    subscribe(callback: (state: BookDataStoreState) => void): () => void {
        return this.store.subscribe(callback);
    }

    /**
     * 从 bookKey 提取书籍 uuid
     * bookKey 格式：bookUuid:viewId
     */
    private extractBookId(key: string): string {
        return parseBookUuid(key);
    }

    /**
     * 获取书籍数据
     */
    getBookData(keyOrId: string): BookData | null {
        const id = this.extractBookId(keyOrId);
        return get(this.store).booksData[id] || null;
    }

    /**
     * 设置书籍数据
     */
    setBookData(keyOrId: string, data: Partial<BookData>): void {
        const id = this.extractBookId(keyOrId);
        const existing = get(this.store).booksData[id] || {
            id,
            book: null,
            file: null,
            config: null,
            bookDoc: null
        };

        this.store.update((state) => ({
            ...state,
            booksData: {
                ...state.booksData,
                [id]: {
                    ...existing,
                    ...data
                }
            }
        }));
    }

    /**
     * 获取书籍配置
     */
    getConfig(key: string | null): BookConfig | null {
        if (!key) return null;
        const id = this.extractBookId(key);
        return get(this.store).booksData[id]?.config || null;
    }

    /**
     * 设置书籍配置（部分更新）
     */
    setConfig(key: string, partialConfig: Partial<BookConfig>): void {
        const id = this.extractBookId(key);
        const bookData = get(this.store).booksData[id];
        if (!bookData) {
            console.warn('No book data found for key:', key);
            return;
        }

        const config = bookData.config || {
            updatedAt: Date.now()
        };

        this.store.update((state) => ({
            ...state,
            booksData: {
                ...state.booksData,
                [id]: {
                    ...bookData,
                    config: {
                        ...config,
                        ...partialConfig,
                        updatedAt: Date.now()
                    }
                }
            }
        }));
    }

    /**
     * 获取批注读模型（唯一真相是 comments 表，此处仅缓存）
     */
    getBooknotes(key: string): BookNote[] {
        const id = this.extractBookId(key);
        return get(this.store).booknotes[id] || [];
    }

    /**
     * 更新批注读模型（全量替换语义）
     */
    updateBooknotes(key: string, booknotes: BookNote[]): void {
        const id = this.extractBookId(key);
        const dedupedBooknotes = Array.from(
            new Map(booknotes.map((item) => [item.id, item])).values()
        );

        this.store.update((state) => ({
            ...state,
            booknotes: {
                ...state.booknotes,
                [id]: dedupedBooknotes
            }
        }));
    }

    /**
     * 更新搜索配置
     */
    setSearchConfig(key: string, searchConfig: Partial<BookSearchConfig>): void {
        const id = this.extractBookId(key);
        const bookData = get(this.store).booksData[id];
        if (!bookData) {
            console.warn('No book data found for setting search config:', key);
            return;
        }

        const config = bookData.config || { updatedAt: Date.now() };
        this.setConfig(key, {
            ...config,
            searchConfig: {
                ...config.searchConfig,
                ...searchConfig
            }
        });
    }

    /**
     * 获取搜索配置
     */
    getSearchConfig(key: string): BookSearchConfig | null {
        const config = this.getConfig(key);
        return (config?.searchConfig as BookSearchConfig) || null;
    }

    /**
     * 清除书籍数据
     */
    clearBookData(keyOrId: string): void {
        const id = this.extractBookId(keyOrId);
        this.store.update((state) => {
            const { [id]: _, ...rest } = state.booksData;
            const { [id]: __, ...restNotes } = state.booknotes;
            return {
                ...state,
                booksData: rest,
                booknotes: restNotes
            };
        });
    }
}

export const bookDataStore = new BookDataStore();
