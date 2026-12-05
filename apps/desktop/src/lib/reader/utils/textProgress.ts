import type { Locator } from '@cozy-reader/database';

const CHAPTER = 'text';

/**
 * 计算 range 起点在 root 全文中的字符偏移（text-offset locator 用）。
 */
export function textOffsetOf(root: Node, range: Range): number {
    const probe = range.cloneRange();
    probe.selectNodeContents(root);
    probe.setEnd(range.startContainer, range.startOffset);
    return probe.toString().length;
}

/**
 * 将全文字符偏移映射回 DOM Range（ collapsed ）。
 */
export function rangeAtTextOffset(root: Node, offset: number): Range | null {
    const doc = root.ownerDocument;
    if (!doc) return null;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let node: Node | null;
    while ((node = walker.nextNode())) {
        const len = (node as Text).nodeValue?.length ?? 0;
        if (remaining <= len) {
            const range = doc.createRange();
            range.setStart(node, remaining);
            range.collapse(true);
            return range;
        }
        remaining -= len;
    }
    return null;
}

export function textProgressLocator(offset: number): Locator {
    return { kind: 'text-offset', chapter: CHAPTER, offset };
}

/**
 * 从落盘 locator 提取 text-offset 偏移；非 text-offset 返回 null。
 */
export function textOffsetFromLocator(locator: Locator | null | undefined): number | null {
    if (locator?.kind === 'text-offset') return locator.offset;
    return null;
}
