import { isTauriHost } from './host';

/**
 * 本地文件路径 → 可加载 URL。
 * 桌面走 Tauri asset 协议；web 端无本地文件系统，data:/http(s): 原样返回，
 * 裸路径无法解析（调用方应改用 FileSource url kind 从服务端取）。
 */
export async function resolveAssetUrl(path: string): Promise<string> {
    if (/^(data:|https?:|blob:)/.test(path)) return path;
    if (!isTauriHost()) return path;
    const { convertFileSrc } = await import('@tauri-apps/api/core');
    return convertFileSrc(path);
}

/** 同步版：桌面已加载 Tauri 时用；web 端直接返回原值。 */
export function resolveAssetUrlSync(path: string, convert?: (path: string) => string): string {
    if (/^(data:|https?:|blob:)/.test(path)) return path;
    if (!isTauriHost() || !convert) return path;
    return convert(path);
}
/** 缓存的同步转换器：桌面首次调用后复用，避免每帧动态 import。 */
let cachedConvert: ((path: string) => string) | null = null;

/** 预加载桌面 asset 转换器（web 端 no-op）。应用启动时调用一次。 */
export async function preloadAssetConverter(): Promise<void> {
    if (!isTauriHost() || cachedConvert) return;
    const { convertFileSrc } = await import('@tauri-apps/api/core');
    cachedConvert = convertFileSrc;
}

/** 同步转换：已预加载则用 Tauri 协议，否则原样返回（data:/http: 不受影响）。 */
export function assetUrl(path: string): string {
    if (!path) return '';
    return resolveAssetUrlSync(path, cachedConvert ?? undefined);
}
