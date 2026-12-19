import { useEffect, useRef, type ReactNode } from "react";
import { XIcon } from "./icons";

/** Horizontal tab row: scrolls with the mouse wheel and by dragging. */
export function TabStrip({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Vertical wheel scrolls sideways (needs a non-passive listener).
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };

    // Drag to scroll; a real drag swallows the click that follows it.
    let startX = 0;
    let startScroll = 0;
    let down = false;
    let dragged = false;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = true;
      dragged = false;
      startX = e.clientX;
      startScroll = el.scrollLeft;
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!dragged && Math.abs(dx) > 5) {
        dragged = true;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = "grabbing";
      }
      if (dragged) el.scrollLeft = startScroll - dx;
    };
    const onUp = (e: PointerEvent) => {
      down = false;
      el.style.cursor = "";
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const onClickCapture = (e: MouseEvent) => {
      if (dragged) {
        e.stopPropagation();
        e.preventDefault();
        dragged = false;
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClickCapture, true);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClickCapture, true);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="no-scrollbar flex h-9 shrink-0 items-end gap-0.5 overflow-x-auto overflow-y-hidden border-b border-line px-2"
    >
      {children}
    </div>
  );
}

export function Tab({
  active,
  onClick,
  onClose,
  children,
  accent,
}: {
  active: boolean;
  onClick: () => void;
  onClose?: () => void;
  children: ReactNode;
  accent?: string;
}) {
  return (
    <div
      onClick={onClick}
      onAuxClick={(e) => e.button === 1 && onClose?.()}
      className={`group relative -mb-px flex h-8 max-w-48 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border px-2.5 text-xs ${
        active ? "border-line border-b-bg bg-bg text-ink" : "border-transparent text-muted hover:text-ink"
      }`}
    >
      {active && accent && <span className="absolute inset-x-2 top-0 h-0.5 rounded-b" style={{ background: accent }} />}
      <span className="flex min-w-0 items-center gap-1.5 truncate">{children}</span>
      {onClose && (
        <button
          className="rounded p-0.5 text-faint hover:bg-surface-2 hover:text-ink"
          title="Close tab"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        >
          <XIcon width={11} height={11} />
        </button>
      )}
    </div>
  );
}
