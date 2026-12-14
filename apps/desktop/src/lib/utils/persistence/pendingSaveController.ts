import type {
    PendingFlushContext,
    PendingSaveController,
    PendingSaveControllerOptions
} from './types';

type PendingEntry<TValue> = {
    /** 当前 key 的最后一次运行时快照。 */
    value: TValue;
    /** value 是否尚未成功写入。 */
    dirty: boolean;
    /** 正常运行时的防抖保存 timer。 */
    timer?: ReturnType<typeof setTimeout>;
    /** 当前 key 正在进行的保存任务。 */
    inFlight?: Promise<void>;
};

/**
 * 创建 keyed 最终快照保存控制器。
 *
 * 同一个 key 的多次 schedule 只保留最后一次 value；不同 key 独立保存。
 * `flush()` 会进入 drain 模式，持续保存直到所有 key 都没有 dirty 快照。
 */
export function createPendingSaveController<TKey, TValue>(
    options: PendingSaveControllerOptions<TKey, TValue>
): PendingSaveController<TKey, TValue> {
    const entries = new Map<TKey, PendingEntry<TValue>>();

    function clearTimer(entry: PendingEntry<TValue>): void {
        if (!entry.timer) return;
        clearTimeout(entry.timer);
        entry.timer = undefined;
    }

    function scheduleTimer(key: TKey, entry: PendingEntry<TValue>): void {
        clearTimer(entry);
        entry.timer = setTimeout(() => {
            entry.timer = undefined;
            // 后台防抖保存失败不抛到事件循环外，但必须保留 dirty，
            // 后续 manual/app-close flush 仍能重试。
            void performSave(key, { reason: 'debounce' }, false).catch((error) => {
                options.onSaveError?.(error, key);
            });
        }, options.debounceMs);
    }

    async function waitForInFlight(
        key: TKey,
        entry: PendingEntry<TValue>,
        drain: boolean
    ): Promise<boolean> {
        if (!entry.inFlight) return false;

        await entry.inFlight;

        const latest = entries.get(key);
        if (!latest) return true;

        if (!drain && latest.dirty) {
            // 普通防抖保存只处理当前这轮；保存期间产生的新快照重新防抖。
            scheduleTimer(key, latest);
        }

        return true;
    }

    async function performSave(
        key: TKey,
        context: PendingFlushContext,
        drain: boolean
    ): Promise<void> {
        while (true) {
            const entry = entries.get(key);
            if (!entry) return;

            clearTimer(entry);

            if (await waitForInFlight(key, entry, drain)) {
                // app-close/manual flush 需要 drain 到稳定；普通 debounce 等下一次 timer。
                if (drain) continue;
                return;
            }

            if (!entry.dirty) {
                entries.delete(key);
                return;
            }

            const value = entry.value;
            // 先标记为 clean；如果 save 期间又 schedule 同 key，新 schedule 会重新置 dirty。
            entry.dirty = false;
            const inFlight = options.save(key, value, context);
            entry.inFlight = inFlight;

            try {
                await inFlight;
            } catch (error) {
                // 保存失败时保留该 key 的最新快照，交给下一次 flush 重试。
                entry.dirty = true;
                throw error;
            } finally {
                if (entry.inFlight === inFlight) {
                    entry.inFlight = undefined;
                }
            }

            const latest = entries.get(key);
            if (!latest) return;

            if (!latest.dirty) {
                // 当前 key 已无待保存快照，删除 entry，避免 hasPending 长期为 true。
                entries.delete(key);
                return;
            }

            if (!drain) {
                // 保存期间产生了新快照；后台保存不递归追赶，重新排队即可。
                scheduleTimer(key, latest);
                return;
            }
        }
    }

    return {
        schedule(key, value) {
            const entry = entries.get(key) ?? {
                value,
                dirty: false
            };
            entry.value = value;
            entry.dirty = true;
            entries.set(key, entry);
            scheduleTimer(key, entry);
        },
        getPending(key) {
            return entries.get(key)?.value;
        },
        hasPending() {
            return Array.from(entries.values()).some((entry) => entry.dirty || entry.inFlight);
        },
        async flush(context) {
            const keys = Array.from(entries.keys());
            await Promise.all(keys.map((key) => performSave(key, context, true)));
        },
        cancel(key) {
            const entry = entries.get(key);
            if (entry) {
                clearTimer(entry);
                entries.delete(key);
            }
        },
        cancelAll() {
            for (const entry of entries.values()) {
                clearTimer(entry);
            }
            entries.clear();
        }
    };
}
