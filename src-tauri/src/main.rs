//! Desktop entry point. Hides the extra console window on Windows and starts the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    vreno_code_lib::run()
}
