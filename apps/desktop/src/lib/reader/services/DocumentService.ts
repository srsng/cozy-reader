import type { Book } from '@cozy-reader/database';
import type { BookDoc } from '../types';
import type { FileSource } from '$lib/domain/ports';
import { exists, getFileInfo, read_file_to_string } from '../../apis/fs';
import { resolveAssetUrl } from '$lib/platform/assetUrl';

/** 统一读取本地路径、远程 URL 和内存文件。 */
export class DocumentService {
    async loadTextSource(source: FileSource, signal: AbortSignal): Promise<string> {
        signal.throwIfAborted();
        if (source.kind === 'local-path') return read_file_to_string({ path: source.path });
        if (source.kind === 'file') return source.file.text();
        const response = await fetch(source.url, { signal });
        if (!response.ok)
            throw new Error(`读取文本失败: ${response.status} ${response.statusText}`);
        return response.text();
    }

    /**
     * 将 FileSource 解析为 File 对象（整文件，无流式）。
     */
    async resolveFile(
        source: FileSource,
        signal?: AbortSignal,
        originalPath?: string
    ): Promise<File> {
        if (source.kind === 'file') return source.file;

        if (source.kind === 'local-path') {
            const fileExists = await exists({ path: source.path });
            if (!fileExists) {
                throw new Error(`Book file not found: ${source.path}`);
            }
            const fileInfo = await getFileInfo(source.path);
            const fileUrl = await resolveAssetUrl(source.path);
            const response = await fetch(fileUrl, { signal });
            if (!response.ok) {
                throw new Error(`Failed to load book file: ${response.statusText}`);
            }
            const blob = await response.blob();
            return new File([blob], source.path.split(/[\\/]/).pop() || 'book', {
                type: fileInfo.mime_type || 'application/octet-stream'
            });
        }

        // url：web/桌面连服务端，整文件 GET
        const response = await fetch(source.url, { signal });
        if (!response.ok) {
            throw new Error(`Failed to load book file: ${response.statusText}`);
        }
        const blob = await response.blob();
        // 远程文件地址通常以 /file 结尾，CBZ、FB2 等解析器仍需要原文件扩展名。
        const name =
            originalPath?.split(/[\\/]/).pop() ||
            source.url.split(/[\\/]/).pop()?.split('?')[0] ||
            'book';
        return new File([blob], name, {
            type: blob.type || 'application/octet-stream'
        });
    }

    /**
     * 从 FileSource 加载书籍内容
     */
    async loadBookSource(
        source: FileSource,
        signal?: AbortSignal,
        originalPath?: string
    ): Promise<BookDoc> {
        const file = await this.resolveFile(source, signal, originalPath);
        signal?.throwIfAborted();
        const { DocumentLoader } = await import('../document');
        signal?.throwIfAborted();
        const loader = new DocumentLoader(file);
        const { book: bookDoc } = await loader.open();
        return bookDoc;
    }

    /**
     * 从书籍记录加载内容（本地路径）
     */
    async loadBookContent(book: Book): Promise<BookDoc> {
        if (!book.path) {
            throw new Error('Book path is required');
        }
        return this.loadBookSource({ kind: 'local-path', path: book.path });
    }

    /**
     * 从文件路径或 File 对象导入书籍
     */
    async importBook(file: File | string): Promise<BookDoc> {
        const source: FileSource =
            typeof file === 'string' ? { kind: 'local-path', path: file } : { kind: 'file', file };
        return this.loadBookSource(source);
    }
}
