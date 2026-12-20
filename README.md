<div align="center">
  <img src="app/src-tauri/icons/icon.png" alt="Irish logo" width="84" height="84" />
  <h1>Irish</h1>
  <p>
    <strong>A Windows multi-account and server hub for Roblox.</strong><br />
    Keep multiple Roblox accounts signed in, browse and score public servers, and launch any account directly into the exact server you pick.
  </p>
  <p>
    Built with Rust, Tauri v2, React, TypeScript, and Tailwind CSS.
  </p>
</div>

> **Disclaimer.** Irish is an unofficial tool and is not affiliated with Roblox Corporation. Roblox does not officially support running several clients at once, and individual games have their own rules about alternate accounts. **Your accounts can be warned, restricted, or banned. Use at your own risk; the authors are not responsible for anything that happens to your accounts.**

<p align="center">
  <img src="docs/images/servers-overview.png" alt="Irish server browser, account sidebar, and activity panel" width="100%" />
</p>

## Highlights

- **Isolated per-account sessions** — Each Roblox account runs in its own child WebView2 profile inside one tabbed window. Cookies and passwords stay inside `roblox.com` and never leave the browser profile.
- **RBX Server Manager browser & scoring** — 4-column responsive server tiles with ping grade badges, fill bars, FPS, short server codes (`3314-4076`), friend highlights, and a slide-over Server Inspector showing latency health, open capacity, and match fit scores.
- **Ticketed exact-server launches** — Obtains a one-time authentication ticket from each account's own `roblox.com` tab and builds a `roblox-player:` link, even converting ticketless `roblox://` links so joins always start as the chosen account.
- **Adaptive multi-instance lock** — Holds `ROBLOX_singletonMutex` / `ROBLOX_singletonEvent` on a dedicated thread with automatic fallback across three lock methods (`Standard`, `Event as mutex`, `Mutex only`) and support for Roblox, Bloxstrap, and Fishstrap.
- **Clients Monitor Wall** — Live Windows DWM thumbnail previews of every running Roblox window, window naming (`Roblox · <account>`), window parking just off-screen, grid tiling, taskbar button hiding, and one-click focus or process termination.
- **Client watchdog** — Reads each client's own Roblox log to see joins, idle kicks (278), game kicks (267/268) and lost connections (277). It can end a client instead of leaving it stuck on the error screen, and can end clients that got no input for 20 + 1 minutes.
- **Analytics** — Line graphs of CPU, memory and network, memory and CPU per client, and a side-by-side comparison of the games you played. Open it from Settings and close it like a tab.
- **Light on memory** — Only the most recently used account pages stay loaded; how many depends on your RAM (never fewer than 2). Account pages open at 80% zoom (adjustable).
- **10 Themes & Workbench UI** — Ships with all 10 RBX Server Manager themes (`Workbench`, `Cyber Neon`, `Emerald`, `Synthwave`, `Sakura`, `Solar Flare`, `Ocean Abyss`, `Dracula`, `Monochrome`, `Clean Light`), custom accents, and scalable UI zoom.

<p align="center">
  <img src="docs/images/server-inspector.png" alt="Irish Server Inspector drawer with connection breakdown and details" width="49%" />
  <img src="docs/images/settings-multi-instance.png" alt="Irish Settings and Multi-instance configuration" width="49%" />
</p>

<p align="center">
  <img src="docs/images/clients-watchdog.png" alt="Clients tab: each client shows its game, idle time and any kick or disconnect" width="49%" />
  <img src="docs/images/analytics.png" alt="Analytics tab with CPU, memory, network and per-client line graphs" width="49%" />
</p>

---

## Installation (Windows 10 / 11 x64)

### Option 1: Windows Installer (`.msi`) — Recommended

Download `Irish-<version>-x64.msi` from Releases (or build it yourself below) and double-click it.

