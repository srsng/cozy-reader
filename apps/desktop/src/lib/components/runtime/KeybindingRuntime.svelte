<script lang="ts" module>
    import { onMount } from 'svelte';
    import { WORKBENCH_RUNTIME } from '$lib/interaction/workbench/runtime/appServices';
    import { parseUserKeybindingRules } from '$lib/interaction/kernel/keybindings';
    import { USER_SETTINGS } from '$lib/stores/userSettings';
    import { inject } from '$lib/utils/context';
</script>

<script lang="ts">
    const userSettings = inject(USER_SETTINGS);
    const workbenchRuntime = inject(WORKBENCH_RUNTIME);

    $effect(() => {
        const rules = parseUserKeybindingRules($userSettings.keybindings?.rules);
        const disposable = workbenchRuntime.keybindingManager.applyUserKeybindingRules(rules);

        return () => disposable.dispose();
    });

    // 初始化按键绑定
    onMount(() => {
        workbenchRuntime.keybindingManager.init();
        return () => workbenchRuntime.keybindingManager.stopListening();
    });
</script>
