//! Remove (or restore) Roblox windows' taskbar buttons through the Windows
//! shell's own taskbar interface. Nothing is done to the Roblox process.

/// Must run on the main (UI) thread: the shell interface needs a COM apartment.
#[cfg(windows)]
pub fn set_hidden(hwnds: &[isize], hidden: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{ITaskbarList, TaskbarList};

    unsafe {
        // Already initialized on the UI thread; harmless if so.
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let Ok(tb) = CoCreateInstance::<_, ITaskbarList>(&TaskbarList, None, CLSCTX_INPROC_SERVER) else { return };
        if tb.HrInit().is_err() {
            return;
        }
        for &h in hwnds {
            let hwnd = HWND(h as *mut core::ffi::c_void);
            let _ = if hidden { tb.DeleteTab(hwnd) } else { tb.AddTab(hwnd) };
        }
    }
}

#[cfg(not(windows))]
pub fn set_hidden(_hwnds: &[isize], _hidden: bool) {}
