import { useEffect, useState } from "react";

// Small settings only (primary account, saved servers, layout). Browser
// storage can be unavailable or cleared, so every access is guarded.
function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

export function usePersistent<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => read(`irish.${key}`, fallback));
  useEffect(() => write(`irish.${key}`, value), [key, value]);
  return [value, setValue] as const;
}
