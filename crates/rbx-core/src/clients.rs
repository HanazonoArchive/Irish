//! Running Roblox clients: find them, and focus, minimize, close, rename or
//! arrange their windows. Window control is Windows-only; elsewhere the
//! functions report that.

use crate::instance::CLIENT_PROCESS;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Debug, Clone)]
pub struct ClientProc {
    pub pid: u32,
    /// Unix seconds.
    pub started_at: u64,
    pub memory_mb: u64,
}

/// Every running Roblox desktop client.
pub fn list_processes() -> Vec<ClientProc> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::new().with_memory());
    let mut out: Vec<ClientProc> = sys
        .processes()
        .values()
        .filter(|p| p.name().eq_ignore_ascii_case(CLIENT_PROCESS))
        .map(|p| ClientProc {
            pid: p.pid().as_u32(),
            started_at: p.start_time(),
            memory_mb: p.memory() / (1024 * 1024),
        })
        .collect();
    out.sort_by_key(|c| (c.started_at, c.pid));
    out
}

/// True if `pid` is a running Roblox client (guards every window action).
pub fn is_client(pid: u32) -> bool {
    list_processes().iter().any(|c| c.pid == pid)
}

/// Split `area` into a grid with one cell per window, filling rows first.
pub fn tile_rects(n: usize, area: Rect) -> Vec<Rect> {
    if n == 0 || area.w <= 0 || area.h <= 0 {
        return vec![];
    }
    let cols = (n as f64).sqrt().ceil() as i32;
    let rows = ((n as i32) + cols - 1) / cols;
    let (cw, ch) = (area.w / cols, area.h / rows);
    (0..n as i32)
        .map(|i| Rect { x: area.x + (i % cols) * cw, y: area.y + (i / cols) * ch, w: cw, h: ch })
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowState {
    Open,
    Minimized,
    /// Still starting, or no visible window.
    None,
}

pub use imp::{
    foreground_pid, reset_title,
    close, focus, hwnd_of, minimize, park_x, place, set_title, thumb_register, thumb_unregister, thumb_update,
    window_rect, window_state, work_area,
};

/// End the client's process (like Task Manager's End task).
pub fn kill(pid: u32) -> Result<(), String> {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    let p = Pid::from_u32(pid);
    sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[p]), true, ProcessRefreshKind::new());
    let proc_ = sys.process(p).ok_or("That client is no longer running")?;
    if !proc_.name().eq_ignore_ascii_case(CLIENT_PROCESS) {
        return Err("Not a Roblox client".into());
    }
    if proc_.kill() {
        Ok(())
    } else {
        Err("Windows refused to end that process".into())
    }
}

/// Fit a `src_w` x `src_h` picture inside `slot`, centered, keeping its shape.
pub fn fit(slot: Rect, src_w: i32, src_h: i32) -> Rect {
    if src_w <= 0 || src_h <= 0 || slot.w <= 0 || slot.h <= 0 {
        return slot;
    }
    let scale = (slot.w as f64 / src_w as f64).min(slot.h as f64 / src_h as f64);
    let (w, h) = ((src_w as f64 * scale).round() as i32, (src_h as f64 * scale).round() as i32);
    Rect { x: slot.x + (slot.w - w) / 2, y: slot.y + (slot.h - h) / 2, w, h }
}

