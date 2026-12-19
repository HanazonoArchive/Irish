// User settings and the theme they control.

export type Settings = {
  accent: string;
  background: BackgroundId;
  scale: number; // UI zoom, 0.8 to 1.2
  checkEvery: number; // seconds between saved/recent checks, 0 = off
  openTabOnJoin: boolean; // add the account's tab (in the background) when joining
  showPromptTab: boolean; // switch to the tab if Roblox doesn't start
  promptWait: number; // seconds to wait before doing that
};

export const DEFAULT_SETTINGS: Settings = {
  accent: "#8b6cf6",
  background: "dark",
  scale: 1,
  checkEvery: 30,
  openTabOnJoin: true,
  showPromptTab: true,
  promptWait: 6,
};

export const ACCENTS: { name: string; value: string }[] = [
  { name: "Violet", value: "#8b6cf6" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Teal", value: "#14b8a6" },
  { name: "Green", value: "#22c55e" },
  { name: "Rose", value: "#f43f5e" },
  { name: "Amber", value: "#f59e0b" },
];

export type BackgroundId = "dark" | "midnight" | "graphite" | "black";

export const BACKGROUNDS: Record<BackgroundId, { name: string; bg: string; surface: string; surface2: string; line: string }> = {
  dark: { name: "Dark", bg: "#0e0d13", surface: "#15131c", surface2: "#1c1925", line: "#2a2635" },
  midnight: { name: "Midnight", bg: "#0a0e17", surface: "#101622", surface2: "#161e2d", line: "#222c3d" },
  graphite: { name: "Graphite", bg: "#121214", surface: "#18181b", surface2: "#1f1f23", line: "#2c2c31" },
  black: { name: "Black", bg: "#000000", surface: "#0b0b0d", surface2: "#131316", line: "#222226" },
};

/** Push the theme into the CSS variables Tailwind reads. */
export function applyTheme(s: Settings) {
  const root = document.documentElement.style;
  const b = BACKGROUNDS[s.background] ?? BACKGROUNDS.dark;
  root.setProperty("--color-iris", /^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : DEFAULT_SETTINGS.accent);
  root.setProperty("--color-bg", b.bg);
  root.setProperty("--color-surface", b.surface);
  root.setProperty("--color-surface-2", b.surface2);
  root.setProperty("--color-line", b.line);
}
