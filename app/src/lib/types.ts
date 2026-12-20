import type { ServerCheck } from "./api";

/** A server we keep an eye on: saved by the user or recently joined. */
export type WatchEntry = { placeId: number; jobId: string; at: number };

export type LiveStatus = ServerCheck | { id: string; status: "checking" };

/** Who joins: the primary account, every signed-in account, or one tag group. */
export type JoinMode = "primary" | "all" | `tag:${string}`;

/** Tags and a note the user keeps per account (Irish's own, not Roblox's). */
export type AccountMeta = { tags: string[]; note: string };

/** Where an account last was in a game, from its client's log or a join. */
export type LastServer = { placeId: number; jobId: string; at: number };

/**
 * A saved launch: a game, some accounts and the gap between them. With a
 * jobId everyone joins that server; without, Irish picks a server with room
 * for all of them when it runs.
 */
export type Preset = {
  id: string;
  name: string;
  placeId: number;
  gameName: string;
  accountIds: string[];
  gap: number;
  jobId?: string | null;
};

export type LogEntry = { id: number; time: string; text: string; level: "info" | "ok" | "error"; account?: string };

export type SortMode = "most" | "fewest" | "ping";

export type Filters = { lowPing: boolean; freeSlots: boolean; friendsOnly: boolean };

export type SavedGame = { placeId: number; name: string; iconUrl?: string | null };

export const RECENT_LIMIT = 8;
