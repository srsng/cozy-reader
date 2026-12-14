use cozy_core::{
    AnnotationSnapshot, Annotations, Book, BookPatch, Comment, CommentPatch, Library, Locator,
    NewComment, Progress, ProgressState, Search, SearchHit,
};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::OnceCell;

/// 核心连接池（进程内单例，与 plugin-sql 池并存于同一 SQLite 文件）。
static POOL: OnceCell<sqlx::SqlitePool> = OnceCell::const_new();
static DB_PATH: OnceLock<String> = OnceLock::new();

/// 记录数据库路径（setup 阶段从 app_config_dir 解析）。
pub fn set_db_path(path: String) {
    let _ = DB_PATH.set(path);
}

fn db_path() -> Result<&'static str, String> {
    DB_PATH
        .get()
        .map(String::as_str)
        .ok_or_else(|| "数据库路径未初始化".to_string())
}

async fn pool() -> Result<&'static sqlx::SqlitePool, String> {
    POOL.get_or_try_init(|| async {
        cozy_core::open_books_pool(db_path()?)
            .await
            .map_err(|e| format!("打开核心数据库失败: {e}"))
    })
    .await
}

/// 在应用 setup 时解析数据目录。
/// 必须与 plugin-sql 一致用 app_config_dir（见 tauri-plugin-sql wrapper.rs
/// DbPool::connect），否则核心会另建空库，用户既有书籍全部不可见。
pub fn resolve_db_path<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("获取应用配置目录失败: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建配置目录失败: {e}"))?;
    let path = dir.join("books.db");
    set_db_path(path.to_string_lossy().to_string());
    Ok(())
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ===== Library =====

#[tauri::command(rename_all = "snake_case")]
pub async fn core_import_book(
    path: String,
    title: String,
    format: String,
) -> Result<String, String> {
    let lib = Library::new(pool().await?.clone());
    lib.import_book(&path, &title, &format).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_get_book(uuid: String) -> Result<Option<Book>, String> {
    let lib = Library::new(pool().await?.clone());
    lib.get_book(&uuid).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_get_book_by_path(path: String) -> Result<Option<Book>, String> {
    let lib = Library::new(pool().await?.clone());
    lib.get_book_by_path(&path).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_list_books() -> Result<Vec<Book>, String> {
    let lib = Library::new(pool().await?.clone());
    lib.list_books().await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_update_book(uuid: String, patch: BookPatch) -> Result<(), String> {
    let lib = Library::new(pool().await?.clone());
    lib.update_book(&uuid, &patch).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_remove_book(uuid: String) -> Result<(), String> {
    let lib = Library::new(pool().await?.clone());
    lib.remove_book(&uuid).await.map_err(err)
}

// ===== Progress =====

#[tauri::command(rename_all = "snake_case")]
pub async fn core_get_progress(uuid: String) -> Result<ProgressState, String> {
    let p = Progress::new(pool().await?.clone());
    p.get(&uuid).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_commit_progress(
    progress: Option<serde_json::Value>,
    uuid: String,
    locator: Locator,
    device: String,
) -> Result<(), String> {
    let p = Progress::new(pool().await?.clone());
    p.commit_with_progress(&uuid, &locator, &device, progress)
        .await
        .map_err(err)
}

// ===== Annotations =====

#[tauri::command(rename_all = "snake_case")]
pub async fn core_annotation_snapshot(book_id: i64) -> Result<AnnotationSnapshot, String> {
    let a = Annotations::new(pool().await?.clone());
    a.snapshot(book_id).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_annotation_add(
    book_id: i64,
    uuid: Option<String>,
    comment_type: String,
    locator: Locator,
    selected_text: Option<String>,
    content: String,
    color: Option<String>,
) -> Result<Comment, String> {
    let a = Annotations::new(pool().await?.clone());
    a.add(
        book_id,
        &NewComment {
            uuid: uuid.as_deref(),
            comment_type: &comment_type,
            locator: &locator,
            selected_text: selected_text.as_deref(),
            content: &content,
            color: color.as_deref(),
        },
    )
    .await
    .map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_annotation_update(
    book_id: i64,
    uuid: String,
    patch: CommentPatch,
) -> Result<Comment, String> {
    let a = Annotations::new(pool().await?.clone());
    a.update(book_id, &uuid, &patch).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_annotation_delete(book_id: i64, uuid: String) -> Result<(), String> {
    let a = Annotations::new(pool().await?.clone());
    a.delete(book_id, &uuid).await.map_err(err)
}

// ===== Search =====

#[tauri::command(rename_all = "snake_case")]
pub async fn core_search_library(query: String, limit: i64) -> Result<Vec<SearchHit>, String> {
    let s = Search::new(pool().await?.clone());
    s.search_library(&query, limit).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_index_section(
    book_uuid: String,
    section_index: i64,
    section_label: Option<String>,
    text: String,
) -> Result<(), String> {
    let s = Search::new(pool().await?.clone());
    s.index_section(&book_uuid, section_index, section_label.as_deref(), &text)
        .await
        .map_err(err)
}

/// 核心是否可用（前端探测：不可用时回退 TS 本地适配器）。
#[tauri::command(rename_all = "snake_case")]
pub async fn core_available() -> bool {
    pool().await.is_ok()
}

// ===== Tasks =====

#[tauri::command(rename_all = "snake_case")]
pub async fn core_submit_task(kind: String, book_id: Option<String>) -> Result<String, String> {
    let tasks = cozy_core::Tasks::new(pool().await?.clone());
    tasks.submit(&kind, book_id.as_deref()).await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_task_snapshot() -> Result<cozy_core::TaskSnapshot, String> {
    let tasks = cozy_core::Tasks::new(pool().await?.clone());
    tasks.snapshot().await.map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn core_pending_tasks() -> Result<Vec<cozy_core::Task>, String> {
    let tasks = cozy_core::Tasks::new(pool().await?.clone());
    tasks.pending().await.map_err(err)
}
