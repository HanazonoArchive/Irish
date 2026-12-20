import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type MenuItem =
  | { separator: true }
  | { header: string }
  | {
      label: ReactNode;
      onClick: () => void;
      disabled?: boolean;
      danger?: boolean;
      hint?: string;
      /** Ask for a second click before running (for removals). */
      confirm?: string;
    };

type Props = {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
  /** Keep the menu inside this right edge (the sidebar's), in CSS px. */
  maxRight?: number;
};

/**
 * A right-click menu. Closes on a click elsewhere, Escape, scrolling or
 * resizing. It stays inside the sidebar, because an account page next to it
 * is a separate native view that would cover anything drawn over it.
 */
export function ContextMenu({ x, y, items, onClose, maxRight }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [arming, setArming] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const right = Math.min(maxRight ?? window.innerWidth, window.innerWidth) - 6;
    setPos({
      left: Math.max(6, Math.min(x, right - w)),
      top: Math.max(6, Math.min(y, window.innerHeight - h - 6)),
    });
  }, [x, y, maxRight, items.length]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    document.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      document.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-50 min-w-48 max-w-[220px] rounded-md border border-line-strong bg-surface-2 py-1 text-[13px] shadow-xl"
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) => {
        if ("separator" in it) return <div key={i} className="my-1 h-px bg-line" />;
        if ("header" in it)
          return (
            <div key={i} className="truncate px-3 pb-1 pt-1.5 font-mono text-[10.5px] uppercase tracking-wider text-faint">
              {it.header}
            </div>
          );
        const armed = arming === i;
        return (
          <button
            key={i}
            role="menuitem"
            disabled={it.disabled}
            title={it.hint}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left disabled:cursor-default disabled:opacity-45 ${
              it.danger ? "text-bad hover:bg-bad/10" : "hover:bg-surface"
            }`}
            onClick={() => {
              if (it.confirm && !armed) return setArming(i);
              onClose();
              it.onClick();
            }}
          >
            <span className="truncate">{armed && it.confirm ? it.confirm : it.label}</span>
          </button>
        );
      })}
    </div>
  );
}
