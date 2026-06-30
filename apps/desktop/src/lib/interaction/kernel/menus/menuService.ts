import type {
    AnyCommandDefinition,
    CommandExecutionResult,
    CommandInspectionResult,
    CommandInvocation
} from '$lib/interaction/kernel/commands';
import type { ContextKeyService } from '$lib/interaction/kernel/context';
import { InjectionToken } from '$lib/utils/context';
import { DisposableStore, toDisposable, type Disposable } from '$lib/utils/disposable';
import type {
    MenuContribution,
    MenuContributionInspection,
    MenuExecutionResult,
    MenuId
} from './types';

export const MENU_SERVICE = new InjectionToken<MenuService>('MenuService');

export type MenuCommandRouter = {
    findCommand(invocation: CommandInvocation): AnyCommandDefinition<any> | undefined;
    inspectInvocation(invocation: CommandInvocation): CommandInspectionResult;
    executeInvocationDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
};

type Listener = () => void;

/**
 * 菜单贡献注册、检查与执行入口。
 * 不变量：菜单层阻塞原因不得压扁成命令层失败。
 */
export class MenuService {
    private readonly contributionsByMenu = new Map<MenuId, Map<string, MenuContribution>>();
    private readonly listeners = new Set<Listener>();
    private readonly disposeContextKeyListener: () => void;

    constructor(
        private readonly commandRouter: MenuCommandRouter,
        private readonly contextKeys: ContextKeyService
    ) {
        this.disposeContextKeyListener = this.contextKeys.onDidChange(() => this.emitChange());
    }

    /** 注册单个菜单贡献。 */
    register(contribution: MenuContribution): Disposable {
        const contributions = this.getOrCreateMenuContributions(contribution.menu);
        if (contributions.has(contribution.id)) {
            handleDuplicateRegistration(
                `Overwriting menu contribution: ${contribution.menu}:${contribution.id}`
            );
        }
        contributions.set(contribution.id, contribution);
        this.emitChange();

        return toDisposable(() => {
            if (contributions.get(contribution.id) === contribution) {
                contributions.delete(contribution.id);
                this.emitChange();
            }
        });
    }

    /** 批量注册菜单贡献；任一注册失败会回滚本批次。 */
    registerAll(contributions: readonly MenuContribution[]): Disposable {
        const disposables = new DisposableStore();

        try {
            contributions.forEach((contribution) => disposables.add(this.register(contribution)));
            return disposables;
        } catch (error) {
            disposables.dispose();
            throw error;
        }
    }

    /** 返回指定菜单下的所有贡献，按顺序和标题排序。 */
    getItems(menu: MenuId): MenuContribution[] {
        return Array.from(this.contributionsByMenu.get(menu)?.values() ?? []).sort(
            (a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title)
        );
    }

    /** 按菜单和贡献 id 查找菜单项。 */
    getItem(menu: MenuId, id: string): MenuContribution | undefined {
        return this.contributionsByMenu.get(menu)?.get(id);
    }

    /** 返回 when 条件成立的可见菜单项。 */
    getVisibleItems(menu: MenuId): MenuContribution[] {
        return this.getItems(menu).filter((contribution) => this.isVisible(contribution));
    }

    /** 检查菜单项的可见性、启用状态和命令状态。 */
    inspect(contribution: MenuContribution): MenuContributionInspection {
        const visibility = this.contextKeys.inspect(contribution.when);
        const enablement = this.contextKeys.inspect(contribution.enablement);
        const toggledInspection = contribution.toggled
            ? this.contextKeys.inspect(contribution.toggled.when)
            : undefined;
        const commandExists = Boolean(this.commandRouter.findCommand(contribution.invocation));
        const commandInspection = this.commandRouter.inspectInvocation(contribution.invocation);

        return {
            contribution,
            visible: visibility.matches,
            enabled: enablement.matches && commandInspection.ok,
            toggled: Boolean(toggledInspection?.matches),
            commandExists,
            commandInspection,
            visibility,
            enablement,
            toggledInspection
        };
    }

    /** 检查指定菜单下的所有贡献。 */
    inspectMenu(menu: MenuId): MenuContributionInspection[] {
        return this.getItems(menu).map((contribution) => this.inspect(contribution));
    }

    /** 返回菜单项在当前 toggled 状态下的标题。 */
    getDisplayTitle(contribution: MenuContribution): string {
        if (this.isToggled(contribution) && contribution.toggled?.title) {
            return contribution.toggled.title;
        }

        return contribution.title;
    }

    /** 返回菜单项在当前 toggled 状态下的描述。 */
    getDisplayDescription(contribution: MenuContribution): string | undefined {
        if (this.isToggled(contribution) && contribution.toggled?.description) {
            return contribution.toggled.description;
        }

        return contribution.description;
    }

    /** 判断菜单项 when 条件是否成立。 */
    isVisible(contribution: MenuContribution): boolean {
        return this.contextKeys.match(contribution.when);
    }

    /** 判断菜单项 toggled 条件是否成立。 */
    isToggled(contribution: MenuContribution): boolean {
        return this.contextKeys.match(contribution.toggled?.when);
    }

    /** 判断菜单项是否可执行。 */
    canExecute(contribution: MenuContribution): boolean {
        if (!this.contextKeys.match(contribution.enablement)) return false;
        return this.commandRouter.inspectInvocation(contribution.invocation).ok;
    }

    /** 执行菜单项，并区分菜单层阻塞与命令层结果。 */
    async executeDetailed(contribution: MenuContribution): Promise<MenuExecutionResult> {
        const inspection = this.inspect(contribution);
        if (!inspection.visible) {
            return {
                status: 'blocked',
                source: 'menu',
                reasonCode: 'menu_hidden',
                contribution,
                inspection,
                visibility: inspection.visibility,
                enablement: inspection.enablement
            };
        }

        if (!inspection.enablement.matches) {
            return {
                status: 'blocked',
                source: 'menu',
                reasonCode: 'menu_disabled',
                contribution,
                inspection,
                visibility: inspection.visibility,
                enablement: inspection.enablement
            };
        }

        return {
            source: 'command',
            contribution,
            inspection,
            commandResult: await this.commandRouter.executeInvocationDetailed(
                contribution.invocation
            )
        };
    }

    /** 订阅菜单贡献或 context 派生状态变化。 */
    onDidChange(listener: Listener): Disposable {
        this.listeners.add(listener);
        return toDisposable(() => this.listeners.delete(listener));
    }

    /** 释放菜单服务持有的订阅与注册表。 */
    dispose(): void {
        this.disposeContextKeyListener();
        this.contributionsByMenu.clear();
        this.listeners.clear();
    }

    private getOrCreateMenuContributions(menu: MenuId): Map<string, MenuContribution> {
        const existingContributions = this.contributionsByMenu.get(menu);
        if (existingContributions) return existingContributions;

        const contributions = new Map<string, MenuContribution>();
        this.contributionsByMenu.set(menu, contributions);
        return contributions;
    }

    private emitChange(): void {
        this.listeners.forEach((listener) => listener());
    }
}

/** 开发和测试环境阻止重复注册，生产环境降级为告警。 */
function handleDuplicateRegistration(message: string): void {
    if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
        throw new Error(message);
    }

    console.warn(message);
}
