import { describe, expect, it, vi } from 'vitest';
import { createLazyStorePersistenceAdapter } from '$lib/utils/persistence/adapters';

describe('createLazyStorePersistenceAdapter', () => {
    it('maps missing values to undefined', async () => {
        const store = {
            get: vi.fn<(_key: string) => Promise<unknown>>().mockResolvedValue(null),
            set: vi.fn<(_key: string, _value: unknown) => Promise<void>>(),
            save: vi.fn<() => Promise<void>>()
        };

        const adapter = createLazyStorePersistenceAdapter<{ zoom: number }>({
            key: 'settings',
            store
        });

        await expect(adapter.load()).resolves.toBeUndefined();
        expect(store.get).toHaveBeenCalledWith('settings');
    });

    it('writes the configured key and flushes the backing store separately', async () => {
        const store = {
            get: vi.fn<(_key: string) => Promise<unknown>>().mockResolvedValue(undefined),
            set: vi.fn<(_key: string, _value: unknown) => Promise<void>>().mockResolvedValue(),
            save: vi.fn<() => Promise<void>>().mockResolvedValue()
        };

        const adapter = createLazyStorePersistenceAdapter<{ zoom: number }>({
            key: 'settings',
            store
        });

        await adapter.save({ zoom: 1.25 });
        expect(store.set).toHaveBeenCalledWith('settings', { zoom: 1.25 });
        expect(store.save).not.toHaveBeenCalled();

        await adapter.flush?.();
        expect(store.save).toHaveBeenCalledOnce();
    });
});
