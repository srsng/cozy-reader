use cozy_core::{open_books_pool, Library, TaskError, Tasks};

async fn setup() -> (Tasks, Library, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let pool = open_books_pool(dir.path().join("books.db").to_str().unwrap())
        .await
        .unwrap();
    (Tasks::new(pool.clone()), Library::new(pool), dir)
}

#[tokio::test]
async fn submit_creates_queued_task() {
    let (tasks, _lib, _dir) = setup().await;
    let id = tasks.submit("import", Some("book-1")).await.unwrap();
    let task = tasks.get(&id).await.unwrap().unwrap();
    assert_eq!(task.kind, "import");
    assert_eq!(task.state, "queued");
    assert_eq!(task.book_id.as_deref(), Some("book-1"));
    assert_eq!(task.owner_id, "local");
    assert!(task.error.is_none());
}

#[tokio::test]
async fn lifecycle_queued_running_done() {
    let (tasks, _lib, _dir) = setup().await;
    let id = tasks.submit("index", None).await.unwrap();

    let running = tasks.mark_running(&id).await.unwrap();
    assert_eq!(running.state, "running");

    let halfway = tasks.mark_progress(&id, 0.5).await.unwrap();
    assert_eq!(halfway.progress, Some(0.5));
    assert_eq!(halfway.state, "running");

    let done = tasks.mark_done(&id).await.unwrap();
    assert_eq!(done.state, "done");
    assert_eq!(done.progress, Some(1.0));
}

#[tokio::test]
async fn failure_records_reason_not_silent() {
    let (tasks, _lib, _dir) = setup().await;
    let id = tasks.submit("index", None).await.unwrap();
    let failed = tasks
        .mark_failed(&id, "parse error at section 3")
        .await
        .unwrap();
    assert_eq!(failed.state, "failed");
    assert_eq!(failed.error.as_deref(), Some("parse error at section 3"));
}

#[tokio::test]
async fn pending_returns_unfinished_for_restart_recovery() {
    let (tasks, _lib, _dir) = setup().await;
    let queued = tasks.submit("import", None).await.unwrap();
    let running = tasks.submit("index", None).await.unwrap();
    tasks.mark_running(&running).await.unwrap();
    let done = tasks.submit("tts", None).await.unwrap();
    tasks.mark_done(&done).await.unwrap();
    let failed = tasks.submit("index", None).await.unwrap();
    tasks.mark_failed(&failed, "boom").await.unwrap();

    let pending = tasks.pending().await.unwrap();
    let ids: Vec<&str> = pending.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids.len(), 2);
    assert!(ids.contains(&queued.as_str()));
    assert!(ids.contains(&running.as_str()));
}

#[tokio::test]
async fn snapshot_is_full_list() {
    let (tasks, _lib, _dir) = setup().await;
    tasks.submit("import", None).await.unwrap();
    tasks.submit("index", None).await.unwrap();
    let snap = tasks.snapshot().await.unwrap();
    assert_eq!(snap.tasks.len(), 2);
}

#[tokio::test]
async fn tasks_persist_across_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("books.db");
    let p = path.to_str().unwrap();
    let id = {
        let pool = open_books_pool(p).await.unwrap();
        let tasks = Tasks::new(pool.clone());
        let id = tasks.submit("index", Some("b1")).await.unwrap();
        tasks.mark_running(&id).await.unwrap();
        pool.close().await;
        id
    };
    // 重开：未完成任务仍可恢复
    let pool = open_books_pool(p).await.unwrap();
    let tasks = Tasks::new(pool);
    let pending = tasks.pending().await.unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].id, id);
    assert_eq!(pending[0].state, "running");
}

#[tokio::test]
async fn unknown_task_errors() {
    let (tasks, _lib, _dir) = setup().await;
    assert!(tasks.get("nope").await.unwrap().is_none());
    let err = tasks.mark_running("nope").await.unwrap_err();
    assert!(matches!(err, TaskError::NotFound(_)));
}

#[tokio::test]
async fn state_check_rejects_invalid_via_direct_sql() {
    let dir = tempfile::tempdir().unwrap();
    let pool = open_books_pool(dir.path().join("books.db").to_str().unwrap())
        .await
        .unwrap();
    let result = sqlx::query(
        "INSERT INTO tasks (id, owner_id, kind, state, created_at, updated_at)
         VALUES ('t1', 'local', 'index', 'bogus', 1, 1)",
    )
    .execute(&pool)
    .await;
    assert!(result.is_err(), "state CHECK 应拒绝非法值");
}
