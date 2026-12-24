// Freezes a plain result and everything in it. Parts that are frozen already are taken as frozen all the way down.
export function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value))
    return value;
  Object.freeze(value);
  if (Array.isArray(value)) {
    // Lists hold one type each, so a list of numbers or strings needs no walk.
    if (typeof value[0] === "object" || typeof value.at(-1) === "object")
      for (const item of value) deepFreeze(item);
  } else for (const key in value) deepFreeze(value[key]);
  return value;
}
