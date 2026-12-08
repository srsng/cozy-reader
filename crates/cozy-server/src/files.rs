use crate::api::{ApiError, AppState};
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use cozy_core::{BookPatch, Library, LOCAL_OWNER};
use std::path::PathBuf;

/// 书文件路径：{storage_root}/{owner_id}/{book_uuid}
/// owner 段为多用户预留（D11），单用户阶段恒为 local。
fn book_file_path(root: &std::path::Path, book_uuid: &str) -> PathBuf {
    root.join(LOCAL_OWNER).join(book_uuid)
}

/// 整文件下载（无 Range，流式非需求）。
pub async fn download(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
) -> Result<Response, ApiError> {
    let book = Library::new(state.pool.clone())
        .get_book(&uuid)
        .await?
        .ok_or_else(|| ApiError(format!("Book not found: {uuid}")))?;

    let path = book_file_path(&state.storage_root, &uuid);
    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|_| ApiError(format!("Book file not uploaded: {uuid}")))?;

    let mime = match book.format.as_str() {
        "epub" => "application/epub+zip",
        "pdf" => "application/pdf",
        "cbz" => "application/vnd.comicbook+zip",
        _ => "application/octet-stream",
    };

    Ok((StatusCode::OK, [(header::CONTENT_TYPE, mime)], bytes).into_response())
}

/// 可选上传（D12：uploadPolicy=cloud 才上传；本地仍权威）。
/// 上传后记录 contentHash 用于去重/换路径重识别。
pub async fn upload(
    State(state): State<AppState>,
    Path(uuid): Path<String>,
    body: Bytes,
) -> Result<StatusCode, ApiError> {
    let lib = Library::new(state.pool.clone());
    let book = lib
        .get_book(&uuid)
        .await?
        .ok_or_else(|| ApiError(format!("Book not found: {uuid}")))?;

    if book.upload_policy != cozy_core::UPLOAD_CLOUD {
        return Err(ApiError(
            "book uploadPolicy is local; set it to cloud before uploading".to_string(),
        ));
    }

    let path = book_file_path(&state.storage_root, &uuid);
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| ApiError(format!("创建书目录失败: {e}")))?;
    }
    tokio::fs::write(&path, &body)
        .await
        .map_err(|e| ApiError(format!("写入书文件失败: {e}")))?;

    lib.update_book(
        &uuid,
        &BookPatch {
            content_hash: Some(Some(content_hash(&body))),
            file_size: Some(body.len() as i64),
            ..Default::default()
        },
    )
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

/// 内容指纹：FNV-1a 64（零依赖，去重够用；非密码学用途）。
fn content_hash(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}
