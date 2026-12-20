import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ACCOUNT_BAR_HEIGHT, AccountBar } from "./components/AccountBar";
import { Analytics } from "./components/Analytics";
import { BottomPanel } from "./components/BottomPanel";
import { ClientsPage } from "./components/ClientsPage";
import { CloseDialog } from "./components/CloseDialog";
import { Disclaimer } from "./components/Disclaimer";
import { ChartIcon, GearIcon, MonitorIcon, ServerIcon, Spinner } from "./components/icons";
import { ServerBrowser } from "./components/ServerBrowser";
import { SettingsPage } from "./components/SettingsPage";
import { Avatar, Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { Tab, TabStrip } from "./components/TabStrip";
import { TitleBar } from "./components/TitleBar";
import { accountName, api, errorText, rateLimitSeconds, type Account, type ClientEvent, type ClientInfo, type FriendInGame, type Server, type Status } from "./lib/api";
import { ageText, clearCache, readCache, writeCache, type CacheEntry } from "./lib/serverCache";
import { applyTheme, backendPrefs, DEFAULT_SETTINGS, themeAccent, type Settings } from "./lib/settings";
import { usePersistent } from "./lib/storage";
import {
  RECENT_LIMIT,
  type AccountMeta,
  type Filters,
  type LastServer,
  type Preset,
  type JoinMode,
  type LiveStatus,
  type LogEntry,
  type SavedGame,
  type SortMode,
  type WatchEntry,
} from "./lib/types";

const SERVERS_TAB = "__servers__";
const SETTINGS_TAB = "__settings__";
const CLIENTS_TAB = "__clients__";
const ANALYTICS_TAB = "__analytics__";
const isAppTab = (t: string) => t === SERVERS_TAB || t === SETTINGS_TAB || t === CLIENTS_TAB || t === ANALYTICS_TAB;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export default function App() {
  // ---- persisted settings ----
  const [agreed, setAgreed] = usePersistent("agreed", false);
  const [primary, setPrimary] = usePersistent<string | null>("primary", null);
  // Accounts selected in the sidebar, in the order they were picked. The
  // first one is the primary.
  const [selection, setSelection] = usePersistent<string[]>("selection", []);
  const [joinMode, setJoinMode] = usePersistent<JoinMode>("joinMode", "primary");
  const [gap, setGap] = usePersistent("gap", 10);
  const [placeId, setPlaceId] = usePersistent("placeId", "");
  const [saved, setSaved] = usePersistent<WatchEntry[]>("saved", []);
  const [recent, setRecent] = usePersistent<WatchEntry[]>("recent", []);
  const [games, setGames] = usePersistent<SavedGame[]>("games", []);
  const [accountMeta, setAccountMeta] = usePersistent<Record<string, AccountMeta>>("accountMeta", {});
  const [presets, setPresets] = usePersistent<Preset[]>("presets", []);
  const [lastServers, setLastServers] = usePersistent<Record<string, LastServer>>("lastServers", {});
  const [sortMode, setSortMode] = usePersistent<SortMode>("sortMode", "most");
  const [filters, setFilters] = usePersistent<Filters>("filters", { lowPing: false, freeSlots: false, friendsOnly: false });
  const [panelOpen, setPanelOpen] = usePersistent("panelOpen", true);
  const [panelHeight, setPanelHeight] = usePersistent("panelHeight", 170);
  const [storedSettings, setSettings] = usePersistent<Settings>("settings2", DEFAULT_SETTINGS);
  const settings = useMemo(() => ({ ...DEFAULT_SETTINGS, ...storedSettings }), [storedSettings]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [clients, setClients] = useState<ClientInfo[]>([]);

  // Settings the Rust side needs (zoom, pages kept loaded, client watchdog).
  const prefsKey = JSON.stringify(backendPrefs(settings));
  const prefsError = useRef<string | null>(null);
  useEffect(() => {
    // Said once per distinct error: the watchdog keeps its old settings until it works.
    api
      .setPrefs(JSON.parse(prefsKey))
      .then(() => (prefsError.current = null))
      .catch((e) => {
        const msg = errorText(e);
        if (prefsError.current !== msg) log(`Settings not applied: ${msg}`, "error");
        prefsError.current = msg;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsKey]);

  // ---- session state ----
  const [status, setStatus] = useState<Status | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [identifying, setIdentifying] = useState<Set<string>>(new Set());
  const [tabs, setTabs] = useState<string[]>([]);
  const [signIns, setSignIns] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState(SERVERS_TAB);
  const [servers, setServers] = useState<Server[]>([]);
  const [loadedPlace, setLoadedPlace] = useState<number | null>(null);
  const [currentGame, setCurrentGame] = useState<SavedGame | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listVersion, setListVersion] = useState(0);
  // Roblox's "slow down": no server requests until this time.
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const cooldownRef = useRef(0);
  cooldownRef.current = cooldownUntil;
  const [nowTick, setNowTick] = useState(Date.now());
  const [loading, setLoading] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  // When the shown list was fetched, and whether it came from the cache.
  const [listSavedAt, setListSavedAt] = useState<number | null>(null);
  const [listFromCache, setListFromCache] = useState(false);
  const [accountsReady, setAccountsReady] = useState(false);
  const [minuteTick, setMinuteTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setMinuteTick(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  // Bumped on every new list; a background loader stops when it changes.
  const listGen = useRef(0);
  const [statuses, setStatuses] = useState<Record<string, LiveStatus>>({});
  const [lastCheck, setLastCheck] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [friends, setFriends] = useState<FriendInGame[] | null>(null);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logId = useRef(0);

  const log = useCallback((text: string, level: LogEntry["level"] = "info", account?: string) => {
    setLogs((l) => [{ id: ++logId.current, time: clock(), text, level, account }, ...l].slice(0, 300));
  }, []);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const gameNames = useMemo(() => {
    const m = new Map<number, string>(games.map((g) => [g.placeId, g.name]));
    if (currentGame) m.set(currentGame.placeId, currentGame.name);
    return m;
  }, [games, currentGame]);
  const nameOf = useCallback(
    (id: string) => {
      const a = byId.get(id);
      return a ? { name: accountName(a), color: a.color } : null;
    },
    [byId],
  );

  // ---- theme and size ----
  const sendBoundsRef = useRef<() => Promise<void> | undefined>(undefined);
  useEffect(() => applyTheme(settings), [settings]);
  const scaleRef = useRef(settings.scale);
  useEffect(() => {
    scaleRef.current = settings.scale;
    let zoom: Promise<void>;
    try {
      zoom = getCurrentWebview().setZoom(settings.scale);
    } catch {
      zoom = Promise.resolve();
    }
    zoom.catch(() => {}).finally(() => void sendBoundsRef.current?.());
  }, [settings.scale]);

  // ---- rate limit countdown ----
  useEffect(() => {
    api.serverCooldown().then((s) => s > 0 && setCooldownUntil(Date.now() + s * 1000)).catch(() => {});
  }, []);
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [cooldownUntil]);
  const cooldownLeft = Math.max(0, Math.ceil((cooldownUntil - nowTick) / 1000));
  const noteRateLimit = (e: unknown) => {
    const secs = rateLimitSeconds(e);
    if (secs == null) return false;
    setCooldownUntil(Date.now() + secs * 1000);
    setNowTick(Date.now());
    return true;
  };

  // ---- status ----
  useEffect(() => {
    const tick = () => api.status().then(setStatus).catch(() => {});
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, []);

  // ---- running Roblox clients ----
  const nameWindowsRef = useRef(settings.nameWindows);
  nameWindowsRef.current = settings.nameWindows;
  // null until the user has touched it, so a fresh start changes nothing.
  const hideTaskbarRef = useRef<boolean | null>(settings.hideTaskbar ? true : null);
  const refreshClients = useCallback(
    () => api.listClients(nameWindowsRef.current, hideTaskbarRef.current).then(setClients).catch(() => {}),
    [],
  );
  const setHideTaskbar = (v: boolean) => {
    hideTaskbarRef.current = v;
    setSettings({ ...settings, hideTaskbar: v });
    setTimeout(() => void refreshClients(), 50);
  };
  useEffect(() => {
    void refreshClients();
    const t = setInterval(refreshClients, 3000);
    return () => clearInterval(t);
  }, [refreshClients]);
  const clientByAccount = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of clients) if (c.accountId && m[c.accountId] == null) m[c.accountId] = c.pid;
    return m;
  }, [clients]);
  const clientAction = async (pid: number, action: "focus" | "minimize" | "park" | "unpark" | "kill") => {
    try {
      await api.clientAction(pid, action);
      if (action === "kill") log(`Ended Roblox client ${pid}`);
    } catch (e) {
      log(errorText(e), "error");
    }
    setTimeout(() => void refreshClients(), 400);
  };
  const arrangeClients = async (mode: "tile" | "minimize" | "park" | "unpark", pids?: number[]) => {
    try {
      await api.arrangeClients(pids ?? clients.map((c) => c.pid), mode);
    } catch (e) {
      log(errorText(e), "error");
    }
    setTimeout(() => void refreshClients(), 400);
  };

  // ---- accounts ----
  const refreshAccounts = useCallback(async () => {
    try {
      setAccounts(await api.listAccounts());
    } catch (e) {
      log(`Accounts: ${errorText(e)}`, "error");
    }
    setAccountsReady(true);
  }, [log]);
  useEffect(() => void refreshAccounts(), [refreshAccounts]);

  // Older profiles have no Roblox name yet: look it up once per session.
  const tried = useRef(new Set<string>());
  useEffect(() => {
    const unknown = accounts.filter((a) => !a.userId && !tried.current.has(a.id));
    if (!unknown.length) return;
    unknown.forEach((a) => tried.current.add(a.id));
    (async () => {
      for (const a of unknown) {
        setIdentifying((s) => new Set(s).add(a.id));
        try {
          const found = await api.refreshIdentity(a.id);
          if (found) log(`Signed in as @${found.username}`, "ok", a.id);
        } catch (e) {
          log(`Could not read the account name: ${errorText(e)}`, "error", a.id);
        }
        setIdentifying((s) => {
          const n = new Set(s);
          n.delete(a.id);
          return n;
        });
      }
      await refreshAccounts();
    })();
  }, [accounts, log, refreshAccounts]);

  // Avatars for accounts we know (asked once per user per session).
  const askedAvatars = useRef(new Set<number>());
  useEffect(() => {
    const ids = accounts.map((a) => a.userId).filter((x): x is number => !!x && !askedAvatars.current.has(x));
    if (!ids.length) return;
    ids.forEach((id) => askedAvatars.current.add(id));
    api
      .avatars(ids)
      .then((m) => Object.keys(m).length && setAvatars((a) => ({ ...a, ...m })))
      .catch(() => {});
  }, [accounts]);

  // Keep the selection to accounts that exist; start with the old primary
  // (or the first account) selected. The primary follows the selection.
  const selectionStarted = useRef(false);
  useEffect(() => {
    if (!accounts.length) return;
    const valid = selection.filter((id) => byId.has(id));
    if (!selectionStarted.current) {
      selectionStarted.current = true;
      if (!valid.length) return setSelection([primary && byId.has(primary) ? primary : accounts[0].id]);
    }
    if (valid.length !== selection.length) setSelection(valid);
  }, [accounts, byId, selection, setSelection, primary]);
  useEffect(() => {
    if (selection[0] && selection[0] !== primary) setPrimary(selection[0]);
    if (primary && !byId.has(primary) && accounts.length) setPrimary(selection[0] ?? accounts[0].id);
  }, [selection, primary, setPrimary, byId, accounts]);

  // ---- tabs: account webviews drawn over the content area ----
  const viewRef = useRef<HTMLDivElement>(null);
  const sendBounds = useCallback(() => {
    const el = viewRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    // The UI is zoomed; account webviews are not, so convert to window units.
    const z = scaleRef.current;
    return api.setViewBounds({ x: r.left * z, y: r.top * z, width: r.width * z, height: r.height * z }).catch(() => {});
  }, []);
  sendBoundsRef.current = sendBounds;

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

  // Panel resizing moves the box without resizing the window.
  useEffect(() => void sendBounds(), [panelOpen, panelHeight, sendBounds]);

  useEffect(() => {
    (async () => {
      try {
        if (isAppTab(activeTab)) {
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

  const openTab = (id: string) => {
    setTabs((t) => (t.includes(id) ? t : [...t, id]));
    setActiveTab(id);
  };

  const dropTab = (id: string) => {
    setTabs((t) => t.filter((x) => x !== id));
    setActiveTab((cur) => (cur === id ? SERVERS_TAB : cur));
    if (id === SETTINGS_TAB) setSettingsOpen(false);
  };

  const openClients = () => setActiveTab(CLIENTS_TAB);

  const openAnalytics = () => {
    setAnalyticsOpen(true);
    setActiveTab(ANALYTICS_TAB);
  };

  const openSettings = () => {
    setSettingsOpen(true);
    setActiveTab(SETTINGS_TAB);
  };

  const closeTab = async (id: string) => {
    if (id === SETTINGS_TAB || id === ANALYTICS_TAB) {
      if (id === SETTINGS_TAB) setSettingsOpen(false);
      else setAnalyticsOpen(false);
      setActiveTab((cur) => (cur === id ? SERVERS_TAB : cur));
      return;
    }
    dropTab(id);
    try {
      if (signIns.includes(id)) {
        setSignIns((s) => s.filter((x) => x !== id));
        await api.cancelSignIn(id);
        log("Sign-in cancelled");
      } else {
        await api.closeAccountView(id);
      }
    } catch (e) {
      log(errorText(e), "error");
    }
  };

  // ---- adding accounts: sign in, then it closes itself ----
  const startSignIn = async () => {
    try {
      const id = await api.beginSignIn();
      setSignIns((s) => [...s, id]);
      openTab(id);
      log("Sign in on the new tab. It closes by itself once you're in.");
    } catch (e) {
      log(`Sign-in: ${errorText(e)}`, "error");
    }
  };

  useEffect(() => {
    const subs = [
      listen<[string, Account]>("account-added", async ({ payload: [id, acc] }) => {
        setSignIns((s) => s.filter((x) => x !== id));
        dropTab(id);
        await refreshAccounts();
        log(`Added @${acc.username}`, "ok", id);
      }),
      listen<[string, Account]>("account-duplicate", ({ payload: [id, existing] }) => {
        setSignIns((s) => s.filter((x) => x !== id));
        dropTab(id);
        log(`@${existing.username} is already added`, "error");
      }),
      listen<[string, string]>("account-error", ({ payload: [, err] }) => log(`Sign-in: ${err}`, "error")),
      listen<[string, string]>("launch-failed", ({ payload: [id, err] }) => log(`Couldn't launch: ${err}`, "error", id)),
      listen<[string, boolean]>("launched", ({ payload: [id, ok] }) => {
        clearTimeout(promptTimers.current.get(id));
        promptTimers.current.delete(id);
        // Failures arrive as their own message, with the reason.
        if (ok) log("Roblox launched", "ok", id);
      }),
      listen<[string, string, "info" | "ok" | "error"]>("multi-log", ({ payload: [id, text, level] }) => log(text, level, id)),
      listen<[string | null, ClientEvent]>("client-event", ({ payload: [id, e] }) => {
        const what =
          e.kind === "idle" ? "Idle-kicked" : e.kind === "kicked" ? "Kicked" : e.kind === "lost" ? "Lost connection" : "Disconnected";
        const detail = [e.code ? `code ${e.code}` : "", e.message ?? ""].filter(Boolean).join(", ");
        log(`Client ${e.pid}: ${what}${detail ? ` (${detail})` : ""}, ${e.action}`, "error", id ?? undefined);
        setTimeout(() => void refreshClients(), 300);
      }),
    ];
    return () => subs.forEach((s) => void s.then((f) => f()));
  }, [log, refreshAccounts, refreshClients]);

  const removeAccount = async (id: string) => {
    const name = nameOf(id)?.name;
    dropTab(id);
    try {
      await api.removeAccount(id);
      log(`Removed ${name ?? "account"}`);
      // Nothing else should keep pointing at it.
      setPresets((list) => list.map((p) => (p.accountIds.includes(id) ? { ...p, accountIds: p.accountIds.filter((x) => x !== id) } : p)));
      const drop = <T,>(m: Record<string, T>) => {
        if (!(id in m)) return m;
        const n = { ...m };
        delete n[id];
        return n;
      };
      setAccountMeta(drop);
      setLastServers(drop);
    } catch (e) {
      log(`Remove: ${errorText(e)}`, "error");
    }
    await refreshAccounts();
  };

  // ---- games ----
  const addGame = async (place: number): Promise<string | null> => {
    try {
      const g = await api.gameInfo(place);
      if (!g) return "No game with that Place ID";
      setGames((list) => [...list, { placeId: place, name: g.name, iconUrl: g.iconUrl }]);
      return null;
    } catch (e) {
      return errorText(e);
    }
  };

  // The game pull tab on account pages (overlay.js): keep its "Saved" state
  // and colour in step, and act on its buttons.
  const savedIds = games.map((g) => g.placeId).join(",");
  useEffect(() => {
    api.syncOverlay(savedIds ? savedIds.split(",").map(Number) : [], themeAccent(settings)).catch(() => {});
  }, [savedIds, settings]);
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const pullTabRef = useRef<(id: string, action: string, place: number, name: string) => void>(() => {});
  pullTabRef.current = (id, action, place, name) => {
    if (action === "servers") {
      log(`Opening servers for ${name || place}`, "info", id);
      selectGame({ placeId: place, name: name || String(place) });
    } else if (action === "save") {
      if (gamesRef.current.some((g) => g.placeId === place)) return;
      void addGame(place).then((err) => log(err ? `Save game: ${err}` : `Saved ${name || place} to Games`, err ? "error" : "ok", id));
    }
  };
  useEffect(() => {
    const un = listen<[string, string, number, string]>("account-action", ({ payload: [id, action, place, name] }) =>
      pullTabRef.current(id, action, place, name),
    );
    return () => void un.then((f) => f());
  }, []);

  // ---- servers ----
  const markAlive = (list: Server[]) =>
    setStatuses((s) => {
      const n = { ...s };
      for (const d of list) n[d.id] = { id: d.id, status: "alive", playing: d.playing, maxPlayers: d.maxPlayers, ping: d.ping };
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

  const viaRef = useRef<string | null>(null);
  const checkWatched = useCallback(async () => {
    const list = watchedRef.current;
    if (!list.length || checking.current || Date.now() < cooldownRef.current) return;
    checking.current = true;
    try {
      const byPlace = new Map<number, string[]>();
      for (const w of list) byPlace.set(w.placeId, [...(byPlace.get(w.placeId) ?? []), w.jobId]);
      for (const [place, ids] of byPlace) {
        for (let i = 0; i < ids.length; i += 50) {
          const results = await api.checkServers(place, ids.slice(i, i + 50), viaRef.current);
          setStatuses((s) => {
            const n = { ...s };
            for (const r of results) n[r.id] = r;
            return n;
          });
        }
      }
      setLastCheck(clock());
    } catch (e) {
      // A "slow down" here just pauses checks; the countdown shows it.
      if (!noteRateLimit(e)) log(`Server check: ${errorText(e)}`, "error");
    } finally {
      checking.current = false;
    }
  }, [log]);

  const watchKey = watched.map((w) => w.jobId).sort().join(",");
  useEffect(() => {
    // Don't fire right at startup or on every change: give Load priority.
    const first = setTimeout(() => void checkWatched(), 15_000);
    if (!settings.checkEvery) return () => clearTimeout(first);
    const t = setInterval(checkWatched, settings.checkEvery * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [watchKey, checkWatched, settings.checkEvery]);

  const cacheTtl = settings.cacheMinutes * 60_000;

  /** Show a saved list instead of asking Roblox. */
  const applyCache = (c: CacheEntry) => {
    listGen.current++; // stops any background loader for the old list
    setLoadingAll(false);
    setServers(c.servers);
    setListVersion((v) => v + 1);
    setLoadedPlace(c.placeId);
    setCursor(c.cursor);
    markAlive(c.servers);
    setListSavedAt(c.savedAt);
    setListFromCache(true);
    const known = games.find((g) => g.placeId === c.placeId);
    if (known) setCurrentGame(known);
    else if (c.game) setCurrentGame({ placeId: c.placeId, name: c.game.name, iconUrl: c.game.iconUrl });
    else {
      setCurrentGame(null);
      api.gameInfo(c.placeId).then((g) => g && setCurrentGame({ placeId: c.placeId, name: g.name, iconUrl: g.iconUrl })).catch(() => {});
    }
    log(`Showing ${c.servers.length} saved servers for place ${c.placeId} (from ${ageText(c.savedAt)})`);
  };

  const saveCache = (place: number, ascending: boolean, list: Server[], next: string | null) => {
    if (cacheTtl <= 0) return;
    const g = currentGameRef.current;
    writeCache({
      placeId: place,
      ascending,
      servers: list,
      cursor: next,
      savedAt: Date.now(),
      game: g && g.placeId === place ? { name: g.name, iconUrl: g.iconUrl } : null,
    });
  };

  /**
   * reset: start the list over (vs. fetch the next page).
   * force: skip the cache (the Refresh button, or the cache expiring).
   */
  const loadServers = async (reset: boolean, placeOverride?: number, sortOverride?: SortMode, force = false) => {
    const place = placeOverride ?? Number(placeId);
    if (!Number.isInteger(place) || place <= 0) return log("Place ID must be a number", "error");
    const ascending = (sortOverride ?? sortMode) === "fewest";
    if (reset && !force) {
      const cached = readCache(place, ascending, cacheTtl);
      if (cached) return applyCache(cached);
    }
    if (Date.now() < cooldownRef.current) return;
    setLoading(true);
    try {
      const fresh = reset || place !== loadedPlace;
      const page = await api.listServers(place, fresh ? null : cursor, ascending, viaRef.current);
      if (fresh) {
        setServers(page.data);
        setListVersion((v) => v + 1);
        setListSavedAt(Date.now());
        setListFromCache(false);
        if (place !== loadedPlace) {
          setLoadedPlace(place);
          const known = games.find((g) => g.placeId === place);
          setCurrentGame(known ?? null);
          if (!known)
            api.gameInfo(place).then((g) => g && setCurrentGame({ placeId: place, name: g.name, iconUrl: g.iconUrl })).catch(() => {});
        }
      } else {
        setServers((s) => [...s, ...page.data.filter((d) => !s.some((x) => x.id === d.id))]);
      }
      setCursor(page.nextPageCursor ?? null);
      markAlive(page.data);
      if (fresh) {
        const gen = ++listGen.current;
        if (page.nextPageCursor) void loadRest(gen, place, page.nextPageCursor, ascending, page.data);
        else {
          log(`Loaded ${page.data.length} servers for place ${place}`);
          saveCache(place, ascending, page.data, null);
        }
      }
      if (reset) {
        // A full refresh also re-checks saved/recent, after a short pause.
        setTimeout(() => void checkWatched(), 3000);
        if (friends) void fetchFriends();
      }
    } catch (e) {
      const secs = rateLimitSeconds(e);
      if (noteRateLimit(e)) log(`Roblox asked Irish to slow down. Loading again is possible in ${secs} s.`, "error");
      else log(`Servers: ${errorText(e)}`, "error");
    } finally {
      setLoading(false);
    }
  };

  // Fetch every remaining page, one request at a time (paced by Irish's
  // Rust side). Waits out a "slow down" and continues. Stops if a new list
  // is loaded, or at the server limit from Settings (none if set to 0).
  const loadRest = async (gen: number, place: number, start: string, ascending: boolean, first: Server[]) => {
    let next: string | null = start;
    let pages = 1;
    // Roblox sends 50 servers per page.
    const maxPages = settings.serverLimit > 0 ? Math.ceil(settings.serverLimit / 50) : Infinity;
    const all: Server[] = [...first];
    const seen = new Set(first.map((x) => x.id));
    setLoadingAll(true);
    try {
      while (next && pages < maxPages && gen === listGen.current) {
        try {
          const page = await api.listServers(place, next, ascending, viaRef.current);
          if (gen !== listGen.current) return;
          pages++;
          for (const d of page.data) if (!seen.has(d.id)) (seen.add(d.id), all.push(d));
          setServers((s) => {
            const have = new Set(s.map((x) => x.id));
            return [...s, ...page.data.filter((d) => !have.has(d.id))];
          });
          markAlive(page.data);
          next = page.nextPageCursor ?? null;
          setCursor(next);
        } catch (e) {
          const secs = rateLimitSeconds(e);
          if (secs == null) {
            log(`Servers: ${errorText(e)}`, "error");
            return;
          }
          noteRateLimit(e);
          log(`Roblox asked Irish to slow down. Continuing in ${secs} s.`, "error");
          await sleep(secs * 1000 + 500);
        }
      }
      if (gen === listGen.current) {
        log(
          next
            ? `Loaded ${all.length} servers for place ${place} (stopped at your limit of ${settings.serverLimit}; change it in Settings → Servers)`
            : `Loaded all ${all.length} servers for place ${place}`,
          "ok",
        );
        saveCache(place, ascending, all, next);
      }
    } finally {
      if (gen === listGen.current) setLoadingAll(false);
    }
  };

  const changeSort = (m: SortMode) => {
    const wasAsc = sortMode === "fewest";
    setSortMode(m);
    // "Fewest players" is sorted by Roblox, so switching to or from it reloads.
    if (loadedPlace && wasAsc !== (m === "fewest")) void loadServers(true, loadedPlace, m);
  };

  const selectGame = (g: SavedGame) => {
    setPlaceId(String(g.placeId));
    setActiveTab(SERVERS_TAB);
    // Already showing (or still loading) this game: nothing to fetch.
    if (g.placeId === loadedPlace && (servers.length > 0 || loading || loadingAll)) return;
    void loadServers(true, g.placeId);
  };

  const toggleSave = (place: number, jobId: string) =>
    setSaved((s) =>
      s.some((w) => w.jobId === jobId) ? s.filter((w) => w.jobId !== jobId) : [{ placeId: place, jobId, at: Date.now() }, ...s],
    );

  // ---- friends (through the primary account) ----
  const primaryAccount = primary ? byId.get(primary) : undefined;
  // Server lists go through the primary account's roblox.com page when signed in.
  viaRef.current = primaryAccount?.userId ? primaryAccount.id : null;
  const fetchFriends = async () => {
    if (!primaryAccount?.userId) return log("Sign in a primary account to see friends", "error");
    setFriendsLoading(true);
    try {
      const list = await api.friendsInGame(primaryAccount.id);
      setFriends(list);
      log(`${list.length} friends in a game right now`, "info", primaryAccount.id);
    } catch (e) {
      log(`Friends: ${errorText(e)}`, "error", primaryAccount.id);
    } finally {
      setFriendsLoading(false);
    }
  };
  useEffect(() => setFriends(null), [primary]);

  // ---- joining ----
  // Every tag in use, for "join a group".
  const allTags = useMemo(
    () => [...new Set(Object.values(accountMeta).flatMap((m) => m.tags))].sort((a, b) => a.localeCompare(b)),
    [accountMeta],
  );
  // A group whose tag nobody has any more: back to Selected.
  useEffect(() => {
    if (joinMode.startsWith("tag:") && accounts.length && !allTags.includes(joinMode.slice(4))) setJoinMode("primary");
  }, [joinMode, allTags, accounts.length, setJoinMode]);
  const joinTargets = useMemo(() => {
    const signed = accounts.filter((a) => a.userId);
    // "primary" is the Selected mode: the selected accounts, in pick order.
    if (joinMode === "primary") {
      // Nothing selected: the last picked account (still the primary) joins.
      const ids = selection.length ? selection : primary ? [primary] : [];
      return ids.filter((id) => byId.get(id)?.userId);
    }
    const pool = joinMode.startsWith("tag:")
      ? signed.filter((a) => accountMeta[a.id]?.tags.includes(joinMode.slice(4)))
      : signed;
    // Primary first when it's part of the group.
    const ids = pool.map((a) => a.id);
    return ids.includes(primary ?? "") ? [primary!, ...ids.filter((id) => id !== primary)] : ids;
  }, [joinMode, primary, accounts, accountMeta, selection, byId]);

  const joinLabel = !accounts.length
    ? "Add an account first"
    : joinMode === "primary"
      ? !joinTargets.length
        ? selection.length
          ? "Selected accounts aren't signed in"
          : "Select accounts in the sidebar"
        : joinTargets.length === 1
          ? `as ${accountName(byId.get(joinTargets[0]))}${selection.length ? "" : " (last picked)"}`
          : `${joinTargets.length} selected, ${accountName(byId.get(joinTargets[0]))} first`
      : `${joinTargets.length} account${joinTargets.length === 1 ? "" : "s"}${
          joinMode.startsWith("tag:") ? ` tagged ${joinMode.slice(4)}` : ", primary first"
        }`;

  // A failed join usually means the account's roblox.com page needs
  // attention (signed out, verification): show that tab.
  const promptTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const showTabAfterFailure = (id: string) => {
    if (!settings.showPromptTab) return;
    setTabs((t) => (t.includes(id) ? t : [...t, id]));
    setActiveTab(id);
  };

  const join = (place: number, jobId: string) => joinWith(place, jobId, joinTargets, gap);
  const joinWith = async (place: number, jobId: string, allTargets: string[], gapSecs: number) => {
    if (joining || !allTargets.length) return;
    // A second client for the same account makes Roblox disconnect the
    // first one (error 273), so accounts already in a game are left alone.
    const busy = allTargets.filter((id) => clientByAccount[id] != null);
    for (const id of busy) log("Already has a Roblox client open: not joined. End that client first to move it.", "error", id);
    const targets = allTargets.filter((id) => clientByAccount[id] == null);
    if (!targets.length) return;
    setJoining(true);
    setRecent((r) => [{ placeId: place, jobId, at: Date.now() }, ...r.filter((x) => x.jobId !== jobId)].slice(0, RECENT_LIMIT));
    setStatuses((s) => (s[jobId] ? s : { ...s, [jobId]: { id: jobId, status: "checking" } }));
    try {
      for (let i = 0; i < targets.length; i++) {
        const id = targets[i];
        try {
          // Resolves once Roblox was started with this account's login.
          await api.join(id, place, jobId);
          log(`joined ${jobId.slice(0, 8)}…`, "info", id);
          setLastServers((m) => ({ ...m, [id]: { placeId: place, jobId, at: Date.now() } }));
          if (settings.openTabOnJoin) setTabs((t) => (t.includes(id) ? t : [...t, id]));
        } catch (e) {
          log(`Couldn't join: ${errorText(e)}`, "error", id);
          showTabAfterFailure(id);
        }
        if (i < targets.length - 1 && gapSecs > 0) await sleep(gapSecs * 1000);
      }
    } finally {
      setJoining(false);
    }
  };

  // ---- closing the window: tray or quit (asked, or as Settings says) ----
  const [closing, setClosing] = useState(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useEffect(() => {
    const un = listen("close-requested", () => {
      void api.closeSeen().catch(() => {});
      const how = settingsRef.current.closeAction;
      if (how === "tray") void api.hideToTray();
      else if (how === "quit") void api.quitApp();
      else setClosing(true);
    });
    return () => void un.then((f) => f());
  }, []);
  // An account page is a native view that would cover the dialog: hide it
  // while the dialog is up, and show it again if the dialog is cancelled.
  useEffect(() => {
    if (closing) void api.hideAccounts().catch(() => {});
  }, [closing]);
  const finishClose = (how: "tray" | "quit" | null, remember: boolean) => {
    setClosing(false);
    if (how && remember) setSettings({ ...settings, closeAction: how });
    if (how === "tray") void api.hideToTray();
    else if (how === "quit") void api.quitApp();
    if (how !== "quit" && !isAppTab(activeTab)) {
      void (async () => {
        await sendBoundsRef.current?.();
        await api.showAccount(activeTab).catch(() => {});
      })();
    }
  };

  // ---- launch presets ----
  /** A public server with room for `n` more players: the fullest such one. */
  const pickServer = async (place: number, n: number): Promise<string | null> => {
    const page = await api.listServers(place, null, false, viaRef.current);
    const open = page.data.filter((x) => x.maxPlayers - x.playing >= 1);
    const fits = open.filter((x) => x.maxPlayers - x.playing >= n).sort((a, b) => b.playing - a.playing);
    const best = fits[0] ?? open.sort((a, b) => b.maxPlayers - b.playing - (a.maxPlayers - a.playing))[0];
    return best?.id ?? null;
  };

  /** Join accounts to a game together: the given server, or one with room for all. */
  const joinTogether = async (label: string, place: number, gameName: string, ids: string[], gapSecs: number, jobId?: string | null) => {
    if (joining) return log("Another join is still running", "error");
    const targets = ids.filter((id) => byId.get(id)?.userId);
    const removed = ids.filter((id) => !byId.has(id)).length;
    const missing = ids.length - targets.length - removed;
    if (!targets.length) return log(`${label}: none of these accounts is signed in`, "error");
    let job = jobId ?? null;
    try {
      if (!job) {
        job = await pickServer(place, targets.length);
        if (!job) return log(`${label}: no public server with room right now`, "error");
      }
      log(
        `${label}: ${targets.length} account${targets.length === 1 ? "" : "s"} into ${gameName}${
          missing ? ` (${missing} not signed in, skipped)` : ""
        }${removed ? ` (${removed} removed from Irish, skipped)` : ""}`,
      );
      await joinWith(place, job, targets, gapSecs);
    } catch (e) {
      log(`${label}: ${errorText(e)}`, "error");
    }
  };

  const runPreset = async (presetId: string) => {
    const p = presets.find((x) => x.id === presetId);
    if (!p) return log("That preset no longer exists", "error");
    await joinTogether(`Preset ${p.name}`, p.placeId, p.gameName, p.accountIds, p.gap, p.jobId);
  };
  const runPresetRef = useRef(runPreset);
  runPresetRef.current = runPreset;

  const savePreset = (x: { name: string; game: SavedGame; accountIds: string[]; gap: number }) => {
    setPresets((list) => [
      ...list,
      {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: x.name,
        placeId: x.game.placeId,
        gameName: x.game.name,
        accountIds: x.accountIds,
        gap: x.gap,
        jobId: null,
      },
    ]);
    if (!games.some((g) => g.placeId === x.game.placeId)) setGames((g) => [...g, x.game]);
    log(`Saved preset “${x.name}”`, "ok");
  };

  // The tray menu lists presets and can start them.
  const presetKey = presets.map((p) => `${p.id}:${p.name}`).join("|");
  useEffect(() => {
    api.setTrayPresets(presets.map((p) => ({ id: p.id, name: p.name }))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetKey]);
  useEffect(() => {
    const un = listen<string>("run-preset", ({ payload }) => void runPresetRef.current(payload));
    return () => void un.then((f) => f());
  }, []);

  // ---- rejoin where an account last was ----
  // Clients report the server they're in from their own log (monitor.rs).
  useEffect(() => {
    const seen: Record<string, LastServer> = {};
    for (const c of clients) {
      const w = c.watch;
      if (c.accountId && w?.phase === "in-game" && w.placeId && w.jobId) {
        seen[c.accountId] = { placeId: w.placeId, jobId: w.jobId, at: Date.now() };
      }
    }
    const ids = Object.keys(seen).filter((id) => lastServers[id]?.jobId !== seen[id].jobId);
    if (ids.length) setLastServers((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, seen[id]])) }));
  }, [clients, lastServers, setLastServers]);

  /** Send accounts back to the server each was last in, one after another. */
  const rejoinLast = async (ids: string[]) => {
    if (joining) return log("Another join is still running", "error");
    for (const id of ids) {
      const last = lastServers[id];
      if (last) await joinWith(last.placeId, last.jobId, [id], 0);
    }
  };

  // ---- global hotkeys (registered by Rust; see desk.rs) ----
  const hotkeyKey = JSON.stringify([settings.hotkeys, primary]);
  useEffect(() => {
    api
      .setHotkeys({ ...settings.hotkeys, primaryAccount: primary })
      .then((failed) => failed.forEach(([key, why]) => log(`Hotkey ${key}: ${why}`, "error")))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotkeyKey]);

  // ---- cache: refresh when it expires, load the last game on start ----
  const currentGameRef = useRef(currentGame);
  currentGameRef.current = currentGame;
  const loadRef = useRef(loadServers);
  loadRef.current = loadServers;

  useEffect(() => {
    if (!loadedPlace || !listSavedAt || cacheTtl <= 0) return;
    const wait = Math.max(1000, listSavedAt + cacheTtl - Date.now());
    const t = setTimeout(() => {
      if (Date.now() < cooldownRef.current) {
        // Roblox asked us to wait: try again right after.
        setListSavedAt(Date.now() - cacheTtl + (cooldownRef.current - Date.now()) + 1000);
        return;
      }
      log("Server list is older than the cache time: refreshing");
      void loadRef.current(true, loadedPlace, undefined, true);
    }, wait);
    return () => clearTimeout(t);
  }, [loadedPlace, listSavedAt, cacheTtl, log]);

  // Wait for accounts so the first request can go through the primary account.
  const startedRef = useRef(false);
  useEffect(() => {
    if (!accountsReady || startedRef.current) return;
    startedRef.current = true;
    const place = Number(placeId);
    if (Number.isInteger(place) && place > 0) void loadRef.current(true, place);
  }, [accountsReady, placeId]);

  // ---- render ----
  const showingAccount = !isAppTab(activeTab);

  return (
    <div className="flex h-full flex-col">
      <TitleBar
        onSettings={openSettings}
        sidebarHidden={settings.sidebarHidden}
        onToggleSidebar={() => setSettings({ ...settings, sidebarHidden: !settings.sidebarHidden })}
      />

      <div
        className="grid min-h-0 flex-1"
        style={{
          gridTemplateColumns: settings.sidebarHidden ? "minmax(0,1fr)" : "232px minmax(0,1fr)",
          gridTemplateRows: "minmax(0,1fr)",
        }}
      >
        {!settings.sidebarHidden && <Sidebar
          accounts={accounts}
          avatars={avatars}
          identifying={identifying}
          selected={selection}
          primary={primary}
          onSelect={setSelection}
          onOpen={openTab}
          onSignIn={startSignIn}
          signingIn={false}
          clientByAccount={clientByAccount}
          onFocusClient={(pid) => void clientAction(pid, "focus")}
          onRemove={removeAccount}
          games={games}
          activePlace={loadedPlace}
          onSelectGame={selectGame}
          onAddGame={addGame}
          onRemoveGame={(id) => setGames((g) => g.filter((x) => x.placeId !== id))}
          meta={accountMeta}
          onMeta={(id, m) => setAccountMeta((all) => ({ ...all, [id]: m }))}
          lastServers={lastServers}
          gameNames={gameNames}
          onRejoin={(ids) => void rejoinLast(ids)}
          loadedGame={currentGame}
          onJoinTogether={(ids, g) => void joinTogether("Join", g.placeId, g.name, ids, gap)}
          onSavePreset={savePreset}
          defaultGap={gap}
          log={(text, level) => log(text, level ?? "info")}
          joining={joining}
          presets={presets}
          onRunPreset={(id) => void runPreset(id)}
          onRemovePreset={(id) => setPresets((l) => l.filter((x) => x.id !== id))}
          onRenamePreset={(id, name) => setPresets((l) => l.map((x) => (x.id === id ? { ...x, name } : x)))}
        />}

        <main className="flex min-h-0 min-w-0 flex-col">
          <TabStrip>
            <Tab active={activeTab === SERVERS_TAB} onClick={() => setActiveTab(SERVERS_TAB)}>
              <ServerIcon width={13} height={13} /> Servers
            </Tab>
            <Tab active={activeTab === CLIENTS_TAB} onClick={() => setActiveTab(CLIENTS_TAB)}>
              <MonitorIcon width={13} height={13} /> Clients
              <span className={clients.length ? "text-deal" : "text-faint"}>{clients.length}</span>
            </Tab>
            {analyticsOpen && (
              <Tab active={activeTab === ANALYTICS_TAB} onClick={() => setActiveTab(ANALYTICS_TAB)} onClose={() => closeTab(ANALYTICS_TAB)}>
                <ChartIcon width={13} height={13} /> Analytics
              </Tab>
            )}
            {settingsOpen && (
              <Tab active={activeTab === SETTINGS_TAB} onClick={() => setActiveTab(SETTINGS_TAB)} onClose={() => closeTab(SETTINGS_TAB)}>
                <GearIcon width={13} height={13} /> Settings
              </Tab>
            )}
            {tabs.filter((id) => settings.showAccountTabs || id === activeTab || signIns.includes(id)).map((id) => {
              const a = byId.get(id);
              const pending = signIns.includes(id);
              return (
                <Tab
                  key={id}
                  active={activeTab === id}
                  accent={a?.color}
                  onClick={() => setActiveTab(id)}
                  onClose={() => closeTab(id)}
                >
                  {pending ? (
                    <>
                      <Spinner width={12} height={12} /> Sign in
                    </>
                  ) : a ? (
                    <>
                      <Avatar account={a} url={a.userId ? avatars[a.userId] : undefined} size={16} />
                      <span className="truncate">{accountName(a)}</span>
                    </>
                  ) : (
                    "Account"
                  )}
                </Tab>
              );
            })}
          </TabStrip>

          <div className="relative min-h-0 flex-1">
            {activeTab === CLIENTS_TAB && (
              <ClientsPage
                clients={clients}
                accounts={byId}
                avatars={avatars}
                nameWindows={settings.nameWindows}
                setNameWindows={(v) => setSettings({ ...settings, nameWindows: v })}
                hideTaskbar={settings.hideTaskbar}
                setHideTaskbar={setHideTaskbar}
                bottomInset={panelOpen ? panelHeight : 0}
                onAction={(pid, a) => void clientAction(pid, a)}
                onArrange={(m, pids) => void arrangeClients(m, pids)}
                onOpenAccount={openTab}
                gameNames={gameNames}
                paused={closing}
                idleLimit={settings.idleEnd ? settings.idleMinutes + settings.idleBuffer : null}
              />
            )}
            {activeTab === ANALYTICS_TAB && (
              <Analytics clients={clients} accounts={byId} gameNames={gameNames} bottomInset={panelOpen ? panelHeight : 0} />
            )}
            {activeTab === SETTINGS_TAB && (
              <SettingsPage
                settings={settings}
                setSettings={setSettings}
                counts={{ saved: saved.length, recent: recent.length, games: games.length }}
                onClearSaved={() => setSaved([])}
                onClearRecent={() => setRecent([])}
                onClearGames={() => setGames([])}
                onClearCache={() => {
                  clearCache();
                  log("Saved server lists cleared");
                }}
                onShowDisclaimer={() => setAgreed(false)}
                onOpenAnalytics={openAnalytics}
                accounts={accounts}
                onAccountsChanged={() => void refreshAccounts()}
                log={(text, level) => log(text, level ?? "info")}
              />
            )}
            <div className={activeTab === SERVERS_TAB ? "h-full" : "hidden"}>
              <ServerBrowser
                placeId={placeId}
                setPlaceId={setPlaceId}
                loadedPlace={loadedPlace}
                game={currentGame}
                gameSaved={!!loadedPlace && games.some((g) => g.placeId === loadedPlace)}
                onSaveGame={() => currentGame && setGames((g) => [...g, currentGame])}
                servers={servers}
                hasMore={!!cursor && !loadingAll}
                loading={loading}
                cooldownLeft={cooldownLeft}
                bottomInset={panelOpen ? panelHeight : 0}
                onCopied={(msg) => log(msg, "ok")}
                viaName={primaryAccount?.userId ? accountName(primaryAccount) : null}
                onLoad={(reset) => loadServers(reset, undefined, undefined, reset && Number(placeId) === loadedPlace)}
                cacheNote={
                  listSavedAt
                    ? `${listFromCache ? "cached" : "updated"} ${ageText(listSavedAt, minuteTick)}`
                    : null
                }
                listVersion={listVersion}
                sortMode={sortMode}
                setSortMode={changeSort}
                filters={filters}
                setFilters={setFilters}
                friends={friends}
                friendsLoading={friendsLoading}
                onFetchFriends={() => void fetchFriends()}
                canFetchFriends={!!primaryAccount?.userId}
                statuses={statuses}
                saved={saved}
                recent={recent}
                lastCheck={lastCheck}
                checkLabel={settings.checkEvery ? `checked every ${settings.checkEvery} s` : "checks off"}
                loadingAll={loadingAll}
                onToggleSave={toggleSave}
                onForgetRecent={(id) => setRecent((r) => r.filter((x) => x.jobId !== id))}
                joinMode={joinMode}
                tags={allTags}
                setJoinMode={setJoinMode}
                gap={gap}
                setGap={setGap}
                joinLabel={joinLabel}
                canJoin={joinTargets.length > 0 && !joining}
                onJoin={join}
              />
            </div>
            {/* The account's webview is placed exactly over this box. */}
            {/* An account page is a separate native view that nothing can be
                drawn over, so its box stops above the activity panel. */}
            {showingAccount && (
              <AccountBar
                accountId={activeTab}
                log={(text, level) => log(text, level ?? "info", activeTab)}
              />
            )}
            <div
              ref={viewRef}
              style={{ top: ACCOUNT_BAR_HEIGHT, bottom: panelOpen ? panelHeight : 0 }}
              className={`absolute inset-x-0 flex items-center justify-center text-xs text-muted ${showingAccount ? "" : "invisible"}`}
            >
              Loading roblox.com…
            </div>

            {/* Activity floats over the bottom of the content. */}
            {panelOpen && (
              <BottomPanel
                logs={logs}
                height={panelHeight}
                setHeight={setPanelHeight}
                onClose={() => setPanelOpen(false)}
                onClear={() => setLogs([])}
                nameOf={nameOf}
              />
            )}
          </div>
        </main>
      </div>

      <StatusBar status={status} clientCount={clients.length} onClients={openClients} panelOpen={panelOpen} onTogglePanel={() => setPanelOpen(!panelOpen)} lastLog={logs[0]?.text} />

      {!agreed && <Disclaimer onAgree={() => setAgreed(true)} />}
      {closing && (
        <CloseDialog
          clients={clients.length}
          onTray={(r) => finishClose("tray", r)}
          onQuit={(r) => finishClose("quit", r)}
          onCancel={() => finishClose(null, false)}
        />
      )}
    </div>
  );
}
