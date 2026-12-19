//! Multi-instance support.
//!
//! The Roblox client checks for named kernel objects at startup and closes
//! itself if another copy already owns them. If we create and own those
//! objects *before* any client starts, every later client finds them taken
//! by someone else and keeps running.
//!
//! Roblox can change this check in any update, so Irish knows several ways
//! of holding the lock and can fall back from one to the next:
//!
//! * [`Method::Standard`]: own `ROBLOX_singletonMutex` and hold
//!   `ROBLOX_singletonEvent` as an event (MultiBlox, RIFT).
//! * [`Method::EventAsMutex`]: own both names as mutexes. A client that asks
//!   for the event gets a wrong-type error instead (MultiBloxy).
//! * [`Method::MutexOnly`]: own just `ROBLOX_singletonMutex` (what Fishstrap's
//!   watcher and Roblox Account Manager did).
//!
//! Every method only creates objects in Irish's own process. None of them
//! touches the Roblox process or its files.
//!
//! Ownership of a mutex belongs to the thread that took it. If that thread
//! ends, the mutex becomes "abandoned" and the next Roblox client takes it.
//! So [`Holder`] keeps everything on one thread that lives as long as the app.

use serde::{Deserialize, Serialize};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Mutex the Roblox client checks.
pub const MUTEX_NAME: &str = "ROBLOX_singletonMutex";
/// Event the Roblox client checks as well.
pub const EVENT_NAME: &str = "ROBLOX_singletonEvent";
/// Process name of the desktop client.
pub const CLIENT_PROCESS: &str = "RobloxPlayerBeta.exe";

/// How often a holder that hasn't got the lock tries again.
const RETRY: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Method {
    Standard,
    EventAsMutex,
    MutexOnly,
}

impl Method {
    /// The order Auto tries them in.
    pub const ALL: [Method; 3] = [Method::Standard, Method::EventAsMutex, Method::MutexOnly];

    pub fn label(self) -> &'static str {
        match self {
            Method::Standard => "Standard (mutex + event)",
            Method::EventAsMutex => "Event as mutex",
            Method::MutexOnly => "Mutex only",
        }
    }
}

