# Irish

A Roblox account and server hub for Windows: keep several accounts logged in, browse a game's servers, and send your accounts into the exact server you pick. Written in Rust with Tauri, UI in React + Tailwind.

> **Disclaimer.** Unofficial tool, not affiliated with Roblox. Roblox does not officially support running several clients at once, and games have their own rules about alt accounts. **Your accounts can be warned, restricted or banned. Use at your own risk; the authors are not responsible for anything that happens to your accounts.**

## Setup (Windows 10/11)

Every tool is installed **inside this project only**, in a hidden `.toolchain\` folder: Rust, a portable GCC and Node.js. Nothing goes on your PATH or into Program Files.

0. Put the project in a folder **with no spaces in its path**, e.g. `C:\dev\rbx-hub`. The portable GCC can't link from paths like `C:\Users\Hanazono Archive\...`.
1. Double-click **`setup.cmd`** (about 600 MB of downloads; already-installed parts are skipped).
2. Double-click **`run-app.cmd`**. It installs the UI packages on first run, builds the UI, then starts Irish.

You also need the WebView2 Runtime (already on Windows 11 and most Windows 10 PCs) and Roblox installed normally. Bloxstrap and Fishstrap work too: launches go through whichever one you use.

Other commands: `.\rcargo <args>` runs cargo, `.\rnpm <args>` runs npm in `app\`, both with the project's own tools.

**Removing it:** double-click **`uninstall.cmd`**, then delete the folder. That also removes Irish's saved logins in `%LOCALAPPDATA%`.

## Using it

- **Accounts (left).** Press **+** to add one; its tab opens on roblox.com so you can log in once. Click an account to make it your **primary** (gold star). Double-click, or the tab button, to open its roblox.com tab.
- **Tabs.** Everything stays in one window: the Servers tab plus one tab per account you open. Closing a tab keeps the login.
- **Joining.** *Primary account* joins with your primary only. *All accounts* joins with everyone, primary first, waiting the gap between each. Joining works without opening the account's tab.
- **Saved & recent.** Bookmark a server to save it. Saved servers and the last 8 you joined are checked every 30 seconds; ended servers turn gray. **Refresh all** reloads the whole list and re-checks them too. Roblox has no "is this server alive" API, so the check reads the public list; in very big games a server that isn't in the first 1,000 shows as "Not found yet".
- **Activity (right).** What happened, newest first. Hide it from the title bar.

## Layout

```
app/                    the Irish app
  src/                  React UI (Vite + Tailwind 4)
  src-tauri/            Rust side: lock, account webviews, joins, server checks
crates/rbx-core/        shared Rust logic (lock, server API, join helpers)
spikes/multi-instance/  the original command-line spike (run-spike1.cmd)
tools/                  setup and environment scripts
```

## Security notes

- Irish never reads cookies or passwords. Each account's login lives in its own WebView2 data folder under `%LOCALAPPDATA%\dev.hanazono.irish\profiles`. **Never share that folder.**
- The `roblox-player:` launch link contains a short-lived login ticket. Irish passes it straight to Windows and never logs or stores it.
- Account tabs load roblox.com and get **no** access to Irish's commands; only Irish's own UI does (`capabilities/main.json`), and every command checks that too.
