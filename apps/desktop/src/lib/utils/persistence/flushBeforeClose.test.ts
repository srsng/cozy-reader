import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPersistentWritable, flushSettingsBeforeClose } from '$lib/utils/persistence';

describe('flushSettingsBeforeClose', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('flushes dirty persistent stores and persists their pending values', async () => {
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined),
            flush: vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
        };
        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            debounceMs: 10000
        });
        store.set({ zoom: 1.5 });
        expect(store.isDirty()).toBe(true);

        await flushSettingsBeforeClose([{ name: 'readerSettings', flush: () => store.flush() }]);

        expect(adapter.save).toHaveBeenCalledOnce();
        expect(adapter.save).toHaveBeenCalledWith({ zoom: 1.5 });
        expect(adapter.flush).toHaveBeenCalledOnce();
        expect(store.isDirty()).toBe(false);
        expect(console.error).not.toHaveBeenCalled();
    });

    it('is a no-op for clean stores', async () => {
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue({ zoom: 1 }),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };
        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            debounceMs: 10000
        });

        await flushSettingsBeforeClose([{ name: 'userSettings', flush: () => store.flush() }]);

        expect(store.isDirty()).toBe(false);
        expect(adapter.save).not.toHaveBeenCalled();
        expect(console.error).not.toHaveBeenCalled();
    });

    it('cancels queued debounce saves when flushing', async () => {
        vi.useFakeTimers();
        const adapter = {
            load: vi.fn<() => Promise<unknown | undefined>>().mockResolvedValue(undefined),
            save: vi.fn<(_value: { zoom: number }) => Promise<void>>().mockResolvedValue(undefined)
        };
        const store = await createPersistentWritable({
            adapter,
            defaults: { zoom: 1 },
            debounceMs: 100
        });
        store.set({ zoom: 2 });

        await flushSettingsBeforeClose([{ name: 'readerSettings', flush: () => store.flush() }]);
        await vi.advanceTimersByTimeAsync(200);

        expect(adapter.save).toHaveBeenCalledOnce();
        expect(adapter.save).toHaveBeenCalledWith({ zoom: 2 });
    });

    it('keeps flushing remaining tasks when one fails', async () => {
        const failure = new Error('disk full');
        const failing = vi.fn<() => Promise<void>>().mockRejectedValue(failure);
        const succeeding = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

        await expect(
            flushSettingsBeforeClose([
                { name: 'userSettings', flush: failing },
                { name: 'readerSettings', flush: succeeding }
            ])
        ).resolves.toBeUndefined();

        expect(failing).toHaveBeenCalledOnce();
        expect(succeeding).toHaveBeenCalledOnce();
        expect(console.error).toHaveBeenCalledOnce();
        expect(console.error).toHaveBeenCalledWith(
            'Failed to flush userSettings before close:',
            failure
        );
    });

    it('resolves after timeout when a flush hangs, without blocking others', async () => {
        vi.useFakeTimers();
        const hanging = vi.fn<() => Promise<void>>().mockReturnValue(new Promise<void>(() => {}));
        const succeeding = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

        const pending = flushSettingsBeforeClose(
            [
                { name: 'userSettings', flush: hanging },
                { name: 'readerSettings', flush: succeeding }
            ],
            { timeoutMs: 3000 }
        );

        await vi.advanceTimersByTimeAsync(2999);
        expect(succeeding).toHaveBeenCalledOnce();

        await vi.advanceTimersByTimeAsync(1);
        await expect(pending).resolves.toBeUndefined();

        expect(console.error).toHaveBeenCalledOnce();
        expect(vi.mocked(console.error).mock.calls[0][0]).toBe(
            'Failed to flush userSettings before close:'
        );
        expect(String(vi.mocked(console.error).mock.calls[0][1])).toContain('timed out');
    });

    it('resolves even when every task fails or times out', async () => {
        vi.useFakeTimers();
        const failing = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('boom'));
        const hanging = vi.fn<() => Promise<void>>().mockReturnValue(new Promise<void>(() => {}));

        const pending = flushSettingsBeforeClose(
            [
                { name: 'userSettings', flush: failing },
                { name: 'readerSettings', flush: hanging }
            ],
            { timeoutMs: 50 }
        );

        await vi.advanceTimersByTimeAsync(50);
        await expect(pending).resolves.toBeUndefined();
        expect(console.error).toHaveBeenCalledTimes(2);
    });

    it('resolves immediately for an empty task list', async () => {
        await expect(flushSettingsBeforeClose([])).resolves.toBeUndefined();
        expect(console.error).not.toHaveBeenCalled();
    });

    it('clears timeout timers after a successful flush', async () => {
        vi.useFakeTimers();
        const succeeding = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

        await flushSettingsBeforeClose([{ name: 'userSettings', flush: succeeding }], {
            timeoutMs: 3000
        });

        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(5000);
        expect(console.error).not.toHaveBeenCalled();
    });
});
