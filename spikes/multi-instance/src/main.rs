//! Spike 1. Two commands:
//!
//!   rbx-spike hold              take the lock, then print how many clients run
//!   rbx-spike servers <placeId> print the top public servers for a game
//!
//! Pass for `hold`: with this running, start Roblox twice from the website
//! (two browsers, two accounts). The count reaches 2 and both stay open.

use rbx_core::instance::{running_clients, LockState, MultiInstanceGuard};
use std::time::Duration;

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("hold") => hold().await,
        Some("servers") => servers(args.get(1)).await,
        _ => {
            eprintln!("usage:\n  rbx-spike hold\n  rbx-spike servers <placeId>");
            std::process::exit(2);
        }
    };
    if let Err(e) = result {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

async fn hold() -> Result<(), String> {
    let before = running_clients();
    let guard = MultiInstanceGuard::acquire().map_err(|e| e.to_string())?;
    match guard.state {
        LockState::Held => println!("Lock held. Start as many Roblox clients as you like."),
        LockState::AlreadyTaken => {
            println!(
                "Something created the lock first ({before} Roblox client(s) running).\n\
                 Close every Roblox client, then start this again before opening Roblox."
            );
        }
    }
    println!("Press Ctrl+C to stop. Closing this ends multi-instance for new clients.\n");

    let mut last = usize::MAX;
    loop {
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
