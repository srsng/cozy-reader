import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPersistentWritable } from '$lib/utils/persistence';

function getStoreValue<T>(store: { subscribe(run: (value: T) => void): () => void }): T {
    let value: T | undefined;
    const unsubscribe = store.subscribe((current) => {
        value = current;
    });
    unsubscribe();
    return value as T;
}

describe('createPersistentWritable', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('restores defaults without persisting during initialization', async () => {
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };

        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 }
        });

        expect(getStoreValue(store)).toEqual({ zoom: 1 });
        expect(adapter.load).toHaveBeenCalledOnce();
        expect(adapter.save).not.toHaveBeenCalled();
        expect(store.isDirty()).toBe(false);
    });

    it('debounces persistence after explicit writes', async () => {
        vi.useFakeTimers();
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue({ zoom: 1 }),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };

        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            debounceMs: 100
        });

        store.set({ zoom: 1.25 });

        expect(store.isDirty()).toBe(true);
        expect(adapter.save).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(99);
        expect(adapter.save).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(adapter.save).toHaveBeenCalledWith({ zoom: 1.25 });
        expect(store.isDirty()).toBe(false);
    });

    it('flushes pending persistence immediately', async () => {
        vi.useFakeTimers();
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue({ zoom: 1 }),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };

        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            debounceMs: 100
        });

        store.set({ zoom: 1.5 });
        await store.flush();
        await vi.advanceTimersByTimeAsync(100);

        expect(adapter.save).toHaveBeenCalledOnce();
        expect(adapter.save).toHaveBeenCalledWith({ zoom: 1.5 });
        expect(store.isDirty()).toBe(false);
    });

    it('reports debounced persistence failures and keeps dirty state', async () => {
        vi.useFakeTimers();
        const error = new Error('save failed');
        const onSaveError = vi.fn();
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue({ zoom: 1 }),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockRejectedValue(error)
        };

        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            debounceMs: 100,
            onSaveError
        });

        store.set({ zoom: 2 });
        await vi.advanceTimersByTimeAsync(100);

        expect(onSaveError).toHaveBeenCalledWith(error);
        expect(store.isDirty()).toBe(true);
    });
});
