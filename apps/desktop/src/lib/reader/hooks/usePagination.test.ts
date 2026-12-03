import { describe, expect, it, vi } from 'vitest';
import type { FoliateViewElement } from '../types';
import type { ReaderSettings } from '../settings';
import { viewPagination } from './usePagination';

function createView(options: { scrolled?: boolean; size?: number; dir?: string } = {}) {
    return {
        book: { dir: options.dir ?? 'ltr' },
        renderer: {
            scrolled: options.scrolled ?? false,
            size: options.size,
            prevSection: vi.fn().mockResolvedValue(undefined),
            nextSection: vi.fn().mockResolvedValue(undefined)
        },
        prev: vi.fn(),
        next: vi.fn()
    } as unknown as FoliateViewElement;
}

function createSettings(overrides: Partial<ReaderSettings> = {}): ReaderSettings {
    return {
        showHeader: true,
        showFooter: true,
        showBarsOnScroll: true,
        scrollingOverlap: 20,
        ...overrides
    } as ReaderSettings;
}

describe('viewPagination', () => {
    it('应该在 view 或设置为空时直接返回', () => {
        const view = createView();
        viewPagination(null, createSettings(), 'right');
        viewPagination(view, null, 'right');
        viewPagination(view, undefined, 'right');
        expect(view.prev).not.toHaveBeenCalled();
        expect(view.next).not.toHaveBeenCalled();
    });

    it('应该在分页模式下向前翻页调用 prev、向后翻页调用 next', () => {
        const view = createView();
        const settings = createSettings();

        viewPagination(view, settings, 'left');
        expect(view.prev).toHaveBeenCalledWith();
        viewPagination(view, settings, 'up');
        expect(view.prev).toHaveBeenCalledTimes(2);

        viewPagination(view, settings, 'right');
        expect(view.next).toHaveBeenCalledWith();
        viewPagination(view, settings, 'down');
        expect(view.next).toHaveBeenCalledTimes(2);
    });

    it('应该在 RTL 书籍中交换左右方向', () => {
        const view = createView({ dir: 'rtl' });
        const settings = createSettings();

        viewPagination(view, settings, 'left');
        expect(view.next).toHaveBeenCalledWith();
        viewPagination(view, settings, 'right');
        expect(view.prev).toHaveBeenCalledWith();

        // 上下方向不受 RTL 影响
        viewPagination(view, settings, 'up');
        expect(view.prev).toHaveBeenCalledTimes(2);
    });

    it('应该在滚动模式下按 size - overlap - 44px 头尾栏计算翻页距离', () => {
        const view = createView({ scrolled: true, size: 800 });

        viewPagination(view, createSettings(), 'down');
        // 800 - 20 - 44(header) - 44(footer) = 692
        expect(view.next).toHaveBeenCalledWith(692);
        viewPagination(view, createSettings(), 'up');
        expect(view.prev).toHaveBeenCalledWith(692);
    });

    it('应该在滚动模式下按头尾栏可见性扣减 44px', () => {
        const view = createView({ scrolled: true, size: 800 });

        viewPagination(view, createSettings({ showFooter: false }), 'down');
        expect(view.next).toHaveBeenCalledWith(736);

        viewPagination(view, createSettings({ showBarsOnScroll: false }), 'down');
        expect(view.next).toHaveBeenCalledWith(780);

        viewPagination(
            view,
            createSettings({ showHeader: false, showFooter: false, scrollingOverlap: 0 }),
            'down'
        );
        expect(view.next).toHaveBeenCalledWith(800);
    });

    it('应该在滚动尺寸或重叠值缺失时按 0 兜底', () => {
        const view = createView({ scrolled: true });

        viewPagination(view, createSettings({ scrollingOverlap: undefined }), 'down');
        expect(view.next).toHaveBeenCalledWith(-88);
    });

    it('应该在章节模式下调用 renderer 的章节切换而非翻页', () => {
        const view = createView();
        const settings = createSettings();

        viewPagination(view, settings, 'left', 'section');
        expect(view.renderer.prevSection).toHaveBeenCalledTimes(1);
        viewPagination(view, settings, 'down', 'section');
        expect(view.renderer.nextSection).toHaveBeenCalledTimes(1);
        expect(view.prev).not.toHaveBeenCalled();
        expect(view.next).not.toHaveBeenCalled();
    });

    it('应该在滚动模式的章节分支同样走 renderer 并吞掉拒绝', async () => {
        const view = createView({ scrolled: true, size: 800 });
        const rejected = vi.fn().mockRejectedValue(new Error('no prev section'));
        (view.renderer as unknown as { prevSection: typeof rejected }).prevSection = rejected;

        viewPagination(view, createSettings(), 'up', 'section');
        expect(rejected).toHaveBeenCalledTimes(1);
        expect(view.prev).not.toHaveBeenCalled();
        await Promise.resolve();
        await Promise.resolve();
    });

    it('应该在章节切换方法缺失时安全跳过', () => {
        const view = createView();
        delete (view.renderer as { nextSection?: unknown }).nextSection;
        delete (view.renderer as { prevSection?: unknown }).prevSection;

        expect(() => viewPagination(view, createSettings(), 'right', 'section')).not.toThrow();
        expect(() => viewPagination(view, createSettings(), 'left', 'section')).not.toThrow();
    });
});
