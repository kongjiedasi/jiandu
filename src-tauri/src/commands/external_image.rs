use base64::Engine;
use serde::Serialize;

use crate::commands::data_dir::AppState;

#[derive(Serialize)]
pub struct LoadedImage {
    pub data_url: String,
}

#[derive(Serialize)]
pub struct SavedExternalImage {
    /// 从 MD 文件到保存图片的相对路径，例如 `images/20250811-120000-image.png`
    pub relative_path: String,
}

/// 将图片数据保存到外部 MD 文件所在目录的 images/ 子目录下，
/// 返回相对路径供插入编辑器使用。
#[tauri::command]
pub fn cmd_save_external_image(
    md_path: String,
    data: Vec<u8>,
    mime: String,
) -> Result<SavedExternalImage, String> {
    let md_dir = std::path::Path::new(&md_path)
        .parent()
        .ok_or("无法获取 MD 文件所在目录")?;
    let images_dir = md_dir.join("images");
    std::fs::create_dir_all(&images_dir)
        .map_err(|e| format!("创建 images 目录失败: {}", e))?;

    let ext = mime_to_ext(&mime);
    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let filename = format!("{}-image.{}", ts, ext);
    let file_path = images_dir.join(&filename);

    std::fs::write(&file_path, &data)
        .map_err(|e| format!("写入图片文件失败: {}", e))?;

    let relative = format!("images/{}", filename);
    Ok(SavedExternalImage {
        relative_path: relative,
    })
}

fn mime_to_ext(mime: &str) -> &'static str {
    match mime.split(';').next().unwrap_or("").trim() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "image/bmp" => "bmp",
        "image/x-icon" => "ico",
        "image/tiff" => "tiff",
        "image/avif" => "avif",
        _ => "png",
    }
}

fn mime_from_ext(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "tiff" | "tif" => "image/tiff",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

fn ext_from_path(path: &str) -> &str {
    std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
}

/// 加载图片（本地文件或远程 URL），返回 base64 data URL。
/// 本地文件直接读取；远程 URL 通过 reqwest 下载，自动带 User-Agent + Referer。
/// 结果按 path 缓存，避免切换文档时重复下载远程图片 / 重复读取本地图片。
#[tauri::command]
pub async fn cmd_load_external_image(
    state: tauri::State<'_, AppState>,
    path: String,
) -> Result<LoadedImage, String> {
    // 1. 命中缓存直接返回
    {
        let cache = state
            .image_cache
            .lock()
            .map_err(|e| format!("锁定图片缓存失败: {}", e))?;
        if let Some(data_url) = cache.get(&path) {
            return Ok(LoadedImage {
                data_url: data_url.clone(),
            });
        }
    }

    // 2. 未命中：远程 URL → 下载；本地文件 → 读取
    let loaded = if path.starts_with("http://") || path.starts_with("https://") {
        load_remote_image(&path).await?
    } else {
        load_local_image(&path)?
    };

    // 3. 写入缓存（超出条数上限时整体清空，避免内存无限增长）
    {
        let mut cache = state
            .image_cache
            .lock()
            .map_err(|e| format!("锁定图片缓存失败: {}", e))?;
        const IMAGE_CACHE_MAX: usize = 200;
        if cache.len() >= IMAGE_CACHE_MAX {
            cache.clear();
        }
        cache.insert(path, loaded.data_url.clone());
    }

    Ok(loaded)
}

fn load_local_image(path: &str) -> Result<LoadedImage, String> {
    let data = std::fs::read(path).map_err(|e| format!("读取文件失败: {}", e))?;
    let ext = ext_from_path(path);
    let mime = mime_from_ext(ext);
    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
    Ok(LoadedImage {
        data_url: format!("data:{};base64,{}", mime, b64),
    })
}

async fn load_remote_image(url: &str) -> Result<LoadedImage, String> {
    // 根据 URL 推导 Referer（防盗链）
    let referer = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
        .and_then(|rest| rest.split('/').next())
        .map(|host| format!("https://{}/", host))
        .unwrap_or_default();

    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {}", e))?;

    // 先不带 Referer 尝试
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("网络请求失败: {}", e))?;

    // 403/451 → 带 Referer 重试
    let resp = if resp.status().as_u16() == 403 || resp.status().as_u16() == 451 {
        client
            .get(url)
            .header("Referer", &referer)
            .send()
            .await
            .map_err(|e| format!("重试请求失败: {}", e))?
    } else {
        resp
    };

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    let ct = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/png")
        .to_string();

    let mime = ct.split(';').next().unwrap_or("image/png").trim();

    let data = resp
        .bytes()
        .await
        .map_err(|e| format!("下载失败: {}", e))?;

    if data.len() > 20 * 1024 * 1024 {
        return Err("图片超过 20MB 上限".to_string());
    }

    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
    Ok(LoadedImage {
        data_url: format!("data:{};base64,{}", mime, b64),
    })
}
