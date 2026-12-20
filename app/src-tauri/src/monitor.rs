//! Watches running Roblox clients once a second:
//!
//! * follows each client's own log to see when it joins a game, gets
//!   idle-kicked, kicked, or loses its connection, and ends the process if
//!   that's what Settings asks for, instead of leaving it on the error screen;
//! * keeps an input clock per client and ends clients idle past the limit;
//! * samples PC and per-client CPU, memory and network for Analytics.

use rbx_core::input::InputTracker;
use rbx_core::instance::CLIENT_PROCESS;
use rbx_core::robloxlog::{self, classify, Disconnect, LogEvent, Tail};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::{Networks, ProcessRefreshKind, ProcessesToUpdate, System};

/// One hour of samples at one every 2 s.
const HISTORY: usize = 1800;
const SAMPLE_EVERY: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Action {
    /// Only show it.
    #[default]
    Notify,
    /// End the client's process.
    End,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    /// Zoom for account pages (1.0 = 100 %).
    pub account_zoom: f64,
    /// Account pages kept loaded; 0 = decide from the PC's memory.
    pub keep_loaded: u32,
    /// End clients that got no input for `idle_minutes + idle_buffer`.
    pub idle_end: bool,
    pub idle_minutes: u32,
    pub idle_buffer: u32,
    pub on_idle_kick: Action,
    pub on_kick: Action,
    pub on_lost: Action,
    /// Seconds between seeing a disconnect and ending the process.
    pub end_delay: u32,
    /// When to show Windows notifications for kicks and disconnects.
    pub notify: crate::desk::NotifyMode,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs {
            account_zoom: 0.8,
            keep_loaded: 0,
            idle_end: false,
            idle_minutes: 20,
            idle_buffer: 1,
            on_idle_kick: Action::Notify,
            on_kick: Action::Notify,
            on_lost: Action::Notify,
            end_delay: 5,
            notify: crate::desk::NotifyMode::Background,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Phase {
    /// Started; no game seen in its log yet.
    Starting,
    Joining,
    InGame,
    /// In the Roblox app but not in a game.
    Menu,
    Disconnected,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientStatus {
    pub phase: Phase,
    pub place_id: Option<u64>,
    pub job_id: Option<String>,
    pub disconnect: Option<Disconnect>,
    pub code: Option<u32>,
    pub message: Option<String>,
    pub idle_secs: Option<u64>,
    /// Seconds until Irish ends it, if it will.
    pub ending_in: Option<u64>,
    /// Irish found this client's log file.
    pub has_log: bool,
    pub cpu: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientSample {
    pub pid: u32,
    pub cpu: f32,
    pub mem_mb: u64,
    pub place_id: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    /// Unix milliseconds.
    pub t: u64,
    pub cpu: f32,
    pub mem_used_mb: u64,
    pub mem_total_mb: u64,
    pub net_down_kbps: f64,
    pub net_up_kbps: f64,
    pub clients: Vec<ClientSample>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStat {
    pub place_id: u64,
    /// Client-seconds spent in this game.
    pub seconds: u64,
    pub avg_cpu: f32,
    pub avg_mem_mb: f64,
    pub peak_mem_mb: u64,
    pub sessions: usize,
    pub idle_kicks: u32,
    pub kicks: u32,
    pub lost: u32,
    #[serde(skip)]
    samples: u64,
    #[serde(skip)]
    cpu_sum: f64,
    #[serde(skip)]
    mem_sum: f64,
    #[serde(skip)]
    pids: HashSet<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub cpu_name: String,
    pub cores: usize,
    pub total_mem_mb: u64,
    pub available_mem_mb: u64,
}

/// Something to tell the UI about.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientEvent {
    pub pid: u32,
    pub kind: Disconnect,
    pub code: Option<u32>,
    pub message: Option<String>,
    /// What Irish did or will do.
    pub action: String,
}

/// A log attached this long without a single line Irish knows is suspect:
/// if another log fits the client, switch to it.
const LOG_RECHECK: Duration = Duration::from_secs(120);
/// After Windows refuses to end a client, wait this long before trying again.
const KILL_RETRY: Duration = Duration::from_secs(300);

struct Watched {
    tail: Option<Tail>,
    /// When the current log was attached, and whether it has shown anything.
    attached_at: Option<Instant>,
    log_events: bool,
    /// Reading an older log from the start: rebuild the state, but don't
    /// report what already happened, until it has caught up.
    quiet: bool,
    /// Logs tried for this client that turned out not to be its own.
    rejected: HashSet<std::path::PathBuf>,
    started: SystemTime,
    status: ClientStatus,
    end_at: Option<(Instant, String)>,
    /// No idle ending before this (Irish just brought the client up).
    spare_until: Option<Instant>,
}

#[derive(Default)]
pub struct Monitor {
    pub prefs: Prefs,
    watched: HashMap<u32, Watched>,
    attached: HashSet<std::path::PathBuf>,
    history: VecDeque<Sample>,
    games: HashMap<u64, GameStat>,
    system: Option<SystemInfo>,
}

impl Monitor {
    pub fn status(&self, pid: u32) -> Option<ClientStatus> {
        self.watched.get(&pid).map(|w| w.status.clone())
    }

    /// Samples newer than `since` (unix ms).
    pub fn samples_since(&self, since: u64) -> Vec<Sample> {
        self.history.iter().filter(|s| s.t > since).cloned().collect()
    }

    pub fn games(&self) -> Vec<GameStat> {
        let mut g: Vec<GameStat> = self.games.values().cloned().collect();
        g.sort_by(|a, b| b.seconds.cmp(&a.seconds));
        g
    }

    pub fn system(&self) -> Option<SystemInfo> {
        self.system.clone()
    }

    /// Don't end this client after all (Irish just brought it up for you).
    pub fn cancel_end(&mut self, pid: u32) {
        if let Some(w) = self.watched.get_mut(&pid) {
            w.end_at = None;
            w.status.ending_in = None;
            w.spare_until = Some(Instant::now() + Duration::from_secs(120));
        }
    }
}

/// How many account pages to keep loaded for this PC. Each roblox.com page
/// takes roughly 150-300 MB and Roblox clients need the rest, so spend about
/// an eighth of RAM on them: never fewer than 2, and only 2 when memory is
/// short right now.
pub fn auto_page_limit(total_mb: u64, available_mb: u64) -> u32 {
    if available_mb < 1536 {
        return 2;
    }
    let n = (total_mb / 8) / 300;
    n.clamp(2, 12) as u32
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Start the watcher thread. `emit` sends events to the UI; `kill` ends a
/// client.
pub fn start(
    monitor: Arc<Mutex<Monitor>>,
    emit: impl Fn(ClientEvent) + Send + 'static,
    kill: impl Fn(u32) -> Result<(), String> + Send + 'static,
) {
    std::thread::Builder::new()
        .name("irish-monitor".into())
        .spawn(move || run(monitor, emit, kill))
        .expect("could not start the monitor thread");
}

fn run(monitor: Arc<Mutex<Monitor>>, emit: impl Fn(ClientEvent), kill: impl Fn(u32) -> Result<(), String>) {
    let mut sys = System::new();
    sys.refresh_cpu_all();
    sys.refresh_memory();
    let mut nets = Networks::new_with_refreshed_list();
    let mut input = InputTracker::default();
    let mut tick: u32 = 0;
    let mut last_net = Instant::now();
    {
        let mut m = monitor.lock().unwrap();
        m.system = Some(SystemInfo {
            cpu_name: sys.cpus().first().map(|c| c.brand().trim().to_string()).unwrap_or_default(),
            cores: sys.cpus().len(),
            total_mem_mb: sys.total_memory() / 1_048_576,
            available_mem_mb: sys.available_memory() / 1_048_576,
        });
    }

    loop {
        std::thread::sleep(Duration::from_secs(1));
        tick = tick.wrapping_add(1);
        let sample_now = tick % SAMPLE_EVERY == 0;

        let kind = if sample_now { ProcessRefreshKind::new().with_cpu().with_memory() } else { ProcessRefreshKind::new() };
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        let procs: Vec<(u32, u64, f32, u64)> = sys
            .processes()
            .values()
            .filter(|p| p.name().eq_ignore_ascii_case(CLIENT_PROCESS))
            .map(|p| (p.pid().as_u32(), p.start_time(), p.cpu_usage(), p.memory() / 1_048_576))
            .collect();
        let pids: Vec<u32> = procs.iter().map(|p| p.0).collect();
        input.poll(&pids);

        let mut m = monitor.lock().unwrap();
        let prefs = m.prefs.clone();
        let cores = sys.cpus().len().max(1) as f32;

        // Forget clients that are gone.
        let gone: Vec<u32> = m.watched.keys().copied().filter(|p| !pids.contains(p)).collect();
        for p in gone {
            if let Some(w) = m.watched.remove(&p) {
                if let Some(t) = w.tail {
                    m.attached.remove(&t.path);
                }
            }
        }
        for &(pid, start, _, _) in &procs {
            m.watched.entry(pid).or_insert_with(|| Watched {
                tail: None,
                attached_at: None,
                log_events: false,
                quiet: false,
                rejected: HashSet::new(),
                started: UNIX_EPOCH + Duration::from_secs(start),
                status: ClientStatus {
                    phase: Phase::Starting,
                    place_id: None,
                    job_id: None,
                    disconnect: None,
                    code: None,
                    message: None,
                    idle_secs: Some(0),
                    ending_in: None,
                    has_log: false,
                    cpu: 0.0,
                },
                end_at: None,
                spare_until: None,
            });
        }

        attach_logs(&mut m);

        let mut events = vec![];
        let mut to_kill = vec![];
        let mut kicks: Vec<(u64, Disconnect)> = vec![];
        for (&pid, w) in m.watched.iter_mut() {
            // Log events.
            if let Some(tail) = w.tail.as_mut() {
                let lines = tail.read_lines();
                let quiet = w.quiet;
                if lines.is_empty() {
                    w.quiet = false; // caught up: from now on it's live
                }
                for line in lines {
                    let parsed = robloxlog::parse_line(&line);
                    if parsed.is_some() {
                        w.log_events = true;
                    }
                    match parsed {
                        Some(LogEvent::Joining { job, place }) => {
                            w.status.phase = Phase::Joining;
                            w.status.place_id = Some(place);
                            w.status.job_id = Some(job);
                            w.status.disconnect = None;
                            w.status.code = None;
                            w.status.message = None;
                            w.end_at = None;
                        }
                        Some(LogEvent::Joined) => w.status.phase = Phase::InGame,
                        Some(LogEvent::Left) => {
                            if w.status.phase != Phase::Disconnected {
                                w.status.phase = Phase::Menu;
                            }
                        }
                        Some(LogEvent::Disconnect { code, message }) => {
                            let kind = classify(code, message.as_deref());
                            if kind == Disconnect::Left {
                                continue;
                            }
                            // Keep the first reason; Roblox logs a few lines per disconnect.
                            if w.status.phase == Phase::Disconnected {
                                if w.status.message.is_none() && message.is_some() {
                                    w.status.message = message;
                                }
                                continue;
                            }
                            w.status.phase = Phase::Disconnected;
                            w.status.disconnect = Some(kind);
                            w.status.code = code;
                            w.status.message = message.clone();
                            if let Some(p) = w.status.place_id {
                                if !quiet {
                                    kicks.push((p, kind));
                                }
                            }
                            let act = match kind {
                                Disconnect::Idle => prefs.on_idle_kick,
                                Disconnect::Kicked => prefs.on_kick,
                                Disconnect::Lost | Disconnect::Other => prefs.on_lost,
                                Disconnect::Left => Action::Notify,
                            };
                            let action = if act == Action::End {
                                let why = format!("{} (ending the client)", label(kind));
                                w.end_at = Some((Instant::now() + Duration::from_secs(prefs.end_delay as u64), why));
                                format!("ending it in {} s", prefs.end_delay)
                            } else {
                                "left open".into()
                            };
                            // Replayed from before Irish was watching: state only.
                            if !quiet {
                                events.push(ClientEvent { pid, kind, code, message, action });
                            }
                        }
                        None => {}
                    }
                }
            }

            // Idle clock.
            let idle = input.idle_secs(pid);
            w.status.idle_secs = idle;
            let limit = (prefs.idle_minutes as u64 + prefs.idle_buffer as u64) * 60;
            let spared = w.spare_until.is_some_and(|t| Instant::now() < t);
            if prefs.idle_end && !spared && w.end_at.is_none() && idle.is_some_and(|s| s >= limit) {
                w.end_at = Some((
                    Instant::now(),
                    format!("No input for {} min (idle limit {} + {} min buffer)", limit / 60, prefs.idle_minutes, prefs.idle_buffer),
                ));
            }
            w.status.ending_in = w.end_at.as_ref().map(|(t, _)| t.saturating_duration_since(Instant::now()).as_secs());
            if let Some((t, why)) = &w.end_at {
                if Instant::now() >= *t {
                    to_kill.push((pid, why.clone(), w.status.disconnect.unwrap_or(Disconnect::Idle)));
                }
            }
        }
        for (place, kind) in kicks {
            let g = m.games.entry(place).or_insert_with(|| GameStat { place_id: place, ..Default::default() });
            match kind {
                Disconnect::Idle => g.idle_kicks += 1,
                Disconnect::Kicked => g.kicks += 1,
                _ => g.lost += 1,
            }
        }
        for (pid, _, _) in &to_kill {
            if let Some(w) = m.watched.get_mut(pid) {
                w.end_at = None;
                w.status.ending_in = None;
            }
        }

        if sample_now {
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            nets.refresh();
            let secs = last_net.elapsed().as_secs_f64().max(0.5);
            last_net = Instant::now();
            let (down, up) = nets.iter().fold((0u64, 0u64), |(d, u), (_, n)| (d + n.received(), u + n.transmitted()));
            let mut clients = vec![];
            for &(pid, _, cpu, mem) in &procs {
                let cpu = cpu / cores;
                let place = m.watched.get(&pid).and_then(|w| {
                    (w.status.phase == Phase::InGame || w.status.phase == Phase::Joining).then_some(w.status.place_id).flatten()
                });
                if let Some(w) = m.watched.get_mut(&pid) {
                    w.status.cpu = cpu;
                }
                if let Some(p) = place {
                    let g = m.games.entry(p).or_insert_with(|| GameStat { place_id: p, ..Default::default() });
                    g.samples += 1;
                    g.seconds += SAMPLE_EVERY as u64;
                    g.cpu_sum += cpu as f64;
                    g.mem_sum += mem as f64;
                    g.peak_mem_mb = g.peak_mem_mb.max(mem);
                    g.pids.insert(pid);
                    g.sessions = g.pids.len();
                    g.avg_cpu = (g.cpu_sum / g.samples as f64) as f32;
                    g.avg_mem_mb = g.mem_sum / g.samples as f64;
                }
                clients.push(ClientSample { pid, cpu, mem_mb: mem, place_id: place });
            }
            let s = Sample {
                t: now_ms(),
                cpu: sys.global_cpu_usage(),
                mem_used_mb: sys.used_memory() / 1_048_576,
                mem_total_mb: sys.total_memory() / 1_048_576,
                net_down_kbps: down as f64 * 8.0 / 1000.0 / secs,
                net_up_kbps: up as f64 * 8.0 / 1000.0 / secs,
                clients,
            };
            if let Some(si) = m.system.as_mut() {
                si.available_mem_mb = sys.available_memory() / 1_048_576;
            }
            m.history.push_back(s);
            while m.history.len() > HISTORY {
                m.history.pop_front();
            }
        }
        drop(m);

        for e in events {
            emit(e);
        }
        for (pid, why, kind) in to_kill {
            let action = match kill(pid) {
                Ok(()) => format!("ended: {why}"),
                Err(e) => {
                    // Don't try again every second (one notice per try):
                    // the idle check waits 5 minutes before asking again.
                    if let Some(w) = monitor.lock().unwrap().watched.get_mut(&pid) {
                        w.spare_until = Some(Instant::now() + KILL_RETRY);
                    }
                    format!("couldn't end it: {e}. Irish tries again in 5 min")
                }
            };
            emit(ClientEvent { pid, kind, code: None, message: None, action });
        }
    }
}

fn label(k: Disconnect) -> &'static str {
    match k {
        Disconnect::Idle => "Idle-kicked",
        Disconnect::Kicked => "Kicked",
        Disconnect::Lost => "Lost connection",
        Disconnect::Left => "Left",
        Disconnect::Other => "Disconnected",
    }
}

/// Give each client without a log the Player log that belongs to it: the
/// one whose name carries its pid, or else the one created closest after
/// it started (as Bloxstrap does, newest log created right after launch).
/// Either way the log must have been created from 10 s before to 90 s after
/// the process started: Roblox keeps old logs and Windows reuses pids.
/// A log that has shown nothing for two minutes is swapped for another
/// that fits, if there is one.
fn attach_logs(m: &mut Monitor) {
    let suspect = |w: &Watched| w.tail.is_some() && !w.log_events && w.attached_at.is_some_and(|t| t.elapsed() >= LOG_RECHECK);
    if m.watched.values().all(|w| w.tail.is_some() && !suspect(w)) {
        return;
    }
    let Some(dir) = robloxlog::logs_dir() else { return };
    let logs = robloxlog::player_logs(&dir);
    let pids: Vec<u32> = m.watched.iter().filter(|(_, w)| w.tail.is_none() || suspect(w)).map(|(p, _)| *p).collect();
    for pid in pids {
        let w = &m.watched[&pid];
        let Some(path) = pick_log(&logs, pid, w.started, |p| m.attached.contains(p) || w.rejected.contains(p)) else {
            // Nothing better: keep this log and look again in two minutes.
            if let Some(w) = m.watched.get_mut(&pid).filter(|w| w.tail.is_some()) {
                w.attached_at = Some(Instant::now());
            }
            continue;
        };
        let created = logs.iter().find(|(p, _)| *p == path).map(|(_, c)| *c);
        m.attached.insert(path.clone());
        let old = m.watched.get_mut(&pid).and_then(|w| {
            let old = w.tail.take().map(|t| t.path);
            if let Some(o) = &old {
                w.rejected.insert(o.clone());
            }
            w.status.has_log = true;
            w.tail = Some(Tail::new(path));
            w.attached_at = Some(Instant::now());
            w.log_events = false;
            // An older log is read from the start: what's in it already happened.
            w.quiet = created.is_some_and(|c| c.elapsed().map_or(false, |e| e > Duration::from_secs(120)));
            old
        });
        if let Some(o) = old {
            m.attached.remove(&o);
        }
    }
}

/// The log for this client among `logs`, skipping the ones `taken` says.
fn pick_log(
    logs: &[(std::path::PathBuf, SystemTime)],
    pid: u32,
    started: SystemTime,
    taken: impl Fn(&std::path::PathBuf) -> bool,
) -> Option<std::path::PathBuf> {
    // Seconds from the process start to the log's creation, when that's in the window.
    let offset = |c: &SystemTime| {
        let d = match c.duration_since(started) {
            Ok(after) => after.as_secs() as i64,
            Err(e) => -(e.duration().as_secs() as i64),
        };
        (-10..=90).contains(&d).then_some(d.unsigned_abs())
    };
    let near: Vec<(&std::path::PathBuf, u64)> =
        logs.iter().filter(|(p, _)| !taken(p)).filter_map(|(p, c)| offset(c).map(|d| (p, d))).collect();
    let by_name = near
        .iter()
        .find(|(p, _)| p.file_name().and_then(|n| n.to_str()).and_then(robloxlog::pid_hint) == Some(pid));
    by_name.or_else(|| near.iter().min_by_key(|(_, d)| *d)).map(|(p, _)| (*p).clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_limit_follows_memory() {
        assert_eq!(auto_page_limit(8 * 1024, 4 * 1024), 3);
        assert_eq!(auto_page_limit(16 * 1024, 8 * 1024), 6);
        assert_eq!(auto_page_limit(64 * 1024, 30 * 1024), 12);
        assert_eq!(auto_page_limit(4 * 1024, 2 * 1024), 2);
        assert_eq!(auto_page_limit(32 * 1024, 1024), 2);
    }

    #[test]
    fn logs_are_matched_by_time_even_by_name() {
        let t = |s: u64| UNIX_EPOCH + Duration::from_secs(1_000_000 + s);
        let p = |n: &str| std::path::PathBuf::from(n);
        // pid 0x46BB7 = 289719. An old log with that number in its name
        // (pids are reused) must lose to today's log created right after start.
        let logs = vec![
            (p("x_Player_46BB7_last.log"), t(0)),
            (p("y_Player_00001_last.log"), t(5_002)),
            (p("z_Player_00002_last.log"), t(9_000)),
        ];
        assert_eq!(pick_log(&logs, 0x46BB7, t(5_000), |_| false), Some(p("y_Player_00001_last.log")));
        // In the window, the name wins over a closer creation time.
        let logs = vec![(p("a_Player_00001_last.log"), t(5_001)), (p("b_Player_46BB7_last.log"), t(5_004))];
        assert_eq!(pick_log(&logs, 0x46BB7, t(5_000), |_| false), Some(p("b_Player_46BB7_last.log")));
        // Taken or rejected logs are skipped; nothing in the window, nothing.
        assert_eq!(pick_log(&logs, 0x46BB7, t(5_000), |x| x == &p("b_Player_46BB7_last.log")), Some(p("a_Player_00001_last.log")));
        assert_eq!(pick_log(&logs, 1, t(1), |_| false), None);
    }

    #[test]
    fn prefs_fill_in_defaults() {
        let p: Prefs = serde_json::from_str(r#"{"idleEnd":true,"onKick":"end"}"#).unwrap();
        assert!(p.idle_end);
        assert_eq!(p.on_kick, Action::End);
        assert_eq!(p.idle_minutes, 20);
        assert_eq!(p.account_zoom, 0.8);
    }
}
