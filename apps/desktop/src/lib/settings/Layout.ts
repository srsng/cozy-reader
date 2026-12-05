import {
    legacyButtonTypeToContributionId,
    type LegacyBarConfig,
    type LegacyButtonConfig
} from './layoutLegacy';

export type { LegacyBarConfig, LegacyButtonConfig } from './layoutLegacy';

export interface LayoutSettings {
    titlebar: boolean;
    header: boolean;
    footer: boolean;
    layoutConfigs: LayoutConfigs;
}

export interface LayoutConfigs {
    titlebar: BarConfig;
    footbar: BarConfig;
    sidebar: BarConfig;
}

export type BarSection = 'left' | 'center' | 'right';
export type TitleBarContributionId = string;
export type TitleBarIconId =
    | 'app'
    | 'arrow-left'
    | 'chevron-left'
    | 'chevron-right'
    | 'close'
    | 'command'
    | 'fullscreen'
    | 'home'
    | 'max'
    | 'min'
    | 'move'
    | 'pin'
    | 'refresh'
    | 'settings'
    | 'theme'
    | 'wallpaper'
    | 'zoom';

export interface TitleBarItemConfig {
    id: string;
    contributionId: TitleBarContributionId;
    enabled: boolean;
    order: number;
    iconId?: TitleBarIconId;
    titleOverride?: string;
}

export interface BarConfig {
    left: TitleBarItemConfig[];
    center: TitleBarItemConfig[];
    right: TitleBarItemConfig[];
}

export type TitleBarItemMoveTarget = {
    section: BarSection;
    index: number;
};

const BAR_SECTIONS: BarSection[] = ['left', 'center', 'right'];

const NULLBarConfig: BarConfig = {
    left: [],
    center: [],
    right: []
};

export const DefaultFootBarConfig: BarConfig = NULLBarConfig;
export const DefaultSideBarConfig: BarConfig = NULLBarConfig;

/**
 * 持久化结构默认值：titlebar 为空配置。
 * 当前可用 contribution 集合只在 titlebar query 层参与只读合成，
 * 不在恢复/合并阶段补全，也不在 load 阶段写回 settings.json。
 */
export const DefaultLayoutConfigs: LayoutConfigs = {
    titlebar: NULLBarConfig,
    footbar: DefaultFootBarConfig,
    sidebar: DefaultSideBarConfig
};

export const DefaultLayoutSettings: LayoutSettings = {
    titlebar: true,
    header: true,
    footer: true,
    layoutConfigs: DefaultLayoutConfigs
};

export function createTitleBarItem(
    contributionId: TitleBarContributionId,
    order: number,
    options: {
        id?: string;
        enabled?: boolean;
        iconId?: TitleBarIconId;
        titleOverride?: string;
    } = {}
): TitleBarItemConfig {
    return {
        id: options.id ?? contributionId,
        contributionId,
        enabled: options.enabled ?? true,
        order,
        iconId: options.iconId,
        titleOverride: options.titleOverride
    };
}

export function cloneBarConfig(config: BarConfig): BarConfig {
    return {
        left: config.left.map((item) => ({ ...item })),
        center: config.center.map((item) => ({ ...item })),
        right: config.right.map((item) => ({ ...item }))
    };
}

export function normalizeTitleBarConfig(config?: LegacyBarConfig | BarConfig | null): BarConfig {
    const source = config ?? NULLBarConfig;
    const normalized: BarConfig = { left: [], center: [], right: [] };
    const usedIds = new Set<string>();

    for (const section of BAR_SECTIONS) {
        const items = Array.isArray(source[section]) ? source[section] : [];
        normalized[section] = items
            .map((item, index) => migrateTitleBarItem(item, index, usedIds))
            .filter((item): item is TitleBarItemConfig => Boolean(item))
            .sort((left, right) => left.order - right.order)
            .map((item, index) => ({ ...item, order: index }));
    }

    return normalized;
}

export function migrateTitleBarConfig(config?: LegacyBarConfig | BarConfig | null): BarConfig {
    return normalizeTitleBarConfig(config);
}

export function moveTitleBarItem(
    config: BarConfig,
    from: TitleBarItemMoveTarget,
    to: TitleBarItemMoveTarget
): BarConfig {
    const next = normalizeTitleBarConfig(config);
    const source = [...next[from.section]];
    const [item] = source.splice(from.index, 1);
    if (!item) return next;

    next[from.section] = source;
    const target = from.section === to.section ? source : [...next[to.section]];
    const adjustedIndex =
        from.section === to.section && to.index > from.index ? to.index - 1 : to.index;
    const targetIndex = Math.max(0, Math.min(adjustedIndex, target.length));
    target.splice(targetIndex, 0, item);
    next[to.section] = target;

    return normalizeTitleBarConfig(next);
}

