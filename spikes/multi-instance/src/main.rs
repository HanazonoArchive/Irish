//! Spike 1. Commands:
//!
//!   rbx-spike hold [method]     take the lock, then print how many clients run
//!   rbx-spike launcher          show what opens Roblox and which client it uses
//!   rbx-spike servers <placeId> print the top public servers for a game
//!
//! method: standard (default), event-as-mutex, mutex-only, or auto.
//!
//! Pass for `hold`: with this running, start Roblox twice from the website
//! (two browsers, two accounts). The count reaches 2 and both stay open.

use rbx_core::instance::{running_clients, Holder, LockState, Method};
use std::time::Duration;

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("hold") => hold(args.get(1)).await,
        Some("launcher") => launcher(),
        Some("servers") => servers(args.get(1)).await,
        _ => {
            eprintln!(
                "usage:\n  rbx-spike hold [standard|event-as-mutex|mutex-only|auto]\n  rbx-spike launcher\n  rbx-spike servers <placeId>"
            );
            std::process::exit(2);
        }
    };
    if let Err(e) = result {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

fn launcher() -> Result<(), String> {
    let info = rbx_core::player::detect();
    println!("Opens roblox-player links: {:?}", info.kind);
    println!("Registered command:        {}", info.command.as_deref().unwrap_or("(none)"));
    println!("Client for direct launch:  {}", info.client.as_deref().unwrap_or("(not found)"));
    Ok(())
}

async fn hold(method: Option<&String>) -> Result<(), String> {
    let order = match method.map(String::as_str) {
        None | Some("standard") => vec![Method::Standard],
        Some("event-as-mutex") => vec![Method::EventAsMutex],
        Some("mutex-only") => vec![Method::MutexOnly],
        Some("auto") => Method::ALL.to_vec(),
        Some(other) => return Err(format!("unknown method {other}")),
    };
    let holder = Holder::start(order);
    let mut last_state = None;
    let mut last = usize::MAX;
    println!("Press Ctrl+C to stop. Closing this ends multi-instance for new clients.\n");
    loop {
        let r = holder.report();
        if last_state != Some(r.state) {
            println!("[{:?}] {}", r.state, r.detail);
            for (m, why) in &r.tried {
                println!("   {}: {why}", m.label());
            }
            last_state = Some(r.state);
            if r.state == LockState::Unsupported {
                return Ok(());
            }
        }
        let n = running_clients();
        if n != last {
            println!("Roblox clients running: {n}");
            last = n;
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

async fn servers(place: Option<&String>) -> Result<(), String> {
    let place_id: u64 = place
        .and_then(|p| p.parse().ok())
        .ok_or("give a numeric Place ID, e.g. rbx-spike servers 606849621")?;
    let client = rbx_core::servers::client();
    let page = rbx_core::servers::public_servers(&client, place_id, None)
        .await
        .map_err(|e| e.to_string())?;

    if page.data.is_empty() {
        println!("No public servers with free slots right now.");
        return Ok(());
    }
    println!("{:<38} {:>9} {:>6}", "Job ID", "players", "ping");
    for s in page.data.iter().take(15) {
        let ping = s.ping.map(|p| format!("{p}ms")).unwrap_or_else(|| "-".into());
        println!("{:<38} {:>4}/{:<4} {:>6}", s.id, s.playing, s.max_players, ping);
    }
    if page.next_page_cursor.is_some() {
        println!("\n(more pages available)");
    }
    Ok(())
}
