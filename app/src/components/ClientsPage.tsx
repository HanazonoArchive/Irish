import { useEffect, useRef, useState, type MouseEvent } from "react";
import { accountName, api, type Account, type ClientInfo, type ClientWatch } from "../lib/api";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { GridIcon, MonitorIcon, XIcon } from "./icons";
import { Avatar } from "./Sidebar";

type Action = "focus" | "minimize" | "park" | "unpark" | "kill";

type Props = {
  clients: ClientInfo[];
  accounts: Map<string, Account>;
  avatars: Record<string, string>;
  nameWindows: boolean;
  setNameWindows: (v: boolean) => void;
  hideTaskbar: boolean;
  setHideTaskbar: (v: boolean) => void;
  /** Height of the activity panel floating over the bottom, if open. */
  bottomInset: number;
  onAction: (pid: number, action: Action) => void;
  onArrange: (mode: "tile" | "minimize" | "park" | "unpark", pids?: number[]) => void;
  onOpenAccount: (id: string) => void;
  /** A dialog is open over the page: hide the live previews (Windows draws them on top of everything). */
  paused?: boolean;
  /** place id → game name, for games Irish knows */
  gameNames: Map<number, string>;
  /** The idle limit in minutes (limit + buffer) when idle ending is on. */
  idleLimit: number | null;
};

const KIND_TEXT: Record<string, string> = {
  idle: "Idle-kicked",
  kicked: "Kicked",
  lost: "Lost connection",
  other: "Disconnected",
  left: "Left",
};

