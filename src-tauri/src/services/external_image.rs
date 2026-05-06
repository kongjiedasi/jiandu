use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::Client;

const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
     (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(15);
pub const MAX_IMAGE_SIZE_BYTES: usize = 20 * 1024 * 1024;

/// 构建用于批量下载外链图片的 reqwest 客户端。
/// 整批共享一个,避免重复 TLS 握手。
pub fn build_client() -> Result<Client, reqwest::Error> {
    Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(TOTAL_TIMEOUT)
        .build()
}

/// 单图下载成功的产物
#[derive(Debug, Clone)]
pub struct DownloadedImage {
    pub bytes: Vec<u8>,
    pub filename: String,
    pub content_type: String,
}

/// 单图下载失败原因(序列化为人话写入失败报告)
#[derive(Debug)]
pub enum DownloadError {
    /// 网络层错误,可能值得重试
    Network(String),
    /// 服务器返回非 2xx
    Http(u16),
    /// Content-Type 不是 image/*
    InvalidContentType(String),
    /// 流式读取累计字节超过 MAX_IMAGE_SIZE_BYTES
    TooLarge,
    /// 用户中途取消
    Cancelled,
}

impl std::error::Error for DownloadError {}

impl std::fmt::Display for DownloadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DownloadError::Network(e) => write!(f, "网络错误:{}", e),
            DownloadError::Http(code) => write!(f, "HTTP {}", code),
            DownloadError::InvalidContentType(c) => {
                write!(f, "Content-Type 非图片:{}", c)
            }
            DownloadError::TooLarge => {
                write!(f, "图片超过 {} MB 上限", MAX_IMAGE_SIZE_BYTES / 1024 / 1024)
            }
            DownloadError::Cancelled => write!(f, "已取消"),
        }
    }
}

/// 根据 URL、Content-Disposition、Content-Type 推断要落盘的文件名。
/// 优先级:Content-Disposition.filename > URL 末段 > image.<ext>
pub fn derive_filename(
    url: &str,
    content_disposition: Option<&str>,
    content_type: Option<&str>,
) -> String {
    // 1. Content-Disposition: attachment; filename="x.jpg"
    if let Some(cd) = content_disposition {
        if let Some(name) = parse_cd_filename(cd) {
            if !name.trim().is_empty() {
                return ensure_extension(&name, content_type);
            }
        }
    }

    // 2. URL 末段(剥离 query / fragment)
    let basename = url
        .split(['?', '#'])
        .next()
        .unwrap_or(url)
        .rsplit('/')
        .next()
        .unwrap_or("")
        .trim();
    if !basename.is_empty() {
        return ensure_extension(basename, content_type);
    }

    // 3. 兜底
    let ext = mime_to_ext(content_type).unwrap_or("bin");
    format!("image.{}", ext)
}

fn parse_cd_filename(cd: &str) -> Option<String> {
    for part in cd.split(';') {
        let part = part.trim();
        if let Some(rest) = part.strip_prefix("filename=") {
            let cleaned = rest.trim_matches('"').trim();
            if !cleaned.is_empty() {
                return Some(cleaned.to_string());
            }
        }
    }
    None
}

fn ensure_extension(name: &str, content_type: Option<&str>) -> String {
    if name.contains('.') {
        return name.to_string();
    }
    // 对于无扩展名的 URL 末段,若 MIME 已知则补扩展名;
    // 若 MIME 未知则保留原名,由调用方兜底为 image.bin
    match mime_to_ext(content_type) {
        Some(ext) => format!("{}.{}", name, ext),
        None => name.to_string(),
    }
}

fn mime_to_ext(content_type: Option<&str>) -> Option<&'static str> {
    let mime = content_type?.split(';').next()?.trim().to_ascii_lowercase();
    match mime.as_str() {
        "image/png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/svg+xml" => Some("svg"),
        "image/bmp" => Some("bmp"),
        "image/tiff" => Some("tiff"),
        "image/avif" => Some("avif"),
        "image/heic" => Some("heic"),
        _ => None,
    }
}

