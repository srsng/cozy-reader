import { createLocalPorts } from './adapters/local';
import type { DomainPorts } from './ports';

export * from './ports';
export { DomainEventBus, domainEvents } from './events/bus';
export { createLocalPorts, getDeviceId } from './adapters/local';

let portsInstance: DomainPorts | null = null;

/**
 * 领域端口单例。桌面=本地适配器；阶段 3 web=远程适配器（同一契约）。
 */
export function getPorts(): DomainPorts {
    portsInstance ??= createLocalPorts();
    return portsInstance;
}

/** 测试用：替换端口实现 */
export function setPorts(ports: DomainPorts | null): void {
    portsInstance = ports;
}
