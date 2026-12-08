use axum::extract::ws::{Message, WebSocket};
use axum::extract::{State, WebSocketUpgrade};
use axum::response::Response;
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;
use ts_rs::TS;

use crate::api::AppState;

/// 领域事件（与 TS DomainEvent 同形状，seq 单调）。
/// 列表类事件携带全量列表，消费方整体替换。
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub enum ServerEvent {
    ProgressChanged {
        book_id: String,
        locator: cozy_core::Locator,
        #[ts(type = "number")]
        seq: i64,
    },
    AnnotationsChanged {
        book_id: String,
        annotations: Vec<cozy_core::Comment>,
        #[ts(type = "number")]
        seq: i64,
    },
    BookImported {
        book_id: String,
        #[ts(type = "number")]
        seq: i64,
    },
    BookRemoved {
        book_id: String,
        #[ts(type = "number")]
        seq: i64,
    },
}

impl ServerEvent {
    pub fn seq(&self) -> i64 {
        match self {
            Self::ProgressChanged { seq, .. }
            | Self::AnnotationsChanged { seq, .. }
            | Self::BookImported { seq, .. }
            | Self::BookRemoved { seq, .. } => *seq,
        }
    }
}

/// 事件总线：单调 seq + broadcast，多订阅者天然支持。
#[derive(Clone)]
pub struct EventBus {
    tx: broadcast::Sender<ServerEvent>,
    seq: std::sync::Arc<std::sync::atomic::AtomicI64>,
}

impl Default for EventBus {
    fn default() -> Self {
        let (tx, _) = broadcast::channel(256);
        Self {
            tx,
            seq: std::sync::Arc::new(std::sync::atomic::AtomicI64::new(0)),
        }
    }
}

impl EventBus {
    pub fn publish(&self, event: EventInput) {
        let seq = self.seq.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
        let full = event.with_seq(seq);
        // 无订阅者时 send 返回 Err，忽略即可（事件不持久化）
        let _ = self.tx.send(full);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<ServerEvent> {
        self.tx.subscribe()
    }

    pub fn current_seq(&self) -> i64 {
        self.seq.load(std::sync::atomic::Ordering::SeqCst)
    }
}

/// 不带 seq 的事件输入（seq 由总线分配）。
pub enum EventInput {
    ProgressChanged {
        book_id: String,
        locator: cozy_core::Locator,
    },
    AnnotationsChanged {
        book_id: String,
        annotations: Vec<cozy_core::Comment>,
    },
    BookImported {
        book_id: String,
    },
    BookRemoved {
        book_id: String,
    },
}

impl EventInput {
    fn with_seq(self, seq: i64) -> ServerEvent {
        match self {
            Self::ProgressChanged { book_id, locator } => ServerEvent::ProgressChanged {
                book_id,
                locator,
                seq,
            },
            Self::AnnotationsChanged {
                book_id,
                annotations,
            } => ServerEvent::AnnotationsChanged {
                book_id,
                annotations,
                seq,
            },
            Self::BookImported { book_id } => ServerEvent::BookImported { book_id, seq },
            Self::BookRemoved { book_id } => ServerEvent::BookRemoved { book_id, seq },
        }
    }
}

/// WS 升级：/api/events。token 校验由路由层 middleware 完成。
pub async fn events_ws(State(state): State<AppState>, ws: WebSocketUpgrade) -> Response {
    ws.on_upgrade(move |socket| stream_events(socket, state))
}

async fn stream_events(mut socket: WebSocket, state: AppState) {
    let mut rx = state.events.subscribe();
    loop {
        tokio::select! {
            event = rx.recv() => {
                match event {
                    Ok(event) => {
                        let Ok(json) = serde_json::to_string(&event) else { continue };
                        if socket.send(Message::Text(json.into())).await.is_err() {
                            break;
                        }
                    }
                    // 订阅者落后被丢弃：客户端应重新拉快照（snapshot-then-events）
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
        }
    }
}
