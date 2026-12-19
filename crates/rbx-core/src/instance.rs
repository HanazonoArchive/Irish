//! Multi-instance support.
//!
//! The Roblox client checks for a named object at startup and closes itself
//! if another copy already owns it. If we create and hold that object *before*
//! any Roblox client starts, every client that starts later sees it as taken
//! by someone else and keeps running.
//!
//! The names below are the ones community tools use. Roblox can rename or
//! change this check in any update, which is exactly what spike 1 verifies.

/// Mutex name the Roblox client has historically checked.
pub const MUTEX_NAME: &str = "ROBLOX_singletonMutex";
/// Event name newer clients are reported to check as well. We hold both.
pub const EVENT_NAME: &str = "ROBLOX_singletonEvent";
/// Process name of the desktop client.
pub const CLIENT_PROCESS: &str = "RobloxPlayerBeta.exe";

#[derive(Debug, thiserror::Error)]
pub enum InstanceError {
    #[error("multi-instance only works on Windows")]
    Unsupported,
    #[error("Windows refused to create {name} (error {code})")]
    Create { name: &'static str, code: u32 },
}

/// How the lock was taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LockState {
    /// We created the objects first. Multi-instance should work.
    Held,
    /// A Roblox client (or another tool) created them before us.
    /// Close every Roblox client and restart the app.
    AlreadyTaken,
}

/// Holds the lock objects for as long as it lives.
///
/// Create it on a thread that lives as long as the app (the main thread).
/// A mutex owned by a thread that exits becomes "abandoned", and the next
/// Roblox client would be able to take it.
pub struct MultiInstanceGuard {
    #[allow(dead_code)]
    handles: Vec<usize>,
    pub state: LockState,
}

impl MultiInstanceGuard {
    pub fn acquire() -> Result<Self, InstanceError> {
        imp::acquire()
    }
}

impl Drop for MultiInstanceGuard {
    fn drop(&mut self) {
        imp::release(&self.handles);
    }
}

/// Number of Roblox desktop clients running right now.
pub fn running_clients() -> usize {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::new());
    sys.processes()
        .values()
        .filter(|p| p.name().eq_ignore_ascii_case(CLIENT_PROCESS))
        .count()
}

#[cfg(windows)]
mod imp {
    use super::*;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
    use windows_sys::Win32::System::Threading::{CreateEventW, CreateMutexW};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn acquire() -> Result<MultiInstanceGuard, InstanceError> {
        let mut handles = Vec::new();
        let mut taken = false;
        unsafe {
            let name = wide(MUTEX_NAME);
            // bInitialOwner = 1: this thread owns the mutex from the start.
            let m: HANDLE = CreateMutexW(std::ptr::null(), 1, name.as_ptr());
            if m.is_null() {
                return Err(InstanceError::Create { name: MUTEX_NAME, code: GetLastError() });
            }
            taken |= GetLastError() == ERROR_ALREADY_EXISTS;
            handles.push(m as usize);

            let name = wide(EVENT_NAME);
            // Manual reset, starts non-signalled.
            let e: HANDLE = CreateEventW(std::ptr::null(), 1, 0, name.as_ptr());
            if e.is_null() {
                release(&handles);
                return Err(InstanceError::Create { name: EVENT_NAME, code: GetLastError() });
            }
            taken |= GetLastError() == ERROR_ALREADY_EXISTS;
            handles.push(e as usize);
        }
        let state = if taken { LockState::AlreadyTaken } else { LockState::Held };
        Ok(MultiInstanceGuard { handles, state })
    }

    pub fn release(handles: &[usize]) {
        for &h in handles {
            unsafe {
                CloseHandle(h as HANDLE);
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;

    pub fn acquire() -> Result<MultiInstanceGuard, InstanceError> {
        Err(InstanceError::Unsupported)
    }

    pub fn release(_handles: &[usize]) {}
}
