import type { ServerCheck } from "./api";

/** A server we keep an eye on: saved by the user or recently joined. */
export type WatchEntry = { placeId: number; jobId: string; at: number };

export type LiveStatus = ServerCheck | { id: string; status: "checking" };

export type JoinMode = "primary" | "all";

export type LogEntry = { id: number; time: string; text: string; level: "info" | "ok" | "error"; account?: string };

export type SortMode = "most" | "fewest" | "ping";

export type Filters = { lowPing: boolean; freeSlots: boolean; friendsOnly: boolean };

export type SavedGame = { placeId: number; name: string; iconUrl?: string | null };

export const WATCH_INTERVAL_MS = 30_000;
export const RECENT_LIMIT = 8;
