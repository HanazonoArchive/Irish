import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { JOB_ID, type FriendInGame, type Server } from "../lib/api";
import type { Filters, JoinMode, LiveStatus, SavedGame, SortMode, WatchEntry } from "../lib/types";
import {
  BookmarkIcon,
  GamepadIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  ServerIcon,
  Spinner,
  StarIcon,
  UsersIcon,
  XIcon,
} from "./icons";

type Props = {
  placeId: string;
  setPlaceId: (v: string) => void;
  loadedPlace: number | null;
  game: SavedGame | null;
  gameSaved: boolean;
  onSaveGame: () => void;
  servers: Server[];
  hasMore: boolean;
  loading: boolean;
  /** Seconds until Roblox allows server requests again (0 = now). */
  cooldownLeft: number;
  /** Account whose login the server list goes through, if any. */
  viaName: string | null;
  onLoad: (reset: boolean) => Promise<void>;
  /** Changes whenever the list is replaced (new game, refresh, new sort). */
  listVersion: number;

  sortMode: SortMode;
  setSortMode: (m: SortMode) => void;
  filters: Filters;
  setFilters: (f: Filters) => void;

  friends: FriendInGame[] | null;
  friendsLoading: boolean;
  onFetchFriends: () => void;
  canFetchFriends: boolean;

  statuses: Record<string, LiveStatus>;
  saved: WatchEntry[];
  recent: WatchEntry[];
  lastCheck: string | null;
  onToggleSave: (placeId: number, jobId: string) => void;
  onForgetRecent: (jobId: string) => void;

  joinMode: JoinMode;
  setJoinMode: (m: JoinMode) => void;
  gap: number;
  setGap: (n: number) => void;
  joinLabel: string;
  canJoin: boolean;
  onJoin: (placeId: number, jobId: string) => void;
};

function pingTone(p?: number | null) {
  if (p == null) return "bg-line text-muted";
  return p < 100 ? "bg-good/15 text-good" : p < 200 ? "bg-warn/15 text-warn" : "bg-bad/15 text-bad";
}

const shortId = (id: string) => `${id.slice(0, 8)}…${id.slice(-4)}`;
export const PER_PAGE = 20;

