<script lang="ts">
    import * as Command from '$ui/command';
    import { Check } from 'lucide-svelte';
    import { WORKBENCH, type CommandPaletteItem } from '$lib/interaction/workbench';
    import { inject } from '$lib/utils/context';
    import { ScrollArea } from '$components/ui/scroll-area';
    import { toast } from 'svelte-sonner';
    import { APP_STATE, setAppCommandPaletteOpen } from '$lib/stores/appState';
    import { createDeferredInvalidation } from '$lib/utils/deferredInvalidation';

    const workbench = inject(WORKBENCH);
    const appState = inject(APP_STATE);

    let value = $state('');
    let version = $state(0);
    const invalidate = createDeferredInvalidation(() => {
        version += 1;
    });

    const commands = $derived.by(() => {
        version;
        return workbench.commandPaletteQuery.getItems();
    });

    const groupedCommands = $derived.by(() => {
        const groups = new Map<CommandPaletteItem['category'], CommandPaletteItem[]>();

        for (const command of commands) {
            const group = groups.get(command.category) ?? [];
            group.push(command);
            groups.set(command.category, group);
        }

        return Array.from(groups.entries());
    });

    $effect(() => {
        const queryDisposable = workbench.commandPaletteQuery.onDidChange(() => {
            invalidate.schedule();
        });

        return () => {
            queryDisposable.dispose();
            invalidate.dispose();
        };
    });

    $effect(() => {
        if (!$appState.ui.commandPaletteOpen) value = '';
    });

    function setCommandPaletteOpen(open: boolean): void {
        setAppCommandPaletteOpen(appState, open);
    }

    async function execute(command: CommandPaletteItem) {
        if (!command.enabled) return;

        try {
            const result = await workbench.executeMenuContributionDetailed(command.contribution);
            const executed =
                result.source === 'command' &&
                (result.commandResult.status === 'completed' ||
                    result.commandResult.status === 'intent_committed');
            if (executed && !command.keepOpen) {
                setCommandPaletteOpen(false);
            }
            if (result.source === 'command' && result.commandResult.status === 'failed') {
                throw result.commandResult.error;
            }
        } catch (error) {
            console.error(`Failed to execute menu contribution ${command.id}:`, error);
            toast.error('命令执行失败', {
                description: error instanceof Error ? error.message : String(error)
            });
        }
    }

    function categoryLabel(category: CommandPaletteItem['category']) {
        const labels: Partial<Record<CommandPaletteItem['category'], string>> = {
            application: '应用',
            navigation: '导航',
            reader: '阅读',
            theme: '主题',
            window: '窗口',
            zoom: '缩放'
        };

        return labels[category] ?? category;
    }
</script>

<Command.Dialog
    bind:open={() => $appState.ui.commandPaletteOpen, setCommandPaletteOpen}
    bind:value
    title="命令面板"
    description="搜索并执行命令"
    class="max-w-xl"
    id="command-palette"
>
    <Command.Input placeholder="搜索命令..." />
    <Command.List>
        <!-- todo: Command.List 的 no-scrollbar 无效 -->
        <ScrollArea class="h-full w-full">
            <Command.Empty>{'没有找到命令'}</Command.Empty>
            {#each groupedCommands as [category, categoryCommands] (category)}
                <Command.Group heading={categoryLabel(category)}>
                    {#each categoryCommands as command (command.id)}
                        <Command.Item
                            value={command.searchText}
                            disabled={!command.enabled}
                            onclick={() => execute(command)}
                            onkeydown={(event) => {
                                if (event.key === 'Enter') execute(command);
                            }}
                        >
                            {#if command.contribution.toggled}
                                <Check
                                    class="size-4 shrink-0 {command.toggled
                                        ? 'opacity-100'
                                        : 'opacity-0'}"
                                />
                            {/if}
                            <div class="flex min-w-0 flex-col">
                                <span class="truncate">{command.title}</span>
                                {#if command.description}
                                    <span class="text-muted-foreground truncate text-xs">
                                        {command.description}
                                    </span>
                                {/if}
                            </div>
                            {#if command.keybindingLabel}
                                <Command.Shortcut>{command.keybindingLabel}</Command.Shortcut>
                            {/if}
                        </Command.Item>
                    {/each}
                </Command.Group>
            {/each}
        </ScrollArea>
    </Command.List>
</Command.Dialog>
