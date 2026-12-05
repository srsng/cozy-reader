<script lang="ts" module>
    import ConfigurableBar from './ConfigurableBar.svelte';
    import { inject } from '$lib/utils/context';
    import { USER_SETTINGS } from '$lib/stores/userSettings';
    import { WORKBENCH } from '$lib/interaction/workbench';
    import { synthesizeTitleBarConfig } from '$lib/interaction/workbench/queries/titlebarLayout';
    import { getAvailableTitleBarContributions } from './titlebarContributions';
    import { createDeferredInvalidation } from '$lib/utils/deferredInvalidation';
    import { slide } from 'svelte/transition';
    import { cn } from '$utils';
    import { titleBarSurfaceClass } from './titlebarLayout';
    import { onDestroy } from 'svelte';
</script>

<script lang="ts">
    const currentSettings = inject(USER_SETTINGS);
    const workbench = inject(WORKBENCH);

    const {
        className,
        ...others
    }: {
        className?: string;
    } = $props();

    let menuChangeVersion = $state(0);
    const invalidate = createDeferredInvalidation(() => {
        menuChangeVersion += 1;
    });
    const disposable = workbench.titleBarQuery.onDidChange(() => {
        invalidate.schedule();
    });
    onDestroy(() => {
        disposable.dispose();
        invalidate.dispose();
    });

    // 只读合成：缺失 contribution 与空配置在 query 层补齐，不写回 settings。
    const titleBarConfig = $derived.by(() => {
        menuChangeVersion;
        return synthesizeTitleBarConfig(
            $currentSettings.layout.layoutConfigs.titlebar,
            getAvailableTitleBarContributions(workbench.titleBarQuery)
        );
    });
</script>

<!-- todo: 优化样式设置 -->
<div
    id="titlebar"
    data-tauri-drag-region
    class:hidden={!$currentSettings.layout.titlebar}
    class:border-b={$currentSettings.base.layoutControlsOutline}
    class:border-muted={$currentSettings.base.layoutControlsOutline}
    class={cn(titleBarSurfaceClass, className)}
    {...others}
    transition:slide={{ axis: 'y' }}
>
    <ConfigurableBar data-tauri-drag-region config={titleBarConfig} />
</div>

<style>
</style>
