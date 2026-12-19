import { useState, type FormEvent } from "react";
import { ACCOUNT_NAME } from "../lib/api";
import { PlusIcon, StarIcon, TabIcon, TrashIcon, UserIcon, XIcon } from "./icons";

type Props = {
  accounts: string[];
  primary: string | null;
  activeTab: string;
  onPrimary: (name: string) => void;
  onOpen: (name: string) => void;
  onAdd: (name: string) => Promise<void>;
  onRemove: (name: string) => Promise<void>;
};

export function AccountList({ accounts, primary, activeTab, onPrimary, onOpen, onAdd, onRemove }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!ACCOUNT_NAME.test(n)) {
      setError("Letters, numbers, - or _ (max 32)");
      return;
    }
    if (accounts.includes(n)) {
      setError("That name is taken");
      return;
    }
    await onAdd(n);
    setName("");
    setError(null);
    setAdding(false);
  }

  return (
    <aside className="flex min-h-0 flex-col border-r border-line">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <span className="label">Accounts</span>
        <button
          className="icon-btn"
          title="Add account"
          onClick={() => {
            setAdding((a) => !a);
            setError(null);
          }}
        >
          {adding ? <XIcon /> : <PlusIcon />}
        </button>
      </div>

      {adding && (
        <form onSubmit={submit} className="px-4 pb-3">
          <input
            autoFocus
            className="input w-full"
            placeholder="Name, e.g. main"
            maxLength={32}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {error ? (
            <p className="mt-1.5 text-xs text-bad">{error}</p>
          ) : (
            <p className="mt-1.5 text-xs text-faint">Enter to add. You log in once in its tab.</p>
          )}
        </form>
      )}

      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
        {accounts.map((a) => {
          const isPrimary = a === primary;
          const isOpen = activeTab === a;
          if (confirming === a) {
            return (
              <li key={a} className="rounded-lg border border-bad/40 bg-bad/5 px-3 py-2.5">
                <p className="text-xs text-ink">
                  Remove <b>{a}</b> and its saved login?
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    className="btn border-bad/60 px-2.5 py-1 text-xs text-bad"
                    onClick={async () => {
                      await onRemove(a);
                      setConfirming(null);
                    }}
                  >
                    Remove
                  </button>
                  <button className="btn btn-ghost px-2.5 py-1 text-xs" onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                </div>
              </li>
            );
          }
          return (
            <li key={a}>
              <div
                role="button"
                tabIndex={0}
                title={isPrimary ? "Primary account: joins use this one" : "Click to make this your primary account"}
                onClick={() => onPrimary(a)}
                onDoubleClick={() => onOpen(a)}
                onKeyDown={(e) => e.key === "Enter" && onPrimary(a)}
                className={`group flex cursor-pointer items-center gap-3 rounded-lg border px-2.5 py-2 transition-colors ${
                  isPrimary
                    ? "border-iris/50 bg-iris-soft"
                    : "border-transparent hover:bg-surface-2"
                }`}
              >
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-full ${
                    isPrimary ? "bg-iris text-white" : "bg-surface-2 text-muted"
                  }`}
                >
                  <UserIcon width={16} height={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{a}</span>
                  <span className="block text-xs text-faint">
                    {isPrimary ? (
                      <span className="inline-flex items-center gap-1 text-gold">
                        <StarIcon filled width={11} height={11} /> Primary
                      </span>
                    ) : isOpen ? (
                      "Open in tab"
                    ) : (
                      "Account"
                    )}
                  </span>
                </span>
                <span className="flex opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <button
                    className="icon-btn"
                    title="Open roblox.com for this account"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(a);
                    }}
                  >
                    <TabIcon />
                  </button>
                  <button
                    className="icon-btn hover:text-bad"
                    title="Remove account"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirming(a);
                    }}
                  >
                    <TrashIcon />
                  </button>
                </span>
              </div>
            </li>
          );
        })}
        {!accounts.length && !adding && (
          <li className="px-3 py-6 text-center text-xs text-faint">
            No accounts yet. Press <PlusIcon className="inline" width={12} height={12} /> to add one.
          </li>
        )}
      </ul>

      <p className="border-t border-line px-4 py-3 text-xs leading-relaxed text-faint">
        Click an account to make it primary. Double-click to open its tab.
      </p>
    </aside>
  );
}
