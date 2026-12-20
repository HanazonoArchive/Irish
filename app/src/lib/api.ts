// Typed wrappers around the Rust commands in src-tauri/src/main.rs.
import { invoke } from "@tauri-apps/api/core";

export type Server = {
  id: string;
  maxPlayers: number;
  playing: number;
  fps?: number | null;
  ping?: number | null;
};

export type ServerPage = {
  previousPageCursor?: string | null;
  nextPageCursor?: string | null;
  data: Server[];
};

export type ServerCheck =
  | { id: string; status: "alive"; playing: number; maxPlayers: number; ping?: number | null }
  | { id: string; status: "gone" }
  | { id: string; status: "unknown" };

export type LockMethod = "standard" | "event-as-mutex" | "mutex-only";
export type LockState = "held" | "elsewhere" | "waiting" | "failed" | "unsupported";
export type LockReport = {
  state: LockState;
  method?: LockMethod | null;
  detail: string;
  tried: [LockMethod, string][];
  order: LockMethod[];
  pending?: LockMethod[] | null;
};
export type Status = { lock: LockReport; clients: number };

export type LaunchRoute = "auto" | "launcher" | "direct";
export type LauncherKind = "official" | "bloxstrap" | "fishstrap" | "other" | "none";
export type MultiInfo = {
  lock: LockReport;
  config: { method?: LockMethod | null; route: LaunchRoute; demoted: LockMethod[] };
  launcher: { kind: LauncherKind; command?: string | null; client?: string | null };
  clients: number;
};

export type Account = {
  id: string;
  userId?: number | null;
  username?: string | null;
  displayName?: string | null;
  color: string;
};

export type GameInfo = {
  placeId: number;
  universeId: number;
  name: string;
  playing?: number | null;
  iconUrl?: string | null;
};

export type FriendInGame = {
  userId: number;
  name: string;
  displayName: string;
  placeId?: number | null;
  rootPlaceId?: number | null;
  jobId?: string | null;
  game: string;
};

export type ClientInfo = {
  pid: number;
  accountId?: string | null;
  startedAt: number;
  memoryMb: number;
  window: "open" | "minimized" | "none";
  parked: boolean;
  watch?: ClientWatch | null;
};

export type DisconnectKind = "idle" | "kicked" | "lost" | "left" | "other";
export type ClientWatch = {
  phase: "starting" | "joining" | "in-game" | "menu" | "disconnected";
  placeId?: number | null;
  jobId?: string | null;
  disconnect?: DisconnectKind | null;
  code?: number | null;
  message?: string | null;
  idleSecs?: number | null;
  endingIn?: number | null;
  hasLog: boolean;
  cpu: number;
};
export type ClientEvent = {
  pid: number;
  kind: DisconnectKind;
  code?: number | null;
  message?: string | null;
  action: string;
};

export type Sample = {
  t: number;
  cpu: number;
  memUsedMb: number;
  memTotalMb: number;
  netDownKbps: number;
  netUpKbps: number;
  clients: { pid: number; cpu: number; memMb: number; placeId?: number | null }[];
};
export type GameStat = {
  placeId: number;
  seconds: number;
  avgCpu: number;
  avgMemMb: number;
  peakMemMb: number;
  sessions: number;
  idleKicks: number;
  kicks: number;
  lost: number;
};
export type Analytics = {
  samples: Sample[];
  games: GameStat[];
  system?: { cpuName: string; cores: number; totalMemMb: number; availableMemMb: number } | null;
  pagesLoaded: number;
  pageLimit: number;
  autoPageLimit: number;
};

export type Bounds = { x: number; y: number; width: number; height: number };

