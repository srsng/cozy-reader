import { canGoBack, goBack, goBgSettings, goHome, goSettings } from '$lib/utils/route.svelte';
import { saveUserSettingsManually } from '$lib/stores/userSettings';
import { setAppCommandPaletteOpen, toggleAppCommandPaletteOpen } from '$lib/stores/appState';
import type { UserSettings } from '$lib/settings';
import { createSettingsCommandPort } from '$lib/settings/commandPortAdapter';
import type { AppState } from '$lib/state/app-state';
import type { Writable } from 'svelte/store';
import type { AppShellCommandActions, CommandContext } from '$lib/interaction/contributions';
import type { ContextKeyService } from '$lib/interaction/kernel/context';
import { isTauriHost } from '$lib/platform/host';
import { openMainWindowDevtools } from '$lib/apis/devtools';

type CreateDefaultCommandContextOptions = {
    appState: Writable<AppState>;
    contextKeys: ContextKeyService;
    userSettings: Writable<UserSettings>;
};

/** 恢复主窗口状态。 */
async function restoreAppWindowState() {
    if (!isTauriHost()) return;
    const { restoreStateCurrent, StateFlags } = await import('@tauri-apps/plugin-window-state');
    return restoreStateCurrent(StateFlags.ALL);
}

/** 保存主窗口状态。 */
async function saveAppWindowState() {
    if (!isTauriHost()) return;
    const { saveWindowState, StateFlags } = await import('@tauri-apps/plugin-window-state');
    return saveWindowState(StateFlags.ALL);
}

/** 桌面窗口句柄；web 端无原生窗口，动作降级为 no-op。 */
async function mainWindow() {
    if (!isTauriHost()) return null;
    const { Window } = await import('@tauri-apps/api/window');
    return new Window('main');
}

/** 基于 AppState store 装配 app-shell ephemeral UI 窄端口。 */
function createAppShellCommandActions(appState: Writable<AppState>): AppShellCommandActions {
    return {
        isCommandPaletteOpen() {
            let open = false;
            const unsubscribe = appState.subscribe((state) => {
                open = state.ui.commandPaletteOpen;
            });
            unsubscribe();
            return open;
        },
        setCommandPaletteOpen(open) {
            setAppCommandPaletteOpen(appState, open);
        },
        toggleCommandPaletteOpen() {
            toggleAppCommandPaletteOpen(appState);
        }
    };
}

/** 创建 app scope 命令默认运行上下文。 */
export function createDefaultCommandContext({
    appState,
    contextKeys,
    userSettings
}: CreateDefaultCommandContextOptions): CommandContext {
    return {
        appShell: createAppShellCommandActions(appState),
        contextKeys,
        navigation: {
            back: goBack,
            backgroundSettings: goBgSettings,
            canGoBack,
            home: goHome,
            settings: goSettings
        },
        settings: createSettingsCommandPort({ userSettings }),
        window: {
            close: async () => {
                await (await mainWindow())?.close();
            },
            maximize: async () => {
                await (await mainWindow())?.toggleMaximize();
            },
            minimize: async () => {
                await (await mainWindow())?.minimize();
            },
            refresh: async () => {
                await saveUserSettingsManually(userSettings);
                await saveAppWindowState();
                window.location.reload();
            },
            requestUserAttention: async () => {
                const w = await mainWindow();
                if (!w) return;
                const { UserAttentionType } = await import('@tauri-apps/api/window');
                await w.requestUserAttention(UserAttentionType.Informational);
            },
            restoreState: restoreAppWindowState,
            saveState: saveAppWindowState,
            setAlwaysOnTop: async (value: boolean) => {
                await (await mainWindow())?.setAlwaysOnTop(value);
            },
            toggleDevtools: openMainWindowDevtools,
            toggleFullscreen: async () => {
                if (document.fullscreenElement) {
                    await document.exitFullscreen();
                    return;
                }

                await document.documentElement.requestFullscreen();
            }
        }
    };
}
