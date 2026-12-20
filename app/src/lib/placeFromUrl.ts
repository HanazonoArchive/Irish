/**
 * The place (game) ID in a roblox.com address, if it's a game page:
 *   https://www.roblox.com/games/606849621/Jailbreak
 *   https://www.roblox.com/games/start?placeId=606849621
 *   https://www.roblox.com/discover#/... ?placeId=606849621
 */
export function placeFromUrl(url: string | null | undefined): number | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)roblox\.com$/i.test(u.hostname)) return null;
  const path = u.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/(\d{1,15})(?:\/|$)/i);
  const query = u.searchParams.get("placeId") ?? new URLSearchParams(u.hash.split("?")[1] ?? "").get("placeId");
  const id = Number(path?.[1] ?? query ?? NaN);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
