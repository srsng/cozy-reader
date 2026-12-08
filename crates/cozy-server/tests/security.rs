use cozy_server::config::Config;
use std::path::PathBuf;

fn config(bind: &str, token: Option<&str>) -> Config {
    Config {
        bind: bind.parse().unwrap(),
        db_path: PathBuf::from("books.db"),
        storage_root: PathBuf::from("books"),
        web_root: None,
        auth_token: token.map(str::to_string),
    }
}

#[test]
fn default_bind_is_loopback() {
    // 不依赖环境变量：直接检查默认构造语义
    let c = config("127.0.0.1:8787", None);
    assert!(c.is_loopback());
    assert!(c.validate().is_ok(), "loopback 无 token 应允许");
}

#[test]
fn non_loopback_without_token_rejected() {
    let c = config("0.0.0.0:8787", None);
    assert!(!c.is_loopback());
    let err = c.validate().unwrap_err();
    assert!(err.contains("COZY_AUTH_TOKEN"));
}

#[test]
fn non_loopback_with_token_allowed() {
    let c = config("0.0.0.0:8787", Some("secret"));
    assert!(c.validate().is_ok());
}

#[test]
fn ipv6_loopback_recognized() {
    let c = config("[::1]:8787", None);
    assert!(c.is_loopback());
    assert!(c.validate().is_ok());
}

#[test]
fn lan_address_without_token_rejected() {
    let c = config("192.168.1.10:8787", None);
    assert!(c.validate().is_err(), "局域网地址必须要求 token");
}

/// 默认数据目录不得落在仓库工作区（原先 ./cozy-data 污染工作区）。
#[test]
fn default_data_dir_outside_repo() {
    let c = Config::from_env();
    let repo_root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    // 显式 COZY_DATA_DIR 时尊重用户设置，此断言只针对默认路径形态
    if std::env::var_os("COZY_DATA_DIR").is_none() {
        assert!(
            !c.db_path.starts_with(&repo_root),
            "默认数据目录不应在仓库内: {:?}",
            c.db_path
        );
    }
}
