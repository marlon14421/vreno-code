//! Opens the dictation of the operating system, which then types into the focused text field.
//! Only Windows offers a way to do this, so the button is hidden on other systems.

#[cfg(windows)]
pub fn open() -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    const H: VIRTUAL_KEY = b'H' as VIRTUAL_KEY;
    let press = |key, flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: key, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
    };
    let keys = [press(VK_LWIN, 0), press(H, 0), press(H, KEYEVENTF_KEYUP), press(VK_LWIN, KEYEVENTF_KEYUP)];
    let sent = unsafe { SendInput(keys.len() as u32, keys.as_ptr(), size_of::<INPUT>() as i32) };
    if sent as usize == keys.len() { Ok(()) } else { Err("Windows did not open its voice typing".into()) }
}

#[cfg(not(windows))]
pub fn open() -> Result<(), String> {
    Err("Use the dictation of your system".into())
}