/// 下载单张外链图片,流式读取,边读边校验大小与取消。
/// 仅返回内存字节流,不落盘(落盘由调用方走附件去重路径)。
pub async fn download_image(
    client: &Client,
    url: &str,
    cancel: &Arc<AtomicBool>,
) -> Result<DownloadedImage, DownloadError> {
    if cancel.load(Ordering::Relaxed) {
        return Err(DownloadError::Cancelled);
    }

    // 一次性发起请求 + 一次重试(仅瞬时网络错误)
    let resp = match client.get(url).send().await {
        Ok(r) => r,
        Err(e) if is_transient(&e) => client
            .get(url)
            .send()
            .await
            .map_err(|e| DownloadError::Network(e.to_string()))?,
        Err(e) => return Err(DownloadError::Network(e.to_string())),
    };

    let status = resp.status();
    if !status.is_success() {
        return Err(DownloadError::Http(status.as_u16()));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    if let Some(ct) = &content_type {
        if !ct.to_ascii_lowercase().starts_with("image/") {
            return Err(DownloadError::InvalidContentType(ct.clone()));
        }
    } else {
        return Err(DownloadError::InvalidContentType("(missing)".into()));
    }

    let content_disposition = resp
        .headers()
        .get(reqwest::header::CONTENT_DISPOSITION)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    // 流式累积,边读边检查大小与取消标志
    let mut buf = Vec::with_capacity(64 * 1024);
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err(DownloadError::Cancelled);
        }
        let chunk = chunk.map_err(|e| DownloadError::Network(e.to_string()))?;
        if buf.len() + chunk.len() > MAX_IMAGE_SIZE_BYTES {
            return Err(DownloadError::TooLarge);
        }
        buf.extend_from_slice(&chunk);
    }

    let ct_unwrapped = content_type.unwrap_or_default();
    let filename = derive_filename(url, content_disposition.as_deref(), Some(&ct_unwrapped));

    Ok(DownloadedImage {
        bytes: buf,
        filename,
        content_type: ct_unwrapped,
    })
}

/// 判断 reqwest 错误是否值得重试一次
fn is_transient(e: &reqwest::Error) -> bool {
    e.is_timeout() || e.is_connect() || e.is_request()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_client_succeeds() {
        let _ = build_client().expect("client should build");
    }

    #[test]
    fn filename_from_url_path_basename() {
        let f = derive_filename(
            "https://cdn.nlark.com/yuque/0/2023/png/29125581/abc.png",
            None,
            Some("image/png"),
        );
        assert_eq!(f, "abc.png");
    }

    #[test]
    fn filename_from_content_disposition_overrides_url() {
        let f = derive_filename(
            "https://example.com/x",
            Some("attachment; filename=\"real.jpg\""),
            Some("image/jpeg"),
        );
        assert_eq!(f, "real.jpg");
    }

    #[test]
    fn filename_falls_back_to_image_with_mime_extension() {
        let f = derive_filename(
            "https://example.com/path/to/",
            None,
            Some("image/webp"),
        );
        assert_eq!(f, "image.webp");
    }

    #[test]
    fn filename_no_extension_in_url_uses_mime() {
        let f = derive_filename(
            "https://example.com/path/to/photo",
            None,
            Some("image/jpeg"),
        );
        assert_eq!(f, "photo.jpg");
    }

    #[test]
    fn filename_strips_query_string_from_url_basename() {
        let f = derive_filename(
            "https://example.com/foo.png?x=1&y=2",
            None,
            Some("image/png"),
        );
        assert_eq!(f, "foo.png");
    }

    #[test]
    fn filename_unknown_mime_falls_back_to_bin() {
        let f = derive_filename("https://example.com/path/to/", None, None);
        assert_eq!(f, "image.bin");
    }
}
