import type { Status } from "../lib/api";
import { TerminalIcon } from "./icons";

export function StatusBar({
  status,
  clientCount,
  onClients,
  panelOpen,
  onTogglePanel,
  lastLog,
}: {
  status: Status | null;
  clientCount: number;
  onClients: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  lastLog?: string;
}) {
  const lock = status?.lock;
  const lockOk = lock?.state === "held" || lock?.state === "elsewhere";
  const lockText = !lock ? "…" : lock.state === "held" ? "held" : lock.state === "elsewhere" ? "other app" : lock.state;
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line px-3 text-[11px] text-muted">
      <button
        className={`inline-flex items-center gap-1 hover:text-ink ${panelOpen ? "text-ink" : ""}`}
        onClick={onTogglePanel}
        title="Show or hide the activity panel"
      >
        <TerminalIcon width={12} height={12} /> Activity
      </button>
      {!panelOpen && lastLog && <span className="min-w-0 truncate text-faint">{lastLog}</span>}
      <span className="flex-1" />
      <span title={lock?.detail}>
        Multi-instance <span className={lockOk ? "text-good" : lock?.state === "waiting" ? "text-warn" : "text-bad"}>{lockText}</span>
      </span>
      <button className="hover:text-ink" title="Show running Roblox clients" onClick={onClients}>
        Clients <span className="text-ink">{clientCount}</span>
      </button>
    </footer>
  );
}
