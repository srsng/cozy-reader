<script lang="ts">
    import { USER_SETTINGS } from '$lib/stores/userSettings';
    import { inject } from '$lib/utils/context';
    import { mode, resetMode, setMode } from 'mode-watcher';
    import {
        ALL_Std_TD_NAMES,
        AppThemeMode2Str,
        AppThemeType2Str,
        DefaultThemeData,
        PonyNameEnum,
        type AppThemeMode,
        type AppThemeType
    } from '$lib/settings/Theme';
    import { Label } from '$ui/label';
    import { applyFourColorsHue, applyThemeType } from '$lib/theme/themeUtils';
    import ThemePreview from '$lib/components/theme/ThemePreview.svelte';
    // import * as Card from '$ui/card';
    import * as Card from '$ui/card';
    import { ButtonList } from '$ui/button-list';
    import { Input } from '$ui/input';
    import { Button } from '$ui/button';
    // import Button from '@cozy-reader/ui/components/button/index';
    // import { Button } from '$ui/button';
    import { updateName } from '$lib/theme/standard';
    import SliderWithControls from '$lib/components/common/slider-with-controls.svelte';
    import { toast } from 'svelte-sonner';
    import { WORKBENCH } from '$lib/interaction/workbench';

    const currentSettings = inject(USER_SETTINGS);
    const workbench = inject(WORKBENCH);

    function setThemeEffect(effect: string) {
        void workbench.executeCommandDetailed({
            commandId: 'theme.effects.set',
            args: [effect]
        });
    }

    // todo: 统一响应主题变化
    function handleThemeType(theme: AppThemeType) {
        $currentSettings.theme.type = theme;
        applyThemeType(theme);
    }

    function handleThemeMode(mode: AppThemeMode) {
        $currentSettings.theme.mode = mode;
        if (mode === 'system') resetMode();
        else setMode(mode);
    }
</script>

<Card.Root>
    <Card.Header>
        <Card.Title>主题模式</Card.Title>
        <Card.Description>选择应用程序的主题模式</Card.Description>
    </Card.Header>
    <Card.Content>
        <ButtonList Map2Str={AppThemeMode2Str} selected={mode.current} onclick={handleThemeMode}
        ></ButtonList>
    </Card.Content>
</Card.Root>

<Card.Root>
    <Card.Header>
        <Card.Title>主题类型</Card.Title>
        <Card.Description>选择主题的配色方案</Card.Description>
    </Card.Header>
    <Card.Content>
        <ButtonList
            Map2Str={AppThemeType2Str}
            selected={$currentSettings.theme.type}
            onclick={handleThemeType}
        ></ButtonList>
    </Card.Content>
</Card.Root>

<Card.Root>
    <Card.Header>
        <Card.Title>主题配置</Card.Title>
        <!-- <Card.Description>配置主题 调整四色主题的色相值</Card.Description> -->
    </Card.Header>
    <Card.Content class="space-y-4">
        {#if $currentSettings.theme.type === 'four_colors'}
            <Card.ContentItem label="色相值" description="1~360°，每一个色相都是一个不同的主题">
                <SliderWithControls
                    bind:value={$currentSettings.theme.data.four_colors.hue}
                    defaultValue={DefaultThemeData.four_colors.hue}
                    min={1}
                    max={360}
                    step={1}
                >
                    {#snippet valueLabel()}
                        <Input
                            bind:value={$currentSettings.theme.data.four_colors.hue}
                            type="number"
                            placeholder="Hue"
                            class="w-20"
                        />
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>
        {:else if $currentSettings.theme.type === 'standard'}
            <!-- <Label>当前主题无配置项</Label> -->
            {#each ALL_Std_TD_NAMES as std_theme_name}
                <div class="flex gap-2 space-y-2">
                    <Button
                        variant={$currentSettings.theme.data.standard.name === std_theme_name
                            ? 'default'
                            : 'outline'}
                        onclick={() => {
                            updateName(std_theme_name);
                            $currentSettings.theme.data.standard.name = std_theme_name;
                        }}
                        >{std_theme_name}
                    </Button>
                </div>
            {/each}
        {:else if $currentSettings.theme.type === 'pony'}
            <div>
                {#each Object.keys(PonyNameEnum) as name}
                    <Button
                        variant={$currentSettings.theme.data?.pony?.name === name
                            ? 'default'
                            : 'outline'}
                        size="sm"
                        onclick={() => console.log('try to set theme Pony', name)}
                    >
                        {name}
                    </Button>
                {/each}
            </div>
        {:else}
            <div>
                <Label>当前主题无配置项: {$currentSettings.theme}</Label>
            </div>
        {/if}
    </Card.Content>
</Card.Root>

<Card.Root>
    <Card.Header>
        <Card.Title>窗口效果</Card.Title>
        <Card.Description>设置窗口背景层效果，需要开启"窗口背景层不透明度"才有效果</Card.Description
        >
        <Card.Action>
            <Card.ContentItem label="窗口背景层不透明度" class="lg:w-128 w-48 md:w-72">
                <SliderWithControls
                    bind:value={$currentSettings.base.bodyTransparent}
                    min={0}
                    max={1}
                    step={0.02}
                    defaultValue={1}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {Math.round($currentSettings.base.bodyTransparent * 100)}%
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>
        </Card.Action>
    </Card.Header>
    <!-- todo: 平台特定 -->
    <Card.Content>
        <Button size="sm" onclick={() => setThemeEffect('none')}>无</Button>
        <!-- **Windows 10/11** -->
        <Button size="sm" onclick={() => setThemeEffect('acrylic')}
            >亚克力</Button
        >
        <!-- **Windows 11 Only** -->
        <Button size="sm" onclick={() => setThemeEffect('mica')}>云母</Button>
        <!-- **Windows 7/10/11(22H1) Only** -->
        <Button
            size="sm"
            onclick={() => {
                setThemeEffect('blur');
                toast.warning('警告', {
                    description: '该效果在Win 10/11较新版本中表现较差，不建议对应系统用户使用'
                });
            }}>模糊</Button
        >
    </Card.Content>
</Card.Root>

<!-- 主题预览 -->
<ThemePreview themeType={$currentSettings.theme.type} />
