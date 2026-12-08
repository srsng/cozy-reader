use std::process::Command;

/// 核心宿主无关不变量：cozy-core 依赖树不得出现 tauri / axum。
/// 桌面 Tauri 与服务端 axum 各自做传输桥接，核心只提供领域实现。
#[test]
fn core_dependency_tree_has_no_host_frameworks() {
    let manifest_dir = env!("CARGO_MANIFEST_DIR");
    let output = Command::new(env!("CARGO"))
        .args(["tree", "-p", "cozy-core", "--prefix", "none", "--no-dedupe"])
        .current_dir(manifest_dir)
        .output()
        .expect("cargo tree 执行失败");
    assert!(output.status.success(), "cargo tree 失败");

    let tree = String::from_utf8_lossy(&output.stdout);
    for forbidden in ["tauri", "axum", "webkit", "gtk"] {
        let hit = tree
            .lines()
            .any(|line| line.split_whitespace().next() == Some(forbidden));
        assert!(
            !hit,
            "cozy-core 依赖树出现宿主框架 {forbidden}，违反宿主无关不变量"
        );
    }
}
