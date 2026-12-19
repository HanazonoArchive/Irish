import { useState } from "react";

export function Disclaimer({ onAgree }: { onAgree: () => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
      <div role="dialog" aria-modal className="w-full max-w-md rounded-xl border border-warn/60 bg-surface p-6">
        <span className="label text-warn">Before you start</span>
        <h2 className="mt-1 text-lg font-semibold">Use at your own risk</h2>
        <p className="mt-3 text-muted">
          Irish is an unofficial tool and is not affiliated with Roblox. Roblox does not officially support running
          several clients at once, and individual games have their own rules about alternate accounts.
        </p>
        <p className="mt-3 text-muted">
          <b className="text-ink">Your accounts can be warned, restricted or banned.</b> The authors are not responsible
          for anything that happens to your accounts while using this tool.
        </p>
        <label className="mt-5 flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-iris" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          I understand the risks
        </label>
        <button className="btn btn-primary mt-5 w-full" disabled={!checked} onClick={onAgree}>
          Continue
        </button>
      </div>
    </div>
  );
}
