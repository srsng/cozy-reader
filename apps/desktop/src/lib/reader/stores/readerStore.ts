/**
 * ReaderStore - 阅读器状态管理
 * 管理当前打开的书籍视图状态、进度、设置等
 */

import { writable, type Writable, get } from 'svelte/store';
import type { Book } from '@cozy-reader/database';
import type {
    BookDoc,
    BookProgress,
    FoliateViewElement,
    TOCItem,
    PageInfo,
    TimeInfo,
    BookConfig
} from '../types';
import { getDefaultReaderSettings } from '../constants';
import {
    ReadingSession,
    snapshotProgress,
    type ProgressSnapshot,
    type ProgressInput
} from '../session/ReadingSession';
import {
    documentEngines,
    type ReaderRenderer,
    type ReaderCapabilities
} from '../engine/documentEngine';
import { bookDataStore } from './bookDataStore';
import type { ReaderSettings } from '../settings';
import { READER_SETTINGS } from './readerSettings';
import { inject } from '$lib/utils/context';
import {
    createPendingSaveController,
    type PendingPersistenceManager,
    type PendingSaveController
} from '$lib/utils/persistence';
import { parseBookUuid } from '../utils/bookKey';
import { getPorts, getDeviceId } from '$lib/domain';

/**
 * 视图状态接口
 */
export interface ViewState {
    /** 唯一键，格式：bookUuid:viewId */
    key: string;
    /** foliate-view 元素实例 */
    view: FoliateViewElement | null;
    /** 是否为主要的视图（用于保存设置） */
    isPrimary: boolean;
    /** 是否正在加载 */
    loading: boolean;
    /** 是否已初始化 */
    inited: boolean;
    /** 错误信息 */
    error: string | null;
    /** 阅读进度 */
    progress: BookProgress | null;
    /** 书签/标注侧边栏是否可见 */
    ribbonVisible: boolean;
    /** TTS 是否启用 */
    ttsEnabled: boolean;
    /** 阅读器设置（合并了全局设置和书籍特定设置） */
    readerSettings: ReaderSettings | null;
    /** 书籍文档对象 */
    bookDoc: BookDoc | null;
    textContent: string | null;
    capabilities: ReaderCapabilities | null;
    /** 网格边距 */
    gridInsets: Insets | null;
}

/**
 * 边距接口
 */
export interface Insets {
    /** 上边距 */
    top: number;
    /** 右边距 */
    right: number;
    /** 下边距 */
    bottom: number;
    /** 左边距 */
    left: number;
}

/**
 * ReaderStore 状态接口
 */
interface ReaderStoreState {
    /** 所有视图状态，key 为视图键 */
    viewStates: Record<string, ViewState>;
    /** 当前打开的书籍 ID 列表 */
    bookKeys: string[];
    /** 当前悬停的书籍键 */
    hoveredBookKey: string | null;
}

/**
 * 创建初始状态
 */
const InitialState: ReaderStoreState = {
    viewStates: {},
    bookKeys: [],
    hoveredBookKey: null
} as const;

interface OpenViewOptions {
    renderer: ReaderRenderer;
    isPrimary?: boolean;
    globalReaderSettings?: ReaderSettings;
    bookConfig?: BookConfig;
    maxRetries?: number;
    progressInput?: ProgressInput;
}

type BookConfigSaveSnapshot = {
    /** 书籍 uuid，用于 bookDataStore 的 key 体系与领域端口。 */
    bookUuid: string;
    /** 本次需要落盘的完整书籍配置快照。 */
    config: BookConfig;
    /** 需要同步到数据库 readerSettings 字段的差异；undefined 表示本次不改该字段。 */
    readerSettingsPatch?: Partial<ReaderSettings>;
};

/**
 * ReaderStore 类
 * 提供状态管理和操作方法
 */
class ReaderStore {
    private store: Writable<ReaderStoreState>;
    private readonly sessions = new Map<string, ReadingSession>();
    private readonly DEBOUNCE_DELAY = 10000; // 10秒防抖
    private readonly progressSaveController: PendingSaveController<string, ProgressSnapshot>;
    private readonly bookConfigSaveController: PendingSaveController<
        string,
        BookConfigSaveSnapshot
    >;

