import {
  type ApiErrorCode,
  DEFAULT_RETENTION_DAYS,
  DELETE_TOKEN,
  MAX_BLOB_BYTES,
  RETENTION_DAYS,
  type RetentionDays,
  SHARE_CREATED_HEADER,
  SHARE_EXPIRES_HEADER,
  SHARE_ID,
  type UploadResult,
} from "./protocol";

// The Worker runs only for /api/* (runWorkerFirst in cloudflare.config.ts); every other path is a static file.
// It stores share blobs, which the page encrypted with a key that stays in the link's fragment, so the server
// never holds anything it can read. It logs nothing.

const DAY_MS = 86_400_000;
// Header of share formats 1 and 2 ("MNEM", format byte, 12-byte IV, 16-byte key check) plus the 16-byte AES-GCM tag.
const MAGIC = [0x4d, 0x4e, 0x45, 0x4d];
const FORMATS: ReadonlySet<number> = new Set([1, 2]);
const MIN_BLOB_BYTES = 33 + 16;

const API_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  // A deleted share must stop loading at once, so no copy is kept anywhere.
  "Cache-Control": "no-store",
  // Other sites cannot embed a blob or read a response (no CORS headers are ever sent).
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
} as const;

const STATUS: Readonly<Record<ApiErrorCode, number>> = {
  "not-found": 404,
  "method-not-allowed": 405,
  "cross-origin": 403,
  "bad-content-type": 415,
  "bad-retention": 400,
  "too-large": 413,
  "bad-blob": 400,
  "rate-limited": 429,
  "no-client-address": 403,
  "missing-token": 401,
  "wrong-token": 403,
  "server-error": 500,
};

const json = (status: number, body: unknown, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...API_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      ...headers,
    },
  });

const failure = (code: ApiErrorCode, headers: HeadersInit = {}) =>
  json(STATUS[code], { error: code }, headers);

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const randomText = (bytes: number) =>
  base64Url(crypto.getRandomValues(new Uint8Array(bytes)));

const sha256 = async (text: string) =>
  new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const fromHex = (text: string) =>
  /^(?:[0-9a-f]{2})*$/.test(text)
    ? Uint8Array.from(text.match(/../g) ?? [], (h) => Number.parseInt(h, 16))
    : new Uint8Array(0);

// The id names the retention, and the retention names the folder whose R2 lifecycle rule deletes the object.
const objectKey = (id: string) => {
  const dash = id.indexOf("-");
  return `${id.slice(0, dash)}d/${id.slice(dash + 1)}`;
};

// An object counts as present only before its expiry: R2 lifecycle rules delete it up to a day or so later.
const isLive = (object: R2Object, now: number) => {
  const expires = Number(object.customMetadata?.["expires"]);
  return Number.isFinite(expires) && now < expires;
};

const parseRetention = (url: URL): RetentionDays | undefined => {
  const text = url.searchParams.get("retention");
  if (text === null) return DEFAULT_RETENTION_DAYS;
  return RETENTION_DAYS.find((days) => String(days) === text);
};

// Reads the body up to the limit and stops as soon as it is passed, whether or not the length was declared.
const readLimited = async (
  body: ReadableStream<Uint8Array> | null,
): Promise<Uint8Array | undefined> => {
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_BLOB_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const blob = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    blob.set(chunk, offset);
    offset += chunk.length;
  }
  return blob;
};

const isShareBlob = (blob: Uint8Array) =>
  blob.length >= MIN_BLOB_BYTES &&
  MAGIC.every((b, i) => blob[i] === b) &&
  FORMATS.has(blob[MAGIC.length] ?? 0);

// One IPv6 client usually holds a whole /64, so it is keyed by that prefix; IPv4 by the address.
// Addresses with an embedded IPv4 part stay whole, so mapped IPv4 clients are not lumped together.
export const rateLimitKey = (ip: string) => {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head = "", tail, extra] = ip.split("%")[0]?.split("::") ?? [];
  if (extra !== undefined) return ip;
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? front
      : [
          ...front,
          ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"),
          ...back,
        ];
  const prefix = groups.slice(0, 4);
  if (groups.length !== 8 || !prefix.every((g) => /^[0-9a-f]{1,4}$/i.test(g)))
    return ip;
  return `${prefix.map((g) => Number.parseInt(g, 16).toString(16)).join(":")}::/64`;
};

