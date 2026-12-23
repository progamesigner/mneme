// The address of a place in your own reports. A report is named by the random ref it got when it was saved
// (or "sample"), a fight by its place in the list of those reports' fights, a pull by its number, and a member by
// their number in the fight, so an address holds no file name, character name or anything else from the log.
export type Route =
  | Readonly<{ kind: "home" }>
  | Readonly<{
      kind: "log";
      refs: readonly string[];
      fight?: number | undefined;
      pull?: number | undefined;
      member?: number | undefined;
    }>;

export const SAMPLE_REF = "sample";
const REF = /^[a-z2-7]{10}$/;
const COUNT = /^[1-9]\d{0,5}$/;

export const isRef = (ref: string) => ref === SAMPLE_REF || REF.test(ref);

// 50 random bits in lowercase base32: ten letters and digits that cannot be read as anything.
export function newRef(
  random: (bytes: Uint8Array<ArrayBuffer>) => void,
): string {
  const bytes = new Uint8Array(10);
  random(bytes);
  return Array.from(
    bytes,
    (b) => "abcdefghijklmnopqrstuvwxyz234567"[b & 31],
  ).join("");
}

export function routePath(route: Route): string {
  if (route.kind === "home" || route.refs.length === 0) return "/";
  const parts = [route.refs.join("+")];
  if (route.fight !== undefined && route.pull !== undefined) {
    parts.push(String(route.fight), String(route.pull));
    if (route.member !== undefined) parts.push(`p${route.member}`);
  }
  return `/r/${parts.join("/")}`;
}

// The route of a path, or undefined for a path that is not one; the share page (/s/) is read elsewhere.
export function parseRoute(path: string): Route | undefined {
  if (path === "/" || path === "") return { kind: "home" };
  const parts = path.replace(/\/$/, "").split("/");
  if (parts[0] !== "" || parts[1] !== "r" || parts.length < 3) return undefined;
  const refs = (parts[2] ?? "").split("+");
  if (!refs.every(isRef) || new Set(refs).size !== refs.length)
    return undefined;
  const [fight, pull, member, ...rest] = parts.slice(3);
  if (rest.length > 0) return undefined;
  if (fight === undefined) return { kind: "log", refs };
  if (pull === undefined || !COUNT.test(fight) || !COUNT.test(pull))
    return undefined;
  const at = {
    kind: "log" as const,
    refs,
    fight: Number(fight),
    pull: Number(pull),
  };
  if (member === undefined) return at;
  const m = member.slice(1);
  if (member[0] !== "p" || !COUNT.test(m)) return undefined;
  return { ...at, member: Number(m) };
}
