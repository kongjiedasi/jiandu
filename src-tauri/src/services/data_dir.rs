use std::fs;
use std::path::{Path, PathBuf};

/// 数据目录名称
const DATA_DIR_NAME: &str = "data";

/// 目录检测与选择结果
#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct DataDirStatus {
    pub portable_path: String,
    pub portable_writable: bool,
    pub fallback_path: String,
    pub fallback_writable: bool,
    pub active_path: String,
    pub using_fallback: bool,
}

/// 数据目录服务，持有当前激活的数据目录路径
pub struct DataDirService {
    pub active_path: PathBuf,
}

impl DataDirService {
    /// 初始化数据目录服务：检测程序目录 data/ 可写性，不可写则 fallback
    pub fn new() -> Result<Self, String> {
        let portable = portable_data_dir()?;
        let portable_writable = is_dir_writable(&portable);
        tracing::info!(path = %portable.display(), writable = portable_writable, "检测程序目录数据目录");

        let active_path = if portable_writable {
            tracing::info!(path = %portable.display(), "使用程序目录数据目录");
            portable
        } else {
            tracing::warn!(path = %portable.display(), "程序目录数据目录不可写，尝试 fallback");
            let fallback = fallback_data_dir()?;
            let fallback_writable = is_dir_writable(&fallback);
            tracing::info!(path = %fallback.display(), writable = fallback_writable, "检测 fallback 数据目录");
            if fallback_writable {
                tracing::info!(path = %fallback.display(), "使用 fallback 数据目录");
                fallback
            } else {
                tracing::error!(
                    portable = %portable.display(),
                    fallback = %fallback.display(),
                    "程序目录和 fallback 目录均不可写"
                );
                return Err(format!(
                    "数据目录均不可写：程序目录路径 [{}]，fallback 路径 [{}]",
                    portable.display(),
                    fallback.display()
                ));
            }
        };

        Ok(DataDirService { active_path })
    }

    /// 获取当前数据目录完整状态
    pub fn get_status(&self) -> Result<DataDirStatus, String> {
        let portable = portable_data_dir()?;
        let fallback = fallback_data_dir()?;
        let portable_writable = is_dir_writable(&portable);
        let fallback_writable = is_dir_writable(&fallback);
        let using_fallback = self.active_path != portable;

        Ok(DataDirStatus {
            portable_path: portable.to_string_lossy().to_string(),
            portable_writable,
            fallback_path: fallback.to_string_lossy().to_string(),
            fallback_writable,
            active_path: self.active_path.to_string_lossy().to_string(),
            using_fallback,
        })
    }

    /// 手动设置数据目录，验证可写性
    pub fn set_active_path(&mut self, path: PathBuf) -> Result<DataDirStatus, String> {
        if !is_dir_writable(&path) {
            tracing::warn!(path = %path.display(), "手动设置的数据目录不可写");
            return Err(format!("所选目录 [{}] 不可写，请重新选择", path.display()));
        }
        tracing::info!(path = %path.display(), "手动设置数据目录成功");
        self.active_path = path;
        self.get_status()
    }
}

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

/// 获取默认的数据目录（exe 同级目录下的 data/）
pub fn portable_data_dir() -> Result<PathBuf, String> {
    let dir = exe_dir()?;
    Ok(dir.join(DATA_DIR_NAME))
}

/// 检测并确定最终使用的数据目录（保留以便向后兼容）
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
            "数据目录均不可写：程序目录路径 [{}]，fallback 路径 [{}]",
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
