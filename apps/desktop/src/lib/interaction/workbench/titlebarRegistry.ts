import type {
    BarConfig,
    BarSection,
    TitleBarContributionId,
    TitleBarIconId,
    TitleBarItemConfig
} from '$lib/settings/Layout';

/** contributionId -> 默认图标。标题栏展示知识归 workbench，不进 settings core。 */
export const titleBarContributionDefaultIconIds = new Map<TitleBarContributionId, TitleBarIconId>([
    ['app.icon', 'app'],
    ['app.zoom', 'zoom'],
    ['app.themeToggle', 'theme'],
    ['window.dragRegion', 'move'],
    ['navigate.home', 'home'],
    ['navigate.back', 'arrow-left'],
    ['navigate.settings', 'settings'],
    ['navigate.backgroundSettings', 'wallpaper'],
    ['window.refresh', 'refresh'],
    ['window.toggleAlwaysOnTop', 'pin'],
    ['window.toggleFullscreen', 'fullscreen'],
    ['window.minimize', 'min'],
    ['window.maximize', 'max'],
    ['window.close', 'close']
]);

export function getDefaultTitleBarIconId(
    contributionId: TitleBarContributionId
): TitleBarIconId | undefined {
    return titleBarContributionDefaultIconIds.get(contributionId);
}

function item(contributionId: TitleBarContributionId, order: number): TitleBarItemConfig {
    return { id: contributionId, contributionId, enabled: true, order };
}

/**
 * 出厂默认标题栏布局。只作为「恢复默认」与 query 层合成的种子，
 * 不参与 settings 恢复/合并，也不在 load 阶段写回 settings.json。
 */
export const DefaultTitleBarConfig: BarConfig = {
    left: [
        item('navigate.home', 0),
        item('navigate.settings', 1),
        item('navigate.backgroundSettings', 2),
        item('window.refresh', 3),
        item('app.zoom', 4),
        item('navigate.back', 999)
    ],
    center: [item('app.icon', 0), item('app.title', 1)],
    right: [
        item('app.themeToggle', 0),
        item('window.toggleAlwaysOnTop', 1),
        item('window.minimize', 2),
        item('window.maximize', 3),
        item('window.close', 4)
    ]
};

/** 推断 contribution 的默认 section；显式 defaultSection 优先。 */
export function getDefaultTitleBarSection(contribution: {
    id: TitleBarContributionId;
    category?: string;
    defaultSection?: BarSection;
}): BarSection {
    if (contribution.defaultSection) return contribution.defaultSection;

    const sections: BarSection[] = ['left', 'center', 'right'];
    for (const section of sections) {
        if (
            DefaultTitleBarConfig[section].some((entry) => entry.contributionId === contribution.id)
        ) {
            return section;
        }
    }

    if (contribution.id === 'app.icon' || contribution.id === 'app.title') return 'center';
    if (contribution.id === 'window.dragRegion') return 'center';
    if (contribution.category === 'window' || contribution.category === 'theme') return 'right';

    return 'left';
}
