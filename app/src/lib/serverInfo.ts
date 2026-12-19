// Server presentation rules, ported from RBX Server Manager so tiles and the
// server panel read the same way: short codes, ping grades, chips, scores.
import type { FriendInGame, Server } from "./api";

export type Grade = "great" | "good" | "fair" | "poor" | "bad" | "unrated";

/** "9a9bc6ba-3314-4076-…" → "3314-4076" */
export function shortCode(id: string): string {
  const t = id.trim();
  if (t.length <= 9) return t;
  const parts = t.split("-");
  if (parts.length >= 3 && parts[1] && parts[2]) return `${parts[1]}-${parts[2]}`;
  const clean = t.replace(/[^a-f0-9]/gi, "");
  if (clean.length >= 16) return `${clean.slice(8, 12)}-${clean.slice(12, 16)}`;
  return t.slice(0, 9);
}

export function pingGrade(ping?: number | null): Grade {
  if (typeof ping !== "number" || ping <= 0) return "unrated";
  if (ping <= 65) return "great";
  if (ping <= 105) return "good";
  if (ping <= 155) return "fair";
  if (ping <= 220) return "poor";
  return "bad";
}

export function scoreGrade(score: number | null): Grade {
  if (score == null) return "unrated";
  if (score >= 85) return "great";
  if (score >= 70) return "good";
  if (score >= 55) return "fair";
  if (score >= 40) return "poor";
  return "bad";
}

/** Filled badge (ping pill). */
export const GRADE_BADGE: Record<Grade, string> = {
  great: "bg-grade-great border-[#4ade80] text-[#052e16]",
  good: "bg-grade-good border-[#a3e635] text-[#1a2e05]",
  fair: "bg-grade-fair border-[#facc15] text-[#271b02]",
  poor: "bg-grade-poor border-[#fb923c] text-[#290f02]",
  bad: "bg-grade-bad border-[#f87171] text-[#2a0707]",
  unrated: "bg-surface-2 border-line-strong text-muted",
};
export const GRADE_TEXT: Record<Grade, string> = {
  great: "text-[#4ade80]",
  good: "text-[#a3e635]",
  fair: "text-[#facc15]",
  poor: "text-[#fb923c]",
  bad: "text-[#f87171]",
  unrated: "text-muted",
};
export const GRADE_BAR: Record<Grade, string> = {
  great: "bg-grade-great",
  good: "bg-grade-good",
  fair: "bg-grade-fair",
  poor: "bg-grade-poor",
  bad: "bg-grade-bad",
  unrated: "bg-line-strong",
};

export type ServerView = {
  code: string;
  free: number;
  fillPct: number;
  ping: number | null;
  grade: Grade;
  fps: string | null;
  chips: { text: string; tone: "plain" | "friend" | "accent" | "caveat" }[];
  tags: string[];
  latencyScore: number | null;
  capacityScore: number;
  matchScore: number | null;
  friendNames: string[];
};

export function describeServer(s: Server, opts: { saved: boolean; friends?: FriendInGame[] }): ServerView {
  const max = s.maxPlayers > 0 ? s.maxPlayers : 0;
  const playing = Math.max(0, s.playing);
  const free = Math.max(0, max - playing);
  const ping = typeof s.ping === "number" && s.ping > 0 ? s.ping : null;
  const friends = opts.friends ?? [];
  const friendNames = friends.map((f) => {
    const d = f.displayName || "";
    const u = f.name || "";
    return d && u && d !== u ? `${d} (@${u})` : d || u || "Friend";
  });

  const chips: ServerView["chips"] = [];
  if (friends.length) chips.push({ text: "Friend", tone: "friend" });
  if (opts.saved) chips.push({ text: "Saved", tone: "accent" });
  if (playing <= 2) chips.push({ text: "Low pop", tone: "plain" });
  else if (max && free === 0) chips.push({ text: "Full", tone: "caveat" });
  if (ping !== null && ping <= 70) chips.push({ text: "Fast", tone: "friend" });

  const latencyScore = ping === null ? null : Math.max(5, Math.min(100, Math.round(115 - ping * 0.45)));
  const capacityScore = max > 0 ? Math.round((free / max) * 100) : 50;
  const matchScore = latencyScore === null ? null : Math.round(latencyScore * 0.6 + capacityScore * 0.4);

  const tags: string[] = [];
  if (friends.length) tags.push("Friends present");
  if (ping !== null && ping <= 80) tags.push("Ultra low ping");
  else if (ping !== null && ping <= 130) tags.push("Smooth latency");
  else if (ping !== null) tags.push("High ping");
  if (playing <= 4) tags.push("Low population");
  tags.push(free > 0 ? `${free} open slot${free === 1 ? "" : "s"}` : "Server full");
  if (opts.saved) tags.push("Saved");

  return {
    code: shortCode(s.id),
    free,
    fillPct: max > 0 ? Math.min(100, Math.round((playing / max) * 100)) : 0,
    ping,
    grade: pingGrade(ping),
    fps: typeof s.fps === "number" && s.fps > 0 ? s.fps.toFixed(0) : null,
    chips,
    tags,
    latencyScore,
    capacityScore,
    matchScore,
    friendNames,
  };
}
