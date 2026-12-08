use cozy_database_codegen::{generate_core_migrations, setup_rerun_if_changed};
use std::env;
use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let project_root = manifest_dir.parent().unwrap().parent().unwrap();

    setup_rerun_if_changed(project_root);

    if let Err(e) = generate_core_migrations(project_root) {
        eprintln!("错误: 生成 cozy-core 迁移模块失败: {}", e);
        std::process::exit(1);
    }
}
