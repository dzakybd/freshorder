/**
 * Business / Analyst mode. Business (the default) shows plain-language copy, outcome first; Analyst shows the full technical
 * detail. The choice lives in the URL (`?mode=analyst`, kept across hash navigation) and in localStorage; the URL wins.
 */
export type Mode = "business" | "analyst";

const KEY = "fo_mode";
const parse = (v: string | null | undefined): Mode | null => (v === "analyst" || v === "business" ? v : null);

function stored(): Mode | null {
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

let current: Mode = parse(new URLSearchParams(location.search).get("mode")) ?? stored() ?? "business";
const listeners = new Set<(m: Mode) => void>();

const reflect = (m: Mode): void => {
  document.documentElement.dataset["mode"] = m;
  const u = new URL(location.href);
  if (m === "analyst") u.searchParams.set("mode", "analyst");
  else u.searchParams.delete("mode");
  history.replaceState(null, "", u);
  try {
    localStorage.setItem(KEY, m);
  } catch {
    // private mode: the URL still carries the choice
  }
};
reflect(current);

export const getMode = (): Mode => current;
export const isBiz = (): boolean => current === "business";

export function setMode(m: Mode): void {
  if (m === current) return;
  current = m;
  reflect(m);
  for (const cb of listeners) cb(m);
}

export function onMode(cb: (m: Mode) => void): void {
  listeners.add(cb);
}
