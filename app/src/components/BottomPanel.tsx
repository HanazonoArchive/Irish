import { useRef } from "react";
import type { LogEntry } from "../lib/types";
import { ChevronIcon } from "./icons";

/** Activity log docked under the content, like an editor's terminal panel. */
export function BottomPanel({
  logs,
  height,
  setHeight,
  onClose,
  onClear,
  nameOf,
}: {
  logs: LogEntry[];
  height: number;
  setHeight: (h: number) => void;
  onClose: () => void;
  onClear: () => void;
  nameOf: (id: string) => { name: string; color: string } | null;
}) {
  const drag = useRef<{ y: number; h: number } | null>(null);

  return (
    <section
      className="absolute inset-x-0 bottom-0 z-20 flex flex-col border-t border-line bg-bg/90 shadow-[0_-10px_30px_rgba(0,0,0,0.45)] backdrop-blur-md"
      style={{ height }}
    >
      {/* resize handle */}
      <div
        className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize hover:bg-iris/30"
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, h: height };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const max = window.innerHeight * 0.6;
          setHeight(Math.round(Math.min(max, Math.max(80, drag.current.h + drag.current.y - e.clientY))));
        }}
        onPointerUp={() => (drag.current = null)}
      />
      <div className="flex h-7 shrink-0 items-center gap-3 px-3">
        <span className="label border-b border-iris pb-0.5 text-ink">Activity</span>
        <span className="flex-1" />
        {logs.length > 0 && (
          <button className="text-[11px] text-muted hover:text-ink" onClick={onClear}>
            Clear
          </button>
        )}
        <button className="icon-btn size-5" title="Hide panel" onClick={onClose}>
          <ChevronIcon width={13} height={13} />
        </button>
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto px-3 pb-2 font-mono text-[11.5px] leading-[1.7]">
        {logs.map((l) => {
          const who = l.account ? nameOf(l.account) : null;
          return (
            <li key={l.id} className="flex gap-3">
              <span className="shrink-0 text-faint">{l.time}</span>
              {who && (
                <span className="shrink-0" style={{ color: who.color }}>
                  {who.name}
                </span>
              )}
              <span className={l.level === "error" ? "text-bad" : l.level === "ok" ? "text-good" : "text-muted"}>
                {l.text}
              </span>
            </li>
          );
        })}
        {!logs.length && <li className="text-faint">Nothing yet.</li>}
      </ol>
    </section>
  );
}
