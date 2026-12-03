import type {
    CommandExecutionResult,
    CommandInspectionResult,
    CommandInvocation,
    CommandReference
} from '$lib/interaction/kernel/commands';
import type { ContextKeyService } from '$lib/interaction/kernel/context';
import { DisposableStore, toDisposable, type Disposable } from '$lib/utils/disposable';
import type {
    KeybindingResolution,
    StaticKeybinding,
    KeyCombination,
    KeyboardEventContext,
    KeybindingExecutionReporter,
    UserKeybindingRule
} from './types';
import { KeybindingListener } from './keybindingListener';
import { KeybindingResolver } from './keybindingResolver';
import { userKeybindingRuleToStaticKeybinding } from './userKeybindings';
import { isBlockedWebviewKeybinding } from './blockedWebviewKeybindings';

type CommandExecutor = {
    inspectInvocation(invocation: CommandInvocation): CommandInspectionResult;
    executeInvocationDetailed(invocation: CommandInvocation): Promise<CommandExecutionResult>;
};

type Listener = () => void;

/**
 * 快捷键注册、解析与分发管理器。
 * 不变量：无 UI 调用点的执行结果必须通过 reporter 上交 runtime。
 */
export class KeybindingManager {
    private keybindingListener: KeybindingListener;
    private featureKeybindings = new Map<string, StaticKeybinding>();
    private currentUserRules: readonly UserKeybindingRule[] = [];
    private commandExecutor: CommandExecutor | undefined;
    private executionReporter: KeybindingExecutionReporter | undefined;
    private contextKeyService: ContextKeyService | undefined;
    private textInputFocusUpdater: ((focused: boolean) => void) | undefined;
    private nextRegistrationOrder = 0;
    private resolver = new KeybindingResolver();
    private readonly listeners = new Set<Listener>();

    constructor() {
        this.keybindingListener = new KeybindingListener();
        this.setupKeybindingListener();
    }

    /** 开始监听全局键盘事件。 */
    init(): void {
        this.keybindingListener.start();
    }

    /** 停止监听全局键盘事件。 */
    stopListening(): void {
        this.keybindingListener.stop();
    }

    /** 注册单个默认快捷键，返回注销句柄。 */
    register(keybinding: StaticKeybinding): Disposable {
        const registeredKeybinding = this.withRegistrationOrder(keybinding);
        this.featureKeybindings.set(registeredKeybinding.id, registeredKeybinding);
        this.emitChange();

        return toDisposable(() => {
            if (this.featureKeybindings.get(registeredKeybinding.id) === registeredKeybinding) {
                this.featureKeybindings.delete(registeredKeybinding.id);
                this.emitChange();
            }
        });
    }

    /** 设置命令型快捷键使用的执行器。 */
    setCommandExecutor(commandExecutor: CommandExecutor): Disposable {
        this.commandExecutor = commandExecutor;

        return toDisposable(() => {
            if (this.commandExecutor === commandExecutor) {
                this.commandExecutor = undefined;
            }
        });
    }

    /** 设置无 UI 调用点执行结果的上报器。 */
    setExecutionReporter(reporter: KeybindingExecutionReporter): Disposable {
        this.executionReporter = reporter;

        return toDisposable(() => {
            if (this.executionReporter === reporter) {
                this.executionReporter = undefined;
            }
        });
    }

    /** 绑定 context key 服务，用于解析 when 条件。 */
    setContextKeyService(contextKeyService: ContextKeyService): Disposable {
        this.contextKeyService = contextKeyService;
        this.resolver = new KeybindingResolver(contextKeyService);

        return toDisposable(() => {
            if (this.contextKeyService === contextKeyService) {
                this.contextKeyService = undefined;
                this.resolver = new KeybindingResolver();
            }
        });
    }

    /** 设置输入框焦点状态同步回调。 */
    setTextInputFocusUpdater(updater: (focused: boolean) => void): Disposable {
        this.textInputFocusUpdater = updater;

        return toDisposable(() => {
            if (this.textInputFocusUpdater === updater) {
                this.textInputFocusUpdater = undefined;
            }
        });
    }

    /** 按 id 取消默认快捷键注册。 */
    unregister(id: string): void {
        if (this.featureKeybindings.delete(id)) {
            this.emitChange();
        }
    }