When installed, Irish is **immediately ready to use**:
- Installs `Irish.exe` (a release build with the UI and Geist fonts embedded, no console window) alongside `WebView2Loader.dll` into `C:\Program Files\Irish\` (customizable in the setup wizard).
- Checks the Windows Registry for the **Microsoft Edge WebView2 Runtime** and silently installs it automatically if missing.
- Creates **Start Menu** and **Desktop** shortcuts and offers to launch Irish right when setup finishes.
- Cleanly closes any running `Irish.exe` instance during upgrades or uninstalls via **Installed Apps** / **Programs and Features** (while preserving your saved account profiles under `%LOCALAPPDATA%\dev.hanazono.irish`).

> **Note:** You still need Roblox installed normally (official Roblox client, **Bloxstrap**, or **Fishstrap**) to launch into games.

### Option 2: Build from Source or Build the `.msi` Installer

Everything needed to build from source lives inside a hidden **`.toolchain\`** folder inside the repository (Rust `x86_64-pc-windows-gnu`, portable WinLibs GCC, Node.js LTS, and WiX Toolset v3.14). Nothing is added to your system `PATH` or installed globally.

0. Clone or place the repository in any folder, on any drive. You can move it later too:
   - If the path has a space (MinGW GCC can't link from those), the scripts work through a link without one, such as `D:\.irish-links\rbx-hub`. It's a directory junction: it takes no space and needs no admin rights. (FAT32/exFAT drives can't hold junctions; there, use a path without spaces.)
   - After a move, the first build clears the old `target\` once (build scripts remember absolute paths) and rebuilds from scratch.
   - To keep the build tools somewhere else (for example on a bigger drive), set the `IRISH_TOOLCHAIN` environment variable to that folder before running `setup.cmd`; every script uses it. Without `.toolchain\` or `IRISH_TOOLCHAIN`, the run scripts fall back to the Rust and Node.js installed on the PC (the `.msi` build still needs the project's own tools).
1. Double-click **`setup.cmd`** (~600 MB download; already-installed components are skipped).
2. Choose either:
   - **`run-app.cmd`** — Installs UI packages if needed, builds `app/dist`, and starts Irish directly.
   - **`build-msi.cmd`** — Builds the production UI and release binary (`cargo build --release -p irish --features custom-protocol`, so the UI is served from inside the exe), verifies PE DLL imports via `objdump`, automatically caches portable **WiX Toolset v3.14** and the signed **Microsoft Edge WebView2 Evergreen Bootstrapper** into `.toolchain\`, compiles `tools/wix/irish.wxs.template`, and outputs a ready-to-use **`dist\Irish-<version>-x64.msi`**.

Useful helper scripts:
- `.\rcargo.cmd <args>` — Run Cargo using `.toolchain\` (for example `.\rcargo.cmd test --workspace`).
- `.\rnpm.cmd <args>` — Run npm in `app\` using `.toolchain\`.
- `.\build-msi.cmd -Test` — Run TypeScript typecheck and Rust workspace tests before building the `.msi` (`-SkipBuild` and `-SkipWebView2` flags are also supported in `tools\build-msi.ps1`).
- `.\uninstall.cmd` — Removes `.toolchain\`, `target\`, `dist\`, `app\node_modules\` and `app\dist\`, then asks separately before deleting Irish's saved logins in `%LOCALAPPDATA%` (an installed copy of Irish uses the same logins).

---

## Using Irish

- **Window & Settings.** Opens maximized with a custom title bar (drag to move, double-click to maximize). Click the gear icon for **Settings**: 10 color themes, accent color, interface zoom (`80%–120%`), joining behavior, multi-instance configuration, server cache & re-check timers, and data clearing.
- **Sidebar.** The panel button at the top left hides or shows the accounts & games sidebar. Both lists scroll, the games list never takes more than 40% of the height, and each gets a search box once it has more than 3 entries.
- **Accounts.** Click **+** in the sidebar to open a *Sign in* tab on `roblox.com`. Once you sign in, the tab closes automatically and saves the account with its display name, `@username`, avatar, and a distinct color. Double-click an account to open its `roblox.com` tab.
- **Tray & notifications.** Pressing the window's close button asks whether to **keep Irish in the tray** (it keeps watching clients and runs presets, hotkeys and notifications) or **quit Irish**; tick *Don't ask again* or set it in **Settings → Background & notifications**. Roblox clients stay open either way. Opening Irish again while it runs brings back the running copy instead of starting a second one. Left-click the tray icon to bring Irish back; right-click it to start a launch preset, park or bring back all Roblox windows, or quit. *Start with Windows* adds Irish to this Windows user's startup programs, starting in the tray. Uninstalling Irish removes that entry again for the user who uninstalls. Windows notifications pop up when a client is idle-kicked, kicked, loses its connection or gets ended (by default only while Irish isn't the window in front).
- **Global hotkeys.** **Settings → Hotkeys** (off by default): next Roblox window (cycles through them), the primary account's window, park all / bring all back, and show or hide Irish. Click a box and press the combination; defaults are Ctrl+Alt+N, P, H and I.
- **Buttons vs. right-click.** The sidebar (accounts, games, presets) uses selection and right-click menus, because those lists are about picking and organising. Everything you do while playing is a button: server tiles, Saved & recent and client cards have no right-click menu. Irish turns off the browser's own right-click menu everywhere except text fields (where it gives cut, copy and paste).
- **Selecting accounts = who plays.** Click to select one, **Ctrl+click** to add or remove one, **Shift+click** to select a range (Ctrl+Shift+click adds a range), **Ctrl+A** for all, **Esc** to clear. Irish keeps the order you picked them in: the first one is the **primary** (gold star; used for server lists, friends and the primary-window hotkey) and the others show their join order. With the join bar on **Selected**, the selected accounts join in that order. If you clear the selection, the last picked account stays the primary (outlined star), so Refresh, friends and joining keep working with it. Double-click opens an account's `roblox.com` tab. Right-click acts on the selection:
  - **Join *game* together** — joins them to the game loaded in Servers, into a public server with room for all of them (the fullest one that fits), one after another with your gap.
  - **Rejoin last server(s)** — Irish remembers the server each account was last in (from its client's log, or its last join) and sends accounts without a running client back there.
  - **Save as launch preset…** — pick a game (loaded or saved), a name and the gap. Presets appear in the sidebar and the tray menu; the play button starts one, and right-click renames or deletes it.
  - **Open roblox.com tab**, **Show Roblox window** and **Tags & note…** for one account; **Add a tag…** / **Remove tag** for several. Tags (main, farm, trading…) show under the name, the search box finds them and notes, and **Group** in the join bar joins every signed-in account with a tag.
  - **Remove** asks for a second click, because it also deletes the saved logins.
- **Games** also use right-click: load servers, copy the Place ID, remove.
- **Account page bar.** Above every account's `roblox.com` page: back, forward, reload, home, and the page's address (click it to copy).
- **Game pull tab.** On a game's page, a small closed tab appears on the right edge of the page itself; press it to slide out the game's name, its **Place ID** (click to copy), **Servers** (loads that game's server list in Irish) and **Save game** (adds it to Games; shows *Saved* if it's already there). Press the tab or its arrow to slide it in and out; a click anywhere else on the page slides it back. On any other page it's gone. It's drawn inside the page in its own shadow DOM, so Roblox's page and the tab don't affect each other, and its buttons reach Irish only through a navigation Irish catches and cancels (account pages still get no access to Irish's commands).
- **Export & import accounts.** **Settings → Export & import accounts** writes the chosen accounts to a password-protected `.irish` file in Downloads, and imports such a file on this PC or another. Each imported account is checked with `roblox.com` before it's kept; Roblox's Account Session Protection may sign out a login used from another network or country, and then Irish asks you to sign that account in again. Accounts already in Irish are skipped.
- **Games.** Save Place IDs in the bottom of the sidebar; Irish fetches each game's real name and icon. Click any saved game to load its server list.
- **Tabs & Memory.** One window holds the **Servers** tab, **Clients** tab, optional **Settings** tab, and any open account tabs (mouse-wheel or drag to scroll the tab strip). Closing an account tab keeps its saved login. Turn off *Account tabs in the tab bar* to show only the account you're looking at. Hidden account pages enter WebView2 low-memory mode; the most recently used ones stay loaded so switching back is instant (Auto keeps about an eighth of your RAM's worth, 2 to 12 pages, and only 2 when memory is low; or pick a number in **Settings → Memory**). Pages unused for 30 minutes close and reopen on demand. Account pages open at 80% zoom (**Settings → Appearance**).
- **Joining.** Choose **Selected** (the accounts selected in the sidebar, in pick order), **All accounts** (everyone signed in, primary first) or a tag **Group**, waiting the configured delay between launches. An account that already has a Roblox client open is skipped (a second client would make Roblox disconnect the first); end that client first to move it. You can join from any server tile, the Server Inspector drawer, a friend's entry, or by pasting a full 36-character Job ID. If a join fails (for example, an account is signed out), Irish opens that account's tab.
- **Server List, Filters & Friends.** Requests 50 servers at a time, paced at least 1.2 s apart (and routed through your primary account's `roblox.com` tab when signed in to avoid strict anonymous limits). If Roblox returns HTTP 429, Irish honors `Retry-After` (or backs off automatically) and shows a live countdown. One button holds sort and filters (it shows how many filters are on): sort by **Most players**, **Fewest** or **Lowest ping**; show only **ping under 100 ms**, **2+ free slots** or **servers with friends** (lists in-game friends with a direct Join button when privacy allows). On a server tile, click for details or the play button to join; hovering a tile also shows **Copy Job ID**, **Copy join link** and **Save/Unsave**. In **Saved & recent**, click a server to join it; each row has buttons for Copy Job ID, Copy join link, Save/Unsave and (for recent ones) Forget.
- **How many servers to load.** **Settings → Servers → Servers to load per game** caps the list (50 to 5,000, default 2,000) or loads *all* of them with *No limit*. The first 50 show right away; the rest load in the background, about 1.2 s per 50.
- **Cache & Watchlist.** Full server lists are cached per game/sort for 5 minutes (configurable) and reopened automatically at startup. Bookmark servers to save them; saved servers and the last 8 joined servers are checked every 30 seconds (up to 200 servers per check, paused during rate-limit cooldowns).
- **Clients Monitor Wall.** The **Clients** tab shows live Windows DWM previews of all running Roblox windows, matched to the account launched just before each process started, with PID, uptime, memory usage, and state. Click a preview to bring that window up. Live previews are hidden while a dialog is open over them, because Windows draws them on top of everything. Each card has **Bring up**, **Park / Bring back** (parking moves it just off-screen, so the preview stays live) and **End process** (click twice to confirm), plus small **Minimize** and **Open roblox.com tab** buttons by its state. The toolbar keeps **Park all / Bring all back**, **Tile on screen**, **Hide from taskbar** and naming windows `Roblox · <account>`.
- **Multi-instance.** Held automatically on startup on a dedicated thread before any client opens:
  - **Auto** (default) tries *Standard*, then *Event as mutex*, then *Mutex only*, watching new clients for 40 s and demoting a method if Roblox closes a second client before its window opens.
  - If a Roblox client was already running before Irish started, Irish waits and automatically takes the lock as soon as all clients close.
  - If another tool holds the lock (such as Fishstrap with multi-instance enabled or MultiBloxy), Irish reports it and stays compatible.
  - **Start Roblox** routes launches via *Auto* (registered URI handler with `RobloxPlayerBeta.exe` fallback), *Launcher* (Roblox / Bloxstrap / Fishstrap), or *Direct* (newest `RobloxPlayerBeta.exe` in `Fishstrap`, `Bloxstrap`, or `Roblox` `Versions` folders).
  - Test lock methods or launcher detection standalone via CLI: `.\rcargo.cmd run -p multi-instance -- hold auto` (or `standard`, `event-as-mutex`, `mutex-only`) and `... -- launcher`.
- **Client watchdog.** Every client card on the Clients tab shows where it is (joining, in game, menu), its idle time, and any disconnect with Roblox's code and message. In **Settings → Client watchdog** choose, for idle kicks, game kicks and lost connections, whether Irish just shows it or ends the process (after a short wait so you can read it). *End clients left idle* ends a client with no input for the idle limit plus a buffer (20 + 1 min by default).
  - What counts as activity: Roblox kicks after about 20 minutes without keyboard or mouse input to the client; moving the character from a script doesn't reset it. Irish's idle clock counts keys and clicks while a Roblox window is in front and mouse movement over it. It can't see controller input, so leave idle ending off if you play with a controller. Focusing a client from Irish gives it 2 more minutes.
  - How it knows: each client's log in `%LOCALAPPDATA%\Roblox\logs` (the same files Bloxstrap's activity tracking reads), matched to the process by when it was created. This works with the official client, Bloxstrap and Fishstrap.
- **Analytics.** **Settings → Analytics → Open Analytics** opens a closable tab: CPU, memory and network for the whole PC, memory and CPU per Roblox client (colored by account), and a table comparing games by time played, average and peak memory, CPU and disconnects. Irish samples every 2 s and keeps the last hour; nothing leaves your PC. Roblox doesn't expose frame rate to other programs, so there's no FPS graph.
- **Refreshing.** The Load/Refresh button stays disabled until the current load (including the background full-list load) finishes.
- **Activity.** Resizable terminal-style log docked at the bottom; toggle it anytime from the status bar.

---

## Project Layout

```
app/                    Irish desktop application
  src/                  React 19 + TypeScript + Vite + Tailwind CSS v4 UI
  src-tauri/            Tauri v2 Rust backend: multi-webview tabs, ticketed joins, DWM/COM
