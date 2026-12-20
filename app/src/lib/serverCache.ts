// Last loaded server list per game, kept between runs so reopening Irish (or
// switching back to a game) doesn't need to ask Roblox again until it expires.
import type { Server } from "./api";

export type CacheEntry = {
  placeId: number;
  ascending: boolean;
  servers: Server[];
  /** Roblox cursor for more pages; null when the whole list was loaded. */
  cursor: string | null;
  savedAt: number;
  game?: { name: string; iconUrl?: string | null } | null;
};

const KEY = "irish.serverCache";
const MAX_GAMES = 6; // keeps browser storage well under its limit
// Servers kept per game. A full list of a huge game can run to megabytes,
// and full storage would stop settings from saving. The list on screen keeps
// everything; only the copy for next time is cut.
const MAX_SERVERS = 2000;

function readAll(): CacheEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as CacheEntry[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeAll(list: CacheEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or unavailable: drop the oldest half and try once more.
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, Math.ceil(list.length / 2))));
    } catch {
      /* ignore */
    }
  }
}

/** A saved list for this game and sort order, if it's younger than `ttlMs`. */
export function readCache(placeId: number, ascending: boolean, ttlMs: number): CacheEntry | null {
  if (ttlMs <= 0) return null;
  const e = readAll().find((x) => x.placeId === placeId && x.ascending === ascending);
  if (!e || !Array.isArray(e.servers) || Date.now() - e.savedAt > ttlMs) return null;
  return e;
}

export function writeCache(entry: CacheEntry) {
  // Only the fields the UI uses, to keep it small.
  const slim: CacheEntry = {
    ...entry,
    servers: entry.servers.slice(0, MAX_SERVERS).map(({ id, maxPlayers, playing, fps, ping }) => ({ id, maxPlayers, playing, fps, ping })),
  };
  const rest = readAll().filter((x) => !(x.placeId === entry.placeId && x.ascending === entry.ascending));
  writeAll([slim, ...rest].slice(0, MAX_GAMES));
}

export function clearCache() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function ageText(savedAt: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - savedAt) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  return `${m} min ago`;
}
