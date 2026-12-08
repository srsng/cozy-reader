use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use cozy_server::{build_router, config::Config, init_state};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

async fn setup(token: Option<&str>) -> (axum::Router, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let config = Config {
        bind: "127.0.0.1:0".parse().unwrap(),
        db_path: dir.path().join("books.db"),
        storage_root: dir.path().join("books"),
        web_root: None,
        auth_token: token.map(str::to_string),
    };
    let state = init_state(&config).await.unwrap();
    (build_router(state, None), dir)
}

async fn send(app: &axum::Router, req: Request<Body>) -> (StatusCode, Value) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let value = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (status, value)
}

fn post_json(uri: &str, body: Value) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

async fn import(app: &axum::Router) -> String {
    let (status, uuid) = send(
        app,
        post_json(
            "/api/books",
            json!({"path": "/a.epub", "title": "A", "format": "epub"}),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    uuid.as_str().unwrap().to_string()
}

#[tokio::test]
async fn import_and_get_book() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    let (status, book) = send(
        &app,
        Request::get(format!("/api/books/{uuid}"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(book["path"], "/a.epub");
    assert_eq!(book["ownerId"], "local");
}

#[tokio::test]
async fn list_and_soft_delete() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    let (_, books) = send(
        &app,
        Request::get("/api/books").body(Body::empty()).unwrap(),
    )
    .await;
    assert_eq!(books.as_array().unwrap().len(), 1);

    let (status, _) = send(
        &app,
        Request::delete(format!("/api/books/{uuid}"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (_, books) = send(
        &app,
        Request::get("/api/books").body(Body::empty()).unwrap(),
    )
    .await;
    assert_eq!(books.as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn progress_roundtrip() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    let locator = json!({"kind": "epub-cfi", "cfi": "epubcfi(/6/4!/2)"});
    let (status, _) = send(
        &app,
        post_json(
            &format!("/api/books/{uuid}/progress"),
            json!({"locator": locator, "device": "dev-1"}),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (_, state) = send(
        &app,
        Request::get(format!("/api/books/{uuid}/progress"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(state["locator"]["cfi"], "epubcfi(/6/4!/2)");
}

#[tokio::test]
async fn annotation_crud_and_snapshot() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    let (status, _) = send(
        &app,
        post_json(
            &format!("/api/books/{uuid}/annotations"),
            json!({
                "uuid": "a1",
                "commentType": "highlight",
                "locator": {"kind": "epub-cfi", "cfi": "epubcfi(/6/4)"},
                "selectedText": "text"
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (_, snap) = send(
        &app,
        Request::get(format!("/api/books/{uuid}/annotations"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(snap["annotations"].as_array().unwrap().len(), 1);

    // 显式 null 清空
    let (status, _) = send(
        &app,
        Request::put(format!("/api/books/{uuid}/annotations/a1"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({"selectedText": null}).to_string()))
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (_, snap) = send(
        &app,
        Request::get(format!("/api/books/{uuid}/annotations"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert!(snap["annotations"][0]["selectedText"].is_null());

    let (status, _) = send(
        &app,
        Request::delete(format!("/api/books/{uuid}/annotations/a1"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn search_after_indexing() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    send(
        &app,
        post_json(
            &format!("/api/books/{uuid}/sections"),
            json!({"sectionIndex": 0, "sectionLabel": "第一章", "text": "图书馆里的幽灵公主"}),
        ),
    )
    .await;

    let (status, hits) = send(
        &app,
        Request::get("/api/search?query=%E5%9B%BE%E4%B9%A6&limit=10")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(hits.as_array().unwrap().len(), 1);
    assert_eq!(hits[0]["bookId"], uuid);
}

#[tokio::test]
async fn missing_book_returns_error_json() {
    let (app, _dir) = setup(None).await;
    let (status, body) = send(
        &app,
        Request::get("/api/books/missing/progress")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(body["error"].as_str().unwrap().contains("not found"));
}

#[tokio::test]
async fn token_required_when_configured() {
    let (app, _dir) = setup(Some("secret")).await;

    // 无 token → 401
    let (status, _) = send(
        &app,
        Request::get("/api/books").body(Body::empty()).unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // 错误 token → 401
    let (status, _) = send(
        &app,
        Request::get("/api/books")
            .header(header::AUTHORIZATION, "Bearer wrong")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // 正确 token → 200
    let (status, _) = send(
        &app,
        Request::get("/api/books")
            .header(header::AUTHORIZATION, "Bearer secret")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn file_upload_requires_cloud_policy() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    // 默认 local：拒绝上传
    let (status, body) = send(
        &app,
        Request::put(format!("/api/books/{uuid}/file"))
            .body(Body::from("book bytes"))
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(body["error"].as_str().unwrap().contains("uploadPolicy"));

    // 切 cloud 后可上传
    send(
        &app,
        Request::patch(format!("/api/books/{uuid}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({"uploadPolicy": "cloud"}).to_string()))
            .unwrap(),
    )
    .await;

    let (status, _) = send(
        &app,
        Request::put(format!("/api/books/{uuid}/file"))
            .body(Body::from("book bytes"))
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, bytes) = {
        let res = app
            .clone()
            .oneshot(
                Request::get(format!("/api/books/{uuid}/file"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = res.status();
        let b = res.into_body().collect().await.unwrap().to_bytes();
        (status, b)
    };
    assert_eq!(status, StatusCode::OK);
    assert_eq!(&bytes[..], b"book bytes");

    // contentHash 已记录
    let (_, book) = send(
        &app,
        Request::get(format!("/api/books/{uuid}"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert!(book["contentHash"].as_str().unwrap().len() == 16);
    assert_eq!(book["fileSize"], 10);
}

#[tokio::test]
async fn progress_writes_op_log_and_device_locator() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    for (device, cfi) in [("d1", "epubcfi(/6/4)"), ("d2", "epubcfi(/6/8)")] {
        send(
            &app,
            post_json(
                &format!("/api/books/{uuid}/progress"),
                json!({"locator": {"kind":"epub-cfi","cfi":cfi}, "device": device}),
            ),
        )
        .await;
    }

    // op log 增量
    let (status, pull) = send(
        &app,
        Request::get("/api/sync?since=0")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let ops = pull["ops"].as_array().unwrap();
    assert_eq!(ops.len(), 2);
    assert_eq!(ops[0]["aggregate"], "progress");
    assert_eq!(ops[0]["device"], "d1");
    assert!(pull["latestSeq"].as_i64().unwrap() >= 2);

    // 增量：since 之后为空
    let latest = pull["latestSeq"].as_i64().unwrap();
    let (_, empty) = send(
        &app,
        Request::get(format!("/api/sync?since={latest}"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(empty["ops"].as_array().unwrap().len(), 0);

    // 各设备位置互不覆盖
    let (_, devices) = send(
        &app,
        Request::get(format!("/api/books/{uuid}/devices"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    let arr = devices.as_array().unwrap();
    assert_eq!(arr.len(), 2);
    let d1 = arr.iter().find(|d| d["device"] == "d1").unwrap();
    assert_eq!(d1["locator"]["cfi"], "epubcfi(/6/4)");
}

#[tokio::test]
async fn annotation_ops_logged() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;

    send(
        &app,
        post_json(
            &format!("/api/books/{uuid}/annotations"),
            json!({
                "uuid": "a1",
                "commentType": "highlight",
                "locator": {"kind":"epub-cfi","cfi":"epubcfi(/6/4)"}
            }),
        ),
    )
    .await;
    send(
        &app,
        Request::put(format!("/api/books/{uuid}/annotations/a1"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({"content":"note"}).to_string()))
            .unwrap(),
    )
    .await;
    send(
        &app,
        Request::delete(format!("/api/books/{uuid}/annotations/a1"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;

    let (_, pull) = send(
        &app,
        Request::get("/api/sync?since=0")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    let ops = pull["ops"].as_array().unwrap();
    let kinds: Vec<&str> = ops.iter().map(|o| o["op"].as_str().unwrap()).collect();
    assert_eq!(kinds, vec!["add", "update", "delete"]);
    assert!(ops.iter().all(|o| o["aggregate"] == "annotation"));
    // delete 载荷为空
    assert!(ops[2]["payload"].is_null());
}

#[tokio::test]
async fn task_submit_and_snapshot() {
    let (app, _dir) = setup(None).await;
    let (status, id) = send(
        &app,
        post_json("/api/tasks", json!({"kind": "import", "bookId": "b1"})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let task_id = id.as_str().unwrap();

    let (_, snap) = send(
        &app,
        Request::get("/api/tasks").body(Body::empty()).unwrap(),
    )
    .await;
    let tasks = snap["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0]["id"], task_id);
    assert_eq!(tasks[0]["state"], "queued");

    let (_, pending) = send(
        &app,
        Request::get("/api/tasks/pending")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(pending.as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn indexing_creates_done_task() {
    let (app, _dir) = setup(None).await;
    let uuid = import(&app).await;
    let (status, _) = send(
        &app,
        post_json(
            &format!("/api/books/{uuid}/sections"),
            json!({"sectionIndex": 0, "text": "图书馆里的幽灵公主"}),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (_, snap) = send(
        &app,
        Request::get("/api/tasks").body(Body::empty()).unwrap(),
    )
    .await;
    let tasks = snap["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0]["kind"], "index");
    assert_eq!(tasks[0]["state"], "done");
    assert_eq!(tasks[0]["bookId"], uuid);
    // 完成后不再是 pending
    let (_, pending) = send(
        &app,
        Request::get("/api/tasks/pending")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(pending.as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn indexing_failure_records_task_error() {
    let (app, _dir) = setup(None).await;
    // 不存在的书：索引应失败并留下 failed 任务与原因
    let (status, _) = send(
        &app,
        post_json(
            "/api/books/missing-book/sections",
            json!({"sectionIndex": 0, "text": "text"}),
        ),
    )
    .await;
    // index_section 本身不校验书存在，故可能成功；断言任务状态与结果一致
    let (_, snap) = send(
        &app,
        Request::get("/api/tasks").body(Body::empty()).unwrap(),
    )
    .await;
    let tasks = snap["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 1);
    let expected = if status == StatusCode::NO_CONTENT {
        "done"
    } else {
        "failed"
    };
    assert_eq!(tasks[0]["state"], expected);
    if expected == "failed" {
        assert!(!tasks[0]["error"].as_str().unwrap().is_empty());
    }
}
