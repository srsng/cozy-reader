<script lang="ts">
    import { stripMediaAutoplay } from './html-utils';

    interface Props {
        raw: string;
    }

    const { raw }: Props = $props();

    // 整块捕获的 details token：原样渲染保留浏览器原生折叠交互，
    // 媒体 autoplay 经同一止血处理；样式适配阅读器（边框/marker/间距）。
    const renderedRaw = $derived(stripMediaAutoplay(raw));
</script>

<div class="reader-details border-border bg-muted/20 my-4 rounded-md border px-4 py-2">
    {@html renderedRaw}
</div>

<style>
    .reader-details :global(details) {
        margin: 0.25rem 0;
    }

    .reader-details :global(summary) {
        cursor: pointer;
        font-weight: 500;
        padding: 0.25rem 0;
        user-select: none;
    }

    .reader-details :global(summary:hover) {
        color: var(--color-primary);
    }

    .reader-details :global(details[open] > summary) {
        border-bottom: 1px solid var(--color-border);
        margin-bottom: 0.5rem;
        padding-bottom: 0.5rem;
    }
</style>