crates/rbx-core/        Shared Rust core: multi-instance lock, Roblox APIs, client management
spikes/multi-instance/  Standalone CLI spike (`run-spike1.cmd`) for lock & launcher testing
tools/                  Toolchain setup (`setup.ps1`), env helper, and MSI builder (`build-msi.ps1`, `wix/`)
docs/images/            README screenshots
```

---

## Security & Privacy Notes

- Irish never stores passwords and only reads cookies when you export accounts: then each chosen account's `roblox.com` cookies go into the export file, encrypted with AES-256-GCM using a key derived from your password with Argon2id (19 MiB, 2 passes). The file is useless without the password and as powerful as the accounts' logins with it; Irish never writes those cookies anywhere unencrypted.
- Otherwise Irish doesn't read cookies. Account identity, friend presence, and login tickets are requested inside each account's own `roblox.com` WebView2 tab; Rust only receives the returned user ID/names, presence list, or one-time launch ticket.
- Each account's browser state lives in its own WebView2 data directory under `%LOCALAPPDATA%\dev.hanazono.irish\profiles`. **Never share that folder.**
- One-time `roblox-player:` launch URIs contain a short-lived authentication ticket and are passed directly to Windows/Roblox without ever being logged or written to disk.
- `capabilities/main.json` and `require_main` restrict all Tauri IPC commands exclusively to the `main` UI webview; child account tabs loading `roblox.com` have zero access to Irish commands.
- WebView2's `LaunchingExternalUriScheme` handler only auto-confirms `roblox-player:` and `roblox:` URIs initiated from `https://*.roblox.com`.

