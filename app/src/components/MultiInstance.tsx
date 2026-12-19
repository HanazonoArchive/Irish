import { useEffect, useState } from "react";
import { api, errorText, type LaunchRoute, type LauncherKind, type LockMethod, type MultiInfo } from "../lib/api";

const METHODS: { id: LockMethod | null; name: string; hint: string }[] = [
  { id: null, name: "Auto", hint: "Tries each method in turn and moves past one that Roblox stops." },
  { id: "standard", name: "Standard", hint: "Holds ROBLOX_singletonMutex and ROBLOX_singletonEvent (MultiBlox, RIFT)." },
  { id: "event-as-mutex", name: "Event as mutex", hint: "Holds both names as mutexes, so the client's event check fails (MultiBloxy)." },
  { id: "mutex-only", name: "Mutex only", hint: "Holds just ROBLOX_singletonMutex (Fishstrap's watcher, Roblox Account Manager)." },
];

const METHOD_NAME: Record<LockMethod, string> = {
  standard: "Standard",
  "event-as-mutex": "Event as mutex",
  "mutex-only": "Mutex only",
};

const ROUTES: { id: LaunchRoute; name: string; hint: string }[] = [
  { id: "auto", name: "Auto", hint: "Through your launcher; starts the client directly if Windows can't open the link." },
  { id: "launcher", name: "Launcher", hint: "Always through Roblox, Bloxstrap or Fishstrap, so their mods and features apply." },
  { id: "direct", name: "Direct", hint: "Starts RobloxPlayerBeta.exe itself and skips the launcher and its checks." },
];

const LAUNCHER: Record<LauncherKind, { name: string; note: string }> = {
  official: { name: "Roblox", note: "Works as is." },
  fishstrap: {
    name: "Fishstrap",
    note: "Works. If Fishstrap's own multi-instance option is on, its watcher may hold the lock instead of Irish; that works too, but turning it off lets Irish's fallbacks take over.",
  },
  bloxstrap: {
    name: "Bloxstrap",
    note: "Works. New Bloxstrap versions have no multi-instance option, so Irish's lock does the job. Joins go through Bloxstrap as usual.",
  },
  other: { name: "Another launcher", note: "Should work if it passes the link on to RobloxPlayerBeta.exe. If not, use Direct." },
  none: { name: "Nothing", note: "Roblox doesn't seem to be installed for this Windows user. Direct can still work if a client is found." },
};

const STATE: Record<MultiInfo["lock"]["state"], { label: string; tone: string }> = {
  held: { label: "Working", tone: "bg-good" },
  elsewhere: { label: "Held by another app", tone: "bg-good" },
  waiting: { label: "Waiting for Roblox to close", tone: "bg-warn" },
  failed: { label: "Not working", tone: "bg-bad" },
  unsupported: { label: "Windows only", tone: "bg-faint" },
};

export function MultiInstance() {
  const [info, setInfo] = useState<MultiInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    api
      .multiInfo()
      .then((i) => {
        setInfo(i);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, []);

  const save = async (method: LockMethod | null, route: LaunchRoute, resetFailed = false) => {
    try {
      await api.setMulti(method, route, resetFailed);
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!info) return <p className="text-xs text-faint">{error ?? "Loading…"}</p>;

  const { lock, config, launcher } = info;
  const method = config.method ?? null;
  const state = STATE[lock.state];
  const l = LAUNCHER[launcher.kind];

  return (
    <div className="space-y-4">
      <div className="rounded border border-line bg-bg/40 p-3">
        <div className="flex items-center gap-2">
          <span className={`size-2 rounded-full ${state.tone}`} />
          <span className="font-medium">{state.label}</span>
          {lock.method && <span className="text-xs text-faint">· {METHOD_NAME[lock.method]}</span>}
          <span className="flex-1" />
          <span className="text-xs text-faint">
            {info.clients} client{info.clients === 1 ? "" : "s"} running
          </span>
        </div>
        <p className="mt-1.5 text-xs text-muted">{lock.detail}</p>
        {lock.pending && (
          <p className="mt-1 text-xs text-warn">
            Switching to {METHOD_NAME[lock.pending[0]]} once every Roblox client is closed.
          </p>
        )}
        {lock.state !== "held" && lock.tried.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs text-faint">
            {lock.tried.map(([m, why]) => (
              <li key={m}>
                <span className="text-muted">{METHOD_NAME[m]}:</span> {why}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Choice
        label="Lock method"
        options={METHODS.map((m) => ({ key: m.id ?? "auto", name: m.name, hint: m.hint }))}
        value={method ?? "auto"}
        onChange={(k) => void save(k === "auto" ? null : (k as LockMethod), config.route)}
      />
      {method === null && config.demoted.length > 0 && (
        <p className="-mt-2 flex items-center gap-2 text-xs text-faint">
          Auto saw these stop working and tries them last: {config.demoted.map((m) => METHOD_NAME[m]).join(", ")}.
          <button className="text-iris hover:underline" onClick={() => void save(null, config.route, true)}>
            Try them first again
          </button>
        </p>
      )}

      <Choice
        label="Start Roblox"
        options={ROUTES.map((r) => ({ key: r.id, name: r.name, hint: r.hint }))}
        value={config.route}
        onChange={(k) => void save(method, k as LaunchRoute)}
      />

      <div className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1.5 text-[13px]">
        <span className="font-mono text-[11px] uppercase tracking-wider text-faint">Opens Roblox</span>
        <span>
          <span className="text-ink">{l.name}</span> <span className="text-xs text-muted">{l.note}</span>
        </span>
        <span className="font-mono text-[11px] uppercase tracking-wider text-faint">Direct client</span>
        <span className="truncate font-mono text-[11px] text-muted" title={launcher.client ?? undefined}>
          {launcher.client ?? "not found"}
        </span>
      </div>

      <p className="text-xs text-faint">
        Every method only creates objects inside Irish. None of them touches the Roblox process or its files. A method
        change applies right away when no Roblox client is running, otherwise once they're all closed.
      </p>
      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );
}

function Choice({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: string; name: string; hint: string }[];
  value: string;
  onChange: (key: string) => void;
}) {
  const current = options.find((o) => o.key === value);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{label}</span>
        <div className="flex overflow-hidden rounded border border-line">
          {options.map((o) => (
            <button
              key={o.key}
              onClick={() => onChange(o.key)}
              className={`border-l border-line px-2.5 py-1 text-xs first:border-l-0 ${
                o.key === value ? "bg-iris text-white" : "text-muted hover:text-ink"
              }`}
            >
              {o.name}
            </button>
          ))}
        </div>
      </div>
      {current && <p className="mt-1 text-xs text-faint">{current.hint}</p>}
    </div>
  );
}
