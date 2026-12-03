import { describe, expect, it, vi } from 'vitest';
import { KeybindingManager } from './keybindingManager';
import { ModifierKey, type StaticKeybinding } from './types';
import { KeybindingUtils } from './keybindingListener';
import { parseUserKeybindingRules } from './userKeybindings';
import type {
    CommandExecutionResult,
    CommandInspectionResult,
    CommandInvocation
} from '$lib/interaction/kernel/commands';
import { ContextKey, ContextKeyService } from '$lib/interaction/kernel/context';

const baseKeybinding: StaticKeybinding = {
    id: 'zoom.in',
    name: '放大',
    description: '放大',
    combination: { key: '=', modifiers: [ModifierKey.Ctrl] },
    commandId: 'zoom.in',
    source: 'default'
};

function createKeyboardEvent(key: string, options: Partial<KeyboardEvent> = {}) {
    return {
        key,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        target: {
            tagName: 'div',
            contentEditable: 'false',
            parentElement: null
        },
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        ...options
    } as unknown as KeyboardEvent & {
        preventDefault: ReturnType<typeof vi.fn>;
        stopPropagation: ReturnType<typeof vi.fn>;
    };
}

function startWithCapturedKeydown(manager: KeybindingManager) {
    let keydown: ((event: KeyboardEvent) => void) | undefined;
    const documentMock = {
        addEventListener: vi.fn((_type: string, listener: (event: KeyboardEvent) => void) => {
            keydown = listener;
        }),
        removeEventListener: vi.fn()
    };

    vi.stubGlobal('document', documentMock);
    manager.init();

    return {
        documentMock,
        keydown: (event: KeyboardEvent) => keydown?.(event)
    };
}

async function flushPromises() {
    await Promise.resolve();
    await Promise.resolve();
}

function createCommandExecutor({
    canExecute = true,
    result = { status: 'completed', value: undefined, stage: 'handler' } as CommandExecutionResult
}: {
    canExecute?: boolean;
    result?: CommandExecutionResult;
} = {}) {
    const inspectInvocation = vi.fn(
        (_invocation: CommandInvocation): CommandInspectionResult =>
            canExecute
                ? {
                      ok: true,
                      invocation: _invocation,
                      referencedContextKeys: []
                  }
                : {
                      ok: false,
                      invocation: _invocation,
                      reasonCode: 'rejected',
                      referencedContextKeys: []
                  }
    );
    const executeInvocationDetailed = vi.fn(async () => result);

    return {
        inspectInvocation,
        executeInvocationDetailed
    };
}

