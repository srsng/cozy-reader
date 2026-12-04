import type {
    MarkedOptions,
    Token,
    TokenizerAndRendererExtension,
    TokenizerExtension,
    Tokens
} from 'marked';
import { Lexer } from 'marked';
import {
    splitMergedHtmlToken,
    startHtmlBlockCandidate,
    tokenizeDetailsBlock,
    tokenizeMediaBlock,
    type HtmlBlockToken
} from './html-blocks';

export interface MathToken extends Tokens.Generic {
    type: 'math';
    raw: string;
    text: string;
    displayMode: boolean;
}

export type MarkdownToken = Token | MathToken | HtmlBlockToken;

export function normalizeMarkdownLineEndings(content: string): string {
    return content.replace(/\r\n?/g, '\n');
}

function isFenceLine(line: string): boolean {
    return /^[ \t]{0,3}(`{3,}|~{3,})/.test(line);
}

function getFenceMarker(line: string): string | undefined {
    return line.match(/^[ \t]{0,3}(`{3,}|~{3,})/)?.[1];
}

function isClosingFenceLine(line: string, openingFenceMarker: string): boolean {
    const closingFenceMarker = getFenceMarker(line);

    return (
        closingFenceMarker !== undefined &&
        closingFenceMarker[0] === openingFenceMarker[0] &&
        closingFenceMarker.length >= openingFenceMarker.length
    );
}

function isStandaloneDollarBlockDelimiter(line: string): boolean {
    return /^[ \t]{0,3}\$\$[ \t]*$/.test(line);
}

function isTopLevelLine(line: string): boolean {
    return !/^[ \t]/.test(line);
}

function normalizeStandaloneDollarBlockSpacing(content: string): string {
    const lines = content.split('\n');
    const normalizedLines: string[] = [];
    let openingFenceMarker: string | undefined;
    let insideTopLevelDollarBlock = false;
    let justClosedTopLevelDollarBlock = false;

    for (const line of lines) {
        if (justClosedTopLevelDollarBlock) {
            if (line.trim()) {
                normalizedLines.push('');
            }
            justClosedTopLevelDollarBlock = false;
        }

        if (openingFenceMarker && isClosingFenceLine(line, openingFenceMarker)) {
            openingFenceMarker = undefined;
            normalizedLines.push(line);
            continue;
        }

        if (!openingFenceMarker && isFenceLine(line)) {
            openingFenceMarker = getFenceMarker(line);
            normalizedLines.push(line);
            continue;
        }

        if (!openingFenceMarker && isStandaloneDollarBlockDelimiter(line) && isTopLevelLine(line)) {
            if (
                !insideTopLevelDollarBlock &&
                normalizedLines.length > 0 &&
                normalizedLines[normalizedLines.length - 1].trim()
            ) {
                normalizedLines.push('');
            }

            normalizedLines.push(line);
            insideTopLevelDollarBlock = !insideTopLevelDollarBlock;
            justClosedTopLevelDollarBlock = !insideTopLevelDollarBlock;
            continue;
        }

        normalizedLines.push(line);
    }

    return normalizedLines.join('\n');
}

function isEscaped(src: string, index: number): boolean {
    let backslashCount = 0;

    for (let cursor = index - 1; cursor >= 0 && src[cursor] === '\\'; cursor -= 1) {
        backslashCount += 1;
    }

    return backslashCount % 2 === 1;
}

function findUnescapedDelimiter(src: string, delimiter: string, startIndex: number): number {
    let index = src.indexOf(delimiter, startIndex);

    while (index !== -1) {
        if (!isEscaped(src, index)) {
            return index;
        }

        index = src.indexOf(delimiter, index + 1);
    }

    return -1;
}

function isDigitCharacter(value: string | undefined): boolean {
    return value !== undefined && /\d/.test(value);
}

function firstNonWhitespaceCharacter(value: string): string | undefined {
    return value.trimStart()[0];
}

function normalizeMathText(text: string): string {
    return text.trim();
}

function createMathToken(raw: string, text: string, displayMode: boolean): MathToken {
    return {
        type: 'math',
        raw,
        text: normalizeMathText(text),
        displayMode
    };
}

function tokenizeDollarBlockMath(src: string): MathToken | undefined {
    const indentMatch = src.match(/^[ \t]{0,3}/);
    const indent = indentMatch?.[0] ?? '';

    if (!src.startsWith(`${indent}$$`)) {
        return undefined;
    }

    const contentStart = indent.length + 2;
    const closingIndex = findUnescapedDelimiter(src, '$$', contentStart);

    if (closingIndex === -1) {
        return undefined;
    }

    const afterClosing = closingIndex + 2;
    const trailingMatch = src.slice(afterClosing).match(/^[ \t]*(?:\n|$)/);

    if (!trailingMatch) {
        return undefined;
    }

    const raw = src.slice(0, afterClosing + trailingMatch[0].length);
    const text = src.slice(contentStart, closingIndex);

    return createMathToken(raw, text, true);
}

