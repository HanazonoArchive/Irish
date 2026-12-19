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

export type Status = { lock: string; clients: number };

export type Bounds = { x: number; y: number; width: number; height: number };

export const api = {
  status: () => invoke<Status>("status"),
  listAccounts: () => invoke<string[]>("list_accounts"),
  addAccount: (name: string) => invoke<void>("add_account", { name }),
  removeAccount: (name: string) => invoke<void>("remove_account", { name }),
  showAccount: (name: string) => invoke<void>("show_account", { name }),
  hideAccounts: () => invoke<void>("hide_accounts"),
  closeAccountView: (name: string) => invoke<void>("close_account_view", { name }),
  setViewBounds: (bounds: Bounds) => invoke<void>("set_view_bounds", { bounds }),
  join: (name: string, placeId: number, jobId: string) =>
    invoke<void>("join", { name, placeId, jobId }),
  listServers: (placeId: number, cursor: string | null) =>
    invoke<ServerPage>("list_servers", { placeId, cursor }),
  checkServers: (placeId: number, jobIds: string[]) =>
    invoke<ServerCheck[]>("check_servers", { placeId, jobIds }),
};

export const ACCOUNT_NAME = /^[A-Za-z0-9_-]{1,32}$/;
export const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}
