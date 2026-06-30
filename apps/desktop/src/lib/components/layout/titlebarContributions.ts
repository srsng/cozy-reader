import {
    type StaticTitleBarContributionDescriptor,
    type TitleBarContribution as WorkbenchTitleBarContribution,
    type TitleBarContributionKind,
    type TitleBarQuery
} from '$lib/interaction/workbench/queries/titleBarQuery';
import AppIconButton from './util-btn/app-icon.svelte';
import AppTitleButton from './util-btn/app-title.svelte';
import AppDragButton from './util-btn/app-drag.svelte';
import ThemeToggleButton from './util-btn/theme-toggle.svelte';
import ZoomButton from './util-btn/zoom-popover.svelte';
import AlwaysOnTopButton from './util-btn/main-window-alway-on-top.svelte';
import { getTitleBarIcon } from './titlebarIcons';

export type TitleBarContribution = WorkbenchTitleBarContribution & {
    component?: any;
    icon?: any;
};

export type { TitleBarContributionKind };

export type TitleBarContributionRenderProps = {
    appTitle: string;
    className?: string;
    iconClass?: string;
    disabled?: boolean;
    variant?: string;
    size?: string;
};

const staticTitleBarContributionDescriptors: StaticTitleBarContributionDescriptor[] = [
    {
        id: 'app.icon',
        title: '应用图标',
        kind: 'component',
        order: 0,
        category: 'application',
        iconId: 'app'
    },
    {
        id: 'app.title',
        title: '应用标题',
        kind: 'component',
        order: 1,
        category: 'application',
        text: true
    },
    {
        id: 'app.zoom',
        title: '缩放',
        kind: 'component',
        order: 20,
        category: 'zoom',
        iconId: 'zoom'
    },
    {
        id: 'app.themeToggle',
        title: '主题切换',
        kind: 'component',
        order: 30,
        category: 'theme',
        iconId: 'theme'
    },
    {
        id: 'window.toggleAlwaysOnTop',
        title: '始终置顶',
        kind: 'component',
        order: 35,
        category: 'window',
        iconId: 'pin'
    },
    {
        id: 'window.dragRegion',
        title: '拖拽区域',
        kind: 'component',
        order: 40,
        category: 'window',
        iconId: 'move'
    }
];

const staticComponentById = new Map<string, any>([
    ['app.icon', AppIconButton],
    ['app.title', AppTitleButton],
    ['app.zoom', ZoomButton],
    ['app.themeToggle', ThemeToggleButton],
    ['window.toggleAlwaysOnTop', AlwaysOnTopButton],
    ['window.dragRegion', AppDragButton]
]);

export const staticTitleBarContributions: TitleBarContribution[] =
    staticTitleBarContributionDescriptors.map(normalizeTitleBarContribution);

export const staticTitleBarContributionMap = new Map(
    staticTitleBarContributions.map((contribution) => [contribution.id, contribution])
);

export function getTitleBarContribution(
    id: string,
    titleBarQuery: TitleBarQuery
): TitleBarContribution | undefined {
    const staticContribution = staticTitleBarContributionMap.get(id);
    if (staticContribution) return staticContribution;

    const contribution = titleBarQuery.getContribution(id);
    return contribution ? normalizeTitleBarContribution(contribution) : undefined;
}

export function getAvailableTitleBarContributions(
    titleBarQuery: TitleBarQuery
): TitleBarContribution[] {
    const byId = new Map<string, TitleBarContribution>();

    for (const contribution of staticTitleBarContributions) {
        byId.set(contribution.id, contribution);
    }

    for (const contribution of titleBarQuery.getAvailableContributions()) {
        if (byId.has(contribution.id)) continue;
        byId.set(contribution.id, normalizeTitleBarContribution(contribution));
    }

    return sortTitleBarContributions(byId.values());
}

export function getTitleBarCommandCandidates(titleBarQuery: TitleBarQuery): TitleBarContribution[] {
    return titleBarQuery
        .getCommandCandidates()
        .filter((contribution) => !staticTitleBarContributionMap.has(contribution.id))
        .map(normalizeTitleBarContribution);
}

function normalizeTitleBarContribution(
    contribution: WorkbenchTitleBarContribution
): TitleBarContribution {
    return {
        ...contribution,
        component:
            contribution.kind === 'component'
                ? staticComponentById.get(contribution.id)
                : undefined,
        icon: getTitleBarIcon(contribution.iconId)
    };
}

function sortTitleBarContributions(
    contributions: Iterable<TitleBarContribution>
): TitleBarContribution[] {
    return Array.from(contributions).sort(
        (left, right) => left.order - right.order || left.title.localeCompare(right.title)
    );
}
