const PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:Z|([+-])(\d{2}):(\d{2}))$/;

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

// Epoch milliseconds of an ISO datetime with Z or ±HH:MM. Fractions are truncated, not rounded;
// no Date, local zone or clock is involved. Returns undefined for anything else.
export function timestampMs(timestamp: string): number | undefined {
  const m = PATTERN.exec(timestamp);
  if (m === null) return undefined;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  if (mo < 1 || mo > 12) return undefined;
  if (d < 1 || d > (DAYS[mo - 1] as number) + (leap && mo === 2 ? 1 : 0))
    return undefined;
  if (h > 23 || mi > 59 || s > 59) return undefined;
  let offsetMin = 0;
  if (m[8] !== undefined) {
    const oh = Number(m[9]);
    const om = Number(m[10]);
    if (oh > 23 || om > 59) return undefined;
    offsetMin = (m[8] === "-" ? -1 : 1) * (oh * 60 + om);
  }
  const ms = Number(`${m[7] ?? ""}000`.slice(0, 3));
  return (
    (daysFromCivil(y, mo, d) * 86400 + h * 3600 + (mi - offsetMin) * 60 + s) *
      1000 +
    ms
  );
}
