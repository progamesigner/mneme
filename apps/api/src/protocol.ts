// What the share API and the page agree on. The page imports this file, so it holds no Worker code.

// How many days a share stays readable, chosen by the sharer.
export const RETENTION_DAYS = [7, 30, 90] as const;
export type RetentionDays = (typeof RETENTION_DAYS)[number];
export const DEFAULT_RETENTION_DAYS: RetentionDays = 30;

// The largest blob the API stores. The largest real whole-log share measured 1.13 MB.
export const MAX_BLOB_BYTES = 8 * 1024 * 1024;

// A share id is the retention in days, a dash and 16 random bytes in base64url, so the Worker knows where it is
// stored without a lookup.
export const SHARE_ID = /^(7|30|90)-[A-Za-z0-9_-]{22}$/;
// 32 random bytes in base64url; sent back as "Authorization: Bearer <token>" to delete the share.
export const DELETE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

// A read answers with the blob and these two headers, ISO 8601 times: when the share was stored and when it expires.
export const SHARE_CREATED_HEADER = "Mneme-Share-Created";
export const SHARE_EXPIRES_HEADER = "Mneme-Share-Expires";

export type UploadResult = Readonly<{
  id: string;
  deleteToken: string;
  // ISO 8601 time after which the share can no longer be read.
  expiresAt: string;
}>;

// Every error response is JSON {"error": code}. The codes are stable so the page can show its own text.
export const API_ERROR_CODES = [
  // No such share, or it has expired or been deleted.
  "not-found",
  "method-not-allowed",
  // The request came from another site.
  "cross-origin",
  // Uploads must be application/octet-stream.
  "bad-content-type",
  "bad-retention",
  "too-large",
  // The body does not start like a share blob this version of Mneme can read.
  "bad-blob",
  "rate-limited",
  // The upload did not come through Cloudflare, which names the client in CF-Connecting-IP, so it cannot be limited.
  "no-client-address",
  // The delete request has no token or a malformed one.
  "missing-token",
  "wrong-token",
  "server-error",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
