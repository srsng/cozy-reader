import { describe, expect, it, vi } from 'vitest';
import { ContextKey } from '$lib/interaction/kernel/context';
import { setSettingsContextState, createAppCommandHarness, registerTestContributions } from '$lib/testing';
import { createCommandPaletteQuery } from './commandPaletteQuery';
import { createShortcutQuery } from './shortcutQuery';

function createQueryHarness() {
    const harness = createAppCommandHarness({
        registerCommandExecutor: false
    });
    const defaultActionsDisposable = registerTestContributions(harness);
    const shortcutQuery = createShortcutQuery(harness.keybindingManager);
    const commandPaletteQuery = createCommandPaletteQuery({
        menuService: harness.menuService,
        shortcutQuery
    });

    return {
        ...harness,
        commandPaletteQuery,
        defaultActionsDisposable
    };
}

describe('command palette query', () => {
    it('returns UI-ready items with display text, shortcuts, toggled state, and search text', () => {
        const { commandPaletteQuery, userSettings, defaultActionsDisposable } = createQueryHarness();

        try {
            setSettingsContextState(userSettings, ContextKey.WindowAlwaysOnTop, true);

            const item = commandPaletteQuery
                .getItems()
                .find((candidate) => candidate.id === 'window.toggleAlwaysOnTop');

            expect(item).toBeDefined();
            expect(item?.title).toBe('取消置顶');
            expect(item?.toggled).toBe(true);
            expect(item?.shortcut).toBe('Ctrl+Shift+t');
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
            expect(navigateBack?.shortcut).toBeUndefined();
        } finally {
            defaultActionsDisposable.dispose();
        }
    });
});
