use cozy_core::{open_books_pool, Library, Locator, NewSyncOp, Sync};
use serde_json::json;

async fn setup() -> (Library, Sync, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let pool = open_books_pool(dir.path().join("books.db").to_str().unwrap())
        .await
        .unwrap();
    (Library::new(pool.clone()), Sync::new(pool), dir)
}

fn locator(cfi: &str) -> Locator {
    Locator::EpubCfi {
        cfi: cfi.into(),
        quote: None,
    }
}

#[tokio::test]
async fn append_assigns_monotonic_seq() {
    let (_lib, sync, _dir) = setup().await;
    let payload = json!({ "content": "x" });
    let s1 = sync
        .append(&NewSyncOp {
            device: "d1",
            aggregate: "annotation",
            aggregate_id: "a1",
            op: "add",
            payload: Some(&payload),
            ts: 1,
        })
        .await
        .unwrap();
    let s2 = sync
        .append(&NewSyncOp {
            device: "d2",
            aggregate: "annotation",
            aggregate_id: "a1",
            op: "update",
            payload: Some(&payload),
            ts: 2,
        })
        .await
        .unwrap();
    assert!(s2 > s1);
    assert_eq!(sync.latest_seq().await.unwrap(), s2);
}

#[tokio::test]
async fn ops_since_returns_incremental_only() {
    let (_lib, sync, _dir) = setup().await;
    for i in 1..=3 {
        sync.append(&NewSyncOp {
            device: "d1",
            aggregate: "book",
            aggregate_id: "b1",
            op: "update",
            payload: None,
            ts: i,
        })
        .await
        .unwrap();
    }
    let all = sync.ops_since(0, 100).await.unwrap();
    assert_eq!(all.len(), 3);
    let incremental = sync.ops_since(all[0].seq, 100).await.unwrap();
    assert_eq!(incremental.len(), 2);
    assert!(incremental.iter().all(|op| op.seq > all[0].seq));
}

#[tokio::test]
async fn ops_preserve_device_and_payload() {
    let (_lib, sync, _dir) = setup().await;
    let payload = json!({ "locator": { "kind": "epub-cfi", "cfi": "epubcfi(/6/4)" } });
    sync.append(&NewSyncOp {
        device: "device-a",
        aggregate: "progress",
        aggregate_id: "b1",
        op: "update",
        payload: Some(&payload),
        ts: 42,
    })
    .await
    .unwrap();
    let ops = sync.ops_since(0, 10).await.unwrap();
    assert_eq!(ops[0].device, "device-a");
    assert_eq!(ops[0].ts, 42);
    assert_eq!(ops[0].owner_id, "local");
    assert_eq!(ops[0].payload, Some(payload));
}

#[tokio::test]
async fn delete_op_has_null_payload() {
    let (_lib, sync, _dir) = setup().await;
    sync.append(&NewSyncOp {
        device: "d1",
        aggregate: "annotation",
        aggregate_id: "a1",
        op: "delete",
        payload: None,
        ts: 1,
    })
    .await
    .unwrap();
    let ops = sync.ops_since(0, 10).await.unwrap();
    assert_eq!(ops[0].op, "delete");
    assert!(ops[0].payload.is_none());
}

#[tokio::test]
async fn limit_respected() {
    let (_lib, sync, _dir) = setup().await;
    for i in 0..5 {
        sync.append(&NewSyncOp {
            device: "d1",
            aggregate: "book",
            aggregate_id: "b1",
            op: "update",
            payload: None,
            ts: i,
        })
        .await
        .unwrap();
    }
    assert_eq!(sync.ops_since(0, 2).await.unwrap().len(), 2);
}

