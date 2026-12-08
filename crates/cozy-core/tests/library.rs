use cozy_core::{open_books_pool, Library, Locator, TextQuote};
use serde_json::json;

async fn setup() -> (Library, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let pool = open_books_pool(path.to_str().unwrap()).await.unwrap();
    (Library::new(pool), dir)
}

#[tokio::test]
async fn import_and_get_book() {
    let (lib, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    assert_eq!(book.path, "/a.epub");
    assert_eq!(book.title, "A");
    assert_eq!(book.owner_id, "local");
    assert_eq!(book.upload_policy, "local");
}

#[tokio::test]
async fn get_book_by_path() {
    let (lib, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book_by_path("/a.epub").await.unwrap().unwrap();
    assert_eq!(book.uuid, uuid);
    assert!(lib
        .get_book_by_path("/missing.epub")
        .await
        .unwrap()
        .is_none());
}

#[tokio::test]
async fn list_excludes_soft_deleted() {
    let (lib, _dir) = setup().await;
    let u1 = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let _u2 = lib.import_book("/b.epub", "B", "epub").await.unwrap();
    lib.remove_book(&u1).await.unwrap();
    let books = lib.list_books().await.unwrap();
    assert_eq!(books.len(), 1);
    assert_eq!(books[0].path, "/b.epub");
    assert!(lib.get_book(&u1).await.unwrap().is_none());
}

#[tokio::test]
async fn remove_missing_book_errors() {
    let (lib, _dir) = setup().await;
    let err = lib.remove_book("missing").await.unwrap_err();
    assert!(matches!(err, cozy_core::LibraryError::NotFound(_)));
}

#[tokio::test]
async fn update_book_patch() {
    let (lib, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let patch = cozy_core::BookPatch {
        title: Some("New".into()),
        upload_policy: Some("cloud".into()),
        ..Default::default()
    };
    lib.update_book(&uuid, &patch).await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    assert_eq!(book.title, "New");
    assert_eq!(book.upload_policy, "cloud");
    assert_eq!(book.path, "/a.epub");
}

#[tokio::test]
async fn progress_locator_roundtrip() {
    let (lib, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let locator = Locator::EpubCfi {
        cfi: "epubcfi(/6/4!/2)".into(),
        quote: Some(TextQuote {
            exact: "hello".into(),
            prefix: Some("before".into()),
            suffix: None,
        }),
    };
    let progress = json!({ "locator": locator });
    let patch = cozy_core::BookPatch {
        current_progress: Some(Some(progress.clone())),
        ..Default::default()
    };
    lib.update_book(&uuid, &patch).await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();
    let stored: serde_json::Value =
        serde_json::from_str(&book.current_progress.to_string()).unwrap();
    assert_eq!(stored["locator"]["kind"], "epub-cfi");
    assert_eq!(stored["locator"]["cfi"], "epubcfi(/6/4!/2)");
    assert_eq!(stored["locator"]["quote"]["exact"], "hello");
}

#[tokio::test]
async fn migrations_idempotent_on_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let p = path.to_str().unwrap();
    {
        let pool = open_books_pool(p).await.unwrap();
        let lib = Library::new(pool.clone());
        lib.import_book("/a.epub", "A", "epub").await.unwrap();
        pool.close().await;
    }
    // 重开：迁移已应用，不应重复执行或报错
    let pool = open_books_pool(p).await.unwrap();
    let lib = Library::new(pool);
    let books = lib.list_books().await.unwrap();
    assert_eq!(books.len(), 1);
}
