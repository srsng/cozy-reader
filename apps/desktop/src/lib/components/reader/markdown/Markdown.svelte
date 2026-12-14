<script lang="ts" module>
    import type { Book } from '@cozy-reader/database';
    import MarkdownContent from './MarkdownContent.svelte';
    import { lexMarkdown } from './math';
    import { serializeMarkdownCopyFragment } from './markdown-copy';

    interface Props {
        filePath: string;
        content?: string;
        book?: Book;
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
    import { onMount, tick } from 'svelte';
    import { readerStore } from '$lib/reader/stores/readerStore';
    import {
        rangeAtTextOffset,
        textProgressLocator,
        textOffsetFromLocator
    } from '$lib/reader/utils/textProgress';
    import { debounce } from '$lib/reader/utils/debounce';

    import { makeBookKey } from '$lib/reader/utils/bookKey';

    const { content, filePath, book }: Props = $props();
    let bookKey: string;

    let loadedText = $state<string | null>(null);
    let loadError = $state<string | null>(null);
    const tokens = $derived(lexMarkdown(loadedText ?? content ?? ''));

    let containerRef: HTMLDivElement | null = $state(null);
    const saveProgress = debounce((fraction: number, current: number) => {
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

    function onScroll() {
        if (!containerRef) return;
        const scrollEl = document.scrollingElement ?? document.documentElement;
        const max = scrollEl.scrollHeight - scrollEl.clientHeight;
        const fraction = max > 0 ? scrollEl.scrollTop / max : 0;
        saveProgress(fraction, Math.round(fraction * (containerRef.textContent?.length ?? 0)));
    }

    let disposed = false;

    async function restoreProgress(book: Book) {
        await readerStore.initViewState(book, bookKey, {
            renderer: 'text',
            progressInput: saveProgress
        });
        if (disposed) return;
        const state = readerStore.getViewState(bookKey);
        if (state?.textContent == null) {
            loadError = state?.error ?? '无法读取文本';
            return;
        }
        loadedText = state.textContent;
        await tick();
        if (disposed || !containerRef) return;
        const progress = readerStore.getProgress(bookKey);
        const offset = textOffsetFromLocator(progress?.locator);
        if (offset !== null) {
            const range = rangeAtTextOffset(containerRef, offset);
            if (range) {
                const rect = range.getBoundingClientRect();
                const scrollEl = document.scrollingElement ?? document.documentElement;
                scrollEl.scrollTop = rect.top + scrollEl.scrollTop - 100;
            }
        }
        readerStore.setViewInited(bookKey, true);
        window.addEventListener('scroll', onScroll, { passive: true });
    }

    onMount(() => {
        if (!book) return;
        bookKey = makeBookKey(book.uuid);
        void restoreProgress(book).catch((error) => {
            if (!disposed) loadError = error instanceof Error ? error.message : String(error);
        });
        return () => {
            disposed = true;
            window.removeEventListener('scroll', onScroll);
            readerStore.clearViewState(bookKey);
        };
    });
</script>

<div class="markdown" bind:this={containerRef} oncopy={handleCopy}>
    {#if loadError}
        <p role="alert">{loadError}</p>
    {:else if book && loadedText === null}
        <p role="status">正在加载书籍…</p>
    {:else if tokens}
        <MarkdownContent type="init" {tokens} mdSrcPath={filePath} />
    {/if}
</div>
