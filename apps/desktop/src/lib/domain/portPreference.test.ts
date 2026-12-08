import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    isCoreAvailable: vi.fn(),
    createCorePorts: vi.fn(() => ({ marker: 'core' })),
    createLocalPorts: vi.fn(() => ({ marker: 'ts' }))
}));

vi.mock('./adapters/core', () => ({
    isCoreAvailable: mocks.isCoreAvailable,
    createCorePorts: mocks.createCorePorts
}));

vi.mock('./adapters/local', () => ({
    createLocalPorts: mocks.createLocalPorts,
    getDeviceId: () => 'test-device'
}));

import { getPortPreference, setPortPreference, setPorts, useCorePortsIfAvailable } from './index';

describe('端口偏好（桌面核心/TS 切换逃生阀）', () => {
    let store: Map<string, string>;

    beforeEach(() => {
        store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => store.set(k, v),
            removeItem: (k: string) => store.delete(k)
        });
        mocks.isCoreAvailable.mockReset();
        setPorts(null);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        setPorts(null);
    });

    it('默认 auto', () => {
        expect(getPortPreference()).toBe('auto');
    });

    it('非法值回落 auto', () => {
        store.set('cozy-reader:port-preference', 'bogus');
        expect(getPortPreference()).toBe('auto');
    });

    it('设置与清除偏好', () => {
        setPortPreference('ts');
        expect(getPortPreference()).toBe('ts');
        setPortPreference('auto');
        expect(getPortPreference()).toBe('auto');
    });

    it('auto + 核心可用 → 切核心', async () => {
        mocks.isCoreAvailable.mockResolvedValue(true);
        expect(await useCorePortsIfAvailable()).toBe(true);
        expect(mocks.createCorePorts).toHaveBeenCalled();
    });

    it('auto + 核心不可用 → 回退 TS（离线优先）', async () => {
        mocks.isCoreAvailable.mockResolvedValue(false);
        expect(await useCorePortsIfAvailable()).toBe(false);
    });

    it('锁定 ts → 不探测核心，直接用 TS', async () => {
        setPortPreference('ts');
        mocks.isCoreAvailable.mockResolvedValue(true);
        expect(await useCorePortsIfAvailable()).toBe(false);
        expect(mocks.isCoreAvailable).not.toHaveBeenCalled();
        expect(mocks.createLocalPorts).toHaveBeenCalled();
    });

    it('锁定 core + 不可用 → 抛错而非静默降级', async () => {
        setPortPreference('core');
        mocks.isCoreAvailable.mockResolvedValue(false);
        await expect(useCorePortsIfAvailable()).rejects.toThrow(/核心不可用/);
    });

    it('锁定 core + 可用 → 用核心', async () => {
        setPortPreference('core');
        mocks.isCoreAvailable.mockResolvedValue(true);
        expect(await useCorePortsIfAvailable()).toBe(true);
    });
});
