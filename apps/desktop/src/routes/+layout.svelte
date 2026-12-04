<script lang="ts">
    import '../app.css';
    // types
    import type { LayoutData } from './$types';
    import { type Snippet } from 'svelte';
    // tool funcs
    import { provide } from '$lib/utils/context';
    import { onDestroy } from 'svelte';
    import { tiltUp } from '$lib/animation';
    import { scale } from 'svelte/transition';

    // stores
    import { USER_SETTINGS } from '$lib/stores/userSettings';
    import { APP_STATE } from '$lib/stores/appState';
    import { READER_SETTINGS } from '$lib/reader/stores/readerSettings';
    import { readerStore } from '$lib/reader/stores/readerStore';
    import { PENDING_PERSISTENCE_MANAGER } from '$lib/stores/pendingPersistence';
    import { page } from '$app/state';
    import {
        createPendingPersistenceManager,
        registerPersistentWritable
    } from '$lib/utils/persistence';

    // background functions
    import BackgroundRuntime from '$lib/components/runtime/BackgroundRuntime.svelte';

    // services
    import { WORKBENCH } from '$lib/interaction/workbench';
    import {
        createAppServices,
        WORKBENCH_RUNTIME
    } from '$lib/interaction/workbench/runtime/appServices';

    // tool components
    import AppStateRuntime from '$lib/components/runtime/AppStateRuntime.svelte';
    import ThemeRuntime from '$lib/components/runtime/ThemeRuntime.svelte';
    import ZoomRuntime from '$lib/components/runtime/ZoomRuntime.svelte';
    import WindowRuntime from '$lib/components/runtime/WindowRuntime.svelte';
    import KeybindingRuntime from '$lib/components/runtime/KeybindingRuntime.svelte';
    import UIOpacityRuntime from '$lib/components/runtime/UIOpacityRuntime.svelte';
    import CommandPalette from '$lib/components/commands/CommandPalette.svelte';
    import { Toaster } from '$ui/sonner';

    // ui components
    import AppTitleBar from '$lib/components/layout/AppTitleBar.svelte';
    import { ScrollArea } from '$ui/scroll-area';

    const { data, children }: { data: LayoutData; children: Snippet } = $props();

    const { appState, userSettings, readerSettings } = data;
    const appServices = createAppServices({ appState, userSettings });
    const pendingPersistenceManager = createPendingPersistenceManager();
    const unregisterUserSettingsPending = registerPersistentWritable(pendingPersistenceManager, {
        id: 'settings.user',
        label: '用户设置',
        store: userSettings
    });
    const unregisterReaderSettingsPending = registerPersistentWritable(pendingPersistenceManager, {
        id: 'reader.settings',
        label: '阅读器设置',
        store: readerSettings
    });
    const unregisterReaderPending = readerStore.registerPendingSources(pendingPersistenceManager);

    provide(APP_STATE, appState);
    provide(USER_SETTINGS, userSettings);
    provide(READER_SETTINGS, readerSettings);
    provide(PENDING_PERSISTENCE_MANAGER, pendingPersistenceManager);

    provide(WORKBENCH, appServices.facade);
    provide(WORKBENCH_RUNTIME, appServices.runtime);

    onDestroy(() => {
        unregisterUserSettingsPending();
        unregisterReaderSettingsPending();
        unregisterReaderPending();
        appServices.dispose();
    });
</script>

<svelte:head>
    <title>{page.data.metaData.title}</title>
    <meta name="description" content={page.data.metaData.description} />
</svelte:head>

<svelte:body />
<!-- <svelte:document transition:scale /> -->

<AppStateRuntime />
<ThemeRuntime />
<ZoomRuntime />
<WindowRuntime />
<KeybindingRuntime />
<UIOpacityRuntime />
<CommandPalette />

<div class="app-viewport">
    <div class="app-layout" role="application" in:tiltUp out:scale>
        <AppTitleBar className="header" />
        <main class="main-area">
            <BackgroundRuntime />
            <ScrollArea class="main-area-content">
                {@render children?.()}
            </ScrollArea>
        </main>

        <!-- 侧栏通过aside-l aside-r设定 -->
        <!-- <div class="aside-l"></div> -->
        <!-- <div class="aside-r"></div> -->
        <div class="footer"></div>
    </div>
</div>

<Toaster />

<!-- todo: 根据AppTitleBar是否存在动态调整mt等样式 -->

<style></style>
