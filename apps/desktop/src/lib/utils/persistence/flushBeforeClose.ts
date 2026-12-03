/**
 * 关窗等退出路径上把防抖窗口内的持久化变更落盘。
 *
 * 设计取舍：丢一次设置变更可以接受，关窗被卡死不可接受。因此本函数
 * 永不 reject：单个 task 失败或超时只 console.error，其余 task 照常
 * 执行，最终仍然 resolve，让调用方继续关窗流程。
 *
 * 本模块是通用持久化能力，不感知业务类型：tasks 由调用方装配
 * （例如包一层 saveUserSettingsManually / saveReaderSettingsManually），
 * 这里只负责并发、超时与错误隔离。
 */

export type FlushBeforeCloseTask = {
    /** 用于日志定位的名称，例如 'userSettings'。 */
    name: string;
    /** 实际落盘动作；clean 时应为 no-op（由 store.flush 自身保证）。 */
    flush: () => Promise<void>;
};

export type FlushSettingsBeforeCloseOptions = {
    /** 单个 task 的超时上限；超时后放弃等待并继续，默认 3000ms。 */
    timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 3000;

/**
 * 并发触发每个 task 并等待全部结束（成功、失败或超时）。
 *
 * - 单个失败不影响其余 task：各自独立 try/catch，Promise.all 不会短路。
 * - 单个超时不会取消底层写入（无法安全取消），只是不再等待它；底层
 *   promise 之后的 settle 已被 race 接管，不会二次打日志或造成 hang。
 */
export async function flushSettingsBeforeClose(
    tasks: readonly FlushBeforeCloseTask[],
    options: FlushSettingsBeforeCloseOptions = {}
): Promise<void> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    await Promise.all(
        tasks.map(async ({ name, flush }) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                // race 超时兜底：flush 卡死时最多等 timeoutMs 就放行关窗。
                await Promise.race([
                    flush(),
                    new Promise<never>((_, reject) => {
                        timer = setTimeout(() => {
                            reject(new Error(`flush timed out after ${timeoutMs}ms`));
                        }, timeoutMs);
                    })
                ]);
            } catch (error) {
                console.error(`Failed to flush ${name} before close:`, error);
            } finally {
                if (timer !== undefined) clearTimeout(timer);
            }
        })
    );
}
