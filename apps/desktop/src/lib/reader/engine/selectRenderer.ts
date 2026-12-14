import { getFileInfo } from '$lib/apis/fs';
import { isTauriHost } from '$lib/platform/host';
import type { ReaderRenderer } from './documentEngine';

const textFormats = new Set(['md', 'markdown', 'txt', 'html', 'htm']);

export async function selectRenderer(book: {
    path: string;
    format: string | null;
}): Promise<ReaderRenderer> {
    if (isTauriHost()) {
        const info = await getFileInfo(book.path);
        if (info.is_text) return 'text';
        if (info.mime_type !== 'application/octet-stream') return 'foliate';
    }

    // 导入时记录的格式可能已过时，优先使用当前文件名。
    const extension = /\.([^./\\]+)$/.exec(book.path)?.[1];
    const format = (extension ?? book.format ?? '').toLowerCase();
    return textFormats.has(format) ? 'text' : 'foliate';
}