#[tokio::test]
async fn device_locators_do_not_overwrite_each_other() {
    let (lib, sync, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();

    sync.set_device_locator(&uuid, "d1", &locator("epubcfi(/6/4)"))
        .await
        .unwrap();
    sync.set_device_locator(&uuid, "d2", &locator("epubcfi(/6/8)"))
        .await
        .unwrap();

    assert_eq!(
        sync.device_locator(&uuid, "d1").await.unwrap(),
        Some(locator("epubcfi(/6/4)"))
    );
    assert_eq!(
        sync.device_locator(&uuid, "d2").await.unwrap(),
        Some(locator("epubcfi(/6/8)"))
    );
    assert_eq!(sync.all_device_locators(&uuid).await.unwrap().len(), 2);
}

#[tokio::test]
async fn same_device_update_replaces_its_own_row() {
    let (lib, sync, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    sync.set_device_locator(&uuid, "d1", &locator("epubcfi(/6/4)"))
        .await
        .unwrap();
    sync.set_device_locator(&uuid, "d1", &locator("epubcfi(/6/12)"))
        .await
        .unwrap();

    assert_eq!(
        sync.device_locator(&uuid, "d1").await.unwrap(),
        Some(locator("epubcfi(/6/12)"))
    );
    assert_eq!(sync.all_device_locators(&uuid).await.unwrap().len(), 1);
}

#[tokio::test]
async fn unknown_device_returns_none() {
    let (lib, sync, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    assert!(sync.device_locator(&uuid, "nope").await.unwrap().is_none());
}

#[tokio::test]
async fn missing_book_errors() {
    let (_lib, sync, _dir) = setup().await;
    let err = sync
        .set_device_locator("missing", "d1", &locator("epubcfi(/6/4)"))
        .await
        .unwrap_err();
    assert!(matches!(err, cozy_core::SyncError::NotFound(_)));
}

#[tokio::test]
async fn latest_seq_zero_when_empty() {
    let (_lib, sync, _dir) = setup().await;
    assert_eq!(sync.latest_seq().await.unwrap(), 0);
    assert!(sync.ops_since(0, 10).await.unwrap().is_empty());
}

#[tokio::test]
async fn progress_snapshot_and_sync_are_atomic() {
    let dir = tempfile::tempdir().unwrap();
    let pool = open_books_pool(dir.path().join("books.db").to_str().unwrap())
        .await
        .unwrap();
    let uuid = Library::new(pool.clone())
        .import_book("/a.epub", "A", "epub")
        .await
        .unwrap();
    let sync = Sync::new(pool.clone());
    let local = cozy_core::Progress::new(pool.clone());
    local
        .commit(&uuid, &locator("local"), "desktop")
        .await
        .unwrap();
    assert_eq!(sync.latest_seq().await.unwrap(), 0);

    let progress = cozy_core::Progress::synced(pool.clone());
    let first = locator("first");
    progress
        .commit_with_progress(
            &uuid,
            &first,
            "phone",
            Some(json!({"locator":locator("stale"),"percent":42})),
        )
        .await
        .unwrap();
    let state = progress.get(&uuid).await.unwrap();
    assert_eq!(state.progress, json!({"locator":first,"percent":42}));
    let ops = sync.ops_since(0, 10).await.unwrap();
    assert_eq!(ops.len(), 1);
    assert_eq!(ops[0].payload, Some(json!({"locator":first})));
    assert_eq!(ops[0].aggregate_id, uuid);

    sqlx::query("CREATE TRIGGER fail_progress BEFORE INSERT ON sync_ops BEGIN SELECT RAISE(ABORT, 'log unavailable'); END").execute(&pool).await.unwrap();
    let err = progress
        .commit(&uuid, &locator("second"), "phone")
        .await
        .unwrap_err();
    assert!(err.to_string().contains("log unavailable"));
    assert_eq!(progress.get(&uuid).await.unwrap().progress, state.progress);
    assert_eq!(
        sync.device_locator(&uuid, "phone").await.unwrap(),
        Some(first)
    );
    assert_eq!(sync.latest_seq().await.unwrap(), ops[0].seq);
}
