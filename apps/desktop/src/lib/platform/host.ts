/**
 * 宿主探测：桌面 Tauri webview vs 浏览器。
 * 平台能力按此分发；web 端缺失能力降级而非崩溃。
 */
export function isTauriHost(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isWebHost(): boolean {
    return !isTauriHost();
}

/** 动态导入 Tauri 模块；web 端返回 null，调用方降级。 */
export async function tauriModule<T>(loader: () => Promise<T>): Promise<T | null> {
    if (!isTauriHost()) return null;
    try {
        return await loader();
    } catch {
        return null;
    }
}
