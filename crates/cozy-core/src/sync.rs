use crate::identity::LOCAL_OWNER;
use crate::locator::Locator;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use ts_rs::TS;

/// 同步操作：字段级 LWW，不整本覆盖。
#[derive(Debug, Clone, Serialize, Deserialize, TS, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct SyncOp {
    #[ts(type = "number")]
    pub seq: i64,
    pub owner_id: String,
    pub device: String,
    /// book | annotation | progress | settings
    pub aggregate: String,
    pub aggregate_id: String,
    pub op: String,
    #[ts(type = "Record<string, unknown> | null")]
    #[sqlx(try_from = "crate::json::Json<Option<serde_json::Value>>")]
    pub payload: Option<serde_json::Value>,
    /// 毫秒时间戳，LWW 比较用
    #[ts(type = "number")]
    pub ts: i64,
}

/// 待追加的操作（seq 由数据库自增分配）。
#[derive(Debug, Clone)]
pub struct NewSyncOp<'a> {
    pub device: &'a str,
    pub aggregate: &'a str,
    pub aggregate_id: &'a str,
    pub op: &'a str,
    pub payload: Option<&'a serde_json::Value>,
    pub ts: i64,
}

#[derive(Debug, thiserror::Error)]
pub enum SyncError {
    #[error("book not found: {0}")]
    NotFound(String),
    #[error("database error: {0}")]
    Db(#[from] sqlx::Error),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

pub(crate) fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64
}

/// 同步日志与每设备进度。
/// per-device lastLocator 与 global furthestLocator 分离，不互相覆盖。
pub struct Sync {
    pool: SqlitePool,
}

impl Sync {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    /// 追加操作，返回分配的 seq。
    pub async fn append(&self, op: &NewSyncOp<'_>) -> Result<i64, SyncError> {
        Ok(Self::append_in(&mut *self.pool.acquire().await?, op).await?)
    }

    pub(crate) async fn append_in(
        conn: &mut sqlx::SqliteConnection,
        op: &NewSyncOp<'_>,
    ) -> Result<i64, sqlx::Error> {
        let payload = op.payload.map(|v| v.to_string());
        let result = sqlx::query(
            "INSERT INTO sync_ops (owner_id, device, aggregate, aggregate_id, op, payload, ts)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(LOCAL_OWNER)
        .bind(op.device)
        .bind(op.aggregate)
        .bind(op.aggregate_id)
        .bind(op.op)
        .bind(payload)
        .bind(op.ts)
        .execute(&mut *conn)
        .await?;
        Ok(result.last_insert_rowid())
    }

    /// 拉取 seq > since 的操作（增量同步）。
    pub async fn ops_since(&self, since: i64, limit: i64) -> Result<Vec<SyncOp>, SyncError> {
        let rows = sqlx::query_as::<_, SyncOp>(
            "SELECT * FROM sync_ops WHERE owner_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?",
        )
        .bind(LOCAL_OWNER)
        .bind(since)
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn latest_seq(&self) -> Result<i64, SyncError> {
        let row: (Option<i64>,) =
            sqlx::query_as("SELECT MAX(seq) FROM sync_ops WHERE owner_id = ?")
                .bind(LOCAL_OWNER)
                .fetch_one(&self.pool)
                .await?;
        Ok(row.0.unwrap_or(0))
    }

    /// 记录某设备读到哪（per-device lastLocator）。
    pub async fn set_device_locator(
        &self,
        book_uuid: &str,
        device: &str,
        locator: &Locator,
    ) -> Result<(), SyncError> {
        let book_id = self.book_row_id(book_uuid).await?;
        let mut tx = self.pool.begin().await?;
        Self::replace_device_locator(
            &mut tx,
            book_id,
            device,
            &serde_json::to_string(locator)?,
            now_millis(),
        )
        .await?;
        tx.commit().await?;
        Ok(())
    }

    pub(crate) async fn replace_device_locator(
        conn: &mut sqlx::SqliteConnection,
        book_id: i64,
        device: &str,
        json: &str,
        now: i64,
    ) -> Result<(), sqlx::Error> {
        // 同 (book, device) 只保留一条：先删后插（表无复合主键，避免引入重建迁移）
        sqlx::query(
            "DELETE FROM device_progress WHERE book_id = ? AND device = ? AND owner_id = ?",
        )
        .bind(book_id)
        .bind(device)
        .bind(LOCAL_OWNER)
        .execute(&mut *conn)
        .await?;
        sqlx::query(
            "INSERT INTO device_progress (owner_id, book_id, device, locator, updated_at)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(LOCAL_OWNER)
        .bind(book_id)
        .bind(device)
        .bind(json)
        .bind(now)
        .execute(&mut *conn)
        .await?;
        Ok(())
    }

    pub async fn device_locator(
        &self,
        book_uuid: &str,
        device: &str,
    ) -> Result<Option<Locator>, SyncError> {
        let book_id = self.book_row_id(book_uuid).await?;
        let row: Option<(Option<String>,)> = sqlx::query_as(
            "SELECT locator FROM device_progress
             WHERE book_id = ? AND device = ? AND owner_id = ?",
        )
        .bind(book_id)
        .bind(device)
        .bind(LOCAL_OWNER)
        .fetch_optional(&self.pool)
        .await?;
        match row.and_then(|r| r.0) {
            Some(json) => Ok(Some(serde_json::from_str(&json)?)),
            None => Ok(None),
        }
    }

    /// 全书最远进度：取所有设备中 updated_at 最新之外的"最远"语义由调用方定义；
    /// 此处返回各设备位置供 UI 展示，不互相覆盖。
    pub async fn all_device_locators(
        &self,
        book_uuid: &str,
    ) -> Result<Vec<(String, Locator)>, SyncError> {
        let book_id = self.book_row_id(book_uuid).await?;
        let rows: Vec<(String, Option<String>)> = sqlx::query_as(
            "SELECT device, locator FROM device_progress
             WHERE book_id = ? AND owner_id = ? ORDER BY updated_at DESC",
        )
        .bind(book_id)
        .bind(LOCAL_OWNER)
        .fetch_all(&self.pool)
        .await?;
        let mut out = Vec::new();
        for (device, json) in rows {
            if let Some(json) = json {
                out.push((device, serde_json::from_str(&json)?));
            }
        }
        Ok(out)
    }

    async fn book_row_id(&self, book_uuid: &str) -> Result<i64, SyncError> {
        let row: Option<(i64,)> = sqlx::query_as(
            "SELECT id FROM books WHERE uuid = ? AND owner_id = ? AND deleted_at IS NULL",
        )
        .bind(book_uuid)
        .bind(LOCAL_OWNER)
        .fetch_optional(&self.pool)
        .await?;
        row.map(|r| r.0)
            .ok_or_else(|| SyncError::NotFound(book_uuid.to_string()))
    }
}
