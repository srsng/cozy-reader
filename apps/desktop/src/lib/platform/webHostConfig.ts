import type { RemoteConfig } from '$lib/domain/adapters/remote';

const SERVER_URL_KEY = 'cozy-reader:server-url';
const TOKEN_KEY = 'cozy-reader:server-token';

/**
 * web 端服务端配置。优先级：
 * localStorage（运行时可改）> 构建期环境变量 > 同源（SPA 由服务端托管时）。
 * 同源兜底让「一个二进制 = API + web UI」开箱可用，无需手工配地址。
 */
export function getWebHostConfig(): RemoteConfig | null {
    const fromStorage =
        typeof localStorage !== 'undefined' ? localStorage.getItem(SERVER_URL_KEY) : null;
    const sameOrigin =
        typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)
            ? window.location.origin
            : '';
    const baseUrl = fromStorage || import.meta.env.VITE_COZY_SERVER_URL || sameOrigin;
    if (!baseUrl) return null;

    const token =
        (typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null) ||
        import.meta.env.VITE_COZY_SERVER_TOKEN ||
        undefined;

    return { baseUrl, token };
}

export function setWebHostConfig(config: RemoteConfig): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SERVER_URL_KEY, config.baseUrl);
    if (config.token) {
        localStorage.setItem(TOKEN_KEY, config.token);
    } else {
        localStorage.removeItem(TOKEN_KEY);
    }
}
