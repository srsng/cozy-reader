<script lang="ts">
    import { assetUrl } from '$lib/platform/assetUrl';
    import { resolveMarkdownImageSource, shouldUseTauriAssetProtocol } from './image-utils';

    interface Props {
        href?: string;
        title?: string;
        text?: string;
        mdSrcPath?: string;
    }

    const { href = '', title = undefined, text = '', mdSrcPath = '' }: Props = $props();

    const imgSrc = $derived.by(() => {
        const src = resolveMarkdownImageSource(href, mdSrcPath);

        return shouldUseTauriAssetProtocol(src) ? assetUrl(src) : src;
    });
</script>

<img src={imgSrc} {title} alt={text} class="inline-block" loading="lazy" />
