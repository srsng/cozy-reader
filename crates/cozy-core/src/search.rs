use crate::identity::LOCAL_OWNER;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use ts_rs::TS;

/// 跨书搜索命中。locator 为章节级坐标（书内精确位置由客户端 foliate 处理）。
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct SearchHit {
    pub book_id: String,
    pub book_title: String,
    #[ts(type = "number")]
    pub section_index: i64,
    pub section_label: Option<String>,
    pub excerpt: String,
}

#[derive(Debug, thiserror::Error)]
pub enum SearchError {
    #[error("database error: {0}")]
    Db(#[from] sqlx::Error),
}

/// CJK 字符按字切分，其余按空白切词。
/// FTS5 unicode61 把整段中文视为单 token、trigram 需 ≥3 字符，
/// 都无法匹配二字词；应用层切分避免引入 native 分词依赖（guidance D5）。
fn is_cjk(c: char) -> bool {
    matches!(c as u32,
        0x4E00..=0x9FFF      // CJK 统一表意
        | 0x3400..=0x4DBF    // 扩展 A
        | 0x3040..=0x30FF    // 平假名/片假名
        | 0xAC00..=0xD7AF    // 韩文音节
    )
}

/// 索引/查询共用的切分：CJK 逐字，非 CJK 按词。
pub fn tokenize(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut word = String::new();
    for c in text.chars() {
        if is_cjk(c) {
            if !word.is_empty() {
                tokens.push(std::mem::take(&mut word).to_lowercase());
            }
            tokens.push(c.to_string());
        } else if c.is_alphanumeric() {
            word.push(c);
        } else if !word.is_empty() {
            tokens.push(std::mem::take(&mut word).to_lowercase());
        }
    }
    if !word.is_empty() {
        tokens.push(word.to_lowercase());
    }
    tokens
}

/// 查询词转 FTS5 MATCH 表达式：每 token 加引号，短语 AND 连接。
fn match_expression(query: &str) -> Option<String> {
    let tokens = tokenize(query);
    if tokens.is_empty() {
        return None;
    }
    Some(
        tokens
            .iter()
            .map(|t| format!("\"{}\"", t.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(" AND "),
    )
}

/// SearchPort 的 Rust 实现：FTS5 跨书索引。
/// 书内搜索不在此端口——留在 foliate（DOM range 高亮）。
pub struct Search {
    pool: SqlitePool,
}

impl Search {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    /// 建立 FTS5 虚表（幂等）。切分在应用层完成，故用 unicode61 即可。
    pub async fn ensure_index(&self) -> Result<(), SearchError> {
        sqlx::query(
            "CREATE VIRTUAL TABLE IF NOT EXISTS book_sections_fts USING fts5(
                book_uuid UNINDEXED, section_index UNINDEXED, section_label UNINDEXED, tokens
            )",
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// 索引一本书的一个章节（先删同章节旧行，再插入）。
    pub async fn index_section(
        &self,
        book_uuid: &str,
        section_index: i64,
        section_label: Option<&str>,
        text: &str,
    ) -> Result<(), SearchError> {
        self.ensure_index().await?;
        sqlx::query("DELETE FROM book_sections_fts WHERE book_uuid = ? AND section_index = ?")
            .bind(book_uuid)
            .bind(section_index)
            .execute(&self.pool)
            .await?;
        sqlx::query(
            "INSERT INTO book_sections_fts (book_uuid, section_index, section_label, tokens)
             VALUES (?, ?, ?, ?)",
        )
        .bind(book_uuid)
        .bind(section_index)
        .bind(section_label)
        .bind(tokenize(text).join(" "))
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn remove_book(&self, book_uuid: &str) -> Result<(), SearchError> {
        self.ensure_index().await?;
        sqlx::query("DELETE FROM book_sections_fts WHERE book_uuid = ?")
            .bind(book_uuid)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// 跨书搜索。snippet 由 FTS5 生成（基于切分后的 token 流）。
    pub async fn search_library(
        &self,
        query: &str,
        limit: i64,
    ) -> Result<Vec<SearchHit>, SearchError> {
        let Some(expr) = match_expression(query) else {
            return Ok(Vec::new());
        };
        self.ensure_index().await?;

        let rows: Vec<(String, i64, Option<String>, String, String)> = sqlx::query_as(
            "SELECT f.book_uuid, f.section_index, f.section_label,
                    snippet(book_sections_fts, 3, '[', ']', '…', 12), b.title
             FROM book_sections_fts f
             JOIN books b ON b.uuid = f.book_uuid
             WHERE book_sections_fts MATCH ? AND b.owner_id = ? AND b.deleted_at IS NULL
             ORDER BY rank LIMIT ?",
        )
        .bind(&expr)
        .bind(LOCAL_OWNER)
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(
                |(book_id, section_index, section_label, excerpt, book_title)| SearchHit {
                    book_id,
                    book_title,
                    section_index,
                    section_label,
                    excerpt,
                },
            )
            .collect())
    }
}
