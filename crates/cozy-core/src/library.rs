use crate::identity::{new_uuid, LOCAL_OWNER, UPLOAD_LOCAL};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use ts_rs::TS;

/// 书籍记录（camelCase 序列化，与 TS Book 类型对齐）。
#[derive(Debug, Clone, Serialize, Deserialize, TS, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct Book {
    #[ts(type = "number")]
    pub id: i64,
    pub uuid: String,
    pub path: String,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub cover: Option<String>,
    pub storage_type: String,
    pub owner_id: String,
    pub upload_policy: String,
    pub content_hash: Option<String>,
    #[ts(type = "number")]
    pub added_at: i64,
    #[ts(type = "number")]
    pub last_read_at: Option<i64>,
    #[ts(type = "Record<string, unknown>")]
    #[sqlx(try_from = "crate::json::Json<serde_json::Value>")]
    pub current_progress: serde_json::Value,
    #[ts(type = "Record<string, unknown>")]
    #[sqlx(try_from = "crate::json::Json<serde_json::Value>")]
    pub reader_settings: serde_json::Value,
    #[ts(type = "number")]
    pub total_characters: i64,
    #[ts(type = "number")]
    pub read_characters: i64,
    #[ts(type = "number")]
    pub reading_time: i64,
    #[ts(type = "number")]
    pub file_size: i64,
    pub status: String,
    #[ts(type = "string[]")]
    #[sqlx(try_from = "crate::json::Json<serde_json::Value>")]
    pub tags: serde_json::Value,
    pub rating: Option<f64>,
    pub notes: Option<String>,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
    #[ts(type = "number")]
    pub deleted_at: Option<i64>,
}

/// 书籍更新补丁（None 字段不更新）。
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct BookPatch {
    pub title: Option<String>,
    pub author: Option<String>,
    pub cover: Option<String>,
    pub status: Option<String>,
    pub rating: Option<f64>,
    pub notes: Option<String>,
    pub upload_policy: Option<String>,
    pub content_hash: Option<String>,
    #[ts(type = "number")]
    pub last_read_at: Option<i64>,
    pub current_progress: Option<serde_json::Value>,
    pub reader_settings: Option<serde_json::Value>,
    #[ts(type = "number")]
    pub read_characters: Option<i64>,
    #[ts(type = "number")]
    pub reading_time: Option<i64>,
    #[ts(type = "number")]
    pub file_size: Option<i64>,
}

#[derive(Debug, thiserror::Error)]
pub enum LibraryError {
    #[error("book not found: {0}")]
    NotFound(String),
    #[error("database error: {0}")]
    Db(#[from] sqlx::Error),
}

/// LibraryPort 的 Rust 实现：books 表 CRUD，owner 谓词贯穿。
pub struct Library {
    pool: SqlitePool,
}

impl Library {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn import_book(
        &self,
        path: &str,
        title: &str,
        format: &str,
    ) -> Result<String, LibraryError> {
        let uuid = new_uuid();
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;
        sqlx::query(
            "INSERT INTO books (uuid, path, title, format, storage_type, owner_id, upload_policy, added_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'filesystem', ?, ?, ?, ?, ?)",
        )
        .bind(&uuid)
        .bind(path)
        .bind(title)
        .bind(format)
        .bind(LOCAL_OWNER)
        .bind(UPLOAD_LOCAL)
        .bind(now)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(uuid)
    }

    pub async fn get_book(&self, uuid: &str) -> Result<Option<Book>, LibraryError> {
        let book = sqlx::query_as::<_, Book>(
            "SELECT * FROM books WHERE uuid = ? AND owner_id = ? AND deleted_at IS NULL",
        )
        .bind(uuid)
        .bind(LOCAL_OWNER)
        .fetch_optional(&self.pool)
        .await?;
        Ok(book)
    }

    pub async fn get_book_by_path(&self, path: &str) -> Result<Option<Book>, LibraryError> {
        let book = sqlx::query_as::<_, Book>(
            "SELECT * FROM books WHERE path = ? AND owner_id = ? AND deleted_at IS NULL",
        )
        .bind(path)
        .bind(LOCAL_OWNER)
        .fetch_optional(&self.pool)
        .await?;
        Ok(book)
    }

    pub async fn list_books(&self) -> Result<Vec<Book>, LibraryError> {
        let books = sqlx::query_as::<_, Book>(
            "SELECT * FROM books WHERE owner_id = ? AND deleted_at IS NULL ORDER BY added_at DESC",
        )
        .bind(LOCAL_OWNER)
        .fetch_all(&self.pool)
        .await?;
        Ok(books)
    }

    pub async fn update_book(&self, uuid: &str, patch: &BookPatch) -> Result<(), LibraryError> {
        let book = self
            .get_book(uuid)
            .await?
            .ok_or_else(|| LibraryError::NotFound(uuid.to_string()))?;

        let title = patch.title.clone().unwrap_or(book.title);
        let author = patch.author.clone().or(book.author);
        let cover = patch.cover.clone().or(book.cover);
        let status = patch.status.clone().unwrap_or(book.status);
        let rating = patch.rating.or(book.rating);
        let notes = patch.notes.clone().or(book.notes);
        let upload_policy = patch.upload_policy.clone().unwrap_or(book.upload_policy);
        let content_hash = patch.content_hash.clone().or(book.content_hash);
        let last_read_at = patch.last_read_at.or(book.last_read_at);
        let current_progress = patch
            .current_progress
            .clone()
            .unwrap_or(book.current_progress);
        let reader_settings = patch
            .reader_settings
            .clone()
            .unwrap_or(book.reader_settings);
        let read_characters = patch.read_characters.unwrap_or(book.read_characters);
        let reading_time = patch.reading_time.unwrap_or(book.reading_time);
        let file_size = patch.file_size.unwrap_or(book.file_size);
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;

        sqlx::query(
            "UPDATE books SET title=?, author=?, cover=?, status=?, rating=?, notes=?,
             upload_policy=?, content_hash=?, last_read_at=?, current_progress=?, reader_settings=?,
             read_characters=?, reading_time=?, file_size=?, updated_at=?
             WHERE uuid=? AND owner_id=? AND deleted_at IS NULL",
        )
        .bind(title)
        .bind(author)
        .bind(cover)
        .bind(status)
        .bind(rating)
        .bind(notes)
        .bind(upload_policy)
        .bind(content_hash)
        .bind(last_read_at)
        .bind(current_progress.to_string())
        .bind(reader_settings.to_string())
        .bind(read_characters)
        .bind(reading_time)
        .bind(file_size)
        .bind(now)
        .bind(uuid)
        .bind(LOCAL_OWNER)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn remove_book(&self, uuid: &str) -> Result<(), LibraryError> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;
        let result = sqlx::query(
            "UPDATE books SET deleted_at=? WHERE uuid=? AND owner_id=? AND deleted_at IS NULL",
        )
        .bind(now)
        .bind(uuid)
        .bind(LOCAL_OWNER)
        .execute(&self.pool)
        .await?;
        if result.rows_affected() == 0 {
            return Err(LibraryError::NotFound(uuid.to_string()));
        }
        Ok(())
    }
}
