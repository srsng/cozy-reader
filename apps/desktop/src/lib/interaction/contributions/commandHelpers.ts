import type { UserSettings } from '$lib/settings';
import type { Writable } from 'svelte/store';
import type { CommandContext } from './commandContext';

export const MIN_ZOOM = 0.375;
export const MAX_ZOOM = 4;
export const DEFAULT_ZOOM = 1;
export const ZOOM_STEP = 0.0625;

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

/** 更新用户设置 store。 */
export function updateSettings(
    context: CommandContext,
    mutator: (settings: UserSettings) => void
): void {
    updateStore(context.userSettings, mutator);
}

/** 将缩放值限制在允许范围内。 */
export function clampZoom(value: number): number {
    return Math.min(Math.max(value, MIN_ZOOM), MAX_ZOOM);
}

/** 将应用缩放值写入根元素字号。 */
export function setDomZoom(value: number): void {
    if (typeof document === 'undefined') return;
    document.documentElement.style.fontSize = `${value}rem`;
}

/** 同步更新 DOM 缩放和用户设置。 */
export function setZoom(context: CommandContext, value: number): void {
    const zoom = clampZoom(value);
    setDomZoom(zoom);
    updateSettings(context, (settings) => {
        settings.base.zoom = zoom;
    });
}