function tokenizeBracketBlockMath(src: string): MathToken | undefined {
    const indentMatch = src.match(/^[ \t]{0,3}/);
    const indent = indentMatch?.[0] ?? '';

    if (!src.startsWith(`${indent}\\[`)) {
        return undefined;
    }

    const contentStart = indent.length + 2;
    const closingIndex = findUnescapedDelimiter(src, '\\]', contentStart);

    if (closingIndex === -1) {
        return undefined;
    }

    const afterClosing = closingIndex + 2;
    const trailingMatch = src.slice(afterClosing).match(/^[ \t]*(?:\n|$)/);

    if (!trailingMatch) {
        return undefined;
    }

    const raw = src.slice(0, afterClosing + trailingMatch[0].length);
    const text = src.slice(contentStart, closingIndex);

    return createMathToken(raw, text, true);
}

function tokenizeInlineDollarMath(src: string): MathToken | undefined {
    if (!canOpenInlineDollar(src, 0)) {
        return undefined;
    }

    const closingIndex = findInlineDollarEnd(src, 0);

    if (closingIndex === -1) {
        return undefined;
    }

    const text = src.slice(1, closingIndex);

    if (!isValidInlineDollarMathText(text)) {
        return undefined;
    }

    return createMathToken(src.slice(0, closingIndex + 1), text, false);
}

function tokenizeInlineBracketMath(src: string): MathToken | undefined {
    if (!src.startsWith('\\(')) {
        return undefined;
    }

    const closingIndex = findUnescapedDelimiter(src, '\\)', 2);

    if (closingIndex === -1) {
        return undefined;
    }

    return createMathToken(src.slice(0, closingIndex + 2), src.slice(2, closingIndex), false);
}

function findInlineDollarStart(src: string): number {
    for (let index = 0; index < src.length; index += 1) {
        if (!canOpenInlineDollar(src, index)) {
            continue;
        }

        const closingIndex = findInlineDollarEnd(src, index);

        if (
            closingIndex !== -1 &&
            isValidInlineDollarMathText(src.slice(index + 1, closingIndex))
        ) {
            return index;
        }
    }

    return -1;
}

function canOpenInlineDollar(src: string, index: number): boolean {
    const nextCharacter = src[index + 1];

    return (
        src[index] === '$' &&
        !isEscaped(src, index) &&
        nextCharacter !== '$' &&
        nextCharacter !== undefined
    );
}

function canCloseInlineDollar(src: string, index: number): boolean {
    const nextCharacter = src[index + 1];

    return src[index] === '$' && !isEscaped(src, index) && !isDigitCharacter(nextCharacter);
}

function findInlineDollarEnd(src: string, startIndex: number): number {
    for (let index = startIndex + 1; index < src.length; index += 1) {
        if (src[index] === '\n') {
            return -1;
        }

        if (canCloseInlineDollar(src, index)) {
            return index;
        }
    }

    return -1;
}

function isValidInlineDollarMathText(text: string): boolean {
    if (!text.trim() || text.includes('\n')) {
        return false;
    }

    const firstContentCharacter = firstNonWhitespaceCharacter(text);

    if (!isDigitCharacter(firstContentCharacter)) {
        return true;
    }

    const trimmed = text.trim();
    const hasTrailingPadding = text.trimEnd() !== text;
    const hasMathSyntax = /[\\_^{}=+\-*/<>|]/.test(trimmed);
    const startsWithNumberThenWords = /^\d+(?:[.,]\d+)?\s+\S+/.test(trimmed);

    return !hasTrailingPadding && (!startsWithNumberThenWords || hasMathSyntax);
}

function findInlineBracketStart(src: string): number {
    let index = src.indexOf('\\(');

    while (index !== -1) {
        if (!isEscaped(src, index)) {
            return index;
        }

        index = src.indexOf('\\(', index + 2);
    }

    return -1;
}

export const mathExtensions: TokenizerAndRendererExtension[] = [
    {
        name: 'math-block',
        level: 'block',
        tokenizer(src) {
            return tokenizeDollarBlockMath(src) ?? tokenizeBracketBlockMath(src);
        }
    },
    {
        name: 'math-inline',
        level: 'inline',
        start(src) {
            const candidates = [findInlineDollarStart(src), findInlineBracketStart(src)].filter(
                (index) => index >= 0
            );

            return candidates.length > 0 ? Math.min(...candidates) : undefined;
        },
        tokenizer(src) {
            return tokenizeInlineDollarMath(src) ?? tokenizeInlineBracketMath(src);
        }
    }
];

