import type { Tokens } from 'marked';
import type { MarkdownToken } from './math';

// marked 块级 html 规则（CommonMark type-6）到空行才结束，会把单换行分隔的
// 多个顶层 html 块合并为一个 token。这里对合并 token 做标签配平扫描，仅在
// 「顶层标签闭合 + 换行 + 下一行以新的 html 块起始」处切分：块级标签（type-6），
// 或任意完整标签独占一行（type-7，含 <hr>/<img ...> 等自闭合标签）。
// 嵌套标签、pre/script/style/textarea 内容、注释内部一律不拆。

export interface DetailsToken extends Tokens.Generic {
    type: 'details';
    raw: string;
    text: string;
    block: true;
}

export interface MediaToken extends Tokens.Generic {
    type: 'media';
    raw: string;
    text: string;
    block: true;
}

export type HtmlBlockToken = DetailsToken | MediaToken;

// 与 marked 块级标签表对齐（type-6 规则的标签集），用于切分判定
const BLOCK_LEVEL_TAGS = new Set([
    'address',
    'article',
    'aside',
    'base',
    'basefont',
    'blockquote',
    'body',
    'caption',
    'center',
    'col',
    'colgroup',
    'dd',
    'details',
    'dialog',
    'dir',
    'div',
    'dl',
    'dt',
    'fieldset',
    'figcaption',
    'figure',
    'footer',
    'form',
    'frame',
    'frameset',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'head',
    'header',
    'hr',
    'html',
    'iframe',
    'legend',
    'li',
    'link',
    'main',
    'menu',
    'menuitem',
    'nav',
    'noframes',
    'ol',
    'optgroup',
    'option',
    'p',
    'param',
    'search',
    'section',
    'summary',
    'table',
    'tbody',
    'td',
    'tfoot',
    'th',
    'thead',
    'title',
    'tr',
    'track',
    'ul'
]);

// type-1 规则标签：内容到闭标签结束，内部出现任何开标签都不拆
const RAW_CONTENT_TAGS = new Set(['pre', 'script', 'style', 'textarea']);

const VOID_TAGS = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'param',
    'source',
    'track',
    'wbr'
]);

interface TagMatch {
    kind: 'open' | 'close' | 'comment' | 'selfclose';
    name: string;
    start: number;
    end: number;
}

// 不透明区间：注释（未闭合则吃到结尾）、CDATA、处理指令。
// 区间内部的假标签不参与配平与切分。
const OPAQUE_PATTERN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)/g;

// 开标签扫描：引号值整体消费（值内可含 > 与假标签）；无引号值中的撇号是
// 字面字符（title=it's），只在 = 之后开启引号。闭标签无属性，直接到 >。
function scanOpenTag(
    raw: string,
    start: number
): { name: string; end: number; selfClosing: boolean } | undefined {
    const nameMatch = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(raw.slice(start));
    if (!nameMatch) return undefined;

    let cursor = start + nameMatch[0].length;
    let quote: string | undefined;
    let attrs = '';

    while (cursor < raw.length) {
        const char = raw[cursor];
        if (quote) {
            if (char === quote) quote = undefined;
        } else if (char === '"' || char === "'") {
            if (attrs.trimEnd().endsWith('=')) quote = char;
        } else if (char === '>') {
            return {
                name: nameMatch[1].toLowerCase(),
                end: cursor + 1,
                selfClosing: /\/\s*$/.test(attrs)
            };
        }
        attrs += char;
        cursor += 1;
    }

    return undefined;
}

function scanTags(raw: string): TagMatch[] {
    const matches: TagMatch[] = [];

    // 先收集不透明区间，扫描时整体跳过
    const opaque: { start: number; end: number }[] = [];
    OPAQUE_PATTERN.lastIndex = 0;
    let opaqueMatch: RegExpExecArray | null;
    while ((opaqueMatch = OPAQUE_PATTERN.exec(raw)) !== null) {
        opaque.push({ start: opaqueMatch.index, end: OPAQUE_PATTERN.lastIndex });
        matches.push({
            kind: 'comment',
            name: '',
            start: opaqueMatch.index,
            end: OPAQUE_PATTERN.lastIndex
        });
    }

    const pattern = /<\/?([a-zA-Z][a-zA-Z0-9-]*)/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(raw)) !== null) {
        const containing = opaque.find(
            (range) => match!.index >= range.start && match!.index < range.end
        );
        if (containing) {
            pattern.lastIndex = containing.end;
            continue;
        }

        if (match[0].startsWith('</')) {
            const closeEnd = raw.indexOf('>', match.index);
            if (closeEnd === -1) continue;
            matches.push({
                kind: 'close',
                name: match[1].toLowerCase(),
                start: match.index,
                end: closeEnd + 1
            });
            pattern.lastIndex = closeEnd + 1;
            continue;
        }

        const open = scanOpenTag(raw, match.index);
        if (!open) continue;
        matches.push({
            kind: open.selfClosing || VOID_TAGS.has(open.name) ? 'selfclose' : 'open',
            name: open.name,
            start: match.index,
            end: open.end
        });
        pattern.lastIndex = open.end;
    }

    return matches.sort((a, b) => a.start - b.start);
}

