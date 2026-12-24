// A stretch of time, [from, to] in ms from the window start.
export type Span = readonly [number, number];

export const lengthOf = (spans: readonly Span[]) =>
  spans.reduce((sum, [a, b]) => sum + b - a, 0);

// ms of [from, to] the spans cover (they must not overlap one another).
export const overlap = (spans: readonly Span[], from: number, to: number) => {
  let sum = 0;
  for (const [a, b] of spans)
    sum += Math.max(0, Math.min(b, to) - Math.max(a, from));
  return sum;
};

// during leaves the end out; within takes it in, as a status is removed at the stamp of the cast that uses it.
export const during = (spans: readonly Span[], t: number) =>
  spans.some(([a, b]) => a <= t && t < b);
// during for spans in time order, by halving: crafted shares hold too many to try each one for every hit.
export function duringOrdered(spans: readonly Span[], t: number) {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((spans[middle]?.[0] ?? 0) <= t) low = middle + 1;
    else high = middle;
  }
  return low > 0 && t < (spans[low - 1]?.[1] ?? 0);
}
export const within = (spans: readonly Span[], t: number) =>
  spans.some(([a, b]) => a <= t && t <= b);
// Whether one of the spans holds all of [from, to].
export const holds = (spans: readonly Span[], from: number, to: number) =>
  spans.some(([a, b]) => a <= from && to <= b);

export const byLength = (x: Span, y: Span) =>
  y[1] - y[0] - (x[1] - x[0]) || x[0] - y[0];

// Parts of [from, to] outside the given spans (sorted, not overlapping).
export function outside(from: number, to: number, spans: readonly Span[]) {
  const out: [number, number][] = [];
  let at = from;
  for (const [a, b] of spans) {
    if (b <= at || a >= to) continue;
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out;
}

// Union of lists of spans, sorted and merged where they touch.
export function mergeSpans(...lists: (readonly Span[])[]): readonly Span[] {
  const out: [number, number][] = [];
  for (const [from, to] of lists.flat().sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}
