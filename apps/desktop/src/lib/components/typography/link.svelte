<script lang="ts" module>
    import { mergeProps } from 'bits-ui';
    import { writeClipboard } from '$lib/backend/clipboard';
    import { cn } from '$lib/utils';
    import * as Tooltip from '$ui/tooltip';
    import { Link as LinkIcon } from 'lucide-svelte';
    import type { Snippet } from 'svelte';
    import type { HTMLAnchorAttributes } from 'svelte/elements';
    import { MARKDOWN_RAW_TEXT_ATTRIBUTE } from '$components/reader/markdown/markdown-copy';

    function handleClick(e: MouseEvent, href: string) {
        e.stopPropagation();

        if (!e.ctrlKey) {
            writeClipboard(href, {
                message: '链接已复制'
                // description: '按住 Ctrl 键点击链接以跳转'
            });
            e.preventDefault();
        }
    }

    type LinkChildToken = { type: string; text?: string; raw?: string };

    type Props = {
        href: string;
        children: Snippet;
        raw?: string;
        text?: string;
        tokens?: LinkChildToken[];
        mdSrcPath?: string;
    } & HTMLAnchorAttributes;

    // 徽标图链 [![alt](img)](url) 或行内 HTML 形式 [<img ...>](url)：
    // 子 token 仅一个图片（忽略空白 text）时不加前缀图标与下划线，避免破坏徽标外观
    function isBadgeLink(tokens: LinkChildToken[] | undefined): boolean {
        if (!tokens) return false;
        const meaningful = tokens.filter(
            (token) => !(token.type === 'text' && !token.text?.trim())
        );
        if (meaningful.length !== 1) return false;

        const only = meaningful[0];
        if (only.type === 'image') return true;

        // 行内 HTML 形式 [<img ...>](url)
        const raw = only.raw?.trim() ?? '';

        return only.type === 'html' && /^<img(?=[\s/>])[^>]*>$/i.test(raw);
    }
</script>

<script lang="ts">
    let {
        href,
        children,
        class: className,
        raw: _raw,
        text: _text,
        tokens,
        mdSrcPath: _mdSrcPath,
        ...restProps
    }: Props = $props();

    const isBadge = $derived(isBadgeLink(tokens));

    const anchorProps = $derived({
        href,
        target: '_blank',
        rel: 'noopener noreferrer',
        class: cn(
            'leading-[inherit]',
            isBadge ? undefined : 'text-primary underline-offset-4 hover:underline',
            className
        ),
        onclick: (e: MouseEvent) => handleClick(e, href),
        [MARKDOWN_RAW_TEXT_ATTRIBUTE]: _raw,
        ...restProps
    });
</script>

<Tooltip.Provider>
    <Tooltip.Root>
        <Tooltip.Trigger>
            {#snippet child({ props })}
                {@const { type: _type, ...tooltipProps } = props}
                <a {...mergeProps(anchorProps, tooltipProps)}>
                    {#if !isBadge}
                        <LinkIcon
                            aria-hidden="true"
                            class="text-muted-foreground pointer-events-none mr-1 inline size-3 align-[0.1em]"
                        />
                    {/if}
                    {@render children()}
                </a>
            {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content>
            <p>{href}</p>
        </Tooltip.Content>
    </Tooltip.Root>
</Tooltip.Provider>
