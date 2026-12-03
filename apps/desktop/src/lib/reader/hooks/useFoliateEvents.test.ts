import { describe, expect, it, vi } from 'vitest';
import type { FoliateViewElement } from '../types';
import { useFoliateEvents, type FoliateEventHandler } from './useFoliateEvents';

function createView() {
    return {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        renderer: {
            addEventListener: vi.fn(),
            removeEventListener: vi.fn()
        }
    } as unknown as FoliateViewElement;
}

function createHandlers(): Required<FoliateEventHandler> {
    return {
        onLoad: vi.fn(),
        onRelocate: vi.fn(),
        onLinkClick: vi.fn(),
        onRendererRelocate: vi.fn(),
        onDrawAnnotation: vi.fn(),
        onShowAnnotation: vi.fn()
    };
}

describe('useFoliateEvents', () => {
    it('应该为 6 类事件绑定监听器，renderer relocate 绑定到 renderer 上', () => {
        const view = createView();
        const handlers = createHandlers();

        useFoliateEvents(view, handlers);

        expect(view.addEventListener).toHaveBeenCalledTimes(5);
        expect(view.addEventListener).toHaveBeenCalledWith('load', handlers.onLoad);
        expect(view.addEventListener).toHaveBeenCalledWith('relocate', handlers.onRelocate);
        expect(view.addEventListener).toHaveBeenCalledWith('link', handlers.onLinkClick);
        expect(view.addEventListener).toHaveBeenCalledWith(
            'draw-annotation',
            handlers.onDrawAnnotation
        );
        expect(view.addEventListener).toHaveBeenCalledWith(
            'show-annotation',
            handlers.onShowAnnotation
        );
        expect(view.renderer.addEventListener).toHaveBeenCalledTimes(1);
        expect(view.renderer.addEventListener).toHaveBeenCalledWith(
            'relocate',
            handlers.onRendererRelocate
        );
    });

    it('应该在 cleanup 时以相同引用对称解绑全部监听器', () => {
        const view = createView();
        const handlers = createHandlers();

        const cleanup = useFoliateEvents(view, handlers);
        expect(view.removeEventListener).not.toHaveBeenCalled();

        cleanup();

        expect(view.removeEventListener).toHaveBeenCalledTimes(5);
        expect(view.removeEventListener).toHaveBeenCalledWith('load', handlers.onLoad);
        expect(view.removeEventListener).toHaveBeenCalledWith('relocate', handlers.onRelocate);
        expect(view.removeEventListener).toHaveBeenCalledWith('link', handlers.onLinkClick);
        expect(view.removeEventListener).toHaveBeenCalledWith(
            'draw-annotation',
            handlers.onDrawAnnotation
        );
        expect(view.removeEventListener).toHaveBeenCalledWith(
            'show-annotation',
            handlers.onShowAnnotation
        );
        expect(view.renderer.removeEventListener).toHaveBeenCalledTimes(1);
        expect(view.renderer.removeEventListener).toHaveBeenCalledWith(
            'relocate',
            handlers.onRendererRelocate
        );
    });

    it('应该只绑定提供的处理器，cleanup 也只解绑对应事件', () => {
        const view = createView();
        const onRelocate = vi.fn();

        const cleanup = useFoliateEvents(view, { onRelocate });
        expect(view.addEventListener).toHaveBeenCalledTimes(1);
        expect(view.addEventListener).toHaveBeenCalledWith('relocate', onRelocate);
        expect(view.renderer.addEventListener).not.toHaveBeenCalled();

        cleanup();
        expect(view.removeEventListener).toHaveBeenCalledTimes(1);
        expect(view.removeEventListener).toHaveBeenCalledWith('relocate', onRelocate);
        expect(view.renderer.removeEventListener).not.toHaveBeenCalled();
    });

    it('应该在 view 或 handlers 为空时返回无操作的 cleanup', () => {
        const view = createView();

        const cleanupNullView = useFoliateEvents(null, createHandlers());
        expect(() => cleanupNullView()).not.toThrow();
        expect(view.addEventListener).not.toHaveBeenCalled();

        const cleanupNoHandlers = useFoliateEvents(view);
        expect(() => cleanupNoHandlers()).not.toThrow();
        expect(view.addEventListener).not.toHaveBeenCalled();
        expect(view.removeEventListener).not.toHaveBeenCalled();
    });

    it('应该在 renderer 缺少事件方法时跳过 renderer relocate', () => {
        const view = createView();
        delete (view.renderer as { addEventListener?: unknown }).addEventListener;
        delete (view.renderer as { removeEventListener?: unknown }).removeEventListener;
        const handlers = createHandlers();

        const cleanup = useFoliateEvents(view, handlers);
        expect(view.addEventListener).toHaveBeenCalledTimes(5);

        expect(() => cleanup()).not.toThrow();
        expect(view.removeEventListener).toHaveBeenCalledTimes(5);
    });
});