export function ServerBrowser(p: Props) {
  const [jobInput, setJobInput] = useState("");
  const [jobError, setJobError] = useState<string | null>(null);
  const savedIds = new Set(p.saved.map((s) => s.jobId));

  // Friends who are in the game currently loaded.
  const friendsHere = useMemo(
    () =>
      (p.friends ?? []).filter(
        (f) => p.loadedPlace != null && (f.placeId === p.loadedPlace || f.rootPlaceId === p.loadedPlace),
      ),
    [p.friends, p.loadedPlace],
  );
  const friendsByJob = useMemo(() => {
    const m = new Map<string, FriendInGame[]>();
    for (const f of friendsHere) if (f.jobId) m.set(f.jobId, [...(m.get(f.jobId) ?? []), f]);
    return m;
  }, [friendsHere]);

  const visible = useMemo(() => {
    let list = p.servers.filter(
      (s) =>
        (!p.filters.lowPing || (s.ping != null && s.ping < 100)) &&
        (!p.filters.freeSlots || s.maxPlayers - s.playing >= 2) &&
        (!p.filters.friendsOnly || friendsByJob.has(s.id)),
    );
    if (p.sortMode === "ping") list = [...list].sort((a, b) => (a.ping ?? 1e9) - (b.ping ?? 1e9));
    return list;
  }, [p.servers, p.filters, p.sortMode, friendsByJob]);

  // 20 per page. Next fetches another 50 from Roblox only when needed.
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [p.listVersion, p.filters, p.sortMode]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PER_PAGE));
  const pageItems = visible.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const canNext = (page + 1) * PER_PAGE < visible.length || p.hasMore;
  const next = async () => {
    if ((page + 1) * PER_PAGE >= visible.length && p.hasMore) await p.onLoad(false);
    setPage((n) => n + 1);
  };

  function submitPlace(e: FormEvent) {
    e.preventDefault();
    p.onLoad(true);
  }

  function submitJob(e: FormEvent) {
    e.preventDefault();
    const id = jobInput.trim();
    const place = Number(p.placeId);
    if (!Number.isInteger(place) || place <= 0) return setJobError("Enter the Place ID first");
    if (!JOB_ID.test(id)) return setJobError("Paste the full 36-character Job ID");
    setJobError(null);
    p.onJoin(place, id);
  }

  const watched = [
    ...p.saved.map((w) => ({ ...w, kind: "saved" as const })),
    ...p.recent.filter((r) => !savedIds.has(r.jobId)).map((w) => ({ ...w, kind: "recent" as const })),
  ];

  const setFilter = (k: keyof Filters) => p.setFilters({ ...p.filters, [k]: !p.filters[k] });

  return (
    <div className="flex h-full flex-col">
      {/* Fixed: game, search and filters */}
      <div className="shrink-0 space-y-3 border-b border-line p-4 pb-3">
        <section className="rounded-lg border border-line bg-surface p-3.5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-2 text-muted">
              {p.game?.iconUrl ? <img src={p.game.iconUrl} alt="" className="size-full" /> : <GamepadIcon />}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[15px] font-semibold">{p.game?.name ?? "No game loaded"}</div>
              <div className="font-mono text-[11px] text-faint">
                {p.loadedPlace ? `place ${p.loadedPlace}` : "Pick a game on the left or enter a Place ID"}
              </div>
            </div>
            {p.game && !p.gameSaved && (
              <button className="btn px-2.5 py-1 text-xs" onClick={p.onSaveGame}>
                <PlusIcon width={13} height={13} /> Save game
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <form onSubmit={submitPlace} className="flex gap-2">
              <input
                className="input w-44 py-1.5"
                placeholder="Place ID"
                inputMode="numeric"
                value={p.placeId}
                onChange={(e) => p.setPlaceId(e.target.value.replace(/\D/g, ""))}
              />
              <button type="submit" className="btn btn-primary py-1.5" disabled={!p.placeId || p.loading || p.cooldownLeft > 0}>
                <RefreshIcon width={14} height={14} className={p.loading ? "animate-spin" : ""} />
                {p.loadedPlace && String(p.loadedPlace) === p.placeId ? "Refresh all" : "Load"}
              </button>
            </form>
            <form onSubmit={submitJob} className="flex min-w-72 flex-1 gap-2">
              <input
                className="input flex-1 py-1.5 font-mono text-xs"
                placeholder="or paste a full Job ID"
                value={jobInput}
                onChange={(e) => setJobInput(e.target.value)}
              />
              <button type="submit" className="btn py-1.5" disabled={!p.canJoin}>
                <PlayIcon width={13} height={13} /> Join
              </button>
            </form>
          </div>
          {jobError && <p className="mt-1 text-xs text-bad">{jobError}</p>}
          {p.cooldownLeft > 0 && (
            <p className="mt-2 rounded-md border border-warn/40 bg-warn/10 px-2.5 py-1.5 text-xs text-warn">
              Roblox asked Irish to slow down. Server lists can load again in {p.cooldownLeft} s. Joining still works.
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
            <span className="label">Join with</span>
            <Segmented
              value={p.joinMode}
              onChange={p.setJoinMode}
              options={[
                ["primary", "Primary"],
                ["all", "All accounts"],
              ]}
            />
            <span className={p.canJoin ? "text-ink" : "text-bad"}>{p.joinLabel}</span>
            {p.joinMode === "all" && (
              <label className="flex items-center gap-1.5">
                gap
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={p.gap}
                  onChange={(e) => p.setGap(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
                  className="input w-14 px-2 py-0.5"
                />
                s
              </label>
            )}
          </div>
        </section>

          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-sm font-semibold">Servers</h2>
            <Segmented
              value={p.sortMode}
              onChange={p.setSortMode}
              options={[
                ["most", "Most players"],
                ["fewest", "Fewest players"],
                ["ping", "Lowest ping"],
              ]}
            />
            <Chip on={p.filters.lowPing} onClick={() => setFilter("lowPing")}>
              Ping &lt; 100
            </Chip>
            <Chip on={p.filters.freeSlots} onClick={() => setFilter("freeSlots")}>
              2+ free slots
            </Chip>
            <Chip
              on={p.filters.friendsOnly}
              disabled={!p.canFetchFriends}
              title={p.canFetchFriends ? "Only servers with your primary account's friends" : "Sign in a primary account first"}
              onClick={() => {
                if (!p.filters.friendsOnly && !p.friends) p.onFetchFriends();
                setFilter("friendsOnly");
              }}
            >
              {p.friendsLoading ? <Spinner width={11} height={11} /> : <UsersIcon width={12} height={12} />} Friends
            </Chip>
            {p.friends && (
              <button className="text-[11px] text-muted hover:text-ink" onClick={p.onFetchFriends} disabled={p.friendsLoading}>
                refresh friends
              </button>
            )}
            <span className="flex-1" />
            {p.servers.length > 0 && (
              <span className="text-[11px] text-faint">
                {visible.length} match · {p.servers.length} loaded
                {p.viaName ? ` · via ${p.viaName}` : ""}
              </span>
            )}
          </div>

      </div>

      {/* Scrolls: friends, saved & recent, and the server list */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {/* Friends in this game */}
        {p.friends && p.loadedPlace && (
          <section>
            <SectionHead title="Friends in this game" note={`${friendsHere.length} playing`} />
            {friendsHere.length === 0 ? (
              <p className="text-xs text-faint">None of your primary account's friends are in this game right now.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {friendsHere.map((f) => (
                  <li key={f.userId} className="flex items-center gap-2 rounded-md border border-line bg-surface py-1 pl-2.5 pr-1">
                    <UsersIcon width={13} height={13} className="text-iris" />
                    <span className="text-xs">{f.displayName || f.name}</span>
                    {f.jobId ? (
                      <button className="btn px-2 py-0.5 text-[11px]" disabled={!p.canJoin} onClick={() => p.onJoin(p.loadedPlace!, f.jobId!)}>
                        Join
                      </button>
                    ) : (
                      <span className="px-1.5 text-[11px] text-faint" title="Their privacy settings hide which server they are in">
                        hidden
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Saved & recent */}
        {watched.length > 0 && (
          <section>
            <SectionHead title="Saved & recent" note={`checked every 30 s${p.lastCheck ? ` · ${p.lastCheck}` : ""}`} />
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
              {watched.map((w) => {
                const st = p.statuses[w.jobId];
                const gone = st?.status === "gone";
                return (
                  <li key={w.jobId} className={`flex items-center gap-3 px-3 py-1.5 ${gone ? "opacity-45" : ""}`}>
                    <StatusDot status={st} />
                    <span className="w-14 shrink-0 text-[11px]">
                      {w.kind === "saved" ? (
                        <span className="inline-flex items-center gap-1 text-gold">
                          <StarIcon filled width={10} height={10} /> Saved
                        </span>
                      ) : (
                        <span className="text-faint">Recent</span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={w.jobId}>
                      {shortId(w.jobId)}
                      <span className="ml-3 text-faint">place {w.placeId}</span>
                    </span>
                    <StatusText status={st} />
                    <button
                      className="btn px-2.5 py-0.5 text-xs"
                      disabled={gone || !p.canJoin}
                      onClick={() => p.onJoin(w.placeId, w.jobId)}
                    >
                      Join
                    </button>
                    {w.kind === "saved" ? (
                      <button className="icon-btn size-6 text-gold" title="Unsave" onClick={() => p.onToggleSave(w.placeId, w.jobId)}>
                        <BookmarkIcon filled width={14} height={14} />
                      </button>
                    ) : (
                      <button className="icon-btn size-6" title="Forget" onClick={() => p.onForgetRecent(w.jobId)}>
                        <XIcon width={13} height={13} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Server list */}
        <section>
          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line py-10 text-center text-xs text-muted">
              <ServerIcon width={18} height={18} />
              <p>
                {!p.loadedPlace
                  ? "Load a game to see its servers."
                  : p.servers.length
                    ? "No servers match these filters."
                    : "No public servers with free slots right now."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {pageItems.map((s) => {
                const st = p.statuses[s.id];
                const gone = st?.status === "gone";
                const isSaved = savedIds.has(s.id);
                const fr = friendsByJob.get(s.id);
                return (
                  <div
                    key={s.id}
                    className={`group flex flex-col gap-2 rounded-lg border bg-surface p-2.5 transition-colors hover:border-iris/40 ${
                      fr ? "border-iris/40" : "border-line"
                    } ${gone ? "opacity-45 grayscale" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[10.5px] text-faint" title={s.id}>
                        {s.id}
                      </span>
                      <button
                        className={`icon-btn size-5 shrink-0 ${isSaved ? "text-gold" : ""}`}
                        title={isSaved ? "Unsave" : "Save: keep checking this server"}
                        onClick={() => p.loadedPlace && p.onToggleSave(p.loadedPlace, s.id)}
                      >
                        <BookmarkIcon filled={isSaved} width={13} height={13} />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className={`rounded px-1.5 py-px font-mono text-[11px] ${pingTone(s.ping)}`}>
                        {s.ping == null ? "–" : `${s.ping}ms`}
                      </span>
                      <span className="font-mono">
                        {s.playing}
                        <span className="text-faint">/{s.maxPlayers}</span>
                      </span>
                      {gone && <span className="ml-auto text-[11px] text-muted">Ended</span>}
                    </div>
                    {fr && (
                      <div className="flex items-center gap-1 truncate text-[11px] text-iris">
                        <UsersIcon width={12} height={12} className="shrink-0" />
                        <span className="truncate">{fr.map((f) => f.displayName || f.name).join(", ")}</span>
                      </div>
                    )}
                    <button
                      className="btn py-1 text-xs group-hover:border-iris group-hover:bg-iris-soft"
                      disabled={gone || !p.canJoin}
                      onClick={() => p.loadedPlace && p.onJoin(p.loadedPlace, s.id)}
                    >
                      <PlayIcon width={12} height={12} /> Join
                    </button>
                  </div>
                );
              })}
            </div>
          )}

        </section>
      </div>

      {/* Fixed: pages */}
      {p.servers.length > 0 && (
        <div className="flex shrink-0 items-center justify-center gap-3 border-t border-line px-4 py-1.5 text-xs">
          <button className="btn px-2.5 py-0.5 text-xs" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>
            Previous
          </button>
          <span className="min-w-28 text-center text-muted">
            Page {page + 1} of {pageCount}
            {p.hasMore ? "+" : ""}
          </span>
          <button className="btn px-2.5 py-0.5 text-xs" disabled={!canNext || p.loading || p.cooldownLeft > 0} onClick={() => void next()}>
            {p.loading ? <Spinner width={12} height={12} /> : null} Next
          </button>
        </div>
      )}
    </div>
  );
}

function SectionHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="mb-2 flex items-baseline justify-between">
      <h2 className="text-sm font-semibold">{title}</h2>
      {note && <span className="text-[11px] text-faint">{note}</span>}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <div className="inline-flex rounded-md border border-line p-0.5 text-xs">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`rounded px-2.5 py-0.5 transition-colors ${value === v ? "bg-iris-soft text-ink" : "text-muted hover:text-ink"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Chip({
  on,
  onClick,
  children,
  disabled,
  title,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:opacity-40 ${
        on ? "border-iris bg-iris-soft text-ink" : "border-line text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function StatusDot({ status }: { status?: LiveStatus }) {
  const cls =
    !status || status.status === "checking"
      ? "bg-faint animate-pulse"
      : status.status === "alive"
        ? "bg-good"
        : status.status === "gone"
          ? "bg-faint"
          : "bg-warn";
  return <span className={`size-1.5 shrink-0 rounded-full ${cls}`} />;
}

function StatusText({ status }: { status?: LiveStatus }) {
  const cls = "w-24 text-right text-[11px]";
  if (!status || status.status === "checking") return <span className={`${cls} text-faint`}>Checking…</span>;
  if (status.status === "alive")
    return (
      <span className={`${cls} font-mono`}>
        {status.playing}/{status.maxPlayers}
        {status.ping != null && <span className="ml-1.5 text-faint">{status.ping}ms</span>}
      </span>
    );
  if (status.status === "gone") return <span className={`${cls} text-muted`}>Ended</span>;
  return (
    <span className={`${cls} text-warn`} title="Not in the first 200 servers. It may still be running.">
      Not found yet
    </span>
  );
}
