use crate::identity::{new_uuid, LOCAL_OWNER};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use ts_rs::TS;

/// 任务记录：状态即事件，失败可见（不静默吞错），重启可恢复。
#[derive(Debug, Clone, Serialize, Deserialize, TS, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct Task {
    pub id: String,
    pub owner_id: String,
    /// import | index | tts
    pub kind: String,
    /// queued | running | done | failed
    pub state: String,
    pub book_id: Option<String>,
    pub error: Option<String>,
    #[ts(type = "number | null")]
    pub progress: Option<f64>,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// 任务快照：全量列表（全量替换语义）。
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct TaskSnapshot {
    pub tasks: Vec<Task>,
}

#[derive(Debug, thiserror::Error)]
pub enum TaskError {
    #[error("task not found: {0}")]
    NotFound(String),
    #[error("database error: {0}")]
    Db(#[from] sqlx::Error),
}

fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64
}

/// TaskPort 的 Rust 实现：导入/索引/TTS 队列，状态落 SQLite。
pub struct Tasks {
    pool: SqlitePool,
}

impl Tasks {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    /// 提交任务（queued）。
    pub async fn submit(&self, kind: &str, book_id: Option<&str>) -> Result<String, TaskError> {
        let id = new_uuid();
        let now = now_millis();
        sqlx::query(
            "INSERT INTO tasks (id, owner_id, kind, state, book_id, created_at, updated_at)
             VALUES (?, ?, ?, 'queued', ?, ?, ?)",
        )
        .bind(&id)
        .bind(LOCAL_OWNER)
        .bind(kind)
        .bind(book_id)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(id)
    }

    pub async fn snapshot(&self) -> Result<TaskSnapshot, TaskError> {
        let tasks = sqlx::query_as::<_, Task>(
            "SELECT * FROM tasks WHERE owner_id = ? ORDER BY created_at DESC",
        )
        .bind(LOCAL_OWNER)
        .fetch_all(&self.pool)
        .await?;
        Ok(TaskSnapshot { tasks })
    }

    pub async fn get(&self, id: &str) -> Result<Option<Task>, TaskError> {
        let task = sqlx::query_as::<_, Task>("SELECT * FROM tasks WHERE id = ? AND owner_id = ?")
            .bind(id)
            .bind(LOCAL_OWNER)
            .fetch_optional(&self.pool)
            .await?;
        Ok(task)
    }

    /// 未完成的任务（重启恢复用）。
    pub async fn pending(&self) -> Result<Vec<Task>, TaskError> {
        let tasks = sqlx::query_as::<_, Task>(
            "SELECT * FROM tasks WHERE owner_id = ? AND state IN ('queued', 'running')
             ORDER BY created_at ASC",
        )
        .bind(LOCAL_OWNER)
        .fetch_all(&self.pool)
        .await?;
        Ok(tasks)
    }

    async fn set_state(
        &self,
        id: &str,
        state: &str,
        error: Option<&str>,
        progress: Option<f64>,
    ) -> Result<Task, TaskError> {
        let result = sqlx::query(
            "UPDATE tasks SET state = ?, error = ?, progress = ?, updated_at = ?
             WHERE id = ? AND owner_id = ?",
        )
        .bind(state)
        .bind(error)
        .bind(progress)
        .bind(now_millis())
        .bind(id)
        .bind(LOCAL_OWNER)
        .execute(&self.pool)
        .await?;
        if result.rows_affected() == 0 {
            return Err(TaskError::NotFound(id.to_string()));
        }
        self.get(id)
            .await?
            .ok_or_else(|| TaskError::NotFound(id.to_string()))
    }

    pub async fn mark_running(&self, id: &str) -> Result<Task, TaskError> {
        self.set_state(id, "running", None, None).await
    }

    pub async fn mark_progress(&self, id: &str, progress: f64) -> Result<Task, TaskError> {
        self.set_state(id, "running", None, Some(progress)).await
    }

    pub async fn mark_done(&self, id: &str) -> Result<Task, TaskError> {
        self.set_state(id, "done", None, Some(1.0)).await
    }

    /// 失败必须带原因（detailed result，不静默）。
    pub async fn mark_failed(&self, id: &str, error: &str) -> Result<Task, TaskError> {
        self.set_state(id, "failed", Some(error), None).await
    }
}
