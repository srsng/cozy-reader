<script lang="ts">
    import type { Snippet } from 'svelte';
    import { onMount } from 'svelte';
    import { createDefaultCommandContext } from '$lib/interaction/workbench/adapters/defaultCommandContext';
    import { WORKBENCH_RUNTIME } from '$lib/interaction/workbench/runtime/appServices';
    import {
        createReaderContribution,
        READER_COMMAND_SCOPE,
        createReaderCommandRuntime
    } from '$lib/reader/interaction';
    import { READER_SETTINGS } from '$lib/reader/stores/readerSettings';
    import { APP_STATE } from '$lib/stores/appState';
    import { USER_SETTINGS } from '$lib/stores/userSettings';
    import { inject } from '$lib/utils/context';

    const { children }: { children: Snippet } = $props();

    const appState = inject(APP_STATE);
    const workbenchRuntime = inject(WORKBENCH_RUNTIME);
    const readerSettings = inject(READER_SETTINGS);
    const userSettings = inject(USER_SETTINGS);

    onMount(() => {
        const readerCommandScope = workbenchRuntime.registerCommandScope(READER_COMMAND_SCOPE, () =>
            createDefaultCommandContext({
                appState,
                contextKeys: workbenchRuntime.contextKeys,
                userSettings
            })
        );
        const readerContribution = workbenchRuntime.registerContribution(
            createReaderContribution({
                runtime: createReaderCommandRuntime(workbenchRuntime.contextKeys),
                readerSettings
            })
        );

        return () => {
            readerContribution.dispose();
            readerCommandScope.dispose();
        };
    });
</script>

{@render children?.()}
