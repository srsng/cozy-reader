use cozy_core::{open_books_pool, Library};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use std::str::FromStr;

/// 桌面过渡期约束：核心 sqlx 池与 plugin-sql 池同写一个 SQLite 文件。
/// WAL + busy_timeout 下两个独立连接池应能并发读写而不丢数据/报锁错。
#[tokio::test]
async fn two_independent_pools_write_same_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let p = path.to_str().unwrap();

    // 池 A：核心（建库 + 迁移）
    let core_pool = open_books_pool(p).await.unwrap();
    let lib = Library::new(core_pool.clone());

    // 池 B：模拟 plugin-sql 的独立连接（WAL + busy_timeout）
    let other = SqlitePoolOptions::new()
        .max_connections(2)
        .connect_with(
            SqliteConnectOptions::from_str(p)
                .unwrap()
                .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
                .busy_timeout(std::time::Duration::from_secs(5))
                .foreign_keys(true),
        )
        .await
        .unwrap();

    // 交替写入：核心写书，另一池写批注
    let uuid = lib.import_book("/a.epub", "A", "epub").await.unwrap();
    let book = lib.get_book(&uuid).await.unwrap().unwrap();

    sqlx::query(
        "INSERT INTO comments (uuid, book_id, owner_id, content, comment_type)
         VALUES ('c-ext', ?, 'local', 'from other pool', 'note')",
    )
    .bind(book.id)
    .execute(&other)
    .await
    .unwrap();

    let uuid2 = lib.import_book("/b.epub", "B", "epub").await.unwrap();

    // 双方都能看到对方的写入
    let count_other: (i64,) = sqlx::query_as("SELECT count(*) FROM books")
        .fetch_one(&other)
        .await
        .unwrap();
    assert_eq!(count_other.0, 2);

    let anns = cozy_core::Annotations::new(core_pool.clone());
    let snap = anns.snapshot(book.id).await.unwrap();
    assert_eq!(snap.annotations.len(), 1);
    assert_eq!(snap.annotations[0].uuid, "c-ext");

    assert!(lib.get_book(&uuid2).await.unwrap().is_some());
}

/// 核心池需要 busy_timeout，否则与 plugin-sql 并发时易报 database is locked。
#[tokio::test]
async fn core_pool_has_busy_timeout() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let pool = open_books_pool(path.to_str().unwrap()).await.unwrap();
    let row: (i64,) = sqlx::query_as("PRAGMA busy_timeout")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(
        row.0 > 0,
        "核心池未设置 busy_timeout，与 plugin-sql 并发会锁冲突"
    );
}
