import { useEffect, useState } from "react";
import { Logo } from "./icons";

type Props = {
  clients: number;
  onTray: (remember: boolean) => void;
  onQuit: (remember: boolean) => void;
  onCancel: () => void;
};

/** Asked when the window's close button is pressed (unless Settings remembers a choice). */
export function CloseDialog({ clients, onTray, onQuit, onCancel }: Props) {
  const [remember, setRemember] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div role="dialog" aria-modal="true" className="w-[420px] rounded-lg border border-line-strong bg-surface p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-2.5">
          <Logo />
          <h2 className="text-[15px] font-semibold">Close Irish?</h2>
        </div>
        <p className="text-[13px] text-muted">
          In the tray, Irish keeps watching your Roblox clients and keeps presets, hotkeys and notifications working. Quitting
          stops all of that.
          {clients > 0 && ` Your ${clients} Roblox client${clients === 1 ? "" : "s"} stay${clients === 1 ? "s" : ""} open either way.`}
        </p>
        <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs text-muted">
          <input type="checkbox" className="accent-iris" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Don't ask again (change it in Settings → Background)
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-ghost py-1 text-xs" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn py-1 text-xs" onClick={() => onQuit(remember)}>
            Quit Irish
          </button>
          <button autoFocus className="btn btn-primary py-1 text-xs" onClick={() => onTray(remember)}>
            Keep in tray
          </button>
        </div>
      </div>
    </div>
  );
}
