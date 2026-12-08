use axum::body::Body;
use axum::http::{Request, StatusCode};
use cozy_server::{build_router, config::Config, init_state};
use http_body_util::BodyExt;
use tower::ServiceExt;

async fn setup_with_web() -> (axum::Router, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let web_root = dir.path().join("web");
    std::fs::create_dir_all(&web_root).unwrap();
    std::fs::write(web_root.join("index.html"), "<html>SPA</html>").unwrap();
    std::fs::create_dir_all(web_root.join("_app")).unwrap();
    std::fs::write(web_root.join("_app/app.js"), "console.log(1)").unwrap();

    let config = Config {
        bind: "127.0.0.1:0".parse().unwrap(),
        db_path: dir.path().join("books.db"),
        storage_root: dir.path().join("books"),
        web_root: Some(web_root),
        auth_token: None,
    };
    let state = init_state(&config).await.unwrap();
    (build_router(state, config.web_root), dir)
}

async fn get(app: &axum::Router, uri: &str) -> (StatusCode, String) {
    let res = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, String::from_utf8_lossy(&bytes).to_string())
}

#[tokio::test]
async fn serves_index_at_root() {
    let (app, _dir) = setup_with_web().await;
    let (status, body) = get(&app, "/").await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.contains("SPA"));
}

#[tokio::test]
async fn serves_static_assets() {
    let (app, _dir) = setup_with_web().await;
    let (status, body) = get(&app, "/_app/app.js").await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.contains("console.log"));
}

/// SPA 客户端路由无对应文件，必须回退 index.html，
/// 否则深链接与刷新 404（实测 /reader 曾返回 404）。
#[tokio::test]
async fn client_routes_fall_back_to_index() {
    let (app, _dir) = setup_with_web().await;
    for uri in ["/reader", "/reader/some-uuid", "/settings/background"] {
        let (status, body) = get(&app, uri).await;
        assert_eq!(status, StatusCode::OK, "{uri} 应回退 index.html");
        assert!(body.contains("SPA"), "{uri} 应返回 SPA 入口");
    }
}

/// API 路由不被 SPA 回退吞掉：未知 API 仍应 404 而非返回 HTML。
#[tokio::test]
async fn unknown_api_not_swallowed_by_spa() {
    let (app, _dir) = setup_with_web().await;
    let (status, body) = get(&app, "/api/nonexistent").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(!body.contains("SPA"));
}
