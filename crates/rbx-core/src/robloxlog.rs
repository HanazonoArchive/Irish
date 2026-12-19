//! Reading the Roblox client's own log files.
//!
//! Every client writes a log to `%LOCALAPPDATA%\Roblox\logs`, named like
//! `0.655.0.6551095_20250115T030919Z_Player_46BB7_last.log`. Bloxstrap's
//! activity tracking reads the same files; the lines matched here come from
//! it and from client logs people posted on the Roblox DevForum:
//!
//! * `[FLog::Output] ! Joining game '<job id>' place <place id> at <ip>`
//! * `[FLog::Network] Replicator created: …`             (in the server)
//! * `[FLog::Network] Sending disconnect with reason: <code>`
//! * `[FLog::Network] Lost connection with reason: <message>`
//! * `[FLog::Network] Connection lost - Cannot contact server/client`
//! * `[FLog::SingleSurfaceApp] leaveUGCGameInternal`      (left the game)
//!
//! Codes follow Roblox's disconnect error codes: 278 is the 20-minute idle
//! kick, 267/268 a kick, 277/266 a lost connection, 285 the player leaving.

use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LogEvent {
    Joining { job: String, place: u64 },
    Joined,
    Disconnect { code: Option<u32>, message: Option<String> },
    Left,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Disconnect {
    /// Roblox's 20-minute idle kick (278).
    Idle,
    /// Kicked by the game or the server (267, 268…).
    Kicked,
    /// The connection dropped (277, 266…).
    Lost,
    /// The player left or teleported (285). Not a problem.
    Left,
    Other,
}

/// Sort a disconnect by its code first, then by its message.
pub fn classify(code: Option<u32>, message: Option<&str>) -> Disconnect {
    match code {
        Some(278) => return Disconnect::Idle,
        Some(267) | Some(268) | Some(273) => return Disconnect::Kicked,
        Some(277) | Some(266) | Some(279) => return Disconnect::Lost,
        Some(285) => return Disconnect::Left,
        _ => {}
    }
    let m = message.unwrap_or("").to_ascii_lowercase();
    if m.contains("idle") {
        Disconnect::Idle
    } else if m.contains("kick") {
        Disconnect::Kicked
    } else if m.contains("lost connection") || m.contains("connection lost") || m.contains("cannot contact") || m.contains("timed out")
    {
        Disconnect::Lost
    } else {
        Disconnect::Other
    }
}

fn after<'a>(line: &'a str, marker: &str) -> Option<&'a str> {
    line.find(marker).map(|i| line[i + marker.len()..].trim())
}

/// Read one log line. Lines look like
/// `2025-01-26T11:04:01.006Z,3479.006104,2b3c,7 [FLog::Network] Sending disconnect with reason: 285`.
pub fn parse_line(line: &str) -> Option<LogEvent> {
    if let Some(rest) = after(line, "[FLog::Output] ! Joining game '") {
        let (job, rest) = rest.split_once('\'')?;
        let place = after(rest, "place ")?.split_whitespace().next()?.parse().ok()?;
        return Some(LogEvent::Joining { job: job.to_string(), place });
    }
    if line.contains("[FLog::Network] Replicator created") {
        return Some(LogEvent::Joined);
    }
    if let Some(rest) = after(line, "Sending disconnect with reason:") {
        let code = rest.split(|c: char| !c.is_ascii_digit()).next().and_then(|d| d.parse().ok());
        return Some(LogEvent::Disconnect { code, message: None });
    }
    if let Some(rest) = after(line, "Lost connection with reason:") {
        return Some(LogEvent::Disconnect { code: None, message: Some(rest.to_string()) });
    }
    if line.contains("Connection lost - Cannot contact server") {
        return Some(LogEvent::Disconnect { code: Some(277), message: None });
    }
    if line.contains("[FLog::SingleSurfaceApp] leaveUGCGameInternal") {
        return Some(LogEvent::Left);
    }
    None
}

pub fn logs_dir() -> Option<PathBuf> {
    let d = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Roblox").join("logs");
    d.is_dir().then_some(d)
}

/// The hex number after `_Player_` in a log's name. It may be the process
/// id; Irish only uses it as a tie-breaker, next to creation time.
pub fn pid_hint(name: &str) -> Option<u32> {
    let rest = &name[name.find("_Player_")? + "_Player_".len()..];
    let hex: String = rest.chars().take_while(|c| c.is_ascii_hexdigit()).collect();
    u32::from_str_radix(&hex, 16).ok()
}

/// Player logs in `dir`, newest first, with when they were created.
pub fn player_logs(dir: &Path) -> Vec<(PathBuf, SystemTime)> {
    let Ok(entries) = std::fs::read_dir(dir) else { return vec![] };
    let mut out: Vec<(PathBuf, SystemTime)> = entries
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains("_Player_"))
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            Some((e.path(), m.created().or_else(|_| m.modified()).ok()?))
        })
        .collect();
    out.sort_by(|a, b| b.1.cmp(&a.1));
    out
}

