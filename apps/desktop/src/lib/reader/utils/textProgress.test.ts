// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
    textOffsetOf,
    rangeAtTextOffset,
    textProgressLocator,
    textOffsetFromLocator
} from './textProgress';

function makeRoot(html: string): HTMLElement {
    document.body.innerHTML = html;
    return document.body;
}

describe('textProgress', () => {
    it('textOffsetOf 计算 range 起点全文偏移', () => {
        const root = makeRoot('<p>abc</p><p>def</p>');
        const secondP = root.querySelectorAll('p')[1];
        const range = document.createRange();
        range.setStart(secondP.firstChild!, 1);
        range.collapse(true);
        expect(textOffsetOf(root, range)).toBe(4);
    });

    it('rangeAtTextOffset 往返还原偏移', () => {
        const root = makeRoot('<p>abc</p><p>def</p>');
        const range = rangeAtTextOffset(root, 4);
        expect(range).not.toBeNull();
        expect(textOffsetOf(root, range!)).toBe(4);
    });

    it('rangeAtTextOffset 跨节点偏移', () => {
        const root = makeRoot('<p>hello</p><p>world</p>');
        const range = rangeAtTextOffset(root, 7);
        expect(range).not.toBeNull();
        expect(textOffsetOf(root, range!)).toBe(7);
    });

    it('偏移 0 定位到首节点', () => {
        const root = makeRoot('<p>abc</p>');
        const range = rangeAtTextOffset(root, 0);
        expect(range).not.toBeNull();
        expect(textOffsetOf(root, range!)).toBe(0);
    });

    it('超出全文长度返回 null', () => {
        const root = makeRoot('<p>abc</p>');
        expect(rangeAtTextOffset(root, 999)).toBeNull();
    });

    it('textProgressLocator 构造 text-offset', () => {
        expect(textProgressLocator(42)).toEqual({
            kind: 'text-offset',
            chapter: 'text',
            offset: 42
        });
    });

    it('textOffsetFromLocator 提取偏移', () => {
        expect(textOffsetFromLocator(textProgressLocator(7))).toBe(7);
        expect(textOffsetFromLocator({ kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' })).toBeNull();
        expect(textOffsetFromLocator(null)).toBeNull();
    });
});
