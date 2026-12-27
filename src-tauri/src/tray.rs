//! Icon next to the clock. Closing the window only hides it, so agents keep working. The menu
//! of the icon shows what is going on and is the place to quit the app.

use serde::Deserialize;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuBuilder, MenuItem, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent, Wry};
use tauri_plugin_opener::OpenerExt;

const GITHUB: &str = env!("CARGO_PKG_REPOSITORY");

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    status: String,
    model: String,
    update: String,
    unsaved: bool,
    background: bool,
}

struct Icon {
    icon: TrayIcon,
    status: MenuItem<Wry>,
    model: MenuItem<Wry>,
    update: MenuItem<Wry>,
}

#[derive(Default)]
pub struct Tray {
    icon: Mutex<Option<Icon>>,
    info: Mutex<Option<Info>>,
}

fn title(app: &AppHandle) -> String {
    format!("Vreno Code {}", app.package_info().version)
}

#[cfg(target_os = "linux")]
fn is_supported() -> bool {
    std::env::var_os("APPDIR").is_some()
        || std::process::Command::new("ldconfig")
            .arg("-p")
            .output()
            .is_ok_and(|found| String::from_utf8_lossy(&found.stdout).contains("appindicator3"))
}

#[cfg(not(target_os = "linux"))]
fn is_supported() -> bool {
    true
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    if !is_supported() {
        return Ok(());
    }
    let note = |text: &str| MenuItemBuilder::new(text).enabled(false).build(app);
    let status = note("No agent is working")?;
    let model = note("No model chosen")?;
    let update = MenuItemBuilder::with_id("updates", "Check for updates").build(app)?;
    let menu: Menu<Wry> = MenuBuilder::new(app)
        .item(&note(&title(app))?)
        .item(&status)
        .item(&model)
        .separator()
        .text("open", "Open Vreno Code")
        .text("chat", "New chat")
        .text("settings", "Settings")
        .separator()
        .item(&update)
        .text("news", "What's new?")
        .text("github", "GitHub")
        .text("issues", "Report a problem")
        .separator()
        .text("quit", "Quit Vreno Code")
        .build()?;
    let mut builder = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .tooltip(title(app))
        .show_menu_on_left_click(cfg!(not(windows)))
        .on_menu_event(|app, event| choose(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            let is_click = matches!(
                event,
                TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }
            );
            if cfg!(windows) && is_click {
                show(tray.app_handle());
            }
        });
    if let Some(image) = app.default_window_icon() {
        builder = builder.icon(image.clone());
    }
    let icon = builder.build(app)?;
    *app.state::<Tray>().icon.lock().unwrap() = Some(Icon { icon, status, model, update });
    Ok(())
}

pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn choose(app: &AppHandle, item: &str) {
    match item {
        "open" => show(app),
        "github" => open(app, GITHUB),
        "issues" => open(app, &format!("{GITHUB}/issues")),
        "quit" => quit(app),
        "chat" | "settings" | "updates" | "news" => {
            show(app);
            let _ = app.emit_to("main", "tray", item);
        }
        _ => {}
    }
}

fn open(app: &AppHandle, address: &str) {
    let _ = app.opener().open_url(address, None::<&str>);
}

fn quit(app: &AppHandle) {
    let is_unsaved = app.state::<Tray>().info.lock().unwrap().as_ref().is_some_and(|info| info.unsaved);
    if is_unsaved {
        show(app);
        let _ = app.emit_to("main", "tray", "unsaved");
    } else {
        app.exit(0);
    }
}

pub fn update(app: &AppHandle, info: Info) -> tauri::Result<()> {
    let tray = app.state::<Tray>();
    if let Some(shown) = tray.icon.lock().unwrap().as_ref() {
        shown.status.set_text(&info.status)?;
        shown.model.set_text(&info.model)?;
        shown.update.set_text(&info.update)?;
        shown.icon.set_tooltip(Some(format!("{}\n{}", title(app), info.status)))?;
    }
    *tray.info.lock().unwrap() = Some(info);
    Ok(())
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else { return };
    if window.label() != "main" {
        return;
    }
    api.prevent_close();
    let app = window.app_handle();
    let tray = app.state::<Tray>();
    let stays = tray.info.lock().unwrap().as_ref().is_some_and(|info| info.background);
    if stays && tray.icon.lock().unwrap().is_some() {
        let _ = window.hide();
    } else {
        quit(app);
    }
}