async function upload(request: Request, env: Env, url: URL) {
  // Every attempt counts, so refused requests cannot be sent without limit either. The IP is used only as the key.
  // Cloudflare sets it on every request, local previews too; without it, all such clients would share one key, and
  // any header a client sets itself could change with every request.
  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  if (ip === "") return failure("no-client-address");
  if (!(await env.UPLOADS.limit({ key: rateLimitKey(ip) })).success)
    return failure("rate-limited");
  const type = request.headers.get("Content-Type") ?? "";
  if (type.split(";")[0]?.trim().toLowerCase() !== "application/octet-stream")
    return failure("bad-content-type");
  const days = parseRetention(url);
  if (days === undefined) return failure("bad-retention");
  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > MAX_BLOB_BYTES) return failure("too-large");
  const blob = await readLimited(request.body);
  if (blob === undefined) return failure("too-large");
  if (!isShareBlob(blob)) return failure("bad-blob");

  const id = `${days}-${randomText(16)}`;
  const deleteToken = randomText(32);
  const expires = Date.now() + days * DAY_MS;
  await env.SHARES.put(objectKey(id), blob, {
    httpMetadata: { contentType: "application/octet-stream" },
    customMetadata: {
      expires: String(expires),
      deleteHash: hex(await sha256(deleteToken)),
    },
  });
  const result: UploadResult = {
    id,
    deleteToken,
    expiresAt: new Date(expires).toISOString(),
  };
  return json(201, result);
}

async function read(env: Env, id: string) {
  const object = await env.SHARES.get(objectKey(id));
  if (object === null || !isLive(object, Date.now()))
    return failure("not-found");
  return new Response(object.body, {
    headers: {
      ...API_HEADERS,
      "Content-Type": "application/octet-stream",
      // Opened directly in a tab, a stored blob downloads instead of being shown; fetch ignores this.
      "Content-Disposition": 'attachment; filename="share.bin"',
      "Content-Length": String(object.size),
      [SHARE_CREATED_HEADER]: object.uploaded.toISOString(),
      [SHARE_EXPIRES_HEADER]: new Date(
        Number(object.customMetadata?.["expires"]),
      ).toISOString(),
    },
  });
}

async function remove(request: Request, env: Env, id: string) {
  const key = objectKey(id);
  const object = await env.SHARES.head(key);
  if (object === null || !isLive(object, Date.now()))
    return failure("not-found");
  const token = /^Bearer (\S+)$/.exec(
    request.headers.get("Authorization") ?? "",
  )?.[1];
  if (token === undefined || !DELETE_TOKEN.test(token))
    return failure("missing-token");
  const stored = fromHex(object.customMetadata?.["deleteHash"] ?? "");
  const given = await sha256(token);
  if (
    stored.length !== given.length ||
    !crypto.subtle.timingSafeEqual(stored, given)
  )
    return failure("wrong-token");
  await env.SHARES.delete(key);
  return new Response(null, { status: 204, headers: API_HEADERS });
}

async function route(request: Request, env: Env) {
  const url = new URL(request.url);
  const method = request.method;
  // Browsers send Origin on cross-site requests; the page itself is the only site allowed to write.
  const origin = request.headers.get("Origin");
  const crossOrigin = origin !== null && origin !== url.origin;

  if (url.pathname === "/api/share") {
    if (method !== "POST")
      return failure("method-not-allowed", { Allow: "POST" });
    if (crossOrigin) return failure("cross-origin");
    return upload(request, env, url);
  }
  const match = /^\/api\/share\/([^/]+)$/.exec(url.pathname);
  if (match === null) return failure("not-found");
  if (method !== "GET" && method !== "DELETE")
    return failure("method-not-allowed", { Allow: "GET, DELETE" });
  const id = match[1] ?? "";
  if (!SHARE_ID.test(id)) return failure("not-found");
  if (method === "GET") return read(env, id);
  if (crossOrigin) return failure("cross-origin");
  return remove(request, env, id);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch {
      // Deliberately silent: an error message could carry request data into the logs.
      return failure("server-error");
    }
  },
} satisfies ExportedHandler<Env>;
