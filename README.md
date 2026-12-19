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
- **10 Themes & Workbench UI** — Ships with all 10 RBX Server Manager themes (`Workbench`, `Cyber Neon`, `Emerald`, `Synthwave`, `Sakura`, `Solar Flare`, `Ocean Abyss`, `Dracula`, `Monochrome`, `Clean Light`), custom accents, and scalable UI zoom.

<p align="center">
  <img src="docs/images/server-inspector.png" alt="Irish Server Inspector drawer with connection breakdown and details" width="49%" />
  <img src="docs/images/settings-multi-instance.png" alt="Irish Settings and Multi-instance configuration" width="49%" />
</p>

---

## Installation (Windows 10 / 11 x64)

### Option 1: Windows Installer (`.msi`) — Recommended

Download `Irish-<version>-x64.msi` from Releases (or build it yourself below) and double-click it.

When installed, Irish is **immediately ready to use**:
- Installs `Irish.exe` (with the UI and Geist fonts embedded) alongside `WebView2Loader.dll` into `C:\Program Files\Irish\` (customizable in the setup wizard).
- Checks the Windows Registry for the **Microsoft Edge WebView2 Runtime** and silently installs it automatically if missing.
- Creates **Start Menu** and **Desktop** shortcuts and offers to launch Irish right when setup finishes.
- Cleanly closes any running `Irish.exe` instance during upgrades or uninstalls via **Installed Apps** / **Programs and Features** (while preserving your saved account profiles under `%LOCALAPPDATA%\dev.hanazono.irish`).

> **Note:** You still need Roblox installed normally (official Roblox client, **Bloxstrap**, or **Fishstrap**) to launch into games.

### Option 2: Build from Source or Build the `.msi` Installer

Everything needed to build from source lives inside a hidden **`.toolchain\`** folder inside the repository (Rust `x86_64-pc-windows-gnu`, portable WinLibs GCC, Node.js LTS, and WiX Toolset v3.14). Nothing is added to your system `PATH` or installed globally.

0. Clone or place the repository in a folder **with no spaces in its path**, e.g. `C:\dev\rbx-hub`. *(Portable MinGW GCC cannot link from paths containing spaces such as `C:\Users\First Last\...`.)*
1. Double-click **`setup.cmd`** (~600 MB download; already-installed components are skipped).
2. Choose either:
   - **`run-app.cmd`** — Installs UI packages if needed, builds `app/dist`, and starts Irish directly.
   - **`build-msi.cmd`** — Builds the production UI and release binary (`cargo build --release -p irish`), verifies PE DLL imports via `objdump`, automatically caches portable **WiX Toolset v3.14** and the signed **Microsoft Edge WebView2 Evergreen Bootstrapper** into `.toolchain\`, compiles `tools/wix/irish.wxs.template`, and outputs a ready-to-use **`dist\Irish-<version>-x64.msi`**.

Useful helper scripts:
- `.\rcargo.cmd <args>` — Run Cargo using `.toolchain\` (for example `.\rcargo.cmd test --workspace`).
- `.\rnpm.cmd <args>` — Run npm in `app\` using `.toolchain\`.
- `.\build-msi.cmd -Test` — Run TypeScript typecheck and Rust workspace tests before building the `.msi` (`-SkipBuild` and `-SkipWebView2` flags are also supported in `tools\build-msi.ps1`).
- `.\uninstall.cmd` — Removes `.toolchain\`, `target\`, `app\node_modules\`, `app\dist\`, and Irish's saved logins in `%LOCALAPPDATA%`.

---

## Using Irish

- **Window & Settings.** Opens maximized with a custom title bar (drag to move, double-click to maximize). Click the gear icon for **Settings**: 10 color themes, accent color, interface zoom (`80%–120%`), joining behavior, multi-instance configuration, server cache & re-check timers, and data clearing.
- **Accounts.** Click **+** in the sidebar to open a *Sign in* tab on `roblox.com`. Once you sign in, the tab closes automatically and saves the account with its display name, `@username`, avatar, and a distinct color. Click an account to set it as **primary** (gold star); double-click or click the tab icon to open its `roblox.com` tab.
- **Games.** Save Place IDs in the bottom of the sidebar; Irish fetches each game's real name and icon. Click any saved game to load its server list.
- **Tabs & Memory.** One window holds the **Servers** tab, **Clients** tab, optional **Settings** tab, and any open account tabs (mouse-wheel or drag to scroll the tab strip). Closing an account tab keeps its saved login. Hidden account tabs enter WebView2 low-memory mode and auto-close after 3 minutes of inactivity, reopening on demand.
- **Joining.** Choose **Primary** or **All accounts** (joins everyone signed in, primary first, waiting the configured delay between launches). You can join from any server tile, the Server Inspector drawer, a friend's entry, or by pasting a full 36-character Job ID. If a join fails (for example, an account is signed out), Irish opens that account's tab.
- **Server List, Filters & Friends.** Requests 50 servers at a time, paced at least 1.2 s apart (and routed through your primary account's `roblox.com` tab when signed in to avoid strict anonymous limits). If Roblox returns HTTP 429, Irish honors `Retry-After` (or backs off automatically) and shows a live countdown. Sort by **Most players**, **Fewest**, or **Lowest ping**; filter by **Ping < 100**, **2+ free**, or **Friends** (lists in-game friends with a direct Join button when privacy allows).
- **Cache & Watchlist.** Full server lists are cached per game/sort for 5 minutes (configurable) and reopened automatically at startup. Bookmark servers to save them; saved servers and the last 8 joined servers are checked every 30 seconds (up to 200 servers per check, paused during rate-limit cooldowns).
- **Clients Monitor Wall.** The **Clients** tab shows live Windows DWM previews of all running Roblox windows, matched to the account launched just before each process started, with PID, uptime, memory usage, and state. Double-click a preview to focus, **Park** windows just off-screen so they stay live in the preview grid, **Tile on screen**, **Hide from taskbar**, rename windows to `Roblox · <account>`, or **End process**.
- **Multi-instance.** Held automatically on startup on a dedicated thread before any client opens:
  - **Auto** (default) tries *Standard*, then *Event as mutex*, then *Mutex only*, watching new clients for 40 s and demoting a method if Roblox closes a second client before its window opens.
  - If a Roblox client was already running before Irish started, Irish waits and automatically takes the lock as soon as all clients close.
  - If another tool holds the lock (such as Fishstrap with multi-instance enabled or MultiBloxy), Irish reports it and stays compatible.
  - **Start Roblox** routes launches via *Auto* (registered URI handler with `RobloxPlayerBeta.exe` fallback), *Launcher* (Roblox / Bloxstrap / Fishstrap), or *Direct* (newest `RobloxPlayerBeta.exe` in `Fishstrap`, `Bloxstrap`, or `Roblox` `Versions` folders).
  - Test lock methods or launcher detection standalone via CLI: `.\rcargo.cmd run -p multi-instance -- hold auto` (or `standard`, `event-as-mutex`, `mutex-only`) and `... -- launcher`.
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

- Irish never reads cookies or stores passwords. Account identity, friend presence, and login tickets are requested inside each account's own `roblox.com` WebView2 tab; Rust only receives the returned user ID/names, presence list, or one-time launch ticket.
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
- **MultiBlox** & **RIFT** — *Standard* multi-instance method: holding `ROBLOX_singletonMutex` as an owned mutex and `ROBLOX_singletonEvent` as a manual-reset non-signalled event (`crates/rbx-core/src/instance.rs`).
- **MultiBloxy** — *Event as mutex* fallback method: holding both `ROBLOX_singletonMutex` and `ROBLOX_singletonEvent` as mutexes so the client's event check receives a handle-type error (`ERROR_INVALID_HANDLE`).
- **Fishstrap** & **Roblox Account Manager** — *Mutex only* method (`ROBLOX_singletonMutex` alone) and multi-instance watcher coexistence behavior.
- **Bloxstrap** & **Fishstrap** — Custom launcher detection via `roblox-player\shell\open\command` registry keys, `Versions` directory resolution, and post-March 2024 `RobloxPlayerBeta.exe` direct URI argument compatibility (`crates/rbx-core/src/player.rs`).
- **Roblox Authentication Ticket & URI Protocol** — Handling `POST https://auth.roblox.com/v1/authentication-ticket` (`x-csrf-token` retry, JSON `{}` body to avoid HTTP 415, same-site `auth.roblox.com` fallback when CORS blocks cross-site `RBXAuthenticationNegotiation`) and re-ticketed `roblox://experiences/start` interception (`app/src-tauri/src/webjs.rs`, `crates/rbx-core/src/launch.rs`).
- **Roblox Public Web APIs** — Server listings (`games.roblox.com`), universe & place metadata (`apis.roblox.com`), icons and avatar headshots (`thumbnails.roblox.com`), and authenticated friends/presence (`users.roblox.com`, `friends.roblox.com`, `presence.roblox.com`).

