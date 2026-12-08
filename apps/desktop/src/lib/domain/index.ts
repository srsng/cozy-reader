import { createLocalPorts } from './adapters/local';
import type { DomainPorts } from './ports';

export * from './ports';
export { DomainEventBus, domainEvents } from './events/bus';
export { createLocalPorts, getDeviceId } from './adapters/local';
export { createCorePorts, isCoreAvailable } from './adapters/core';
export { createRemotePorts, RemoteClient } from './adapters/remote';
export type { RemoteConfig } from './adapters/remote';
export { subscribeRemoteEvents } from './adapters/remoteEvents';

let portsInstance: DomainPorts | null = null;

/**
 * 领域端口单例。默认本地 TS 适配器（同步可用，离线优先）。
 * 应用启动时可调用 useCorePortsIfAvailable() 切换到 Rust 核心。
 */
export function getPorts(): DomainPorts {
    portsInstance ??= createLocalPorts();
    return portsInstance;
}

/** 测试用：替换端口实现 */
export function setPorts(ports: DomainPorts | null): void {
    portsInstance = ports;
}

export type PortPreference = 'auto' | 'core' | 'ts';

const PORT_PREF_KEY = 'cozy-reader:port-preference';

/**
 * 桌面端口偏好。默认 auto（核心可用即切）；用户可显式锁定：
 * - 'core' 强制 Rust 核心（不可用则报错，不静默回退）
 * - 'ts'   强制 TS 适配器（核心有已知问题时的逃生阀）
 */
export function getPortPreference(): PortPreference {
    if (typeof localStorage === 'undefined') return 'auto';
    const value = localStorage.getItem(PORT_PREF_KEY);
    return value === 'core' || value === 'ts' ? value : 'auto';
}

export function setPortPreference(pref: PortPreference): void {
    if (typeof localStorage === 'undefined') return;
    if (pref === 'auto') {
        localStorage.removeItem(PORT_PREF_KEY);
    } else {
        localStorage.setItem(PORT_PREF_KEY, pref);
    }
}

/**
 * 按偏好选择桌面端口实现。
 * auto: 核心可用即切，不可用回退 TS（离线优先）
 * core: 强制核心，不可用抛错（暴露问题而非静默降级）
 * ts:   强制 TS 适配器
 * strangler 迁移：两份实现跑同一契约套件，切换不改消费方。
 */
export async function useCorePortsIfAvailable(): Promise<boolean> {
    const pref = getPortPreference();
    if (pref === 'ts') {
        portsInstance = createLocalPorts();
        return false;
    }

    const { isCoreAvailable, createCorePorts } = await import('./adapters/core');
    const available = await isCoreAvailable();

    if (pref === 'core') {
        if (!available) {
            throw new Error('端口偏好锁定为 Rust 核心，但核心不可用');
        }
        portsInstance = createCorePorts();
        return true;
    }

    if (available) {
        portsInstance = createCorePorts();
        return true;
    }
    return false;
}
