import type { TextQuote } from '@cozy-reader/database';

export type ReanchorResult =
    | { status: 'exact'; range: Range }
    | { status: 'quote'; range: Range }
    | { status: 'fuzzy'; range: Range; score: number }
    | { status: 'orphaned' };

const FUZZY_THRESHOLD = 0.6;

function normalize(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

/**
 * 收集 doc 内全部文本节点及其在归一化全文中的偏移。
 */
function collectText(doc: Document): { full: string; nodes: { node: Text; start: number }[] } {
    const walker = doc.createTreeWalker(doc.body ?? doc, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => {
            const parent = (node as Text).parentElement;
            const tag = parent?.tagName.toLowerCase();
            if (tag === 'script' || tag === 'style') return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        }
    });
    const nodes: { node: Text; start: number }[] = [];
    let full = '';
    let node: Node | null;
    while ((node = walker.nextNode())) {
        const text = (node as Text).nodeValue ?? '';
        nodes.push({ node: node as Text, start: full.length });
        full += text;
    }
    return { full, nodes };
}

/**
 * 将归一化全文中的 [start, end) 区间映射回 DOM Range。
 * 归一化会压缩空白，这里用逐节点累计的原始文本做近似定位。
 */
function rangeFromOffsets(
    nodes: { node: Text; start: number }[],
    full: string,
    start: number,
    end: number
): Range | null {
    if (nodes.length === 0) return null;
    const locate = (offset: number): { node: Text; offset: number } | null => {
        for (let i = 0; i < nodes.length; i++) {
            const { node, start: s } = nodes[i];
            const len = (node.nodeValue ?? '').length;
            if (offset >= s && offset <= s + len) {
                return { node, offset: offset - s };
            }
        }
        const last = nodes[nodes.length - 1];
        return { node: last.node, offset: (last.node.nodeValue ?? '').length };
    };
    const a = locate(start);
    const b = locate(end);
    if (!a || !b) return null;
    const range = nodes[0].node.ownerDocument.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    return range;
}

function similarity(a: string, b: string): number {
    if (a === b) return 1;
    if (!a.length || !b.length) return 0;
    const longer = a.length >= b.length ? a : b;
    const shorter = a.length >= b.length ? b : a;
    let matches = 0;
    const window = longer.length;
    for (let i = 0; i < shorter.length; i++) {
        if (longer[i] === shorter[i]) matches++;
    }
    return matches / window;
}

/**
 * 三级重锚定：quote.exact 全文搜索 → prefix/suffix 模糊匹配 → orphaned。
 * CFI 精确命中由调用方（foliate resolveCFI）先行处理，本函数是 CFI 失效后的 fallback。
 */
export function reanchorByQuote(doc: Document, quote: TextQuote): ReanchorResult {
    const exact = normalize(quote.exact);
    if (!exact) return { status: 'orphaned' };

    const { full, nodes } = collectText(doc);
    const normalizedFull = normalize(full);

    const idx = normalizedFull.indexOf(exact);
    if (idx !== -1) {
        const range = rangeFromOffsets(nodes, normalizedFull, idx, idx + exact.length);
        if (range) return { status: 'quote', range };
    }

    if (quote.prefix || quote.suffix) {
        const prefix = normalize(quote.prefix ?? '');
        const suffix = normalize(quote.suffix ?? '');
        const anchor = prefix || suffix;
        let best: { score: number; start: number } | null = null;
        let from = 0;
        while (from < normalizedFull.length) {
            const hit = normalizedFull.indexOf(anchor, from);
            if (hit === -1) break;
            const candidateStart = prefix ? hit + prefix.length : hit;
            const candidate = normalizedFull.slice(candidateStart, candidateStart + exact.length);
            const score = similarity(candidate, exact);
            if (score >= FUZZY_THRESHOLD && (!best || score > best.score)) {
                best = { score, start: candidateStart };
            }
            from = hit + 1;
        }
        if (best) {
            const range = rangeFromOffsets(
                nodes,
                normalizedFull,
                best.start,
                best.start + exact.length
            );
            if (range) return { status: 'fuzzy', range, score: best.score };
        }
    }

    return { status: 'orphaned' };
}