/// Follows a log file as Roblox writes it.
pub struct Tail {
    pub path: PathBuf,
    pos: u64,
    partial: String,
}

impl Tail {
    pub fn new(path: PathBuf) -> Self {
        Tail { path, pos: 0, partial: String::new() }
    }

    /// Complete lines written since the last call.
    pub fn read_lines(&mut self) -> Vec<String> {
        let Ok(mut f) = open_shared(&self.path) else { return vec![] };
        let len = f.metadata().map(|m| m.len()).unwrap_or(0);
        if len < self.pos {
            self.pos = 0; // rewritten
        }
        if len == self.pos || f.seek(SeekFrom::Start(self.pos)).is_err() {
            return vec![];
        }
        let mut buf = Vec::new();
        // At most 4 MB per call, so a huge log can't stall the watcher.
        let _ = (&mut f).take(4 << 20).read_to_end(&mut buf);
        self.pos += buf.len() as u64;
        self.partial.push_str(&String::from_utf8_lossy(&buf));
        let mut lines: Vec<String> = self.partial.split('\n').map(|l| l.trim_end_matches('\r').to_string()).collect();
        self.partial = lines.pop().unwrap_or_default();
        lines
    }
}

/// Open for reading while Roblox keeps writing.
fn open_shared(path: &Path) -> std::io::Result<std::fs::File> {
    let mut o = std::fs::OpenOptions::new();
    o.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
        o.share_mode(0x1 | 0x2 | 0x4);
    }
    o.open(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_lines_we_use() {
        let j = "2025-01-01T00:00:00.000Z,1.0,1be0,6 [FLog::Output] ! Joining game '0a1b2c3d-1111-2222-3333-444455556666' place 13822889 at 10.0.0.1";
        assert_eq!(
            parse_line(j),
            Some(LogEvent::Joining { job: "0a1b2c3d-1111-2222-3333-444455556666".into(), place: 13822889 })
        );
        let d = "2025-01-26T11:04:01.006Z,3479.006104,2b3c,7 [FLog::Network] Sending disconnect with reason: 285";
        assert_eq!(parse_line(d), Some(LogEvent::Disconnect { code: Some(285), message: None }));
        let l = "2026-01-19T04:35:47.008Z,236.008423,4686e6c0,7,Warning [FLog::Network] Lost connection with reason: Lost connection to the game server, please reconnect";
        match parse_line(l) {
            Some(LogEvent::Disconnect { code: None, message: Some(m) }) => assert!(m.starts_with("Lost connection")),
            other => panic!("{other:?}"),
        }
        assert_eq!(
            parse_line("x,1,2,6 [FLog::SingleSurfaceApp] leaveUGCGameInternal"),
            Some(LogEvent::Left)
        );
        assert_eq!(parse_line("x [FLog::Network] Replicator created: 1"), Some(LogEvent::Joined));
        assert_eq!(parse_line("nothing interesting"), None);
    }

    #[test]
    fn classifies_disconnects() {
        assert_eq!(classify(Some(278), None), Disconnect::Idle);
        assert_eq!(classify(Some(267), None), Disconnect::Kicked);
        assert_eq!(classify(Some(277), None), Disconnect::Lost);
        assert_eq!(classify(Some(285), None), Disconnect::Left);
        assert_eq!(classify(None, Some("You were disconnected for being idle 20 minutes")), Disconnect::Idle);
        assert_eq!(classify(None, Some("You were kicked from this experience: bye")), Disconnect::Kicked);
        assert_eq!(classify(None, Some("Lost connection to the game server, please reconnect")), Disconnect::Lost);
    }

    #[test]
    fn reads_the_pid_hint() {
        assert_eq!(pid_hint("0.655.0.6551095_20250115T030919Z_Player_46BB7_last.log"), Some(0x46BB7));
        assert_eq!(pid_hint("log_123.txt"), None);
    }

    #[test]
    fn tail_returns_only_complete_new_lines() {
        let p = std::env::temp_dir().join(format!("irish-tail-{}.log", std::process::id()));
        std::fs::write(&p, "a\nb\npart").unwrap();
        let mut t = Tail::new(p.clone());
        assert_eq!(t.read_lines(), vec!["a", "b"]);
        use std::io::Write;
        std::fs::OpenOptions::new().append(true).open(&p).unwrap().write_all(b"ial\r\nc\n").unwrap();
        assert_eq!(t.read_lines(), vec!["partial", "c"]);
        assert!(t.read_lines().is_empty());
        std::fs::remove_file(p).unwrap();
    }
}
