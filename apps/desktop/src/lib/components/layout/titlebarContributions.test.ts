import { describe, expect, it, vi } from 'vitest';

vi.mock('$lib/components/common/app-icon.svelte', () => ({ default: {} }));
vi.mock('$lib/components/layout/titlebarIcons', () => ({
    getDefaultTitleBarIconId: () => undefined,
    getTitleBarIcon: () => undefined
}));
vi.mock('./util-btn/app-icon.svelte', () => ({ default: {} }));
vi.mock('./util-btn/app-title.svelte', () => ({ default: {} }));
vi.mock('./util-btn/app-drag.svelte', () => ({ default: {} }));
vi.mock('./util-btn/theme-toggle.svelte', () => ({ default: {} }));
vi.mock('./util-btn/zoom-popover.svelte', () => ({ default: {} }));
vi.mock('./util-btn/main-window-alway-on-top.svelte', () => ({ default: {} }));

import { createAppCommandHarness, registerTestContributions } from '$lib/testing';
import {
    getAvailableTitleBarContributions,
    getTitleBarContribution
} from './titlebarContributions';
import { createTitleBarQuery } from '$lib/interaction/workbench/queries/titleBarQuery';

function createServices() {
    const harness = createAppCommandHarness({
        registerCommandExecutor: false
    });

    const defaultActionsDisposable = registerTestContributions(harness);

    return {
        ...harness,
        defaultActionsDisposable
    };
}

describe('titlebar contributions', () => {
    it('exposes always-on-top as a static component contribution', () => {
        const { menuService, defaultActionsDisposable } = createServices();
        const titleBarQuery = createTitleBarQuery(menuService);

        const contribution = getTitleBarContribution('window.toggleAlwaysOnTop', titleBarQuery);

        expect(contribution?.kind).toBe('component');
        expect(contribution?.component).toBeDefined();

        defaultActionsDisposable.dispose();
    });

    it('does not duplicate always-on-top in available menu contributions', () => {
        const { menuService, defaultActionsDisposable } = createServices();
        const titleBarQuery = createTitleBarQuery(menuService);

        const contributions = getAvailableTitleBarContributions(titleBarQuery);

        expect(contributions.filter((item) => item.id === 'window.toggleAlwaysOnTop')).toHaveLength(
            1
        );

        defaultActionsDisposable.dispose();
    });
});
