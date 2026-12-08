use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use cozy_core::{
    AnnotationSnapshot, Annotations, Book, BookPatch, Comment, CommentPatch, Library, Locator,
    NewComment, Progress, ProgressState, Search, SearchHit,
};
use serde::Deserialize;
use sqlx::SqlitePool;

#[derive(Clone)]
pub struct AppState {
    pub pool: SqlitePool,
    pub storage_root: std::path::PathBuf,
    pub auth_token: Option<String>,
    pub events: crate::events::EventBus,
}

/// 错误统一为 JSON { error }，与 TS 侧 detailed result 语义对齐。
pub struct ApiError(pub String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": self.0 })),
        )
            .into_response()
    }
}

impl<E: std::fmt::Display> From<E> for ApiError {
    fn from(e: E) -> Self {
        ApiError(e.to_string())
    }
}

type ApiResult<T> = Result<Json<T>, ApiError>;

/// 批注变更后广播全量列表（全量替换语义）。
async fn broadcast_annotations(state: &AppState, book_uuid: &str, book_id: i64) {
    if let Ok(snap) = Annotations::new(state.pool.clone()).snapshot(book_id).await {
        state
            .events
            .publish(crate::events::EventInput::AnnotationsChanged {
                book_id: book_uuid.to_string(),
                annotations: snap.annotations,
            });
    }
}

// ===== Library =====

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRequest {
    pub path: String,
    pub title: String,
    pub format: String,
}

pub async fn import_book(
    State(state): State<AppState>,
    Json(req): Json<ImportRequest>,
) -> ApiResult<String> {
    let lib = Library::new(state.pool.clone());
    let uuid = lib.import_book(&req.path, &req.title, &req.format).await?;
    state
        .events
        .publish(crate::events::EventInput::BookImported {
            book_id: uuid.clone(),
        });
    Ok(Json(uuid))
}

pub async fn list_books(State(state): State<AppState>) -> ApiResult<Vec<Book>> {
    Ok(Json(Library::new(state.pool).list_books().await?))
}

pub async fn get_book(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
) -> ApiResult<Option<Book>> {
    Ok(Json(Library::new(state.pool).get_book(&uuid).await?))
}

#[derive(Deserialize)]
pub struct PathQuery {
    pub path: String,
}

pub async fn get_book_by_path(
    State(state): State<AppState>,
    Query(q): Query<PathQuery>,
) -> ApiResult<Option<Book>> {
    Ok(Json(
        Library::new(state.pool).get_book_by_path(&q.path).await?,
    ))
}

pub async fn update_book(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
    Json(patch): Json<BookPatch>,
) -> Result<StatusCode, ApiError> {
    Library::new(state.pool).update_book(&uuid, &patch).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_book(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
) -> Result<StatusCode, ApiError> {
    Library::new(state.pool.clone()).remove_book(&uuid).await?;
    state
        .events
        .publish(crate::events::EventInput::BookRemoved { book_id: uuid });
    Ok(StatusCode::NO_CONTENT)
}

// ===== Progress =====

pub async fn get_progress(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
) -> ApiResult<ProgressState> {
    Ok(Json(Progress::new(state.pool).get(&uuid).await?))
}

#[derive(Deserialize)]
pub struct CommitProgressRequest {
    pub locator: Locator,
    pub device: String,
}

pub async fn commit_progress(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
    Json(req): Json<CommitProgressRequest>,
) -> Result<StatusCode, ApiError> {
    Progress::new(state.pool.clone())
        .commit(&uuid, &req.locator, &req.device)
        .await?;
    state
        .events
        .publish(crate::events::EventInput::ProgressChanged {
            book_id: uuid,
            locator: req.locator,
        });
    Ok(StatusCode::NO_CONTENT)
}

// ===== Annotations =====

async fn book_row_id(pool: &SqlitePool, uuid: &str) -> Result<i64, ApiError> {
    Library::new(pool.clone())
        .get_book(uuid)
        .await?
        .map(|b| b.id)
        .ok_or_else(|| ApiError(format!("Book not found: {uuid}")))
}

pub async fn annotation_snapshot(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
) -> ApiResult<AnnotationSnapshot> {
    let book_id = book_row_id(&state.pool, &uuid).await?;
    Ok(Json(Annotations::new(state.pool).snapshot(book_id).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddAnnotationRequest {
    pub uuid: Option<String>,
    pub comment_type: String,
    pub locator: Locator,
    pub selected_text: Option<String>,
    pub content: Option<String>,
    pub color: Option<String>,
}

pub async fn add_annotation(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
    Json(req): Json<AddAnnotationRequest>,
) -> ApiResult<Comment> {
    let book_id = book_row_id(&state.pool, &uuid).await?;
    let comment = Annotations::new(state.pool.clone())
        .add(
            book_id,
            &NewComment {
                uuid: req.uuid.as_deref(),
                comment_type: &req.comment_type,
                locator: &req.locator,
                selected_text: req.selected_text.as_deref(),
                content: req.content.as_deref().unwrap_or(""),
                color: req.color.as_deref(),
            },
        )
        .await?;
    broadcast_annotations(&state, &uuid, book_id).await;
    Ok(Json(comment))
}

pub async fn update_annotation(
    State(state): State<AppState>,
    Path((uuid, ann_uuid)): Path<(String, String)>,
    Json(patch): Json<CommentPatch>,
) -> ApiResult<Comment> {
    let book_id = book_row_id(&state.pool, &uuid).await?;
    let comment = Annotations::new(state.pool.clone())
        .update(book_id, &ann_uuid, &patch)
        .await?;
    broadcast_annotations(&state, &uuid, book_id).await;
    Ok(Json(comment))
}

pub async fn delete_annotation(
    State(state): State<AppState>,
    Path((uuid, ann_uuid)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    let book_id = book_row_id(&state.pool, &uuid).await?;
    Annotations::new(state.pool.clone())
        .delete(book_id, &ann_uuid)
        .await?;
    broadcast_annotations(&state, &uuid, book_id).await;
    Ok(StatusCode::NO_CONTENT)
}

// ===== Search =====

#[derive(Deserialize)]
pub struct SearchQueryParams {
    pub query: String,
    pub limit: Option<i64>,
}

pub async fn search_library(
    State(state): State<AppState>,
    Query(q): Query<SearchQueryParams>,
) -> ApiResult<Vec<SearchHit>> {
    Ok(Json(
        Search::new(state.pool)
            .search_library(&q.query, q.limit.unwrap_or(20))
            .await?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexSectionRequest {
    pub section_index: i64,
    pub section_label: Option<String>,
    pub text: String,
}

pub async fn index_section(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
    Json(req): Json<IndexSectionRequest>,
) -> Result<StatusCode, ApiError> {
    Search::new(state.pool)
        .index_section(
            &uuid,
            req.section_index,
            req.section_label.as_deref(),
            &req.text,
        )
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
