import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";

export const ACCOUNT_BAR_HEIGHT = 36;

type Props = {
  accountId: string;
  log: (text: string, level?: "info" | "ok" | "error") => void;
};

const Arrow = ({ d }: { d: string }) => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

/**
 * A bar over an account's roblox.com page: back, forward, reload, home and
 * the page's address (press it to copy). A game's ID, servers and save
 * button live in the pull tab inside the page itself (overlay.js).
 */
export function AccountBar(p: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch (e) {
      p.log(`Copy: ${errorText(e)}`, "error");
    }
  };
  const nav = (a: "back" | "forward" | "reload" | "home") => api.accountNav(p.accountId, a).catch((e) => p.log(errorText(e), "error"));

  const shown = url ? url.replace(/^https:\/\/(www\.)?/, "") : "Loading…";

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
        onClick={() => url && void copy(url)}
      >
        <span className="truncate">{copied ? "Address copied" : shown}</span>
      </button>

    </div>
  );
}
