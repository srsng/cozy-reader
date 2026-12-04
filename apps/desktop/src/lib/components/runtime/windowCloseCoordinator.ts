import type { PendingPersistenceManager } from '$lib/utils/persistence';

export type CloseWithPendingFlushDeps = {
    pendingManager: PendingPersistenceManager;
    saveWindowState(): Promise<void>;
    closeWindow(): Promise<void>;
    reportError(error: unknown): void;
};

/**
 * 执行“关闭前保存”流程。
 *
 * 这里不直接依赖 Svelte 或 Tauri，便于单元测试；WindowRuntime 只负责
 * preventDefault、allowClose 和具体窗口 API。
 */
export async function runCloseWithPendingFlush({
    pendingManager,
    saveWindowState,
    closeWindow,
    reportError
}: CloseWithPendingFlushDeps): Promise<void> {
    try {
        await pendingManager.flushAll('app-close');

        // manager 正常返回后仍要求全局无 pending，避免 source flush 后又产生
        // 新快照时窗口继续关闭。
        if (pendingManager.hasPending()) {
            throw new Error('Pending persistence remained after app-close flush');
        }

        await saveWindowState();
        await closeWindow();
    } catch (error) {
        reportError(error);
    }
}