#[cfg(windows)]
mod imp {
    use super::{Rect, WindowState};
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, RECT, SIZE};
    use windows_sys::Win32::Graphics::Dwm::{
        DwmQueryThumbnailSourceSize, DwmRegisterThumbnail, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties,
        DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_SOURCECLIENTAREAONLY,
        DWM_TNP_VISIBLE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetSystemMetrics, GetWindow, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
        GetForegroundWindow, GetWindowThreadProcessId, IsIconic, IsWindowVisible, PostMessageW, SetForegroundWindow, SetWindowPos,
        SetWindowTextW, ShowWindow, SystemParametersInfoW, GW_OWNER, SM_CXVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SPI_GETWORKAREA, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW, SW_MINIMIZE, SW_RESTORE, WM_CLOSE,
    };

    struct Search {
        pid: u32,
        found: HWND,
    }

    /// The process that owns the window in front, if any.
    pub fn foreground_pid() -> Option<u32> {
        unsafe {
            let w = GetForegroundWindow();
            if w.is_null() {
                return None;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(w, &mut pid);
            (pid != 0).then_some(pid)
        }
    }

    unsafe extern "system" fn each(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let s = &mut *(lparam as *mut Search);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        // The game window: top-level (no owner), visible, belongs to the client.
        if pid == s.pid && IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_OWNER).is_null() {
            s.found = hwnd;
            return 0; // stop
        }
        1
    }

    fn find(pid: u32) -> Option<HWND> {
        let mut s = Search { pid, found: std::ptr::null_mut() };
        unsafe {
            EnumWindows(Some(each), &mut s as *mut Search as LPARAM);
        }
        (!s.found.is_null()).then_some(s.found)
    }

    pub fn window_state(pid: u32) -> WindowState {
        match find(pid) {
            None => WindowState::None,
            Some(h) if unsafe { IsIconic(h) } != 0 => WindowState::Minimized,
            Some(_) => WindowState::Open,
        }
    }

    pub fn focus(pid: u32) -> Result<(), String> {
        let h = find(pid).ok_or("That client has no window yet")?;
        unsafe {
            if IsIconic(h) != 0 {
                ShowWindow(h, SW_RESTORE);
            }
            SetForegroundWindow(h);
        }
        Ok(())
    }

    pub fn minimize(pid: u32) -> Result<(), String> {
        let h = find(pid).ok_or("That client has no window yet")?;
        unsafe {
            ShowWindow(h, SW_MINIMIZE);
        }
        Ok(())
    }

    /// Ask the client to close (like clicking its X).
    pub fn close(pid: u32) -> Result<(), String> {
        let h = find(pid).ok_or("That client has no window yet")?;
        unsafe {
            PostMessageW(h, WM_CLOSE, 0, 0);
        }
        Ok(())
    }

    /// Rename the window (taskbar, Alt-Tab). Only writes when it differs.
    pub fn set_title(pid: u32, title: &str) -> Result<(), String> {
        let h = find(pid).ok_or("no window")?;
        unsafe {
            let len = GetWindowTextLengthW(h).max(0) as usize;
            let mut buf = vec![0u16; len + 1];
            let got = GetWindowTextW(h, buf.as_mut_ptr(), buf.len() as i32).max(0) as usize;
            if String::from_utf16_lossy(&buf[..got]) == title {
                return Ok(());
            }
            let wide: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
            SetWindowTextW(h, wide.as_ptr());
        }
        Ok(())
    }

    /// If the window's title starts with `prefix` (Irish named it), set it
    /// to `title`. Other titles are left alone.
    pub fn reset_title(pid: u32, prefix: &str, title: &str) -> Result<(), String> {
        let h = find(pid).ok_or("no window")?;
        unsafe {
            let len = GetWindowTextLengthW(h).max(0) as usize;
            let mut buf = vec![0u16; len + 1];
            let got = GetWindowTextW(h, buf.as_mut_ptr(), buf.len() as i32).max(0) as usize;
            if !String::from_utf16_lossy(&buf[..got]).starts_with(prefix) {
                return Ok(());
            }
            let wide: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
            SetWindowTextW(h, wide.as_ptr());
        }
        Ok(())
    }

    pub fn place(pid: u32, r: Rect) -> Result<(), String> {
        let h = find(pid).ok_or("That client has no window yet")?;
        unsafe {
            if IsIconic(h) != 0 {
                ShowWindow(h, SW_RESTORE);
            }
            SetWindowPos(h, std::ptr::null_mut(), r.x, r.y, r.w, r.h, SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW);
        }
        Ok(())
    }

    pub fn hwnd_of(pid: u32) -> Option<isize> {
        find(pid).map(|h| h as isize)
    }

    pub fn window_rect(pid: u32) -> Option<Rect> {
        let h = find(pid)?;
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        (unsafe { GetWindowRect(h, &mut r) } != 0).then(|| Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top })
    }

    /// An x position just past the right edge of all screens: windows parked
    /// there keep running (and keep updating their live preview) unseen.
    pub fn park_x() -> i32 {
        unsafe { GetSystemMetrics(SM_XVIRTUALSCREEN) + GetSystemMetrics(SM_CXVIRTUALSCREEN) + 64 }
    }

    /// Start a live preview of the client's window inside `dest` (Irish's window).
    pub fn thumb_register(dest: isize, pid: u32) -> Result<isize, String> {
        let src = find(pid).ok_or("no window")?;
        let mut id: isize = 0;
        let hr = unsafe { DwmRegisterThumbnail(dest as HWND, src, &mut id) };
        if hr < 0 {
            return Err(format!("preview failed ({hr:#x})"));
        }
        Ok(id)
    }

    /// Place the preview, fitted inside `slot` (Irish window pixels).
    pub fn thumb_update(id: isize, slot: Rect, visible: bool) -> Result<(), String> {
        let mut size = SIZE { cx: 0, cy: 0 };
        unsafe { DwmQueryThumbnailSourceSize(id, &mut size) };
        let r = super::fit(slot, size.cx, size.cy);
        let props = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY | DWM_TNP_SOURCECLIENTAREAONLY,
            rcDestination: RECT { left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h },
            rcSource: RECT { left: 0, top: 0, right: 0, bottom: 0 },
            opacity: 255,
            fVisible: visible as BOOL,
            fSourceClientAreaOnly: 1,
        };
        let hr = unsafe { DwmUpdateThumbnailProperties(id, &props) };
        if hr < 0 {
            Err(format!("preview update failed ({hr:#x})"))
        } else {
            Ok(())
        }
    }

    pub fn thumb_unregister(id: isize) {
        unsafe {
            DwmUnregisterThumbnail(id);
        }
    }

    /// The primary screen minus the taskbar.
    pub fn work_area() -> Option<Rect> {
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let ok = unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut r as *mut RECT as *mut _, 0) };
        (ok != 0).then(|| Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top })
    }
}

