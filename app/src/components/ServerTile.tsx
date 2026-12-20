import type { Server } from "../lib/api";
import { GRADE_BADGE, type ServerView } from "../lib/serverInfo";
import type { ReactNode } from "react";
import { BookmarkIcon, CopyIcon, LinkIcon, PlayIcon } from "./icons";

/** Fixed height so the grid can work out how many fit. */
export const TILE_HEIGHT = 190;

const CHIP_TONE = {
  plain: "",
  friend: "!border-deal/50 !text-deal",
  accent: "!border-iris/55 !text-iris",
  caveat: "!border-caveat/50 !text-caveat",
};

type Props = {
  server: Server;
  view: ServerView;
  gameName: string;
  gone: boolean;
  saved: boolean;
  canJoin: boolean;
  onOpen: () => void;
  onJoin: () => void;
  onToggleSave: () => void;
  onCopyId: () => void;
  onCopyLink: () => void;
};

/** RBX Server Manager tile: dotted header with chips and short code, then details. */
export function ServerTile({ server: s, view: v, gameName, gone, saved, canJoin, onOpen, onJoin, onToggleSave, onCopyId, onCopyLink }: Props) {
  const caveat = v.friendNames.length ? (
    <span className="text-deal">
      {v.friendNames.length === 1 ? "Friend: " : "Friends: "}
      {v.friendNames.slice(0, 2).join(", ")}
      {v.friendNames.length > 2 ? ` (+${v.friendNames.length - 2})` : ""}
    </span>
  ) : gone ? (
    <span className="text-muted">This server has ended</span>
  ) : v.ping !== null && v.ping > 180 ? (
    <span className="text-caveat">High latency ({v.ping}ms)</span>
  ) : v.free === 0 && s.maxPlayers > 0 ? (
    <span className="text-caveat">Server currently full</span>
  ) : (
    <span className="text-faint">Click for details</span>
  );

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      style={{ height: TILE_HEIGHT }}
      className={`group flex cursor-pointer flex-col overflow-hidden rounded-md border bg-surface transition-colors hover:border-line-strong ${
        v.friendNames.length ? "border-deal/40" : "border-line"
      } ${gone ? "opacity-50 grayscale" : ""}`}
    >
      {/* header */}
      <div className="dots flex h-[58px] shrink-0 flex-col justify-between border-b border-line px-2.5 py-2">
        <div className="flex flex-wrap gap-1">
          {v.chips.map((c) => (
            <span key={c.text} className={`srv-chip ${CHIP_TONE[c.tone]}`}>
              {c.text}
            </span>
          ))}
        </div>
        <div className="flex items-end justify-between gap-2">
          <span className="font-mono text-[15px] font-bold tracking-tight">{v.code}</span>
          <span
            className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
            onClick={(e) => e.stopPropagation()}
          >
            <TileBtn title="Copy Job ID" onClick={onCopyId}>
              <CopyIcon width={12} height={12} />
            </TileBtn>
            <TileBtn title="Copy join link" onClick={onCopyLink}>
              <LinkIcon width={12} height={12} />
            </TileBtn>
            <TileBtn title={saved ? "Unsave" : "Save server"} active={saved ? "saved" : undefined} onClick={onToggleSave}>
              <BookmarkIcon filled={saved} width={12} height={12} />
            </TileBtn>
            <TileBtn title="Join server" join disabled={gone || !canJoin} onClick={onJoin}>
              <PlayIcon width={12} height={12} />
            </TileBtn>
          </span>
        </div>
      </div>

      {/* body */}
      <div className="flex min-h-0 flex-1 flex-col gap-1 px-2.5 py-2">
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-medium">Server {v.code}</div>
          <div className="truncate text-[11px] text-faint">
            {gameName} · {v.free} free slot{v.free === 1 ? "" : "s"}
          </div>
        </div>
        <div className="h-1.5 overflow-hidden rounded-sm border border-line bg-bg">
          <div className="h-full bg-grade-great transition-[width]" style={{ width: `${v.fillPct}%` }} />
        </div>
        <div className="flex items-center gap-2 border-t border-line pt-1.5 font-mono text-[11.5px] tabular-nums">
          <span className={`grade-badge ${GRADE_BADGE[v.grade]}`}>{v.ping === null ? "N/A" : `${v.ping}ms`}</span>
          <span className="text-faint">|</span>
          <span className="text-muted">
            {s.playing}/{s.maxPlayers}
          </span>
          <span className="ml-auto font-bold text-grade-great">{v.fps ? `${v.fps} FPS` : ""}</span>
        </div>
        <div className="truncate font-mono text-[11px] text-muted" title={s.id}>
          {s.id}
        </div>
        <div className="mt-auto truncate text-[11px]">{caveat}</div>
      </div>
    </div>
  );
}

function TileBtn({
  title,
  onClick,
  children,
  join,
  active,
  disabled,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
  join?: boolean;
  active?: "saved";
  disabled?: boolean;
}) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex size-7 items-center justify-center rounded border border-line-strong bg-[color-mix(in_srgb,var(--color-bg)_92%,transparent)] text-ink transition-colors disabled:opacity-40 ${
        join ? "hover:border-iris hover:bg-iris hover:text-white" : "hover:bg-surface-2"
      } ${active === "saved" ? "!border-deal/50 !text-deal" : ""}`}
    >
      {children}
    </button>
  );
}
