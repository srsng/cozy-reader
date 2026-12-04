import type {
    PendingFlushReason,
    PendingFlushReport,
    PendingPersistenceManager,
    PendingPersistenceManagerOptions,
    PendingSaveSource
} from './types';

const DEFAULT_MAX_FLUSH_PASSES = 5;

/**
 * 统一 flush 失败。
 *
 * 调用方通过 report 可以知道哪些 source 已成功、哪些 source 失败，以及
 * 是否因为多轮 flush 后仍未稳定而终止。
 */
export class PendingFlushError extends Error {
    readonly report: PendingFlushReport;

    constructor(report: PendingFlushReport) {
        super('Pending persistence flush failed');
        this.name = 'PendingFlushError';
        this.report = report;
    }
}

export function createPendingPersistenceManager(
    options: PendingPersistenceManagerOptions = {}
): PendingPersistenceManager {
    // id 是跨模块协作边界，必须唯一；重复注册代表同一份数据有多个 owner。
    const sources = new Map<string, PendingSaveSource>();
    const maxFlushPasses = options.maxFlushPasses ?? DEFAULT_MAX_FLUSH_PASSES;
    // close request 可能连续触发；进行中的 flush 直接复用，避免并发写盘。
    let inFlightFlush: Promise<PendingFlushReport> | undefined;

    function getPendingSources(): PendingSaveSource[] {
        return Array.from(sources.values()).filter((source) => source.hasPending());
    }

    function createReport(reason: PendingFlushReason): PendingFlushReport {
        return {
            reason,
            passes: 0,
            flushed: [],
            skipped: [],
            failed: []
        };
    }

    function pushUnique(target: string[], value: string): void {
        if (!target.includes(value)) {
            target.push(value);
        }
    }

    function removeValue(target: string[], value: string): void {
        const index = target.indexOf(value);
        if (index >= 0) {
            target.splice(index, 1);
        }
    }

    async function flushSource(
        source: PendingSaveSource,
        reason: PendingFlushReason,
        report: PendingFlushReport
    ): Promise<void> {
        try {
            await source.flush({ reason });
            pushUnique(report.flushed, source.id);
            removeValue(report.skipped, source.id);
        } catch (error) {
            // 不在第一个失败处中断；同一轮中其他 source 仍应尽量保存。
            report.failed.push({ id: source.id, error });
        }
    }

    async function flushAllInternal(reason: PendingFlushReason): Promise<PendingFlushReport> {
        const report = createReport(reason);

        while (report.passes < maxFlushPasses) {
            report.passes += 1;
            // 每一轮重新取注册表快照，让上一轮 flush 中注册/注销的 source
            // 只影响后续轮次，不改变正在执行的一轮。
            const passSources = Array.from(sources.values());
            const pendingSources = passSources.filter((source) => source.hasPending());

            for (const source of passSources) {
                if (!source.hasPending() && !report.flushed.includes(source.id)) {
                    pushUnique(report.skipped, source.id);
                }
            }

            if (pendingSources.length === 0) {
                return report;
            }

            await Promise.all(pendingSources.map((source) => flushSource(source, reason, report)));

            if (report.failed.length > 0) {
                throw new PendingFlushError(report);
            }

            // 某些 source 在 flush 期间可能产生了新的最终快照；继续下一轮
            // 直到所有 source 稳定，或者达到 maxFlushPasses 上限。
            if (getPendingSources().length === 0) {
                return report;
            }
        }

        for (const source of getPendingSources()) {
            report.failed.push({
                id: source.id,
                error: new Error(
                    `Pending source "${source.id}" did not stabilize after ${maxFlushPasses} flush passes`
                )
            });
        }

        throw new PendingFlushError(report);
    }

    return {
        register(source) {
            if (sources.has(source.id)) {
                throw new Error(`Pending save source "${source.id}" is already registered`);
            }

            sources.set(source.id, source);

            return () => {
                if (sources.get(source.id) === source) {
                    sources.delete(source.id);
                }
            };
        },
        hasPending() {
            return getPendingSources().length > 0;
        },
        getPendingSources,
        flushAll(reason) {
            if (inFlightFlush) {
                return inFlightFlush;
            }

            const flush = flushAllInternal(reason).finally(() => {
                if (inFlightFlush === flush) {
                    inFlightFlush = undefined;
                }
            });
            inFlightFlush = flush;
            return flush;
        }
    };
}
