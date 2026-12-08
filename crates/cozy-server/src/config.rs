use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;

/// 服务端配置。安全默认值：仅 loopback、必须显式 token。
#[derive(Debug, Clone)]
pub struct Config {
    pub bind: SocketAddr,
    /// 数据库文件路径（与桌面同一 schema，服务端持有共享书库副本）
    pub db_path: PathBuf,
    /// 书文件存储根目录（磁盘先行，D16）
    pub storage_root: PathBuf,
    /// 静态 SPA 目录（可选；一个二进制 = API + web UI）
    pub web_root: Option<PathBuf>,
    /// bearer token；None 表示未配置——非 loopback 时必须拒绝启动
    pub auth_token: Option<String>,
}

impl Config {
    /// 从环境变量读取，缺省用安全默认值。
    pub fn from_env() -> Self {
        let bind = std::env::var("COZY_BIND")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or_else(|| SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 8787));

        // 数据目录：默认放用户数据目录，不污染仓库工作区
        let data_dir = std::env::var("COZY_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| default_data_dir());

        Self {
            bind,
            db_path: data_dir.join("books.db"),
            storage_root: data_dir.join("books"),
            web_root: std::env::var("COZY_WEB_ROOT")
                .ok()
                .map(PathBuf::from)
                .or_else(discover_web_root),
            auth_token: std::env::var("COZY_AUTH_TOKEN")
                .ok()
                .filter(|s| !s.is_empty()),
        }
    }

    pub fn is_loopback(&self) -> bool {
        self.bind.ip().is_loopback()
    }

    /// 安全校验：非 loopback 监听必须配置 token。
    /// 绝不默认匿名局域网可发现（Rex 反面教材）。
    pub fn validate(&self) -> Result<(), String> {
        if !self.is_loopback() && self.auth_token.is_none() {
            return Err(
                "非 loopback 监听必须设置 COZY_AUTH_TOKEN；拒绝以匿名方式暴露到网络".to_string(),
            );
        }
        Ok(())
    }
}

/// 默认数据目录：与桌面同源的 OS 数据目录（Windows %APPDATA%，其余 XDG/HOME）。
/// 独立于桌面子目录，避免两个宿主写同一 SQLite 文件。
fn default_data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("XDG_DATA_HOME").map(PathBuf::from))
        .or_else(|| {
            std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share"))
        });
    match base {
        Some(base) => base.join("cozy-reader-server"),
        // 兜底：仍不落仓库工作区
        None => std::env::temp_dir().join("cozy-reader-server"),
    }
}

/// 自动发现前端构建产物，让 `cargo run -p cozy-server` 开箱即用
/// （原先不设 COZY_WEB_ROOT 就只暴露 API，访问 / 返回 404）。
fn discover_web_root() -> Option<PathBuf> {
    // 相对 crate 目录：crates/cozy-server -> 仓库根 -> apps/desktop/build
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let repo_root = manifest.parent()?.parent()?;
    let candidate = repo_root.join("apps").join("desktop").join("build");
    if candidate.join("index.html").is_file() {
        return Some(candidate);
    }
    // 也支持从当前工作目录运行
    let cwd_candidate = PathBuf::from("apps/desktop/build");
    if cwd_candidate.join("index.html").is_file() {
        return Some(cwd_candidate);
    }
    None
}
