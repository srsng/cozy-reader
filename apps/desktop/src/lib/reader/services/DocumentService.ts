import type { Book } from '@cozy-reader/database';
import type { BookDoc } from '../types';
import type { FileSource } from '$lib/domain/ports';
import { DocumentLoader } from '../document';
import { exists, getFileInfo } from '../../apis/fs';
import { resolveAssetUrl } from '$lib/platform/assetUrl';

/**
 * DocumentService - 文档加载服务
 * 按 FileSource 三 kind 分发，最终都汇入 DocumentLoader(file).open()。
 * web 端只是 local-path 换成 url，其余代码不动。
 */
export class DocumentService {
    /**
     * 将 FileSource 解析为 File 对象（整文件，无流式）。
     */
    async resolveFile(source: FileSource): Promise<File> {
        if (source.kind === 'file') return source.file;

        if (source.kind === 'local-path') {
            const fileExists = await exists({ path: source.path });
            if (!fileExists) {
                throw new Error(`Book file not found: ${source.path}`);
            }
            const fileInfo = await getFileInfo(source.path);
            const fileUrl = await resolveAssetUrl(source.path);
            const response = await fetch(fileUrl);
            if (!response.ok) {
                throw new Error(`Failed to load book file: ${response.statusText}`);
            }
            const blob = await response.blob();
            return new File([blob], source.path.split(/[\\/]/).pop() || 'book', {
                type: fileInfo.mime_type || 'application/octet-stream'
            });
        }

        // url：web/桌面连服务端，整文件 GET
        const response = await fetch(source.url);
        if (!response.ok) {
            throw new Error(`Failed to load book file: ${response.statusText}`);
        }
        const blob = await response.blob();
        const name = source.url.split(/[\\/]/).pop()?.split('?')[0] || 'book';
        return new File([blob], name, {
            type: blob.type || 'application/octet-stream'
        });
    }

    /**
     * 从 FileSource 加载书籍内容
     */
    async loadBookSource(source: FileSource): Promise<BookDoc> {
        const file = await this.resolveFile(source);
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
