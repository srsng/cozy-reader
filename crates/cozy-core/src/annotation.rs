use crate::identity::{new_uuid, LOCAL_OWNER};
use crate::locator::Locator;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use ts_rs::TS;

/// 批注记录（camelCase 序列化，与 TS Comment 类型对齐）。
#[derive(Debug, Clone, Serialize, Deserialize, TS, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct Comment {
    #[ts(type = "number")]
    pub id: i64,
    pub uuid: String,
    pub external_id: Option<String>,
    #[ts(type = "number")]
    pub book_id: i64,
    pub owner_id: String,
    pub content: String,
    #[ts(type = "import('@cozy-reader/database').CommentType")]
    pub comment_type: String,
    #[ts(type = "Record<string, unknown> | null")]
    #[sqlx(try_from = "crate::json::Json<Option<serde_json::Value>>")]
    pub position_info: Option<serde_json::Value>,
    pub selected_text: Option<String>,
    pub color: Option<String>,
    #[ts(type = "string[] | null")]
    #[sqlx(try_from = "crate::json::Json<serde_json::Value>")]
    pub tags: serde_json::Value,
    #[ts(type = "boolean | null")]
    pub is_private: Option<bool>,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
    #[ts(type = "number | null")]
    pub deleted_at: Option<i64>,
}

/// 批注更新补丁（None 字段不更新）。
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct CommentPatch {
    #[ts(optional)]
    pub content: Option<String>,
    #[ts(optional)]
    pub comment_type: Option<String>,
    #[ts(optional)]
    pub locator: Option<Locator>,
    #[serde(deserialize_with = "crate::patch::double_option")]
    #[ts(optional, type = "string | null")]
    pub selected_text: Option<Option<String>>,
    #[serde(deserialize_with = "crate::patch::double_option")]
    #[ts(optional, type = "string | null")]
    pub color: Option<Option<String>>,
}

/// 新建批注入参。uuid 为 None 时由核心分配 v7。
#[derive(Debug, Clone)]
pub struct NewComment<'a> {
    pub uuid: Option<&'a str>,
    pub comment_type: &'a str,
    pub locator: &'a Locator,
    pub selected_text: Option<&'a str>,
    pub content: &'a str,
    pub color: Option<&'a str>,
}

/// 批注快照：seq + 全量列表（全量替换语义）。
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct AnnotationSnapshot {
    #[ts(type = "number")]
    pub seq: i64,
    pub annotations: Vec<Comment>,
}

#[derive(Debug, thiserror::Error)]
pub enum AnnotationError {
    #[error("annotation not found: {0}")]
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

/// AnnotationPort 的 Rust 实现：comments 表为唯一真相。
/// locator 以 { locator } 形状存 position_info；epub-cfi 只做不透明存储。
pub struct Annotations {
    pool: SqlitePool,
}

impl Annotations {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    /// 当前全量批注（不含墓碑）。
    pub async fn list(&self, book_id: i64) -> Result<Vec<Comment>, AnnotationError> {
        let rows = sqlx::query_as::<_, Comment>(
            "SELECT * FROM comments WHERE book_id = ? AND owner_id = ? AND deleted_at IS NULL
             ORDER BY created_at ASC",
        )
        .bind(book_id)
        .bind(LOCAL_OWNER)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    /// 快照：seq 取当前时间戳毫秒（单调），annotations 为全量列表。
    pub async fn snapshot(&self, book_id: i64) -> Result<AnnotationSnapshot, AnnotationError> {
        let annotations = self.list(book_id).await?;
        Ok(AnnotationSnapshot {
            seq: now_millis(),
            annotations,
        })
    }

    pub async fn add(
        &self,
        book_id: i64,
        input: &NewComment<'_>,
    ) -> Result<Comment, AnnotationError> {
        let uuid = input.uuid.map(str::to_string).unwrap_or_else(new_uuid);
        let position_info = serde_json::json!({ "locator": input.locator }).to_string();
        let now = now_secs();

        sqlx::query(
            "INSERT INTO comments (uuid, book_id, owner_id, content, comment_type, position_info,
             selected_text, color, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&uuid)
        .bind(book_id)
        .bind(LOCAL_OWNER)
        .bind(input.content)
        .bind(input.comment_type)
        .bind(position_info)
        .bind(input.selected_text)
        .bind(input.color)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await?;

        self.get_by_uuid(book_id, &uuid)
            .await?
            .ok_or(AnnotationError::NotFound(uuid))
    }

    pub async fn get_by_uuid(
        &self,
        book_id: i64,
        uuid: &str,
    ) -> Result<Option<Comment>, AnnotationError> {
        let row = sqlx::query_as::<_, Comment>(
            "SELECT * FROM comments WHERE book_id = ? AND uuid = ? AND owner_id = ?
             AND deleted_at IS NULL",
        )
        .bind(book_id)
        .bind(uuid)
        .bind(LOCAL_OWNER)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row)
    }

    pub async fn update(
        &self,
        book_id: i64,
        uuid: &str,
        patch: &CommentPatch,
    ) -> Result<Comment, AnnotationError> {
        let existing = self
            .get_by_uuid(book_id, uuid)
            .await?
            .ok_or_else(|| AnnotationError::NotFound(uuid.to_string()))?;

        let content = patch.content.clone().unwrap_or(existing.content);
        let comment_type = patch.comment_type.clone().unwrap_or(existing.comment_type);
        let selected_text = patch
            .selected_text
            .clone()
            .unwrap_or(existing.selected_text);
        let color = patch.color.clone().unwrap_or(existing.color);
        let position_info = match &patch.locator {
            Some(locator) => Some(serde_json::json!({ "locator": locator }).to_string()),
            None => existing.position_info.map(|v| v.to_string()),
        };

        sqlx::query(
            "UPDATE comments SET content=?, comment_type=?, position_info=?, selected_text=?,
             color=?, updated_at=? WHERE id=? AND owner_id=? AND deleted_at IS NULL",
        )
        .bind(content)
        .bind(comment_type)
        .bind(position_info)
        .bind(selected_text)
        .bind(color)
        .bind(now_secs())
        .bind(existing.id)
        .bind(LOCAL_OWNER)
        .execute(&self.pool)
        .await?;

        self.get_by_uuid(book_id, uuid)
            .await?
            .ok_or_else(|| AnnotationError::NotFound(uuid.to_string()))
    }

    /// 软删除（墓碑）。
    pub async fn delete(&self, book_id: i64, uuid: &str) -> Result<(), AnnotationError> {
        let result = sqlx::query(
            "UPDATE comments SET deleted_at=? WHERE book_id=? AND uuid=? AND owner_id=?
             AND deleted_at IS NULL",
        )
        .bind(now_secs())
        .bind(book_id)
        .bind(uuid)
        .bind(LOCAL_OWNER)
        .execute(&self.pool)
        .await?;
        if result.rows_affected() == 0 {
            return Err(AnnotationError::NotFound(uuid.to_string()));
        }
        Ok(())
    }
}

fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64
}
