// {@html raw} 插入 DOM 前的媒体属性处理：剥离 autoplay（打开即播）、
// 补 preload="metadata"。在字符串层处理而非 mount 后 pause()，避免播放竞态。

// [^>]* 会在属性值含 > 时提前截断（如 title="a>b"），需跳过引号包裹的属性值
const MEDIA_OPEN_TAG_PATTERN = /<(video|audio)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const AUTOPLAY_ATTR_PATTERN = /\sautoplay(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/gi;
const PRELOAD_ATTR_PATTERN = /\spreload\s*=/i;

function stripAutoplayFromTag(tag: string): string {
    return tag.replace(AUTOPLAY_ATTR_PATTERN, '');
}

function ensurePreload(tag: string): string {
    if (PRELOAD_ATTR_PATTERN.test(tag)) return tag;
    // 在开标签收尾的 > 或 /> 前插入 preload="metadata"
    return tag.replace(/\s*\/?>$/, ' preload="metadata"$&');
}

export function stripMediaAutoplay(raw: string): string {
    return raw.replace(MEDIA_OPEN_TAG_PATTERN, (tag) => ensurePreload(stripAutoplayFromTag(tag)));
}
