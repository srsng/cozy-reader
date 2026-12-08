//! cozy-core：宿主无关领域核心。
//! 桌面 Tauri 与服务端 axum 共用同一份实现；不依赖 tauri/axum。

pub mod annotation;
pub mod identity;
pub mod json;
pub mod library;
pub mod locator;
/// 由 build.rs 经 cozy-database-codegen 从 Drizzle SQL 生成，请勿手动修改。
pub mod migrations;
pub mod patch;
pub mod progress;
pub mod search;
pub mod storage;
pub mod sync;
pub mod tasks;

pub use annotation::{
    AnnotationError, AnnotationSnapshot, Annotations, Comment, CommentPatch, NewComment,
};
pub use identity::{new_uuid, LOCAL_OWNER, UPLOAD_CLOUD, UPLOAD_LOCAL};
pub use library::{Book, BookPatch, Library, LibraryError};
pub use locator::{Locator, TextQuote};
pub use progress::{Progress, ProgressError, ProgressState};
pub use search::{Search, SearchError, SearchHit};
pub use storage::open_books_pool;
pub use sync::{NewSyncOp, Sync, SyncError, SyncOp};
pub use tasks::{Task, TaskError, TaskSnapshot, Tasks};
