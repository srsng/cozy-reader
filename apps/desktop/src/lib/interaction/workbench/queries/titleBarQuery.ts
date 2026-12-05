import { MenuId, type MenuContribution, type MenuService } from '$lib/interaction/kernel/menus';
import type { TitleBarIconId } from '$lib/settings/Layout';
import type { Disposable } from '$lib/utils/disposable';
import { getCommandInvocationKey } from '$lib/interaction/kernel/commands';
import { getDefaultTitleBarIconId } from '../titlebarRegistry';

export type TitleBarContributionKind = 'menu' | 'component';

/** 标题栏可渲染贡献。 */
export type TitleBarContribution = {
    id: string;
    title: string;
    description?: string;
    kind: TitleBarContributionKind;
    order: number;
    category: MenuContribution['category'] | 'legacy';
    iconId?: TitleBarIconId;
    menu?: {
        contribution: MenuContribution;
        title: string;
        description?: string;
        enabled: boolean;
        toggled: boolean;
    };
    destructive?: boolean;
    hideWhenDisabled?: boolean;
    text?: boolean;
};

/** 非菜单驱动的静态标题栏贡献。 */
export type StaticTitleBarContributionDescriptor = Omit<TitleBarContribution, 'menu'> & {
    kind: 'component';
};

/** 标题栏查询接口。 */
export type TitleBarQuery = {
    getContribution(id: string): TitleBarContribution | undefined;
    getAvailableContributions(): TitleBarContribution[];
    getCommandCandidates(): TitleBarContribution[];
    onDidChange(listener: () => void): Disposable;
};

/** 创建标题栏查询，统一读取 titleBar 菜单贡献与候选命令。 */
export function createTitleBarQuery(menuService: MenuService): TitleBarQuery {
    return {
        getContribution(id) {
            const menuContribution =
                menuService.getItem(MenuId.TitleBar, id) ??
                getMenuContributionById(menuService, id);
            if (!menuContribution) return undefined;

            return menuContributionToTitleBarContribution(menuContribution, menuService);
        },
        getAvailableContributions() {
            const byId = new Map<string, TitleBarContribution>();

            for (const contribution of menuService.getItems(MenuId.TitleBar)) {
                if (byId.has(contribution.id)) continue;
                byId.set(
                    contribution.id,
                    menuContributionToTitleBarContribution(contribution, menuService)
                );
            }

            return sortContributions(byId.values());
        },
        getCommandCandidates() {
            const byId = new Map<string, TitleBarContribution>();

            for (const menuContribution of getMenuContributions(menuService)) {
                if (byId.has(menuContribution.id)) continue;

                byId.set(
                    menuContribution.id,
                    menuContributionToTitleBarContribution(menuContribution, menuService)
                );
            }

            return sortContributions(byId.values());
        },
        onDidChange(listener) {
            return menuService.onDidChange(listener);
        }
    };
}

/** 将菜单贡献转换为标题栏贡献。 */
function menuContributionToTitleBarContribution(
    contribution: MenuContribution,
    menuService: MenuService
): TitleBarContribution {
    const iconId = getDefaultTitleBarIconId(contribution.id);

    return {
        id: contribution.id,
        title: contribution.title,
        description: contribution.description,
        kind: 'menu',
        order: contribution.order ?? 0,
        category: contribution.category,
        iconId,
        menu: {
            contribution,
            title: menuService.getDisplayTitle(contribution),
            description: menuService.getDisplayDescription(contribution),
            enabled: menuService.canExecute(contribution),
            toggled: menuService.isToggled(contribution)
        },
        destructive: contribution.id === 'window.close',
        hideWhenDisabled: shouldHideWhenDisabled(contribution)
    };
}

/** 判断菜单项禁用时是否应从标题栏隐藏。 */
function shouldHideWhenDisabled(contribution: MenuContribution): boolean {
    return getCommandInvocationKey(contribution.invocation) === 'navigate.back';
}

/** 收集可作为标题栏候选的菜单贡献。 */
function getMenuContributions(menuService: MenuService): MenuContribution[] {
    return [MenuId.TitleBar, MenuId.CommandPalette, MenuId.Settings].flatMap((menu) =>
        menuService.getItems(menu)
    );
}

/** 在标题栏候选菜单贡献中按 id 查找。 */
function getMenuContributionById(
    menuService: MenuService,
    id: string
): MenuContribution | undefined {
    return getMenuContributions(menuService).find((contribution) => contribution.id === id);
}

/** 按标题栏展示顺序排序贡献。 */
function sortContributions(contributions: Iterable<TitleBarContribution>): TitleBarContribution[] {
    return Array.from(contributions).sort(
        (left, right) => left.order - right.order || left.title.localeCompare(right.title)
    );
}