function mins(secs: number) {
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m`;
}

/** One line under a client's name: where it is, how idle, and any trouble. */
function WatchLine({ w, gameNames, idleLimit }: { w?: ClientWatch | null; gameNames: Map<number, string>; idleLimit: number | null }) {
  if (!w) return <div className="h-7 border-t border-line" />;
  const game = w.placeId ? (gameNames.get(w.placeId) ?? `place ${w.placeId}`) : null;
  const idle = w.idleSecs ?? 0;
  const near = idleLimit != null && idle >= (idleLimit - 2) * 60;
  return (
    // One fixed-height line, so every card is the same size; long messages
    // are cut and shown in full on hover.
    <div className="flex h-7 items-center gap-2 whitespace-nowrap border-t border-line px-3 text-[11px]">
      {w.phase === "disconnected" ? (
        <span className="min-w-0 flex-1 truncate font-medium text-bad" title={w.message ?? undefined}>
          {KIND_TEXT[w.disconnect ?? "other"]}
          {w.code ? ` (${w.code})` : ""}
          {w.message ? `: ${w.message}` : ""}
        </span>
      ) : (
        <span className={`min-w-0 flex-1 truncate ${w.phase === "in-game" ? "text-good" : "text-muted"}`}>
          {w.phase === "in-game" ? "In game" : w.phase === "joining" ? "Joining" : w.phase === "menu" ? "In the Roblox menu" : "Starting"}
          {game && w.phase !== "menu" ? ` · ${game}` : ""}
        </span>
      )}
      <span className={`shrink-0 ${near ? "text-warn" : "text-faint"}`} title="Time since this window last got keyboard or mouse input">
        idle {mins(idle)}
        {idleLimit != null ? ` / ${idleLimit}m` : ""}
      </span>
      {w.endingIn != null && <span className="shrink-0 font-medium text-bad">ending in {w.endingIn}s</span>}
      {!w.hasLog && <span className="shrink-0 text-faint" title="Irish couldn't find this client's log yet, so it can't see kicks or disconnects">no log</span>}
    </div>
  );
}

function uptime(startedAt: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - startedAt));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

/**
 * A "monitor wall" of running clients. Windows draws a live copy of each
 * Roblox window into its card (DWM thumbnails); double-click one to bring
 * that window to the front. Parked windows sit just off-screen and keep
 * updating here.
 */
export function ClientsPage(p: Props) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmKill, setConfirmKill] = useState<number | null>(null);
  const anchor = useRef<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);

  // Drop selections of clients that closed.
  useEffect(() => {
    setSelected((s) => {
      const alive = new Set(p.clients.map((c) => c.pid));
      const next = new Set([...s].filter((pid) => alive.has(pid)));
      return next.size === s.size ? s : next;
    });
  }, [p.clients]);

  /** Ctrl: add/remove one. Shift: a range from the last one. Plain: just this one. */
  const pick = (pid: number, e: MouseEvent) => {
    const order = p.clients.map((c) => c.pid);
    if (e.shiftKey && anchor.current != null && order.includes(anchor.current)) {
      const [i, j] = [order.indexOf(anchor.current), order.indexOf(pid)].sort((x, y) => x - y);
      const range = order.slice(i, j + 1);
      setSelected((s) => new Set(e.ctrlKey || e.metaKey ? [...s, ...range] : range));
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(pid)) n.delete(pid);
        else n.add(pid);
        return n;
      });
    } else {
      setSelected(new Set([pid]));
    }
    anchor.current = pid;
  };

  const cardMenu = (e: MouseEvent, pid: number) => {
    e.preventDefault();
    const pids = selected.has(pid) ? p.clients.filter((c) => selected.has(c.pid)).map((c) => c.pid) : [pid];
    if (!selected.has(pid)) {
      setSelected(new Set([pid]));
      anchor.current = pid;
    }
    const list = p.clients.filter((c) => pids.includes(c.pid));
    const one = list.length === 1 ? list[0] : null;
    const acc = one?.accountId ? p.accounts.get(one.accountId) : undefined;
    const ready = list.filter((c) => c.window !== "none").map((c) => c.pid);
    const parked = list.filter((c) => c.parked).map((c) => c.pid);
    const items: MenuItem[] = [{ header: one ? (acc ? accountName(acc) : `Client ${one.pid}`) : `${list.length} clients selected` }];
    if (one) items.push({ label: "Bring up", disabled: !ready.length, onClick: () => p.onAction(one.pid, "focus") });
    items.push(
      parked.length === list.length
        ? { label: one ? "Bring back" : "Bring back all", onClick: () => p.onArrange("unpark", pids) }
        : { label: one ? "Park off-screen" : "Park these", disabled: !ready.length, onClick: () => p.onArrange("park", ready) },
    );
    items.push({ label: one ? "Minimize" : "Minimize these", disabled: !ready.length, onClick: () => p.onArrange("minimize", ready) });
    if (!one) items.push({ label: "Tile these on screen", disabled: !ready.length, onClick: () => p.onArrange("tile", ready) });
    if (acc) items.push({ separator: true }, { label: "Open roblox.com tab", onClick: () => p.onOpenAccount(acc.id) });
    items.push(
      { separator: true },
      {
        label: one ? "End process" : `End ${list.length} processes`,
        danger: true,
        confirm: one ? "Click again to end it" : "Click again to end them",
        onClick: () => pids.forEach((x) => p.onAction(x, "kill")),
      },
    );
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<number, HTMLDivElement>());

  // Tell Irish where each preview box is (window pixels). Only boxes fully
  // on screen get a preview: Windows draws it on top of everything, so the
  // previews are taken away while a menu or dialog is open over them.
  const covered = menu != null || !!p.paused;
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (covered) {
      api.setThumbnails([]).catch(() => {});
      return;
    }
    let frame = 0;
    const send = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const view = scroller.getBoundingClientRect();
        const bottom = Math.min(view.bottom, window.innerHeight - p.bottomInset);
        const dpr = window.devicePixelRatio || 1;
        const list = [];
        for (const c of p.clients) {
          const el = slots.current.get(c.pid);
          if (!el || c.window === "none") continue;
          const r = el.getBoundingClientRect();
          if (r.top < view.top || r.bottom > bottom || r.width < 20) continue;
          list.push({ pid: c.pid, x: r.left * dpr, y: r.top * dpr, w: r.width * dpr, h: r.height * dpr });
        }
        api.setThumbnails(list).catch(() => {});
      });
    };
    send();
    const ro = new ResizeObserver(send);
    ro.observe(scroller);
    scroller.addEventListener("scroll", send);
    window.addEventListener("resize", send);
    const t = setInterval(send, 1500); // catches layout shifts
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      scroller.removeEventListener("scroll", send);
      window.removeEventListener("resize", send);
      clearInterval(t);
      api.setThumbnails([]).catch(() => {});
    };
  }, [p.clients, p.bottomInset, covered]);

  const anyParked = p.clients.some((c) => c.parked);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <h1 className="mr-1 text-sm font-semibold">Roblox clients</h1>
        <span className="text-xs text-faint">
          {p.clients.length} running · right-click for more, or to act on several
          {selected.size > 1 ? ` · ${selected.size} selected` : ""}
        </span>
        <span className="flex-1" />
        <Check label="Hide from taskbar" value={p.hideTaskbar} onChange={p.setHideTaskbar} />
        <Check label="Name windows by account" value={p.nameWindows} onChange={p.setNameWindows} />
        <button className="btn py-1 text-xs" disabled={!p.clients.length} onClick={() => p.onArrange(anyParked ? "unpark" : "park")}>
          {anyParked ? "Bring all back" : "Park all"}
        </button>
        <button className="btn py-1 text-xs" disabled={!p.clients.length} onClick={() => p.onArrange("tile")}>
          <GridIcon width={13} height={13} /> Tile on screen
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-4">
        {p.clients.length === 0 ? (
          <div className="flex h-60 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line text-xs text-muted">
            <MonitorIcon width={18} height={18} />
            No Roblox clients running. Join a server and it shows up here.
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-3">
            {p.clients.map((c) => {
              const a = c.accountId ? p.accounts.get(c.accountId) : undefined;
              const state = c.window === "none" ? "starting" : c.parked ? "parked" : c.window;
              return (
                <div
                  key={c.pid}
                  onContextMenu={(e) => cardMenu(e, c.pid)}
                  className={`overflow-hidden rounded-md border bg-surface ${selected.has(c.pid) ? "ring-2 ring-iris/70" : ""}`}
                  style={a ? { borderColor: `${a.color}55` } : undefined}
                >
                  <div className="flex cursor-pointer select-none items-center gap-2.5 px-3 py-2" onClick={(e) => pick(c.pid, e)}>
                    {a ? (
                      <Avatar account={a} url={a.userId ? p.avatars[a.userId] : undefined} size={26} />
                    ) : (
                      <span className="flex size-[26px] items-center justify-center rounded-full bg-surface-2 text-faint">
                        <MonitorIcon width={13} height={13} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1 leading-tight">
                      <div className="truncate text-[13px] font-medium" style={{ color: a?.color }}>
                        {a ? accountName(a) : "Not started by Irish"}
                      </div>
                      <div className="truncate font-mono text-[10.5px] text-faint">
                        PID {c.pid} · {uptime(c.startedAt)} · {c.memoryMb} MB
                        {c.watch ? ` · CPU ${c.watch.cpu.toFixed(0)}%` : ""}
                      </div>
                    </div>
                    <span className="srv-chip">{state}</span>
                  </div>
                  <WatchLine w={c.watch} gameNames={p.gameNames} idleLimit={p.idleLimit} />

                  {/* Windows draws the live preview over this box. */}
                  <div
                    ref={(el) => {
                      if (el) slots.current.set(c.pid, el);
                      else slots.current.delete(c.pid);
                    }}
                    onClick={(e) => (e.ctrlKey || e.shiftKey || e.metaKey ? pick(c.pid, e) : c.window !== "none" && p.onAction(c.pid, "focus"))}
                    title="Click to bring this window up · Ctrl or Shift + click to select"
                    className="dots relative flex aspect-video cursor-pointer items-center justify-center border-y border-line px-6 text-center text-[11px] text-faint"
                  >
                    {c.window === "none"
                      ? "Starting…"
                      : c.window === "minimized"
                        ? "Minimized: Windows doesn't draw minimized windows. Park it instead to keep a live view."
                        : "Live view"}
                  </div>

                  {/* The everyday actions stay as buttons; more (and several at once) on right-click. */}
                  <div className="grid grid-cols-3 gap-2 p-2">
                    <button
                      className="btn btn-primary h-7 whitespace-nowrap py-0 text-xs"
                      disabled={c.window === "none"}
                      onClick={() => p.onAction(c.pid, "focus")}
                    >
                      <MonitorIcon width={12} height={12} /> Bring up
                    </button>
                    <button
                      className="btn h-7 whitespace-nowrap py-0 text-xs"
                      disabled={c.window === "none"}
                      onClick={() => p.onAction(c.pid, c.parked ? "unpark" : "park")}
                    >
                      {c.parked ? "Bring back" : "Park"}
                    </button>
                    {confirmKill === c.pid ? (
                      <button
                        className="btn h-7 whitespace-nowrap border-bad/60 bg-bad/10 py-0 text-xs text-bad"
                        onClick={() => {
                          p.onAction(c.pid, "kill");
                          setConfirmKill(null);
                        }}
                        onMouseLeave={() => setConfirmKill(null)}
                      >
                        End it?
                      </button>
                    ) : (
                      <button
                        className="btn h-7 whitespace-nowrap py-0 text-xs hover:text-bad"
                        title="End this Roblox process (click twice)"
                        onClick={() => setConfirmKill(c.pid)}
                      >
                        <XIcon width={12} height={12} /> End process
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-4 text-xs text-faint">
          Previews are drawn by Windows from the real windows, like the taskbar's hover previews. Parked windows are moved
          just off-screen so they keep running and updating here. End process closes the client immediately,
          like Task Manager.
        </p>
        {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      </div>
    </div>
  );
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mr-1 flex cursor-pointer items-center gap-1.5 text-xs text-muted">
      <input type="checkbox" className="accent-iris" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