    constructor() {
        const initialState = { ...InitialState };
        this.store = writable(initialState);
        this.progressSaveController = createPendingSaveController<string, ProgressSnapshot>({
            debounceMs: this.DEBOUNCE_DELAY,
            save: (bookUuid, progress) =>
                getPorts().progress.commitProgress(
                    bookUuid,
                    progress.locator,
                    getDeviceId(),
                    progress
                ),
            onSaveError: (error) => {
                console.error('Failed to save progress to database:', error);
            }
        });
        this.bookConfigSaveController = createPendingSaveController<string, BookConfigSaveSnapshot>(
            {
                debounceMs: this.DEBOUNCE_DELAY,
                save: (_bookUuid, snapshot) => this.persistBookConfigSnapshot(snapshot),
                onSaveError: (error) => {
                    console.error('Failed to save book config to database:', error);
                }
            }
        );
    }

    /**
     * 订阅状态变化
     */
    subscribe(callback: (state: ReaderStoreState) => void): () => void {
        return this.store.subscribe(callback);
    }

    /**
     * 设置书籍键列表
     */
    setBookKeys(keys: string[]): void {
        this.store.update((state) => ({
            ...state,
            bookKeys: keys
        }));
    }

    /**
     * 获取书籍键列表
     */
    getBookKeys(): string[] {
        return get(this.store).bookKeys;
    }

    /**
     * 注册 reader 相关待保存源，由应用装配层在关闭前统一 flush。
     */
    registerPendingSources(manager: PendingPersistenceManager): () => void {
        const unregisters: Array<() => void> = [];

        try {
            unregisters.push(
                manager.register({
                    id: 'reader.progress',
                    label: '阅读进度',
                    hasPending: () =>
                        this.progressSaveController.hasPending() ||
                        Array.from(this.sessions.values()).some((session) =>
                            session.progressInput?.hasPending()
                        ),
                    flush: async (context) => {
                        // 窗口关闭先于组件卸载，先收集最后一次滚动或翻页。
                        for (const session of this.sessions.values())
                            session.progressInput?.flush();
                        await this.progressSaveController.flush(context);
                    }
                })
            );
            unregisters.push(
                manager.register({
                    id: 'reader.bookConfig',
                    label: '书籍阅读配置',
                    hasPending: () => this.bookConfigSaveController.hasPending(),
                    flush: (context) => this.bookConfigSaveController.flush(context)
                })
            );
        } catch (error) {
            for (const unregister of [...unregisters].reverse()) {
                unregister();
            }
            throw error;
        }

        return () => {
            for (const unregister of [...unregisters].reverse()) {
                unregister();
            }
        };
    }

    /**
     * 保存书籍配置快照（经领域端口，仅每书设置意图）。
     */
    private async persistBookConfigSnapshot(snapshot: BookConfigSaveSnapshot): Promise<void> {
        if (snapshot.readerSettingsPatch === undefined) return;
        await getPorts().settings.setBookSettings(snapshot.bookUuid, snapshot.readerSettingsPatch);
    }

    /**
     * 更新本地书籍配置并排队保存最终快照。
     */
    private scheduleBookConfigSave(snapshot: BookConfigSaveSnapshot): void {
        bookDataStore.setBookData(snapshot.bookUuid, { config: snapshot.config });

        if (snapshot.readerSettingsPatch !== undefined) {
            this.bookConfigSaveController.schedule(snapshot.bookUuid, snapshot);
        }
    }

    private globalSettings(): ReaderSettings {
        try {
            const settings = inject(READER_SETTINGS);
            if (settings) return get(settings);
        } catch {
            // 独立视图和测试可能没有组件上下文。
        }
        return getDefaultReaderSettings(false, false);
    }

    /**
     * 保存设置到数据库（防抖）
     * 只保存与全局设置不同的字段
     */
    private saveSettingsToDatabase(
        bookUuid: string,
        readerSettings: ReaderSettings,
        bookConfig: BookConfig,
        globalReaderSettings?: ReaderSettings
    ): void {
        // 如果没有提供全局设置，使用默认设置
        const finalGlobalReaderSettings =
            globalReaderSettings || getDefaultReaderSettings(false, false);

        // 计算差异：只保存与全局设置不同的字段
        const bookSpecific: Partial<ReaderSettings> = {};
        for (const key in readerSettings) {
            if ((readerSettings as any)[key] !== (finalGlobalReaderSettings as any)[key]) {
                (bookSpecific as any)[key] = (readerSettings as any)[key];
            }
        }

        const readerSettingsPatch = Object.keys(bookSpecific).length > 0 ? bookSpecific : undefined;
        const updatedConfig: BookConfig = {
            ...bookConfig,
            readerSettings: readerSettingsPatch,
            updatedAt: Date.now()
        };

        this.scheduleBookConfigSave({
            bookUuid,
            config: updatedConfig,
            readerSettingsPatch: readerSettingsPatch ?? {}
        });
    }

