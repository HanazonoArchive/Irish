import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { JOB_ID, type FriendInGame, type Server } from "../lib/api";
import { describeServer } from "../lib/serverInfo";
import { usePersistent } from "../lib/storage";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { ServerDrawer } from "./ServerDrawer";
import { ServerTile, TILE_HEIGHT } from "./ServerTile";
import type { Filters, JoinMode, LiveStatus, SavedGame, SortMode, WatchEntry } from "../lib/types";
import {
  BookmarkIcon,
  ChevronIcon,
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
  /** Height of the activity panel floating over the bottom, if open. */
  bottomInset: number;
  joinLabel: string;
  onCopied: (what: string) => void;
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
  /** e.g. "checked every 30 s" */
  checkLabel: string;
  /** Still fetching the rest of the list in the background. */
  loadingAll: boolean;
  /** e.g. "cached 2 min ago" */
  cacheNote: string | null;
  onToggleSave: (placeId: number, jobId: string) => void;
  onForgetRecent: (jobId: string) => void;

  joinMode: JoinMode;
  setJoinMode: (m: JoinMode) => void;
  /** Account tags in use, each a group to join with. */
  tags: string[];
  gap: number;
  setGap: (n: number) => void;
  canJoin: boolean;
  onJoin: (placeId: number, jobId: string) => void;
};

const shortId = (id: string) => `${id.slice(0, 8)}…${id.slice(-4)}`;
const COLS = 4;
const GAP = 8;
const PAGER_SPACE = 34;
const BODY_PAD = 24; // top + bottom padding of the list area
const STRIP_CLOSED = 38; // closed Saved & recent bar + its gap

