//! Which Roblox window last got input from the person.
//!
//! Roblox's idle kick counts keyboard and mouse input inside the client.
//! Windows only says when the PC last got input (GetLastInputInfo), not which
//! window got it, so each poll gives new input to:
//!
//! * the foreground window (keys and clicks go there), and
//! * the window under the cursor, if the cursor moved.
//!
//! Input Irish can't see (a script in the game, a gamepad read through
//! another API) doesn't count, so this clock can only run *ahead* of
//! Roblox's own. That's why kills on this clock alone use a buffer.

use std::collections::HashMap;
use std::time::Instant;

#[derive(Default)]
pub struct InputTracker {
    last_tick: Option<u32>,
    last_cursor: Option<(i32, i32)>,
    last_input: HashMap<u32, Instant>,
}

impl InputTracker {
    /// Call about once a second with the running client pids.
    pub fn poll(&mut self, pids: &[u32]) {
        let now = Instant::now();
        // New clients start with a fresh clock.
        for &p in pids {
            self.last_input.entry(p).or_insert(now);
        }
        self.last_input.retain(|p, _| pids.contains(p));

        let (tick, fg, cursor, under) = imp::sample();
        let had_input = matches!((self.last_tick, tick), (Some(a), Some(b)) if a != b);
        let moved = matches!((self.last_cursor, cursor), (Some(a), Some(b)) if a != b);
        self.last_tick = tick;
        self.last_cursor = cursor;
        if had_input {
            if let Some(p) = fg.filter(|p| pids.contains(p)) {
                self.last_input.insert(p, now);
            }
            if moved {
                if let Some(p) = under.filter(|p| pids.contains(p)) {
                    self.last_input.insert(p, now);
                }
            }
        }
    }

    /// Seconds since this client last got input (or since Irish first saw it).
    pub fn idle_secs(&self, pid: u32) -> Option<u64> {
        self.last_input.get(&pid).map(|t| t.elapsed().as_secs())
    }

    /// Count now as input for this client (for example after Irish focused it).
    pub fn reset(&mut self, pid: u32) {
        self.last_input.insert(pid, Instant::now());
    }
}

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetAncestor, GetCursorPos, GetForegroundWindow, GetWindowThreadProcessId, WindowFromPoint, GA_ROOT,
    };

    fn pid_of(hwnd: windows_sys::Win32::Foundation::HWND) -> Option<u32> {
        if hwnd.is_null() {
            return None;
        }
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        (pid != 0).then_some(pid)
    }

    /// (last input tick, foreground pid, cursor, pid under cursor)
    pub fn sample() -> (Option<u32>, Option<u32>, Option<(i32, i32)>, Option<u32>) {
        unsafe {
            let mut lii = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
            let tick = (GetLastInputInfo(&mut lii) != 0).then_some(lii.dwTime);
            let fg = pid_of(GetForegroundWindow());
            let mut pt = POINT { x: 0, y: 0 };
            let (cursor, under) = if GetCursorPos(&mut pt) != 0 {
                let w = WindowFromPoint(pt);
                let root = if w.is_null() { w } else { GetAncestor(w, GA_ROOT) };
                (Some((pt.x, pt.y)), pid_of(root))
            } else {
                (None, None)
            };
            (tick, fg, cursor, under)
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn sample() -> (Option<u32>, Option<u32>, Option<(i32, i32)>, Option<u32>) {
        (None, None, None, None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_clients_start_fresh_and_gone_ones_are_dropped() {
        let mut t = InputTracker::default();
        t.poll(&[1, 2]);
        assert_eq!(t.idle_secs(1), Some(0));
        t.poll(&[2]);
        assert_eq!(t.idle_secs(1), None);
        assert_eq!(t.idle_secs(2), Some(0));
    }
}