#[cfg(not(windows))]
mod imp {
    use super::{Rect, WindowState};
    const NO: &str = "window control only works on Windows";
    pub fn foreground_pid() -> Option<u32> {
        None
    }
    pub fn window_state(_: u32) -> WindowState {
        WindowState::None
    }
    pub fn focus(_: u32) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn minimize(_: u32) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn close(_: u32) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn set_title(_: u32, _: &str) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn reset_title(_: u32, _: &str, _: &str) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn place(_: u32, _: Rect) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn work_area() -> Option<Rect> {
        None
    }
    pub fn hwnd_of(_: u32) -> Option<isize> {
        None
    }
    pub fn window_rect(_: u32) -> Option<Rect> {
        None
    }
    pub fn park_x() -> i32 {
        100_000
    }
    pub fn thumb_register(_: isize, _: u32) -> Result<isize, String> {
        Err(NO.into())
    }
    pub fn thumb_update(_: isize, _: Rect, _: bool) -> Result<(), String> {
        Err(NO.into())
    }
    pub fn thumb_unregister(_: isize) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tiles() {
        let area = Rect { x: 0, y: 40, w: 1920, h: 1000 };
        assert!(tile_rects(0, area).is_empty());
        assert_eq!(tile_rects(1, area), vec![area]);
        let two = tile_rects(2, area);
        assert_eq!(two[0], Rect { x: 0, y: 40, w: 960, h: 1000 });
        assert_eq!(two[1].x, 960);
        let three = tile_rects(3, area); // 2 x 2 grid, last cell empty
        assert_eq!(three[2], Rect { x: 0, y: 540, w: 960, h: 500 });
        assert_eq!(tile_rects(5, area).len(), 5);
    }

    #[test]
    fn fits_keeping_shape() {
        let slot = Rect { x: 10, y: 20, w: 400, h: 300 };
        // 16:9 source into 4:3 slot: full width, centered vertically
        assert_eq!(fit(slot, 1600, 900), Rect { x: 10, y: 57, w: 400, h: 225 });
        assert_eq!(fit(slot, 0, 0), slot);
    }
}
