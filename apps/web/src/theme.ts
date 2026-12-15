// Color scheme choice: "system" follows the OS; light or dark is an override kept in localStorage.
// index.html applies the stored value before the first paint; theme.css reads it from the color-scheme meta.
export type Scheme = "system" | "light" | "dark";
export const SCHEME_KEY = "color-scheme";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function readScheme(storage: Storage): Scheme {
  try {
    const value = storage.getItem(SCHEME_KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

// Applies the scheme even when storage is blocked; only an override is stored.
export function applyScheme(
  scheme: Scheme,
  meta: { content: string },
  storage: Storage,
) {
  meta.content = scheme === "system" ? "light dark" : scheme;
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
