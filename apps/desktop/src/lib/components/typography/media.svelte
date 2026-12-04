<script lang="ts">
    import { convertFileSrc } from '@tauri-apps/api/core';
    import { resolveMarkdownImageSource, shouldUseTauriAssetProtocol } from './image-utils';
    import { parseAttributes, stripMediaAutoplay } from './html-utils';

    interface Props {
        raw: string;
        mdSrcPath?: string;
    }

    const { raw, mdSrcPath = '' }: Props = $props();

    // 简单形态（单一 src 属性、无子标签）用原生 Svelte 媒体元素渲染：
    // controls + preload="metadata"、无 autoplay，点击播放；本地相对路径
    // 复用 image-utils 解析 + asset 协议（与 image.svelte 同范式）。
    // 复杂形态（多 source 子标签、track 等）回退整块 html（经 autoplay 止血）。
    const parsed = $derived.by(() => {
        const openTag = raw.match(/^<(video|audio)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/i);
        if (!openTag) return null;

        const tagName = openTag[1].toLowerCase() as 'video' | 'audio';
        const inner = raw.slice(openTag[0].length, raw.lastIndexOf('</'));
        if (inner.trim()) return null;

        // 引号感知解析属性名/值，避免子串匹配命中其他属性值内的同名字样
        const attributes = parseAttributes(openTag[2] ?? '');
        const get = (name: string) => attributes.find((attribute) => attribute.name === name);
        const srcAttribute = get('src');
        if (!srcAttribute?.value) return null;

        const resolve = (href: string) => {
            const resolved = resolveMarkdownImageSource(href, mdSrcPath);
            // SSR（测试/预渲染）无 Tauri internals，退回已解析路径
            const canConvert = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
            return shouldUseTauriAssetProtocol(resolved) && canConvert
                ? convertFileSrc(resolved)
                : resolved;
        };

        const posterAttribute = get('poster');
        return {
            tagName,
            src: resolve(srcAttribute.value),
            width: get('width')?.value || undefined,
            height: get('height')?.value || undefined,
            poster: posterAttribute?.value ? resolve(posterAttribute.value) : undefined,
            muted: get('muted') !== undefined,
            loop: get('loop') !== undefined
        };
    });

    const fallbackRaw = $derived(stripMediaAutoplay(raw));
</script>

{#if parsed}
    {#if parsed.tagName === 'video'}
        <video
            src={parsed.src}
            width={parsed.width}
            height={parsed.height}
            poster={parsed.poster}
            muted={parsed.muted}
            loop={parsed.loop}
            controls
            preload="metadata"
            class="my-4 max-w-full rounded-md"
        ></video>
    {:else}
        <audio
            src={parsed.src}
            muted={parsed.muted}
            loop={parsed.loop}
            controls
            preload="metadata"
            class="my-4 max-w-full"
        ></audio>
    {/if}
{:else}
    <div class="reader-media-fallback my-4">
        {@html fallbackRaw}
    </div>
{/if}
