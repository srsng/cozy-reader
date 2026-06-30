import { MenuId, type MenuContribution, type MenuService } from '$lib/interaction/kernel/menus';
import type { Disposable } from '$lib/utils/disposable';
import type { ShortcutQuery } from './shortcutQuery';

/** 命令面板可渲染条目。 */
export type CommandPaletteItem = {
    id: string;
    title: string;
    description?: string;
    category: MenuContribution['category'];
    keywords: readonly string[];
    enabled: boolean;
    toggled: boolean;
    shortcut?: string;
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
    shortcutQuery
}: {
    menuService: MenuService;
    shortcutQuery: ShortcutQuery;
}): CommandPaletteQuery {
    return {
        getItems() {
            return menuService
                .getVisibleItems(MenuId.CommandPalette)
                .map((contribution) => toCommandPaletteItem(contribution, menuService, shortcutQuery));
        },
        onDidChange(listener) {
            return menuService.onDidChange(listener);
        }
    };
}

/** 将菜单贡献转换为命令面板条目。 */
function toCommandPaletteItem(
    contribution: MenuContribution,
    menuService: MenuService,
    shortcutQuery: ShortcutQuery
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
        shortcut:
            shortcutQuery.getPrimaryShortcut(contribution.invocation) ?? contribution.defaultShortcut,
        keepOpen: contribution.keepOpen,
        searchText: [title, description, ...keywords].filter(Boolean).join(' '),
        contribution
    };
}