describe('KeybindingManager', () => {
    it('emits changes for registration updates and skips stale or missing registrations', () => {
        const manager = new KeybindingManager();
        const listener = vi.fn();
        const listenerDisposable = manager.onDidChange(listener);

        const firstDisposable = manager.register(baseKeybinding);
        expect(listener).toHaveBeenCalledTimes(1);

        manager.register({
            ...baseKeybinding,
            name: '自定义放大',
            source: 'user'
        });
        expect(listener).toHaveBeenCalledTimes(2);

        firstDisposable.dispose();
        expect(listener).toHaveBeenCalledTimes(2);

        manager.unregister('missing');
        expect(listener).toHaveBeenCalledTimes(2);

        manager.unregister('zoom.in');
        expect(listener).toHaveBeenCalledTimes(3);

        listenerDisposable.dispose();
        manager.register(baseKeybinding);
        expect(listener).toHaveBeenCalledTimes(3);
    });

    it('emits changes for user rule projections and skips stale rollbacks', () => {
        const manager = new KeybindingManager();
        const listener = vi.fn();
        manager.onDidChange(listener);

        const firstDisposable = manager.applyUserKeybindingRules([
            {
                id: 'zoom.in',
                commandId: 'zoom.in',
                key: 'Ctrl+='
            }
        ]);
        expect(listener).toHaveBeenCalledTimes(1);

        const secondDisposable = manager.applyUserKeybindingRules([
            {
                id: 'zoom.out',
                commandId: 'zoom.out',
                key: 'Ctrl+-'
            }
        ]);
        expect(listener).toHaveBeenCalledTimes(2);

        firstDisposable.dispose();
        expect(listener).toHaveBeenCalledTimes(2);

        secondDisposable.dispose();
        expect(listener).toHaveBeenCalledTimes(3);
    });

    it('clears state and listeners during destroy without emitting changes', () => {
        const manager = new KeybindingManager();
        manager.register(baseKeybinding);
        manager.applyUserKeybindingRules([
            {
                id: 'zoom.out',
                commandId: 'zoom.out',
                key: 'Ctrl+-'
            }
        ]);
        const listener = vi.fn();
        manager.onDidChange(listener);

        manager.destroy();

        expect(listener).not.toHaveBeenCalled();
        expect(manager.getKeybindings()).toHaveLength(0);

        manager.register(baseKeybinding);
        expect(listener).not.toHaveBeenCalled();
    });

    it('disposes registered keybindings', () => {
        const manager = new KeybindingManager();
        const disposable = manager.register(baseKeybinding);

        expect(manager.getKeybindingsForCommand('zoom.in')).toHaveLength(1);

        disposable.dispose();

        expect(manager.getKeybindingsForCommand('zoom.in')).toHaveLength(0);
    });

    it('does not let an old disposable remove an overwritten keybinding', () => {
        const manager = new KeybindingManager();
        const firstDisposable = manager.register(baseKeybinding);

        manager.register({
            ...baseKeybinding,
            name: '自定义放大',
            source: 'user'
        });
        firstDisposable.dispose();

        expect(manager.getKeybindingsForCommand('zoom.in')).toHaveLength(1);
        expect(manager.getKeybindingsForCommand('zoom.in')[0].name).toBe('自定义放大');
    });

    it('rolls back registerKeybindings when registration fails', () => {
        class ThrowingKeybindingManager extends KeybindingManager {
            override register(keybinding: StaticKeybinding) {
                if (keybinding.id === 'fail') throw new Error('registration failed');
                return super.register(keybinding);
            }
        }

        const manager = new ThrowingKeybindingManager();

        expect(() =>
            manager.registerKeybindings([
                {
                    ...baseKeybinding,
                    id: 'temporary'
                },
                {
                    ...baseKeybinding,
                    id: 'fail'
                }
            ])
        ).toThrow('registration failed');

        expect(manager.getKeybindingsForCommand('zoom.in')).toHaveLength(0);
    });

    it('resolves later same-source registrations before earlier registrations', () => {
        const manager = new KeybindingManager();
        manager.register({
            ...baseKeybinding,
            id: 'first-default'
        });
        manager.register({
            ...baseKeybinding,
            id: 'second-default'
        });

        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched?.id).toBe(
            'second-default'
        );
    });

    it('parses user keybinding strings with normalized keys and modifiers', () => {
        expect(KeybindingUtils.stringToCombination('Ctrl+Shift+P')).toEqual({
            key: 'p',
            modifiers: [ModifierKey.Ctrl, ModifierKey.Shift]
        });
        expect(KeybindingUtils.stringToCombination('Cmd+F')).toEqual({
            key: 'f',
            modifiers: [ModifierKey.Meta]
        });
        expect(KeybindingUtils.stringToCombination('Escape')).toEqual({
            key: 'Esc',
            modifiers: []
        });
        expect(KeybindingUtils.stringToCombination('ArrowLeft')).toEqual({
            key: 'Left',
            modifiers: []
        });
    });

    it('applies and disposes user keybinding overrides', () => {
        const manager = new KeybindingManager();
        manager.setContextKeyService(new ContextKeyService());
        manager.register(baseKeybinding);

        const disposable = manager.applyUserKeybindingRules([
            {
                id: 'zoom.in',
                commandId: 'zoom.in',
                key: 'Ctrl+Shift+='
            }
        ]);

        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();
        expect(
            manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] }).matched
                ?.source
        ).toBe('user');
        expect(manager.getKeybindingsForInvocation({ commandId: 'zoom.in' })[0].source).toBe(
            'user'
        );

        disposable.dispose();

        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched?.source).toBe(
            'default'
        );
    });

    it('lets later user keybinding rules win for the same key combination', () => {
        const manager = new KeybindingManager();
        manager.setContextKeyService(new ContextKeyService());
        const disposable = manager.applyUserKeybindingRules([
            {
                id: 'user-zoom-in',
                commandId: 'zoom.in',
                key: 'Ctrl+='
            },
            {
                id: 'user-zoom-out',
                commandId: 'zoom.out',
                key: 'Ctrl+='
            }
        ]);

        expect(
            manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched?.commandId
        ).toBe('zoom.out');

        disposable.dispose();
        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();
    });

    it('applies and disposes user disabled keybinding rules', () => {
        const manager = new KeybindingManager();
        manager.setContextKeyService(new ContextKeyService());
        manager.register({
            ...baseKeybinding,
            id: 'reader.page-next-l',
            combination: { key: 'l', modifiers: [] },
            commandId: 'reader.page.next'
        });

        const disposable = manager.applyUserKeybindingRules([
            {
                id: 'reader.page-next-l',
                disabled: true
            }
        ]);

        expect(manager.getKeybindingsForCommand('reader.page.next')).toHaveLength(0);

        disposable.dispose();

        expect(manager.getKeybindingsForCommand('reader.page.next')).toHaveLength(1);
    });

    it('preserves user overrides when a feature keybinding with the same id is registered and disposed', () => {
        const manager = new KeybindingManager();
        manager.setContextKeyService(new ContextKeyService());
        const userDisposable = manager.applyUserKeybindingRules([
            {
                id: 'reader.page-next-l',
                commandId: 'reader.page.next',
                key: 'Ctrl+L'
            }
        ]);
        const featureDisposable = manager.register({
            ...baseKeybinding,
            id: 'reader.page-next-l',
            combination: { key: 'l', modifiers: [] },
            commandId: 'reader.page.next',
            commandScope: 'reader',
            source: 'feature'
        });

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched).toBeNull();
        expect(manager.inspect({ key: 'l', modifiers: [ModifierKey.Ctrl] }).matched?.source).toBe(
            'user'
        );

        featureDisposable.dispose();

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched).toBeNull();
        expect(manager.inspect({ key: 'l', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();

        const nextFeatureDisposable = manager.register({
            ...baseKeybinding,
            id: 'reader.page-next-l',
            combination: { key: 'l', modifiers: [] },
            commandId: 'reader.page.next',
            commandScope: 'reader',
            source: 'feature'
        });

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched).toBeNull();
        expect(manager.inspect({ key: 'l', modifiers: [ModifierKey.Ctrl] }).matched?.source).toBe(
            'user'
        );

        userDisposable.dispose();

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched?.source).toBe('feature');

        nextFeatureDisposable.dispose();
        expect(manager.getKeybindings()).toHaveLength(0);
    });

    it('keeps feature overrides pending before the first matching feature keybinding is registered', () => {
        const manager = new KeybindingManager();
        manager.setContextKeyService(new ContextKeyService());
        const userDisposable = manager.applyUserKeybindingRules([
            {
                id: 'reader.page-next-l',
                commandId: 'reader.page.next',
                key: 'Ctrl+L'
            }
        ]);

        expect(manager.inspect({ key: 'l', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();

        const featureDisposable = manager.register({
            ...baseKeybinding,
            id: 'reader.page-next-l',
            combination: { key: 'l', modifiers: [] },
            commandId: 'reader.page.next',
            commandScope: 'reader',
            source: 'feature'
        });

        expect(manager.inspect({ key: 'l', modifiers: [ModifierKey.Ctrl] }).matched?.source).toBe(
            'user'
        );

        featureDisposable.dispose();
        userDisposable.dispose();

        expect(manager.getKeybindings()).toHaveLength(0);
    });

    it('keeps user disabled rules effective when a feature keybinding with the same id is registered and disposed', () => {
        const manager = new KeybindingManager();
        manager.setContextKeyService(new ContextKeyService());
        const userDisposable = manager.applyUserKeybindingRules([
            {
                id: 'reader.page-next-l',
                disabled: true
            }
        ]);

        const firstFeatureDisposable = manager.register({
            ...baseKeybinding,
            id: 'reader.page-next-l',
            combination: { key: 'l', modifiers: [] },
            commandId: 'reader.page.next',
            commandScope: 'reader',
            source: 'feature'
        });

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched).toBeNull();

        firstFeatureDisposable.dispose();

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched).toBeNull();

        const secondFeatureDisposable = manager.register({
            ...baseKeybinding,
            id: 'reader.page-next-l',
            combination: { key: 'l', modifiers: [] },
            commandId: 'reader.page.next',
            commandScope: 'reader',
            source: 'feature'
        });

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched).toBeNull();

        userDisposable.dispose();

        expect(manager.inspect({ key: 'l', modifiers: [] }).matched?.commandId).toBe(
            'reader.page.next'
        );

        secondFeatureDisposable.dispose();
        expect(manager.inspect({ key: 'l', modifiers: [] }).matched).toBeNull();
    });

    it('adds text input, dialog, and command palette guards to user keybindings unless explicitly allowed', () => {
        const manager = new KeybindingManager();
        const contextKeys = new ContextKeyService();
        manager.setContextKeyService(contextKeys);
        manager.applyUserKeybindingRules([
            {
                id: 'user-zoom-in',
                commandId: 'zoom.in',
                key: 'Ctrl+='
            },
            {
                id: 'user-show-commands',
                commandId: 'app.showCommands',
                key: 'Ctrl+Shift+P',
                allowInTextInput: true,
                allowWhenDialogOpen: true
            }
        ]);

        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched?.id).toBe(
            'user-zoom-in'
        );
        contextKeys.set(ContextKey.TextInputFocus, true);
        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();
        expect(
            manager.inspect({ key: 'p', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] }).matched
                ?.id
        ).toBe('user-show-commands');

        contextKeys.set(ContextKey.TextInputFocus, false);
        contextKeys.set(ContextKey.DialogOpen, true);
        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();

        contextKeys.set(ContextKey.DialogOpen, false);
        contextKeys.set(ContextKey.CommandPaletteOpen, true);
        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();
    });

    it('allows user keybinding rules to opt into command palette execution', () => {
        const manager = new KeybindingManager();
        const contextKeys = new ContextKeyService();
        manager.setContextKeyService(contextKeys);
        manager.applyUserKeybindingRules([
            {
                id: 'user-zoom-in',
                commandId: 'zoom.in',
                key: 'Ctrl+=',
                allowWhenCommandPaletteOpen: true
            }
        ]);

        contextKeys.set(ContextKey.CommandPaletteOpen, true);
        contextKeys.set(ContextKey.TextInputFocus, true);

        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched?.id).toBe(
            'user-zoom-in'
        );

        contextKeys.set(ContextKey.CommandPaletteOpen, false);

        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched).toBeNull();
    });

    it('does not intercept command keybindings that cannot execute', () => {
        const manager = new KeybindingManager();
        const executor = createCommandExecutor({ canExecute: false });
        manager.register(baseKeybinding);
        manager.setCommandExecutor(executor);

        const event = createKeyboardEvent('=', { ctrlKey: true });

        try {
            const { keydown } = startWithCapturedKeydown(manager);
            keydown(event);
        } finally {
            manager.stopListening();
            vi.unstubAllGlobals();
        }

        expect(executor.inspectInvocation).toHaveBeenCalledWith(
            expect.objectContaining({ commandId: 'zoom.in' })
        );
        expect(executor.executeInvocationDetailed).not.toHaveBeenCalled();
        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(event.stopPropagation).not.toHaveBeenCalled();
    });

    it('blocks known WebView keybindings even when no command executes', () => {
        const manager = new KeybindingManager();
        const executor = createCommandExecutor({ canExecute: false });
        manager.setCommandExecutor(executor);

        const event = createKeyboardEvent('j', { ctrlKey: true });

        try {
            const { keydown } = startWithCapturedKeydown(manager);
            keydown(event);
        } finally {
            manager.stopListening();
            vi.unstubAllGlobals();
        }

        expect(executor.inspectInvocation).not.toHaveBeenCalled();
        expect(executor.executeInvocationDetailed).not.toHaveBeenCalled();
        expect(event.preventDefault).toHaveBeenCalledOnce();
        expect(event.stopPropagation).toHaveBeenCalledOnce();
    });

    it('intercepts and executes command keybindings only after inspection passes', () => {
        const manager = new KeybindingManager();
        const executor = createCommandExecutor();
        manager.register(baseKeybinding);
        manager.setCommandExecutor(executor);

        const event = createKeyboardEvent('=', { ctrlKey: true });

        try {
            const { keydown } = startWithCapturedKeydown(manager);
            keydown(event);
        } finally {
            manager.stopListening();
            vi.unstubAllGlobals();
        }

        expect(executor.inspectInvocation).toHaveBeenCalledWith(
            expect.objectContaining({ commandId: 'zoom.in' })
        );
        expect(executor.executeInvocationDetailed).toHaveBeenCalledWith(
            expect.objectContaining({ commandId: 'zoom.in' })
        );
        expect(event.preventDefault).toHaveBeenCalledOnce();
        expect(event.stopPropagation).toHaveBeenCalledOnce();
    });

    it('reports detailed command keybinding execution results', async () => {
        const manager = new KeybindingManager();
        const commandResult: CommandExecutionResult = {
            status: 'failed',
            reasonCode: 'handler_error',
            stage: 'handler',
            error: new Error('command failed')
        };
        const reporter = vi.fn();
        const executor = createCommandExecutor({ result: commandResult });
        manager.register(baseKeybinding);
        manager.setCommandExecutor(executor);
        manager.setExecutionReporter(reporter);

        expect(manager.trigger('zoom.in')).toBe(true);
        await flushPromises();

        expect(executor.executeInvocationDetailed).toHaveBeenCalledWith(
            expect.objectContaining({ commandId: 'zoom.in' })
        );
        expect(reporter).toHaveBeenCalledWith({
            kind: 'command',
            keybinding: expect.objectContaining({ id: 'zoom.in' }),
            invocation: expect.objectContaining({ commandId: 'zoom.in' }),
            result: commandResult
        });
    });

    it('reports handler-only keybinding success and failure', async () => {
        const manager = new KeybindingManager();
        const successReporter = vi.fn();
        const failingReporter = vi.fn();
        const handlerError = new Error('handler failed');

        manager.register({
            ...baseKeybinding,
            id: 'handler.success',
            commandId: undefined,
            handler: vi.fn()
        });
        manager.setExecutionReporter(successReporter);

        expect(manager.trigger('handler.success')).toBe(true);
        await flushPromises();

        expect(successReporter).toHaveBeenCalledWith({
            kind: 'handler',
            keybinding: expect.objectContaining({ id: 'handler.success' }),
            result: {
                status: 'completed'
            }
        });

        manager.setExecutionReporter(failingReporter);
        manager.register({
            ...baseKeybinding,
            id: 'handler.failure',
            commandId: undefined,
            combination: { key: 'f10', modifiers: [] },
            handler: vi.fn(() => {
                throw handlerError;
            })
        });

        expect(manager.trigger('handler.failure')).toBe(true);
        await flushPromises();

        expect(failingReporter).toHaveBeenCalledWith({
            kind: 'handler',
            keybinding: expect.objectContaining({ id: 'handler.failure' }),
            result: {
                status: 'failed',
                reasonCode: 'handler_error',
                stage: 'handler',
                error: handlerError
            }
        });
    });

    it('dispatches keyboard events from other documents through the same keybinding pipeline', () => {
        const manager = new KeybindingManager();
        const executor = createCommandExecutor();
        manager.register(baseKeybinding);
        manager.setCommandExecutor(executor);

        const event = createKeyboardEvent('=', {
            ctrlKey: true,
            target: {
                tagName: 'iframe',
                contentEditable: 'false',
                parentElement: null
            } as unknown as EventTarget
        });

        manager.dispatchKeyboardEvent(event);

        expect(executor.inspectInvocation).toHaveBeenCalledWith(
            expect.objectContaining({ commandId: 'zoom.in' })
        );
        expect(executor.executeInvocationDetailed).toHaveBeenCalledWith(
            expect.objectContaining({ commandId: 'zoom.in' })
        );
        expect(event.preventDefault).toHaveBeenCalledOnce();
        expect(event.stopPropagation).toHaveBeenCalledOnce();
    });

    it('does not trigger command keybindings that cannot execute', () => {
        const manager = new KeybindingManager();
        const executor = createCommandExecutor({ canExecute: false });
        manager.register(baseKeybinding);
        manager.setCommandExecutor(executor);

        expect(manager.trigger('zoom.in')).toBe(false);
        expect(executor.inspectInvocation).toHaveBeenCalledWith(
            expect.objectContaining({ commandId: 'zoom.in' })
        );
        expect(executor.executeInvocationDetailed).not.toHaveBeenCalled();
    });

    it('disposes runtime service wiring without clearing keybindings', () => {
        const manager = new KeybindingManager();
        const contextKeys = new ContextKeyService({ textInputFocus: false });
        const executor = createCommandExecutor();
        const focusUpdater = vi.fn();
        const contextDisposable = manager.setContextKeyService(contextKeys);
        const executorDisposable = manager.setCommandExecutor(executor);
        const focusDisposable = manager.setTextInputFocusUpdater(focusUpdater);
        manager.register(baseKeybinding);

        expect(manager.inspect({ key: '=', modifiers: [ModifierKey.Ctrl] }).matched?.id).toBe(
            'zoom.in'
        );
        expect(manager.trigger('zoom.in')).toBe(true);

        contextDisposable.dispose();
        executorDisposable.dispose();
        focusDisposable.dispose();

        expect(manager.getKeybindingsForCommand('zoom.in')).toHaveLength(1);
        expect(manager.trigger('zoom.in')).toBe(false);
    });

    it('stops listening without clearing registered keybindings', () => {
        const documentMock = {
            addEventListener: vi.fn(),
            removeEventListener: vi.fn()
        };
        const manager = new KeybindingManager();
        manager.register(baseKeybinding);

        vi.stubGlobal('document', documentMock);
        try {
            manager.init();
            manager.stopListening();
        } finally {
            vi.unstubAllGlobals();
        }

        expect(manager.getKeybindingsForCommand('zoom.in')).toHaveLength(1);
        expect(documentMock.addEventListener).toHaveBeenCalledOnce();
        expect(documentMock.removeEventListener).toHaveBeenCalledOnce();
    });

    it('ignores invalid user keybinding rules', () => {
        expect(
            parseUserKeybindingRules([
                { id: 'zoom.in', commandId: 'zoom.in', key: 'Ctrl+Super+=' },
                { id: 'zoom.out', disabled: true }
            ])
        ).toEqual([{ id: 'zoom.out', disabled: true }]);
    });
});
