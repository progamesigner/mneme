// Results kept as long as the object they were made from, for analyses that several checks read.

export const once = <K extends object, V>(make: (key: K) => V) => {
  const known = new WeakMap<K, { value: V }>();
  return (key: K): V => {
    let kept = known.get(key);
    if (kept === undefined) {
      kept = { value: make(key) };
      known.set(key, kept);
    }
    return kept.value;
  };
};

const same = (a: unknown, b: unknown) =>
  Object.is(a, b) ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((x, i) => Object.is(x, b[i])));

// The last result per key; made again when another argument differs (lists are compared by their items).
export const lastOf = <K extends object, A extends readonly unknown[], V>(
  make: (key: K, ...rest: A) => V,
) => {
  const known = new WeakMap<K, { rest: A; value: V }>();
  return (key: K, ...rest: A): V => {
    const kept = known.get(key);
    if (
      kept?.rest.length === rest.length &&
      kept.rest.every((x, i) => same(x, rest[i]))
    )
      return kept.value;
    const value = make(key, ...rest);
    known.set(key, { rest, value });
    return value;
  };
};
