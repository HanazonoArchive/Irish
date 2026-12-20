import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { placeFromUrl } from "../lib/placeFromUrl";

export const ACCOUNT_BAR_HEIGHT = 36;

type Props = {
  accountId: string;
  /** Names Irish already knows, so most games show a name right away. */
  gameNames: Map<number, string>;
  isSaved: (place: number) => boolean;
  onOpenServers: (place: number, name?: string) => void;
  onSaveGame: (place: number) => Promise<string | null>;
  log: (text: string, level?: "info" | "ok" | "error") => void;
};

const Arrow = ({ d }: { d: string }) => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

/**
 * A bar over an account's roblox.com page: back, forward, reload, home, the
 * page's address, and, on a game's page, its Place ID with buttons to copy
 * it, open its servers or save the game. The account page itself has no
 * address bar, so this is where you find a game's ID.
 */
export function AccountBar(p: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [copied, setCopied] = useState<"id" | "url" | null>(null);
  const [saving, setSaving] = useState(false);
  const names = useRef(new Map<number, string>());

  // Follow the page's address (Roblox changes pages without full loads).
  useEffect(() => {
    let alive = true;
    setUrl(null);
    const poll = () =>
      api
        .accountUrl(p.accountId)
        .then((u) => alive && setUrl(u))
        .catch(() => {});
    void poll();
    const t = setInterval(poll, 800);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [p.accountId]);

  const place = placeFromUrl(url);
  useEffect(() => {
    if (!place) return setName(null);
    const known = p.gameNames.get(place) ?? names.current.get(place);
    if (known) return setName(known);
    setName(null);
    let alive = true;
    api
      .gameInfo(place)
      .then((g) => {
        if (g && alive) {
          names.current.set(place, g.name);
          setName(g.name);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [place, p.gameNames]);

  const copy = async (text: string, what: "id" | "url") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1400);
    } catch (e) {
      p.log(`Copy: ${errorText(e)}`, "error");
    }
  };
  const nav = (a: "back" | "forward" | "reload" | "home") => api.accountNav(p.accountId, a).catch((e) => p.log(errorText(e), "error"));

  const shown = url ? url.replace(/^https:\/\/(www\.)?/, "") : "Loading…";
  const saved = place != null && p.isSaved(place);

  return (
    <div className="absolute inset-x-0 top-0 flex items-center gap-1 border-b border-line bg-surface px-2" style={{ height: ACCOUNT_BAR_HEIGHT }}>
      <button className="icon-btn size-7" title="Back" onClick={() => void nav("back")}>
        <Arrow d="M15 18l-6-6 6-6" />
      </button>
      <button className="icon-btn size-7" title="Forward" onClick={() => void nav("forward")}>
        <Arrow d="M9 18l6-6-6-6" />
      </button>
      <button className="icon-btn size-7" title="Reload" onClick={() => void nav("reload")}>
        <Arrow d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5" />
      </button>
      <button className="icon-btn size-7" title="Roblox home" onClick={() => void nav("home")}>
        <Arrow d="M3 11l9-7 9 7M5 10v10h14V10" />
      </button>

      <button
        className="ml-1 flex h-7 min-w-0 flex-1 items-center rounded border border-line bg-bg/40 px-2 text-left font-mono text-[11.5px] text-muted hover:text-ink"
        title={url ? "Copy this address" : undefined}
        disabled={!url}
        onClick={() => url && void copy(url, "url")}
      >
        <span className="truncate">{copied === "url" ? "Address copied" : shown}</span>
      </button>

      {place != null && (
        <div className="flex shrink-0 items-center gap-1 pl-1">
          <span className="max-w-56 truncate text-xs text-ink" title={name ?? undefined}>
            {name ?? "Game"}
          </span>
          <button
            className="btn h-7 py-0 font-mono text-xs"
            title="Copy the Place ID"
            onClick={() => void copy(String(place), "id")}
          >
            {copied === "id" ? "Copied" : place}
          </button>
          <button className="btn btn-primary h-7 whitespace-nowrap py-0 text-xs" onClick={() => p.onOpenServers(place, name ?? undefined)}>
            Servers
          </button>
          <button
            className="btn h-7 whitespace-nowrap py-0 text-xs"
            disabled={saved || saving}
            onClick={async () => {
              setSaving(true);
              const err = await p.onSaveGame(place);
              setSaving(false);
              if (err) p.log(`Save game: ${err}`, "error");
              else p.log(`Saved ${name ?? place} to Games`, "ok");
            }}
          >
            {saved ? "Saved" : saving ? "Saving…" : "Save game"}
          </button>
        </div>
      )}
    </div>
  );
}
