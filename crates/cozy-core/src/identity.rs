use uuid::Uuid;

/// 单用户阶段的 owner 哨兵值；多用户时 'local' 行一次性映射到安装级 owner。
pub const LOCAL_OWNER: &str = "local";

/// 生成稳定身份（uuid v7，时间有序）。
pub fn new_uuid() -> String {
    Uuid::now_v7().to_string()
}

/// 上传策略：local 仅本地不同步；cloud 上传副本参与同步，本地仍权威。
pub const UPLOAD_LOCAL: &str = "local";
pub const UPLOAD_CLOUD: &str = "cloud";
