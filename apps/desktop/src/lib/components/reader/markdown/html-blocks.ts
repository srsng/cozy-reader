import type { Tokens } from 'marked';
import type { MarkdownToken } from './math';

// marked 块级 html 规则（CommonMark type-6）到空行才结束，会把单换行分隔的
// 多个顶层 html 块合并为一个 token。这里对合并 token 做标签配平扫描，仅在
// 「顶层块级标签闭合 + 换行 + 下一行以新的顶层块级开标签起始」处切分。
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

// 逐个扫描标签/注释；引号包裹的属性值整体跳过（值内可含 > 与假标签）
function scanTags(raw: string): TagMatch[] {
    const matches: TagMatch[] = [];
    const pattern = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(raw)) !== null) {
        if (match[0].startsWith('<!--')) {
            matches.push({ kind: 'comment', name: '', start: match.index, end: pattern.lastIndex });
            continue;
        }

        const name = match[1].toLowerCase();
        const isClose = match[0].startsWith('</');
        const attrs = match[2] ?? '';
        const selfClosing = /\/\s*$/.test(attrs) || VOID_TAGS.has(name);
        matches.push({
            kind: isClose ? 'close' : selfClosing ? 'selfclose' : 'open',
            name,
            start: match.index,
            end: pattern.lastIndex
        });
    }

    return matches;
}

function lineStartIndex(raw: string, index: number): number {
    const previousNewline = raw.lastIndexOf('\n', index - 1);
    return previousNewline + 1;
}

function isLineStart(raw: string, index: number): boolean {
    return lineStartIndex(raw, index) === index;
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
    // 跳过空行后，下一非空行须以顶层块级开标签起始（行首无缩进内容）
    let cursor = from;
    while (cursor < raw.length) {
        const lineEnd = raw.indexOf('\n', cursor);
        const line = raw.slice(cursor, lineEnd === -1 ? raw.length : lineEnd);
        if (line.trim()) {
            const firstTag = tags.find(
                (tag) => tag.start >= cursor && tag.start < cursor + line.length
            );
            return (
                firstTag !== undefined &&
                firstTag.start === cursor &&
                firstTag.kind === 'open' &&
                BLOCK_LEVEL_TAGS.has(firstTag.name)
            );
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

    for (let i = 0; i < tags.length; i += 1) {
        const tag = tags[i];

        if (rawContentTag) {
            if (tag.kind === 'close' && tag.name === rawContentTag) {
                rawContentTag = undefined;
                const nextStart = endsLine(raw, tag.end);
                if (
                    nextStart !== undefined &&
                    depth === 0 &&
                    nextLineStartsBlockTag(raw, nextStart, tags)
                ) {
                    pieces.push(makePiece(token, raw.slice(pieceStart, nextStart)));
                    pieceStart = nextStart;
                }
            }
            continue;
        }

        if (tag.kind === 'comment' || tag.kind === 'selfclose') {
            // 顶层注释/自闭合标签独立成行时也可作为切分点
            if (depth === 0 && isLineStart(raw, tag.start)) {
                const nextStart = endsLine(raw, tag.end);
                if (nextStart !== undefined && nextLineStartsBlockTag(raw, nextStart, tags)) {
                    pieces.push(makePiece(token, raw.slice(pieceStart, nextStart)));
                    pieceStart = nextStart;
                }
            }
            continue;
        }

        if (tag.kind === 'open') {
            if (RAW_CONTENT_TAGS.has(tag.name) && depth === 0) {
                rawContentTag = tag.name;
            }
            depth += 1;
            continue;
        }

        depth = Math.max(0, depth - 1);
        if (depth === 0) {
            const nextStart = endsLine(raw, tag.end);
            if (nextStart !== undefined && nextLineStartsBlockTag(raw, nextStart, tags)) {
                pieces.push(makePiece(token, raw.slice(pieceStart, nextStart)));
                pieceStart = nextStart;
            }
        }
    }

    if (pieceStart === 0) return [token];
    if (pieceStart < raw.length) {
        pieces.push(makePiece(token, raw.slice(pieceStart)));
    }
    return pieces;
}

function makePiece(template: Tokens.HTML, raw: string): Tokens.HTML {
    return { ...template, raw, text: raw };
}

// ---- block 级整块捕获扩展：details 与成对 media 标签 ----

function matchPairedBlock(src: string, tagName: 'details' | 'video' | 'audio'): string | undefined {
    const openPattern = new RegExp(`^<${tagName}(?=[\\s>])`, 'i');
    if (!openPattern.test(src)) return undefined;

    const tagPattern = new RegExp(
        `<${tagName}(?=[\\s>])(?:[^>"']|"[^"]*"|'[^']*')*>|</${tagName}\\s*>`,
        'gi'
    );
    let depth = 0;
    let match: RegExpExecArray | null;

    while ((match = tagPattern.exec(src)) !== null) {
        if (match[0].startsWith('</')) {
            depth -= 1;
            if (depth === 0) {
                const after = match.index + match[0].length;
                const trailing = src.slice(after).match(/^[ \t]*(?:\n|$)/);
                if (!trailing) return undefined;
                return src.slice(0, after + trailing[0].length);
            }
        } else if (!/\/\s*>$/.test(match[0])) {
            depth += 1;
        }
    }

    return undefined;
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
