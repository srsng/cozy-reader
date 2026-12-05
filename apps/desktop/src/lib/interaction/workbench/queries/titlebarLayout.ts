import {
    addTitleBarItem,
    cloneBarConfig,
    normalizeTitleBarConfig,
    type BarConfig,
    type BarSection,
    type LegacyBarConfig,
    type TitleBarContributionId
} from '$lib/settings/Layout';
import { DefaultTitleBarConfig, getDefaultTitleBarSection } from '../titlebarRegistry';

/** query 层合成所需的 contribution 描述；不依赖 UI 组件。 */
export type TitleBarLayoutDescriptor = {
    id: TitleBarContributionId;
    order?: number;
    category?: string;
    defaultSection?: BarSection;
};

/**
 * 只读合成：把当前可用 contribution 中缺失的项补为 disabled 条目。
 * 不写回 UserSettings；只有用户在标题栏配置页显式保存时才落盘。
 */
export function completeTitleBarConfig(
    config: LegacyBarConfig | BarConfig | undefined | null,
    contributions: readonly TitleBarLayoutDescriptor[]
): BarConfig {
    let next = normalizeTitleBarConfig(config);
    const existingContributionIds = new Set(
        (['left', 'center', 'right'] as BarSection[]).flatMap((section) =>
            next[section].map((item) => item.contributionId)
        )
    );

    for (const contribution of contributions) {
        if (existingContributionIds.has(contribution.id)) continue;

        const section = getDefaultTitleBarSection(contribution);
        next = addTitleBarItem(next, section, contribution.id, { enabled: false });
        existingContributionIds.add(contribution.id);
    }

    return normalizeTitleBarConfig(next);
}

/**
 * 运行时标题栏视图合成：已保存配置 + 当前 contribution descriptors。
 * 保存配置为空（首次运行/旧文件缺失 titlebar）时以出厂默认布局为种子，
 * 保证默认标题栏可用，同时不触发 settings 写回。
 */
export function synthesizeTitleBarConfig(
    savedConfig: LegacyBarConfig | BarConfig | undefined | null,
    contributions: readonly TitleBarLayoutDescriptor[]
): BarConfig {
    const normalized = normalizeTitleBarConfig(savedConfig);
    const isEmpty = (['left', 'center', 'right'] as BarSection[]).every(
        (section) => normalized[section].length === 0
    );
    const seed = isEmpty ? cloneBarConfig(DefaultTitleBarConfig) : normalized;
    return completeTitleBarConfig(seed, contributions);
}