export function ServerBrowser(p: Props) {
  const [jobInput, setJobInput] = useState("");
  const [jobError, setJobError] = useState<string | null>(null);
  const [showExtras, setShowExtras] = usePersistent("showExtras", false);
  const savedIds = new Set(p.saved.map((s) => s.jobId));
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);

  /** Right-click on a server (tile or Saved & recent row). */
  const serverMenu = (e: MouseEvent, place: number, jobId: string, opts: { recent?: boolean; gone?: boolean; details?: () => void }) => {
    e.preventDefault();
    const isSaved = savedIds.has(jobId);
    const link = `https://www.roblox.com/games/start?placeId=${place}&gameInstanceId=${jobId}`;
    const items: MenuItem[] = [
      { header: `Server ${shortId(jobId)}` },
      { label: "Join", disabled: opts.gone || !p.canJoin, hint: p.joinLabel, onClick: () => p.onJoin(place, jobId) },
    ];
    if (opts.details) items.push({ label: "Details", onClick: opts.details });
    items.push(
      { label: isSaved ? "Unsave" : "Save server", onClick: () => p.onToggleSave(place, jobId) },
      { separator: true },
      { label: "Copy Job ID", onClick: () => copy(jobId, "Job ID") },
      { label: "Copy join link", hint: "Anyone signed in to Roblox can open it to join this server", onClick: () => copy(link, "Join link") },
    );
    if (opts.recent && !isSaved) items.push({ separator: true }, { label: "Forget", onClick: () => p.onForgetRecent(jobId) });
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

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

  const watched = [
    ...p.saved.map((w) => ({ ...w, kind: "saved" as const })),
    ...p.recent.filter((r) => !savedIds.has(r.jobId)).map((w) => ({ ...w, kind: "recent" as const })),
  ];

  // As many whole tiles as fit (4 per row) in the full list area. Opening
  // Saved & recent pushes the tiles down, and Activity floats over them;
  // neither changes how many are on a page.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(3);
  const hasStrip = watched.length > 0 || !!(p.friends && p.loadedPlace);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      const h = el.clientHeight - BODY_PAD - (hasStrip ? STRIP_CLOSED : 0) - PAGER_SPACE;
      setRows(Math.max(1, Math.floor((h + GAP) / (TILE_HEIGHT + GAP))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasStrip]);
  const perPage = rows * COLS;

  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [p.listVersion, p.filters, p.sortMode]);
  // Keep the same servers in view when the page size changes.
  const lastPer = useRef(perPage);
  useEffect(() => {
    setPage((n) => Math.floor((n * lastPer.current) / perPage));
    lastPer.current = perPage;
  }, [perPage]);
  const pageCount = Math.max(1, Math.ceil(visible.length / perPage));
  const pageItems = visible.slice(page * perPage, (page + 1) * perPage);
  const canNext = (page + 1) * perPage < visible.length || p.hasMore;
  const next = async () => {
    if ((page + 1) * perPage >= visible.length && p.hasMore) await p.onLoad(false);
    setPage((n) => n + 1);
  };

  const [openId, setOpenId] = useState<string | null>(null);
  const openServer = openId ? p.servers.find((x) => x.id === openId) ?? null : null;
  const gameName = p.game?.name ?? (p.loadedPlace ? `Place #${p.loadedPlace}` : "");
  const copy = (text: string, what: string) => {
    navigator.clipboard?.writeText(text).then(
      () => p.onCopied(`${what} copied`),
      () => p.onCopied(`Could not copy the ${what.toLowerCase()}`),
    );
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


  const setFilter = (k: keyof Filters) => p.setFilters({ ...p.filters, [k]: !p.filters[k] });

  return (
    <div className="relative flex h-full flex-col">
      {/* Fixed: game + search on one row, joining + filters on the next */}
      <div className="shrink-0 space-y-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-2 text-muted">
            {p.game?.iconUrl ? <img src={p.game.iconUrl} alt="" className="size-full" /> : <GamepadIcon width={15} height={15} />}
          </span>
          <div className="w-52 min-w-0 shrink-0 leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-semibold">{p.game?.name ?? "No game loaded"}</span>
              {p.game && !p.gameSaved && (
                <button className="icon-btn size-5 shrink-0" title="Save game to the sidebar" onClick={p.onSaveGame}>
                  <PlusIcon width={12} height={12} />
                </button>
              )}
            </div>
            <div className="truncate font-mono text-[10.5px] text-faint">
              {p.loadedPlace ? `place ${p.loadedPlace}` : "pick a game or enter a Place ID"}
            </div>
          </div>
          <form onSubmit={submitPlace} className="flex gap-2">
            <input
              className="input w-36 py-1"
              placeholder="Place ID"
              inputMode="numeric"
              value={p.placeId}
              onChange={(e) => p.setPlaceId(e.target.value.replace(/\D/g, ""))}
            />
            <button
              type="submit"
              className="btn btn-primary py-1"
              disabled={!p.placeId || p.loading || p.loadingAll || p.cooldownLeft > 0}
              title={p.loading || p.loadingAll ? "Wait for this load to finish" : undefined}
            >
              <RefreshIcon width={13} height={13} className={p.loading || p.loadingAll ? "animate-spin" : ""} />
              {p.loading || p.loadingAll
                ? p.loadedPlace && String(p.loadedPlace) === p.placeId
                  ? "Refreshing…"
                  : "Loading…"
                : p.loadedPlace && String(p.loadedPlace) === p.placeId
                  ? "Refresh"
                  : "Load"}
            </button>
          </form>
          <form onSubmit={submitJob} className="flex min-w-0 flex-1 gap-2">
            <input
              className="input min-w-0 flex-1 py-1 font-mono text-xs"
              placeholder="or paste a full Job ID"
              value={jobInput}
              onChange={(e) => setJobInput(e.target.value)}
            />
            <button type="submit" className="btn py-1" disabled={!p.canJoin}>
              <PlayIcon width={12} height={12} /> Join
            </button>
          </form>
        </div>
        {jobError && <p className="text-xs text-bad">{jobError}</p>}
        {p.cooldownLeft > 0 && (
          <p className="rounded-md border border-warn/40 bg-warn/10 px-2.5 py-1 text-xs text-warn">
            Roblox asked Irish to slow down. Server lists can load again in {p.cooldownLeft} s. Joining still works.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Segmented
            value={p.joinMode.startsWith("tag:") ? "group" : p.joinMode}
            onChange={(v) => p.setJoinMode(v === "group" ? (`tag:${p.tags[0] ?? ""}` as JoinMode) : (v as JoinMode))}
            options={[
              ["primary", "Selected"],
              ["all", "All accounts"],
              ...(p.tags.length ? [["group", "Group"] as [string, string]] : []),
            ]}
          />
          {p.joinMode.startsWith("tag:") && (
            <select
              className="input py-0.5 text-xs"
              value={p.joinMode.slice(4)}
              onChange={(e) => p.setJoinMode(`tag:${e.target.value}` as JoinMode)}
            >
              {p.tags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          <span className={`max-w-44 truncate ${p.canJoin ? "text-ink" : "text-bad"}`} title={p.joinLabel}>
            {p.joinLabel}
          </span>
          {p.joinMode !== "primary" && (
            <label className="flex items-center gap-1">
              gap
              <input
                type="number"
                min={0}
                max={60}
                value={p.gap}
                onChange={(e) => p.setGap(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
                className="input w-12 px-1.5 py-0"
              />
              s
            </label>
          )}
          <span className="mx-1 h-4 w-px bg-line" />
          <FiltersMenu
            sortMode={p.sortMode}
            setSortMode={p.setSortMode}
            filters={p.filters}
            toggle={(k) => {
              if (k === "friendsOnly" && !p.filters.friendsOnly && !p.friends) p.onFetchFriends();
              setFilter(k);
            }}
            canFetchFriends={p.canFetchFriends}
            friendsLoading={p.friendsLoading}
            hasFriends={!!p.friends}
            onRefreshFriends={p.onFetchFriends}
          />
          <span className="flex-1" />
          {p.servers.length > 0 && (
            <span className="text-[11px] text-faint">
              {p.loadingAll && <Spinner width={11} height={11} className="mr-1 inline" />}
              {visible.length} match · {p.servers.length} {p.loadingAll ? "loading" : "loaded"}
              {p.cacheNote && !p.loadingAll ? ` · ${p.cacheNote}` : ""}
              {p.viaName ? ` · via ${p.viaName}` : ""}
            </span>
          )}
        </div>
      </div>

      {/* Below the header: a capped strip for friends / saved & recent, and
          a grid that always shows a whole page (4 x 5) without scrolling. */}
      <div ref={bodyRef} className="relative min-h-0 flex-1">
      <div className="flex h-full flex-col gap-2 overflow-y-auto px-4 pb-3 pt-3">
        {(watched.length > 0 || (p.friends && p.loadedPlace)) && (
          <div className="max-h-[38%] shrink-0 overflow-hidden rounded-lg border border-line">
            <button
              className="flex w-full items-center gap-2 bg-surface px-3 py-1.5 text-left text-xs text-muted hover:text-ink"
              onClick={() => setShowExtras(!showExtras)}
            >
              <ChevronIcon width={12} height={12} className={`transition-transform ${showExtras ? "" : "-rotate-90"}`} />
              <span className="text-ink">Saved & recent</span>
              <span className="text-faint">{watched.length}</span>
              {p.friends && p.loadedPlace && (
                <>
                  <span className="text-faint">·</span>
                  <span className="text-ink">Friends here</span>
                  <span className="text-faint">{friendsHere.length}</span>
                </>
              )}
              <span className="flex-1" />
              <span className="text-faint">
                {p.checkLabel}
                {p.lastCheck ? ` · ${p.lastCheck}` : ""}
              </span>
            </button>
            {showExtras && (
              <div className="max-h-44 space-y-3 overflow-y-auto border-t border-line p-2.5">
        {/* Friends in this game */}
        {p.friends && p.loadedPlace && (
          <section>
            <h3 className="label mb-1.5">Friends in this game</h3>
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
            
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
              {watched.map((w) => {
                const st = p.statuses[w.jobId];
                const gone = st?.status === "gone";
                return (
                  <li
                    key={w.jobId}
                    role="button"
                    tabIndex={0}
                    title={gone ? "This server has ended" : "Click to join · right-click for more"}
                    onClick={() => !gone && p.canJoin && p.onJoin(w.placeId, w.jobId)}
                    onKeyDown={(e) => e.key === "Enter" && !gone && p.canJoin && p.onJoin(w.placeId, w.jobId)}
                    onContextMenu={(e) => serverMenu(e, w.placeId, w.jobId, { recent: w.kind === "recent", gone })}
                    className={`flex cursor-pointer items-center gap-3 px-3 py-1.5 hover:bg-surface-2 ${gone ? "opacity-45" : ""}`}
                  >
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
                    {/* Taking a server off this list is frequent: a button, not just the menu. */}
                    {w.kind === "saved" ? (
                      <button
                        className="icon-btn size-6 text-gold"
                        title="Unsave"
                        onClick={(e) => {
                          e.stopPropagation();
                          p.onToggleSave(w.placeId, w.jobId);
                        }}
                      >
                        <BookmarkIcon filled width={13} height={13} />
                      </button>
                    ) : (
                      <button
                        className="icon-btn size-6"
                        title="Forget"
                        onClick={(e) => {
                          e.stopPropagation();
                          p.onForgetRecent(w.jobId);
                        }}
                      >
                        <XIcon width={13} height={13} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

              </div>
            )}
          </div>
        )}

        {/* Server tiles: as many whole tiles as fit, no scrolling */}
        <div className="relative shrink-0">
          {pageItems.length === 0 ? (
            <div className="flex h-60 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line text-center text-xs text-muted">
              <ServerIcon width={18} height={18} />
              <p>
                {!p.loadedPlace
                  ? "Load a game to see its servers."
                  : p.loading
                    ? "Loading servers…"
                    : p.servers.length
                      ? "No servers match these filters."
                      : "No public servers with free slots right now."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-4 content-start gap-2">
              {pageItems.map((s) => (
                <ServerTile
                  key={s.id}
                  server={s}
                  view={describeServer(s, { saved: savedIds.has(s.id), friends: friendsByJob.get(s.id) })}
                  gameName={gameName}
                  gone={p.statuses[s.id]?.status === "gone"}
                  saved={savedIds.has(s.id)}
                  canJoin={p.canJoin}
                  onOpen={() => setOpenId(s.id)}
                  onJoin={() => p.loadedPlace && p.onJoin(p.loadedPlace, s.id)}
                  onMenu={(e) => {
                    if (p.loadedPlace)
                      serverMenu(e, p.loadedPlace, s.id, { gone: p.statuses[s.id]?.status === "gone", details: () => setOpenId(s.id) });
                  }}
                />
              ))}
            </div>
          )}

        </div>
      </div>
          {/* Pages: a small pill over the grid */}
        {p.servers.length > 0 && (
          <div
            style={{ bottom: p.bottomInset + 8 }}
            className="absolute left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-bg/85 px-1 py-0.5 text-[11px] text-muted opacity-80 shadow-lg backdrop-blur transition-opacity hover:opacity-100">
            <button className="icon-btn size-6 rounded-full" title="Previous page" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>
              <ChevronIcon width={13} height={13} className="rotate-90" />
            </button>
            <span className="min-w-14 text-center">
              {page + 1} / {pageCount}
            </span>
            <button
              className="icon-btn size-6 rounded-full"
              title="Next page"
              disabled={!canNext || p.cooldownLeft > 0}
              onClick={() => void next()}
            >
              <ChevronIcon width={13} height={13} className="-rotate-90" />
            </button>
          </div>
        )}
      </div>

      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      {openServer && p.loadedPlace && (
        <ServerDrawer
          server={openServer}
          view={describeServer(openServer, { saved: savedIds.has(openServer.id), friends: friendsByJob.get(openServer.id) })}
          placeId={p.loadedPlace}
          gameName={gameName}
          gameIcon={p.game?.iconUrl}
          status={p.statuses[openServer.id]}
          saved={savedIds.has(openServer.id)}
          canJoin={p.canJoin}
          joinLabel={p.joinLabel}
          bottomInset={p.bottomInset}
          onClose={() => setOpenId(null)}
          onJoin={() => p.onJoin(p.loadedPlace!, openServer.id)}
          onToggleSave={() => p.onToggleSave(p.loadedPlace!, openServer.id)}
          onCopy={copy}
        />
      )}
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

const SORTS: [SortMode, string][] = [
  ["most", "Most players"],
  ["fewest", "Fewest players"],
  ["ping", "Lowest ping"],
];

function FilterRow(p: { label: ReactNode; checked: boolean; disabled?: boolean; title?: string; onClick: () => void; extra?: ReactNode }) {
  return (
    <label className={`flex items-center gap-2 px-3 py-1.5 ${p.disabled ? "opacity-45" : "cursor-pointer hover:bg-surface"}`} title={p.title}>
      <input type="checkbox" className="accent-iris" checked={p.checked} disabled={p.disabled} onChange={p.onClick} />
      <span className="flex-1">{p.label}</span>
      {p.extra}
    </label>
  );
}

/** Sort and filters folded into one button; it shows how many filters are on. */
function FiltersMenu(p: {
  sortMode: SortMode;
  setSortMode: (m: SortMode) => void;
  filters: Filters;
  toggle: (k: keyof Filters) => void;
  canFetchFriends: boolean;
  friendsLoading: boolean;
  hasFriends: boolean;
  onRefreshFriends: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  const on = Object.values(p.filters).filter(Boolean).length;
  const sortName = SORTS.find(([k]) => k === p.sortMode)?.[1] ?? "";
  return (
    <div ref={ref} className="relative">
      <button
        className={`btn py-0.5 text-xs ${on ? "border-iris/60 text-ink" : ""}`}
        title="Sort and filters"
        onClick={() => setOpen((o) => !o)}
      >
        {sortName}
        {on > 0 && <span className="rounded bg-iris px-1 text-[10px] font-semibold text-white">{on} filter{on === 1 ? "" : "s"}</span>}
        <ChevronIcon width={11} height={11} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-1 w-60 rounded-md border border-line-strong bg-surface-2 py-1 text-[13px] text-ink shadow-xl">
          <div className="px-3 pb-1 pt-1.5 font-mono text-[10.5px] uppercase tracking-wider text-faint">Sort</div>
          {SORTS.map(([k, label]) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-surface">
              <input type="radio" name="irish-sort" className="accent-iris" checked={p.sortMode === k} onChange={() => p.setSortMode(k)} />
              {label}
            </label>
          ))}
          <div className="my-1 h-px bg-line" />
          <div className="px-3 pb-1 pt-1 font-mono text-[10.5px] uppercase tracking-wider text-faint">Only show</div>
          <FilterRow label="Ping under 100 ms" checked={p.filters.lowPing} onClick={() => p.toggle("lowPing")} />
          <FilterRow label="2 or more free slots" checked={p.filters.freeSlots} onClick={() => p.toggle("freeSlots")} />
          <FilterRow
            label={
              <span className="flex items-center gap-1.5">
                Servers with friends {p.friendsLoading && <Spinner width={11} height={11} />}
              </span>
            }
            checked={p.filters.friendsOnly}
            disabled={!p.canFetchFriends}
            title={p.canFetchFriends ? "Your primary account's friends in this game" : "Sign in a primary account first"}
            onClick={() => p.toggle("friendsOnly")}
            extra={
              p.hasFriends ? (
                <button
                  className="icon-btn size-5"
                  title="Refresh friends"
                  disabled={p.friendsLoading}
                  onClick={(e) => {
                    e.preventDefault();
                    p.onRefreshFriends();
                  }}
                >
                  <RefreshIcon width={11} height={11} />
                </button>
              ) : undefined
            }
          />
        </div>
      )}
    </div>
  );
}
