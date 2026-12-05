import { describe, expect, it } from 'vitest';
import * as contributions from './index';

describe('interaction contributions public api', () => {
    it('exposes only default app contributions from the global interaction package', () => {
        expect(Array.isArray(contributions.defaultAppContributions)).toBe(true);
        expect(
            contributions.defaultAppContributions.map((contribution) => contribution.id)
        ).toEqual(['app-shell', 'navigation', 'theme', 'window', 'zoom']);
        expect(Object.keys(contributions).sort()).toEqual([
            'DEFAULT_COMMAND_SCOPE',
            'appShellActionDefinitions',
            'appShellContribution',
            'asDynamicCommandId',
            'createDefaultAppContributions',
            'defaultAppContributions',
            'defineAction',
            'defineActions',
            'defineInteractionContribution',
            'defineKnownAction',
            'getStoreValue',
            'navigationActionDefinitions',
            'navigationContribution',
            'registerActionDefinitions',
            'themeActionDefinitions',
            'themeContribution',
            'updateStore',
            'windowActionDefinitions',
            'windowContribution',
            'zoomActionDefinitions',
            'zoomContribution'
        ]);
        expect(typeof contributions.defineInteractionContribution).toBe('function');
        expect(Object.keys(contributions).some((key) => key.toLowerCase().includes('reader'))).toBe(
            false
        );
    });
});
