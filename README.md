# RBX Hub (spikes)

Working name for the merged Roblox account manager + server manager, written in Rust with Tauri.

This repo is **not the app yet**. It holds three small experiments ("spikes") that prove the risky parts work before we build the real UI. If all three pass, the rest is normal app work.

> **Disclaimer.** Unofficial tool, not affiliated with Roblox. Roblox does not officially support running several clients at once, and games have their own rules about alt accounts. **Your accounts can be warned, restricted or banned. Use at your own risk; the authors are not responsible for anything that happens to your accounts.**

## Layout

```
crates/rbx-core/            shared logic the real app will reuse
  src/instance.rs           multi-instance lock + running-client count
  src/servers.rs            public server list API
  src/launch.rs             join URL, Job ID / account name validation
spikes/multi-instance/      spike 1: command-line test
spikes/accounts-app/        spikes 2 + 3: small Tauri app
  src-tauri/                Rust side
  ui/                       plain HTML/CSS/JS control window (SwitchNext colors)
```

## Setup (Windows 10/11)

Rust is installed **inside this project only**, in a hidden `.toolchain\` folder. Nothing goes on your PATH or into Program Files.

0. Put the project in a folder **with no spaces in its path**, e.g. `C:\dev\rbx-hub`. The portable GCC can't link from paths like `C:\Users\Hanazono Archive\...`.
1. Double-click **`setup.cmd`**. It downloads Rust (~300 MB) and a portable GCC (~250 MB) into `.toolchain\`. Takes a few minutes.
2. Use the `run-*.cmd` files below, or `rcargo.cmd` in place of `cargo` (e.g. `.\rcargo test`).

You also need the WebView2 Runtime, which Windows 11 and most Windows 10 PCs already have, and Roblox installed normally.

**Removing it:** double-click **`uninstall.cmd`**, then delete the project folder. That removes the toolchain, the build output (`target\`, which grows to a few GB) and the spike app's saved logins in `%LOCALAPPDATA%\dev.hanazono.rbxhub.spike`. Deleting the folder alone also works; `uninstall.cmd` just cleans those two outside spots too.

Why the "GNU" flavor of Rust: the usual Windows flavor (MSVC) needs Visual Studio Build Tools, which install system-wide. GNU plus a portable GCC can live entirely in this folder.

## Spike 1: multi-instance

```powershell
run-spike1.cmd
```

1. **Close every Roblox client first.** Then start the command above.
2. It should say `Lock held`.
3. In two different browsers (or one normal + one private window), log in to two accounts and press Play on any game in each.

**Pass:** the count reaches `Roblox clients running: 2` and both games stay open.
**Fail:** the second client closes the first, or one closes itself. That means Roblox changed the check (the names in `instance.rs` are the ones community tools use). Tell me what happened before going further.

Bonus check of the server API:

```powershell
run-servers.cmd 606849621
```

Should print Job IDs with players and ping.

## Spikes 2 + 3: accounts app

```powershell
run-app.cmd
```

First run shows the disclaimer; tick the box to continue. The header shows **LOCK** (`held` is what you want) and **CLIENTS**.

**Spike 2 — one login per account**
1. Type `main` and press **Open**. A window opens on roblox.com. Log in.
2. Type `alt1`, **Open**, log in with a different account.
3. Close the app completely and start it again. Press **Window** on each.

**Pass:** both windows are still logged in, each as its own account. Logins are stored under `%LOCALAPPDATA%\dev.hanazono.rbxhub.spike\profiles\<name>`. **Never share that folder.**

**Spike 3 — join one exact server**
1. Tick both accounts on the left.
2. Enter a Place ID and press **Load servers**. Pick a server with at least 2 free slots and press **Join selected**.
3. Each account's window loads the join page, then Roblox should start. The log shows `launch handed to Roblox ✔` when the app caught the launch itself.

**Pass:** two clients start, and both accounts end up in the *same* server. Check in game (player list) or compare the server ID in Roblox's in-game menu.

Things to note if it doesn't pass:
- If Windows asks "Open Roblox?" instead of the log showing ✔, the launch went around our catch (Roblox started it from inside the page). Write down whether it still landed in the right server; that path can work too.
- If both accounts join *different* servers, the `gameInstanceId` parameter is being ignored and we need another way in.
- If the second launch fails, raise **gap between joins** (Roblox may dislike launches seconds apart).

## Security notes

- The app never reads cookies or passwords. Each account's login lives in its own WebView2 data folder.
- The `roblox-player:` launch URI contains a short-lived login ticket. The app passes it straight to Windows and never logs or stores it.
- Account windows load roblox.com and get **no** access to the app's commands. Only the local `main` window does (see `capabilities/main.json`), and every command checks that too.

## After the spikes

If all three pass: move the UI to Vite + React + Tailwind with SwitchNext's tokens, add SQLite for accounts and favorites, encrypt anything sensitive with DPAPI, then build the real screens.
