use cozy_core::{open_books_pool, BookPatch, Library};
use serde_json::json;

async fn setup() -> (Library, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let pool = open_books_pool(path.to_str().unwrap()).await.unwrap();
    (Library::new(pool), dir)
}

/// 补丁三态：字段缺省=不改；显式 null=清空；有值=设置。
/// Option 无法区分前两者，会把"清空作者"误当成"不改"。
#[tokio::test]
async fn explicit_null_clears_nullable_field() {
    let (lib, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    lib.update_book(
        &uuid,
        &BookPatch {
            author: Some(Some("Author".into())),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    assert_eq!(
        lib.get_book(&uuid)
            .await
            .unwrap()
            .unwrap()
            .author
            .as_deref(),
        Some("Author")
    );

    // 显式 null 清空
    lib.update_book(
        &uuid,
        &BookPatch {
            author: Some(None),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    assert!(lib.get_book(&uuid).await.unwrap().unwrap().author.is_none());
}

#[tokio::test]
async fn absent_field_preserves_value() {
    let (lib, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    lib.update_book(
        &uuid,
        &BookPatch {
            author: Some(Some("Keep".into())),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    lib.update_book(
        &uuid,
        &BookPatch {
            title: Some("New".into()),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    assert_eq!(book.title, "New");
    assert_eq!(book.author.as_deref(), Some("Keep"));
}

/// TS 侧 readerSettings 可为 undefined（删除全部书籍特定设置）。
#[tokio::test]
async fn reader_settings_can_be_cleared_to_null() {
    let (lib, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    lib.update_book(
        &uuid,
        &BookPatch {
            reader_settings: Some(Some(json!({"fontSize": 18}))),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    lib.update_book(
        &uuid,
        &BookPatch {
            reader_settings: Some(None),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    assert!(book.reader_settings.is_null());
}

/// JSON 补丁反序列化：缺省 vs null vs 值。
#[test]
fn patch_deserializes_three_states() {
    let absent: BookPatch = serde_json::from_value(json!({})).unwrap();
    assert!(absent.author.is_none());

    let null: BookPatch = serde_json::from_value(json!({ "author": null })).unwrap();
    assert_eq!(null.author, Some(None));

    let value: BookPatch = serde_json::from_value(json!({ "author": "X" })).unwrap();
    assert_eq!(value.author, Some(Some("X".into())));
}
/// 批注补丁同样支持显式 null 清空 selected_text/color。
#[tokio::test]
async fn comment_patch_explicit_null_clears() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let pool = open_books_pool(path.to_str().unwrap()).await.unwrap();
    let lib = Library::new(pool.clone());
    let anns = cozy_core::Annotations::new(pool);

    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    let locator = cozy_core::Locator::EpubCfi {
        cfi: "epubcfi(/6/4)".into(),
        quote: None,
    };
    anns.add(
        book.id,
        &cozy_core::NewComment {
            uuid: Some("a1"),
            comment_type: "highlight",
            locator: &locator,
            selected_text: Some("text"),
            content: "",
            color: Some("#ffeb3b"),
        },
    )
    .await
    .unwrap();

    anns.update(
        book.id,
        "a1",
        &cozy_core::CommentPatch {
            selected_text: Some(None),
            color: Some(None),
            ..Default::default()
        },
    )
    .await
    .unwrap();

    let c = anns.get_by_uuid(book.id, "a1").await.unwrap().unwrap();
    assert!(c.selected_text.is_none());
    assert!(c.color.is_none());
    assert_eq!(c.comment_type, "highlight");
}
