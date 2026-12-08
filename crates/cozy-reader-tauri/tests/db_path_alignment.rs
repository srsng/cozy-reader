/// 核心与 plugin-sql 必须指向同一个 SQLite 文件，否则核心另建空库、
/// 用户既有书籍全部不可见。plugin-sql 用 app_config_dir
/// （tauri-plugin-sql wrapper.rs DbPool::connect），此处固化该约定。
#[test]
fn core_uses_app_config_dir_like_plugin_sql() {
    let source = include_str!("../src/utils/core.rs");
    assert!(
        source.contains(".app_config_dir()"),
        "核心必须用 app_config_dir 与 plugin-sql 对齐"
    );
    assert!(
        !source.contains(".app_data_dir()"),
        "app_data_dir 与 plugin-sql 不同目录，会导致数据分裂"
    );
    assert!(
        source.contains("books.db"),
        "核心数据库文件名必须与 cozy-database 定义的 books.db 一致"
    );
}
