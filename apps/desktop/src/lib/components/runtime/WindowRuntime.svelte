<script lang="ts" module>
    import { onMount } from 'svelte';
    import type { UnlistenFn } from '@tauri-apps/api/event';
    import { isTauriHost } from '$lib/platform/host';
    import {
        APP_STATE,
        setAppWindowDevtoolsAvailable,
        setAppWindowFullscreen
    } from '$lib/stores/appState';
    import { USER_SETTINGS } from '$lib/stores/userSettings';
    import { PENDING_PERSISTENCE_MANAGER } from '$lib/stores/pendingPersistence';
    import { inject } from '$lib/utils/context';
    import { devtoolsAvailable } from '$lib/apis/devtools';
    import { toast } from 'svelte-sonner';
    import { runCloseWithPendingFlush } from './windowCloseCoordinator';

    async function restoreAppWindowState() {
        if (!isTauriHost()) return;
        const { restoreStateCurrent, StateFlags } = await import('@tauri-apps/plugin-window-state');
        return restoreStateCurrent(StateFlags.ALL);
    }

    async function saveAppWindowState() {
        if (!isTauriHost()) return;
        const { saveWindowState, StateFlags } = await import('@tauri-apps/plugin-window-state');
        return saveWindowState(StateFlags.ALL);
    }
</script>

<script lang="ts">
    const userSettings = inject(USER_SETTINGS);
    const appState = inject(APP_STATE);
    const pendingPersistenceManager = inject(PENDING_PERSISTENCE_MANAGER);

    function syncFullscreenContext() {
        const fullscreen = Boolean(document.fullscreenElement);
        setAppWindowFullscreen(appState, fullscreen);
    }

    onMount(() => {
        let disposed = false;
        let unlistenCloseRequested: UnlistenFn | undefined;

        // web 端无原生窗口：只做全屏上下文同步 + 离开前 flush
        if (!isTauriHost()) {
            syncFullscreenContext();
            document.addEventListener('fullscreenchange', syncFullscreenContext);
            const flushOnLeave = () => {
                void pendingPersistenceManager.flushAll('app-close').catch((error) => {
                    console.error('Failed to flush pending data before unload:', error);
                });
            };
            window.addEventListener('beforeunload', flushOnLeave);
            return () => {
                document.removeEventListener('fullscreenchange', syncFullscreenContext);
                window.removeEventListener('beforeunload', flushOnLeave);
            };
        }

        let appWindow: import('@tauri-apps/api/window').Window;
        void (async () => {
            const { Window } = await import('@tauri-apps/api/window');
            appWindow = new Window('main');
            await appWindow.setAlwaysOnTop($userSettings.base.alwaysOnTop);
        })();
        void restoreAppWindowState();
        void devtoolsAvailable()
            .then((canOpenDevtools) => {
                setAppWindowDevtoolsAvailable(appState, canOpenDevtools);
            })
            .catch((error) => {
                console.error('Failed to detect devtools availability:', error);
                setAppWindowDevtoolsAvailable(appState, false);
            });
        syncFullscreenContext();
        document.addEventListener('fullscreenchange', syncFullscreenContext);

        // 事件名必须是完整的 'tauri://close-requested'（TauriEvent 常量值）：
        // Rust 侧按事件名精确匹配，旧的裸名 'close-requested' 监听器永远收不到
        // 事件，也不会触发 prevent_close。注册该监听后，Rust 在关闭前
        // prevent_close 挂起原生关闭，等 JS 处理完再显式 close() 真正关窗；
        // 那时监听器已卸载，Rust 直接放行，不会死循环。
        // 不用 onCloseRequested() 包装：它结束后调 destroy()，而本应用
        // capabilities 只授权了 core:window:allow-close，没有 allow-destroy。
        // 按钮命令 appWindow.close() 与系统关闭按钮走同一条 close-requested
        // 路径，flush 挂在这里即可覆盖两条路径。
        let closing = false;

        async function handleCloseRequested() {
            // 重入保护：close() 会再次派发 close-requested，卸载监听是异步的，
            // 若第二次事件先到达，直接放行避免递归 flush。
            if (closing) return;
            closing = true;
            try {
                // 关闭前先统一 flush 所有 pending 保存源；失败时保持窗口打开。
                await runCloseWithPendingFlush({
                    pendingManager: pendingPersistenceManager,
                    saveWindowState: saveAppWindowState,
                    closeWindow: async () => {
                        // 先等卸载完成再 close：unlisten 的 IPC 先于 close 的 IPC
                        // 到达 Rust，处理 close 时已无 JS 监听器，不再 prevent_close，
                        // 本次 close 直接完成真正关窗，不会递归触发本 handler。
                        const unlisten = unlistenCloseRequested;
                        unlistenCloseRequested = undefined;
                        try {
                            await unlisten?.();
                        } catch (error) {
                            console.error('Failed to unlisten window close listener:', error);
                        }
                        try {
                            await appWindow.close();
                        } catch (error) {
                            // close 失败时恢复监听，避免后续关闭请求无人处理；
                            // 继续抛出，让协调器保持窗口打开并提示用户。
                            console.error('Failed to close window:', error);
                            registerCloseListener();
                            throw error;
                        }
                    },
                    reportError: (error) => {
                        console.error('Failed to save pending data before close:', error);
                        toast.error('关闭前保存失败', {
                            description: '仍有数据未能保存，应用已保持打开。'
                        });
                    }
                });
            } finally {
                closing = false;
            }
        }

        function registerCloseListener() {
            void import('@tauri-apps/api/event')
                .then(({ listen }) =>
                    listen('tauri://close-requested', () => handleCloseRequested(), {
                        target: { kind: 'Window', label: 'main' }
                    })
                )
                .then((unlisten) => {
                    if (disposed) {
                        unlisten();
                        return;
                    }

                    unlistenCloseRequested = unlisten;
                })
                .catch((error) => {
                    console.error('Failed to register window close listener:', error);
                });
        }

        registerCloseListener();

        return () => {
            disposed = true;
            document.removeEventListener('fullscreenchange', syncFullscreenContext);
            unlistenCloseRequested?.();
        };
    });
</script>
