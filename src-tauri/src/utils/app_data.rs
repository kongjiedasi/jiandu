use std::fs;
use std::path::{Path, PathBuf};

/// 绿色便携版数据目录名称
const DATA_DIR_NAME: &str = "data";

/// 获取可执行文件所在目录
fn exe_dir() -> Result<PathBuf, String> {
    std::env::current_exe()
        .map(|p| p.parent().unwrap_or(&p).to_path_buf())
        .map_err(|e| format!("无法获取可执行文件路径: {}", e))
}

/// 检测指定目录是否可写（尝试创建并删除一个临时文件）
pub fn is_dir_writable(path: &Path) -> bool {
    if !path.exists() {
        match fs::create_dir_all(path) {
            Ok(_) => {}
            Err(_) => return false,
        }
    }

    let test_file = path.join(".write_test_tmp");
    match fs::write(&test_file, b"test") {
        Ok(_) => {
            let _ = fs::remove_file(test_file);
            true
        }
        Err(_) => false,
    }
}

/// 获取 fallback 数据目录路径（Windows: %LOCALAPPDATA%/简牍）
pub fn fallback_data_dir() -> Result<PathBuf, String> {
    let local_app_data = std::env::var("LOCALAPPDATA")
        .map_err(|_| "无法读取 %LOCALAPPDATA% 环境变量".to_string())?;
    Ok(PathBuf::from(local_app_data).join("简牍"))
}

/// 获取默认的便携版数据目录（exe 同级目录下的 data/）
pub fn portable_data_dir() -> Result<PathBuf, String> {
    let dir = exe_dir()?;
    Ok(dir.join(DATA_DIR_NAME))
}

/// 目录检测与选择结果
#[derive(serde::Serialize, Clone, Debug)]
pub struct DataDirStatus {
    pub portable_path: String,
    pub portable_writable: bool,
    pub fallback_path: String,
    pub fallback_writable: bool,
    pub active_path: String,
    pub using_fallback: bool,
}

/// 检测并确定最终使用的数据目录
/// 逻辑：
/// 1. 优先尝试 exe 同级的 data/
/// 2. 若不可写，自动 fallback 到 %LOCALAPPDATA%/简牍
pub fn resolve_data_dir() -> Result<DataDirStatus, String> {
    let portable = portable_data_dir()?;
    let portable_writable = is_dir_writable(&portable);

    let fallback = fallback_data_dir()?;
    let fallback_writable = is_dir_writable(&fallback);

    let (active_path, using_fallback) = if portable_writable {
        (portable.clone(), false)
    } else if fallback_writable {
        (fallback.clone(), true)
    } else {
        return Err(format!(
            "数据目录均不可写：便携路径 [{}]，fallback 路径 [{}]",
            portable.display(),
            fallback.display()
        ));
    };

    Ok(DataDirStatus {
        portable_path: portable.to_string_lossy().to_string(),
        portable_writable,
        fallback_path: fallback.to_string_lossy().to_string(),
        fallback_writable,
        active_path: active_path.to_string_lossy().to_string(),
        using_fallback,
    })
}
