<script lang="ts">
    import { slide } from 'svelte/transition';
    import { onMount } from 'svelte';
    import { makeBookKey } from '$lib/reader/utils/bookKey';
    import { readerStore } from '$lib/reader/stores/readerStore';
    import { bookDataStore } from '$lib/reader/stores/bookDataStore';
    import { hideAppLayoutHeader } from '$lib/components/layout/appLayoutGridUtils';
    import { getDefaultReaderSettings } from '$lib/reader/constants';
    import Markdown from '$lib/components/reader/markdown/Markdown.svelte';
    import FoliateReader from '$lib/components/reader/foliate/FoliateReader.svelte';

    const { data } = $props();

    // 生成 bookKey
    const bookKey = makeBookKey(data.book.uuid);

    onMount(() => {
        // 将 bookKey 添加到 bookKeys 列表
        const currentBookKeys = readerStore.getBookKeys();
        if (!currentBookKeys.includes(bookKey)) {
            readerStore.setBookKeys([...currentBookKeys, bookKey]);
        }

        // 文本格式也初始化视图状态（进度恢复 + owner 写入权）
        if (data.isText) {
            bookDataStore.setBookData(bookKey, { book: data.book });
            void readerStore.initViewState(
                data.book,
                bookKey,
                true,
                getDefaultReaderSettings(false, false)
            );
        }

        // 阅读页隐藏 titlebar，离开页面后移除覆盖
        if (!data.isText) return hideAppLayoutHeader();
    });
</script>

<div class={data.isText ? 'min-h-full' : 'h-full overflow-hidden'} transition:slide>
    {#if data.isText}
        <!-- 文本格式（txt/md/markdown/html）使用 Markdown 组件 -->
        <div class="mx-auto max-w-3xl p-8">
            <Markdown filePath={data.filePath} content={data.content} {bookKey} />
        </div>
    {:else}
        <!-- epub/pdf/mobi等使用 FoliateReader -->
        <FoliateReader filePath={data.filePath} book={data.book} {bookKey} />
    {/if}
</div>
