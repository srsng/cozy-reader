import type { CommandInvocation } from '$lib/interaction/kernel/commands';
import { KeybindingUtils, type StaticKeybinding } from '$lib/interaction/kernel/keybindings';
import { MenuId, type MenuContribution, type MenuService } from '$lib/interaction/kernel/menus';
import { DisposableStore, type Disposable } from '$lib/utils/disposable';

/** 命令面板读取 keybinding 展示 label 所需的最小注册表接口。 */
type CommandPaletteKeybindingRegistry = {
    getKeybindingsForInvocation(invocation: CommandInvocation): readonly StaticKeybinding[];
    onDidChange(listener: () => void): Disposable;
};

/** 命令面板可渲染条目。 */
export type CommandPaletteItem = {
    id: string;
    title: string;
    description?: string;
    category: MenuContribution['category'];
    keywords: readonly string[];
    enabled: boolean;
    toggled: boolean;
    keybindingLabel?: string;
    keepOpen?: boolean;
    searchText: string;
    contribution: MenuContribution;
};

/** 命令面板查询接口。 */
export type CommandPaletteQuery = {
    getItems(): CommandPaletteItem[];
    onDidChange(listener: () => void): Disposable;
};

/** 创建命令面板查询，数据来源限定为菜单与快捷键服务。 */
export function createCommandPaletteQuery({
    menuService,
    keybindingRegistry
}: {
    menuService: MenuService;
    keybindingRegistry: CommandPaletteKeybindingRegistry;
}): CommandPaletteQuery {
    return {
        getItems() {
            return menuService
                .getVisibleItems(MenuId.CommandPalette)
                .map((contribution) =>
                    toCommandPaletteItem(contribution, menuService, keybindingRegistry)
                );
        },
        onDidChange(listener) {
            const disposables = new DisposableStore();
            disposables.add(menuService.onDidChange(listener));
            disposables.add(keybindingRegistry.onDidChange(listener));
            return disposables;
        }
    };
}

/** 将菜单贡献转换为命令面板条目。 */
function toCommandPaletteItem(
    contribution: MenuContribution,
    menuService: MenuService,
    keybindingRegistry: CommandPaletteKeybindingRegistry
): CommandPaletteItem {
    const title = menuService.getDisplayTitle(contribution);
    const description = menuService.getDisplayDescription(contribution);
    const keywords = contribution.keywords ?? [];

    return {
        id: contribution.id,
        title,
        description,
        category: contribution.category,
        keywords,
        enabled: menuService.canExecute(contribution),
        toggled: menuService.isToggled(contribution),
        keybindingLabel: getPrimaryKeybindingLabel(keybindingRegistry, contribution.invocation),
        keepOpen: contribution.keepOpen,
        searchText: [title, description, ...keywords].filter(Boolean).join(' '),
        contribution
    };
}

/** 返回命令调用的首选 keybinding 展示文本。 */
function getPrimaryKeybindingLabel(
    keybindingRegistry: CommandPaletteKeybindingRegistry,
    invocation: CommandInvocation
): string | undefined {
    const keybinding = keybindingRegistry.getKeybindingsForInvocation(invocation)[0];
    if (!keybinding) return undefined;

    return KeybindingUtils.combinationToString(keybinding.combination);
}
