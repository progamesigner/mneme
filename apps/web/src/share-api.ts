import {
  API_ERROR_CODES,
  type ApiErrorCode,
  DELETE_TOKEN,
  MAX_BLOB_BYTES,
  type RetentionDays,
  SHARE_CREATED_HEADER,
  SHARE_EXPIRES_HEADER,
  SHARE_ID,
  type UploadResult,
} from "@review/api/protocol";

// Talks to the share API on the same site. It sends and receives only encrypted blobs (share.ts): the key stays in
// the link's fragment, which browsers never send, and no function here takes it.

export type { RetentionDays, UploadResult };

export type ShareApiErrorKind =
  | ApiErrorCode
  // The request did not reach the server: offline, or the connection dropped.
  | "offline"
  // The server answered with something this version does not understand.
  | "unexpected";

export class ShareApiError extends Error {
  override readonly name = "ShareApiError";
  constructor(
    readonly kind: ShareApiErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const isApiErrorCode = (value: unknown): value is ApiErrorCode =>
  (API_ERROR_CODES as readonly unknown[]).includes(value);

// No cookies, no cached copy, and no Referer: the page's own address is nobody else's business.
const REQUEST: RequestInit = {
  credentials: "omit",
  cache: "no-store",
  referrerPolicy: "no-referrer",
};

async function send(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { ...REQUEST, ...init });
  } catch (cause) {
    throw new ShareApiError("offline", "the share server was not reached", {
      cause,
    });
  }
  if (response.ok) return response;
  const body: unknown = await response.json().catch(() => undefined);
  const code =
    typeof body === "object" && body !== null && "error" in body
      ? body.error
      : undefined;
  throw isApiErrorCode(code)
    ? new ShareApiError(code, `the share server answered ${code}`)
    : new ShareApiError(
        "unexpected",
        `the share server answered HTTP ${response.status}`,
      );
}

const sharePath = (id: string) => {
  // An id from a link is checked before it goes into a URL path.
  if (!SHARE_ID.test(id))
    throw new ShareApiError("not-found", "not a share id");
  return `/api/share/${id}`;
};

export async function uploadShare(
  blob: Uint8Array<ArrayBuffer>,
  retention: RetentionDays,
): Promise<UploadResult> {
  if (blob.length > MAX_BLOB_BYTES)
    throw new ShareApiError("too-large", "the share is over the size limit");
  const response = await send(`/api/share?retention=${retention}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: blob,
  });
  const result: unknown = await response.json().catch(() => undefined);
  if (
    typeof result !== "object" ||
    result === null ||
    !("id" in result && typeof result.id === "string") ||
    !SHARE_ID.test(result.id) ||
    !("deleteToken" in result && typeof result.deleteToken === "string") ||
    !DELETE_TOKEN.test(result.deleteToken) ||
    !("expiresAt" in result && typeof result.expiresAt === "string") ||
    Number.isNaN(Date.parse(result.expiresAt))
  )
    throw new ShareApiError("unexpected", "the upload answer is malformed");
  return {
    id: result.id,
    deleteToken: result.deleteToken,
    expiresAt: result.expiresAt,
  };
}

// A stored share: its blob, and when it was stored and when it expires (epoch ms), when the server says.
export type FetchedShare = Readonly<{
  blob: Uint8Array<ArrayBuffer>;
  createdAt: number | undefined;
  expiresAt: number | undefined;
}>;

const timeOf = (text: string | null) => {
  const ms = Date.parse(text ?? "");
  return Number.isNaN(ms) ? undefined : ms;
};

export async function fetchShare(id: string): Promise<FetchedShare> {
  const response = await send(sharePath(id), { method: "GET" });
  try {
    return {
      blob: new Uint8Array(await response.arrayBuffer()),
      createdAt: timeOf(response.headers.get(SHARE_CREATED_HEADER)),
      expiresAt: timeOf(response.headers.get(SHARE_EXPIRES_HEADER)),
    };
  } catch (cause) {
    throw new ShareApiError("offline", "the share download broke off", {
      cause,
    });
  }
}

export async function deleteShare(
  id: string,
  deleteToken: string,
): Promise<void> {
  if (!DELETE_TOKEN.test(deleteToken))
    throw new ShareApiError("missing-token", "not a delete token");
  await send(sharePath(id), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${deleteToken}` },
  });
}
