import { useState } from "react";
import { accountName, type Account, type ClientInfo } from "../lib/api";
import { GridIcon, MinimizeIcon, MonitorIcon, XIcon } from "./icons";
import { Avatar } from "./Sidebar";

type Props = {
  clients: ClientInfo[];
  accounts: Map<string, Account>;
  avatars: Record<string, string>;
  nameWindows: boolean;
  setNameWindows: (v: boolean) => void;
  onAction: (pid: number, action: "focus" | "minimize" | "close") => void;
  onArrange: (mode: "tile" | "minimize") => void;
};

function uptime(startedAt: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - startedAt));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** Every running Roblox client, which account it is, and its window. */
export function ClientsPage(p: Props) {
  const [confirmClose, setConfirmClose] = useState<number | null>(null);

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-2 text-base font-semibold">Roblox clients</h1>
          <span className="text-xs text-faint">{p.clients.length} running</span>
          <span className="flex-1" />
          <label className="mr-2 flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              className="accent-iris"
              checked={p.nameWindows}
              onChange={(e) => p.setNameWindows(e.target.checked)}
            />
            Name windows by account (shows in Alt-Tab and the taskbar)
          </label>
          <button className="btn py-1 text-xs" disabled={p.clients.length < 1} onClick={() => p.onArrange("tile")}>
            <GridIcon width={13} height={13} /> Tile windows
          </button>
          <button className="btn py-1 text-xs" disabled={p.clients.length < 1} onClick={() => p.onArrange("minimize")}>
            <MinimizeIcon width={13} height={13} /> Minimize all
          </button>
        </div>

        {p.clients.length === 0 ? (
          <div className="flex h-60 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line text-xs text-muted">
            <MonitorIcon width={18} height={18} />
            No Roblox clients running. Join a server and it shows up here.
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-2">
            {p.clients.map((c) => {
              const a = c.accountId ? p.accounts.get(c.accountId) : undefined;
              return (
                <div key={c.pid} className="flex flex-col gap-3 rounded-md border border-line bg-surface p-3">
                  <div className="flex items-center gap-3">
                    {a ? (
                      <Avatar account={a} url={a.userId ? p.avatars[a.userId] : undefined} size={34} />
                    ) : (
                      <span className="flex size-[34px] items-center justify-center rounded-full bg-surface-2 text-faint">
                        <MonitorIcon width={16} height={16} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1 leading-tight">
                      <div className="truncate font-medium" style={{ color: a?.color }}>
                        {a ? accountName(a) : "Not started by Irish"}
                      </div>
                      <div className="font-mono text-[11px] text-faint">
                        PID {c.pid} · {uptime(c.startedAt)} · {c.memoryMb} MB
                      </div>
                    </div>
                    <span
                      className={`rounded border px-1.5 py-px font-mono text-[10px] uppercase ${
                        c.window === "open"
                          ? "border-deal/50 text-deal"
                          : c.window === "minimized"
                            ? "border-line-strong text-muted"
                            : "border-caveat/50 text-caveat"
                      }`}
                    >
                      {c.window === "none" ? "starting" : c.window}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button className="btn btn-primary py-1 text-xs" disabled={c.window === "none"} onClick={() => p.onAction(c.pid, "focus")}>
                      <MonitorIcon width={12} height={12} /> Focus
                    </button>
                    <button className="btn py-1 text-xs" disabled={c.window !== "open"} onClick={() => p.onAction(c.pid, "minimize")}>
                      <MinimizeIcon width={12} height={12} /> Minimize
                    </button>
                    {confirmClose === c.pid ? (
                      <button
                        className="btn border-bad/60 py-1 text-xs text-bad"
                        onClick={() => {
                          p.onAction(c.pid, "close");
                          setConfirmClose(null);
                        }}
                        onMouseLeave={() => setConfirmClose(null)}
                      >
                        Really close?
                      </button>
                    ) : (
                      <button className="btn py-1 text-xs hover:text-bad" disabled={c.window === "none"} onClick={() => setConfirmClose(c.pid)}>
                        <XIcon width={12} height={12} /> Close
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-xs text-faint">
          Clients are matched to the account that Irish launched just before they started. Clients started outside
          Irish, or before it opened, show as "Not started by Irish".
        </p>
      </div>
    </div>
  );
}
