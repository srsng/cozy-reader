use serde::{Deserialize, Deserializer};

/// 补丁字段三态反序列化：
/// 字段缺省 → None（不改）；显式 null → Some(None)（清空）；值 → Some(Some(v))。
/// 配合 `#[serde(default)]` 使缺省字段不报错。
pub fn double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}
