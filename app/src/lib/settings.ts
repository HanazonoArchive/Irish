// User settings and the theme they control. Themes are RBX Server Manager's
// palettes ("Workbench" is its default dark), so Irish keeps that look.

export type ThemeId =
  | "workbench"
  | "cyber"
  | "emerald"
  | "synthwave"
  | "sakura"
  | "solar"
  | "ocean"
  | "dracula"
  | "monochrome"
  | "light";

export type Settings = {
  theme: ThemeId;
  /** null = the theme's own accent */
  accent: string | null;
  scale: number; // UI zoom, 0.8 to 1.2
  checkEvery: number; // seconds between saved/recent checks, 0 = off
  openTabOnJoin: boolean; // add the account's tab (in the background) when joining
  showPromptTab: boolean; // switch to the tab if Roblox doesn't start
  promptWait: number; // seconds to wait before doing that
  cacheMinutes: number; // keep server lists this long between loads, 0 = off
  nameWindows: boolean; // title Roblox windows "Roblox · <account>"
  hideTaskbar: boolean; // remove Roblox windows' taskbar buttons
  serverLimit: number; // most servers loaded per game; 0 = all of them
  showAccountTabs: boolean; // account tabs in the tab bar
  sidebarHidden: boolean; // accounts & games sidebar folded away
  accountZoom: number; // zoom for roblox.com account pages, 0.5 to 1.25
  keepLoaded: number; // account pages kept loaded, 0 = from PC memory
  idleEnd: boolean; // end clients with no input past idleMinutes + idleBuffer
  idleMinutes: number;
  idleBuffer: number;
  onIdleKick: ClientAction;
  onKick: ClientAction;
  onLost: ClientAction;
  endDelay: number; // seconds after a disconnect before ending the client
  closeToTray: boolean; // closing the window keeps Irish in the tray
  notify: "background" | "always" | "off"; // Windows notifications for kicks/disconnects
  hotkeys: { enabled: boolean; next: string; primary: string; park: string; show: string };
};

/** What to do when a client is idle-kicked, kicked or disconnected. */
export type ClientAction = "notify" | "end";

export const DEFAULT_SETTINGS: Settings = {
  theme: "workbench",
  accent: null,
  scale: 1,
  checkEvery: 30,
  openTabOnJoin: true,
  showPromptTab: true,
  promptWait: 6,
  cacheMinutes: 5,
  nameWindows: true,
  hideTaskbar: false,
  serverLimit: 2000,
  showAccountTabs: true,
  sidebarHidden: false,
  accountZoom: 0.8,
  keepLoaded: 0,
  idleEnd: false,
  idleMinutes: 20,
  idleBuffer: 1,
  onIdleKick: "notify",
  onKick: "notify",
  onLost: "notify",
  endDelay: 5,
  closeToTray: true,
  notify: "background",
  hotkeys: { enabled: false, next: "Ctrl+Alt+KeyN", primary: "Ctrl+Alt+KeyP", park: "Ctrl+Alt+KeyH", show: "Ctrl+Alt+KeyI" },
};

/** The part of the settings the Rust side uses (see monitor.rs Prefs). */
export function backendPrefs(s: Settings) {
  return {
    accountZoom: s.accountZoom,
    keepLoaded: s.keepLoaded,
    idleEnd: s.idleEnd,
    idleMinutes: s.idleMinutes,
    idleBuffer: s.idleBuffer,
    onIdleKick: s.onIdleKick,
    onKick: s.onKick,
    onLost: s.onLost,
    endDelay: s.endDelay,
    closeToTray: s.closeToTray,
    notify: s.notify,
  };
}

type Palette = {
  name: string;
  bg: string; // canvas
  surface: string;
  surface2: string; // elevated
  inset: string;
  line: string; // hairline
  lineStrong: string;
  ink: string;
  muted: string; // secondary ink
  faint: string; // muted ink
  accent: string;
  light?: boolean;
};

