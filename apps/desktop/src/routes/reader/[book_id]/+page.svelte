<script lang="ts">
    import { slide } from 'svelte/transition';
    import { hideAppLayoutHeader } from '$lib/components/layout/appLayoutGridUtils';
    import Markdown from '$lib/components/reader/markdown/Markdown.svelte';
    import FoliateReader from '$lib/components/reader/foliate/FoliateReader.svelte';

    const { data } = $props();

    $effect(() => {
        if (data.renderer === 'foliate') return hideAppLayoutHeader();
    });
</script>

<div class={data.renderer === 'text' ? 'min-h-full' : 'h-full overflow-hidden'} transition:slide>
    {#key data.book.uuid}
        {#if data.renderer === 'text'}
            <!-- 文本格式（txt/md/markdown/html）使用 Markdown 组件 -->
            <div class="mx-auto max-w-3xl p-8">
                <Markdown filePath={data.filePath} book={data.book} />
            </div>
        {:else}
            <!-- epub/pdf/mobi等使用 FoliateReader -->
            <FoliateReader filePath={data.filePath} book={data.book} />
        {/if}
    {/key}
</div>
