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

- **Window.** Opens maximized, with Irish's own title bar (drag it to move, double-click to maximize). The gear opens **Settings**: the 10 RBX Server Manager themes (Workbench is the default), accent color, interface size, joining and re-check options, and clearing saved data.
- **Accounts.** Press **+**: a *Sign in* tab opens on roblox.com. Log in, and the tab closes itself and the account appears with its Roblox name, avatar and its own color. Close the tab before logging in and nothing is saved. Click an account to make it your **primary** (gold star); double-click or use the tab button to open its roblox.com tab.
- **Games.** Save Place IDs at the bottom of the sidebar; Irish fetches each game's real name and icon. Click one to load its servers.
- **Tabs.** One window: the Servers tab plus a tab per open account. Scroll the tab row with the mouse wheel or drag it. Closing a tab keeps the login.
- **Launching.** Every join starts Roblox *as the chosen account*: Irish gets a one-time login ticket from that account's own roblox.com page (the login cookie never leaves it) and opens Roblox with it. Roblox's newer `roblox://` links carry no login, so on their own the Roblox app would join as whoever it's logged into; Irish swaps those for ticketed links too. Roblox's website also asks the browser before opening Roblox ("This site is trying to open…"). Irish answers that prompt itself for Roblox launch links from roblox.com only, and hands the link to Windows, so it opens Roblox, Bloxstrap or Fishstrap as usual. If a join fails (for example the account is signed out), Irish switches to that account's tab.
- **Joining.** *Primary* joins with your primary account. *All accounts* joins with everyone signed in, primary first, waiting the gap between each. Joining works without opening the account's tab.
- **Server list.** RBX Server Manager tiles, 4 per row, as many rows as fit the window (pages adjust when you resize). Opening Saved & recent pushes the tiles down and Activity floats over them; neither changes the page size. Click a tile for its server panel: ping grade, signals, latency / capacity / match scores, and details. The search bar and filters stay in place; only the list scrolls. Irish asks Roblox for 50 servers at a time, one request at a time, spaced apart; **Next** fetches more only when needed. When a primary account is signed in, server lists are fetched through its roblox.com page (like the site's own Servers tab), which Roblox limits far less than anonymous requests. If Roblox says to slow down, Irish stops asking until the wait is over and shows a countdown.
- **Cache.** A game's full server list is saved for 5 minutes (change it in Settings). Reopening Irish or switching back to that game shows the saved list without asking Roblox, marked "cached"; when it expires, Irish reloads the whole list. **Refresh** always reloads. Irish also reopens the last game you had loaded.
- **Filters.** Sort by most players, fewest players or lowest ping; filter to ping under 100, 2+ free slots, or servers with your primary account's **friends** (Irish asks roblox.com through that account's own tab). Friends in the current game are listed with a Join button when their privacy settings allow it.
- **Saved & recent.** Bookmark a server to save it. Saved servers and the last 8 you joined are re-checked every 30 seconds; ended ones turn gray. **Refresh all** reloads the list and re-checks them too. Roblox has no "is this server alive" API, so Irish reads the public list; checks read at most 200 servers, wait 15 s after start, and pause during a slow-down; in big games a server not in the first 200 shows "Not found yet".
- **Clients.** The **Clients** tab is a monitor wall: a live preview of every running Roblox client (drawn by Windows, like taskbar previews); double-click one to bring that window up. **Park** moves a window just off-screen so it keeps running and updating in its preview; **Hide from taskbar** removes Roblox's taskbar buttons; **End process** ends the client like Task Manager. It lists every running Roblox client and the account it belongs to (matched to the launch just before it started). Focus, minimize or close each one, **Tile windows** to see them all in a grid, or **Minimize all**. Irish names each window "Roblox · <account>" so Alt-Tab and the taskbar show who's who. Accounts that are in a game get a green dot in the sidebar; hover and click the screen icon to jump to their window.
- **Multi-instance.** Roblox normally allows one client. Irish holds the names Roblox checks (`ROBLOX_singletonMutex`, `ROBLOX_singletonEvent`) before any client starts, on a thread of its own, so every later client keeps running. In **Settings → Multi-instance** you can pick how:
  - **Auto** (default) tries *Standard* (mutex + event), then *Event as mutex* (both names as mutexes), then *Mutex only*. After each launch Irish watches the new client for 40 s; if it closes itself before showing a window while other clients run, that method is marked as failed and Auto switches to the next one once every client is closed. *Try them first again* clears that.
  - If a Roblox client was already running when Irish started, it owns the lock: Irish waits and takes the lock by itself once all clients are closed (no restart needed), and won't start a second client until then, since that one would hand its join to the running client.
  - If another tool owns the lock (Fishstrap with multi-instance on, MultiBloxy…), Irish says so; that works while the tool runs.
  - **Start Roblox**: *Auto* opens the link through whatever Windows has registered (Roblox, Bloxstrap or Fishstrap) and starts `RobloxPlayerBeta.exe` directly if that fails; *Launcher* always goes through it; *Direct* always starts the newest client from the Fishstrap, Bloxstrap or Roblox `Versions` folder itself, skipping the launcher.
  - No method touches the Roblox process or its files. Test one on its own with `rcargo run -p multi-instance -- hold event-as-mutex` (or `standard`, `mutex-only`, `auto`), and `... -- launcher` shows what opens Roblox.
- **Activity.** The panel under the servers, like an editor's terminal. Drag its top edge to resize; hide or show it from the status bar.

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

- Irish never reads cookies or passwords. To learn an account's Roblox name or friends, it asks roblox.com from inside that account's own tab and only reads the answer (user ID, names, which servers friends are in). Each account's login lives in its own WebView2 data folder under `%LOCALAPPDATA%\dev.hanazono.irish\profiles`. **Never share that folder.**
- The `roblox-player:` launch link contains a short-lived login ticket. Irish passes it straight to Windows and never logs or stores it.
- Account tabs load roblox.com and get **no** access to Irish's commands; only Irish's own UI does (`capabilities/main.json`), and every command checks that too.

## Credits

- **Created by** HanazonoArchive (Jay Mark Agsoy) — <https://github.com/HanazonoArchive/Irish>
- **Contribution:** idea, design direction and every feature decision, plus testing on real Windows and Roblox accounts and the bug reports, by HanazonoArchive. Code written with AI assistance, directed and reviewed by HanazonoArchive.
- **AI assisted:** built with Claude by Anthropic.
- **Special credit:** [paraiso3d](https://github.com/paraiso3d) for [roblox-accounts](https://github.com/paraiso3d/roblox-accounts), the original idea of running several Roblox accounts at once with one login per account, which Irish grew from.
- **Code inspiration:** [paraiso3d/roblox-accounts](https://github.com/paraiso3d/roblox-accounts) (multi-instance lock, per-account logins), [HanazonoArchive/RBX-Server-Manager](https://github.com/HanazonoArchive/RBX-Server-Manager) (server explorer, tiles, server panel, themes, scoring), [HanazonoArchive/SwitchNext](https://github.com/HanazonoArchive/SwitchNext) (dark workbench look).
- **Built with** Tauri, Rust, React, Tailwind CSS, Vite and the Geist font.

Irish is unofficial and not affiliated with Roblox Corporation.