export function setTitleBarItemEnabled(
    config: BarConfig,
    itemId: string,
    enabled: boolean
): BarConfig {
    const next = normalizeTitleBarConfig(config);
    for (const section of BAR_SECTIONS) {
        next[section] = next[section].map((item) =>
            item.id === itemId ? { ...item, enabled } : item
        );
    }

    return next;
}

export function updateTitleBarItem(
    config: BarConfig,
    itemId: string,
    updater: (item: TitleBarItemConfig) => TitleBarItemConfig
): BarConfig {
    const next = normalizeTitleBarConfig(config);
    for (const section of BAR_SECTIONS) {
        next[section] = next[section].map((item) => (item.id === itemId ? updater(item) : item));
    }

    return normalizeTitleBarConfig(next);
}

export function swapTitleBarItemOrder(
    config: BarConfig,
    section: BarSection,
    index: number,
    offset: -1 | 1
): BarConfig {
    const next = normalizeTitleBarConfig(config);
    const items = [...next[section]];
    const targetIndex = index + offset;
    if (index < 0 || index >= items.length || targetIndex < 0 || targetIndex >= items.length) {
        return next;
    }

    [items[index], items[targetIndex]] = [items[targetIndex], items[index]];
    next[section] = items.map((item, order) => ({ ...item, order }));

    return normalizeTitleBarConfig(next);
}

export function moveTitleBarItemByDirection(
    config: BarConfig,
    section: BarSection,
    index: number,
    direction: -1 | 1
): BarConfig {
    const next = normalizeTitleBarConfig(config);
    const sectionIndex = BAR_SECTIONS.indexOf(section);
    const items = [...next[section]];
    const targetIndex = index + direction;

    if (targetIndex >= 0 && targetIndex < items.length) {
        return swapTitleBarItemOrder(next, section, index, direction);
    }

    const nextSection = BAR_SECTIONS[sectionIndex + direction];
    if (!nextSection) return next;

    const [item] = items.splice(index, 1);
    if (!item) return next;

    const targetItems = [...next[nextSection]];
    const insertIndex = direction < 0 ? targetItems.length : 0;
    targetItems.splice(insertIndex, 0, item);

    next[section] = items.map((item, order) => ({ ...item, order }));
    next[nextSection] = targetItems.map((item, order) => ({ ...item, order }));

    return normalizeTitleBarConfig(next);
}

export function toggleTitleBarItem(config: BarConfig, itemId: string): BarConfig {
    const next = normalizeTitleBarConfig(config);
    for (const section of BAR_SECTIONS) {
        next[section] = next[section].map((item) =>
            item.id === itemId ? { ...item, enabled: !item.enabled } : item
        );
    }

    return next;
}

export function removeTitleBarItem(config: BarConfig, itemId: string): BarConfig {
    const next = normalizeTitleBarConfig(config);
    for (const section of BAR_SECTIONS) {
        next[section] = next[section].filter((item) => item.id !== itemId);
    }

    return normalizeTitleBarConfig(next);
}

export function addTitleBarItem(
    config: BarConfig,
    section: BarSection,
    contributionId: TitleBarContributionId,
    options: { enabled?: boolean; iconId?: TitleBarIconId; titleOverride?: string } = {}
): BarConfig {
    const next = normalizeTitleBarConfig(config);
    next[section] = [
        ...next[section],
        createTitleBarItem(contributionId, next[section].length, {
            id: createUniqueTitleBarItemId(contributionId, next),
            enabled: options.enabled,
            iconId: options.iconId,
            titleOverride: options.titleOverride
        })
    ];

    return normalizeTitleBarConfig(next);
}

function migrateTitleBarItem(
    item: LegacyButtonConfig | TitleBarItemConfig | undefined,
    index: number,
    usedIds: Set<string>
): TitleBarItemConfig | null {
    if (!item) return null;
    const legacyType = 'type' in item ? item.type : undefined;
    const contributionId =
        item.contributionId ??
        (legacyType ? legacyButtonTypeToContributionId[legacyType] : undefined) ??
        item.id;

    if (!contributionId) return null;

    const legacyName = 'name' in item ? item.name : undefined;
    const baseId = item.id ?? legacyName ?? contributionId;
    const id = makeUniqueId(baseId, usedIds);

    return {
        id,
        contributionId,
        enabled: item.enabled ?? true,
        order: typeof item.order === 'number' ? item.order : index,
        iconId: item.iconId,
        titleOverride: item.titleOverride
    };
}

function createUniqueTitleBarItemId(contributionId: string, config: BarConfig): string {
    const usedIds = new Set(
        BAR_SECTIONS.flatMap((section) => config[section].map((item) => item.id))
    );
    return makeUniqueId(contributionId, usedIds);
}

function makeUniqueId(baseId: string, usedIds: Set<string>): string {
    let id = baseId;
    let index = 2;
    while (usedIds.has(id)) {
        id = `${baseId}-${index}`;
        index += 1;
    }
    usedIds.add(id);
    return id;
}
