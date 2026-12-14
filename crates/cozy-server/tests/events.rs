use cozy_core::Locator;
use cozy_server::events::{EventBus, EventInput, ServerEvent};

fn locator() -> Locator {
    Locator::EpubCfi {
        cfi: "epubcfi(/6/4)".into(),
        quote: None,
    }
}

#[test]
fn seq_is_monotonic_across_events() {
    let bus = EventBus::default();
    let mut rx = bus.subscribe();

    bus.publish(EventInput::BookImported {
        book_id: "b1".into(),
    });
    bus.publish(EventInput::ProgressChanged {
        book_id: "b1".into(),
        locator: locator(),
    });

    let e1 = rx.try_recv().unwrap();
    let e2 = rx.try_recv().unwrap();
    assert_eq!(e1.seq(), 1);
    assert_eq!(e2.seq(), 2);
    assert!(e2.seq() > e1.seq());
    assert_eq!(bus.current_seq(), 2);
}

#[test]
fn multiple_subscribers_each_receive_event() {
    let bus = EventBus::default();
    let mut a = bus.subscribe();
    let mut b = bus.subscribe();

    bus.publish(EventInput::BookRemoved {
        book_id: "b1".into(),
    });

    assert!(matches!(a.try_recv(), Ok(ServerEvent::BookRemoved { .. })));
    assert!(matches!(b.try_recv(), Ok(ServerEvent::BookRemoved { .. })));
}

#[test]
fn publish_without_subscribers_does_not_panic() {
    let bus = EventBus::default();
    bus.publish(EventInput::BookImported {
        book_id: "b1".into(),
    });
    assert_eq!(bus.current_seq(), 1);
}

#[test]
fn annotations_event_carries_full_list() {
    let bus = EventBus::default();
    let mut rx = bus.subscribe();
    bus.publish(EventInput::AnnotationsChanged {
        book_id: "b1".into(),
        annotations: vec![],
    });
    match rx.try_recv().unwrap() {
        ServerEvent::AnnotationsChanged { annotations, .. } => {
            // 全量替换语义：空列表表示清空，消费方整体替换
            assert!(annotations.is_empty());
        }
        other => panic!("unexpected event: {other:?}"),
    }
}

/// 事件 JSON 形状必须与 TS DomainEvent 一致：
/// type 为 snake_case 判别式，字段 camelCase，seq 为 number。
#[test]
fn event_json_shape_matches_ts_contract() {
    let event = ServerEvent::ProgressChanged {
        book_id: "b1".into(),
        locator: locator(),
        seq: 7,
    };
    let json: serde_json::Value = serde_json::to_value(&event).unwrap();
    assert_eq!(json["type"], "progress_changed");
    assert_eq!(json["bookId"], "b1");
    assert_eq!(json["seq"], 7);
    assert_eq!(json["locator"]["kind"], "epub-cfi");
    // Locator 的 None 字段省略（落盘货币形状一致）
    assert!(json["locator"].get("quote").is_none());
}
/// API 写操作必须发事件（曾漏发 book_imported：字符串替换未匹配多行 body）。
/// 用 AppState 直接驱动 handler，断言总线收到对应事件。
#[tokio::test]
async fn api_writes_publish_events() -> Result<(), String> {
    use axum::extract::{Path, State};
    use cozy_server::api::{self, AppState};

    let dir = tempfile::tempdir().unwrap();
    let pool = cozy_core::open_books_pool(dir.path().join("books.db").to_str().unwrap())
        .await
        .unwrap();
    let state = AppState {
        pool,
        storage_root: dir.path().join("books"),
        auth_token: None,
        events: EventBus::default(),
    };
    let mut rx = state.events.subscribe();

    // import
    let axum::Json(uuid) = api::import_book(
        State(state.clone()),
        axum::Json(api::ImportRequest {
            path: "/a.epub".into(),
            title: "A".into(),
            format: "epub".into(),
        }),
    )
    .await
    .map_err(|e| e.0)?;
    assert!(matches!(
        rx.try_recv(),
        Ok(ServerEvent::BookImported { .. })
    ));

    // progress
    api::commit_progress(
        State(state.clone()),
        Path(uuid.clone()),
        axum::Json(api::CommitProgressRequest {
            progress: None,
            locator: locator(),
            device: "d1".into(),
        }),
    )
    .await
    .map_err(|e| e.0)?;
    assert!(matches!(
        rx.try_recv(),
        Ok(ServerEvent::ProgressChanged { .. })
    ));

    // annotation add
    let _ = api::add_annotation(
        State(state.clone()),
        Path(uuid.clone()),
        axum::Json(api::AddAnnotationRequest {
            uuid: Some("a1".into()),
            comment_type: "highlight".into(),
            locator: locator(),
            selected_text: Some("t".into()),
            content: None,
            color: None,
        }),
    )
    .await
    .map_err(|e| e.0)?;
    match rx.try_recv() {
        Ok(ServerEvent::AnnotationsChanged { annotations, .. }) => {
            assert_eq!(annotations.len(), 1);
        }
        other => panic!("expected annotations_changed, got {other:?}"),
    }

    // remove
    api::remove_book(State(state.clone()), Path(uuid))
        .await
        .map_err(|e| e.0)?;
    assert!(matches!(rx.try_recv(), Ok(ServerEvent::BookRemoved { .. })));
    Ok(())
}
