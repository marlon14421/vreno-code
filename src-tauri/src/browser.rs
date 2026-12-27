//! Embedded web browser shown inside the side panel. It is a separate webview that only
//! opens web addresses and has no access to any command of the app.

use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewUrl};

const LABEL: &str = "browser";

const OPEN_LINKS_HERE: &str = r#"addEventListener("click", (event) => {
  const link = event.composedPath().find((node) => node instanceof HTMLAnchorElement);
  if (link?.target && link.target !== "_self") link.target = "_self";
}, true);"#;

#[derive(Clone, Copy, Deserialize)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Bounds {
    fn position(self) -> LogicalPosition<f64> {
        LogicalPosition::new(self.x, self.y)
    }

    fn size(self) -> LogicalSize<f64> {
        LogicalSize::new(self.width.max(1.0), self.height.max(1.0))
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Back,
    Forward,
    Reload,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    url: String,
    loading: bool,
}

pub fn open(app: &AppHandle, address: &str, bounds: Bounds) -> Result<(), String> {
    let url = parse(address)?;
    if let Some(webview) = app.get_webview(LABEL) {
        place(app, bounds)?;
        webview.navigate(url).map_err(describe)?;
        return webview.show().map_err(describe);
    }
    let window = app.get_window("main").ok_or("The main window is not available")?;
    let popup_app = app.clone();
    let page_app = app.clone();
    let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(url))
        .initialization_script(OPEN_LINKS_HERE)
        .on_navigation(allowed)
        .on_new_window(move |url, _| {
            if allowed(&url) {
                let app = popup_app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(webview) = app.get_webview(LABEL) {
                        let _ = webview.navigate(url);
                    }
                });
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |_, payload| {
            let loading = payload.event() == PageLoadEvent::Started;
            let _ = page_app.emit_to("main", "browser-page", Page { url: payload.url().to_string(), loading });
        });
    window.add_child(builder, bounds.position(), bounds.size()).map(drop).map_err(describe)
}

pub fn place(app: &AppHandle, bounds: Bounds) -> Result<(), String> {
    let Some(webview) = app.get_webview(LABEL) else { return Ok(()) };
    webview.set_bounds(Rect { position: bounds.position().into(), size: bounds.size().into() }).map_err(describe)
}

pub fn set_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    let Some(webview) = app.get_webview(LABEL) else { return Ok(()) };
    if visible { webview.show() } else { webview.hide() }.map_err(describe)
}

pub fn act(app: &AppHandle, action: Action) -> Result<(), String> {
    let Some(webview) = app.get_webview(LABEL) else { return Ok(()) };
    match action {
        Action::Back => webview.eval("history.back()"),
        Action::Forward => webview.eval("history.forward()"),
        Action::Reload => webview.reload(),
    }
    .map_err(describe)
}

fn parse(address: &str) -> Result<Url, String> {
    let url = Url::parse(address).map_err(|_| format!("This is not a valid address: {address}"))?;
    if allowed(&url) { Ok(url) } else { Err("Only web addresses can be opened here".into()) }
}

fn allowed(url: &Url) -> bool {
    let internal = url.host_str().is_some_and(|host| {
        ["tauri.localhost", "ipc.localhost", "asset.localhost"].iter().any(|name| host.eq_ignore_ascii_case(name))
    });
    url.as_str() == "about:blank" || matches!(url.scheme(), "http" | "https") && !internal
}

fn describe(error: tauri::Error) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_web_addresses() {
        for address in ["https://example.com", "http://localhost:3000/a?b=1", "http://127.0.0.1:8080"] {
            assert!(parse(address).is_ok(), "{address}");
        }
        for address in
            ["file:///etc/passwd", "javascript:alert(1)", "tauri://localhost", "http://tauri.localhost/", "nope"]
        {
            assert!(parse(address).is_err(), "{address}");
        }
    }
}
