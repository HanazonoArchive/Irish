import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccountList } from "./components/AccountList";
import { ActivityPanel } from "./components/ActivityPanel";
import { Disclaimer } from "./components/Disclaimer";
import { IrisLogo, PanelIcon, ServerIcon, UserIcon, XIcon } from "./components/icons";
import { ServerBrowser } from "./components/ServerBrowser";
import { api, errorText, type Server, type Status } from "./lib/api";
import { usePersistent } from "./lib/storage";
import {
  RECENT_LIMIT,
  WATCH_INTERVAL_MS,
  type JoinMode,
  type LiveStatus,
  type LogEntry,
  type WatchEntry,
} from "./lib/types";

const SERVERS_TAB = "__servers__";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function App() {
  // ---- persisted settings ----
  const [agreed, setAgreed] = usePersistent("agreed", false);
  const [primary, setPrimary] = usePersistent<string | null>("primary", null);
  const [joinMode, setJoinMode] = usePersistent<JoinMode>("joinMode", "primary");
  const [gap, setGap] = usePersistent("gap", 10);
  const [placeId, setPlaceId] = usePersistent("placeId", "");
  const [saved, setSaved] = usePersistent<WatchEntry[]>("saved", []);
  const [recent, setRecent] = usePersistent<WatchEntry[]>("recent", []);
  const [activityOpen, setActivityOpen] = usePersistent("activityOpen", true);

  // ---- session state ----
  const [status, setStatus] = useState<Status | null>(null);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState(SERVERS_TAB);
  const [servers, setServers] = useState<Server[]>([]);
  const [loadedPlace, setLoadedPlace] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [statuses, setStatuses] = useState<Record<string, LiveStatus>>({});
  const [lastCheck, setLastCheck] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logId = useRef(0);

  const log = useCallback((text: string, level: LogEntry["level"] = "info") => {
    setLogs((l) => [{ id: ++logId.current, time: clock(), text, level }, ...l].slice(0, 200));
  }, []);

  // ---- status line + accounts ----
  useEffect(() => {
    const tick = () => api.status().then(setStatus).catch(() => {});
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, []);

  const refreshAccounts = useCallback(async () => {
    try {
      setAccounts(await api.listAccounts());
    } catch (e) {
      log(`Accounts: ${errorText(e)}`, "error");
    }
  }, [log]);
  useEffect(() => void refreshAccounts(), [refreshAccounts]);

  // Keep the primary valid: default to the first account.
  useEffect(() => {
    if (primary && !accounts.includes(primary) && accounts.length) setPrimary(accounts[0]);
    if (!primary && accounts.length) setPrimary(accounts[0]);
    if (primary && !accounts.length) setPrimary(null);
  }, [accounts, primary, setPrimary]);

  useEffect(() => {
    const un = listen<[string, boolean]>("launched", ({ payload: [account, ok] }) =>
      ok ? log(`${account}: Roblox launched`, "ok") : log(`${account}: Windows could not open Roblox`, "error"),
    );
    return () => void un.then((f) => f());
  }, [log]);

  // ---- tabs: account webviews drawn over the content area ----
  const viewRef = useRef<HTMLDivElement>(null);
  const sendBounds = useCallback(() => {
    const el = viewRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    return api.setViewBounds({ x: r.left, y: r.top, width: r.width, height: r.height }).catch(() => {});
  }, []);

  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => void sendBounds());
    ro.observe(el);
    window.addEventListener("resize", sendBounds);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", sendBounds);
    };
  }, [sendBounds]);

  useEffect(() => {
    (async () => {
      try {
        if (activeTab === SERVERS_TAB) {
          await api.hideAccounts();
        } else {
          await sendBounds();
          await api.showAccount(activeTab);
        }
      } catch (e) {
        log(`Tab: ${errorText(e)}`, "error");
      }
    })();
  }, [activeTab, sendBounds, log]);

  const openTab = (name: string) => {
    setTabs((t) => (t.includes(name) ? t : [...t, name]));
    setActiveTab(name);
  };

  const closeTab = async (name: string) => {
    setTabs((t) => t.filter((x) => x !== name));
    if (activeTab === name) setActiveTab(SERVERS_TAB);
    try {
      await api.closeAccountView(name);
    } catch (e) {
      log(`Close ${name}: ${errorText(e)}`, "error");
    }
  };

  // ---- accounts ----
  const addAccount = async (name: string) => {
    try {
      await api.addAccount(name);
      await refreshAccounts();
      log(`Added ${name}. Log in on its tab.`);
      openTab(name);
    } catch (e) {
      log(`Add ${name}: ${errorText(e)}`, "error");
    }
  };

  const removeAccount = async (name: string) => {
    setTabs((t) => t.filter((x) => x !== name));
    if (activeTab === name) setActiveTab(SERVERS_TAB);
    try {
      await api.removeAccount(name);
      log(`Removed ${name}`);
    } catch (e) {
      log(`Remove ${name}: ${errorText(e)}`, "error");
    }
    await refreshAccounts();
  };

  // ---- servers ----
  const markAlive = (list: Server[]) =>
    setStatuses((s) => {
      const n = { ...s };
      for (const d of list)
        n[d.id] = { id: d.id, status: "alive", playing: d.playing, maxPlayers: d.maxPlayers, ping: d.ping };
      return n;
    });

  // Only saved + recently joined servers are re-checked on a timer.
  const watched = useMemo(() => {
    const seen = new Set<string>();
    return [...saved, ...recent].filter((w) => (seen.has(w.jobId) ? false : (seen.add(w.jobId), true)));
  }, [saved, recent]);
  const watchedRef = useRef(watched);
  watchedRef.current = watched;
  const checking = useRef(false);

  const checkWatched = useCallback(async () => {
    const list = watchedRef.current;
    if (!list.length || checking.current) return;
    checking.current = true;
    try {
      const byPlace = new Map<number, string[]>();
      for (const w of list) byPlace.set(w.placeId, [...(byPlace.get(w.placeId) ?? []), w.jobId]);
      for (const [place, ids] of byPlace) {
        for (let i = 0; i < ids.length; i += 50) {
          const results = await api.checkServers(place, ids.slice(i, i + 50));
          setStatuses((s) => {
            const n = { ...s };
            for (const r of results) n[r.id] = r;
            return n;
          });
        }
      }
      setLastCheck(clock());
    } catch (e) {
      log(`Server check: ${errorText(e)}`, "error");
    } finally {
      checking.current = false;
    }
  }, [log]);

  const watchKey = watched.map((w) => w.jobId).sort().join(",");
  useEffect(() => {
    void checkWatched();
    const t = setInterval(checkWatched, WATCH_INTERVAL_MS);
    return () => clearInterval(t);
  }, [watchKey, checkWatched]);

  const loadServers = async (reset: boolean) => {
    const place = Number(placeId);
    if (!Number.isInteger(place) || place <= 0) return log("Place ID must be a number", "error");
    setLoading(true);
    try {
      const page = await api.listServers(place, reset ? null : cursor);
      if (reset || place !== loadedPlace) {
        setServers(page.data);
        setLoadedPlace(place);
      } else {
        setServers((s) => [...s, ...page.data.filter((d) => !s.some((x) => x.id === d.id))]);
      }
      setCursor(page.nextPageCursor ?? null);
      markAlive(page.data);
      log(`Loaded ${page.data.length} servers for place ${place}`);
      if (reset) void checkWatched(); // a full refresh also re-checks saved/recent
    } catch (e) {
      log(`Servers: ${errorText(e)}`, "error");
    } finally {
      setLoading(false);
    }
  };

  const toggleSave = (place: number, jobId: string) =>
    setSaved((s) =>
      s.some((w) => w.jobId === jobId) ? s.filter((w) => w.jobId !== jobId) : [{ placeId: place, jobId, at: Date.now() }, ...s],
    );

  // ---- joining ----
  const joinTargets = useMemo(() => {
    if (joinMode === "primary") return primary ? [primary] : [];
    return primary ? [primary, ...accounts.filter((a) => a !== primary)] : accounts;
  }, [joinMode, primary, accounts]);

  const joinLabel = !accounts.length
    ? "Add an account first"
    : joinMode === "primary"
      ? primary
        ? `as ${primary}`
        : "Pick a primary account"
      : `${joinTargets.length} account${joinTargets.length === 1 ? "" : "s"}, ${primary ?? "first"} first`;

  const join = async (place: number, jobId: string) => {
    if (joining || !joinTargets.length) return;
    setJoining(true);
    setRecent((r) => [{ placeId: place, jobId, at: Date.now() }, ...r.filter((x) => x.jobId !== jobId)].slice(0, RECENT_LIMIT));
    setStatuses((s) => (s[jobId] ? s : { ...s, [jobId]: { id: jobId, status: "checking" } }));
    try {
      for (let i = 0; i < joinTargets.length; i++) {
        const name = joinTargets[i];
        try {
          await api.join(name, place, jobId);
          log(`${name}: joining ${jobId.slice(0, 8)}…`);
        } catch (e) {
          log(`${name}: ${errorText(e)}`, "error");
        }
        if (i < joinTargets.length - 1 && gap > 0) await sleep(gap * 1000);
      }
    } finally {
      setJoining(false);
    }
  };

  // ---- render ----
  const lockOk = status?.lock.startsWith("held");
  const showingAccount = activeTab !== SERVERS_TAB;

  return (
    <div className="flex h-full flex-col">
      {/* Title bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-2">
          <IrisLogo />
          <span className="font-semibold tracking-tight">Irish</span>
          <span className="text-xs text-faint">dev</span>
        </div>
        <div className="flex items-center gap-4 text-xs text-muted">
          <span title={status?.lock}>
            Lock <span className={lockOk ? "text-good" : "text-bad"}>{status ? status.lock.split(":")[0] : "…"}</span>
          </span>
          <span>
            Clients <span className="font-mono text-ink">{status?.clients ?? 0}</span>
          </span>
          <button
            className={`inline-flex items-center gap-1.5 hover:text-ink ${activityOpen ? "text-ink" : ""}`}
            onClick={() => setActivityOpen(!activityOpen)}
          >
            <PanelIcon width={14} height={14} /> Activity
          </button>
        </div>
      </header>

      <div
        className="grid min-h-0 flex-1"
        style={{ gridTemplateColumns: activityOpen ? "250px minmax(0,1fr) 300px" : "250px minmax(0,1fr)" }}
      >
        <AccountList
          accounts={accounts}
          primary={primary}
          activeTab={activeTab}
          onPrimary={setPrimary}
          onOpen={openTab}
          onAdd={addAccount}
          onRemove={removeAccount}
        />

        <main className="flex min-h-0 min-w-0 flex-col">
          {/* Tabs */}
          <nav className="flex h-10 shrink-0 items-end gap-1 overflow-x-auto border-b border-line px-3">
            <TabButton active={!showingAccount} onClick={() => setActiveTab(SERVERS_TAB)}>
              <ServerIcon width={14} height={14} /> Servers
            </TabButton>
            {tabs.map((t) => (
              <TabButton key={t} active={activeTab === t} onClick={() => setActiveTab(t)} onClose={() => closeTab(t)}>
                <UserIcon width={14} height={14} /> {t}
              </TabButton>
            ))}
          </nav>

          <div className="relative min-h-0 flex-1">
            <div className={showingAccount ? "hidden" : "h-full"}>
              <ServerBrowser
                placeId={placeId}
                setPlaceId={setPlaceId}
                loadedPlace={loadedPlace}
                servers={servers}
                hasMore={!!cursor}
                loading={loading}
                onLoad={loadServers}
                statuses={statuses}
                saved={saved}
                recent={recent}
                lastCheck={lastCheck}
                onToggleSave={toggleSave}
                onForgetRecent={(id) => setRecent((r) => r.filter((x) => x.jobId !== id))}
                joinMode={joinMode}
                setJoinMode={setJoinMode}
                gap={gap}
                setGap={setGap}
                joinLabel={joinLabel}
                canJoin={joinTargets.length > 0 && !joining}
                onJoin={join}
              />
            </div>
            {/* The account's webview is placed exactly over this box. */}
            <div
              ref={viewRef}
              className={`absolute inset-0 flex items-center justify-center text-muted ${showingAccount ? "" : "invisible"}`}
            >
              Loading roblox.com…
            </div>
          </div>
        </main>

        {activityOpen && <ActivityPanel logs={logs} onClose={() => setActivityOpen(false)} onClear={() => setLogs([])} />}
      </div>

      {!agreed && <Disclaimer onAgree={() => setAgreed(true)} />}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  onClose,
  children,
}: {
  active: boolean;
  onClick: () => void;
  onClose?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`group -mb-px flex h-9 shrink-0 items-center gap-1 rounded-t-md border px-3 ${
        active ? "border-line border-b-bg bg-bg text-ink" : "border-transparent text-muted hover:text-ink"
      }`}
    >
      <button className="inline-flex items-center gap-1.5" onClick={onClick}>
        {children}
      </button>
      {onClose && (
        <button
          className="ml-1 rounded p-0.5 text-faint hover:bg-surface-2 hover:text-ink"
          title="Close tab (stays logged in)"
          onClick={onClose}
        >
          <XIcon width={12} height={12} />
        </button>
      )}
    </div>
  );
}
