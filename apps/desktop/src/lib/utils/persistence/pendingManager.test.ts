import { describe, expect, it, vi } from 'vitest';
import {
    createPendingPersistenceManager,
    PendingFlushError,
    type PendingSaveSource
} from '$lib/utils/persistence';

function createSource(options: {
    id: string;
    pending: () => boolean;
    flush?: PendingSaveSource['flush'];
}): PendingSaveSource {
    return {
        id: options.id,
        hasPending: options.pending,
        flush: options.flush ?? vi.fn(async () => {})
    };
}

describe('createPendingPersistenceManager', () => {
    it('rejects duplicate source ids', () => {
        const manager = createPendingPersistenceManager();
        const first = createSource({ id: 'settings.user', pending: () => false });
        const second = createSource({ id: 'settings.user', pending: () => false });

        manager.register(first);

        expect(() => manager.register(second)).toThrow('settings.user');
    });

    it('flushes pending sources and skips sources without pending work', async () => {
        const manager = createPendingPersistenceManager();
        let dirty = true;
        const dirtyFlush = vi.fn(async () => {
            dirty = false;
        });
        const cleanFlush = vi.fn(async () => {});

        manager.register(
            createSource({
                id: 'settings.user',
                pending: () => dirty,
                flush: dirtyFlush
            })
        );
        manager.register(
            createSource({
                id: 'reader.settings',
                pending: () => false,
                flush: cleanFlush
            })
        );

        const report = await manager.flushAll('app-close');

        expect(dirtyFlush).toHaveBeenCalledWith({ reason: 'app-close' });
        expect(cleanFlush).not.toHaveBeenCalled();
        expect(report).toMatchObject({
            reason: 'app-close',
            passes: 1,
            flushed: ['settings.user'],
            skipped: ['reader.settings'],
            failed: []
        });
    });

    it('flushes every pending source before rejecting failures', async () => {
        const manager = createPendingPersistenceManager();
        const error = new Error('save failed');
        const successfulFlush = vi.fn(async () => {});
        const failedFlush = vi.fn(async () => {
            throw error;
        });

        manager.register(
            createSource({
                id: 'settings.user',
                pending: () => true,
                flush: failedFlush
            })
        );
        manager.register(
            createSource({
                id: 'reader.progress',
                pending: () => true,
                flush: successfulFlush
            })
        );

        await expect(manager.flushAll('app-close')).rejects.toMatchObject({
            report: {
                reason: 'app-close',
                flushed: ['reader.progress'],
                failed: [{ id: 'settings.user', error }]
            }
        });
        expect(successfulFlush).toHaveBeenCalledOnce();
    });

    it('reuses the in-flight flush promise for repeated flushAll calls', async () => {
        const manager = createPendingPersistenceManager();
        let resolveFlush: (() => void) | undefined;
        let pending = true;
        const flush = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    resolveFlush = () => {
                        pending = false;
                        resolve();
                    };
                })
        );

        manager.register(createSource({ id: 'settings.user', pending: () => pending, flush }));

        const first = manager.flushAll('app-close');
        const second = manager.flushAll('manual');

        expect(first).toBe(second);
        expect(flush).toHaveBeenCalledOnce();

        resolveFlush?.();
        const report = await second;
        expect(report.reason).toBe('app-close');
    });

    it('continues flushing until pending sources are stable', async () => {
        const manager = createPendingPersistenceManager();
        let pending = true;
        const flush = vi.fn(async () => {
            pending = flush.mock.calls.length < 2;
        });

        manager.register(createSource({ id: 'reader.progress', pending: () => pending, flush }));

        const report = await manager.flushAll('app-close');

        expect(flush).toHaveBeenCalledTimes(2);
        expect(report.passes).toBe(2);
        expect(report.flushed).toEqual(['reader.progress']);
        expect(manager.hasPending()).toBe(false);
    });

    it('rejects when pending work does not stabilize within the configured pass limit', async () => {
        const manager = createPendingPersistenceManager({ maxFlushPasses: 2 });
        const flush = vi.fn(async () => {});

        manager.register(createSource({ id: 'reader.progress', pending: () => true, flush }));

        await expect(manager.flushAll('app-close')).rejects.toBeInstanceOf(PendingFlushError);
        await expect(manager.flushAll('app-close')).rejects.toMatchObject({
            report: {
                passes: 2,
                failed: [{ id: 'reader.progress' }]
            }
        });
    });

    it('does not flush unregistered sources', async () => {
        const manager = createPendingPersistenceManager();
        const flush = vi.fn(async () => {});
        const unregister = manager.register(
            createSource({ id: 'settings.user', pending: () => true, flush })
        );

        unregister();

        const report = await manager.flushAll('app-close');

        expect(flush).not.toHaveBeenCalled();
        expect(report.flushed).toEqual([]);
    });
});
