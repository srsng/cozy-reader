import type { RemoteConfig } from '$lib/domain/adapters/remote';

const SERVER_URL_KEY = 'cozy-reader:server-url';
const TOKEN_KEY = 'cozy-reader:server-token';

/**
 * web 端服务端配置。优先级：localStorage（运行时可改）> 构建期环境变量。
 * 未配置返回 null——web 端在线-only，无服务端则无书库（产品定义）。
 */
export function getWebHostConfig(): RemoteConfig | null {
    const fromStorage =
        typeof localStorage !== 'undefined' ? localStorage.getItem(SERVER_URL_KEY) : null;
    const baseUrl = fromStorage || import.meta.env.VITE_COZY_SERVER_URL || '';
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
