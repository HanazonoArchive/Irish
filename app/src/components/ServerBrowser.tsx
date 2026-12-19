import { useState, type FormEvent } from "react";
import { JOB_ID, type Server } from "../lib/api";
import type { JoinMode, LiveStatus, WatchEntry } from "../lib/types";
import { BookmarkIcon, PlayIcon, RefreshIcon, ServerIcon, StarIcon, XIcon } from "./icons";

type Props = {
  placeId: string;
  setPlaceId: (v: string) => void;
  loadedPlace: number | null;
  servers: Server[];
  hasMore: boolean;
  loading: boolean;
  onLoad: (reset: boolean) => void;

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

function shortId(id: string) {
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

export function ServerBrowser(p: Props) {
  const [jobInput, setJobInput] = useState("");
  const [jobError, setJobError] = useState<string | null>(null);
  const savedIds = new Set(p.saved.map((s) => s.jobId));

  function submitPlace(e: FormEvent) {
    e.preventDefault();
    p.onLoad(true);
  }

  function submitJob(e: FormEvent) {
    e.preventDefault();
    const id = jobInput.trim();
    const place = Number(p.placeId);
    if (!Number.isInteger(place) || place <= 0) return setJobError("Enter the Place ID above first");
    if (!JOB_ID.test(id)) return setJobError("Paste the full 36-character Job ID");
    setJobError(null);
    p.onJoin(place, id);
  }

  // Saved first, then recent ones that aren't saved.
  const watched = [
    ...p.saved.map((w) => ({ ...w, kind: "saved" as const })),
    ...p.recent.filter((r) => !savedIds.has(r.jobId)).map((w) => ({ ...w, kind: "recent" as const })),
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1200px] space-y-6 p-6">
        {/* Find */}
        <section className="rounded-xl border border-line bg-surface p-5">
          <span className="label text-iris">Discover</span>
          <h1 className="mt-1 text-xl font-semibold">Find a server</h1>

          <form onSubmit={submitPlace} className="mt-4 flex gap-2">
            <input
              className="input flex-1"
              placeholder="Place ID, e.g. 606849621"
              inputMode="numeric"
              value={p.placeId}
              onChange={(e) => p.setPlaceId(e.target.value.replace(/\D/g, ""))}
            />
            <button type="submit" className="btn btn-primary min-w-36" disabled={!p.placeId || p.loading}>
              <RefreshIcon className={p.loading ? "animate-spin" : ""} />
              {p.loadedPlace && String(p.loadedPlace) === p.placeId ? "Refresh all" : "Load servers"}
            </button>
          </form>

          <form onSubmit={submitJob} className="mt-2 flex gap-2">
            <input
              className="input flex-1 font-mono text-xs"
              placeholder="or paste a full Job ID"
              value={jobInput}
              onChange={(e) => setJobInput(e.target.value)}
            />
            <button type="submit" className="btn min-w-36" disabled={!p.canJoin}>
              <PlayIcon width={14} height={14} /> Join
            </button>
          </form>
          {jobError && <p className="mt-1.5 text-xs text-bad">{jobError}</p>}

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
            <span className="label">Join with</span>
            <div className="inline-flex rounded-md border border-line p-0.5">
              {(["primary", "all"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => p.setJoinMode(m)}
                  className={`rounded px-3 py-1 transition-colors ${
                    p.joinMode === m ? "bg-iris-soft text-ink" : "text-muted hover:text-ink"
                  }`}
                >
                  {m === "primary" ? "Primary account" : "All accounts"}
                </button>
              ))}
            </div>
            <span className={p.canJoin ? "text-ink" : "text-bad"}>{p.joinLabel}</span>
            {p.joinMode === "all" && (
              <label className="flex items-center gap-2">
                Gap between joins
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={p.gap}
                  onChange={(e) => p.setGap(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
                  className="input w-16 py-1"
                />
                s
              </label>
            )}
          </div>
        </section>

        {/* Watching */}
        {watched.length > 0 && (
          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-base font-semibold">Saved & recent</h2>
              <span className="text-xs text-faint">
                Checked every 30 s{p.lastCheck ? ` · last ${p.lastCheck}` : ""}
              </span>
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
              {watched.map((w) => {
                const st = p.statuses[w.jobId];
                const gone = st?.status === "gone";
                return (
                  <li key={w.jobId} className={`flex items-center gap-3 px-4 py-2.5 ${gone ? "opacity-45" : ""}`}>
                    <StatusDot status={st} />
                    <span className="w-20 shrink-0 text-xs text-faint">
                      {w.kind === "saved" ? (
                        <span className="inline-flex items-center gap-1 text-gold">
                          <StarIcon filled width={11} height={11} /> Saved
                        </span>
                      ) : (
                        "Recent"
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs" title={w.jobId}>
                      {shortId(w.jobId)}
                      <span className="ml-3 text-faint">place {w.placeId}</span>
                    </span>
                    <StatusText status={st} />
                    <button
                      className="btn px-3 py-1 text-xs"
                      disabled={gone || !p.canJoin}
                      onClick={() => p.onJoin(w.placeId, w.jobId)}
                    >
                      Join
                    </button>
                    {w.kind === "saved" ? (
                      <button className="icon-btn text-gold" title="Unsave" onClick={() => p.onToggleSave(w.placeId, w.jobId)}>
                        <BookmarkIcon filled />
                      </button>
                    ) : (
                      <button className="icon-btn" title="Forget" onClick={() => p.onForgetRecent(w.jobId)}>
                        <XIcon />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Public list */}
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-base font-semibold">
              Servers
              {p.loadedPlace && <span className="ml-2 font-mono text-xs font-normal text-faint">place {p.loadedPlace}</span>}
            </h2>
            {p.servers.length > 0 && <span className="text-xs text-faint">{p.servers.length} shown</span>}
          </div>

          {p.servers.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line py-14 text-center text-muted">
              <ServerIcon width={22} height={22} />
              <p>{p.loadedPlace ? "No public servers with free slots right now." : "Load a Place ID to see its servers."}</p>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
              {p.servers.map((s) => {
                const st = p.statuses[s.id];
                const gone = st?.status === "gone";
                const isSaved = savedIds.has(s.id);
                return (
                  <div
                    key={s.id}
                    className={`group flex flex-col gap-3 rounded-xl border border-line bg-surface p-3.5 transition-colors hover:border-iris/40 ${
                      gone ? "opacity-45 grayscale" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate font-mono text-[11px] text-faint" title={s.id}>
                        {s.id}
                      </span>
                      <button
                        className={`icon-btn -mr-1 -mt-1 size-6 ${isSaved ? "text-gold" : ""}`}
                        title={isSaved ? "Unsave" : "Save: keep checking this server"}
                        onClick={() => p.loadedPlace && p.onToggleSave(p.loadedPlace, s.id)}
                      >
                        <BookmarkIcon filled={isSaved} width={14} height={14} />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded px-1.5 py-0.5 font-mono text-xs ${pingTone(s.ping)}`}>
                        {s.ping == null ? "–" : `${s.ping}ms`}
                      </span>
                      <span className="font-mono text-sm">
                        {s.playing}
                        <span className="text-faint">/{s.maxPlayers}</span>
                      </span>
                      {gone && <span className="ml-auto text-xs text-muted">Ended</span>}
                    </div>
                    <button
                      className="btn py-1.5 group-hover:border-iris group-hover:bg-iris-soft"
                      disabled={gone || !p.canJoin}
                      onClick={() => p.loadedPlace && p.onJoin(p.loadedPlace, s.id)}
                    >
                      <PlayIcon width={13} height={13} /> Join
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {p.hasMore && (
            <div className="mt-4 flex justify-center">
              <button className="btn" disabled={p.loading} onClick={() => p.onLoad(false)}>
                Load more
              </button>
            </div>
          )}
        </section>
      </div>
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
  return <span className={`size-2 shrink-0 rounded-full ${cls}`} />;
}

function StatusText({ status }: { status?: LiveStatus }) {
  if (!status || status.status === "checking") return <span className="w-28 text-right text-xs text-faint">Checking…</span>;
  if (status.status === "alive")
    return (
      <span className="w-28 text-right font-mono text-xs">
        {status.playing}/{status.maxPlayers}
        {status.ping != null && <span className="ml-2 text-faint">{status.ping}ms</span>}
      </span>
    );
  if (status.status === "gone") return <span className="w-28 text-right text-xs text-muted">Ended</span>;
  return (
    <span className="w-28 text-right text-xs text-warn" title="Not in the first 1,000 servers. It may still be running.">
      Not found yet
    </span>
  );
}
