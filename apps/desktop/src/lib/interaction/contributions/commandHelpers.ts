import type { Writable } from 'svelte/store';

/** 同步读取 Svelte store 当前值。 */
export function getStoreValue<T>(store: Writable<T>): T {
    let value: T | undefined;
    const unsubscribe = store.subscribe((currentValue) => {
        value = currentValue;
    });
    unsubscribe();
    return value as T;
}

/** 基于结构化克隆更新 store，避免原地修改当前值。 */
export function updateStore<T>(store: Writable<T>, mutator: (draft: T) => void): void {
    store.update((currentValue) => {
        const nextValue = structuredClone(currentValue);
        mutator(nextValue);
        return nextValue;
    });
}
