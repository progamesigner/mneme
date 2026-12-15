// Character names instead of player numbers: on unless the user turned them off; only "off" is stored.
export const NAMES_KEY = "show-names";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function readNames(storage: Storage): boolean {
  try {
    return storage.getItem(NAMES_KEY) !== "off";
  } catch {
    return true;
  }
}

export function storeNames(show: boolean, storage: Storage) {
  try {
    if (show) storage.removeItem(NAMES_KEY);
    else storage.setItem(NAMES_KEY, "off");
  } catch {}
}
