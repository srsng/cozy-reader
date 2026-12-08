import type { AggregateId, AggregateSnapshot, DomainEvent, EventStream } from '../ports';

type Listener = (event: DomainEvent) => void;

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
export type DomainEventInput = DistributiveOmit<DomainEvent, 'seq'>;

function aggregateKey(aggregate: AggregateId): string {
    return `${aggregate.kind}:${aggregate.id}`;
}

function eventKey(event: DomainEvent): string {
    if (event.type === 'annotations_changed') return `annotations:${event.bookId}`;
    return `book:${event.bookId}`;
}

/**
 * 进程内领域事件总线：单调 seq + snapshot-then-events + 列表全量替换。
 * 事件是领域数据流，不是 UI 反馈广播中心。
 */
export class DomainEventBus implements EventStream {
    private seq = 0;
    private listeners = new Map<string, Set<Listener>>();
    private snapshots = new Map<string, AggregateSnapshot>();
    private history: DomainEvent[] = [];

    setSnapshot(aggregate: AggregateId, state: unknown): void {
        this.snapshots.set(aggregateKey(aggregate), { seq: this.seq, state });
    }

    publish(event: DomainEventInput): DomainEvent {
        const full = { ...event, seq: ++this.seq } as DomainEvent;
        this.history.push(full);
        if (full.type === 'annotations_changed') {
            this.snapshots.set(eventKey(full), { seq: full.seq, state: full.annotations });
        }
        const listeners = this.listeners.get(eventKey(full));
        if (listeners) {
            for (const listener of listeners) listener(full);
        }
        return full;
    }

    async snapshot(aggregate: AggregateId): Promise<AggregateSnapshot> {
        return this.snapshots.get(aggregateKey(aggregate)) ?? { seq: 0, state: null };
    }

    async *subscribe(aggregate: AggregateId, fromSeq: number): AsyncIterable<DomainEvent> {
        const key = aggregateKey(aggregate);
        for (const event of this.history) {
            if (eventKey(event) === key && event.seq > fromSeq) yield event;
        }
        const queue: DomainEvent[] = [];
        let notify: (() => void) | null = null;
        const listener: Listener = (event) => {
            queue.push(event);
            notify?.();
        };
        let set = this.listeners.get(key);
        if (!set) {
            set = new Set();
            this.listeners.set(key, set);
        }
        set.add(listener);
        try {
            while (true) {
                while (queue.length > 0) {
                    yield queue.shift()!;
                }
                await new Promise<void>((resolve) => {
                    notify = resolve;
                });
                notify = null;
            }
        } finally {
            set.delete(listener);
        }
    }
}

export const domainEvents = new DomainEventBus();