    /**
     * 设置悬停的书籍键
     */
    setHoveredBookKey(key: string | null): void {
        this.store.update((state) => ({
            ...state,
            hoveredBookKey: key
        }));
    }

    /**
     * 获取悬停的书籍键
     */
    getHoveredBookKey(): string | null {
        return get(this.store).hoveredBookKey;
    }

    /**
     * 获取视图状态
     */
    getViewState(key: string): ViewState | null {
        return get(this.store).viewStates[key] || null;
    }

    /**
     * 获取视图实例
     */
    getView(key: string | null): FoliateViewElement | null {
        if (!key) return null;
        const viewState = this.getViewState(key);
        return viewState?.view || null;
    }

    /**
     * 获取所有视图实例
     */
    getViews(): FoliateViewElement[] {
        return Object.values(get(this.store).viewStates)
            .map((vs) => vs.view)
            .filter((v): v is FoliateViewElement => v !== null);
    }

    /**
     * 根据书籍 ID 获取所有视图
     */
    getViewsById(bookUuid: string): FoliateViewElement[] {
        return Object.values(get(this.store).viewStates)
            .filter((vs) => parseBookUuid(vs.key) === bookUuid)
            .map((vs) => vs.view)
            .filter((v): v is FoliateViewElement => v !== null);
    }

