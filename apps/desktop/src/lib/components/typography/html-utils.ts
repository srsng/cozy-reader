// {@html raw} 插入 DOM 前的媒体属性处理：剥离 autoplay（打开即播）、
// 补 preload="metadata"。在字符串层处理而非 mount 后 pause()，避免播放竞态。
// 属性解析必须引号感知：只在属性名位置匹配，属性值内的同名子串不受影响。

export interface HtmlAttribute {
    name: string;
    value: string;
    start: number;
    end: number;
}

const ATTRIBUTE_PATTERN = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

// 解析开标签内部（不含 <tagName 与收尾 >）的属性串。
// 引号值整体消费；无引号值按 HTML 规则允许撇号（如 title=it's）。
export function parseAttributes(attrs: string): HtmlAttribute[] {
    const result: HtmlAttribute[] = [];
    ATTRIBUTE_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = ATTRIBUTE_PATTERN.exec(attrs)) !== null) {
        result.push({
            name: match[1].toLowerCase(),
            value: match[2] ?? match[3] ?? match[4] ?? '',
            start: match.index,
            end: ATTRIBUTE_PATTERN.lastIndex
        });
    }

    return result;
}

// 完整标签名匹配（(?=[\s/>]) 而非 \b，避免误伤 <video-player> 等自定义元素）。
// 开标签扫描逐字符消费引号值：无引号值中的撇号（title=it's）是字面字符，
// 不当引号起点；引号值中的 > 不结束标签。未闭合开标签不处理（保持原样）。
function findMediaOpenTags(
    raw: string
): { start: number; end: number; tagName: string; attrs: string }[] {
    const tags: { start: number; end: number; tagName: string; attrs: string }[] = [];
    const openPattern = /<(video|audio)(?=[\s/>])/gi;
    let match: RegExpExecArray | null;

    while ((match = openPattern.exec(raw)) !== null) {
        const attrsStart = openPattern.lastIndex;
        let cursor = attrsStart;
        let quote: string | undefined;

        while (cursor < raw.length) {
            const char = raw[cursor];
            if (quote) {
                if (char === quote) quote = undefined;
            } else if (char === '"' || char === "'") {
                // 引号只在属性值位置开启（前一个非空字符是 =）；否则是字面字符
                const before = raw.slice(attrsStart, cursor).trimEnd();
                if (before.endsWith('=')) quote = char;
            } else if (char === '>') {
                break;
            }
            cursor += 1;
        }

        if (cursor >= raw.length) continue;
        tags.push({
            start: match.index,
            end: cursor + 1,
            tagName: match[1],
            attrs: raw.slice(attrsStart, cursor)
        });
        openPattern.lastIndex = cursor + 1;
    }

    return tags;
}

export function stripMediaAutoplay(raw: string): string {
    const tags = findMediaOpenTags(raw);
    if (tags.length === 0) return raw;

    let result = '';
    let cursor = 0;
    for (const tag of tags) {
        const attributes = parseAttributes(tag.attrs);
        const autoplay = attributes.find((attribute) => attribute.name === 'autoplay');
        let inner = tag.attrs;
        if (autoplay) {
            // 连同前导空白一起删除，避免留下双空格
            let start = autoplay.start;
            while (start > 0 && /\s/.test(inner[start - 1])) start -= 1;
            inner = inner.slice(0, start) + inner.slice(autoplay.end);
        }

        const selfClosing = /\/\s*$/.test(inner);
        if (selfClosing) inner = inner.replace(/\/\s*$/, '');

        if (!attributes.some((attribute) => attribute.name === 'preload')) {
            inner = `${inner.replace(/\s+$/, '')} preload="metadata"`;
        } else {
            inner = inner.replace(/\s+$/, '');
        }

        result +=
            raw.slice(cursor, tag.start) + `<${tag.tagName}${inner}${selfClosing ? ' />' : '>'}`;
        cursor = tag.end;
    }

    return result + raw.slice(cursor);
}
