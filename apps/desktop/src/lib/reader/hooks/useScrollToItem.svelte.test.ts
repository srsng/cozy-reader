/**
 * useScrollToItem 纯逻辑测试
 * 只验证 isCurrent 的 CFI 区间判断；DOM 滚动行为（scrollIntoView）不在 node 环境测试。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProgress } from '../types';

vi.mock('foliate-js/epubcfi.js', () => ({
    collapse: vi.fn((cfi: string, toEnd?: boolean) => `${cfi}#${toEnd ? 'end' : 'start'}`),
    compare: vi.fn()
}));

import * as CFI from 'foliate-js/epubcfi.js';
import { useScrollToItem } from './useScrollToItem.svelte';

const collapse = vi.mocked(CFI.collapse);
const compare = vi.mocked(CFI.compare);

const RANGE_CFI = 'epubcfi(/6/4[chap01]!/4/2,/1:0,/1:10)';

function createProgress(location: string): BookProgress {
    return { location } as BookProgress;
}

describe('useScrollToItem isCurrent', () => {
    beforeEach(() => {
        collapse.mockClear();
        compare.mockReset();
    });

    it('应该在 progress 为空时返回 false 且不做 CFI 计算', () => {
        const { isCurrent } = useScrollToItem(RANGE_CFI, null);

        expect(isCurrent).toBe(false);
        expect(collapse).not.toHaveBeenCalled();
        expect(compare).not.toHaveBeenCalled();
    });

    it('应该用 collapse 的区间起止两端判断 CFI 是否落在当前区间内', () => {
        compare.mockReturnValue(0);
        const progress = createProgress(RANGE_CFI);

        const { isCurrent } = useScrollToItem(RANGE_CFI, progress);

        expect(isCurrent).toBe(true);
        expect(collapse).toHaveBeenCalledWith(RANGE_CFI);
        expect(collapse).toHaveBeenCalledWith(RANGE_CFI, true);
        expect(compare).toHaveBeenCalledWith(RANGE_CFI, `${RANGE_CFI}#start`);
        expect(compare).toHaveBeenCalledWith(RANGE_CFI, `${RANGE_CFI}#end`);
    });

    it('应该在 CFI 位于区间起点之前时返回 false', () => {
        compare.mockImplementation((_a, b) => (String(b).endsWith('#start') ? -1 : 1));

        const { isCurrent } = useScrollToItem(RANGE_CFI, createProgress(RANGE_CFI));

        expect(isCurrent).toBe(false);
    });

    it('应该在 CFI 位于区间终点之后时返回 false', () => {
        compare.mockImplementation((_a, b) => (String(b).endsWith('#end') ? 1 : -1));

        const { isCurrent } = useScrollToItem(RANGE_CFI, createProgress(RANGE_CFI));

        expect(isCurrent).toBe(false);
    });

    it('应该在 CFI 严格位于区间内部时返回 true', () => {
        compare.mockImplementation((_a, b) => (String(b).endsWith('#start') ? 1 : -1));

        const { isCurrent } = useScrollToItem(RANGE_CFI, createProgress(RANGE_CFI));

        expect(isCurrent).toBe(true);
    });

    it('应该返回可接收节点或 null 的 viewRef 回调', () => {
        compare.mockReturnValue(0);

        const { viewRef } = useScrollToItem(RANGE_CFI, createProgress(RANGE_CFI));

        expect(typeof viewRef).toBe('function');
        expect(() => viewRef(null)).not.toThrow();
    });
});