export const THEMES: Record<ThemeId, Palette> = {
  workbench: { name: "Workbench", bg: "#0e1014", surface: "#15181e", surface2: "#1c2028", inset: "#0b0d11", line: "#252a34", lineStrong: "#323947", ink: "#edeff2", muted: "#9ba3b0", faint: "#68707d", accent: "#c94a43" },
  cyber: { name: "Cyber Neon", bg: "#070910", surface: "#0e1220", surface2: "#161c30", inset: "#05070c", line: "#1d2640", lineStrong: "#2b395f", ink: "#eef4ff", muted: "#8ea5cc", faint: "#5a7099", accent: "#00e5ff" },
  emerald: { name: "Emerald", bg: "#08110e", surface: "#0f1c17", surface2: "#152720", inset: "#050b09", line: "#1d332a", lineStrong: "#2a493c", ink: "#ecfdf5", muted: "#98bcae", faint: "#5f8778", accent: "#10b981" },
  synthwave: { name: "Synthwave", bg: "#0d0917", surface: "#151025", surface2: "#1e1635", inset: "#090611", line: "#291f45", lineStrong: "#3c2d63", ink: "#f5effc", muted: "#b4a3d4", faint: "#766699", accent: "#d946ef" },
  sakura: { name: "Sakura", bg: "#130b11", surface: "#1c1119", surface2: "#271823", inset: "#0d070b", line: "#34202e", lineStrong: "#4a2d41", ink: "#fdf2f6", muted: "#c9a7b6", faint: "#8a6878", accent: "#f43f5e" },
  solar: { name: "Solar Flare", bg: "#120c08", surface: "#1b130d", surface2: "#261b12", inset: "#0c0805", line: "#332419", lineStrong: "#4a3424", ink: "#fdf5ee", muted: "#cbb19c", faint: "#8a705c", accent: "#f97316" },
  ocean: { name: "Ocean Abyss", bg: "#08101a", surface: "#0f1927", surface2: "#162336", inset: "#050b12", line: "#1d2d44", lineStrong: "#2b4162", ink: "#edf6ff", muted: "#9ab3cf", faint: "#5d7896", accent: "#38bdf8" },
  dracula: { name: "Dracula", bg: "#16171f", surface: "#1e202b", surface2: "#272938", inset: "#101118", line: "#2d3042", lineStrong: "#3e425b", ink: "#f8f8f2", muted: "#a8acc7", faint: "#6c7293", accent: "#bd93f9" },
  monochrome: { name: "Monochrome", bg: "#060606", surface: "#101010", surface2: "#1a1a1a", inset: "#000000", line: "#242424", lineStrong: "#363636", ink: "#f5f5f5", muted: "#a3a3a3", faint: "#6b6b6b", accent: "#edeff2" },
  light: { name: "Clean Light", bg: "#f4f5f7", surface: "#ffffff", surface2: "#ebedf0", inset: "#f8f9fa", line: "#dfe2e8", lineStrong: "#c8cdd6", ink: "#14171c", muted: "#4e5664", faint: "#7b8494", accent: "#c94a43", light: true },
};

export const ACCENTS: { name: string; value: string }[] = [
  { name: "RSM red", value: "#c94a43" },
  { name: "Violet", value: "#8b6cf6" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Teal", value: "#14b8a6" },
  { name: "Green", value: "#22c55e" },
  { name: "Amber", value: "#f59e0b" },
];

export function themeAccent(s: Settings) {
  const t = THEMES[s.theme] ?? THEMES.workbench;
  return s.accent && /^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : t.accent;
}

/** Push the theme into the CSS variables Tailwind reads. */
export function applyTheme(s: Settings) {
  const t = THEMES[s.theme] ?? THEMES.workbench;
  const root = document.documentElement;
  const v = root.style;
  v.setProperty("--color-iris", themeAccent(s));
  v.setProperty("--color-bg", t.bg);
  v.setProperty("--color-surface", t.surface);
  v.setProperty("--color-surface-2", t.surface2);
  v.setProperty("--color-inset", t.inset);
  v.setProperty("--color-line", t.line);
  v.setProperty("--color-line-strong", t.lineStrong);
  v.setProperty("--color-ink", t.ink);
  v.setProperty("--color-muted", t.muted);
  v.setProperty("--color-faint", t.faint);
  root.style.colorScheme = t.light ? "light" : "dark";
}
