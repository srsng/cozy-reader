use serde::de::DeserializeOwned;
use sqlx::sqlite::SqliteValueRef;
use sqlx::{Decode, Sqlite, Type};

/// JSON 列解码：与 TS 侧 deserializeJSON 语义对齐——
/// NULL / 空串 / 非法 JSON 一律回退默认值，而非报错。
/// 数据库中可能存在外部写入的空 position_info 等历史数据。
pub struct Json<T>(pub T);

impl<T: DeserializeOwned + Default> Json<T> {
    pub fn into_inner(self) -> T {
        self.0
    }
}

impl<'r, T: DeserializeOwned + Default> Decode<'r, Sqlite> for Json<T> {
    fn decode(value: SqliteValueRef<'r>) -> Result<Self, sqlx::error::BoxDynError> {
        let raw: Option<&str> = Decode::<Sqlite>::decode(value)?;
        let parsed = raw
            .filter(|s| !s.is_empty())
            .and_then(|s| serde_json::from_str::<T>(s).ok())
            .unwrap_or_default();
        Ok(Json(parsed))
    }
}

impl<T> Type<Sqlite> for Json<T> {
    fn type_info() -> sqlx::sqlite::SqliteTypeInfo {
        <str as Type<Sqlite>>::type_info()
    }
    fn compatible(ty: &sqlx::sqlite::SqliteTypeInfo) -> bool {
        <str as Type<Sqlite>>::compatible(ty)
    }
}
impl From<Json<serde_json::Value>> for serde_json::Value {
    fn from(v: Json<serde_json::Value>) -> Self {
        v.0
    }
}

impl From<Json<Option<serde_json::Value>>> for Option<serde_json::Value> {
    fn from(v: Json<Option<serde_json::Value>>) -> Self {
        v.0
    }
}
