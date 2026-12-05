import type { Locator, TextQuote, ReadingProgress, PositionInfo } from '@cozy-reader/database';

export const QUOTE_CONTEXT_LENGTH = 32;

export function makeTextQuote(
    exact: string,
    before: string,
    after: string,
    contextLength: number = QUOTE_CONTEXT_LENGTH
): TextQuote {
    const quote: TextQuote = { exact };
    const prefix = before.slice(-contextLength);
    const suffix = after.slice(0, contextLength);
    if (prefix) quote.prefix = prefix;
    if (suffix) quote.suffix = suffix;
    return quote;
}

export function epubCfiLocator(cfi: string, quote?: TextQuote): Locator {
    return quote ? { kind: 'epub-cfi', cfi, quote } : { kind: 'epub-cfi', cfi };
}

export function textOffsetLocator(chapter: string, offset: number, quote?: TextQuote): Locator {
    return quote
        ? { kind: 'text-offset', chapter, offset, quote }
        : { kind: 'text-offset', chapter, offset };
}

export function pdfPageLocator(page: number, rect?: [number, number, number, number]): Locator {
    return rect ? { kind: 'pdf-page', page, rect } : { kind: 'pdf-page', page };
}

export function comicPageLocator(page: number): Locator {
    return { kind: 'comic-page', page };
}

/**
 * 从落盘进度提取 locator；旧形状（bare cfi/location）读取兼容。
 */
export function locatorFromProgress(progress: ReadingProgress | null | undefined): Locator | null {
    if (!progress) return null;
    if (progress.locator) return progress.locator;
    const legacyCfi = progress.cfi ?? progress.location;
    if (typeof legacyCfi === 'string' && legacyCfi.startsWith('epubcfi(')) {
        return { kind: 'epub-cfi', cfi: legacyCfi };
    }
    return null;
}

/**
 * 从落盘批注锚点提取 locator；旧形状 bare CFI 读取兼容。
 */
export function locatorFromPosition(position: PositionInfo | null | undefined): Locator | null {
    if (!position) return null;
    if (position.locator) return position.locator;
    if (typeof position.cfi === 'string' && position.cfi) {
        return { kind: 'epub-cfi', cfi: position.cfi };
    }
    return null;
}

/**
 * 提取 epub-cfi locator 的 CFI 字符串（供 foliate 导航/渲染）。
 */
export function cfiOf(locator: Locator | null | undefined): string | null {
    if (locator?.kind === 'epub-cfi') return locator.cfi;
    return null;
}

export function quoteOf(locator: Locator | null | undefined): TextQuote | null {
    if (locator && 'quote' in locator) return locator.quote ?? null;
    return null;
}
