import type { ReactNode } from "react";
import { api } from "../lib/api";
import { Logo } from "./icons";
import { MultiInstance } from "./MultiInstance";
import { ACCENTS, DEFAULT_SETTINGS, THEMES, themeAccent, type Settings, type ThemeId } from "../lib/settings";

type Props = {
  settings: Settings;
  setSettings: (s: Settings) => void;
  counts: { saved: number; recent: number; games: number };
  onClearSaved: () => void;
  onClearRecent: () => void;
  onClearGames: () => void;
  onClearCache: () => void;
  onShowDisclaimer: () => void;
};

export function SettingsPage({ settings: s, setSettings, counts, ...p }: Props) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings({ ...s, [k]: v });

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

        <Group title="Multi-instance">
          <MultiInstance />
        </Group>

        <Group title="Servers">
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
            Irish asks Roblox for 50 servers at a time and spaces requests apart, so it never sends a burst of requests.
          </p>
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
              <div className="text-xs text-faint">Roblox account and server hub · version 0.1.0</div>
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
