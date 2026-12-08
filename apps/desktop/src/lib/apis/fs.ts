import { invoke } from '$lib/backend/ipc';
import type { FileInfo } from '$lib/backend/types/FileInfo';
import { isTauriHost } from '$lib/platform/host';

/** 文本格式扩展名（web 端无本地 fs，按扩展名推断） */
const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'html', 'htm']);

function extensionOf(path: string): string {
    return path.split(/[\\/]/).pop()?.split('.').pop()?.toLowerCase() ?? '';
}

const MIME_BY_EXT: Record<string, string> = {
    epub: 'application/epub+zip',
    pdf: 'application/pdf',
    mobi: 'application/x-mobipocket-ebook',
    azw: 'application/vnd.amazon.ebook',
    azw3: 'application/vnd.amazon.ebook',
    cbz: 'application/vnd.comicbook+zip',
    fb2: 'application/x-fictionbook+xml',
    fbz: 'application/x-zip-compressed-fb2',
    txt: 'text/plain',
    md: 'text/markdown',
    markdown: 'text/markdown',
    html: 'text/html',
    htm: 'text/html'
};

/** web 端按扩展名推断文件信息（大小由服务端书记录提供） */
function inferFileInfo(path: string): FileInfo {
    const ext = extensionOf(path);
    return {
        path,
        size: 0n,
        format: ext,
        mime_type: MIME_BY_EXT[ext] ?? 'application/octet-stream',
        is_text: TEXT_EXTENSIONS.has(ext)
    };
}

export async function exists(params: { path: string }) {
    if (!isTauriHost()) {
        // web 端书籍存在性由服务端库记录决定，不做本地 fs 检查
        return true;
    }
    return await invoke<boolean>('fs_exists', params);
}

export async function read_file_to_string(params: { path: string }) {
    if (!isTauriHost()) {
        const response = await fetch(params.path);
        if (!response.ok) {
            throw new Error(`Failed to read file: ${response.statusText}`);
        }
        return await response.text();
    }
    return await invoke<string>('read_file_to_string', params);
}

export async function getFileInfo(path: string): Promise<FileInfo> {
    if (!isTauriHost()) return inferFileInfo(path);
    return await invoke<FileInfo>('get_file_info', { path });
}
