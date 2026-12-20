import { useMemo, useState, type FormEvent } from "react";
import { accountName, type Account } from "../lib/api";
import type { AccountMeta, LastServer, Preset, SavedGame } from "../lib/types";
import { GamepadIcon, MonitorIcon, PlayIcon, PlusIcon, RejoinIcon, Spinner, StarIcon, TabIcon, TagIcon, TrashIcon, UserIcon, XIcon } from "./icons";

type Props = {
  accounts: Account[];
  avatars: Record<string, string>;
  identifying: Set<string>;
  primary: string | null;
  onPrimary: (id: string) => void;
  onOpen: (id: string) => void;
  onSignIn: () => void;
  signingIn: boolean;
  /** account id → pid of its running Roblox client */
  clientByAccount: Record<string, number>;
  onFocusClient: (pid: number) => void;
  onRemove: (id: string) => Promise<void>;

  games: SavedGame[];
  activePlace: number | null;
  onSelectGame: (g: SavedGame) => void;
  onAddGame: (placeId: number) => Promise<string | null>;
  onRemoveGame: (placeId: number) => void;

  /** Tags and a note per account id. */
  meta: Record<string, AccountMeta>;
  onMeta: (id: string, m: AccountMeta) => void;
  /** Where each account last was, for "rejoin". */
  lastServers: Record<string, LastServer>;
  gameNames: Map<number, string>;
  onRejoin: (id: string) => void;
  joining: boolean;

  presets: Preset[];
  onRunPreset: (id: string) => void;
  onRemovePreset: (id: string) => void;
  onRenamePreset: (id: string, name: string) => void;
};

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

/** Edit an account's tags and note in place of its row. */
function MetaEditor({ name, meta, onSave, onCancel }: { name: string; meta?: AccountMeta; onSave: (m: AccountMeta) => void; onCancel: () => void }) {
  const [tags, setTags] = useState((meta?.tags ?? []).join(", "));
  const [note, setNote] = useState(meta?.note ?? "");
  const save = () =>
    onSave({
      tags: [...new Set(tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 8),
      note: note.trim().slice(0, 300),
    });
  return (
    <li className="space-y-1.5 rounded-md border border-line-strong bg-surface-2 px-2.5 py-2">
      <p className="truncate text-xs font-medium">{name}</p>
      <input
        autoFocus
        className="input w-full py-1 text-xs"
        placeholder="Tags, comma separated (main, farm…)"
        value={tags}
        onChange={(e) => setTags(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") onCancel();
        }}
      />
      <textarea
        className="input h-14 w-full resize-none py-1 text-xs"
        placeholder="Note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      />
      <div className="flex gap-1.5">
        <button className="btn btn-primary px-2 py-0.5 text-xs" onClick={save}>
          Save
        </button>
        <button className="btn btn-ghost px-2 py-0.5 text-xs" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </li>
  );
}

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

export function Sidebar(p: Props) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const shown = useMemo(
    () =>
      p.accounts.filter((a) =>
        matches(query, a.displayName, a.username, a.userId, ...(p.meta[a.id]?.tags ?? []), p.meta[a.id]?.note),
      ),
    [p.accounts, query, p.meta],
  );

  return (
    <aside className="flex min-h-0 flex-col overflow-hidden border-r border-line">
      {/* Accounts */}
      <div className="flex items-center justify-between px-3 pb-1 pt-3">
        <span className="label">Accounts</span>
        <button className="icon-btn" title="Add an account" onClick={p.onSignIn} disabled={p.signingIn}>
          {p.signingIn ? <Spinner width={14} height={14} /> : <PlusIcon width={15} height={15} />}
        </button>
      </div>
      {p.accounts.length > 3 && <Search value={query} onChange={setQuery} placeholder="Search accounts, tags, notes" />}
      <ul className="scroll-thin min-h-[96px] flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2">
        {shown.map((a) => {
          const isPrimary = a.id === p.primary;
          const meta = p.meta[a.id];
          const last = p.lastServers[a.id];
          if (editing === a.id) {
            return (
              <MetaEditor
                key={a.id}
                name={accountName(a)}
                meta={meta}
                onSave={(m) => {
                  p.onMeta(a.id, m);
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            );
          }
          if (confirming === a.id) {
            return (
              <li key={a.id} className="rounded-md border border-bad/40 bg-bad/5 px-2.5 py-2">
                <p className="text-xs">
                  Remove <b>{accountName(a)}</b> and its saved login?
                </p>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    className="btn border-bad/60 px-2 py-0.5 text-xs text-bad"
                    onClick={async () => {
                      await p.onRemove(a.id);
                      setConfirming(null);
                    }}
                  >
                    Remove
                  </button>
                  <button className="btn btn-ghost px-2 py-0.5 text-xs" onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                </div>
              </li>
            );
          }
          const known = !!a.userId;
          const pid = p.clientByAccount[a.id];
          return (
            <li key={a.id}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => p.onPrimary(a.id)}
                onDoubleClick={() => p.onOpen(a.id)}
                onKeyDown={(e) => e.key === "Enter" && p.onPrimary(a.id)}
                title={meta?.note || undefined}
                className={`group relative flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors ${
                  isPrimary ? "bg-iris-soft" : "hover:bg-surface-2"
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
                    {isPrimary && <StarIcon filled width={11} height={11} className="shrink-0 text-gold" />}
                  </span>
                  <span className="block truncate text-[11px] text-faint">
                    {known ? `@${a.username}` : p.identifying.has(a.id) ? "Reading name" : "Open its tab to sign in"}
                    {meta?.tags.length ? <span className="text-muted"> · {meta.tags.join(" · ")}</span> : null}
                  </span>
                </span>
                {/* Actions appear over the row's right side on hover, so names
                    keep their full width the rest of the time. */}
                <span className="absolute right-1 top-1/2 hidden -translate-y-1/2 rounded-md bg-surface-2 pl-1 shadow-[-12px_0_12px_-4px_var(--color-surface-2)] group-hover:flex group-focus-within:flex">
                  {pid != null && (
                    <button
                      className="icon-btn size-6 text-deal"
                      title="Show this account's Roblox window"
                      onClick={(e) => {
                        e.stopPropagation();
                        p.onFocusClient(pid);
                      }}
                    >
                      <MonitorIcon width={14} height={14} />
                    </button>
                  )}
                  {known && last && pid == null && (
                    <button
                      className="icon-btn size-6"
                      disabled={p.joining}
                      title={`Rejoin last server: ${p.gameNames.get(last.placeId) ?? `place ${last.placeId}`}, ${ago(last.at)}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        p.onRejoin(a.id);
                      }}
                    >
                      <RejoinIcon width={14} height={14} />
                    </button>
                  )}
                  <button
                    className="icon-btn size-6"
                    title="Tags and note"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditing(a.id);
                    }}
                  >
                    <TagIcon width={14} height={14} />
                  </button>
                  <button
                    className="icon-btn size-6"
                    title="Open roblox.com tab"
                    onClick={(e) => {
                      e.stopPropagation();
                      p.onOpen(a.id);
                    }}
                  >
                    <TabIcon width={14} height={14} />
                  </button>
                  <button
                    className="icon-btn size-6 hover:text-bad"
                    title="Remove"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirming(a.id);
                    }}
                  >
                    <TrashIcon width={14} height={14} />
                  </button>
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

      {p.presets.length > 0 && <PresetsSection {...p} />}

      {/* Games */}
      <GamesSection {...p} />
    </aside>
  );
}

