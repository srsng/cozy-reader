import { describe, expect, it, vi } from 'vitest';
import { writable } from 'svelte/store';
import { createTestSettings } from '$lib/testing';
import { cloneBarConfig, type BarConfig } from '$lib/settings/Layout';
import { DefaultTitleBarConfig, getDefaultTitleBarIconId } from '../titlebarRegistry';
import { completeTitleBarConfig, synthesizeTitleBarConfig } from './titlebarLayout';

const descriptors = [
    { id: 'navigate.home', category: 'navigation' },
    { id: 'window.close', category: 'window' },
    { id: 'app.title', category: 'application' }
];

describe('titlebar registry', () => {
    it('maps contribution ids to default icons', () => {
        expect(getDefaultTitleBarIconId('window.close')).toBe('close');
        expect(getDefaultTitleBarIconId('navigate.home')).toBe('home');
        expect(getDefaultTitleBarIconId('unknown.contribution')).toBeUndefined();
    });

    it('keeps the factory default layout enabled', () => {
        const items = Object.values(DefaultTitleBarConfig).flat();
        expect(items.length).toBeGreaterThan(0);
        expect(items.every((item) => item.enabled)).toBe(true);
    });
});

describe('completeTitleBarConfig', () => {
    it('completes missing contributions as disabled items without mutating input', () => {
        const saved: BarConfig = {
            left: [
                { id: 'navigate.home', contributionId: 'navigate.home', enabled: true, order: 0 }
            ],
            center: [],
            right: []
        };
        const original = cloneBarConfig(saved);

        const config = completeTitleBarConfig(saved, descriptors);

        expect(config.left.find((item) => item.contributionId === 'navigate.home')?.enabled).toBe(
            true
        );
        expect(config.right.find((item) => item.contributionId === 'window.close')?.enabled).toBe(
            false
        );
        expect(config.center.find((item) => item.contributionId === 'app.title')?.enabled).toBe(
            false
        );
        expect(saved).toEqual(original);
    });

    it('does not duplicate existing contributions', () => {
        const config = completeTitleBarConfig(DefaultTitleBarConfig, [
            { id: 'window.close', category: 'window' }
        ]);

        expect(
            Object.values(config)
                .flat()
                .filter((item) => item.contributionId === 'window.close')
        ).toHaveLength(1);
    });
});

describe('synthesizeTitleBarConfig', () => {
    it('seeds empty saved config with the factory default layout', () => {
        const config = synthesizeTitleBarConfig({ left: [], center: [], right: [] }, descriptors);

        expect(config.left.map((item) => item.contributionId)).toContain('navigate.home');
        expect(config.right.map((item) => item.contributionId)).toContain('window.close');
        expect(config.left.find((item) => item.contributionId === 'navigate.home')?.enabled).toBe(
            true
        );
    });

    it('keeps saved layout authoritative and only appends missing contributions disabled', () => {
        const saved: BarConfig = {
            left: [
                {
                    id: 'navigate.home',
                    contributionId: 'navigate.home',
                    enabled: false,
                    order: 0
                }
            ],
            center: [],
            right: []
        };

        const config = synthesizeTitleBarConfig(saved, descriptors);

        expect(config.left.find((item) => item.contributionId === 'navigate.home')?.enabled).toBe(
            false
        );
        expect(config.right.find((item) => item.contributionId === 'window.close')?.enabled).toBe(
            false
        );
    });

    it('does not write synthesized layout back to the settings store', () => {
        const settings = createTestSettings();
        const store = writable(settings);
        const setSpy = vi.spyOn(store, 'set');
        const updateSpy = vi.spyOn(store, 'update');

        const config = synthesizeTitleBarConfig(
            settings.layout.layoutConfigs.titlebar,
            descriptors
        );

        expect(Object.values(config).flat().length).toBeGreaterThan(0);
        expect(setSpy).not.toHaveBeenCalled();
        expect(updateSpy).not.toHaveBeenCalled();
    });
});