export const api = {
  status: () => invoke<Status>("status"),
  multiInfo: () => invoke<MultiInfo>("multi_info"),
  /** `stamp`: local date and time for the file name, "2026-12-21 1430". */
  exportAccounts: (ids: string[], password: string, stamp: string) =>
    invoke<{ path: string; exported: number; skipped: [string, string][] }>("export_accounts", { ids, password, stamp }),
  revealExport: (path: string) => invoke<void>("reveal_export", { path }),
  peekAccountsFile: (content: string) => invoke<number>("peek_accounts_file", { content }),
  importAccounts: (content: string, password: string) =>
    invoke<{ added: Account[]; skipped: [string, string][] }>("import_accounts", { content, password }),
  hideToTray: () => invoke<void>("hide_to_tray"),
  closeSeen: () => invoke<void>("close_seen"),
  quitApp: () => invoke<void>("quit_app"),
  setTrayPresets: (presets: { id: string; name: string }[]) => invoke<void>("set_tray_presets", { presets }),
  autostart: () => invoke<boolean>("autostart"),
  setAutostart: (on: boolean) => invoke<void>("set_autostart", { on }),
  setHotkeys: (keys: { enabled: boolean; next: string; primary: string; park: string; show: string; primaryAccount: string | null }) =>
    invoke<[string, string][]>("set_hotkeys", { keys }),
  syncOverlay: (saved: number[], accent: string) => invoke<void>("sync_overlay", { saved, accent }),
  accountUrl: (id: string) => invoke<string | null>("account_url", { id }),
  accountNav: (id: string, action: "back" | "forward" | "reload" | "home") => invoke<void>("account_nav", { id, action }),
  analytics: (since: number) => invoke<Analytics>("analytics", { since }),
  setPrefs: (prefs: Record<string, unknown>) => invoke<void>("set_prefs", { prefs }),
  setMulti: (method: LockMethod | null, route: LaunchRoute, resetFailed = false) =>
    invoke<void>("set_multi", { method, route, resetFailed }),
  listAccounts: () => invoke<Account[]>("list_accounts"),
  beginSignIn: () => invoke<string>("begin_sign_in"),
  cancelSignIn: (id: string) => invoke<void>("cancel_sign_in", { id }),
  removeAccount: (id: string) => invoke<void>("remove_account", { id }),
  refreshIdentity: (id: string) => invoke<Account | null>("refresh_identity", { id }),
  showAccount: (id: string) => invoke<void>("show_account", { id }),
  hideAccounts: () => invoke<void>("hide_accounts"),
  closeAccountView: (id: string) => invoke<void>("close_account_view", { id }),
  setViewBounds: (bounds: Bounds) => invoke<void>("set_view_bounds", { bounds }),
  join: (id: string, placeId: number, jobId: string) => invoke<void>("join", { id, placeId, jobId }),
  listServers: (placeId: number, cursor: string | null, ascending: boolean, via: string | null) =>
    invoke<ServerPage>("list_servers", { placeId, cursor, ascending, via }),
  serverCooldown: () => invoke<number>("server_cooldown"),
  checkServers: (placeId: number, jobIds: string[], via: string | null) =>
    invoke<ServerCheck[]>("check_servers", { placeId, jobIds, via }),
  gameInfo: (placeId: number) => invoke<GameInfo | null>("game_info", { placeId }),
  avatars: (userIds: number[]) => invoke<Record<string, string>>("avatars", { userIds }),
  friendsInGame: (id: string) => invoke<FriendInGame[]>("friends_in_game", { id }),
  listClients: (nameWindows: boolean, hideTaskbar: boolean | null) =>
    invoke<ClientInfo[]>("list_clients", { nameWindows, hideTaskbar }),
  clientAction: (pid: number, action: "focus" | "minimize" | "park" | "unpark" | "kill") =>
    invoke<void>("client_action", { pid, action }),
  arrangeClients: (pids: number[], mode: "tile" | "minimize" | "park" | "unpark") =>
    invoke<void>("clients_arrange", { pids, mode }),
  openLink: (url: string) => invoke<void>("open_link", { url }),
  setThumbnails: (slots: { pid: number; x: number; y: number; w: number; h: number }[]) =>
    invoke<void>("set_thumbnails", { slots }),
};

/** What to call an account in the UI. */
export function accountName(a?: Account | null) {
  return a?.displayName || a?.username || "Unknown account";
}

export const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Seconds to wait if this error is Roblox's "slow down", else null. */
export function rateLimitSeconds(e: unknown): number | null {
  const m = /slow down.*in (\d+) s/i.exec(errorText(e));
  return m ? Number(m[1]) : null;
}

export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}
