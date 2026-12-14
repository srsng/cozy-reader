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

/// ProgressPort 的 Rust 实现：唯一真相 books.current_progress。
/// 核心对 epub-cfi 不透明存储，不解析路径、不接触 DOM。
pub struct Progress {
    pool: SqlitePool,
    log_sync: bool,
}

impl Progress {
    pub fn new(pool: SqlitePool) -> Self {
        Self {
            pool,
            log_sync: false,
        }
    }

    /// 服务端将设备位置和同步日志与书籍进度一并提交，本地库不对外发布操作。
    pub fn synced(pool: SqlitePool) -> Self {
        Self {
            pool,
            log_sync: true,
        }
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

    pub async fn commit(
        &self,
        book_uuid: &str,
        locator: &Locator,
        device: &str,
    ) -> Result<(), ProgressError> {
        self.commit_with_progress(book_uuid, locator, device, None)
            .await
    }

    pub async fn commit_with_progress(
        &self,
        book_uuid: &str,
        locator: &Locator,
        device: &str,
        snapshot: Option<serde_json::Value>,
    ) -> Result<(), ProgressError> {
        use crate::{NewSyncOp, Sync};
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let (id, raw): (i64, String) = sqlx::query_as(
            "SELECT id, current_progress FROM books
             WHERE uuid=? AND owner_id=? AND deleted_at IS NULL",
        )
        .bind(book_uuid)
        .bind(LOCAL_OWNER)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| ProgressError::NotFound(book_uuid.into()))?;
        let mut progress = match snapshot {
            Some(value) => value,
            None => serde_json::from_str(&raw)?,
        };
        if !progress.is_object() {
            progress = serde_json::json!({});
        }
        progress["locator"] = serde_json::to_value(locator)?;
        let now = crate::sync::now_millis();
        sqlx::query("UPDATE books SET current_progress=?, last_read_at=?, updated_at=? WHERE id=?")
            .bind(progress.to_string())
            .bind(now / 1000)
            .bind(now / 1000)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        Sync::replace_device_locator(&mut tx, id, device, &progress["locator"].to_string(), now)
            .await?;
        if self.log_sync {
            let payload = serde_json::json!({ "locator": locator });
            Sync::append_in(
                &mut tx,
                &NewSyncOp {
                    device,
                    aggregate: "progress",
                    aggregate_id: book_uuid,
                    op: "update",
                    payload: Some(&payload),
                    ts: now,
                },
            )
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }
}
