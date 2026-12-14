import type { Book, Locator, ReadingProgress } from '@cozy-reader/database';
import type { DomainPorts } from '$lib/domain';
import type { DocumentEngine, ReaderDocument } from '../engine/documentEngine';
import type { BookConfig, BookProgress } from '../types';
import { cfiOf, epubCfiLocator, locatorFromProgress } from '../utils/locator';

/** 组件的短防抖仍可能持有尚未送入书籍级队列的位置。 */
export interface ProgressInput {
    hasPending(): boolean;
    flush(): void;
}
export type ProgressSnapshot = ReadingProgress & { locator: Locator };

/** 防抖队列只持有可持久化的快照，避免 Range 把已关闭的文档留在内存中。 */
export function snapshotProgress(progress: BookProgress): ProgressSnapshot {
    const { pageinfo, location, sectionHref, sectionLabel, sectionId, section, timeinfo } =
        progress;
    return {
        locator: progress.locator ?? epubCfiLocator(location),
        sectionHref,
        sectionLabel,
        sectionId,
        currentPage: pageinfo.current,
        totalPages: pageinfo.total,
        percentage: pageinfo.total > 0 ? (pageinfo.current / pageinfo.total) * 100 : 0,
        section: { current: section.current, next: section.next, total: section.total },
        timeinfo: { section: timeinfo.section, total: timeinfo.total }
    };
}

function restoreProgress(progress: ReadingProgress): BookProgress | null {
    const locator = locatorFromProgress(progress);
    if (!locator) return null;
    return {
        location: cfiOf(locator) ?? '',
        locator,
        sectionId: progress.sectionId ?? 0,
        sectionHref: progress.sectionHref ?? '',
        sectionLabel: progress.sectionLabel ?? '',
        section: progress.section ?? { current: 0, total: 0 },
        pageinfo: { current: progress.currentPage ?? 0, total: progress.totalPages ?? 0 },
        timeinfo: progress.timeinfo ?? { section: 0, total: 0 }
    };
}

function releaseDocument(doc: ReaderDocument | null) {
    try {
        doc?.dispose();
    } catch (error) {
        console.warn('释放阅读文档失败', error);
    }
}

/**
 * 一个视图对应一次会话。会话负责文档、初始配置与位置的加载，
 * 渲染组件负责 DOM，书籍级保存队列独立于视图的生命周期。
 */
export class ReadingSession {
    private readonly controller = new AbortController();
    private document: ReaderDocument | null = null;

    constructor(
        private readonly book: Book,
        private readonly ports: Pick<DomainPorts, 'library' | 'progress' | 'settings'>,
        private readonly engine: DocumentEngine,
        readonly progressInput?: ProgressInput
    ) {}

    async open(config: BookConfig | null, pending: ProgressSnapshot | undefined, retries: number) {
        const { signal } = this.controller;
        const uuid = this.book.uuid;
        const [settings, progress] = await Promise.all([
            config
                ? config.readerSettings
                : this.ports.settings.getBookSettings(uuid).catch((error) => {
                      console.warn('无法恢复书籍设置', error);
                      return undefined;
                  }),
            pending ??
                this.ports.progress
                    .getProgress(uuid)
                    .then((state) => state.progress)
                    .catch((error) => {
                        console.warn('无法恢复阅读进度', error);
                        return null;
                    })
        ]);
        if (signal.aborted) return null;

        const restored = progress ? restoreProgress(progress) : null;
        const doc = await this.loadDocument(retries);
        if (!doc || signal.aborted) {
            releaseDocument(doc);
            return null;
        }
        this.document = doc;

        return {
            document: doc,
            config: config ?? { readerSettings: settings, updatedAt: Date.now() },
            progress: restored
        };
    }

    private async loadDocument(retries: number): Promise<ReaderDocument | null> {
        const { signal } = this.controller;
        for (let attempt = 0; !signal.aborted; attempt++) {
            try {
                const source = await this.ports.library.resolveFile(this.book.uuid);
                if (signal.aborted) return null;
                return await this.engine.open(source, signal, this.book.path);
            } catch (error) {
                if (signal.aborted) return null;
                if (attempt >= retries) throw error;
                await new Promise<void>((resolve) => {
                    const finish = () => {
                        clearTimeout(timer);
                        signal.removeEventListener('abort', finish);
                        resolve();
                    };
                    const timer = setTimeout(finish, Math.min(1000 * 2 ** attempt, 5000));
                    signal.addEventListener('abort', finish);
                });
            }
        }
        return null;
    }

    dispose(): void {
        if (this.controller.signal.aborted) return;
        this.progressInput?.flush();
        this.controller.abort();
        releaseDocument(this.document);
        this.document = null;
    }
}
