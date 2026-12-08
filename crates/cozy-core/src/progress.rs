use crate::identity::LOCAL_OWNER;
use crate::locator::Locator;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use ts_rs::TS;

/// 进度状态：locator 为真相，progress 保留派生展示值。
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct ProgressState {
    pub locator: Option<Locator>,
    #[ts(type = "Record<string, unknown>")]
    pub progress: serde_json::Value,
    #[ts(type = "number | null")]
    pub last_read_at: Option<i64>,
}

#[derive(Debug, thiserror::Error)]
pub enum ProgressError {
    #[error("book not found: {0}")]
    NotFound(String),
    #[error("database error: {0}")]
    Db(#[from] sqlx::Error),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64
}

/// ProgressPort 的 Rust 实现：唯一真相 books.current_progress。
/// 核心对 epub-cfi 不透明存储，不解析路径、不接触 DOM。
pub struct Progress {
    pool: SqlitePool,
}

impl Progress {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn get(&self, book_uuid: &str) -> Result<ProgressState, ProgressError> {
        let row: Option<(String, Option<i64>)> = sqlx::query_as(
            "SELECT current_progress, last_read_at FROM books
             WHERE uuid = ? AND owner_id = ? AND deleted_at IS NULL",
        )
        .bind(book_uuid)
        .bind(LOCAL_OWNER)
        .fetch_optional(&self.pool)
        .await?;

        let (raw, last_read_at) =
            row.ok_or_else(|| ProgressError::NotFound(book_uuid.to_string()))?;
        let progress: serde_json::Value = serde_json::from_str(&raw)?;
        let locator = progress
            .get("locator")
            .cloned()
            .map(serde_json::from_value)
            .transpose()?;

        Ok(ProgressState {
            locator,
            progress,
            last_read_at,
        })
    }

    /// 提交进度：合并 locator 到 current_progress，更新 last_read_at。
    /// device 参数为未来 per-device lastLocator 预留（阶段 3 同步用）。
    pub async fn commit(
        &self,
        book_uuid: &str,
        locator: &Locator,
        _device: &str,
    ) -> Result<(), ProgressError> {
        let state = self.get(book_uuid).await?;
        let mut progress = state.progress;
        if !progress.is_object() {
            progress = serde_json::json!({});
        }
        progress["locator"] = serde_json::to_value(locator)?;

        let result = sqlx::query(
            "UPDATE books SET current_progress=?, last_read_at=?, updated_at=?
             WHERE uuid=? AND owner_id=? AND deleted_at IS NULL",
        )
        .bind(progress.to_string())
        .bind(now_secs())
        .bind(now_secs())
        .bind(book_uuid)
        .bind(LOCAL_OWNER)
        .execute(&self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(ProgressError::NotFound(book_uuid.to_string()));
        }
        Ok(())
    }
}
