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

/**
 * 探测 Rust 核心，可用则切换。不可用（web/核心初始化失败）保持本地适配器。
 *  strangler 迁移：两份实现跑同一契约套件，切换不改消费方。
 */
export async function useCorePortsIfAvailable(): Promise<boolean> {
    const { isCoreAvailable, createCorePorts } = await import('./adapters/core');
    if (await isCoreAvailable()) {
        portsInstance = createCorePorts();
        return true;
    }
    return false;
}
