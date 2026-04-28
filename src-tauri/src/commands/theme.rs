use tauri::WebviewWindow;

#[cfg(target_os = "windows")]
const DWMWA_USE_IMMERSIVE_DARK_MODE: i32 = 20;

#[tauri::command]
pub fn cmd_set_titlebar_theme(window: WebviewWindow, dark: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let value: i32 = if dark { 1 } else { 0 };

        unsafe {
            windows::Win32::Graphics::Dwm::DwmSetWindowAttribute(
                hwnd,
                windows::Win32::Graphics::Dwm::DWMWINDOWATTRIBUTE(DWMWA_USE_IMMERSIVE_DARK_MODE),
                &value as *const _ as *const _,
                std::mem::size_of::<i32>() as u32,
            )
            .map_err(|e| format!("DwmSetWindowAttribute 失败: {:?}", e))?;
        }
    }

    Ok(())
}