    /** 批量注册默认快捷键；任一注册失败会回滚本批次。 */
    registerKeybindings(keybindings: StaticKeybinding[]): Disposable {
        const disposables = new DisposableStore();

        try {
            keybindings.forEach((keybinding) => disposables.add(this.register(keybinding)));
            return disposables;
        } catch (error) {
            disposables.dispose();
            throw error;
        }
    }

    /** 应用用户快捷键覆盖规则。 */
    applyUserKeybindingRules(rules: readonly UserKeybindingRule[]): Disposable {
        const previousRules = this.currentUserRules;
        const nextRules = [...rules];
        this.currentUserRules = nextRules;
        this.emitChange();

        return toDisposable(() => {
            if (this.currentUserRules !== nextRules) return;
            this.currentUserRules = previousRules;
            this.emitChange();
        });
    }

    /** 订阅合成后快捷键集合的失效通知。 */
    onDidChange(listener: Listener): Disposable {
        this.listeners.add(listener);
        return toDisposable(() => this.listeners.delete(listener));
    }

    /** 返回默认快捷键与用户规则合并后的有效快捷键。 */
    getKeybindings(): StaticKeybinding[] {
        return Array.from(this.getEffectiveKeybindings().values());
    }

    /** 返回绑定到指定命令 id 的有效快捷键。 */
    getKeybindingsForCommand(commandId: CommandReference): StaticKeybinding[] {
        return this.resolver.getKeybindingsForCommand(
            this.getEffectiveKeybindings().values(),
            commandId
        );
    }

    /** 返回绑定到指定 invocation 的有效快捷键。 */
    getKeybindingsForInvocation(invocation: CommandInvocation): StaticKeybinding[] {
        return this.resolver.getKeybindingsForInvocation(
            this.getEffectiveKeybindings().values(),
            invocation
        );
    }

    /** 检查组合键的解析结果，不执行快捷键。 */
    inspect(combination: KeyCombination): KeybindingResolution {
        return this.resolver.inspect(this.getEffectiveKeybindings().values(), combination);
    }

    /** 分发原生 KeyboardEvent 到快捷键解析流程。 */
    dispatchKeyboardEvent(event: KeyboardEvent): void {
        const combination = this.keybindingListener.toKeyCombination(event);
        if (!combination) return;

        const context = this.keybindingListener.createEventContext(event);
        this.handleKeyboardEvent(combination, context);
    }

    /** 按快捷键 id 手动触发执行。 */
    trigger(id: string): boolean {
        const keybinding = this.getEffectiveKeybindings().get(id);
        if (!keybinding || !this.canExecuteKeybinding(keybinding)) return false;

        this.executeKeybinding(keybinding);
        return true;
    }

    /** 停止监听并清空注册状态。 */
    destroy(): void {
        this.keybindingListener.destroy();
        this.featureKeybindings.clear();
        this.currentUserRules = [];
        this.listeners.clear();
    }

    /** 发送快捷键集合失效通知。 */
    private emitChange(): void {
        this.listeners.forEach((listener) => listener());
    }

    /** 将底层监听器事件接入解析流程。 */
    private setupKeybindingListener(): void {
        this.keybindingListener.addListener((combination, context) => {
            this.handleKeyboardEvent(combination, context);
        });
    }

    /** 处理一次键盘组合，必要时阻止浏览器默认行为。 */
    private handleKeyboardEvent(combination: KeyCombination, context: KeyboardEventContext): void {
        this.textInputFocusUpdater?.(context.isInInput);

        const matchedKeybinding = this.findMatch(combination);
        if (!matchedKeybinding || !this.canExecuteKeybinding(matchedKeybinding)) {
            if (isBlockedWebviewKeybinding(combination)) {
                this.preventBrowserDefault(context);
            }
            return;
        }

        this.preventBrowserDefault(context);

        this.executeKeybinding(matchedKeybinding);
    }

    /** 查找当前 context 下匹配的最高优先级快捷键。 */
    private findMatch(combination: KeyCombination): StaticKeybinding | null {
        return this.resolver.resolve(this.getEffectiveKeybindings().values(), combination);
    }

    /** 阻止浏览器默认快捷键行为。 */
    private preventBrowserDefault(context: KeyboardEventContext): void {
        context.originalEvent.preventDefault();
        context.originalEvent.stopPropagation();
    }