function GamesSection(p: Props) {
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
              onKeyDown={(e) => e.key === "Enter" && p.onSelectGame(g)}
              className={`group flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 ${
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
              <button
                className="icon-btn size-6 opacity-0 group-hover:opacity-100"
                title="Remove"
                onClick={(e) => {
                  e.stopPropagation();
                  p.onRemoveGame(g.placeId);
                }}
              >
                <XIcon width={13} height={13} />
              </button>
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

/** Launch presets: one press joins a saved game with saved accounts. */
function PresetsSection(p: Props) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <div className="flex max-h-[28%] min-h-0 shrink-0 flex-col border-t border-line">
      <div className="px-3 pb-1 pt-3">
        <span className="label">Presets</span>
      </div>
      <ul className="scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2">
        {p.presets.map((x) => (
          <li key={x.id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2">
            <button
              className="icon-btn size-7 shrink-0 text-iris"
              title={`Start: ${x.accountIds.length} account${x.accountIds.length === 1 ? "" : "s"} into ${x.gameName}`}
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
              <span
                className="min-w-0 flex-1 leading-tight"
                onDoubleClick={() => {
                  setName(x.name);
                  setRenaming(x.id);
                }}
                title="Double-click to rename"
              >
                <span className="block truncate text-[13px]">{x.name}</span>
                <span className="block truncate text-[11px] text-faint">
                  {x.gameName} · {x.accountIds.length} acc · {x.gap}s apart
                </span>
              </span>
            )}
            {confirm === x.id ? (
              <button
                className="btn border-bad/60 px-1.5 py-0 text-[11px] text-bad"
                onBlur={() => setConfirm(null)}
                onClick={() => {
                  p.onRemovePreset(x.id);
                  setConfirm(null);
                }}
              >
                Delete?
              </button>
            ) : (
              <button
                className="icon-btn size-6 opacity-0 hover:text-bad group-hover:opacity-100"
                title="Delete preset"
                onClick={() => setConfirm(x.id)}
              >
                <TrashIcon width={13} height={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
