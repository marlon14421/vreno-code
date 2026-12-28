//! Linux tuning for WebKitGTK, which renders the interface there. Without it the window often
//! falls back to slow paths: software rendering, or a DMA-BUF renderer that stutters on the
//! proprietary NVIDIA driver.

use tauri::{App, Manager};
use webkit2gtk::{HardwareAccelerationPolicy, SettingsExt, WebViewExt};

/// Sets environment variables that WebKitGTK reads once at start. Must run before the first
/// window exists. A value the user set themself always wins.
pub fn prepare() {
    // The DMA-BUF renderer of WebKitGTK stutters or stays blank with the proprietary NVIDIA
    // driver. Mesa drivers (AMD, Intel, nouveau) are fast with it, so it stays on there.
    if std::path::Path::new("/proc/driver/nvidia").exists() {
        set_default("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}

fn set_default(key: &str, value: &str) {
    if std::env::var_os(key).is_none() {
        // SAFETY: called at the very start of `run`, before any other thread exists.
        unsafe { std::env::set_var(key, value) };
    }
}

/// Forces GPU compositing and smooth scrolling for every window of the app.
pub fn tune(app: &App) {
    for window in app.webview_windows().values() {
        let _ = window.with_webview(|webview| {
            let view = webview.inner();
            if let Some(settings) = WebViewExt::settings(&view) {
                settings.set_hardware_acceleration_policy(HardwareAccelerationPolicy::Always);
                settings.set_enable_smooth_scrolling(true);
                settings.set_enable_developer_extras(cfg!(debug_assertions));
            }
        });
    }
}
