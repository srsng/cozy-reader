import { writable, type Writable } from 'svelte/store';
import type { PersistentWritable, PersistentWritableOptions } from './types';

async function resolveDefaults<T>(defaults: T | (() => T | Promise<T>)): Promise<T> {
    return typeof defaults === 'function' ? await (defaults as () => T | Promise<T>)() : defaults;
}

/**
 * 创建一个从 adapter 恢复初始值、并在显式 set/update 后写回的 writable。
 *
 * 恢复阶段不会标记 dirty，也不会把 normalize 后的值立即保存回去。这样可以
 * 避免启动时只读迁移或默认值补全意外改写用户文件。
 */
export async function createPersistentWritable<T>(
    options: PersistentWritableOptions<T>
): Promise<PersistentWritable<T>> {
    const restored = await options.adapter.load();
    const defaultValue = await resolveDefaults(options.defaults);
    const initialValue =
        restored === undefined
            ? defaultValue
            : options.migrate
              ? options.migrate(restored)
              : (restored as T);
    let currentValue = options.normalize ? options.normalize(initialValue) : initialValue;
    let dirty = false;
    // 保存异步进行时仍可能发生新写入；version 用来识别刚保存的是不是最新快照。
    let version = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlightSave: Promise<void> | undefined;

    const store = writable<T>(currentValue);

    function clearPendingSave(): void {
        if (!timer) return;
        clearTimeout(timer);
        timer = undefined;
    }

    function scheduleSave(): void {
        clearPendingSave();
        timer = setTimeout(() => {
            timer = undefined;
            void flush().catch((error) => {
                options.onSaveError?.(error);
            });
        }, options.debounceMs ?? 0);
    }

    function commit(value: T): void {
        // 只有显式 set/update 才进入 dirty 状态。恢复和订阅初始值都不会触发保存。
        currentValue = options.normalize ? options.normalize(value) : value;
        dirty = true;
        version += 1;
        store.set(currentValue);
        scheduleSave();
    }

    async function saveCurrent(saveOptions: { force: boolean }): Promise<void> {
        clearPendingSave();
        let forceNextSave = saveOptions.force;

        while (true) {
            if (inFlightSave) {
                await inFlightSave;
                continue;
            }

            if (!forceNextSave && !dirty) return;

            const savedVersion = version;
            forceNextSave = false;
            const save = optionsAdapterSave(currentValue);
            inFlightSave = save;

            try {
                await save;
            } catch (error) {
                dirty = true;
                throw error;
            } finally {
                if (inFlightSave === save) {
                    inFlightSave = undefined;
                }
            }

            // 保存期间如果没有新写入，dirty 可以清掉；否则继续保存最新值。
            if (savedVersion === version) {
                dirty = false;
                return;
            }
        }
    }

    async function optionsAdapterSave(value: T): Promise<void> {
        // adapter.save 写入值，adapter.flush 负责底层介质的显式落盘。
        await options.adapter.save(value);
        await options.adapter.flush?.();
    }

    async function flush(): Promise<void> {
        await saveCurrent({ force: false });
    }

    return {
        subscribe: store.subscribe,
        set(value) {
            commit(value);
        },
        update(updater) {
            commit(updater(currentValue));
        },
        flush,
        async forceSave() {
            await saveCurrent({ force: true });
        },
        isDirty() {
            return dirty || inFlightSave !== undefined;
        }
    };
}

/**
 * 判断 store 是否具备持久化钩子（flush/isDirty），用于装配层区分
 * createPersistentWritable 产物与裸 writable。
 */
export function isPersistentWritable<T>(store: Writable<T>): store is PersistentWritable<T> {
    const candidate = store as Partial<PersistentWritable<T>>;
    return typeof candidate.flush === 'function' && typeof candidate.isDirty === 'function';
}
