// Tauri doesn't have a Node.js server to do proper SSR
// so we will use adapter-static to prerender the app (SSG)

// import { AppManager } from "$lib/stores/AppManager";
import { Tauri } from '$lib/backend/tauri.js';
import { databaseLogger } from '$lib/backend/databaseLogger.js';
import { initializeDatabases } from '@cozy-reader/database';
import {
    useCorePortsIfAvailable,
    setPorts,
    createRemotePorts,
    subscribeRemoteEvents,
    domainEvents,
    getPortPreference
} from '$lib/domain';
import { isTauriHost } from '$lib/platform/host';
import { preloadAssetConverter } from '$lib/platform/assetUrl';
import { preloadPlatformInfo } from '$lib/apis/platform';
import { getWebHostConfig } from '$lib/platform/webHostConfig';

import type { UserSettings } from '$lib/settings/index';
import { loadUserSettings } from '$lib/stores/userSettings';
import { loadReaderSettings } from '$lib/reader/stores/readerSettings';
import type { ReaderSettings } from '$lib/reader/settings';

import type { Writable } from 'svelte/store';
import { createInitialAppStateSnapshot } from '$lib/state/app-state';
import { initAppState } from '$lib/stores/appState';
// import { loadFastLinks } from "$lib/stores/Links.js";
// import { Tauri } from "$lib/backend/tauri.js";

// See: https://v2.tauri.app/start/frontend/sveltekit/ for more info
export const prerender = false;
export const ssr = false;
export const csr = true;

export type pageMetaData = {
    title?: string;
    description?: string;
};

// export type RootData = {
// 	userSettings: Writable<UserSettings>;
// 	tauri: Tauri;
// 	metaData: pageMetaData;
// };

export async function load({ params }) {
    // appState
    const initialAppState = createInitialAppStateSnapshot();
    const appState = initAppState(initialAppState);

    try {
        if (isTauriHost()) {
            // 桌面：初始化本地数据库，Rust 核心可用则切换（不可用回退 TS 适配器）
            await Promise.all([preloadAssetConverter(), preloadPlatformInfo()]);
            await initializeDatabases({ logger: databaseLogger });
            const usingCore = await useCorePortsIfAvailable();
            console.log(
                `App initialized (domain ports: ${usingCore ? 'rust' : 'ts'}, pref: ${getPortPreference()})`
            );
        } else {
            // web：无本地数据库，端口指向服务端（在线-only）
            const config = getWebHostConfig();
            if (!config) {
                throw new Error(
                    'web 端需要配置服务端地址（VITE_COZY_SERVER_URL 或 localStorage cozy-reader:server-url）'
                );
            }
            setPorts(createRemotePorts(config));
            // 订阅服务端事件流：其他端的变更实时进入本地读模型
            subscribeRemoteEvents(config, domainEvents);
            console.log(`App initialized (domain ports: remote ${config.baseUrl})`);
        }
    } catch (error) {
        console.error('Failed to init App:', error);
        throw error;
    }

    const tauri = new Tauri();
    const userSettings = await loadUserSettings();
    // todo: remove this
    const readerSettings = await loadReaderSettings();
    // const appData = {
    // 	resources: await getResources(),
    // 	 fastLinks: await loadFastLinks()
    // };

    // // Awaited and will block initial render, but it is necessary in order to respect the user
    // // settings on telemetry.
    // const posthog = new PostHogWrapper();
    // const appSettings = await loadAppSettings();
    // initAnalyticsIfEnabled(appSettings, posthog);

    // const commandService = new CommandService();

    // const tokenMemoryService = new TokenMemoryService();
    // const httpClient = new HttpClient(window.fetch, PUBLIC_API_BASE_URL, tokenMemoryService.token);
    // const updaterService = new UpdaterService(tauri, posthog);
    // const promptService = new PromptService();

    // const userService = new UserService(httpClient, tokenMemoryService, posthog);

    // const projectsService = new ProjectsService(defaultPath, httpClient);

    // const gitConfig = new GitConfigService(tauri);
    // const secretsService = new RustSecretService(gitConfig);
    // const aiService = new AIService(gitConfig, secretsService, httpClient, tokenMemoryService);
    // const remotesService = new RemotesService();
    // const aiPromptService = new AIPromptService();
    // const lineManagerFactory = new LineManagerFactory();
    // const stackingLineManagerFactory = new StackingLineManagerFactory();
    // const fileService = new FileService(tauri);
    // const hooksService = new HooksService(tauri);
    // const settingsService = new SettingsService(tauri);
    // const githubAuthenticationService = new GitHubAuthenticationService(tauri);
    const metaData: pageMetaData = {
        title: 'Cozy Reader',
        description: 'Cozy Reader is a reader that reads books in a cozy environment.'
    };
    return {
        tauri,
        // appData,
        appState,
        userSettings,
        readerSettings,
        metaData
        // 	commandService,
        // 	tokenMemoryService,
        // 	appSettings,
        // 	cloud: httpClient,
        // 	projectsService,
        // 	updaterService,
        // 	promptService,
        // 	userService,
        // 	gitConfig,
        // 	aiService,
        // 	remotesService,
        // 	aiPromptService,
        // 	lineManagerFactory,
        // 	stackingLineManagerFactory,
        // 	secretsService,
        // 	posthog,
        // 	tauri,
        // 	fileService,
        // 	hooksService,
        // 	settingsService,
        // 	githubAuthenticationService
    };
}
