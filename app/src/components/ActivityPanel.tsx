import type { LogEntry } from "../lib/types";
import { XIcon } from "./icons";

export function ActivityPanel({ logs, onClose, onClear }: { logs: LogEntry[]; onClose: () => void; onClear: () => void }) {
  return (
    <aside className="flex min-h-0 flex-col border-l border-line">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <span className="label">Activity</span>
        <span className="flex items-center gap-1">
          {logs.length > 0 && (
            <button className="btn btn-ghost px-2 py-0.5 text-xs" onClick={onClear}>
              Clear
            </button>
          )}
          <button className="icon-btn" title="Hide activity" onClick={onClose}>
            <XIcon />
          </button>
        </span>
      </div>
      <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {logs.map((l) => (
          <li key={l.id} className="rounded-md px-2 py-1.5 text-xs leading-relaxed hover:bg-surface">
            <span className="mr-2 font-mono text-faint">{l.time}</span>
            <span className={l.level === "error" ? "text-bad" : l.level === "ok" ? "text-good" : "text-muted"}>
              {l.text}
            </span>
          </li>
        ))}
        {!logs.length && <li className="px-2 py-6 text-center text-xs text-faint">Nothing yet.</li>}
      </ol>
    </aside>
  );
}
