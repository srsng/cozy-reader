use sqlx::migrate::Migrator;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::SqlitePool;
use std::borrow::Cow;
use std::str::FromStr;

/// 打开（或创建）books 数据库连接池并应用迁移。
/// 迁移由 build.rs 经 codegen 从 Drizzle SQL 生成（唯一真相），不手写。
/// 宿主无关：桌面 Tauri 与服务端 axum 共用。
pub async fn open_books_pool(path: &str) -> Result<SqlitePool, sqlx::Error> {
    let options = SqliteConnectOptions::from_str(path)?
        .create_if_missing(true)
        .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
        // 桌面过渡期与 plugin-sql 池同写一个文件，显式 busy_timeout 避免锁冲突
        .busy_timeout(std::time::Duration::from_secs(5))
        .foreign_keys(true);
    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;

    let migrator = Migrator {
        migrations: Cow::Owned(crate::migrations::books::books_migrations()),
        ..Migrator::DEFAULT
    };
    migrator.run(&pool).await?;

    Ok(pool)
}
