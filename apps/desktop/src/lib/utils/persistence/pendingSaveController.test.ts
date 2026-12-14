import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    createPendingPersistenceManager,
    createPendingSaveController,
    registerPersistentWritable
} from '$lib/utils/persistence';
import type { PersistentWritable } from './types';

describe('createPendingSaveController', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('debounces saves and persists only the latest value for the same key', async () => {
        vi.useFakeTimers();
        const save = vi.fn<(_key: string, _value: number, _context: unknown) => Promise<void>>();
        save.mockResolvedValue(undefined);
        const controller = createPendingSaveController<string, number>({
            debounceMs: 100,
            save
        });

        controller.schedule('book-1', 1);
        controller.schedule('book-1', 2);

        expect(controller.getPending('book-1')).toBe(2);
        expect(controller.getPending('book-2')).toBeUndefined();
        expect(controller.hasPending()).toBe(true);
        await vi.advanceTimersByTimeAsync(99);
        expect(save).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);

        expect(save).toHaveBeenCalledOnce();
        expect(save).toHaveBeenCalledWith('book-1', 2, { reason: 'debounce' });
        expect(controller.getPending('book-1')).toBeUndefined();
        expect(controller.hasPending()).toBe(false);
    });

    it('flushes all pending keys immediately and cancels scheduled timers', async () => {
        vi.useFakeTimers();
        const save = vi.fn<(_key: string, _value: number, _context: unknown) => Promise<void>>();
        save.mockResolvedValue(undefined);
        const controller = createPendingSaveController<string, number>({
            debounceMs: 100,
            save
        });

        controller.schedule('book-1', 1);
        controller.schedule('book-2', 2);

        await controller.flush({ reason: 'app-close' });
        await vi.advanceTimersByTimeAsync(100);

        expect(save).toHaveBeenCalledTimes(2);
        expect(save).toHaveBeenCalledWith('book-1', 1, { reason: 'app-close' });
        expect(save).toHaveBeenCalledWith('book-2', 2, { reason: 'app-close' });
        expect(controller.hasPending()).toBe(false);
    });

    it('keeps failed background saves pending for later retry', async () => {
        vi.useFakeTimers();
        const error = new Error('save failed');
        const onSaveError = vi.fn();
        const save = vi
            .fn<(_key: string, _value: number, _context: unknown) => Promise<void>>()
            .mockRejectedValueOnce(error)
            .mockResolvedValueOnce(undefined);
        const controller = createPendingSaveController<string, number>({
            debounceMs: 100,
            save,
            onSaveError
        });

        controller.schedule('book-1', 1);
        await vi.advanceTimersByTimeAsync(100);

        expect(onSaveError).toHaveBeenCalledWith(error, 'book-1');
        expect(controller.hasPending()).toBe(true);

        await controller.flush({ reason: 'manual' });

        expect(save).toHaveBeenLastCalledWith('book-1', 1, { reason: 'manual' });
        expect(controller.hasPending()).toBe(false);
    });

    it('waits for in-flight saves before reporting clean state', async () => {
        vi.useFakeTimers();
        let resolveSave: (() => void) | undefined;
        const save = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    resolveSave = resolve;
                })
        );
        const controller = createPendingSaveController<string, number>({
            debounceMs: 100,
            save
        });

        controller.schedule('book-1', 1);
        await vi.advanceTimersByTimeAsync(100);

        expect(controller.hasPending()).toBe(true);
        const flush = controller.flush({ reason: 'app-close' });

        resolveSave?.();
        await flush;

        expect(controller.hasPending()).toBe(false);
    });

    it('saves a newer value scheduled while an older value is in flight', async () => {
        vi.useFakeTimers();
        let resolveFirst: (() => void) | undefined;
        const save = vi.fn((_key: string, _value: number) => {
            if (_value === 1) {
                return new Promise<void>((resolve) => {
                    resolveFirst = resolve;
                });
            }

            return Promise.resolve();
        });
        const controller = createPendingSaveController<string, number>({
            debounceMs: 100,
            save
        });

        controller.schedule('book-1', 1);
        await vi.advanceTimersByTimeAsync(100);
        controller.schedule('book-1', 2);

        const flush = controller.flush({ reason: 'app-close' });
        resolveFirst?.();
        await flush;

        expect(save).toHaveBeenCalledWith('book-1', 1, { reason: 'debounce' });
        expect(save).toHaveBeenCalledWith('book-1', 2, { reason: 'app-close' });
        expect(controller.hasPending()).toBe(false);
    });

    it('cancels only the requested key', async () => {
        vi.useFakeTimers();
        const save = vi.fn<(_key: string, _value: number, _context: unknown) => Promise<void>>();
        save.mockResolvedValue(undefined);
        const controller = createPendingSaveController<string, number>({
            debounceMs: 100,
            save
        });

        controller.schedule('book-1', 1);
        controller.schedule('book-2', 2);

        controller.cancel('book-1');
        await vi.advanceTimersByTimeAsync(100);

        expect(save).toHaveBeenCalledOnce();
        expect(save).toHaveBeenCalledWith('book-2', 2, { reason: 'debounce' });
    });

    it('requires cancelAll to cancel every pending key', async () => {
        vi.useFakeTimers();
        const save = vi.fn<(_key: string, _value: number, _context: unknown) => Promise<void>>();
        save.mockResolvedValue(undefined);
        const controller = createPendingSaveController<string, number>({
            debounceMs: 100,
            save
        });

        controller.schedule('book-1', 1);
        controller.schedule('book-2', 2);

        controller.cancelAll();
        await vi.advanceTimersByTimeAsync(100);

        expect(save).not.toHaveBeenCalled();
        expect(controller.hasPending()).toBe(false);
    });
});

describe('registerPersistentWritable', () => {
    it('registers a persistent writable as a pending save source', async () => {
        const manager = createPendingPersistenceManager();
        let dirty = true;
        const store = {
            isDirty: vi.fn(() => dirty),
            flush: vi.fn(async () => {
                dirty = false;
            }),
            forceSave: vi.fn(async () => {}),
            subscribe: vi.fn(),
            set: vi.fn(),
            update: vi.fn()
        } as unknown as PersistentWritable<{ zoom: number }>;

        registerPersistentWritable(manager, {
            id: 'settings.user',
            store
        });

        const report = await manager.flushAll('manual');

        expect(store.flush).toHaveBeenCalledOnce();
        expect(report.flushed).toEqual(['settings.user']);
    });
});