function lineStartIndex(raw: string, index: number): number {
    const previousNewline = raw.lastIndexOf('\n', index - 1);
    return previousNewline + 1;
}

// 行首缩进：CommonMark html 块允许 0-3 个空格。返回缩进长度（0-3），
// 行首存在非空格字符（含 tab）时返回 -1。
function blockIndent(raw: string, index: number): number {
    const prefix = raw.slice(lineStartIndex(raw, index), index);
    return prefix.length <= 3 && /^ *$/.test(prefix) ? prefix.length : -1;
}

// 标签之后到行尾只有空白（允许行尾注释），且后续存在换行
function endsLine(raw: string, tagEnd: number): number | undefined {
    const rest = raw.slice(tagEnd);
    const lineEnd = rest.indexOf('\n');
    if (lineEnd === -1) return undefined;
    const trailing = rest.slice(0, lineEnd);
    if (trailing.trim() && !/^(\s|<!--[\s\S]*?-->)*$/.test(trailing)) return undefined;
    return tagEnd + lineEnd + 1;
}

function nextLineStartsBlockTag(raw: string, from: number, tags: TagMatch[]): boolean {
    // 跳过空行后，下一非空行（允许 0-3 空格缩进）须以新的 html 块起始：
    // 块级标签（type-6）行首即开新块，标签后可跟任意内容；注释（type-2）、
    // 其余完整标签独占一行（type-7）同样开新块——覆盖 <hr>/<img ...> 等
    // 自闭合标签与自定义元素，避免它们被并进前一个 html 块。
    let cursor = from;
    while (cursor < raw.length) {
        const lineEnd = raw.indexOf('\n', cursor);
        const line = raw.slice(cursor, lineEnd === -1 ? raw.length : lineEnd);
        if (line.trim()) {
            const indent = /^ */.exec(line)?.[0].length ?? 0;
            if (indent > 3) return false;
            const firstTag = tags.find((tag) => tag.start === cursor + indent);
            if (!firstTag) return false;

            if (firstTag.kind === 'open' && BLOCK_LEVEL_TAGS.has(firstTag.name)) return true;

            if (
                firstTag.kind === 'comment' ||
                firstTag.kind === 'open' ||
                firstTag.kind === 'selfclose'
            ) {
                const restOfLine = raw.slice(firstTag.end, lineEnd === -1 ? raw.length : lineEnd);
                if (!restOfLine.trim()) return true;
            }

            return false;
        }
        if (lineEnd === -1) return false;
        cursor = lineEnd + 1;
    }
    return false;
}

export function splitMergedHtmlToken(token: Tokens.HTML): Tokens.HTML[] {
    if (token.pre) return [token];

    const raw = token.raw;
    const tags = scanTags(raw);
    const pieces: Tokens.HTML[] = [];
    let depth = 0;
    let pieceStart = 0;
    let rawContentTag: string | undefined;
    // 多余闭标签（depth 已 0 还来闭标签）说明结构畸形，放弃拆分保持原样，
    // 避免钳制后把内层标签误当顶层切分
    let malformed = false;

    const trySplit = (tagEnd: number) => {
        if (depth !== 0) return;
        const nextStart = endsLine(raw, tagEnd);
        if (nextStart !== undefined && nextLineStartsBlockTag(raw, nextStart, tags)) {
            pieces.push(makePiece(token, raw.slice(pieceStart, nextStart)));
            pieceStart = nextStart;
        }
    };

    for (let i = 0; i < tags.length; i += 1) {
        const tag = tags[i];

        if (rawContentTag) {
            if (tag.kind === 'close' && tag.name === rawContentTag) {
                rawContentTag = undefined;
                depth = Math.max(0, depth - 1);
                trySplit(tag.end);
            }
            continue;
        }

        if (tag.kind === 'comment' || tag.kind === 'selfclose') {
            // 顶层注释/自闭合标签独立成行（含 0-3 空格缩进）时也可作为切分点
            if (depth === 0 && blockIndent(raw, tag.start) >= 0) {
                trySplit(tag.end);
            }
            continue;
        }

        if (tag.kind === 'open') {
            // 嵌套的 raw-content 标签同样进入不透明模式
            if (RAW_CONTENT_TAGS.has(tag.name)) {
                rawContentTag = tag.name;
            }
            depth += 1;
            continue;
        }

        if (depth === 0) {
            malformed = true;
            break;
        }
        depth -= 1;
        trySplit(tag.end);
    }

    if (malformed || pieceStart === 0) return [token];
    if (pieceStart < raw.length) {
        pieces.push(makePiece(token, raw.slice(pieceStart)));
    }
    return pieces;
}

