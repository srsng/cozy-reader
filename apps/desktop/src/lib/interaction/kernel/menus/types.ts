import type {
    CommandExecutionResult,
    CommandInspectionResult,
    CommandInvocation
} from '$lib/interaction/kernel/commands';
import type { ContextKeyExpression, ContextKeyInspection } from '$lib/interaction/kernel/context';

export type MenuContributionSource = 'default' | 'feature' | 'user' | 'legacy';

/** 内置菜单容器 id。 */
export const MenuId = {
    CommandPalette: 'commandPalette',
    Settings: 'settings',
    TitleBar: 'titleBar'
} as const;

export type MenuId = (typeof MenuId)[keyof typeof MenuId];

export type BuiltinMenuCategory = 'application' | 'navigation' | 'theme' | 'window' | 'zoom';
export type MenuCategory = BuiltinMenuCategory | (string & {});

/** 菜单项切换态展示规则。 */
export type MenuToggledState = {
    when: ContextKeyExpression;
    title?: string;
    description?: string;
};

/** 菜单系统注册的单个贡献。 */
export type MenuContribution = {
    id: string;
    menu: MenuId;
    title: string;
    description?: string;
    category: MenuCategory;
    keywords?: readonly string[];
    defaultShortcut?: string;
    when?: string;
    enablement?: string;
    keepOpen?: boolean;
    order?: number;
    source?: MenuContributionSource;
    toggled?: MenuToggledState;
    invocation: CommandInvocation;
};

/** 菜单贡献的可见性、启用态和命令检查结果。 */
export type MenuContributionInspection = {
    contribution: MenuContribution;
    visible: boolean;
    enabled: boolean;
    toggled: boolean;
    commandExists: boolean;
    commandInspection: CommandInspectionResult;
    visibility: ContextKeyInspection;
    enablement: ContextKeyInspection;
    toggledInspection?: ContextKeyInspection;
};

/** 菜单执行结果，显式区分菜单层阻塞和命令层结果。 */
export type MenuExecutionResult =
    | {
          status: 'blocked';
          source: 'menu';
          reasonCode: 'menu_hidden' | 'menu_disabled';
          contribution: MenuContribution;
          inspection: MenuContributionInspection;
          visibility: ContextKeyInspection;
          enablement: ContextKeyInspection;
      }
    | {
          source: 'command';
          contribution: MenuContribution;
          inspection: MenuContributionInspection;
          commandResult: CommandExecutionResult;
      };
