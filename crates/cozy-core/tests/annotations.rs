use cozy_core::{
    open_books_pool, Annotations, CommentPatch, Library, Locator, NewComment, Progress, TextQuote,
};

async fn setup() -> (Library, Annotations, Progress, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let pool = open_books_pool(path.to_str().unwrap()).await.unwrap();
    (
        Library::new(pool.clone()),
        Annotations::new(pool.clone()),
        Progress::new(pool),
        dir,
    )
}

fn locator() -> Locator {
    Locator::EpubCfi {
        cfi: "epubcfi(/6/4!/2)".into(),
        quote: Some(TextQuote {
            exact: "hello".into(),
            prefix: Some("before".into()),
            suffix: Some("after".into()),
        }),
    }
}

#[tokio::test]
async fn add_and_snapshot() {
    let (lib, anns, _p, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();

    let comment = anns
        .add(
            book.id,
            &NewComment {
                uuid: Some("ann-1"),
                comment_type: "highlight",
                locator: &locator(),
                selected_text: Some("hello"),
                content: "",
                color: Some("#ffeb3b"),
            },
        )
        .await
        .unwrap();
    assert_eq!(comment.uuid, "ann-1");
    assert_eq!(comment.comment_type, "highlight");

    let snap = anns.snapshot(book.id).await.unwrap();
    assert_eq!(snap.annotations.len(), 1);
    assert!(snap.seq > 0);
}

#[tokio::test]
async fn locator_roundtrip_through_position_info() {
    let (lib, anns, _p, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    anns.add(
        book.id,
        &NewComment {
            uuid: Some("a1"),
            comment_type: "note",
            locator: &locator(),
            selected_text: None,
            content: "x",
            color: None,
        },
    )
    .await
    .unwrap();

    let comment = anns.get_by_uuid(book.id, "a1").await.unwrap().unwrap();
    let position = comment.position_info.unwrap();
    let stored: Locator = serde_json::from_value(position["locator"].clone()).unwrap();
    assert_eq!(stored, locator());
    assert_eq!(stored.cfi(), Some("epubcfi(/6/4!/2)"));
    assert_eq!(stored.quote().unwrap().exact, "hello");
}

#[tokio::test]
async fn update_patch_preserves_other_fields() {
    let (lib, anns, _p, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    anns.add(
        book.id,
        &NewComment {
            uuid: Some("a1"),
            comment_type: "highlight",
            locator: &locator(),
            selected_text: Some("hello"),
            content: "",
            color: Some("#ffeb3b"),
        },
    )
    .await
    .unwrap();

    let updated = anns
        .update(
            book.id,
            "a1",
            &CommentPatch {
                content: Some("note text".into()),
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(updated.content, "note text");
    assert_eq!(updated.comment_type, "highlight");
    assert_eq!(updated.selected_text.as_deref(), Some("hello"));
    assert_eq!(updated.color.as_deref(), Some("#ffeb3b"));
}

#[tokio::test]
async fn update_locator_reanchors() {
    let (lib, anns, _p, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    anns.add(
        book.id,
        &NewComment {
            uuid: Some("a1"),
            comment_type: "note",
            locator: &locator(),
            selected_text: None,
            content: "",
            color: None,
        },
    )
    .await
    .unwrap();

    let new_locator = Locator::EpubCfi {
        cfi: "epubcfi(/6/8!/4)".into(),
        quote: None,
    };
    anns.update(
        book.id,
        "a1",
        &CommentPatch {
            locator: Some(new_locator.clone()),
            ..Default::default()
        },
    )
    .await
    .unwrap();

    let comment = anns.get_by_uuid(book.id, "a1").await.unwrap().unwrap();
    let stored: Locator =
        serde_json::from_value(comment.position_info.unwrap()["locator"].clone()).unwrap();
    assert_eq!(stored, new_locator);
}

#[tokio::test]
async fn delete_is_tombstone_and_excluded_from_snapshot() {
    let (lib, anns, _p, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    anns.add(
        book.id,
        &NewComment {
            uuid: Some("a1"),
            comment_type: "note",
            locator: &locator(),
            selected_text: None,
            content: "",
            color: None,
        },
    )
    .await
    .unwrap();
    anns.delete(book.id, "a1").await.unwrap();

    assert!(anns.get_by_uuid(book.id, "a1").await.unwrap().is_none());
    assert_eq!(anns.snapshot(book.id).await.unwrap().annotations.len(), 0);
    // 重复删除报 NotFound
    assert!(anns.delete(book.id, "a1").await.is_err());
}

#[tokio::test]
async fn snapshot_seq_monotonic() {
    let (lib, anns, _p, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    let s1 = anns.snapshot(book.id).await.unwrap();
    anns.add(
        book.id,
        &NewComment {
            uuid: Some("a1"),
            comment_type: "note",
            locator: &locator(),
            selected_text: None,
            content: "",
            color: None,
        },
    )
    .await
    .unwrap();
    let s2 = anns.snapshot(book.id).await.unwrap();
    assert!(s2.seq >= s1.seq);
    assert_eq!(s2.annotations.len(), 1);
}

#[tokio::test]
async fn annotations_scoped_to_book() {
    let (lib, anns, _p, _dir) = setup().await;
    let u1 = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let u2 = lib.import_book("/b.epub", "B", "epub").await.unwrap();
    let b1 = lib.get_book(&u1).await.unwrap().unwrap();
    let b2 = lib.get_book(&u2).await.unwrap().unwrap();
    anns.add(
        b1.id,
        &NewComment {
            uuid: Some("a1"),
            comment_type: "note",
            locator: &locator(),
            selected_text: None,
            content: "",
            color: None,
        },
    )
    .await
    .unwrap();
    assert_eq!(anns.snapshot(b2.id).await.unwrap().annotations.len(), 0);
    assert_eq!(anns.snapshot(b1.id).await.unwrap().annotations.len(), 1);
}

#[tokio::test]
async fn progress_commit_and_get_roundtrip() {
    let (lib, _anns, progress, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();

    let initial = progress.get(&uuid).await.unwrap();
    assert!(initial.locator.is_none());

    progress
        .commit(&uuid, &locator(), "device-1")
        .await
        .unwrap();
    let state = progress.get(&uuid).await.unwrap();
    assert_eq!(state.locator, Some(locator()));
    assert!(state.last_read_at.unwrap() > 0);
}

#[tokio::test]
async fn progress_commit_missing_book_errors() {
    let (_lib, _anns, progress, _dir) = setup().await;
    let err = progress
        .commit("missing", &locator(), "device-1")
        .await
        .unwrap_err();
    assert!(matches!(err, cozy_core::ProgressError::NotFound(_)));
}

#[tokio::test]
async fn progress_preserves_derived_fields() {
    let (lib, _anns, progress, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    // 先写入派生展示值
    lib.update_book(
        &uuid,
        &cozy_core::BookPatch {
            current_progress: Some(Some(serde_json::json!({
                "currentPage": 3, "totalPages": 10, "sectionLabel": "Ch3"
            }))),
            ..Default::default()
        },
    )
    .await
    .unwrap();

    progress
        .commit(&uuid, &locator(), "device-1")
        .await
        .unwrap();
    let state = progress.get(&uuid).await.unwrap();
    assert_eq!(state.progress["currentPage"], 3);
    assert_eq!(state.progress["sectionLabel"], "Ch3");
    assert_eq!(state.locator, Some(locator()));
}
