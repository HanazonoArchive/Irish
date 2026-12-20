import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { accountName, type Account } from "../lib/api";
import type { AccountMeta, LastServer, Preset, SavedGame } from "../lib/types";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { GamepadIcon, PlayIcon, PlusIcon, Spinner, StarIcon, UserIcon, XIcon } from "./icons";

/** Width of the sidebar in CSS px (App's grid uses the same). */
export const SIDEBAR_WIDTH = 232;

type Props = {
  accounts: Account[];
  avatars: Record<string, string>;
  identifying: Set<string>;
  /** Selected accounts in the order they were picked. The first one is the
   *  primary (server lists, friends, hotkey); all of them join when the join
   *  bar is on "Selected". */
  selected: string[];
  /** The last account picked; still the primary while nothing is selected. */
  primary: string | null;
  onSelect: (ids: string[]) => void;
  onOpen: (id: string) => void;
  onSignIn: () => void;
  signingIn: boolean;
  /** account id → pid of its running Roblox client */
  clientByAccount: Record<string, number>;
  onFocusClient: (pid: number) => void;
  onRemove: (id: string) => Promise<void>;

  games: SavedGame[];
  activePlace: number | null;
  /** The game loaded in Servers, if any. */
  loadedGame: SavedGame | null;
  onSelectGame: (g: SavedGame) => void;
  onAddGame: (placeId: number) => Promise<string | null>;
  onRemoveGame: (placeId: number) => void;

  /** Tags and a note per account id. */
  meta: Record<string, AccountMeta>;
  onMeta: (id: string, m: AccountMeta) => void;
  /** Where each account last was, for "rejoin". */
  lastServers: Record<string, LastServer>;
  gameNames: Map<number, string>;
  onRejoin: (ids: string[]) => void;
  joining: boolean;
  /** Join these accounts to a game, into a server with room for all of them. */
  onJoinTogether: (ids: string[], game: SavedGame) => void;
  onSavePreset: (p: { name: string; game: SavedGame; accountIds: string[]; gap: number }) => void;
  defaultGap: number;

  presets: Preset[];
  onRunPreset: (id: string) => void;
  onRemovePreset: (id: string) => void;
  onRenamePreset: (id: string, name: string) => void;
  log: (text: string, level?: "info" | "ok" | "error") => void;
};

type Menu = { x: number; y: number; items: MenuItem[] };

export function Avatar({ account, url, size = 28 }: { account: Account; url?: string; size?: number }) {
  return (
    <span
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-muted"
      style={{ width: size, height: size, boxShadow: `0 0 0 2px ${account.color}` }}
    >
      {url ? <img src={url} alt="" className="size-full" /> : <UserIcon width={size * 0.55} height={size * 0.55} />}
    </span>
  );
}

/** Small filter box shown over a list. */
function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative px-2 pb-1.5">
      <input
        className="input w-full py-1 pl-2 pr-6 text-xs"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onChange("")}
      />
      {value && (
        <button className="icon-btn absolute right-3 top-1 size-5" title="Clear" onClick={() => onChange("")}>
          <XIcon width={11} height={11} />
        </button>
      )}
    </div>
  );
}

const matches = (q: string, ...fields: (string | number | null | undefined)[]) => {
  const needle = q.trim().toLowerCase();
  return !needle || fields.some((f) => f != null && String(f).toLowerCase().includes(needle));
};

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A small panel inside the sidebar, opened from a menu (tags, presets). */
function Panel({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="mx-1.5 mb-1.5 space-y-1.5 rounded-md border border-line-strong bg-surface-2 px-2.5 py-2">
      <div className="flex items-center justify-between">
        <span className="truncate text-xs font-medium">{title}</span>
        <button className="icon-btn size-5" title="Close" onClick={onClose}>
          <XIcon width={11} height={11} />
        </button>
      </div>
      {children}
    </div>
  );
}

