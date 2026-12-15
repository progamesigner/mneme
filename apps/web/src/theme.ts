// Color scheme choice: "system" follows the OS; any other is an override kept in localStorage.
// index.html applies the stored value before the first paint; theme.css reads the color-scheme meta
// for light or dark and the root's data-theme for the two palettes built on them.
export const SCHEMES = ["system", "light", "dark", "retro", "parch"] as const;
export type Scheme = (typeof SCHEMES)[number];
export const SCHEME_KEY = "color-scheme";
// The light or dark base each palette draws on; form controls and scrollbars follow it.
const BASE = { light: "light", dark: "dark", retro: "dark", parch: "light" };

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function readScheme(storage: Storage): Scheme {
  try {
    const value = storage.getItem(SCHEME_KEY);
    return SCHEMES.find((s) => s !== "system" && s === value) ?? "system";
  } catch {
    return "system";
  }
}

// Applies the scheme even when storage is blocked; only an override is stored.
export function applyScheme(
  scheme: Scheme,
  meta: { content: string },
  root: { dataset: { theme?: string } },
  storage: Storage,
) {
  meta.content = scheme === "system" ? "light dark" : BASE[scheme];
  if (scheme === "retro" || scheme === "parch") root.dataset.theme = scheme;
  else delete root.dataset.theme;
  try {
    if (scheme === "system") storage.removeItem(SCHEME_KEY);
    else storage.setItem(SCHEME_KEY, scheme);
  } catch {}
}

// localStorage behind calls, so a blocked store throws inside readScheme/applyScheme's try.
export const localStore: Storage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};
