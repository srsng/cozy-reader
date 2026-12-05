import { describe, expect, it } from 'vitest';
import {
    makeTextQuote,
    epubCfiLocator,
    textOffsetLocator,
    pdfPageLocator,
    comicPageLocator,
    locatorFromProgress,
    locatorFromPosition,
    cfiOf,
    quoteOf,
    QUOTE_CONTEXT_LENGTH
} from './locator';

describe('locator 构造', () => {
    it('epubCfiLocator 带/不带 quote', () => {
        expect(epubCfiLocator('epubcfi(/6/4)')).toEqual({ kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' });
        const quote = { exact: 'hello' };
        expect(epubCfiLocator('epubcfi(/6/4)', quote)).toEqual({
            kind: 'epub-cfi',
            cfi: 'epubcfi(/6/4)',
            quote
        });
    });

    it('textOffsetLocator / pdfPageLocator / comicPageLocator', () => {
        expect(textOffsetLocator('ch1', 42)).toEqual({
            kind: 'text-offset',
            chapter: 'ch1',
            offset: 42
        });
        expect(pdfPageLocator(3)).toEqual({ kind: 'pdf-page', page: 3 });
        expect(comicPageLocator(7)).toEqual({ kind: 'comic-page', page: 7 });
    });
});

describe('makeTextQuote', () => {
    it('截取前后各 32 字符上下文', () => {
        const before = 'a'.repeat(50);
        const after = 'b'.repeat(50);
        const quote = makeTextQuote('exact', before, after);
        expect(quote.exact).toBe('exact');
        expect(quote.prefix).toBe('a'.repeat(QUOTE_CONTEXT_LENGTH));
        expect(quote.suffix).toBe('b'.repeat(QUOTE_CONTEXT_LENGTH));
    });

    it('上下文为空时省略 prefix/suffix', () => {
        expect(makeTextQuote('exact', '', '')).toEqual({ exact: 'exact' });
    });

    it('短上下文原样保留', () => {
        expect(makeTextQuote('x', 'ab', 'cd')).toEqual({ exact: 'x', prefix: 'ab', suffix: 'cd' });
    });
});

describe('locatorFromProgress（旧形状读取兼容）', () => {
    it('新形状 locator 优先', () => {
        const locator = epubCfiLocator('epubcfi(/6/4)');
        expect(locatorFromProgress({ locator })).toEqual(locator);
    });

    it('旧形状 location 为 CFI 时升级', () => {
        expect(locatorFromProgress({ location: 'epubcfi(/6/8!/4)' })).toEqual({
            kind: 'epub-cfi',
            cfi: 'epubcfi(/6/8!/4)'
        });
    });

    it('旧形状 cfi 字段升级', () => {
        expect(locatorFromProgress({ cfi: 'epubcfi(/6/2)' })).toEqual({
            kind: 'epub-cfi',
            cfi: 'epubcfi(/6/2)'
        });
    });

    it('无位置信息返回 null', () => {
        expect(locatorFromProgress(null)).toBeNull();
        expect(locatorFromProgress({})).toBeNull();
        expect(locatorFromProgress({ percentage: 50 })).toBeNull();
    });

    it('非 CFI 的 location 不误判', () => {
        expect(locatorFromProgress({ location: 'chapter1.xhtml' })).toBeNull();
    });
});

describe('locatorFromPosition（批注锚点）', () => {
    it('新形状 locator 优先', () => {
        const locator = epubCfiLocator('epubcfi(/6/4)', { exact: 'q' });
        expect(locatorFromPosition({ locator })).toEqual(locator);
    });

    it('旧形状 bare cfi 升级', () => {
        expect(locatorFromPosition({ cfi: 'epubcfi(/6/4!/2)' })).toEqual({
            kind: 'epub-cfi',
            cfi: 'epubcfi(/6/4!/2)'
        });
    });

    it('空锚点返回 null', () => {
        expect(locatorFromPosition(null)).toBeNull();
        expect(locatorFromPosition({})).toBeNull();
    });
});

describe('cfiOf / quoteOf', () => {
    it('cfiOf 仅对 epub-cfi 返回字符串', () => {
        expect(cfiOf(epubCfiLocator('epubcfi(/6/4)'))).toBe('epubcfi(/6/4)');
        expect(cfiOf(pdfPageLocator(1))).toBeNull();
        expect(cfiOf(null)).toBeNull();
    });

    it('quoteOf 提取带 quote 的 locator', () => {
        const quote = { exact: 'q', prefix: 'p' };
        expect(quoteOf(epubCfiLocator('epubcfi(/6/4)', quote))).toEqual(quote);
        expect(quoteOf(epubCfiLocator('epubcfi(/6/4)'))).toBeNull();
        expect(quoteOf(comicPageLocator(1))).toBeNull();
    });
});
