//! cozy-server：axum 宿主，暴露 cozy-core 领域端口为 HTTP API。
//! 与桌面 Tauri 宿主共用同一份核心实现；服务端永不接触渲染。

pub mod api;
pub mod auth;
pub mod config;
pub mod events;
pub mod files;

use api::AppState;
use axum::routing::{get, post, put};
use axum::Router;
use config::Config;
use sqlx::SqlitePool;

/// 构建路由（不含监听）。测试可直接用 tower::ServiceExt::oneshot 驱动。
pub fn build_router(state: AppState, web_root: Option<std::path::PathBuf>) -> Router {
    let api_routes = Router::new()
        .route("/books", get(api::list_books).post(api::import_book))
        .route("/books/by-path", get(api::get_book_by_path))
        .route(
            "/books/{uuid}",
            get(api::get_book)
                .patch(api::update_book)
                .delete(api::remove_book),
        )
        .route(
            "/books/{uuid}/progress",
            get(api::get_progress).post(api::commit_progress),
        )
        .route(
            "/books/{uuid}/annotations",
            get(api::annotation_snapshot).post(api::add_annotation),
        )
        .route(
            "/books/{uuid}/annotations/{ann_uuid}",
            put(api::update_annotation).delete(api::delete_annotation),
        )
        .route("/books/{uuid}/sections", post(api::index_section))
        .route(
            "/books/{uuid}/file",
            get(files::download).put(files::upload),
        )
        .route("/search", get(api::search_library))
        .route("/events", get(events::events_ws))
        .route("/sync", get(api::sync_pull))
        .route("/tasks", get(api::task_snapshot).post(api::submit_task))
        .route("/tasks/pending", get(api::pending_tasks))
        .route("/books/{uuid}/devices", get(api::device_locators))
        .route_layer(axum::middleware::from_fn_with_state(
            state.clone(),
            auth::require_token,
        ));

    // 未知 API 路径必须 404 JSON，不能被 SPA 回退吞成 200 HTML
    // （否则客户端把 HTML 当 JSON 解析）。
    let api_routes = api_routes.fallback(api_unknown);
    let mut router = Router::new().nest("/api", api_routes).with_state(state);

    // 一个二进制 = API + web UI（静态 SPA 托管）。
    // SPA 客户端路由（如 /reader）无对应文件，必须回退 index.html，
    // 否则深链接与刷新返回 404。
    if let Some(root) = web_root {
        let index = root.join("index.html");
        router = router.fallback_service(
            tower_http::services::ServeDir::new(root)
                .fallback(tower_http::services::ServeFile::new(index)),
        );
    }

    router
}

async fn api_unknown() -> impl axum::response::IntoResponse {
    (
        axum::http::StatusCode::NOT_FOUND,
        axum::Json(serde_json::json!({ "error": "unknown API endpoint" })),
    )
}

/// 打开数据库并构建应用状态。
pub async fn init_state(config: &Config) -> Result<AppState, String> {
    if let Some(parent) = config.db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建数据目录失败: {e}"))?;
    }
    std::fs::create_dir_all(&config.storage_root).map_err(|e| format!("创建书目录失败: {e}"))?;

    let pool: SqlitePool =
        cozy_core::open_books_pool(config.db_path.to_str().ok_or("数据库路径非 UTF-8")?)
            .await
            .map_err(|e| format!("打开数据库失败: {e}"))?;

    Ok(AppState {
        pool,
        storage_root: config.storage_root.clone(),
        auth_token: config.auth_token.clone(),
        events: events::EventBus::default(),
    })
}
