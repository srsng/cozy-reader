import { InjectionToken } from '$lib/utils/context';
import type {
    ContextKeyExpression,
    ContextKeyInspection,
    ContextKeyProjection,
    ContextKeySnapshot,
    ContextKeyValue
} from './types';
import { evaluateContextKeyExpression, inspectContextKeyExpression } from './contextKeyExpression';
import { toDisposable, type Disposable } from '$lib/utils/disposable';

export const CONTEXT_KEY_SERVICE = new InjectionToken<ContextKeyService>('ContextKeyService');

type Listener = (snapshot: ContextKeySnapshot) => void;

type ProjectionRegistration = {
    projection: ContextKeyProjection;
    dispose?: () => void;
};

/**
 * Context key 快照与 projection 管理。
 * 不变量：同一个 key 只能有一个 owner，projection key 不能被手动覆盖。
 */
export class ContextKeyService {
    private readonly values = new Map<string, ContextKeyValue>();
    private readonly listeners = new Set<Listener>();
    private readonly projections = new Map<string, ProjectionRegistration>();

    constructor(initialValues: ContextKeySnapshot = {}) {
        Object.entries(initialValues).forEach(([key, value]) => {
            this.values.set(key, value);
        });
    }

    /** 设置手动 context key；projection 管理的 key 不允许覆盖。 */
    set(key: string, value: ContextKeyValue): void {
        const projectionOwner = this.findProjectionOwnerForKey(key);
        if (projectionOwner) {
            throw new Error(
                `Cannot set projected context key "${key}" manually; owned by projection "${projectionOwner}"`
            );
        }

        if (this.values.get(key) === value) return;
        this.values.set(key, value);
        this.emitChange();
    }

    /** 从合并后的 snapshot 读取 context key。 */
    get(key: string): ContextKeyValue {
        return this.getSnapshot()[key];
    }

    /** 返回手动 key 与 projection key 合并后的 snapshot。 */
    getSnapshot(): ContextKeySnapshot {
        const snapshot = Object.fromEntries(this.values.entries());
        const owners = new Map(Object.keys(snapshot).map((key) => [key, 'manual']));

        for (const [projectionId, registration] of this.projections) {
            const projectionSnapshot = registration.projection.getSnapshot();

            for (const [key, value] of Object.entries(projectionSnapshot)) {
                const owner = owners.get(key);
                if (owner) {
                    throw new Error(
                        `Duplicate context key "${key}" from ${owner} and projection "${projectionId}"`
                    );
                }

                owners.set(key, `projection "${projectionId}"`);
                snapshot[key] = value;
            }
        }

        return snapshot;
    }

    /** 判断 context 表达式在当前 snapshot 下是否成立。 */
    match(expression: ContextKeyExpression): boolean {
        if (!expression || expression.trim() === '') return true;
        return evaluateContextKeyExpression(expression, this.getSnapshot());
    }

    /** 返回 context 表达式的匹配结果与引用 key。 */
    inspect(expression: ContextKeyExpression): ContextKeyInspection {
        return inspectContextKeyExpression(expression, this.getSnapshot());
    }

    /** 订阅 context key 变化。 */
    onDidChange(listener: Listener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** 注册派生 context projection，并校验 key ownership。 */
    registerProjection(projection: ContextKeyProjection): Disposable {
        if (this.projections.has(projection.id)) {
            throw new Error(`Overwriting context key projection: ${projection.id}`);
        }

        const registration: ProjectionRegistration = { projection };
        this.projections.set(projection.id, registration);

        try {
            this.assertNoDuplicateKeys();
            registration.dispose = this.toDisposeFunction(
                projection.subscribe?.(() => this.emitChange())
            );
            this.emitChange();
        } catch (error) {
            registration.dispose?.();
            this.projections.delete(projection.id);
            throw error;
        }

        return toDisposable(() => {
            const registration = this.projections.get(projection.id);
            if (registration?.projection !== projection) return;

            registration.dispose?.();
            this.projections.delete(projection.id);
            this.emitChange();
        });
    }

    private emitChange(): void {
        const snapshot = this.getSnapshot();
        this.listeners.forEach((listener) => listener(snapshot));
    }

    private assertNoDuplicateKeys(): void {
        this.getSnapshot();
    }

    private findProjectionOwnerForKey(key: string): string | undefined {
        for (const [projectionId, registration] of this.projections) {
            if (Object.prototype.hasOwnProperty.call(registration.projection.getSnapshot(), key)) {
                return projectionId;
            }
        }

        return undefined;
    }

    private toDisposeFunction(
        disposable: ReturnType<NonNullable<ContextKeyProjection['subscribe']>> | undefined
    ): (() => void) | undefined {
        if (!disposable) return undefined;
        if (typeof disposable === 'function') return disposable;
        return () => disposable.dispose();
    }
}
