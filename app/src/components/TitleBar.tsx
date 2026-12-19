import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { GearIcon, Logo, MaximizeIcon, MinimizeIcon, PanelIcon, RestoreIcon, XIcon } from "./icons";

/** Replaces the Windows title bar (the window has no decorations). */
export function TitleBar({
  onSettings,
  sidebarHidden,
  onToggleSidebar,
}: {
  onSettings: () => void;
  sidebarHidden: boolean;
  onToggleSidebar: () => void;
}) {
  const [maximized, setMaximized] = useState(true);

  useEffect(() => {
    let win: ReturnType<typeof getCurrentWindow>;
    try {
      win = getCurrentWindow();
    } catch {
      return;
    }
    const update = () => win.isMaximized().then(setMaximized).catch(() => {});
    update();
    const un = win.onResized(update);
    return () => void un.then((f) => f()).catch(() => {});
  }, []);

  const win = () => getCurrentWindow();

  return (
    <header data-tauri-drag-region className="flex h-9 shrink-0 select-none items-center border-b border-line pl-3">
      <div data-tauri-drag-region className="flex items-center gap-2">
        <button
          className="icon-btn -ml-1.5 size-7"
          title={sidebarHidden ? "Show accounts & games" : "Hide accounts & games"}
          aria-pressed={!sidebarHidden}
          onClick={onToggleSidebar}
        >
          <PanelIcon width={15} height={15} className="-scale-x-100" />
        </button>
        <Logo />
        <span data-tauri-drag-region className="text-[13px] font-semibold tracking-tight">
          Irish
        </span>
      </div>
      <div data-tauri-drag-region className="h-full flex-1" />
      <div className="flex h-full">
        <button className="win-btn" title="Settings" onClick={onSettings}>
          <GearIcon width={14} height={14} />
        </button>
        <span className="mx-1 my-2.5 w-px bg-line" />
        <button className="win-btn" title="Minimize" onClick={() => win().minimize()}>
          <MinimizeIcon width={14} height={14} />
        </button>
        <button
          className="win-btn"
          title={maximized ? "Restore" : "Maximize"}
          onClick={() => win().toggleMaximize()}
        >
          {maximized ? <RestoreIcon width={13} height={13} /> : <MaximizeIcon width={13} height={13} />}
        </button>
        <button className="win-btn hover:!bg-[#c42b1c] hover:!text-white" title="Close" onClick={() => win().close()}>
          <XIcon width={14} height={14} />
        </button>
      </div>
    </header>
  );
}
