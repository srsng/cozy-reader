import { InjectionToken } from '$lib/utils/context';
import type { PendingPersistenceManager } from '$lib/utils/persistence';

/** 应用级 pending 持久化管理器，由根 layout 创建并注入给 runtime 使用。 */
export const PENDING_PERSISTENCE_MANAGER = new InjectionToken<PendingPersistenceManager>(
    'pending-persistence-manager'
);
