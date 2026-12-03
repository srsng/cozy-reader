<script lang="ts" module>
    import { inject } from '$lib/utils/context';
    import { USER_SETTINGS } from '$lib/stores/userSettings';

    import { Button } from '$ui/button';
    import * as Card from '$ui/card';
    import { Switch } from '$ui/switch';
    import { RotateCcw } from 'lucide-svelte';
    import { Input } from '$ui/input';
    import { Separator } from '$ui/separator';
    import {
        DEFAULT_LIGHT_OPACITY,
        DEFAULT_DARK_OPACITY,
        DEFAULT_LIGHT_OVERLAY_OPACITY,
        DEFAULT_DARK_OVERLAY_OPACITY
    } from '$lib/settings/background';
    import { Label } from '$ui/label';
    import SliderWithControls from '$lib/components/common/slider-with-controls.svelte';
</script>

<script lang="ts">
    const currentSettings = inject(USER_SETTINGS);
</script>

<!-- 背景遮罩层 -->
<Card.Root>
    <Card.Header>
        <Card.Title>背景遮罩层</Card.Title>
        <Card.Description>在背景图片上方添加颜色遮罩和滤镜效果</Card.Description>
        <Card.Action>
            <Switch bind:checked={$currentSettings.background.global.backgroundOverlay.enabled} />
        </Card.Action>
    </Card.Header>
    <Separator />
    {#if $currentSettings.background.global.backgroundOverlay.enabled}
        <Card.Content class="space-y-4">
            <!-- 遮罩颜色 -->
            <Card.ContentItem label="遮罩颜色" description="选择遮罩层的颜色">
                <Input
                    type="color"
                    bind:value={$currentSettings.background.global.backgroundOverlay.color}
                    class="h-10 w-20"
                />
                <span class="text-muted-foreground ml-4 font-mono text-sm">
                    {$currentSettings.background.global.backgroundOverlay.color.toUpperCase()}
                </span>
                <Button
                    variant="outline"
                    size="icon"
                    onclick={() =>
                        ($currentSettings.background.global.backgroundOverlay.color = '#000000')}
                >
                    <RotateCcw />
                </Button>
            </Card.ContentItem>
            <!-- 遮罩不透明度设置 -->
            <div class="space-y-3">
                <Label class="text-base font-medium">遮罩不透明度设置</Label>

                <!-- 亮色模式遮罩不透明度 -->
                <Card.ContentItem
                    label="亮色模式遮罩不透明度"
                    description="调整亮色主题下的遮罩层不透明度: 0~100%"
                >
                    <SliderWithControls
                        bind:value={
                            $currentSettings.background.global.backgroundOverlay.opacity.light
                        }
                        defaultValue={DEFAULT_LIGHT_OPACITY}
                        min={0}
                        max={1}
                        step={0.01}
                    >
                        {#snippet valueLabel()}
                            <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                                {Math.round(
                                    $currentSettings.background.global.backgroundOverlay.opacity
                                        .light * 100
                                )}%
                            </span>
                        {/snippet}
                    </SliderWithControls>
                </Card.ContentItem>

                <!-- 暗色模式遮罩不透明度 -->
                <Card.ContentItem
                    label="暗色模式遮罩不透明度"
                    description="调整暗色主题下的遮罩层不透明度: 0~100%"
                >
                    <SliderWithControls
                        bind:value={
                            $currentSettings.background.global.backgroundOverlay.opacity.dark
                        }
                        defaultValue={DEFAULT_DARK_OPACITY}
                        min={0}
                        max={1}
                        step={0.01}
                    >
                        {#snippet valueLabel()}
                            <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                                {Math.round(
                                    $currentSettings.background.global.backgroundOverlay.opacity
                                        .dark * 100
                                )}%
                            </span>
                        {/snippet}
                    </SliderWithControls>
                </Card.ContentItem>
            </div>
            <!-- 亮度 -->
            <!-- <Card.ContentItem label="亮度" description="调整亮度: 0~200%">
				<Slider
					type="single"
					class="flex-1"
					bind:value={$currentSettings.background.global.backgroundOverlay.filters.brightness}
					min={0}
					max={2}
					step={0.01}
				/>
				<span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
					{Math.round(
						$currentSettings.background.global.backgroundOverlay.filters.brightness * 100
					)}%
				</span>
				<Button
					variant="outline"
					size="icon"
					onclick={() => {
						$currentSettings.background.global.backgroundOverlay.filters.brightness = 1;
					}}
				>
					<RotateCcw />
				</Button>
			</Card.ContentItem> -->
            <!-- 对比度 -->
            <!-- <Card.ContentItem label="对比度" description="调整对比度: 0~200%">
				<Slider
					type="single"
					class="flex-1"
					bind:value={$currentSettings.background.global.backgroundOverlay.filters.contrast}
					min={0}
					max={2}
					step={0.01}
				/>
				<span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
					{Math.round($currentSettings.background.global.backgroundOverlay.filters.contrast * 100)}%
				</span>
				<Button
					variant="outline"
					size="icon"
					onclick={() =>
						($currentSettings.background.global.backgroundOverlay.filters.contrast = 1)}
				>
					<RotateCcw />
				</Button>
			</Card.ContentItem> -->
            <!-- 饱和度 -->
            <!-- <Card.ContentItem label="饱和度" description="调整饱和度: 0~2">
				<Slider
					type="single"
					class="flex-1"
					bind:value={$currentSettings.background.global.backgroundOverlay.filters.saturate}
					min={0}
					max={2}
					step={0.01}
				/>
				<span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
					{Math.round($currentSettings.background.global.backgroundOverlay.filters.saturate * 100)}%
				</span>
				<Button
					variant="outline"
					size="icon"
					onclick={() =>
						($currentSettings.background.global.backgroundOverlay.filters.saturate = 1)}
				>
					<RotateCcw />
				</Button>
			</Card.ContentItem> -->
            <!-- 模糊 -->
            <!-- <Card.ContentItem label="模糊" description="调整模糊程度: 0~20px">
				<Slider
					type="single"
					class="flex-1"
					bind:value={$currentSettings.background.global.backgroundOverlay.filters.blur}
					min={0}
					max={20}
					step={0.1}
				/>
				<span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
					{$currentSettings.background.global.backgroundOverlay.filters.blur.toFixed(1)}px
				</span>
				<Button
					variant="outline"
					size="icon"
					onclick={() => ($currentSettings.background.global.backgroundOverlay.filters.blur = 0)}
				>
					<RotateCcw />
				</Button>
			</Card.ContentItem> -->
            <!-- 灰度 -->
            <!-- <Card.ContentItem label="灰度" description="调整灰度程度: 0~100%">
				<Slider
					type="single"
					class="flex-1"
					bind:value={$currentSettings.background.global.backgroundOverlay.filters.grayscale}
					min={0}
					max={1}
					step={0.01}
				/>
				<span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
					{Math.round(
						$currentSettings.background.global.backgroundOverlay.filters.grayscale * 100
					)}%
				</span>
				<Button
					variant="outline"
					size="icon"
					onclick={() =>
						($currentSettings.background.global.backgroundOverlay.filters.grayscale = 0)}
				>
					<RotateCcw />
				</Button>
			</Card.ContentItem> -->

            <!-- 色相旋转 -->
            <!-- <Card.ContentItem label="色相旋转" description="调整色相旋转角度: 0~360°">
				<Slider
					type="single"
					class="flex-1"
					bind:value={$currentSettings.background.global.backgroundOverlay.filters.hueRotate}
					min={0}
					max={360}
					step={1}
				/>
				<span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
					{Math.round($currentSettings.background.global.backgroundOverlay.filters.hueRotate)}°
				</span>
				<Button
					variant="outline"
					size="icon"
					onclick={() =>
						($currentSettings.background.global.backgroundOverlay.filters.hueRotate = 0)}
				>
					<RotateCcw />
				</Button>
			</Card.ContentItem> -->

            <!-- 反转 -->
            <!-- <Card.ContentItem label="反转" description="调整反转程度: 0~100%">
				<Slider
					type="single"
					class="flex-1"
					bind:value={$currentSettings.background.global.backgroundOverlay.filters.invert}
					min={0}
					max={1}
					step={0.01}
				/>
				<span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
					{Math.round($currentSettings.background.global.backgroundOverlay.filters.invert * 100)}%
				</span>
				<Button
					variant="outline"
					size="icon"
					onclick={() => ($currentSettings.background.global.backgroundOverlay.filters.invert = 0)}
				>
					<RotateCcw />
				</Button>
			</Card.ContentItem> -->
        </Card.Content>
    {:else}
        <Card.Content class="flex flex-col items-center justify-center space-y-2 py-8 text-center">
            <p class="text-muted-foreground font-medium">背景遮罩层已禁用</p>
            <p class="text-muted-foreground text-sm">启用上方开关以使用背景遮罩层效果</p>
        </Card.Content>
    {/if}
</Card.Root>

<!-- 上层遮罩层 -->
<Card.Root>
    <Card.Header>
        <Card.Title>上层遮罩层</Card.Title>
        <Card.Description>在所有内容上方添加颜色遮罩和滤镜效果</Card.Description>
        <Card.Action>
            <Switch bind:checked={$currentSettings.background.global.topOverlay.enabled} />
        </Card.Action>
    </Card.Header>
    <Separator />
    {#if $currentSettings.background.global.topOverlay.enabled}
        <Card.Content class="space-y-4">
            <!-- 遮罩颜色 -->
            <Card.ContentItem label="遮罩颜色" description="选择遮罩层的颜色">
                <Input
                    type="color"
                    bind:value={$currentSettings.background.global.topOverlay.color}
                    class="h-10 w-20"
                />
                <span class="text-muted-foreground ml-4 font-mono text-sm">
                    {$currentSettings.background.global.topOverlay.color.toUpperCase()}
                </span>
                <Button
                    variant="outline"
                    size="icon"
                    onclick={() =>
                        ($currentSettings.background.global.topOverlay.color = '#000000')}
                >
                    <RotateCcw />
                </Button>
            </Card.ContentItem>
            <!-- 上层遮罩不透明度设置 -->
            <div class="space-y-3">
                <Label class="text-base font-medium">上层遮罩不透明度设置</Label>

                <!-- 亮色模式上层遮罩不透明度 -->
                <Card.ContentItem
                    label="亮色模式上层遮罩不透明度"
                    description="调整亮色主题下的上层遮罩层不透明度: 0~90%"
                >
                    <SliderWithControls
                        bind:value={$currentSettings.background.global.topOverlay.opacity.light}
                        defaultValue={DEFAULT_LIGHT_OVERLAY_OPACITY}
                        min={0}
                        max={0.9}
                        step={0.01}
                    >
                        {#snippet valueLabel()}
                            <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                                {Math.round(
                                    $currentSettings.background.global.topOverlay.opacity.light *
                                        100
                                )}%
                            </span>
                        {/snippet}
                    </SliderWithControls>
                </Card.ContentItem>

                <!-- 暗色模式上层遮罩不透明度 -->
                <Card.ContentItem
                    label="暗色模式上层遮罩不透明度"
                    description="调整暗色主题下的上层遮罩层不透明度: 0~90%"
                >
                    <SliderWithControls
                        bind:value={$currentSettings.background.global.topOverlay.opacity.dark}
                        defaultValue={DEFAULT_DARK_OVERLAY_OPACITY}
                        min={0}
                        max={0.9}
                        step={0.01}
                    >
                        {#snippet valueLabel()}
                            <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                                {Math.round(
                                    $currentSettings.background.global.topOverlay.opacity.dark * 100
                                )}%
                            </span>
                        {/snippet}
                    </SliderWithControls>
                </Card.ContentItem>
            </div>
            <!-- 亮度 -->
            <Card.ContentItem label="亮度" description="调整亮度: 0~200%">
                <SliderWithControls
                    bind:value={$currentSettings.background.global.topOverlay.filters.brightness}
                    defaultValue={1}
                    min={0}
                    max={2}
                    step={0.01}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {Math.round(
                                $currentSettings.background.global.topOverlay.filters.brightness *
                                    100
                            )}%
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>
            <!-- 对比度 -->
            <Card.ContentItem label="对比度" description="调整对比度: 0~200%">
                <SliderWithControls
                    bind:value={$currentSettings.background.global.topOverlay.filters.contrast}
                    defaultValue={1}
                    min={0}
                    max={2}
                    step={0.01}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {Math.round(
                                $currentSettings.background.global.topOverlay.filters.contrast * 100
                            )}%
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>
            <!-- 饱和度 -->
            <Card.ContentItem label="饱和度" description="调整饱和度: 0~200%">
                <SliderWithControls
                    bind:value={$currentSettings.background.global.topOverlay.filters.saturate}
                    defaultValue={1}
                    min={0}
                    max={2}
                    step={0.01}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {Math.round(
                                $currentSettings.background.global.topOverlay.filters.saturate * 100
                            )}%
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>
            <!-- 模糊 -->
            <Card.ContentItem label="模糊" description="调整模糊程度: 0~20px">
                <SliderWithControls
                    bind:value={$currentSettings.background.global.topOverlay.filters.blur}
                    defaultValue={0}
                    min={0}
                    max={20}
                    step={0.1}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {$currentSettings.background.global.topOverlay.filters.blur.toFixed(
                                1
                            )}px
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>
            <!-- 灰度 -->
            <Card.ContentItem label="灰度" description="调整灰度程度: 0~100%">
                <SliderWithControls
                    bind:value={$currentSettings.background.global.topOverlay.filters.grayscale}
                    defaultValue={0}
                    min={0}
                    max={1}
                    step={0.01}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {Math.round(
                                $currentSettings.background.global.topOverlay.filters.grayscale *
                                    100
                            )}%
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>

            <!-- 色相旋转 -->
            <Card.ContentItem label="色相旋转" description="调整色相旋转角度: 0~360°">
                <SliderWithControls
                    bind:value={$currentSettings.background.global.topOverlay.filters.hueRotate}
                    defaultValue={0}
                    min={0}
                    max={360}
                    step={1}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {Math.round(
                                $currentSettings.background.global.topOverlay.filters.hueRotate
                            )}°
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>

            <!-- 反转 -->
            <Card.ContentItem label="反转" description="调整反转程度: 0~100%">
                <SliderWithControls
                    bind:value={$currentSettings.background.global.topOverlay.filters.invert}
                    defaultValue={0}
                    min={0}
                    max={1}
                    step={0.01}
                >
                    {#snippet valueLabel()}
                        <span class="text-muted-foreground ml-4 w-12 pr-2 text-sm">
                            {Math.round(
                                $currentSettings.background.global.topOverlay.filters.invert * 100
                            )}%
                        </span>
                    {/snippet}
                </SliderWithControls>
            </Card.ContentItem>
        </Card.Content>
    {:else}
        <Card.Content class="flex flex-col items-center justify-center space-y-2 py-8 text-center">
            <p class="text-muted-foreground font-medium">上层遮罩层已禁用</p>
            <p class="text-muted-foreground text-sm">启用上方开关以使用上层遮罩层效果</p>
        </Card.Content>
    {/if}
</Card.Root>
