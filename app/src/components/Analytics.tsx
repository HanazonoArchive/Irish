import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { accountName, api, errorText, type Account, type Analytics as Data, type ClientInfo, type Sample } from "../lib/api";

/** Two fixed hues for two-series charts (download first, upload second). */
const SERIES = ["#338ced", "#e76624"];
const RANGES = [
  { label: "5 min", ms: 5 * 60_000 },
  { label: "15 min", ms: 15 * 60_000 },
  { label: "1 hour", ms: 60 * 60_000 },
];

type Props = {
  clients: ClientInfo[];
  accounts: Map<string, Account>;
  gameNames: Map<number, string>;
  bottomInset: number;
};

/**
 * PC and Roblox telemetry. Irish samples every 2 s and keeps the last hour;
 * this page only reads it, so opening and closing it costs nothing.
 */
export function Analytics(p: Props) {
  const [samples, setSamples] = useState<Sample[]>([]);
  const [info, setInfo] = useState<Omit<Data, "samples"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState(RANGES[1].ms);
  const last = useRef(0);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const d = await api.analytics(last.current);
        if (!alive) return;
        if (d.samples.length) {
          last.current = d.samples[d.samples.length - 1].t;
          setSamples((s) => [...s, ...d.samples].slice(-1800));
        }
        const { samples: _s, ...rest } = d;
        setInfo(rest);
        setError(null);
      } catch (e) {
        if (alive) setError(errorText(e));
      }
    };
    void poll();
    const t = setInterval(poll, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const shown = useMemo(() => {
    const end = samples.length ? samples[samples.length - 1].t : Date.now();
    return samples.filter((s) => s.t >= end - range);
  }, [samples, range]);
  const now = samples[samples.length - 1];

  // One line per client, coloured by its account.
  const ownerOf = useMemo(() => new Map(p.clients.map((c) => [c.pid, c.accountId ?? null])), [p.clients]);
  const clientSeries = (pick: (c: Sample["clients"][number]) => number) => {
    const pids = [...new Set(shown.flatMap((s) => s.clients.map((c) => c.pid)))];
    return pids.map((pid, i) => {
      const acc = ownerOf.get(pid);
      const a = acc ? p.accounts.get(acc) : undefined;
      return {
        name: a ? accountName(a) : `PID ${pid}`,
        color: a?.color ?? FALLBACK[i % FALLBACK.length],
        points: shown.flatMap((s) => {
          const c = s.clients.find((x) => x.pid === pid);
          return c ? [[s.t, pick(c)] as [number, number]] : [];
        }),
      };
    });
  };

  const totalGb = (now?.memTotalMb ?? info?.system?.totalMemMb ?? 0) / 1024;

  return (
    <div className="h-full overflow-y-auto" style={{ paddingBottom: p.bottomInset }}>
      <div className="mx-auto max-w-[1180px] space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <h1 className="text-lg font-semibold">Analytics</h1>
            <p className="text-xs text-faint">
              {info?.system
                ? `${info.system.cpuName || "CPU"} · ${info.system.cores} threads · ${(info.system.totalMemMb / 1024).toFixed(1)} GB RAM`
                : "Reading this PC…"}{" "}
              · sampled every 2 s, last hour kept while Irish runs
            </p>
          </div>
          <span className="flex-1" />
          <div className="flex overflow-hidden rounded border border-line">
            {RANGES.map((r) => (
              <button
                key={r.ms}
                onClick={() => setRange(r.ms)}
                className={`border-l border-line px-2.5 py-1 text-xs first:border-l-0 ${r.ms === range ? "bg-iris text-white" : "text-muted hover:text-ink"}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {error && <p className="text-xs text-bad">{error}</p>}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="CPU" value={now ? `${now.cpu.toFixed(0)}%` : "–"} />
          <Stat label="Memory" value={now ? `${(now.memUsedMb / 1024).toFixed(1)} / ${totalGb.toFixed(0)} GB` : "–"} />
          <Stat label="Network" value={now ? `↓ ${rate(now.netDownKbps)}  ↑ ${rate(now.netUpKbps)}` : "–"} />
          <Stat label="Roblox clients" value={now ? String(now.clients.length) : "–"} sub={now ? `${sum(now.clients.map((c) => c.memMb)) / 1024 >= 1 ? (sum(now.clients.map((c) => c.memMb)) / 1024).toFixed(1) + " GB" : sum(now.clients.map((c) => c.memMb)) + " MB"} in use` : undefined} />
          <Stat
            label="Account pages loaded"
            value={info ? `${info.pagesLoaded} / ${info.pageLimit}` : "–"}
            sub={info ? `auto would keep ${info.autoPageLimit}` : undefined}
          />
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <Card title="CPU" note="whole PC, %">
            <LineChart series={[{ name: "CPU", color: SERIES[0], points: shown.map((s) => [s.t, s.cpu]) }]} max={100} fmt={(v) => `${v.toFixed(0)}%`} />
          </Card>
          <Card title="Memory in use" note={`GB of ${totalGb.toFixed(1)}`}>
            <LineChart
              series={[{ name: "Memory", color: SERIES[0], points: shown.map((s) => [s.t, s.memUsedMb / 1024]) }]}
              max={totalGb || undefined}
              fmt={(v) => `${v.toFixed(1)} GB`}
            />
          </Card>
          <Card title="Network" note="all adapters">
            <LineChart
              series={[
                { name: "Download", color: SERIES[0], points: shown.map((s) => [s.t, s.netDownKbps]) },
                { name: "Upload", color: SERIES[1], points: shown.map((s) => [s.t, s.netUpKbps]) },
              ]}
              fmt={rate}
            />
          </Card>
          <Card title="Roblox clients: memory" note="per client, MB">
            <LineChart series={clientSeries((c) => c.memMb)} fmt={(v) => `${v.toFixed(0)} MB`} empty="No Roblox clients in this range." />
          </Card>
          <Card title="Roblox clients: CPU" note="per client, % of the whole CPU">
            <LineChart series={clientSeries((c) => c.cpu)} fmt={(v) => `${v.toFixed(1)}%`} empty="No Roblox clients in this range." />
          </Card>
        </div>

        <Card title="Games compared" note="this session, while a client was in each game">
          {info && info.games.length ? (
            <GamesTable games={info.games} names={p.gameNames} />
          ) : (
            <p className="py-6 text-center text-xs text-faint">
              Join a game and Irish starts comparing them here: time played, CPU, memory and disconnects.
            </p>
          )}
        </Card>
        <p className="text-xs text-faint">
          Irish reads these from Windows (CPU, memory, network) and from each Roblox client's own log (which game it's
          in). Nothing leaves your PC. Roblox doesn't expose frame rate to other programs, so there's no FPS here.
        </p>
      </div>
    </div>
  );
}

const FALLBACK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
function rate(kbps: number) {
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mb/s` : `${kbps.toFixed(0)} kb/s`;
}
function duration(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2">
      <div className="font-mono text-[10.5px] uppercase tracking-wider text-faint">{label}</div>
      <div className="mt-0.5 whitespace-pre text-base font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-faint">{sub}</div>}
    </div>
  );
}

function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="flex items-baseline gap-2 border-b border-line px-3 py-2">
        <h2 className="text-[13px] font-medium">{title}</h2>
        {note && <span className="text-[11px] text-faint">{note}</span>}
      </div>
      <div className="p-3">{children}</div>
    </section>
  );
}

type Series = { name: string; color: string; points: [number, number][] };

/** A small SVG line chart with a crosshair readout of every series. */
function LineChart({ series, max, fmt, empty = "Collecting samples…" }: { series: Series[]; max?: number; fmt: (v: number) => string; empty?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const H = 150;
  const pad = { l: 62, r: 8, t: 8, b: 20 };
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) {
    return (
      <div ref={box} className="flex items-center justify-center text-xs text-faint" style={{ height: H }}>
        {empty}
      </div>
    );
  }
  const t0 = Math.min(...all.map((p) => p[0]));
  const t1 = Math.max(...all.map((p) => p[0]));
  const top = max ?? niceMax(Math.max(...all.map((p) => p[1]), 1e-9));
  const x = (t: number) => pad.l + ((t - t0) / Math.max(t1 - t0, 1)) * (width - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - Math.min(v, top) / top) * (H - pad.t - pad.b);
  const ticks = [0, top / 2, top];
  const times = [...new Set(all.map((p) => p[0]))].sort((a, b) => a - b);
  const at = hover != null ? times.reduce((b, t) => (Math.abs(t - hover) < Math.abs(b - hover) ? t : b), times[0]) : null;

  return (
    <div ref={box} className="relative">
      {series.length > 1 && (
        <div className="mb-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
          {series.map((s) => (
            <span key={s.name} className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <svg
        width={width}
        height={H}
        className="block"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = e.clientX - r.left;
          setHover(t0 + ((px - pad.l) / Math.max(width - pad.l - pad.r, 1)) * (t1 - t0));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={pad.l - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="var(--color-faint)">
              {fmt(v)}
            </text>
          </g>
        ))}
        <text x={pad.l} y={H - 5} fontSize={10} fill="var(--color-faint)">
          {clock(t0)}
        </text>
        <text x={width - pad.r} y={H - 5} textAnchor="end" fontSize={10} fill="var(--color-faint)">
          {clock(t1)}
        </text>
        {series.map((s) => (
          <path
            key={s.name}
            d={s.points.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("")}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {at != null && <line x1={x(at)} x2={x(at)} y1={pad.t} y2={H - pad.b} stroke="var(--color-line-strong)" strokeWidth={1} />}
        {at != null &&
          series.map((s) => {
            const p = s.points.find((q) => q[0] === at);
            return p ? <circle key={s.name} cx={x(p[0])} cy={y(p[1])} r={4} fill={s.color} stroke="var(--color-surface)" strokeWidth={2} /> : null;
          })}
      </svg>
      {at != null && (
        <div
          className="pointer-events-none absolute top-6 z-10 min-w-32 rounded border border-line-strong bg-surface-2 px-2 py-1.5 text-[11px] shadow-lg"
          style={x(at) > width / 2 ? { right: width - x(at) + 10 } : { left: x(at) + 10 }}
        >
          <div className="mb-0.5 text-faint">{clock(at)}</div>
          {series.map((s) => {
            const p = s.points.find((q) => q[0] === at);
            return (
              <div key={s.name} className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded" style={{ background: s.color }} />
                <span className="font-semibold tabular-nums text-ink">{p ? fmt(p[1]) : "–"}</span>
                <span className="truncate text-muted">{s.name}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function niceMax(v: number) {
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / exp;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * exp;
}
function clock(t: number) {
  return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function GamesTable({ games, names }: { games: Data["games"]; names: Map<number, string> }) {
  const maxMem = Math.max(...games.map((g) => g.avgMemMb), 1);
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-faint">
        <tr className="[&>th]:px-2 [&>th]:pb-1.5 [&>th]:font-normal">
          <th>Game</th>
          <th className="text-right">Time</th>
          <th className="text-right">Clients</th>
          <th className="text-right">Avg CPU</th>
          <th className="w-[28%]">Avg memory</th>
          <th className="text-right">Peak</th>
          <th className="text-right" title="Idle kicks · kicks · lost connections">
            Disconnects
          </th>
        </tr>
      </thead>
      <tbody>
        {games.map((g) => (
          <tr key={g.placeId} className="border-t border-line [&>td]:px-2 [&>td]:py-1.5">
            <td className="truncate">
              {names.get(g.placeId) ?? "Unsaved game"} <span className="font-mono text-[10px] text-faint">{g.placeId}</span>
            </td>
            <td className="text-right tabular-nums">{duration(g.seconds)}</td>
            <td className="text-right tabular-nums">{g.sessions}</td>
            <td className="text-right tabular-nums">{g.avgCpu.toFixed(1)}%</td>
            <td>
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 rounded-full bg-surface-2">
                  <div className="h-full rounded-full" style={{ width: `${(g.avgMemMb / maxMem) * 100}%`, background: SERIES[0] }} />
                </div>
                <span className="w-14 text-right tabular-nums">{g.avgMemMb.toFixed(0)} MB</span>
              </div>
            </td>
            <td className="text-right tabular-nums">{g.peakMemMb} MB</td>
            <td className="text-right tabular-nums text-muted">
              {g.idleKicks} · {g.kicks} · {g.lost}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