function isTokenizerExtension(
    extension: TokenizerAndRendererExtension
): extension is TokenizerExtension {
    return 'tokenizer' in extension;
}

const tokenizerExtensions = mathExtensions.filter(isTokenizerExtension);
const blockExtensions = tokenizerExtensions.filter((extension) => extension.level === 'block');
const inlineExtensions = tokenizerExtensions.filter((extension) => extension.level === 'inline');

// details / 成对 media 标签整块捕获：marked 内置 html 规则遇内部空行会截断
// （details 折叠内容漏到元素外）、video 不在块级标签表（开闭标签拆成 inline
// token、DOM 断裂），扩展先于内置规则执行，整块产出单 token；未闭合回退内置。
const htmlBlockExtensions: TokenizerExtension[] = [
    {
        name: 'details-block',
        level: 'block',
        start: startHtmlBlockCandidate,
        tokenizer: tokenizeDetailsBlock
    },
    {
        name: 'media-block',
        level: 'block',
        start: startHtmlBlockCandidate,
        tokenizer: tokenizeMediaBlock
    }
];

export const mathLexerExtensions: NonNullable<MarkedOptions['extensions']> = {
    renderers: {},
    childTokens: {},
    block: [
        ...htmlBlockExtensions.map((extension) => extension.tokenizer),
        ...blockExtensions.map((extension) => extension.tokenizer)
    ],
    inline: inlineExtensions.map((extension) => extension.tokenizer),
    startBlock: [...htmlBlockExtensions, ...blockExtensions].flatMap((extension) =>
        extension.start ? [extension.start] : []
    ),
    startInline: inlineExtensions.flatMap((extension) => (extension.start ? [extension.start] : []))
};

export const markdownLexerOptions: MarkedOptions = {
    async: false,
    breaks: true,
    gfm: true,
    pedantic: false,
    silent: false,
    extensions: mathLexerExtensions
};

// marked 类型声明把 Lexer.tokenizer 标为 private，但运行时是公开实例属性
// （marked.esm.js 的 Lexer 构造器直接赋值）。实例级包装是官方扩展机制之外
// 唯一可行的 html tokenizer 拦截点：构造器 tokenizer 选项传部分对象会崩、
// marked.use 的合并语义未验证。此处以最小结构类型访问，升级 marked 时需回归。
interface LexerWithTokenizer {
    tokenizer: {
        html: (src: string) => Tokens.HTML | undefined;
    };
}

// 独立的 <hr> html 块（整块只有一个 hr 标签）映射为 hr token，走与 --- 相同的
// 分隔线渲染，不再套 HTML 块容器的源码视图。带其它内容或位于嵌套结构中的保持原样。
const STANDALONE_HR_PATTERN = /^[ \t]*<hr(?=[\s/>])[^>]*>[ \t\n]*$/i;

function convertStandaloneHrTokens(tokens: Token[]): MarkdownToken[] {
    return tokens.map((token) => {
        if (
            token.type === 'html' &&
            (token as Tokens.HTML).block &&
            STANDALONE_HR_PATTERN.test(token.raw)
        ) {
            return { type: 'hr', raw: token.raw };
        }

        const generic = token as Tokens.Generic;
        if (Array.isArray(generic.tokens)) {
            generic.tokens = convertStandaloneHrTokens(generic.tokens);
        }
        if (Array.isArray(generic.items)) {
            generic.items = convertStandaloneHrTokens(generic.items);
        }

        return token;
    });
}

export function lexMarkdown(content: string): MarkdownToken[] {
    const lexer = new Lexer(markdownLexerOptions);

    // 实例级包装内置 html tokenizer：把单换行分隔被合并的多个顶层 html 块
    // 拆为独立 token（标签配平扫描，嵌套/raw 内容/注释不拆）。
    // Lexer 按首 piece 的 raw 长度消费 src，剩余 src 会被再次 lex（尾部 piece
    // 天然独立成 token），因此这里只返回首 piece，不携带其余 piece，避免重复。
    const tokenizer = (lexer as unknown as LexerWithTokenizer).tokenizer;
    const originalHtml = tokenizer.html.bind(tokenizer);
    tokenizer.html = (src: string) => {
        const token = originalHtml(src);
        if (!token) return token;
        const pieces = splitMergedHtmlToken(token);
        return pieces.length > 1 ? pieces[0] : token;
    };

    return convertStandaloneHrTokens(
        lexer.lex(
            normalizeStandaloneDollarBlockSpacing(normalizeMarkdownLineEndings(content))
        ) as MarkdownToken[]
    );
}