### Platform APIs, Libraries & Tooling
- **Microsoft Edge WebView2 COM APIs** — `ICoreWebView2_18::LaunchingExternalUriScheme` (origin-checked external protocol handling), `ICoreWebView2_19::SetMemoryUsageTargetLevel` (low-memory mode for background accounts), and the Microsoft Edge WebView2 Evergreen Bootstrapper (`webview2-com`, `WebView2Loader.dll`).
- **Windows Desktop & Shell APIs** — Desktop Window Manager (`DwmRegisterThumbnail`, `DwmUpdateThumbnailProperties`, `DwmQueryThumbnailSourceSize`) for live window previews, `ITaskbarList` (`DeleteTab` / `AddTab`) for taskbar hiding, Win32 kernel synchronization (`CreateMutexW`, `CreateEventW`, `WaitForSingleObject`), and window management (`EnumWindows`, `SetWindowPos`, `SetWindowTextW`) via `windows` and `windows-sys`.
- **Application Stack** — [Tauri v2](https://tauri.app/), Rust, React, TypeScript, Tailwind CSS v4, Vite, and the [Geist](https://vercel.com/font) font family (`@fontsource-variable/geist`, `@fontsource-variable/geist-mono`).
- **Rust Crates** — `tauri`, `rbx-core`, `webview2-com`, `windows`, `windows-sys`, `windows-core`, `tokio`, `reqwest` (`rustls-tls`), `serde`, `serde_json`, `sysinfo`, `thiserror`, `open`.
- **Portable Build & Installer Toolchain** — Rust (`x86_64-pc-windows-gnu`), [WinLibs MinGW-w64](https://winlibs.com/) by Brecht Sanders, [Node.js](https://nodejs.org/), and [WiX Toolset v3.14](https://wixtoolset.org/).

---

Irish is unofficial, MIT-licensed, and not affiliated with Roblox Corporation.