function makePiece(template: Tokens.HTML, raw: string): Tokens.HTML {
    return { ...template, raw, text: raw };
}

// ---- block 级整块捕获扩展：details 与成对 media 标签 ----

// 复用 scanTags 的引号感知/不透明区间扫描做配对计数：属性值内的假闭标签、
// 注释/CDATA 内部字面量不计数。fenced code 与行内代码中的 <details> 字面量
// 也跳过（正文期望以代码呈现，不是真实嵌套）。
function matchPairedBlock(src: string, tagName: 'details' | 'video' | 'audio'): string | undefined {
    // 容忍 CommonMark 的 0-3 空格缩进（marked 内置 html 规则同语义）
    const indentMatch = /^ {0,3}/.exec(src);
    const indent = indentMatch ? indentMatch[0].length : 0;
    const openPattern = new RegExp(`^ {0,3}<${tagName}(?=[\\s/>])`, 'i');
    if (!openPattern.test(src)) return undefined;

    const tags = scanTags(src);
    const codeRanges = findCodeRanges(src);
    let depth = 0;

    for (const tag of tags) {
        if (tag.name !== tagName) continue;
        if (tag.start < indent) continue;
        if (codeRanges.some((range) => tag.start >= range.start && tag.start < range.end)) {
            continue;
        }

        if (tag.kind === 'close') {
            depth -= 1;
            if (depth === 0) {
                const trailing = src.slice(tag.end).match(/^[ \t]*(?:\n|$)/);
                if (!trailing) return undefined;
                return src.slice(0, tag.end + trailing[0].length);
            }
        } else if (tag.kind === 'open') {
            depth += 1;
        }
    }

    return undefined;
}

// fenced code（```/~~~ 围栏，闭围栏须同字符且不短于开围栏）与行内代码区间，
// 供配对计数跳过。逐行状态机扫描，避免惰性正则把开围栏误当闭围栏提前截断。
function findCodeRanges(src: string): { start: number; end: number }[] {
    const ranges: { start: number; end: number }[] = [];
    const lines = src.split('\n');
    let offset = 0;
    let fenceMarker: string | undefined;
    let fenceStart = 0;

    for (const line of lines) {
        const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
        if (fenceMarker) {
            if (
                marker &&
                marker[0] === fenceMarker[0] &&
                marker.length >= fenceMarker.length &&
                /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(line)
            ) {
                ranges.push({ start: fenceStart, end: offset + line.length + 1 });
                fenceMarker = undefined;
            }
        } else if (marker) {
            fenceMarker = marker;
            fenceStart = offset;
        }
        offset += line.length + 1;
    }
    if (fenceMarker) ranges.push({ start: fenceStart, end: src.length });

    const inlinePattern = /(`+)[^`]*\1/g;
    let match: RegExpExecArray | null;
    while ((match = inlinePattern.exec(src)) !== null) {
        const inFence = ranges.some(
            (range) => match!.index >= range.start && match!.index < range.end
        );
        if (!inFence) ranges.push({ start: match.index, end: inlinePattern.lastIndex });
    }

    return ranges;
}

// 段落中断候选：文本行后单换行接 <video>/<audio>/<details> 时，
// 让 Lexer 在该处中断段落并尝试 block 扩展（与内置 html 的 start 语义一致）
export function startHtmlBlockCandidate(src: string): number | undefined {
    const match = /^ {0,3}<(?:details|video|audio)(?=[\s/>])/im.exec(src);
    return match ? match.index : undefined;
}

export function tokenizeDetailsBlock(src: string): DetailsToken | undefined {
    const raw = matchPairedBlock(src, 'details');
    if (raw === undefined) return undefined;
    return { type: 'details', raw, text: raw, block: true };
}

export function tokenizeMediaBlock(src: string): MediaToken | undefined {
    const raw = matchPairedBlock(src, 'video') ?? matchPairedBlock(src, 'audio');
    if (raw === undefined) return undefined;
    return { type: 'media', raw, text: raw, block: true };
}

export function isHtmlBlockToken(token: MarkdownToken): token is HtmlBlockToken {
    return token.type === 'details' || token.type === 'media';
}