    /**
     * 设置视图实例
     */
    setView(key: string, view: FoliateViewElement): void {
        this.store.update((state) => {
            const viewState = state.viewStates[key];
            if (!viewState) return state;

            return {
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: {
                        ...viewState,
                        view
                    }
                }
            };
        });
    }

    /**
     * 设置视图初始化状态
     */
    setViewInited(key: string, inited: boolean): void {
        this.store.update((state) => {
            const viewState = state.viewStates[key];
            if (!viewState) return state;

            return {
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: {
                        ...viewState,
                        inited
                    }
                }
            };
        });
    }

    /**
     * 设置书签侧边栏可见性
     */
    setBookmarkRibbonVisibility(key: string, visible: boolean): void {
        this.store.update((state) => {
            const viewState = state.viewStates[key];
            if (!viewState) return state;

            return {
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: {
                        ...viewState,
                        ribbonVisible: visible
                    }
                }
            };
        });
    }

    /**
     * 设置 TTS 启用状态
     */
    setTTSEnabled(key: string, enabled: boolean): void {
        this.store.update((state) => {
            const viewState = state.viewStates[key];
            if (!viewState) return state;

            return {
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: {
                        ...viewState,
                        ttsEnabled: enabled
                    }
                }
            };
        });
    }

    /**
     * 获取阅读器设置
     */
    getReaderSettings(key: string): ReaderSettings | null {
        const viewState = this.getViewState(key);
        return viewState?.readerSettings || null;
    }

    /**
     * 设置阅读器设置
     * 如果是主视图，设置会被保存到书籍配置中
     * @param key 视图键
     * @param readerSettings 阅读器设置
     * @param saveToDatabase 是否保存到数据库，默认 true
     */
    setReaderSettings(
        key: string,
        readerSettings: ReaderSettings,
        saveToDatabase: boolean = true
    ): void {
        this.store.update((state) => {
            const viewState = state.viewStates[key];
            if (!viewState) return state;

            // 如果是主视图且需要保存，保存到数据库
            if (saveToDatabase && viewState.isPrimary) {
                const bookUuid = parseBookUuid(key);
                const bookData = bookDataStore.getBookData(bookUuid);
                const bookConfig = bookData?.config;

                if (bookConfig && bookData?.book) {
                    this.saveSettingsToDatabase(
                        bookUuid,
                        readerSettings,
                        bookConfig,
                        this.globalSettings()
                    );
                }
            }

            return {
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: {
                        ...viewState,
                        readerSettings
                    }
                }
            };
        });
    }

    /**
     * 保存书籍特定的单个设置项到数据库
     * 只保存用户明确修改的字段，不保存整个 ReaderSettings
     * 如果值与全局设置相同，则删除该字段（不保存）
     * @param bookKey 书籍键
     * @param settingKey 设置项的键
     * @param value 设置项的值
     * @param globalReaderSettings 全局 ReaderSettings，用于比较是否需要保存
     */
    async saveBookReaderSetting<K extends keyof ReaderSettings>(
        bookKey: string,
        settingKey: K,
        value: ReaderSettings[K],
        globalReaderSettings?: ReaderSettings
    ): Promise<void> {
        const viewState = this.getViewState(bookKey);
        if (!viewState || !viewState.isPrimary) return;

        const bookUuid = parseBookUuid(bookKey);
        const bookData = bookDataStore.getBookData(bookUuid);
        const bookConfig = bookData?.config;

        if (!bookConfig || !bookData?.book) return;

        // 如果提供了全局设置，检查值是否与全局设置相同
        if (globalReaderSettings) {
            const globalValue = globalReaderSettings[settingKey];
            // 使用深度比较
            if (JSON.stringify(value) === JSON.stringify(globalValue)) {
                // 值与全局设置相同，删除这个字段（不保存书籍特定设置）
                const currentBookSettings = bookConfig.readerSettings || {};
                const { [settingKey]: _, ...restSettings } = currentBookSettings;

                // 如果删除后没有其他字段，则删除整个 readerSettings
                const updatedBookSettings =
                    Object.keys(restSettings).length > 0 ? restSettings : undefined;

                const updatedConfig: BookConfig = {
                    ...bookConfig,
                    readerSettings: updatedBookSettings,
                    updatedAt: Date.now()
                };

                this.scheduleBookConfigSave({
                    bookUuid,
                    config: updatedConfig,
                    readerSettingsPatch: updatedBookSettings || {}
                });

                // 更新运行时状态（使用全局设置）
                const updatedReaderSettings: ReaderSettings = {
                    ...viewState.readerSettings!,
                    [settingKey]: value
                };
                this.setReaderSettings(bookKey, updatedReaderSettings, false); // 不保存到数据库，因为已经保存了
                return;
            }
        }

        // 值与全局设置不同，保存这个字段
        const updatedConfig: BookConfig = {
            ...bookConfig,
            readerSettings: {
                ...bookConfig.readerSettings,
                [settingKey]: value
            },
            updatedAt: Date.now()
        };

        this.scheduleBookConfigSave({
            bookUuid,
            config: updatedConfig,
            readerSettingsPatch: updatedConfig.readerSettings || {}
        });

        // 更新运行时状态
        const currentReaderSettings = viewState.readerSettings;
        if (currentReaderSettings) {
            const updatedReaderSettings: ReaderSettings = {
                ...currentReaderSettings,
                [settingKey]: value
            };
            this.setReaderSettings(bookKey, updatedReaderSettings, false); // 不保存到数据库，因为已经保存了
        }
    }

    /**
     * 获取阅读进度
     */
    getProgress(key: string): BookProgress | null {
        const viewState = this.getViewState(key);
        return viewState?.progress || null;
    }

    /**
     * 设置阅读进度
     */
    setProgress(
        key: string,
        location: string,
        tocItem: TOCItem | null,
        section: PageInfo,
        pageinfo: PageInfo,
        timeinfo: TimeInfo,
        range?: Range,
        locator?: import('@cozy-reader/database').Locator
    ): void {
        this.store.update((state) => {
            const viewState = state.viewStates[key];
            if (!viewState) return state;

            const progress: BookProgress = {
                location,
                locator,
                sectionId: tocItem?.id ?? 0,
                sectionHref: tocItem?.href ?? '',
                sectionLabel: tocItem?.label ?? '',
                section,
                pageinfo,
                timeinfo,
                range
            };

            // owner 视图独占进度写入权；进度唯一真相是 books.currentProgress
            if (viewState.isPrimary) {
                const bookUuid = parseBookUuid(key);
                const bookData = bookDataStore.getBookData(bookUuid);
                if (bookData?.book) {
                    this.progressSaveController.schedule(bookUuid, snapshotProgress(progress));
                }
            }

            // 只更新 viewState.progress，不更新 bookConfig（参考 readest 架构）
            return {
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: {
                        ...viewState,
                        progress
                    }
                }
            };
        });
    }

    /** 同 key 重开会替换旧会话。不同视图只共享书籍级数据和待保存快照。 */
    async initViewState(
        book: Book,
        key: string,
        {
            renderer,
            isPrimary = true,
            globalReaderSettings,
            bookConfig,
            maxRetries = 2,
            progressInput
        }: OpenViewOptions
    ): Promise<void> {
        const global = globalReaderSettings ?? this.globalSettings();
        this.sessions.get(key)?.dispose();
        const session = new ReadingSession(
            book,
            getPorts(),
            documentEngines[renderer],
            progressInput
        );
        this.sessions.set(key, session);
        if (!bookDataStore.getBookData(book.uuid)?.book) {
            bookDataStore.setBookData(book.uuid, { book });
        }

        const initial: ViewState = {
            key,
            view: null,
            isPrimary,
            loading: true,
            inited: false,
            error: null,
            progress: null,
            ribbonVisible: false,
            ttsEnabled: false,
            readerSettings: null,
            bookDoc: null,
            textContent: null,
            capabilities: null,
            gridInsets: null
        };
        this.store.update((state) => ({
            ...state,
            bookKeys: state.bookKeys.includes(key) ? state.bookKeys : [...state.bookKeys, key],
            viewStates: { ...state.viewStates, [key]: initial }
        }));

        try {
            const result = await session.open(
                bookConfig ?? bookDataStore.getConfig(book.uuid),
                this.progressSaveController.getPending(book.uuid),
                maxRetries
            );
            if (!result || this.sessions.get(key) !== session) return;

            // 另一视图可能在加载过程中提交了更新的配置。
            const config = bookDataStore.getConfig(book.uuid) ?? result.config;
            bookDataStore.setBookData(book.uuid, { config });
            if (this.sessions.get(key) !== session) return;
            this.store.update((state) => {
                const view = state.viewStates[key];
                return {
                    ...state,
                    viewStates: {
                        ...state.viewStates,
                        [key]: {
                            ...view,
                            loading: false,
                            readerSettings: { ...global, ...config.readerSettings },
                            bookDoc:
                                result.document.kind === 'foliate' ? result.document.bookDoc : null,
                            textContent:
                                result.document.kind === 'text' ? result.document.content : null,
                            capabilities: result.document.capabilities,
                            progress: view.progress ?? result.progress
                        }
                    }
                };
            });
        } catch (error) {
            if (this.sessions.get(key) !== session) return;
            session.dispose();
            const message = this.getErrorMessage(
                error instanceof Error ? error : new Error(String(error)),
                book
            );
            this.store.update((state) => ({
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: { ...state.viewStates[key], loading: false, error: message }
                }
            }));
        }
    }

    /**
     * 获取友好的错误消息
     */
    private getErrorMessage(error: Error, book: Book): string {
        const errorMessage = error.message.toLowerCase();

        if (errorMessage.includes('not found') || errorMessage.includes('不存在')) {
            return `书籍文件不存在：${book.path || book.title}`;
        }

        if (errorMessage.includes('empty') || errorMessage.includes('空')) {
            return '书籍文件为空或已损坏';
        }

        if (errorMessage.includes('unsupported') || errorMessage.includes('不支持')) {
            return `不支持的书籍格式：${book.format || '未知格式'}`;
        }

        if (errorMessage.includes('network') || errorMessage.includes('网络')) {
            return '网络错误，请检查网络连接后重试';
        }

        if (errorMessage.includes('permission') || errorMessage.includes('权限')) {
            return '没有权限访问书籍文件';
        }

        // 默认错误消息
        return `加载失败：${error.message || '未知错误'}`;
    }

    /**
     * 清除视图状态
     */
    clearViewState(key: string): void {
        this.sessions.get(key)?.dispose();
        this.sessions.delete(key);
        this.store.update((state) => {
            const viewStates = { ...state.viewStates };
            delete viewStates[key];
            return {
                ...state,
                bookKeys: state.bookKeys.filter((item) => item !== key),
                hoveredBookKey: state.hoveredBookKey === key ? null : state.hoveredBookKey,
                viewStates
            };
        });
    }

    /**
     * 获取网格边距
     */
    getGridInsets(key: string): Insets {
        const viewState = this.getViewState(key);
        return viewState?.gridInsets || { top: 0, right: 0, bottom: 0, left: 0 };
    }

    /**
     * 设置网格边距
     */
    setGridInsets(key: string, insets: Insets | null): void {
        this.store.update((state) => {
            const viewState = state.viewStates[key];
            if (!viewState) return state;

            return {
                ...state,
                viewStates: {
                    ...state.viewStates,
                    [key]: {
                        ...viewState,
                        gridInsets: insets
                    }
                }
            };
        });
    }
}

// 创建单例实例
export const readerStore = new ReaderStore();
