<script lang="ts" module>
    import { onMount } from 'svelte';
    import { applyFourColorsHue, initializeTheme } from '$lib/theme/themeUtils';
    import { USER_SETTINGS } from '$lib/stores/userSettings';
    import { inject } from '$lib/utils/context';
    import type { Theme as WindowTheme } from '@tauri-apps/api/window';
    import { isTauriHost } from '$lib/platform/host';
    import { mode, ModeWatcher } from 'mode-watcher';
    import type { AppThemeEffects } from '$lib/settings/Theme';
    import { loadEffects } from './windowEffects';
    import { APP_STATE } from '$lib/stores/appState';
</script>

<script lang="ts">
    const userSettings = inject(USER_SETTINGS);
    const appState = inject(APP_STATE);
    // web 端无原生窗口特效，相关操作 no-op
    async function applyWindowEffect(effect: AppThemeEffects): Promise<void> {
        if (!isTauriHost()) return;
        const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const w = getCurrentWebviewWindow();
        await w.clearEffects();
        if (effect === 'none') return;
        const toEffects = await loadEffects();
        await w.setEffects({ effects: toEffects[effect] });
    }

    function canUseEffect(effect: AppThemeEffects): boolean {
        switch (effect) {
            case 'none':
                return true;
            case 'blur':
                return $appState.theme.effectAvailability.blur;
            case 'mica':
                return $appState.theme.effectAvailability.mica;
            case 'acrylic':
                return $appState.theme.effectAvailability.acrylic;
        }
    }

    // 同步 web的主题mode 与 window的主题
    $effect(() => {
        // 使用 mode.current 变化触发
        mode.current;
        if (!isTauriHost()) return;
        void import('@tauri-apps/api/webviewWindow').then(({ getCurrentWebviewWindow }) => {
            const w = getCurrentWebviewWindow();
            void w.theme().then((theme) => {
                if (mode.current !== theme) {
                    void w.setTheme(mode.current as WindowTheme);
                }
            });
        });
    });

    // todo: 统一响应主题变化
    $effect(() => {
        applyFourColorsHue($userSettings.theme.data.four_colors.hue);
    });

    $effect(() => {
        const requestedEffect = $userSettings.theme.effects;
        $appState.theme.effectAvailability;
        const effect = canUseEffect(requestedEffect) ? requestedEffect : 'none';

        applyWindowEffect(effect).catch((error) => {
            console.error(`Failed to apply window effect "${effect}":`, error);
        });
    });

    onMount(() => {
        // 初始化 app web主题
        initializeTheme($userSettings.theme.type, $userSettings.theme.data);

        // 初始化窗口 theme（web 端无原生窗口）
        if (isTauriHost()) {
            void import('@tauri-apps/api/webviewWindow').then(({ getCurrentWebviewWindow }) =>
                getCurrentWebviewWindow()
                    .setTheme(mode.current as WindowTheme)
                    .catch((e) => console.error(e))
            );
        }
    });
</script>

<ModeWatcher
    defaultMode={$userSettings.theme.mode}
    defaultTheme={$userSettings.theme.type}
    disableTransitions={false}
/>
