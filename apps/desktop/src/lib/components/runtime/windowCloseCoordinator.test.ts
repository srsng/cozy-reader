import { describe, expect, it, vi } from 'vitest';
import type { PendingFlushReport, PendingPersistenceManager } from '$lib/utils/persistence';
import { runCloseWithPendingFlush } from './windowCloseCoordinator';

function createManager(options: {
    flushAll: PendingPersistenceManager['flushAll'];
    hasPending?: PendingPersistenceManager['hasPending'];
}): PendingPersistenceManager {
    return {
        register: vi.fn(),
        getPendingSources: vi.fn(() => []),
        hasPending: options.hasPending ?? vi.fn(() => false),
        flushAll: options.flushAll
    };
}

describe('runCloseWithPendingFlush', () => {
    it('flushes pending persistence before saving window state and closing', async () => {
        const report: PendingFlushReport = {
            reason: 'app-close',
            passes: 1,
            flushed: ['settings.user'],
            skipped: [],
            failed: []
        };
        const manager = createManager({
            flushAll: vi.fn(async () => report)
        });
        const saveWindowState = vi.fn(async () => {});
        const closeWindow = vi.fn(async () => {});
        const reportError = vi.fn();

        await runCloseWithPendingFlush({
            pendingManager: manager,
            saveWindowState,
            closeWindow,
            reportError
        });

        expect(manager.flushAll).toHaveBeenCalledWith('app-close');
        expect(saveWindowState).toHaveBeenCalledOnce();
        expect(closeWindow).toHaveBeenCalledOnce();
        expect(reportError).not.toHaveBeenCalled();
    });

    it('keeps the window open when pending persistence flush fails', async () => {
        const error = new Error('flush failed');
        const manager = createManager({
            flushAll: vi.fn(async () => {
                throw error;
            })
        });
        const saveWindowState = vi.fn(async () => {});
        const closeWindow = vi.fn(async () => {});
        const reportError = vi.fn();

        await runCloseWithPendingFlush({
            pendingManager: manager,
            saveWindowState,
            closeWindow,
            reportError
        });

        expect(saveWindowState).not.toHaveBeenCalled();
        expect(closeWindow).not.toHaveBeenCalled();
        expect(reportError).toHaveBeenCalledWith(error);
    });

    it('keeps the window open if pending work remains after flush', async () => {
        const report: PendingFlushReport = {
            reason: 'app-close',
            passes: 1,
            flushed: ['settings.user'],
            skipped: [],
            failed: []
        };
        const manager = createManager({
            flushAll: vi.fn(async () => report),
            hasPending: vi.fn(() => true)
        });
        const saveWindowState = vi.fn(async () => {});
        const closeWindow = vi.fn(async () => {});
        const reportError = vi.fn();

        await runCloseWithPendingFlush({
            pendingManager: manager,
            saveWindowState,
            closeWindow,
            reportError
        });

        expect(saveWindowState).not.toHaveBeenCalled();
        expect(closeWindow).not.toHaveBeenCalled();
        expect(reportError).toHaveBeenCalledOnce();
    });
});
