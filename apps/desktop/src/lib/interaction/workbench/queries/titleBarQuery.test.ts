import { describe, expect, it, vi } from 'vitest';

import { createAppCommandHarness, registerTestContributions } from '$lib/testing';
import { createTitleBarQuery } from './titleBarQuery';

function createQueryHarness() {
    const harness = createAppCommandHarness({
        registerCommandExecutor: false
    });
    const defaultActionsDisposable = registerTestContributions(harness);
    const titleBarQuery = createTitleBarQuery(harness.menuService);

    return {
        ...harness,
        titleBarQuery,
        defaultActionsDisposable
    };
}

describe('title bar query', () => {
    it('exposes menu-backed title bar descriptors without static UI components', () => {
        const { titleBarQuery, defaultActionsDisposable } = createQueryHarness();

        try {
            const contribution = titleBarQuery.getContribution('window.toggleAlwaysOnTop');
            const availableContributions = titleBarQuery.getAvailableContributions();

            expect(contribution?.kind).toBe('menu');
            expect(contribution?.iconId).toBe('pin');
            expect('component' in (contribution ?? {})).toBe(false);
            expect('icon' in (contribution ?? {})).toBe(false);
            expect(
                availableContributions.filter((item) => item.id === 'window.toggleAlwaysOnTop')
            ).toHaveLength(1);
        } finally {
            defaultActionsDisposable.dispose();
        }
    });

    it('returns menu-backed title bar state through the query facade', () => {
        const { titleBarQuery, context, defaultActionsDisposable } = createQueryHarness();

        try {
            vi.mocked(context.navigation.canGoBack).mockReturnValue(false);

            const navigateBack = titleBarQuery.getContribution('navigate.back');
            const closeWindow = titleBarQuery.getContribution('window.close');
            const candidates = titleBarQuery.getCommandCandidates();

            expect(navigateBack?.kind).toBe('menu');
            expect(navigateBack?.hideWhenDisabled).toBe(true);
            expect(navigateBack?.menu?.enabled).toBe(false);
            expect(navigateBack?.menu?.title).toBe('返回上一页');
            expect(closeWindow?.destructive).toBe(true);
            expect(candidates.filter((item) => item.id === 'navigate.settings')).toHaveLength(1);
        } finally {
            defaultActionsDisposable.dispose();
        }
    });

    it('does not scan a built-in reader menu from the global title bar query', () => {
        const { titleBarQuery, defaultActionsDisposable } = createQueryHarness();

        try {
            const candidates = titleBarQuery.getCommandCandidates();

            expect(candidates.every((item) => item.category !== 'legacy')).toBe(true);
            expect(candidates.some((item) => item.id.startsWith('reader.'))).toBe(false);
        } finally {
            defaultActionsDisposable.dispose();
        }
    });
});
