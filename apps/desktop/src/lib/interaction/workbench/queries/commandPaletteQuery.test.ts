import { describe, expect, it, vi } from 'vitest';
import { ContextKey } from '$lib/interaction/kernel/context';
import type { CommandInvocation } from '$lib/interaction/kernel/commands';
import {
    setAppContextState,
    setSettingsContextState,
    createAppCommandHarness,
    registerTestContributions
} from '$lib/testing';
import { ModifierKey, type StaticKeybinding } from '$lib/interaction/kernel/keybindings';
import { MenuId, type MenuContribution, type MenuService } from '$lib/interaction/kernel/menus';
import { toDisposable, type Disposable } from '$lib/utils/disposable';
import { createCommandPaletteQuery } from './commandPaletteQuery';

type FakeKeybindingRegistry = {
    getKeybindingsForInvocation(invocation: CommandInvocation): readonly StaticKeybinding[];
    onDidChange(listener: () => void): Disposable;
};

function createQueryHarness() {
    const harness = createAppCommandHarness({
        registerCommandExecutor: false
    });
    const defaultActionsDisposable = registerTestContributions(harness);
    const commandPaletteQuery = createCommandPaletteQuery({
        menuService: harness.menuService,
        keybindingRegistry: harness.keybindingManager
    });

    return {
        ...harness,
        commandPaletteQuery,
        defaultActionsDisposable
    };
}

describe('command palette query', () => {
    it('returns UI-ready items with display text, keybinding labels, toggled state, and search text', () => {
        const { commandPaletteQuery, userSettings, defaultActionsDisposable } =
            createQueryHarness();

        try {
            setSettingsContextState(userSettings, ContextKey.WindowAlwaysOnTop, true);

            const item = commandPaletteQuery
                .getItems()
                .find((candidate) => candidate.id === 'window.toggleAlwaysOnTop');

            expect(item).toBeDefined();
            expect(item?.title).toBe('取消置顶');
            expect(item?.toggled).toBe(true);
            expect(item?.keybindingLabel).toBe('Ctrl+Shift+t');
            expect(item?.searchText).toContain('切换窗口始终置顶状态');
            expect(item?.searchText).toContain('置顶');
        } finally {
            defaultActionsDisposable.dispose();
        }
    });

    it('filters invisible items and preserves disabled state for visible commands', () => {
        const { commandPaletteQuery, context, defaultActionsDisposable } = createQueryHarness();

        try {
            vi.mocked(context.navigation.canGoBack).mockReturnValue(false);

            const items = commandPaletteQuery.getItems();
            const navigateBack = items.find((candidate) => candidate.id === 'navigate.back');

            expect(items.some((candidate) => candidate.id === 'window.toggleDevtools')).toBe(false);
            expect(navigateBack?.enabled).toBe(false);
            expect(navigateBack?.keybindingLabel).toBeUndefined();
        } finally {
            defaultActionsDisposable.dispose();
        }
    });

    it('shows keybinding labels without filtering by current command palette context', () => {
        const { commandPaletteQuery, appState, defaultActionsDisposable } = createQueryHarness();

        try {
            setAppContextState(appState, ContextKey.CommandPaletteOpen, true);

            const settingsItem = commandPaletteQuery
                .getItems()
                .find((candidate) => candidate.id === 'navigate.settings');

            expect(settingsItem?.keybindingLabel).toBe('Ctrl+,');
        } finally {
            defaultActionsDisposable.dispose();
        }
    });

    it('falls back to the next effective keybinding label when the primary binding is disabled', () => {
        const { commandPaletteQuery, keybindingManager, defaultActionsDisposable } =
            createQueryHarness();
        const userRulesDisposable = keybindingManager.applyUserKeybindingRules([
            {
                id: 'window.refresh-f5',
                disabled: true
            }
        ]);

        try {
            const refreshItem = commandPaletteQuery
                .getItems()
                .find((candidate) => candidate.id === 'window.refresh');

            expect(refreshItem?.keybindingLabel).toBe('Ctrl+r');
        } finally {
            userRulesDisposable.dispose();
            defaultActionsDisposable.dispose();
        }
    });

    it('omits keybinding labels when every binding for the invocation is disabled', () => {
        const { commandPaletteQuery, keybindingManager, defaultActionsDisposable } =
            createQueryHarness();
        const userRulesDisposable = keybindingManager.applyUserKeybindingRules([
            {
                id: 'zoom.in',
                disabled: true
            }
        ]);

        try {
            const zoomInItem = commandPaletteQuery
                .getItems()
                .find((candidate) => candidate.id === 'zoom.in');

            expect(zoomInItem?.keybindingLabel).toBeUndefined();
        } finally {
            userRulesDisposable.dispose();
            defaultActionsDisposable.dispose();
        }
    });

    it('invalidates from keybinding changes and disposes both event subscriptions', () => {
        const contribution: MenuContribution = {
            id: 'zoom.in',
            menu: MenuId.CommandPalette,
            title: '放大',
            category: 'zoom',
            invocation: { commandId: 'zoom.in' }
        };
        let menuListener: (() => void) | undefined;
        let keybindingListener: (() => void) | undefined;
        const menuService = {
            getVisibleItems: vi.fn(() => [contribution]),
            getDisplayTitle: vi.fn(() => contribution.title),
            getDisplayDescription: vi.fn(() => contribution.description),
            canExecute: vi.fn(() => true),
            isToggled: vi.fn(() => false),
            onDidChange(listener: () => void) {
                menuListener = listener;
                return toDisposable(() => {
                    menuListener = undefined;
                });
            }
        } as unknown as MenuService;
        const keybindingRegistry: FakeKeybindingRegistry = {
            getKeybindingsForInvocation: vi.fn(() => [
                {
                    id: 'zoom.in',
                    name: '放大',
                    description: '放大',
                    combination: { key: '=', modifiers: [ModifierKey.Ctrl] },
                    commandId: 'zoom.in',
                    source: 'default' as const
                }
            ]),
            onDidChange(listener) {
                keybindingListener = listener;
                return toDisposable(() => {
                    keybindingListener = undefined;
                });
            }
        };
        const query = createCommandPaletteQuery({
            menuService,
            keybindingRegistry
        });
        const listener = vi.fn();
        const subscription = query.onDidChange(listener);

        keybindingListener?.();
        expect(listener).toHaveBeenCalledOnce();

        menuListener?.();
        expect(listener).toHaveBeenCalledTimes(2);

        subscription.dispose();
        keybindingListener?.();
        menuListener?.();
        expect(listener).toHaveBeenCalledTimes(2);
    });
});
