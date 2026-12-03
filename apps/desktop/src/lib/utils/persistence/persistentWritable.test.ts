import { afterEach, describe, expect, it, vi } from 'vitest';
import { writable } from 'svelte/store';
import { createPersistentWritable, isPersistentWritable } from '$lib/utils/persistence';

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

    it('forceSave cancels the queued debounce save (TODO:51 regression)', async () => {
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
        await store.forceSave();
        await vi.advanceTimersByTimeAsync(100);

        expect(adapter.save).toHaveBeenCalledOnce();
        expect(adapter.save).toHaveBeenCalledWith({ zoom: 1.25 });
        expect(store.isDirty()).toBe(false);
    });

    it('keeps newer writes dirty and re-saves them when a save is in flight', async () => {
        vi.useFakeTimers();
        let resolveSave: (() => void) | undefined;
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi
                .fn<(_value: { zoom: number }) => Promise<void>>()
                .mockImplementationOnce(
                    () =>
                        new Promise<void>((resolve) => {
                            resolveSave = resolve;
                        })
                )
                .mockResolvedValue(undefined)
        };

        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            debounceMs: 100
        });

        store.set({ zoom: 1.5 });
        const inflight = store.flush();
        store.set({ zoom: 2 });
        resolveSave?.();
        await inflight;

        expect(store.isDirty()).toBe(true);
        expect(adapter.save).toHaveBeenCalledOnce();
        expect(adapter.save).toHaveBeenLastCalledWith({ zoom: 1.5 });

        await vi.advanceTimersByTimeAsync(100);
        expect(adapter.save).toHaveBeenCalledTimes(2);
        expect(adapter.save).toHaveBeenLastCalledWith({ zoom: 2 });
        expect(store.isDirty()).toBe(false);
    });

    it('runs migrate only on restored values and normalize on every commit', async () => {
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue({ zoom: 0.5 }),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };
        const migrate = vi.fn((value: unknown) => ({ zoom: (value as { zoom: number }).zoom }));
        const normalize = vi.fn((value: { zoom: number }) => ({ zoom: value.zoom * 2 }));

        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            migrate,
            normalize
        });

        expect(migrate).toHaveBeenCalledOnce();
        expect(normalize).toHaveBeenCalledOnce();
        expect(getStoreValue(store)).toEqual({ zoom: 1 });

        store.set({ zoom: 2 });
        expect(migrate).toHaveBeenCalledOnce();
        expect(normalize).toHaveBeenCalledTimes(2);
        expect(getStoreValue(store)).toEqual({ zoom: 4 });

        await store.flush();
        expect(migrate).toHaveBeenCalledOnce();
        expect(adapter.save).toHaveBeenCalledWith({ zoom: 4 });
    });

    it('forceSave writes even a clean snapshot', async () => {
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };

        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 }
        });

        expect(store.isDirty()).toBe(false);
        await store.forceSave();

        expect(adapter.save).toHaveBeenCalledOnce();
        expect(adapter.save).toHaveBeenCalledWith({ zoom: 1 });
    });

    it('resolves defaults functions, including async ones', async () => {
        const syncAdapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };
        const syncDefaults = vi.fn(() => ({ zoom: 3 }));
        const syncStore = await createPersistentWritable({
            adapter: syncAdapter,
            defaults: syncDefaults
        });

        expect(syncDefaults).toHaveBeenCalledOnce();
        expect(getStoreValue(syncStore)).toEqual({ zoom: 3 });
        expect(syncAdapter.save).not.toHaveBeenCalled();

        const asyncAdapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };
        const asyncDefaults = vi.fn(() => Promise.resolve({ zoom: 4 }));
        const asyncStore = await createPersistentWritable({
            adapter: asyncAdapter,
            defaults: asyncDefaults
        });

        expect(asyncDefaults).toHaveBeenCalledOnce();
        expect(getStoreValue(asyncStore)).toEqual({ zoom: 4 });
        expect(asyncStore.isDirty()).toBe(false);
        expect(asyncAdapter.save).not.toHaveBeenCalled();
    });

    it('isPersistentWritable distinguishes bare writables from persistent stores', async () => {
        const plain = writable({ zoom: 1 });
        expect(isPersistentWritable(plain)).toBe(false);

        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };
        const store = await createPersistentWritable({ adapter, defaults: { zoom: 1 } });
        expect(isPersistentWritable(store)).toBe(true);
    });
});
