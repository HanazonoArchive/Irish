import { useEffect, useState, type ReactNode } from "react";
import { api, errorText, type Account } from "../lib/api";
import { Logo } from "./icons";
import { AccountTransfer } from "./AccountTransfer";
import { MultiInstance } from "./MultiInstance";
import { ACCENTS, DEFAULT_SETTINGS, THEMES, themeAccent, type ClientAction, type Settings, type ThemeId } from "../lib/settings";

type Props = {
  settings: Settings;
  setSettings: (s: Settings) => void;
  counts: { saved: number; recent: number; games: number };
  onClearSaved: () => void;
  onClearRecent: () => void;
  onClearGames: () => void;
  onClearCache: () => void;
  onShowDisclaimer: () => void;
  onOpenAnalytics: () => void;
  accounts: Account[];
  onAccountsChanged: () => void;
  log: (text: string, level?: "info" | "ok" | "error") => void;
};

const ACTIONS: { id: ClientAction; name: string }[] = [
  { id: "notify", name: "Show it" },
  { id: "end", name: "End the process" },
];

export function SettingsPage({ settings: s, setSettings, counts, ...p }: Props) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings({ ...s, [k]: v });
  const [autoPages, setAutoPages] = useState<{ auto: number; ram: number } | null>(null);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  useEffect(() => {
    api.autostart().then(setAutostart).catch(() => setAutostart(false));
  }, []);
  useEffect(() => {
    api
      .analytics(Date.now())
      .then((a) => setAutoPages({ auto: a.autoPageLimit, ram: Math.round((a.system?.totalMemMb ?? 0) / 1024) }))
      .catch(() => {});
  }, []);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 p-6">
        <h1 className="text-lg font-semibold">Settings</h1>

        <Group title="Appearance">
          <Row label="Theme">
            <div className="grid grid-cols-5 gap-2">
              {(Object.keys(THEMES) as ThemeId[]).map((id) => {
                const t = THEMES[id];
                return (
                  <button
                    key={id}
                    onClick={() => set("theme", id)}
                    className={`flex items-center gap-2 rounded border px-2 py-1 text-left text-xs ${
                      s.theme === id ? "border-iris text-ink" : "border-line text-muted hover:text-ink"
                    }`}
                  >
                    <span className="flex size-4 shrink-0 overflow-hidden rounded-sm border border-white/15" style={{ background: t.surface }}>
                      <span className="mt-auto h-1.5 w-full" style={{ background: t.accent }} />
                    </span>
                    <span className="truncate">{t.name}</span>
                  </button>
                );
              })}
            </div>
          </Row>
          <Row label="Accent color">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => set("accent", null)}
                className={`rounded border px-2 py-0.5 text-xs ${s.accent ? "border-line text-muted hover:text-ink" : "border-iris text-ink"}`}
              >
                Theme default
              </button>
              {ACCENTS.map((a) => (
                <button
                  key={a.value}
                  title={a.name}
                  onClick={() => set("accent", a.value)}
                  className={`size-6 rounded-full ring-offset-2 ring-offset-surface transition ${
                    s.accent?.toLowerCase() === a.value ? "ring-2 ring-ink" : "hover:scale-110"
                  }`}
                  style={{ background: a.value }}
                />
              ))}
              <label className="ml-1 flex items-center gap-2 text-xs text-muted" title="Pick any color">
                <input
                  type="color"
                  value={themeAccent(s)}
                  onChange={(e) => set("accent", e.target.value)}
                  className="size-6 cursor-pointer rounded border border-line bg-transparent"
                />
                Custom
              </label>
            </div>
          </Row>
          <Row label="Interface size" hint={`${Math.round(s.scale * 100)}%`}>
            <input
              type="range"
              min={0.8}
              max={1.2}
              step={0.05}
              value={s.scale}
              onChange={(e) => set("scale", Number(e.target.value))}
              className="w-56 accent-iris"
            />
          </Row>
          <Row label="Account page zoom" hint={`${Math.round(s.accountZoom * 100)}% · roblox.com tabs`}>
            <input
              type="range"
              min={0.5}
              max={1.25}
              step={0.05}
              value={s.accountZoom}
              onChange={(e) => set("accountZoom", Number(e.target.value))}
              className="w-56 accent-iris"
            />
          </Row>
          <Toggle
            label="Accounts & games sidebar"
            hint="Also toggled by the panel button at the top left."
            value={!s.sidebarHidden}
            onChange={(v) => set("sidebarHidden", !v)}
          />
          <Toggle
            label="Account tabs in the tab bar"
            hint="Off: only the account you're looking at gets a tab. Open others from the sidebar."
            value={s.showAccountTabs}
            onChange={(v) => set("showAccountTabs", v)}
          />
        </Group>

        <Group title="Joining">
          <Toggle
            label="Open the account's tab when joining"
            hint="Adds the tab in the background, without switching to it."
            value={s.openTabOnJoin}
            onChange={(v) => set("openTabOnJoin", v)}
          />
          <Toggle
            label="Show the account's tab if a join fails"
            hint="Usually it means that account is signed out or roblox.com wants a check. Joins always use the chosen account's own login."
            value={s.showPromptTab}
            onChange={(v) => set("showPromptTab", v)}
          />
        </Group>

        <Group title="Background & notifications">
          <Row label="Close button" hint="in the tray, Irish keeps watching clients and runs presets and hotkeys">
            <select
              className="input py-1 text-xs"
              value={s.closeAction}
              onChange={(e) => set("closeAction", e.target.value as Settings["closeAction"])}
            >
              <option value="ask">Ask each time</option>
              <option value="tray">Keep Irish in the tray</option>
              <option value="quit">Quit Irish</option>
            </select>
          </Row>
          <Toggle
            label="Start with Windows"
            hint="Starts in the tray when you sign in to Windows (this Windows user only). Best used with the installed Irish."
            value={autostart ?? false}
            onChange={(v) => {
              api
                .setAutostart(v)
                .then(() => setAutostart(v))
                .catch((e) => p.log(`Start with Windows: ${errorText(e)}`, "error"));
            }}
          />
          <Row label="Windows notifications" hint="for kicks, lost connections and ended clients">
            <select className="input py-1 text-xs" value={s.notify} onChange={(e) => set("notify", e.target.value as Settings["notify"])}>
              <option value="background">When Irish isn't in front</option>
              <option value="always">Always</option>
              <option value="off">Off</option>
            </select>
          </Row>
          <p className="text-xs text-faint">
            Notifications from the installed Irish show with its name and icon. When run from the project folder, Windows may
            show them under PowerShell.
          </p>
        </Group>

        <Group title="Hotkeys">
          <Toggle
            label="Global hotkeys"
            hint="Work everywhere, also while you're in a Roblox window."
            value={s.hotkeys.enabled}
            onChange={(v) => set("hotkeys", { ...s.hotkeys, enabled: v })}
          />
          {(
            [
              ["next", "Next Roblox window"],
              ["primary", "Primary account's window"],
              ["park", "Park all / bring all back"],
              ["show", "Show or hide Irish"],
            ] as const
          ).map(([k, label]) => (
            <Row key={k} label={label}>
              <HotkeyInput
                value={s.hotkeys[k]}
                disabled={!s.hotkeys.enabled}
                onChange={(v) => set("hotkeys", { ...s.hotkeys, [k]: v })}
              />
            </Row>
          ))}
          <p className="text-xs text-faint">
            Click a box and press the keys you want, with Ctrl, Alt or Shift. Backspace clears it. If another program already
            uses a combination, the Activity log says so.
          </p>
        </Group>

        <Group title="Client watchdog">
          <Toggle
            label="End clients left idle"
            hint={`Roblox kicks players after 20 minutes without keyboard or mouse input and leaves the client on the error screen. With this on, Irish ends a client with no input for ${s.idleMinutes} + ${s.idleBuffer} min. Windows doesn't tell Irish about game controllers, so playing only with a controller counts as idle: leave this off then.`}
            value={s.idleEnd}
            onChange={(v) => set("idleEnd", v)}
          />
          {s.idleEnd && (
            <Row label="Idle limit" hint={`ends after ${s.idleMinutes + s.idleBuffer} min without input`}>
              <span className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="number"
                  min={1}
                  max={240}
                  className="input w-16 py-1 text-xs"
                  value={s.idleMinutes}
                  onChange={(e) => set("idleMinutes", Math.max(1, Math.min(240, Math.round(Number(e.target.value)) || 20)))}
                />
                min + buffer
                <input
                  type="number"
                  min={0}
                  max={30}
                  className="input w-14 py-1 text-xs"
                  value={s.idleBuffer}
                  onChange={(e) => set("idleBuffer", Math.max(0, Math.min(30, Math.round(Number(e.target.value)) || 0)))}
                />
                min
              </span>
            </Row>
          )}
          <Row label="When Roblox idle-kicks a client" hint="error 278">
            <ActionPick value={s.onIdleKick} onChange={(v) => set("onIdleKick", v)} />
          </Row>
          <Row label="When a game kicks a client" hint="267, 268">
            <ActionPick value={s.onKick} onChange={(v) => set("onKick", v)} />
          </Row>
          <Row label="When a client loses its connection" hint="277, 266">
            <ActionPick value={s.onLost} onChange={(v) => set("onLost", v)} />
          </Row>
          <Row label="Wait before ending" hint="so you can read the message">
            <select className="input py-1 text-xs" value={s.endDelay} onChange={(e) => set("endDelay", Number(e.target.value))}>
              {[0, 5, 15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n ? `${n} seconds` : "No wait"}
                </option>
              ))}
            </select>
          </Row>
          <p className="text-xs text-faint">
            Irish reads each client's own log in <code className="font-mono">%LOCALAPPDATA%\Roblox\logs</code> to see joins,
            kicks and lost connections, so it works with the official client, Bloxstrap and Fishstrap. Its idle clock counts
            keys and clicks while a Roblox window is in front, and mouse movement over it. Scripted moves in the game don't
            count for Roblox either. A controller isn't seen by Irish, so leave idle ending off if you play with one. Bringing
            a client up from Irish gives it 2 more minutes.
          </p>
        </Group>

        <Group title="Memory">
          <Row
            label="Account pages kept loaded"
            hint={autoPages ? `Auto keeps ${autoPages.auto} on this PC (${autoPages.ram} GB RAM)` : undefined}
          >
            <select className="input py-1 text-xs" value={s.keepLoaded} onChange={(e) => set("keepLoaded", Number(e.target.value))}>
              <option value={0}>Auto (from your RAM)</option>
              {[2, 3, 4, 6, 8, 10, 12].map((n) => (
                <option key={n} value={n}>
                  {n} pages
                </option>
              ))}
            </select>
          </Row>
          <p className="text-xs text-faint">
            Each roblox.com page uses about 150–300 MB. The most recently used pages stay loaded so switching back doesn't
            reload them; older ones close and reload when opened. Auto spends about an eighth of your RAM on them, never fewer
            than 2, and drops to 2 when memory is running low.
          </p>
        </Group>

        <Group title="Analytics">
          <Row label="PC and game telemetry" hint="CPU, memory, network and per-game comparisons, as line graphs">
            <button className="btn py-1 text-xs" onClick={p.onOpenAnalytics}>
              Open Analytics
            </button>
          </Row>
        </Group>

        <Group title="Multi-instance">
          <MultiInstance />
        </Group>

        <Group title="Servers">
          <Row label="Servers to load per game" hint="Roblox sends 50 at a time">
            <select className="input py-1 text-xs" value={s.serverLimit} onChange={(e) => set("serverLimit", Number(e.target.value))}>
              {[50, 100, 250, 500, 1000, 2000, 5000].map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString()} servers
                </option>
              ))}
              <option value={0}>No limit (all of them)</option>
            </select>
          </Row>
          <Row label="Re-check saved and recent servers">
            <select
              className="input py-1 text-xs"
              value={s.checkEvery}
              onChange={(e) => set("checkEvery", Number(e.target.value))}
            >
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every minute</option>
              <option value={120}>Every 2 minutes</option>
              <option value={0}>Never</option>
            </select>
          </Row>
          <Row label="Keep loaded server lists for" hint="then reload them">
            <select
              className="input py-1 text-xs"
              value={s.cacheMinutes}
              onChange={(e) => set("cacheMinutes", Number(e.target.value))}
            >
              <option value={1}>1 minute</option>
              <option value={5}>5 minutes</option>
              <option value={10}>10 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={0}>Don't keep</option>
            </select>
          </Row>
          <p className="text-xs text-faint">
            Reopening Irish or switching back to a game shows its saved server list until it expires, then reloads it.
          </p>
          <p className="text-xs text-faint">
            Irish asks Roblox for 50 servers at a time and spaces requests apart, so it never sends a burst of requests. A higher limit or No limit takes longer on big games (about 1.2 s per 50 servers, more if Roblox asks Irish to slow down); the list is usable while the rest loads. Press Refresh after changing it.
          </p>
        </Group>

        <Group title="Export & import accounts">
          <AccountTransfer accounts={p.accounts} onImported={p.onAccountsChanged} log={p.log} />
        </Group>

        <Group title="Data">
          <Row label={`Saved servers (${counts.saved})`}>
            <button className="btn py-1 text-xs" disabled={!counts.saved} onClick={p.onClearSaved}>
              Clear
            </button>
          </Row>
          <Row label={`Recent servers (${counts.recent})`}>
            <button className="btn py-1 text-xs" disabled={!counts.recent} onClick={p.onClearRecent}>
              Clear
            </button>
          </Row>
          <Row label={`Saved games (${counts.games})`}>
            <button className="btn py-1 text-xs" disabled={!counts.games} onClick={p.onClearGames}>
              Clear
            </button>
          </Row>
          <Row label="Saved server lists">
            <button className="btn py-1 text-xs" onClick={p.onClearCache}>
              Clear
            </button>
          </Row>
          <Row label="Risk notice">
            <button className="btn py-1 text-xs" onClick={p.onShowDisclaimer}>
              Show again
            </button>
          </Row>
          <Row label="All settings">
            <button className="btn py-1 text-xs" onClick={() => setSettings(DEFAULT_SETTINGS)}>
              Reset to defaults
            </button>
          </Row>
        </Group>

        <Group title="About">
          <div className="flex items-center gap-3">
            <Logo width={34} height={34} />
            <div className="leading-tight">
              <div className="text-base font-semibold">Irish</div>
              <div className="text-xs text-faint">Roblox account and server hub · version {__APP_VERSION__}</div>
            </div>
          </div>

          <Credit label="Created by">
            <b>HanazonoArchive</b> (Jay Mark Agsoy)
          </Credit>
          <Credit label="Repository">
            <Link url="https://github.com/HanazonoArchive/Irish" />
          </Credit>
          <Credit label="Contribution">
            <ul className="space-y-0.5">
              <li>
                <span className="text-ink">Idea, design direction and every feature decision:</span> HanazonoArchive
              </li>
              <li>
                <span className="text-ink">Testing on real Windows and Roblox accounts, bug reports:</span> HanazonoArchive
              </li>
              <li>
                <span className="text-ink">Code:</span> written with AI assistance, directed and reviewed by HanazonoArchive
              </li>
            </ul>
          </Credit>
          <Credit label="AI assisted">
            Built with <b>Claude</b> by <Link url="https://www.anthropic.com/" text="Anthropic" />
          </Credit>
          <Credit label="Special credit">
            <b>paraiso3d</b>, for <Link url="https://github.com/paraiso3d/roblox-accounts" text="roblox-accounts" />: the
            original idea of running several Roblox accounts at once, with one login per account, that Irish grew from.
          </Credit>
          <Credit label="Code inspiration">
            <ul className="space-y-0.5">
              <li>
                <Link url="https://github.com/paraiso3d/roblox-accounts" text="paraiso3d/roblox-accounts" />: multi-instance
                lock and per-account logins
              </li>
              <li>
                <Link url="https://github.com/HanazonoArchive/RBX-Server-Manager" text="HanazonoArchive/RBX-Server-Manager" />:
                server explorer, tiles, server panel, themes and scoring
              </li>
              <li>
                <Link url="https://github.com/HanazonoArchive/SwitchNext" text="HanazonoArchive/SwitchNext" />: dark workbench
                look
              </li>
            </ul>
          </Credit>
          <Credit label="Research & methods">
            <ul className="space-y-0.5">
              <li>
                <span className="text-ink">Multi-instance locks:</span> MultiBlox &amp; RIFT (Standard mutex + event),
                MultiBloxy (Event as mutex), Fishstrap &amp; Roblox Account Manager (Mutex only)
              </li>
              <li>
                <span className="text-ink">Client watchdog:</span> log lines from Bloxstrap's ActivityWatcher and
                client logs shared on the Roblox DevForum and in Sober's issue tracker; idle-kick rules from DevForum
                threads; disconnect codes from Roblox staff replies and community code lists
              </li>
              <li>
                <span className="text-ink">Launchers &amp; Windows APIs:</span> Bloxstrap &amp; Fishstrap launcher
                handling, Roblox authentication tickets, Microsoft Edge WebView2 COM, Windows DWM thumbnails &amp;{" "}
                <code className="font-mono text-[11px]">ITaskbarList</code>
              </li>
            </ul>
          </Credit>
          <Credit label="Built with">
            <Link url="https://tauri.app/" text="Tauri" />, Rust, React, Tailwind CSS, Vite and the{" "}
            <Link url="https://vercel.com/font" text="Geist" /> font.
          </Credit>
          <p className="border-t border-line pt-3 text-xs text-faint">
            Irish is unofficial and not affiliated with Roblox Corporation. Account logins stay on this PC, one folder per
            account. Use at your own risk.
          </p>
        </Group>
      </div>
    </div>
  );
}