    /** 判断快捷键在当前命令与 handler 状态下是否可执行。 */
    private canExecuteKeybinding(keybinding: StaticKeybinding): boolean {
        if (keybinding.commandId) {
            if (!this.commandExecutor) return false;
            return this.commandExecutor.inspectInvocation(this.toCommandInvocation(keybinding)).ok;
        }

        return Boolean(keybinding.handler);
    }

    /** 执行 handler 型或命令型快捷键。 */
    private executeKeybinding(keybinding: StaticKeybinding): void {
        if (keybinding.commandId) {
            this.executeCommandKeybinding(keybinding);
            return;
        }

        if (!keybinding.handler) {
            console.warn(`按键绑定 ${keybinding.id} 没有关联命令或处理函数`);
            return;
        }

        Promise.resolve()
            .then(() => keybinding.handler?.())
            .then(() => {
                this.executionReporter?.({
                    kind: 'handler',
                    keybinding,
                    result: { status: 'completed' }
                });
            })
            .catch((error) => {
                console.error(`执行按键绑定 ${keybinding.id} 时出错:`, error);
                this.executionReporter?.({
                    kind: 'handler',
                    keybinding,
                    result: {
                        status: 'failed',
                        reasonCode: 'handler_error',
                        stage: 'handler',
                        error
                    }
                });
            });
    }

    /** 执行命令型快捷键并上报 detailed result。 */
    private executeCommandKeybinding(keybinding: StaticKeybinding): void {
        const commandExecutor = this.commandExecutor;
        if (!commandExecutor) {
            console.warn(`按键绑定 ${keybinding.id} 缺少命令执行器`);
            return;
        }

        const invocation = this.toCommandInvocation(keybinding);
        commandExecutor
            .executeInvocationDetailed(invocation)
            .then((result) => {
                this.executionReporter?.({
                    kind: 'command',
                    keybinding,
                    invocation,
                    result
                });
            })
            .catch((error) => {
                console.error(`执行按键绑定 ${keybinding.id} 时出错:`, error);
                this.executionReporter?.({
                    kind: 'command',
                    keybinding,
                    invocation,
                    result: {
                        status: 'failed',
                        reasonCode: 'handler_error',
                        error,
                        stage: 'handler'
                    }
                });
            });
    }

    /** 将命令型快捷键转换为命令 invocation。 */
    private toCommandInvocation(keybinding: StaticKeybinding): CommandInvocation {
        return {
            scope: keybinding.commandScope,
            commandId: keybinding.commandId!,
            payload: keybinding.payload,
            args: keybinding.args
        };
    }

    /** 给默认快捷键写入稳定注册顺序。 */
    private withRegistrationOrder(keybinding: StaticKeybinding): StaticKeybinding {
        return {
            ...keybinding,
            registrationOrder: this.nextRegistrationOrder++
        };
    }

    /** 合并默认快捷键与用户覆盖规则。 */
    private getEffectiveKeybindings(): Map<string, StaticKeybinding> {
        const effectiveKeybindings = new Map<string, StaticKeybinding>();
        const disabledIds = new Set<string>();
        const userKeybindings = new Map<string, StaticKeybinding>();

        this.currentUserRules.forEach((rule, index) => {
            if ('disabled' in rule && rule.disabled) {
                disabledIds.add(rule.id);
                userKeybindings.delete(rule.id);
                return;
            }

            const fallback = this.featureKeybindings.get(rule.id);
            if (!fallback && !isStandaloneUserKeybindingRule(rule)) return;

            const keybinding = userKeybindingRuleToStaticKeybinding(rule, fallback);
            if (!keybinding) return;

            userKeybindings.set(rule.id, {
                ...keybinding,
                registrationOrder: index
            });
        });

        for (const [id, keybinding] of this.featureKeybindings) {
            if (disabledIds.has(id)) continue;
            if (userKeybindings.has(id)) continue;
            effectiveKeybindings.set(id, keybinding);
        }

        for (const [id, keybinding] of userKeybindings) {
            effectiveKeybindings.set(id, keybinding);
        }

        return effectiveKeybindings;
    }
}

/** 判断用户规则是否允许脱离默认快捷键单独存在。 */
function isStandaloneUserKeybindingRule(rule: UserKeybindingRule): boolean {
    return rule.id.startsWith('user-') || rule.id.startsWith('user.');
}
