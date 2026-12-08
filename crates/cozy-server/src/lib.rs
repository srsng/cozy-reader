//! cozy-server：axum 宿主，暴露 cozy-core 领域端口为 HTTP API。
//! 与桌面 Tauri 宿主共用同一份核心实现；服务端永不接触渲染。

pub mod api;
pub mod auth;
pub mod config;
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
        .route_layer(axum::middleware::from_fn_with_state(
            state.clone(),
            auth::require_token,
        ));

    let mut router = Router::new().nest("/api", api_routes).with_state(state);

    // 一个二进制 = API + web UI（静态 SPA 托管）
    if let Some(root) = web_root {
        router = router.fallback_service(tower_http::services::ServeDir::new(root));
    }

    router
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
    })
}
