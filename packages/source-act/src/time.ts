// Days since 1970-01-01 in the proleptic Gregorian calendar (Hinnant's days_from_civil).
function daysFromCivil(y: number, m: number, d: number): number {
  const year = m <= 2 ? y - 1 : y;
  const era = Math.floor(year / 400);
  const yoe = year - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Two digits at p, or NaN.
const two = (b: Uint8Array, p: number) => {
  const high = (b[p] as number) - 48;
  const low = (b[p + 1] as number) - 48;
  return high >= 0 && high <= 9 && low >= 0 && low <= 9
    ? high * 10 + low
    : Number.NaN;
};

// The last date read, as year * 10000 + month * 100 + day, and its day number: a log's lines share a few dates.
let lastDate = -1;
let lastDay = 0;
function dayOf(y: number, m: number, d: number): number {
  const date = y * 10000 + m * 100 + d;
  if (date === lastDate) return lastDay;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const length = (DAYS[m - 1] ?? 0) + (leap && m === 2 ? 1 : 0);
  if (!(d >= 1 && d <= length)) return Number.NaN;
  lastDate = date;
  lastDay = daysFromCivil(y, m, d);
  return lastDay;
}

// Epoch milliseconds of the ISO datetime with Z or ±HH:MM in b[p, end), NaN for anything else. Fractions are truncated,
// not rounded; no Date, local zone or clock is involved.
export function stampMs(b: Uint8Array, p: number, end: number): number {
  const separated =
    b[p + 4] === 45 &&
    b[p + 7] === 45 &&
    b[p + 10] === 84 &&
    b[p + 13] === 58 &&
    b[p + 16] === 58;
  if (end - p < 20 || !separated) return Number.NaN;
  const day = dayOf(
    two(b, p) * 100 + two(b, p + 2),
    two(b, p + 5),
    two(b, p + 8),
  );
  const h = two(b, p + 11);
  const mi = two(b, p + 14);
  const s = two(b, p + 17);
  if (!(h <= 23 && mi <= 59 && s <= 59)) return Number.NaN;
  let i = p + 19;
  let ms = 0;
  if (b[i] === 46) {
    const from = ++i;
    let scale = 100;
    for (; i < end; i++) {
      const digit = (b[i] as number) - 48;
      if (digit < 0 || digit > 9) break;
      ms += digit * scale;
      scale = scale === 100 ? 10 : scale === 10 ? 1 : 0;
    }
    if (i === from) return Number.NaN;
  }
  let offset = 0;
  if (b[i] === 90) i++;
  else {
    const sign = b[i] === 43 ? 1 : b[i] === 45 ? -1 : Number.NaN;
    const oh = two(b, i + 1);
    const om = two(b, i + 4);
    if (!(oh <= 23 && om <= 59) || b[i + 3] !== 58) return Number.NaN;
    offset = sign * (oh * 60 + om);
    i += 6;
  }
  if (i !== end) return Number.NaN;
  return (day * 86400 + h * 3600 + (mi - offset) * 60 + s) * 1000 + ms;
}

const encoder = new TextEncoder();
let lastText = "";
let lastMs: number | undefined;

// stampMs of a text; undefined when it is not such a datetime. Several analyses read one line's stamp in a row.
export function timestampMs(timestamp: string): number | undefined {
  if (timestamp !== lastText) {
    const bytes = encoder.encode(timestamp);
    const ms = stampMs(bytes, 0, bytes.length);
    lastText = timestamp;
    lastMs = Number.isNaN(ms) ? undefined : ms;
  }
  return lastMs;
}
