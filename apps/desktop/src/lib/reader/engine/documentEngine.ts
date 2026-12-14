import type { FileSource } from '$lib/domain/ports';
import { DocumentService } from '../services/DocumentService';
import type { BookDoc } from '../types';

export interface ReaderCapabilities {
    readonly fixedLayout: boolean;
    readonly continuousScroll: boolean;
}

export type ReaderDocument = {
    capabilities: ReaderCapabilities;
    dispose(): void;
} & ({ kind: 'text'; content: string } | { kind: 'foliate'; bookDoc: BookDoc });

export interface DocumentEngine {
    open(source: FileSource, signal: AbortSignal, path: string): Promise<ReaderDocument>;
}

export type ReaderRenderer = ReaderDocument['kind'];

/** 各引擎只解析已定位的文件，重试和资源存活时间由会话管理。 */
export const documentEngines: Record<ReaderRenderer, DocumentEngine> = {
    text: {
        async open(source, signal) {
            const content = await new DocumentService().loadTextSource(source, signal);
            return {
                kind: 'text',
                content,
                capabilities: { fixedLayout: false, continuousScroll: true },
                dispose() {}
            };
        }
    },
    foliate: {
        async open(source, signal, path) {
            const bookDoc = await new DocumentService().loadBookSource(source, signal, path);
            const fixedLayout = bookDoc.rendition?.layout === 'pre-paginated';
            return {
                kind: 'foliate',
                bookDoc,
                capabilities: { fixedLayout, continuousScroll: !fixedLayout },
                dispose: () => bookDoc.destroy?.()
            };
        }
    }
};
