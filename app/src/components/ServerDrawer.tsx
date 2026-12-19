import { useEffect, type ReactNode } from "react";
import type { Server } from "../lib/api";
import { GRADE_BADGE, GRADE_BAR, GRADE_TEXT, scoreGrade, type ServerView } from "../lib/serverInfo";
import type { LiveStatus } from "../lib/types";
import { BookmarkIcon, CopyIcon, GamepadIcon, PlayIcon, XIcon } from "./icons";

type Props = {
  server: Server;
  view: ServerView;
  placeId: number;
  gameName: string;
  gameIcon?: string | null;
  status?: LiveStatus;
  saved: boolean;
  canJoin: boolean;
  joinLabel: string;
  bottomInset: number;
  onClose: () => void;
  onJoin: () => void;
  onToggleSave: () => void;
  onCopy: (text: string, what: string) => void;
};

/** RBX Server Manager's server panel, sliding in over the right of the list. */
export function ServerDrawer(p: Props) {
  const { server: s, view: v } = p;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p.onClose]);

  const statusText =
    !p.status || p.status.status === "checking"
      ? "Not checked"
      : p.status.status === "alive"
        ? "Running"
        : p.status.status === "gone"
          ? "Ended"
          : "Not found in the first 200";

  return (
    <>
      <div className="absolute inset-0 z-30 bg-black/30" onClick={p.onClose} />
      <aside
        className="absolute right-0 top-0 z-40 flex w-[420px] max-w-full flex-col border-l border-line bg-surface shadow-[-18px_0_42px_rgba(0,0,0,0.55)]"
        style={{ bottom: p.bottomInset }}
      >
        <header className="flex items-start justify-between border-b border-line px-4 py-3">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-faint">Server instance</div>
            <h2 className="text-base font-semibold">Server {v.code}</h2>
          </div>
          <button className="icon-btn" title="Close (Esc)" onClick={p.onClose}>
            <XIcon width={15} height={15} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {/* summary */}
          <section className="rounded-md border border-line bg-bg p-3">
            <div className="flex items-center gap-3">
              <span className={`flex size-11 shrink-0 items-center justify-center rounded border font-mono text-xs font-bold ${GRADE_BADGE[v.grade]}`}>
                {v.ping === null ? "N/A" : `${v.ping}ms`}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold">
                  {p.gameIcon ? <img src={p.gameIcon} alt="" className="size-4 rounded-sm" /> : <GamepadIcon width={14} height={14} />}
                  <span className="truncate">{p.gameName}</span>
                </div>
                <div className="font-mono text-[11px] text-faint">
                  Place #{p.placeId} · {s.playing}/{s.maxPlayers} players{v.fps ? ` · ${v.fps} FPS` : ""}
                </div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button className="btn btn-primary py-1.5 text-xs" disabled={!p.canJoin || p.status?.status === "gone"} onClick={p.onJoin}>
                <PlayIcon width={12} height={12} /> Join
              </button>
              <button className={`btn py-1.5 text-xs ${p.saved ? "border-deal/50 text-deal" : ""}`} onClick={p.onToggleSave}>
                <BookmarkIcon filled={p.saved} width={12} height={12} /> {p.saved ? "Saved" : "Save"}
              </button>
              <button className="btn py-1.5 text-xs" onClick={() => p.onCopy(s.id, "Job ID")}>
                <CopyIcon width={12} height={12} /> Copy ID
              </button>
            </div>
          </section>

          <Section title="Signals & flags">
            <div className="flex flex-wrap gap-1.5">
              {v.tags.map((t) => (
                <span key={t} className="rounded border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-muted">
                  {t}
                </span>
              ))}
            </div>
          </Section>

          <Section title="Connection breakdown" boxed>
            <Meter label="Latency health" value={v.latencyScore} hint={v.ping ? `Round-trip ping: ${v.ping} ms` : "Roblox reported no ping"} />
            <Meter label="Open capacity" value={v.capacityScore} hint={`${v.free} of ${s.maxPlayers} slots available`} />
            <Meter label="Match fit" value={v.matchScore} hint="60% latency, 40% open slots" />
          </Section>

          <Section title="Server details">
            <table className="w-full overflow-hidden rounded border border-line text-xs">
              <tbody>
                <Row k="Short code">
                  <span className="font-mono font-semibold text-iris">{v.code}</span>
                </Row>
                <Row k="Full Job ID">
                  <span className="font-mono">{s.id}</span>
                </Row>
                <Row k="Place ID">
                  <span className="font-mono">{p.placeId}</span>
                </Row>
                <Row k="Population">
                  <span className="font-mono">
                    {s.playing} / {s.maxPlayers} players
                  </span>
                </Row>
                <Row k="Status">{statusText}</Row>
                {v.friendNames.length > 0 && <Row k="Friends">{v.friendNames.join(", ")}</Row>}
              </tbody>
            </table>
          </Section>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-[11px] text-faint">
          <span className="truncate">Join opens Roblox {p.joinLabel}</span>
          <button className="btn py-1 text-xs" onClick={p.onClose}>
            Close
          </button>
        </footer>
      </aside>
    </>
  );
}

function Section({ title, children, boxed }: { title: string; children: ReactNode; boxed?: boolean }) {
  return (
    <section>
      <h3 className="mb-2 font-mono text-[11px] uppercase tracking-wider text-faint">{title}</h3>
      {boxed ? <div className="space-y-3 rounded-md border border-line bg-bg p-3">{children}</div> : children}
    </section>
  );
}

function Meter({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  const g = scoreGrade(value);
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="font-mono tabular-nums">
          {value == null ? (
            <span className="text-faint">—</span>
          ) : (
            <>
              <span className={`font-semibold ${GRADE_TEXT[g]}`}>{value}</span>
              <span className="text-faint">/100</span>
            </>
          )}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-sm border border-line bg-surface">
        {value != null && <div className={`h-full transition-[width] duration-300 ${GRADE_BAR[g]}`} style={{ width: `${value}%` }} />}
      </div>
      <p className="mt-1 text-[11px] text-faint">{hint}</p>
    </div>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <tr className="border-b border-line last:border-0">
      <th className="w-32 bg-surface-2/50 px-3 py-2 text-left font-mono text-[11px] font-normal text-faint">{k}</th>
      <td className="break-all px-3 py-2">{children}</td>
    </tr>
  );
}
