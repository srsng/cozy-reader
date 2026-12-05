<script lang="ts" module>
    import MarkdownContent from './MarkdownContent.svelte';
    import { lexMarkdown } from './math';
    import { serializeMarkdownCopyFragment } from './markdown-copy';

    interface Props {
        filePath: string;
        content: string | undefined;
        bookKey?: string;
    }

    function handleCopy(event: ClipboardEvent) {
        const selection = document.getSelection();

        if (
            !selection ||
            selection.isCollapsed ||
            selection.rangeCount === 0 ||
            !event.clipboardData
        ) {
            return;
        }

        let hasMarkdownCopyText = false;
        const copiedText: string[] = [];

        for (let index = 0; index < selection.rangeCount; index += 1) {
            const range = selection.getRangeAt(index);
            const serialized = serializeMarkdownCopyFragment(range.cloneContents());

            if (serialized === null) {
                copiedText.push(range.toString());
                continue;
            }

            hasMarkdownCopyText = true;
            copiedText.push(serialized);
        }

        if (!hasMarkdownCopyText) {
            return;
        }

        event.clipboardData.setData('text/plain', copiedText.join('\n'));
        event.preventDefault();
    }
</script>

<script lang="ts">
    import { onMount, onDestroy, tick } from 'svelte';
    import { readerStore } from '$lib/reader/stores/readerStore';
    import { bookDataStore } from '$lib/reader/stores/bookDataStore';
    import {
        textOffsetOf,
        rangeAtTextOffset,
        textProgressLocator,
        textOffsetFromLocator
    } from '$lib/reader/utils/textProgress';
    import { debounce } from '$lib/reader/utils/debounce';

    const { content, filePath, bookKey }: Props = $props();

    const tokens = $derived(lexMarkdown(content ?? ''));

    let containerRef: HTMLDivElement | null = $state(null);

    const saveProgress = debounce(() => {
        if (!bookKey || !containerRef) return;
        const scrollEl = document.scrollingElement ?? document.documentElement;
        const max = scrollEl.scrollHeight - scrollEl.clientHeight;
        const fraction = max > 0 ? scrollEl.scrollTop / max : 0;
        const total = containerRef.textContent?.length ?? 0;
        const current = Math.round(fraction * total);
        readerStore.setProgress(
            bookKey,
            '',
            null,
            { current: 1, total: 1 },
            { current: Math.round(fraction * 100), total: 100 },
            { section: 0, total: 0 },
            undefined,
            textProgressLocator(current)
        );
    }, 500);

    const onScroll = () => saveProgress();

    onMount(async () => {
        if (!bookKey) return;
        await tick();
        const config = bookDataStore.getConfig(bookKey);
        const offset = textOffsetFromLocator(config?.locator);
        if (offset !== null && containerRef) {
            const range = rangeAtTextOffset(containerRef, offset);
            if (range) {
                const rect = range.getBoundingClientRect();
                const scrollEl = document.scrollingElement ?? document.documentElement;
                scrollEl.scrollTop = rect.top + scrollEl.scrollTop - 100;
            }
        }
        window.addEventListener('scroll', onScroll, { passive: true });
    });

    onDestroy(() => {
        if (typeof window !== 'undefined') {
            window.removeEventListener('scroll', onScroll);
        }
        saveProgress.flush();
    });
</script>

<div class="markdown" bind:this={containerRef} oncopy={handleCopy}>
    {#if tokens}
        <MarkdownContent type="init" {tokens} mdSrcPath={filePath} />
    {/if}
</div>
