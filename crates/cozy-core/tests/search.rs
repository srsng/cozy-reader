use cozy_core::{open_books_pool, Library, Search};

async fn setup() -> (Library, Search, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let pool = open_books_pool(path.to_str().unwrap()).await.unwrap();
    (Library::new(pool.clone()), Search::new(pool), dir)
}

#[test]
fn tokenize_cjk_per_char_and_words() {
    assert_eq!(
        cozy_core::search::tokenize("图书馆里的幽灵公主"),
        vec!["图", "书", "馆", "里", "的", "幽", "灵", "公", "主"]
    );
    assert_eq!(
        cozy_core::search::tokenize("Hello World"),
        vec!["hello", "world"]
    );
    assert_eq!(
        cozy_core::search::tokenize("EPUB 阅读器 v2"),
        vec!["epub", "阅", "读", "器", "v2"]
    );
    assert!(cozy_core::search::tokenize("   ").is_empty());
}

#[tokio::test]
async fn index_and_search_cjk_two_char_query() {
    let (lib, search, _dir) = setup().await;
    let uuid = lib
        .import_book("/a.epub", "幽灵公主", "epub")
        .await
        .unwrap();
    search
        .index_section(&uuid, 0, Some("第一章"), "图书馆里的幽灵公主")
        .await
        .unwrap();

    // 二字中文查询（unicode61/trigram 均无法直接命中）
    let hits = search.search_library("图书", 10).await.unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].book_id, uuid);
    assert_eq!(hits[0].book_title, "幽灵公主");
    assert_eq!(hits[0].section_index, 0);
    assert_eq!(hits[0].section_label.as_deref(), Some("第一章"));
}

#[tokio::test]
async fn search_english_word() {
    let (lib, search, _dir) = setup().await;
    let uuid = lib.import_book("/b.epub", "Alice", "epub").await.unwrap();
    search
        .index_section(&uuid, 0, None, "Alice was beginning to get very tired")
        .await
        .unwrap();
    let hits = search.search_library("beginning", 10).await.unwrap();
    assert_eq!(hits.len(), 1);
}

#[tokio::test]
async fn search_across_books() {
    let (lib, search, _dir) = setup().await;
    let u1 = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let u2 = lib.import_book("/b.epub", "B", "epub").await.unwrap();
    search
        .index_section(&u1, 0, None, "共同的关键词出现在这里")
        .await
        .unwrap();
    search
        .index_section(&u2, 0, None, "另一本书也提到关键词")
        .await
        .unwrap();
    let hits = search.search_library("关键", 10).await.unwrap();
    assert_eq!(hits.len(), 2);
}

#[tokio::test]
async fn reindex_replaces_section() {
    let (lib, search, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    search
        .index_section(&uuid, 0, None, "旧内容关键词")
        .await
        .unwrap();
    search
        .index_section(&uuid, 0, None, "新内容完全不同")
        .await
        .unwrap();
    assert_eq!(search.search_library("旧内容", 10).await.unwrap().len(), 0);
    assert_eq!(search.search_library("完全", 10).await.unwrap().len(), 1);
}

#[tokio::test]
async fn remove_book_drops_index() {
    let (lib, search, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    search
        .index_section(&uuid, 0, None, "关键词内容")
        .await
        .unwrap();
    search.remove_book(&uuid).await.unwrap();
    assert_eq!(search.search_library("关键", 10).await.unwrap().len(), 0);
}

#[tokio::test]
async fn soft_deleted_book_excluded_from_hits() {
    let (lib, search, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    search
        .index_section(&uuid, 0, None, "关键词内容")
        .await
        .unwrap();
    lib.remove_book(&uuid).await.unwrap();
    assert_eq!(search.search_library("关键", 10).await.unwrap().len(), 0);
}

#[tokio::test]
async fn empty_query_returns_no_hits() {
    let (lib, search, _dir) = setup().await;
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    search.index_section(&uuid, 0, None, "内容").await.unwrap();
    assert!(search.search_library("   ", 10).await.unwrap().is_empty());
}

#[tokio::test]
async fn limit_respected() {
    let (lib, search, _dir) = setup().await;
    for i in 0..5 {
        let uuid = lib
            .import_book(&format!("/{i}.epub"), "A", "epub")
            .await
            .unwrap();
        search
            .index_section(&uuid, 0, None, "关键词内容")
            .await
            .unwrap();
    }
    assert_eq!(search.search_library("关键", 2).await.unwrap().len(), 2);
}

#[tokio::test]
async fn ensure_index_idempotent() {
    let (_lib, search, _dir) = setup().await;
    search.ensure_index().await.unwrap();
    search.ensure_index().await.unwrap();
}
