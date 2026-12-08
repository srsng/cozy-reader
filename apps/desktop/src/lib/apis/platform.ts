import { DEFAULT_PLATFORM_INFO, type PlatformInfo } from '$lib/platform/types';
import { isTauriHost } from '$lib/platform/host';

/** 桌面平台信息由 preloadPlatformInfo() 预填充，供同步快照读取。 */
let cachedDesktop: PlatformInfo | null = null;

/** web 端按 navigator 推断平台信息。 */
function webPlatformInfo(): PlatformInfo {
    if (typeof navigator === 'undefined') return DEFAULT_PLATFORM_INFO;
    const ua = navigator.userAgent;
    const name: PlatformInfo['name'] = /Windows/.test(ua)
        ? 'windows'
        : /Mac OS X/.test(ua)
          ? 'macos'
          : /Android/.test(ua)
            ? 'android'
            : /iPhone|iPad/.test(ua)
              ? 'ios'
              : /Linux/.test(ua)
                ? 'linux'
                : 'unknown';
    const family: PlatformInfo['family'] =
        name === 'windows'
            ? 'windows'
            : name === 'macos' || name === 'linux'
              ? 'unix'
              : name === 'android' || name === 'ios'
                ? 'mobile'
                : 'unknown';

    return {
        ...DEFAULT_PLATFORM_INFO,
        name,
        family,
        eol: name === 'windows' ? '\r\n' : '\n'
    };
}

export function getPlatformInfoSnapshot(): PlatformInfo {
    if (!isTauriHost()) return webPlatformInfo();
    return cachedDesktop ?? DEFAULT_PLATFORM_INFO;
}

/** 应用启动时预加载桌面平台信息（web 端 no-op）。 */
export async function preloadPlatformInfo(): Promise<void> {
    if (!isTauriHost() || cachedDesktop) return;
    const os = await import('@tauri-apps/plugin-os');
    const type = safeRead(os.type, DEFAULT_PLATFORM_INFO.type);
    const osFamily = safeRead(os.family, DEFAULT_PLATFORM_INFO.family);
    cachedDesktop = {
        type,
        name: safeRead(os.platform, DEFAULT_PLATFORM_INFO.name),
        family: normalizeFamily(type, osFamily),
        arch: safeRead(os.arch, DEFAULT_PLATFORM_INFO.arch),
        version: safeRead(os.version, DEFAULT_PLATFORM_INFO.version),
        eol: safeRead(os.eol, DEFAULT_PLATFORM_INFO.eol),
        exeExtension: safeRead(os.exeExtension, DEFAULT_PLATFORM_INFO.exeExtension)
    };
}

export function getSystemLocale(): Promise<string | null> {
    if (!isTauriHost()) {
        return Promise.resolve(typeof navigator !== 'undefined' ? navigator.language : null);
    }
    return import('@tauri-apps/plugin-os').then(({ locale }) => locale()).catch(() => null);
}

function normalizeFamily(type: string, osFamily: string): PlatformInfo['family'] {
    if (type === 'android' || type === 'ios') return 'mobile';
    if (osFamily === 'windows' || osFamily === 'unix') return osFamily;
    return 'unknown';
}

function safeRead<T>(reader: () => T, fallback: T): T {
    try {
        return reader();
    } catch {
        return fallback;
    }
}