---

## Research, Inspirations & Credits

Irish builds on open-source community tools, documented Windows/Roblox behaviors, and prior projects:

### Author & Contributors
- **Created by** **HanazonoArchive** (Jay Mark Agsoy) — <https://github.com/HanazonoArchive/Irish>
- **Contribution:** Product concept, design direction, every feature decision, real-world testing across Windows and Roblox accounts, and bug reporting by **HanazonoArchive**. Code written with AI assistance, directed and reviewed by **HanazonoArchive**.
- **AI Assistance:** Built with **Claude** by [Anthropic](https://www.anthropic.com/).

### Project & Design Inspirations
- **[paraiso3d/roblox-accounts](https://github.com/paraiso3d/roblox-accounts)** by **paraiso3d** — Special credit for the foundational idea of running multiple Roblox accounts concurrently using per-account isolated WebView logins and a singleton lock, which Irish grew out of.
- **[HanazonoArchive/RBX-Server-Manager](https://github.com/HanazonoArchive/RBX-Server-Manager)** — Server explorer architecture, dotted server tile layout, server inspector panel, latency/capacity/match scoring formulas, ping grade thresholds, and all 10 color themes (`Workbench` through `Clean Light`).
- **[HanazonoArchive/SwitchNext](https://github.com/HanazonoArchive/SwitchNext)** — Dark workbench interface styling.

### Multi-Instance, Launcher & Protocol Research
- **[MultiBlox](https://github.com/luxbiter/multiblox)** (luxbiter) & **[RIFT](https://riftgg.com/roblox-multi-instance/)** — *Standard* multi-instance method, holding the objects on a dedicated thread because mutex ownership is per-thread, and abandoned-lock recovery: holding `ROBLOX_singletonMutex` as an owned mutex and `ROBLOX_singletonEvent` as a manual-reset non-signalled event (`crates/rbx-core/src/instance.rs`).
- **[MultiBloxy](https://github.com/Zgoly/MultiBloxy)** (Zgoly) — *Event as mutex* fallback method: holding both `ROBLOX_singletonMutex` and `ROBLOX_singletonEvent` as mutexes so the client's event check receives a handle-type error (`ERROR_INVALID_HANDLE`).
- **[Fishstrap](https://github.com/fishstrap/fishstrap)** & **Roblox Account Manager** — *Mutex only* method; Fishstrap's multi-instance watcher holding `ROBLOX_singletonMutex` (documented on [DeepWiki](https://deepwiki.com/fishstrap/fishstrap/6.2-multi-instance-management)); RIFT's comparison table of which tools hold which objects (`ROBLOX_singletonMutex` alone) and multi-instance watcher coexistence behavior.
- **[Bloxstrap](https://github.com/bloxstraplabs/bloxstrap)** — [v2.10.0 release notes](https://bloxstraplabs.com/versions/2.10.0) (multi-instance option removed because Roblox broke it), and the wiki page [*A deep dive on how the Roblox bootstrapper works*](https://github.com/pizzaboxer/bloxstrap/wiki/A-deep-dive-on-how-the-Roblox-bootstrapper-works) (install layout under `Versions`, and launch links passed to `RobloxPlayerBeta.exe` unchanged since March 2024).
- **Bloxstrap** & **Fishstrap** — Custom launcher detection via `roblox-player\shell\open\command` registry keys, `Versions` directory resolution, and post-March 2024 `RobloxPlayerBeta.exe` direct URI argument compatibility (`crates/rbx-core/src/player.rs`).
- **Roblox Authentication Ticket & URI Protocol** — Handling `POST https://auth.roblox.com/v1/authentication-ticket` (`x-csrf-token` retry, JSON `{}` body to avoid HTTP 415, same-site `auth.roblox.com` fallback when CORS blocks cross-site `RBXAuthenticationNegotiation`) and re-ticketed `roblox://experiences/start` interception (`app/src-tauri/src/webjs.rs`, `crates/rbx-core/src/launch.rs`).
- **Client watchdog research** — Log lines Irish follows come from Bloxstrap's [`ActivityWatcher.cs`](https://github.com/bloxstraplabs/bloxstrap/blob/main/Bloxstrap/Integrations/ActivityWatcher.cs) (`! Joining game`, `Replicator created`, `leaveUGCGameInternal`, and finding the newest Player log right after launch) and from client logs posted in the Roblox DevForum thread [*Roblox silently loses connection without notice*](https://devforum.roblox.com/t/roblox-silently-loses-connection-without-notice-or-rejoin-option/2474415) and [vinegarhq/sober#1621](https://github.com/vinegarhq/sober/issues/1621) (`Sending disconnect with reason`, `Lost connection with reason`, `Connection lost - Cannot contact server`). The 20-minute idle rule and what resets it come from DevForum threads such as [*Wait time to kick idle players*](https://devforum.roblox.com/t/wait-time-to-kick-idle-players/935173), [*Anti AFK kick system*](https://devforum.roblox.com/t/anti-afk-kick-system/3119216) and [*Turning off 20 minute disconnect*](https://devforum.roblox.com/t/turning-off-20-minute-disconnect/865750). Disconnect codes (267 kick, 277 lost connection, 278 idle) follow Roblox staff's explanation in [this DevForum reply](https://devforum.roblox.com/t/constant-random-disconnecting-upon-game-join-attempt-followed-by-false-device-launch-message/3364409) and community code lists such as [Bloxodes](https://bloxodes.com/catalog/roblox-errors-and-fixes).
- **Roblox Public Web APIs** — Server listings (`games.roblox.com`), universe & place metadata (`apis.roblox.com`), icons and avatar headshots (`thumbnails.roblox.com`), and authenticated friends/presence (`users.roblox.com`, `friends.roblox.com`, `presence.roblox.com`).

### Account Export Research

- **Roblox DevForum** — [*Introducing Account Session Protection*](https://devforum.roblox.com/t/introducing-account-session-protection/2668306) and [*IP Changes Invalidate Cookie*](https://devforum.roblox.com/t/ip-changes-invalidate-cookie/1700515) (sessions moved to another region can be signed out, which is why imports are checked), and [*Upcoming .ROBLOSECURITY Cookie Format Changes*](https://devforum.roblox.com/t/upcoming-roblosecurity-cookie-format-changes/4328913) (Roblox can refresh the cookie, so exports are best made right before you move).
- **Tauri** — `Webview::cookies_for_url` / `set_cookie`, used off the UI thread as Tauri's docs advise for WebView2; **RustCrypto** `aes-gcm` and `argon2` for the file's encryption.

### Platform APIs, Libraries & Tooling
- **Microsoft Edge WebView2 COM APIs** — `ICoreWebView2_18::LaunchingExternalUriScheme` (origin-checked external protocol handling), `ICoreWebView2_19::SetMemoryUsageTargetLevel` (low-memory mode for background accounts), and the Microsoft Edge WebView2 Evergreen Bootstrapper (`webview2-com`, `WebView2Loader.dll`).
- **Windows Desktop & Shell APIs** — `GetLastInputInfo`, `GetForegroundWindow` and `WindowFromPoint` for the per-client idle clock; Desktop Window Manager (`DwmRegisterThumbnail`, `DwmUpdateThumbnailProperties`, `DwmQueryThumbnailSourceSize`) for live window previews, `ITaskbarList` (`DeleteTab` / `AddTab`) for taskbar hiding, Win32 kernel synchronization (`CreateMutexW`, `CreateEventW`, `WaitForSingleObject`), and window management (`EnumWindows`, `SetWindowPos`, `SetWindowTextW`) via `windows` and `windows-sys`.
- **Charts** — The Analytics graphs follow a data-visualization method (fixed series colors, one axis per chart, crosshair readout) and are drawn as plain SVG, no chart library.
- **Application Stack** — [Tauri v2](https://tauri.app/), Rust, React, TypeScript, Tailwind CSS v4, Vite, and the [Geist](https://vercel.com/font) font family (`@fontsource-variable/geist`, `@fontsource-variable/geist-mono`).
- **Rust Crates** — `tauri`, `rbx-core`, `webview2-com`, `windows`, `windows-sys`, `windows-core`, `tokio`, `reqwest` (`rustls-tls`), `serde`, `serde_json`, `sysinfo`, `thiserror`, `open`.
- **Portable Build & Installer Toolchain** — Rust (`x86_64-pc-windows-gnu`), [WinLibs MinGW-w64](https://winlibs.com/) by Brecht Sanders, [Node.js](https://nodejs.org/), and [WiX Toolset v3.14](https://wixtoolset.org/).

---

Irish is unofficial, MIT-licensed, and not affiliated with Roblox Corporation.
