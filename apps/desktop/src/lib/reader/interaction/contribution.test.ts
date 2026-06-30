import { describe, expect, it, vi } from 'vitest';
import { createReaderContribution } from './contribution';
import type { InteractionBuilder } from '$lib/interaction/contributions';

describe('reader interaction contribution', () => {
    it('declares reader commands, menus, keybindings, and context projection through the builder', () => {
        const runtime = {
            closeSettings: vi.fn(),
            getActiveBookKey: vi.fn(),
            hasBook: vi.fn(() => true),
            hasSettingsOpen: vi.fn(() => false),
            nextPage: vi.fn(),
            nextSection: vi.fn(),
            openSearch: vi.fn(),
            openSettings: vi.fn(),
            previousPage: vi.fn(),
            previousSection: vi.fn(),
            toggleNotebook: vi.fn(),
            toggleSidebar: vi.fn()
        };
        const readerSettings = {
            subscribe: vi.fn(() => () => {})
        };
        const addCommands = vi.fn();
        const addMenus = vi.fn();
        const addKeybindings = vi.fn();
        const addContextProjection = vi.fn();
        const contribution = createReaderContribution({ runtime, readerSettings });

        contribution.register({
            addCommands,
            addMenus,
            addKeybindings,
            addContextProjection
        } satisfies InteractionBuilder);

        expect(contribution.id).toBe('reader');
        expect(addCommands).toHaveBeenCalledOnce();
        expect(addCommands.mock.calls[0]?.[0]).toBe('reader');
        expect(addMenus).toHaveBeenCalledOnce();
        expect(addKeybindings).toHaveBeenCalledOnce();
        expect(addContextProjection).toHaveBeenCalledOnce();
    });
});
