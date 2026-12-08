import type { ServerEvent } from '../generated/ServerEvent';
import type { DomainEventBus } from '../events/bus';
import type { RemoteConfig } from './remote';

/**
 * 订阅服务端 WS 事件流，转发到进程内领域总线。
 * 多端实时同步：其他客户端的变更经服务端广播到本端读模型。
 * 断线自动重连（指数退避）；重连后消费方应重拉快照（snapshot-then-events）。
 */
export function subscribeRemoteEvents(
    config: RemoteConfig,
    bus: DomainEventBus,
    onReconnect?: () => void
): () => void {
    const wsUrl = config.baseUrl.replace(/^http/, 'ws').replace(/\/$/, '') + '/api/events';

    let socket: WebSocket | null = null;
    let closed = false;
    let retryDelay = 500;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let reconnected = false;

    const connect = () => {
        if (closed) return;
        try {
            socket = new WebSocket(wsUrl);
        } catch {
            scheduleReconnect();
            return;
        }

        socket.addEventListener('open', () => {
            retryDelay = 500;
            if (reconnected) onReconnect?.();
            reconnected = true;
        });

        socket.addEventListener('message', (event) => {
            try {
                const data = JSON.parse(String(event.data)) as ServerEvent;
                forward(data, bus);
            } catch {
                // 非法消息忽略，不影响后续事件
            }
        });

        socket.addEventListener('close', () => {
            socket = null;
            scheduleReconnect();
        });
        socket.addEventListener('error', () => {
            socket?.close();
        });
    };

    const scheduleReconnect = () => {
        if (closed) return;
        timer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15000);
    };

    connect();

    return () => {
        closed = true;
        if (timer) clearTimeout(timer);
        socket?.close();
        socket = null;
    };
}

/**
 * 服务端事件 → 领域总线。服务端已分配 seq，但本地总线有自己的单调序列，
 * 故重新 publish（本地 seq 用于本地订阅者，服务端 seq 用于断线补拉判断）。
 */
function forward(event: ServerEvent, bus: DomainEventBus): void {
    switch (event.type) {
        case 'progress_changed':
            bus.publish({
                type: 'progress_changed',
                bookId: event.bookId,
                locator: event.locator
            });
            break;
        case 'annotations_changed':
            bus.publish({
                type: 'annotations_changed',
                bookId: event.bookId,
                annotations: event.annotations
            });
            break;
        case 'book_imported':
            bus.publish({ type: 'book_imported', bookId: event.bookId });
            break;
        case 'book_removed':
            bus.publish({ type: 'book_removed', bookId: event.bookId });
            break;
    }
}