function MetaPanel({ name, meta, onSave, onClose }: { name: string; meta?: AccountMeta; onSave: (m: AccountMeta) => void; onClose: () => void }) {
  const [tags, setTags] = useState((meta?.tags ?? []).join(", "));
  const [note, setNote] = useState(meta?.note ?? "");
  const save = () => {
    onSave({
      tags: [...new Set(tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 8),
      note: note.trim().slice(0, 300),
    });
    onClose();
  };
  return (
    <Panel title={`Tags & note · ${name}`} onClose={onClose}>
      <input
        autoFocus
        className="input w-full py-1 text-xs"
        placeholder="Tags, comma separated (main, farm…)"
        value={tags}
        onChange={(e) => setTags(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />
      <textarea
        className="input h-14 w-full resize-none py-1 text-xs"
        placeholder="Note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <button className="btn btn-primary px-2 py-0.5 text-xs" onClick={save}>
        Save
      </button>
    </Panel>
  );
}

function TagPanel({ count, known, onAdd, onClose }: { count: number; known: string[]; onAdd: (tag: string) => void; onClose: () => void }) {
  const [tag, setTag] = useState("");
  const add = (t: string) => {
    const clean = t.trim().toLowerCase();
    if (!clean) return;
    onAdd(clean);
    onClose();
  };
  return (
    <Panel title={`Add a tag to ${plural(count, "account")}`} onClose={onClose}>
      <input
        autoFocus
        className="input w-full py-1 text-xs"
        placeholder="Tag (farm, main…)"
        value={tag}
        onChange={(e) => setTag(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add(tag)}
      />
      {known.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {known.slice(0, 10).map((t) => (
            <button key={t} className="srv-chip cursor-pointer hover:text-ink" onClick={() => add(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}

function PresetPanel({
  ids,
  games,
  initialGame,
  gap: initialGap,
  onSave,
  onClose,
}: {
  ids: string[];
  games: SavedGame[];
  initialGame: SavedGame | null;
  gap: number;
  onSave: Props["onSavePreset"];
  onClose: () => void;
}) {
  const [place, setPlace] = useState(initialGame?.placeId ?? games[0]?.placeId ?? 0);
  const game = games.find((g) => g.placeId === place) ?? null;
  const [name, setName] = useState("");
  const [gap, setGap] = useState(initialGap);
  const save = () => {
    if (!game) return;
    onSave({ name: name.trim() || `${game.name} · ${plural(ids.length, "account")}`, game, accountIds: ids, gap });
    onClose();
  };
  return (
    <Panel title={`Preset with ${plural(ids.length, "account")}`} onClose={onClose}>
      {games.length ? (
        <>
          <select className="input w-full py-1 text-xs" value={place} onChange={(e) => setPlace(Number(e.target.value))}>
            {games.map((g) => (
              <option key={g.placeId} value={g.placeId}>
                {g.name}
              </option>
            ))}
          </select>
          <input
            autoFocus
            className="input w-full py-1 text-xs"
            placeholder={game ? `${game.name} · ${plural(ids.length, "account")}` : "Name"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          <label className="flex items-center gap-1.5 text-xs text-muted">
            Launch
            <input
              type="number"
              min={0}
              max={60}
              className="input w-12 px-1.5 py-0"
              value={gap}
              onChange={(e) => setGap(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
            />
            s apart
          </label>
          <button className="btn btn-primary px-2 py-0.5 text-xs" disabled={!game} onClick={save}>
            Save preset
          </button>
        </>
      ) : (
        <p className="text-xs text-faint">Load or save a game first, then make a preset for it.</p>
      )}
    </Panel>
  );
}

export function Sidebar(p: Props) {
  const [query, setQuery] = useState("");
  const selected = useMemo(() => new Set(p.selected), [p.selected]);
  const setSelected = (ids: string[]) => p.onSelect(ids);
  const anchor = useRef<string | null>(p.selected[0] ?? null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [panel, setPanel] = useState<
    { kind: "meta"; id: string } | { kind: "tag"; ids: string[] } | { kind: "preset"; ids: string[] } | null
  >(null);

  const shown = useMemo(
    () =>
      p.accounts.filter((a) =>
        matches(query, a.displayName, a.username, a.userId, ...(p.meta[a.id]?.tags ?? []), p.meta[a.id]?.note),
      ),
    [p.accounts, query, p.meta],
  );


  /**
   * Click: select one. Ctrl: add or remove one. Shift: a range from the last
   * click. The order things are picked in is kept: the first is the primary.
   */
  const pick = (id: string, e: MouseEvent) => {
    const order = shown.map((a) => a.id);
    const cur = p.selected;
    if (e.shiftKey && anchor.current && order.includes(anchor.current)) {
      const [i, j] = [order.indexOf(anchor.current), order.indexOf(id)];
      const range = i <= j ? order.slice(i, j + 1) : order.slice(j, i + 1).reverse();
      const base = e.ctrlKey || e.metaKey ? cur : cur.includes(anchor.current) ? [anchor.current] : [];
      setSelected([...new Set([...base, ...range])]);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      setSelected(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
    } else {
      setSelected([id]);
    }
    anchor.current = id;
  };

  const games = useMemo(() => {
    const list = [...p.games];
    if (p.loadedGame && !list.some((g) => g.placeId === p.loadedGame!.placeId)) list.unshift(p.loadedGame);
    return list;
  }, [p.games, p.loadedGame]);

  const accountMenu = (e: MouseEvent, id: string) => {
    e.preventDefault();
    // Right-clicking outside the selection acts on that one account.
    const ids = selected.has(id) ? p.selected.filter((x) => p.accounts.some((a) => a.id === x)) : [id];
    if (!selected.has(id)) {
      setSelected([id]);
      anchor.current = id;
    }
    const accs = ids.map((x) => p.accounts.find((a) => a.id === x)!).filter(Boolean);
    const signed = accs.filter((a) => a.userId).map((a) => a.id);
    const one = accs.length === 1 ? accs[0] : null;
    const pid = one ? p.clientByAccount[one.id] : undefined;
    const rejoinable = accs.filter((a) => a.userId && p.lastServers[a.id] && p.clientByAccount[a.id] == null).map((a) => a.id);
    const tagsHere = [...new Set(accs.flatMap((a) => p.meta[a.id]?.tags ?? []))];
    const g = p.loadedGame;
    const items: MenuItem[] = [{ header: one ? accountName(one) : `${accs.length} accounts selected` }];

    items.push({
      label: g ? `Join ${g.name}${accs.length > 1 ? " together" : ""}` : "Join a game",
      disabled: !g || !signed.length || p.joining,
      hint: g ? "Into a public server with room for all of them" : "Load a game in Servers first",
      onClick: () => g && p.onJoinTogether(signed, g),
    });
    if (rejoinable.length) {
      const last = one ? p.lastServers[one.id] : null;
      items.push({
        label: one ? "Rejoin last server" : `Rejoin last servers (${rejoinable.length})`,
        hint: last ? `${p.gameNames.get(last.placeId) ?? `place ${last.placeId}`}, ${ago(last.at)}` : undefined,
        disabled: p.joining,
        onClick: () => p.onRejoin(rejoinable),
      });
    }
    items.push({
      label: "Save as launch preset…",
      disabled: !signed.length,
      onClick: () => setPanel({ kind: "preset", ids: signed }),
    });
    items.push({ separator: true });
    if (one) {
      items.push({ label: "Open roblox.com tab", onClick: () => p.onOpen(one.id) });
      if (pid != null) items.push({ label: "Show Roblox window", onClick: () => p.onFocusClient(pid) });
      items.push({ label: "Tags & note…", onClick: () => setPanel({ kind: "meta", id: one.id }) });
    } else {
      items.push({ label: "Add a tag…", onClick: () => setPanel({ kind: "tag", ids }) });
    }
    for (const t of tagsHere.slice(0, 4)) {
      items.push({
        label: `Remove tag “${t}”`,
        onClick: () => {
          for (const a of accs) {
            const m = p.meta[a.id];
            if (m?.tags.includes(t)) p.onMeta(a.id, { ...m, tags: m.tags.filter((x) => x !== t) });
          }
        },
      });
    }
    items.push({ separator: true });
    items.push({
      label: one ? "Remove account" : `Remove ${accs.length} accounts`,
      confirm: "Click again: also deletes saved logins",
      danger: true,
      onClick: async () => {
        for (const a of accs) await p.onRemove(a.id);
        setSelected(p.selected.filter((x) => !ids.includes(x)));
      },
    });
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  const addTag = (ids: string[], tag: string) => {
    for (const id of ids) {
      const m = p.meta[id] ?? { tags: [], note: "" };
      if (!m.tags.includes(tag)) p.onMeta(id, { ...m, tags: [...m.tags, tag].slice(0, 8) });
    }
    p.log(`Tagged ${plural(ids.length, "account")} “${tag}”`, "ok");
  };

  const allTags = useMemo(() => [...new Set(Object.values(p.meta).flatMap((m) => m.tags))].sort(), [p.meta]);
  const panelAccount = panel?.kind === "meta" ? p.accounts.find((a) => a.id === panel.id) : null;

  return (
    <aside className="flex min-h-0 flex-col overflow-hidden border-r border-line" onContextMenu={(e) => e.preventDefault()}>
      {/* Accounts */}
      <div className="flex items-center justify-between px-3 pb-1 pt-3">
        <span className="label">
          Accounts
          {selected.size > 1 && <span className="ml-1.5 normal-case tracking-normal text-iris">{selected.size} selected</span>}
        </span>
        <button className="icon-btn" title="Add an account" onClick={p.onSignIn} disabled={p.signingIn}>
          {p.signingIn ? <Spinner width={14} height={14} /> : <PlusIcon width={15} height={15} />}
        </button>
      </div>
      {p.accounts.length > 3 && <Search value={query} onChange={setQuery} placeholder="Search accounts, tags, notes" />}
      {panel?.kind === "meta" && panelAccount && (
        <MetaPanel
          name={accountName(panelAccount)}
          meta={p.meta[panelAccount.id]}
          onSave={(m) => p.onMeta(panelAccount.id, m)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "tag" && (
        <TagPanel count={panel.ids.length} known={allTags} onAdd={(t) => addTag(panel.ids, t)} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === "preset" && (
        <PresetPanel
          ids={panel.ids}
          games={games}
          initialGame={p.loadedGame}
          gap={p.defaultGap}
          onSave={p.onSavePreset}
          onClose={() => setPanel(null)}
        />
      )}
      <ul
        className="scroll-thin min-h-[96px] flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2 outline-none"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") setSelected([]);
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
            e.preventDefault();
            setSelected([...p.selected, ...shown.map((a) => a.id).filter((x) => !selected.has(x))]);
          }
        }}
        onClick={(e) => e.target === e.currentTarget && setSelected([])}
      >
        {shown.map((a) => {
          const rank = p.selected.indexOf(a.id);
          // With nothing selected, the last picked account stays primary (faded star).
          const isPrimary = rank === 0;
          const isFallback = !p.selected.length && a.id === p.primary;
          const isSelected = rank >= 0;
          const meta = p.meta[a.id];
          const known = !!a.userId;
          const pid = p.clientByAccount[a.id];
          return (
            <li key={a.id}>
              <div
                role="option"
                aria-selected={isSelected}
                tabIndex={0}
                onClick={(e) => pick(a.id, e)}
                onDoubleClick={() => p.onOpen(a.id)}
                onContextMenu={(e) => accountMenu(e, a.id)}
                onKeyDown={(e) => e.key === "Enter" && p.onOpen(a.id)}
                title={meta?.note || undefined}
                className={`flex cursor-pointer select-none items-center gap-2.5 rounded-md border px-2 py-1.5 transition-colors ${
                  isSelected ? "border-iris/50 bg-iris-soft" : "border-transparent hover:bg-surface-2"
                }`}
              >
                <span className="relative">
                  <Avatar account={a} url={a.userId ? p.avatars[a.userId] : undefined} />
                  {pid != null && (
                    <span
                      title="In game"
                      className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-bg bg-deal"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="flex items-center gap-1">
                    <span className="truncate font-medium" style={{ color: a.color }}>
                      {known ? accountName(a) : p.identifying.has(a.id) ? "Checking…" : "Not signed in"}
                    </span>
                    {isPrimary && (
                      <span title="Primary: picked first, joins first, used for server lists and friends">
                        <StarIcon filled width={11} height={11} className="shrink-0 text-gold" />
                      </span>
                    )}
                    {isFallback && (
                      <span title="Nothing selected: the last picked account is still used for server lists, friends and joining">
                        <StarIcon width={11} height={11} className="shrink-0 text-gold/60" />
                      </span>
                    )}
                    {isSelected && p.selected.length > 1 && (
                      <span className="ml-auto shrink-0 rounded bg-iris/20 px-1 font-mono text-[10px] text-iris" title="Join order">
                        {rank + 1}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[11px] text-faint">
                    {known ? `@${a.username}` : p.identifying.has(a.id) ? "Reading name" : "Open its tab to sign in"}
                    {meta?.tags.length ? <span className="text-muted"> · {meta.tags.join(" · ")}</span> : null}
                  </span>
                </span>
              </div>
            </li>
          );
        })}
        {!p.accounts.length && (
          <li className="px-2 py-4 text-center text-xs text-faint">
            No accounts yet. Press <PlusIcon className="inline" width={11} height={11} /> to sign in.
          </li>
        )}
        {p.accounts.length > 0 && !shown.length && (
          <li className="px-2 py-3 text-center text-xs text-faint">No account matches “{query}”.</li>
        )}
      </ul>
      {p.accounts.length > 0 && (
        <p className="px-3 pb-1.5 text-[10.5px] leading-snug text-faint">
          Selected accounts join, the first one (★) first. Ctrl or Shift + click to pick several; right-click for options.
        </p>
      )}

      {p.presets.length > 0 && <PresetsSection {...p} openMenu={setMenu} />}

      {/* Games */}
      <GamesSection {...p} openMenu={setMenu} />

      {menu && <ContextMenu {...menu} maxRight={SIDEBAR_WIDTH} onClose={() => setMenu(null)} />}
    </aside>
  );
}

type SectionProps = Props & { openMenu: (m: Menu) => void };

function GamesSection(p: SectionProps) {
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const shown = p.games.filter((g) => matches(query, g.name, g.placeId));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) return setError("Enter a numeric Place ID");
    if (p.games.some((g) => g.placeId === id)) return setError("Already saved");
    setBusy(true);
    const err = await p.onAddGame(id);
    setBusy(false);
    if (err) return setError(err);
    setValue("");
    setError(null);
    setAdding(false);
  }

  const gameMenu = (e: MouseEvent, g: SavedGame) => {
    e.preventDefault();
    p.openMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { header: g.name },
        { label: "Load servers", onClick: () => p.onSelectGame(g) },
        {
          label: "Copy Place ID",
          onClick: () =>
            navigator.clipboard
              .writeText(String(g.placeId))
              .then(() => p.log(`Copied ${g.placeId}`, "ok"))
              .catch(() => p.log("Couldn't copy", "error")),
        },
        { separator: true },
        { label: "Remove from Games", danger: true, onClick: () => p.onRemoveGame(g.placeId) },
      ],
    });
  };

  return (
    <div className="flex max-h-[40%] min-h-0 shrink-0 flex-col border-t border-line">
      <div className="flex items-center justify-between px-3 pb-1 pt-2.5">
        <span className="label">Games</span>
        <button
          className="icon-btn"
          title="Save a game"
          onClick={() => {
            setAdding((a) => !a);
            setError(null);
          }}
        >
          {adding ? <XIcon width={14} height={14} /> : <PlusIcon width={15} height={15} />}
        </button>
      </div>
      {adding && (
        <form onSubmit={submit} className="px-3 pb-2">
          <input
            autoFocus
            className="input w-full py-1.5 text-xs"
            placeholder="Place ID"
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
            disabled={busy}
          />
          {error && <p className="mt-1 text-[11px] text-bad">{error}</p>}
          {busy && <p className="mt-1 text-[11px] text-faint">Looking up the game…</p>}
        </form>
      )}
      {p.games.length > 3 && !adding && <Search value={query} onChange={setQuery} placeholder="Search games" />}
      <ul className="scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2">
        {shown.map((g) => (
          <li key={g.placeId}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => p.onSelectGame(g)}
              onContextMenu={(e) => gameMenu(e, g)}
              onKeyDown={(e) => e.key === "Enter" && p.onSelectGame(g)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 ${
                p.activePlace === g.placeId ? "bg-surface-2" : "hover:bg-surface-2"
              }`}
            >
              <span className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-2 text-muted">
                {g.iconUrl ? <img src={g.iconUrl} alt="" className="size-full" /> : <GamepadIcon width={15} height={15} />}
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate">{g.name}</span>
                <span className="block font-mono text-[10px] text-faint">{g.placeId}</span>
              </span>
            </div>
          </li>
        ))}
        {!p.games.length && !adding && (
          <li className="px-2 py-3 text-center text-xs text-faint">Save games here to switch fast.</li>
        )}
        {p.games.length > 0 && !shown.length && (
          <li className="px-2 py-3 text-center text-xs text-faint">No game matches “{query}”.</li>
        )}
      </ul>
    </div>
  );
}

/** Launch presets: the play button joins a saved game with saved accounts. */
function PresetsSection(p: SectionProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");

  const presetMenu = (e: MouseEvent, x: Preset) => {
    e.preventDefault();
    const names = x.accountIds.map((id) => p.accounts.find((a) => a.id === id)).filter(Boolean).map((a) => accountName(a!));
    p.openMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { header: x.name },
        { label: "Start", disabled: p.joining, onClick: () => p.onRunPreset(x.id) },
        {
          label: "Rename",
          onClick: () => {
            setName(x.name);
            setRenaming(x.id);
          },
        },
        { separator: true },
        { header: names.length ? names.join(", ") : "No accounts left" },
        { separator: true },
        { label: "Delete preset", danger: true, confirm: "Click again to delete", onClick: () => p.onRemovePreset(x.id) },
      ],
    });
  };

  return (
    <div className="flex max-h-[28%] min-h-0 shrink-0 flex-col border-t border-line">
      <div className="px-3 pb-1 pt-3">
        <span className="label">Presets</span>
      </div>
      <ul className="scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2">
        {p.presets.map((x) => (
          <li
            key={x.id}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2"
            onContextMenu={(e) => presetMenu(e, x)}
          >
            <button
              className="icon-btn size-7 shrink-0 text-iris"
              title={`Start: ${plural(x.accountIds.length, "account")} into ${x.gameName}`}
              disabled={p.joining}
              onClick={() => p.onRunPreset(x.id)}
            >
              <PlayIcon width={14} height={14} />
            </button>
            {renaming === x.id ? (
              <input
                autoFocus
                className="input min-w-0 flex-1 py-0.5 text-xs"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setRenaming(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && name.trim()) {
                    p.onRenamePreset(x.id, name.trim());
                    setRenaming(null);
                  }
                  if (e.key === "Escape") setRenaming(null);
                }}
              />
            ) : (
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[13px]">{x.name}</span>
                <span className="block truncate text-[11px] text-faint">
                  {x.gameName} · {x.accountIds.length} acc · {x.gap}s apart
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
