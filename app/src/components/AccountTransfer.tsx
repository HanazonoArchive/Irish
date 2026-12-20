import { useState } from "react";
import { accountName, api, errorText, type Account } from "../lib/api";

type Props = {
  accounts: Account[];
  /** Called after an import added accounts. */
  onImported: () => void;
  log: (text: string, level?: "info" | "ok" | "error") => void;
};

/**
 * Export accounts to a password-protected file and import them again, on
 * this PC or another one. See transfer.rs for what the file holds.
 */
export function AccountTransfer({ accounts, onImported, log }: Props) {
  const signedIn = accounts.filter((a) => a.userId);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(signedIn.map((a) => a.id)));
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ text: string; path?: string; error?: boolean; notes?: [string, string][] } | null>(null);

  const [file, setFile] = useState<{ name: string; content: string; count: number } | null>(null);
  const [ipw, setIpw] = useState("");

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const doExport = async () => {
    setBusy("export");
    setResult(null);
    try {
      const d = new Date();
      const two = (n: number) => String(n).padStart(2, "0");
      const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}`;
      const r = await api.exportAccounts([...picked], pw, stamp);
      setResult({ text: `Exported ${r.exported} account${r.exported === 1 ? "" : "s"} to`, path: r.path, notes: r.skipped });
      log(`Exported ${r.exported} account${r.exported === 1 ? "" : "s"}`, "ok");
      setPw("");
      setPw2("");
    } catch (e) {
      setResult({ text: errorText(e), error: true });
    } finally {
      setBusy(null);
    }
  };

  const pickFile = async (f: File | undefined) => {
    setResult(null);
    setFile(null);
    if (!f) return;
    // Exports are a few KB: anything big is another kind of file.
    if (f.size > 5 * 1024 * 1024) {
      setResult({ text: "This isn't an Irish accounts file (it's too big).", error: true });
      return;
    }
    try {
      const content = await f.text();
      const count = await api.peekAccountsFile(content);
      setFile({ name: f.name, content, count });
    } catch (e) {
      setResult({ text: errorText(e), error: true });
    }
  };

  const doImport = async () => {
    if (!file) return;
    setBusy("import");
    setResult(null);
    try {
      const r = await api.importAccounts(file.content, ipw);
      const n = r.added.length;
      setResult({
        text: n ? `Imported ${n} account${n === 1 ? "" : "s"}: ${r.added.map(accountName).join(", ")}` : "No accounts were imported.",
        error: n === 0,
        notes: r.skipped,
      });
      if (n) {
        log(`Imported ${n} account${n === 1 ? "" : "s"}`, "ok");
        onImported();
      }
      setIpw("");
      if (n) setFile(null);
    } catch (e) {
      setResult({ text: errorText(e), error: true });
    } finally {
      setBusy(null);
    }
  };

  const pwOk = pw.length >= 8 && pw === pw2;

  return (
    <div className="space-y-4 text-[13px]">
      <p className="text-xs text-faint">
        An export file holds each account's roblox.com login, encrypted with your password (AES-256 with an Argon2id key). Anyone
        with the file and the password can use those accounts, so treat it like a password. Roblox may sign a login out when it's
        used from a different network or country (Account Session Protection); Irish checks each imported account and tells you
        if it needs a fresh sign-in.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="space-y-2 rounded border border-line p-3">
          <h3 className="font-medium">Export</h3>
          {signedIn.length ? (
            <ul className="scroll-thin max-h-36 space-y-0.5 overflow-y-auto">
              {signedIn.map((a) => (
                <li key={a.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-xs">
                    <input type="checkbox" className="accent-iris" checked={picked.has(a.id)} onChange={() => toggle(a.id)} />
                    <span className="size-2 rounded-full" style={{ background: a.color }} />
                    <span className="truncate">{accountName(a)}</span>
                    {a.username && <span className="truncate text-faint">@{a.username}</span>}
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-faint">No signed-in accounts yet.</p>
          )}
          <input className="input w-full py-1 text-xs" type="password" placeholder="Password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <input className="input w-full py-1 text-xs" type="password" placeholder="Same password again" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          <div className="flex items-center gap-2">
            <button className="btn btn-primary py-1 text-xs" disabled={!picked.size || !pwOk || busy != null} onClick={() => void doExport()}>
              {busy === "export" ? "Exporting…" : `Export ${picked.size} account${picked.size === 1 ? "" : "s"}`}
            </button>
            {pw2 && pw !== pw2 && <span className="text-xs text-bad">Passwords differ</span>}
          </div>
          <p className="text-[11px] text-faint">Saved to your Downloads folder.</p>
        </section>

        <section className="space-y-2 rounded border border-line p-3">
          <h3 className="font-medium">Import</h3>
          <label className="btn w-fit cursor-pointer py-1 text-xs">
            Choose a .irish file…
            <input type="file" accept=".irish,application/json" className="hidden" onChange={(e) => void pickFile(e.target.files?.[0])} />
          </label>
          {file && (
            <p className="text-xs text-muted">
              {file.name} · {file.count} account{file.count === 1 ? "" : "s"}
            </p>
          )}
          <input
            className="input w-full py-1 text-xs"
            type="password"
            placeholder="The file's password"
            value={ipw}
            disabled={!file}
            onChange={(e) => setIpw(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && file && ipw && !busy && void doImport()}
          />
          <button className="btn btn-primary py-1 text-xs" disabled={!file || !ipw || busy != null} onClick={() => void doImport()}>
            {busy === "import" ? "Importing… (checking each login)" : "Import"}
          </button>
          <p className="text-[11px] text-faint">Accounts already in Irish are skipped.</p>
        </section>
      </div>

      {result && (
        <div className={`rounded border p-3 text-xs ${result.error ? "border-bad/50 text-bad" : "border-line text-ink"}`}>
          <p>
            {result.text}{" "}
            {result.path && (
              <>
                <span className="font-mono text-muted">{result.path}</span>{" "}
                <button className="text-iris hover:underline" onClick={() => void api.revealExport(result.path!)}>
                  Show in folder
                </button>
              </>
            )}
          </p>
          {result.notes && result.notes.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-muted">
              {result.notes.map(([who, why]) => (
                <li key={who + why}>
                  <span className="text-ink">{who}</span>: {why}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