/// Auto order with methods that failed moved to the back.
pub fn auto_order(demoted: &[Method]) -> Vec<Method> {
    let mut out: Vec<Method> = Method::ALL.iter().copied().filter(|m| !demoted.contains(m)).collect();
    for m in demoted {
        if Method::ALL.contains(m) && !out.contains(m) {
            out.push(*m);
        }
    }
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum LockState {
    /// Irish owns the lock. Multi-instance works.
    Held,
    /// Another program owns it and no Roblox client is running, so it is most
    /// likely another multi-instance tool. Multi-instance works while it runs.
    Elsewhere,
    /// A Roblox client owns it. Irish takes over once every client is closed.
    Waiting,
    /// No method could take the lock.
    Failed,
    /// Not on Windows.
    Unsupported,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LockReport {
    pub state: LockState,
    /// The method holding the lock (when `state` is `Held`).
    pub method: Option<Method>,
    /// One plain sentence for people.
    pub detail: String,
    /// Why each method that was tried didn't work, in order.
    pub tried: Vec<(Method, String)>,
    /// Order the holder uses now.
    pub order: Vec<Method>,
    /// Set when a requested change waits for Roblox clients to close.
    pub pending: Option<Vec<Method>>,
}

impl LockReport {
    fn new(state: LockState, detail: impl Into<String>) -> Self {
        LockReport { state, method: None, detail: detail.into(), tried: vec![], order: vec![], pending: None }
    }
}

/// Why one attempt didn't work.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Attempt {
    /// The object exists and someone else owns it.
    Busy,
    /// It can't be used at all right now (wrong object type, access denied…).
    Blocked(String),
}

enum Cmd {
    SetOrder(Vec<Method>),
    Retry,
}

/// Owns the lock on its own long-lived thread.
pub struct Holder {
    tx: mpsc::Sender<Cmd>,
    report: Arc<Mutex<LockReport>>,
}

impl Holder {
    /// Start the holder and wait for its first attempt, so the lock is in
    /// place before the caller launches anything.
    pub fn start(order: Vec<Method>) -> Holder {
        let report = Arc::new(Mutex::new(LockReport::new(LockState::Failed, "Starting…")));
        let (tx, rx) = mpsc::channel();
        let (ready_tx, ready_rx) = mpsc::channel();
        let shared = report.clone();
        let order = if order.is_empty() { Method::ALL.to_vec() } else { order };
        std::thread::Builder::new()
            .name("irish-lock".into())
            .spawn(move || run(order, rx, shared, ready_tx))
            .expect("could not start the lock thread");
        let _ = ready_rx.recv_timeout(Duration::from_secs(5));
        Holder { tx, report }
    }

    pub fn report(&self) -> LockReport {
        self.report.lock().unwrap().clone()
    }

    /// Use these methods, in this order. If a different method is held and
    /// Roblox clients are running, the switch waits until they are closed:
    /// running clients keep their own handles, which can block the new names.
    pub fn set_order(&self, order: Vec<Method>) {
        if !order.is_empty() {
            let _ = self.tx.send(Cmd::SetOrder(order));
        }
    }

    /// Try again now instead of at the next retry.
    pub fn retry(&self) {
        let _ = self.tx.send(Cmd::Retry);
    }
}

fn run(
    mut order: Vec<Method>,
    rx: mpsc::Receiver<Cmd>,
    report: Arc<Mutex<LockReport>>,
    ready: mpsc::Sender<()>,
) {
    let mut held: Option<(Method, imp::Handles)> = None;
    let mut pending: Option<Vec<Method>> = None;
    let mut ready = Some(ready);

    loop {
        // A change of method.
        if let Some(next) = pending.take() {
            let same = held.as_ref().map(|(m, _)| *m) == next.first().copied();
            if same || held.is_none() {
                order = next;
            } else if running_clients() == 0 {
                held = None; // drops the handles
                order = next;
            } else {
                pending = Some(next);
            }
        }

        if held.is_none() {
            let mut tried = vec![];
            let mut busy = false;
            for &m in &order {
                match imp::take(m) {
                    Ok(h) => {
                        held = Some((m, h));
                        break;
                    }
                    Err(Attempt::Busy) => {
                        busy = true;
                        tried.push((m, "Another program owns the lock.".to_string()));
                    }
                    Err(Attempt::Blocked(why)) => tried.push((m, why)),
                }
            }
            let mut r = match &held {
                Some((m, _)) => {
                    let mut r = LockReport::new(
                        LockState::Held,
                        format!("Irish holds the lock ({}). Start as many clients as you like.", m.label()),
                    );
                    r.method = Some(*m);
                    r
                }
                None if !imp::SUPPORTED => LockReport::new(LockState::Unsupported, "Multi-instance only works on Windows."),
                None if busy && running_clients() > 0 => LockReport::new(
                    LockState::Waiting,
                    "A Roblox client started before Irish and owns the lock. Irish takes it over by itself once every Roblox client is closed.",
                ),
                None if busy => LockReport::new(
                    LockState::Elsewhere,
                    "Another program owns the lock (for example Fishstrap with multi-instance on, or MultiBloxy). Multi-instance works while it runs; Irish takes over if it closes.",
                ),
                None => LockReport::new(LockState::Failed, "No method could take the lock. See the reasons below."),
            };
            r.tried = tried;
            r.order = order.clone();
            r.pending = pending.clone();
            *report.lock().unwrap() = r;
        } else {
            let mut r = report.lock().unwrap();
            r.order = order.clone();
            r.pending = pending.clone();
        }

        if let Some(tx) = ready.take() {
            let _ = tx.send(());
        }
        if !imp::SUPPORTED {
            // Nothing will change; just wait for the app to end.
            while rx.recv().is_ok() {}
            return;
        }

        let wait = if held.is_none() || pending.is_some() { RETRY } else { Duration::from_secs(3600) };
        match rx.recv_timeout(wait) {
            Ok(Cmd::SetOrder(o)) => pending = Some(o),
            Ok(Cmd::Retry) | Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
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
    use super::{Attempt, Method, EVENT_NAME, MUTEX_NAME};
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, ERROR_INVALID_HANDLE, HANDLE,
        WAIT_ABANDONED, WAIT_OBJECT_0,
    };
    use windows_sys::Win32::System::Threading::{CreateEventW, CreateMutexW, WaitForSingleObject};

    pub const SUPPORTED: bool = true;

    /// Open handles; closed when dropped (on the holder thread).
    pub struct Handles(Vec<HANDLE>);

    impl Drop for Handles {
        fn drop(&mut self) {
            for &h in &self.0 {
                unsafe {
                    CloseHandle(h);
                }
            }
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn why(name: &str, code: u32) -> Attempt {
        Attempt::Blocked(match code {
            ERROR_INVALID_HANDLE => format!("{name} already exists as a different kind of object."),
            ERROR_ACCESS_DENIED => format!("Windows denied access to {name}."),
            c => format!("Windows refused to create {name} (error {c})."),
        })
    }

    /// Create the mutex and own it. If it exists already, own it anyway when
    /// nobody does (its owner exited or crashed).
    fn own_mutex(name: &str) -> Result<HANDLE, Attempt> {
        let w = wide(name);
        unsafe {
            let h = CreateMutexW(std::ptr::null(), 1, w.as_ptr());
            if h.is_null() {
                return Err(why(name, GetLastError()));
            }
            if GetLastError() != ERROR_ALREADY_EXISTS {
                return Ok(h);
            }
            match WaitForSingleObject(h, 0) {
                WAIT_OBJECT_0 | WAIT_ABANDONED => Ok(h),
                _ => {
                    CloseHandle(h);
                    Err(Attempt::Busy)
                }
            }
        }
    }

    /// Create the event (or open it if it exists) and keep a handle.
    fn hold_event(name: &str) -> Result<HANDLE, Attempt> {
        let w = wide(name);
        unsafe {
            // Manual reset, starts non-signalled.
            let h = CreateEventW(std::ptr::null(), 1, 0, w.as_ptr());
            if h.is_null() {
                return Err(why(name, GetLastError()));
            }
            Ok(h)
        }
    }

    pub fn take(m: Method) -> Result<Handles, Attempt> {
        let mut hs = Handles(vec![own_mutex(MUTEX_NAME)?]);
        match m {
            Method::Standard => hs.0.push(hold_event(EVENT_NAME)?),
            Method::EventAsMutex => hs.0.push(own_mutex(EVENT_NAME)?),
            Method::MutexOnly => {}
        }
        // On an early return `hs` is dropped, which closes what was opened.
        Ok(hs)
    }
}

#[cfg(not(windows))]
mod imp {
    use super::{Attempt, Method};

    pub const SUPPORTED: bool = false;

    pub struct Handles;

    pub fn take(_: Method) -> Result<Handles, Attempt> {
        Err(Attempt::Blocked("Multi-instance only works on Windows.".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_order_moves_failed_methods_back() {
        assert_eq!(auto_order(&[]), Method::ALL.to_vec());
        assert_eq!(
            auto_order(&[Method::Standard]),
            vec![Method::EventAsMutex, Method::MutexOnly, Method::Standard]
        );
        assert_eq!(
            auto_order(&[Method::EventAsMutex, Method::Standard]),
            vec![Method::MutexOnly, Method::EventAsMutex, Method::Standard]
        );
    }

    #[test]
    fn methods_serialize_as_kebab_case() {
        assert_eq!(serde_json::to_string(&Method::EventAsMutex).unwrap(), "\"event-as-mutex\"");
        let m: Method = serde_json::from_str("\"mutex-only\"").unwrap();
        assert_eq!(m, Method::MutexOnly);
    }

    #[cfg(not(windows))]
    #[test]
    fn holder_reports_unsupported_off_windows() {
        let h = Holder::start(vec![]);
        assert_eq!(h.report().state, LockState::Unsupported);
    }
}
