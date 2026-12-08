import { isTauriHost } from './host';

/** 确认对话框：桌面用原生 dialog，web 用 window.confirm。 */
export async function confirmDialog(message: string): Promise<boolean> {
    if (!isTauriHost()) return window.confirm(message);
    const { confirm } = await import('@tauri-apps/plugin-dialog');
    return confirm(message);
}

export interface OpenFileOptions {
    multiple?: boolean;
    filters?: Array<{ name: string; extensions: string[] }>;
}

/**
 * 文件选择：桌面返回路径，web 返回 File 对象（无文件系统路径）。
 * 调用方按宿主处理返回值。
 */
export async function openFileDialog(
    options: OpenFileOptions = {}
): Promise<string | string[] | null> {
    if (!isTauriHost()) {
        // web 端由调用方用 HTML input 处理（需要 File 而非路径）
        return null;
    }
    const { open } = await import('@tauri-apps/plugin-dialog');
    return open(options);
}

/** web 端文件选择：返回 File 对象供 FileSource file kind 使用。 */
export function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.multiple = multiple;
        input.style.display = 'none';

        let settled = false;
        const finish = (files: File[]) => {
            if (settled) return;
            settled = true;
            input.remove();
            resolve(files);
        };

        input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
        window.addEventListener('focus', () => setTimeout(() => finish([]), 300), { once: true });

        document.body.append(input);
        input.click();
    });
}