function Credit({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[140px_1fr] gap-3 text-[13px]">
      <span className="font-mono text-[11px] uppercase tracking-wider text-faint">{label}</span>
      <div className="text-muted">{children}</div>
    </div>
  );
}

function Link({ url, text }: { url: string; text?: string }) {
  return (
    <button className="text-iris underline-offset-2 hover:underline" title={url} onClick={() => void api.openLink(url)}>
      {text ?? url.replace("https://", "")}
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-surface">
      <h2 className="label border-b border-line px-4 py-2.5">{title}</h2>
      <div className="space-y-3 p-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <span>
        {label}
        {hint && <span className="ml-2 text-xs text-faint">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        {label}
        {hint && <span className="mt-0.5 block text-xs text-faint">{hint}</span>}
      </span>
      <button
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${value ? "bg-iris" : "bg-line"}`}
      >
        <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${value ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </label>
  );
}

function ActionPick({ value, onChange }: { value: ClientAction; onChange: (v: ClientAction) => void }) {
  return (
    <div className="flex overflow-hidden rounded border border-line">
      {ACTIONS.map((a) => (
        <button
          key={a.id}
          onClick={() => onChange(a.id)}
          className={`border-l border-line px-2.5 py-1 text-xs first:border-l-0 ${a.id === value ? "bg-iris text-white" : "text-muted hover:text-ink"}`}
        >
          {a.name}
        </button>
      ))}
    </div>
  );
}

const MODIFIERS = new Set(["Control", "Alt", "Shift", "Meta", "OS"]);

/** "Ctrl+Alt+KeyN" → "Ctrl + Alt + N" */
function pretty(key: string) {
  return key
    .split("+")
    .map((k) => k.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Arrow/, ""))
    .join(" + ");
}

/** Press a key combination to set it (stored the way Rust's parser reads it). */
function HotkeyInput({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (v: string) => void }) {
  const [recording, setRecording] = useState(false);
  return (
    <button
      className={`input w-48 py-1 text-left font-mono text-xs ${recording ? "border-iris text-iris" : ""}`}
      disabled={disabled}
      onFocus={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        e.preventDefault();
        if (e.key === "Escape") return (e.currentTarget as HTMLButtonElement).blur();
        if (e.key === "Backspace" || e.key === "Delete") return onChange("");
        if (MODIFIERS.has(e.key)) return;
        const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
        // A bare key would be taken from every program: require a modifier
        // (function keys F1-F24 may stand alone).
        if (!mods.length && !/^F\d{1,2}$/.test(e.code)) return;
        onChange([...mods, e.code].join("+"));
        (e.currentTarget as HTMLButtonElement).blur();
      }}
    >
      {recording ? "Press keys…" : value ? pretty(value) : "Not set"}
    </button>
  );
}
