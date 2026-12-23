import type { RetentionDays } from "@review/api/protocol";
import { ANALYSIS_VERSION } from "./analysis-version";
import type { Entry } from "./entry";
import type { MyShare } from "./my-shares";
import type { Report } from "./report";
import type { SliceScope } from "./report-slice";
import {
  decodeShare,
  encodeShare,
  importShareKey,
  ShareError,
  type SharePayload,
  sharePayload,
} from "./share";
import {
  type FetchedShare,
  fetchShare,
  ShareApiError,
  uploadShare,
} from "./share-api";

// Making a share link and opening one, between the page and share.ts / share-api.ts. The key is only ever in the
// link's fragment and in the sharer's own list of shares (my-shares.ts); it goes into no request.

// What went wrong, as the page tells the player. not-found covers deleted and expired shares alike: the server
// cannot tell them apart, and neither can be read. newer: a later Mneme made it, so reloading the page may help.
export type SharingProblem =
  | "missing-key"
  | "unsupported"
  | "wrong-key"
  | "damaged"
  | "unknown-format"
  | "newer"
  | "not-found"
  | "offline"
  | "rate-limited"
  | "too-large"
  // This browser could not update its list of shares.
  | "storage"
  | "failed";

export function sharingProblem(error: unknown): SharingProblem {
  if (error instanceof ShareError)
    return error.kind === "newer-format" ? "newer" : error.kind;
  if (error instanceof ShareApiError)
    switch (error.kind) {
      case "not-found":
      case "offline":
      case "rate-limited":
      case "too-large":
        return error.kind;
    }
  return "failed";
}

// A share page's id and key: the path is /s/<id> and the fragment is the key. A place inside the share adds the
// fight, the pull and the member, numbered as on the page: /s/<id>/<fight>/<pull>/p<member>. undefined for any
// other page.
export type SharePlace = Readonly<{
  fight: number;
  pull: number;
  member?: number;
}>;
const COUNT = "([1-9]\\d{0,5})";
const SHARE_PATH = new RegExp(
  `^/s/([^/]*)(?:/${COUNT}/${COUNT}(?:/p${COUNT})?)?/?$`,
);
export function shareLocation(location: { pathname: string; hash: string }) {
  const match = SHARE_PATH.exec(location.pathname);
  if (!match) return undefined;
  const [, id = "", fight, pull, member] = match;
  return {
    id,
    key: location.hash.replace(/^#/, ""),
    ...(fight && pull
      ? {
          at: {
            fight: Number(fight),
            pull: Number(pull),
            ...(member ? { member: Number(member) } : {}),
          },
        }
      : {}),
  };
}

export const sharePlacePath = (id: string, at: SharePlace | undefined) =>
  at
    ? `/s/${id}/${at.fight}/${at.pull}${at.member === undefined ? "" : `/p${at.member}`}`
    : `/s/${id}`;

export const shareLink = (origin: string, id: string, key: string) =>
  `${origin}/s/${id}#${key}`;

// Lets the page show "preparing" before encoding blocks it: a whole file takes a few hundred ms on a desktop.
export const afterPaint = () =>
  new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));

export type ShareOptions = Readonly<{
  report: Report;
  scope: SliceScope;
  names: boolean;
  retention: RetentionDays;
  // The analysis version that computed report.
  analysisVersion: number;
  // The pull's number on this page, for a pull share.
  pullNumber?: number;
  // The version whose rules the page used for the log.
  gameVersion?: string;
  label: string;
  origin: string;
}>;

export type PreparedShare = Awaited<ReturnType<typeof encodeShare>>;
// The encrypted share before it is sent, so the dialog can say how big it is. Nothing leaves the page.
export const prepareShare = (
  options: Pick<
    ShareOptions,
    | "report"
    | "scope"
    | "names"
    | "analysisVersion"
    | "pullNumber"
    | "gameVersion"
  >,
) =>
  encodeShare(
    sharePayload(
      options.report,
      options.scope,
      options.names,
      options.analysisVersion,
      options.pullNumber,
      options.gameVersion,
    ),
  );

// The share the dialog last measured, kept to send as it is; once sent it is dropped, so every link gets its own key.
// key names the choices that made it (the scope and names); report is the report it came from.
export function preparedShares() {
  let last:
    | { key: string; report: Report; share: Promise<PreparedShare> }
    | undefined;
  return {
    get(
      key: string,
      report: Report,
      make: () => Promise<PreparedShare>,
    ): Promise<PreparedShare> {
      if (last?.key === key && last.report === report) return last.share;
      const share = make();
      last = { key, report, share };
      return share;
    },
    sent(share: PreparedShare | undefined) {
      if (share) last = undefined;
    },
  };
}

// prepared: the same options already encrypted by prepareShare, sent as they are.
export async function createShare(
  options: ShareOptions,
  deps: {
    paint: () => Promise<void>;
    uploadShare?: typeof uploadShare;
    now?: () => number;
    prepared?: PreparedShare | undefined;
  },
): Promise<
  | { ok: true; link: string; share: MyShare }
  | { ok: false; problem: SharingProblem }
> {
  const { paint, now = Date.now } = deps;
  try {
    await paint();
    const { blob, key } = deps.prepared ?? (await prepareShare(options));
    const uploaded = await (deps.uploadShare ?? uploadShare)(
      blob,
      options.retention,
    );
    return {
      ok: true,
      link: shareLink(options.origin, uploaded.id, key),
      share: Object.freeze({
        id: uploaded.id,
        key,
        deleteToken: uploaded.deleteToken,
        scope: options.scope.kind,
        label: options.label,
        names: options.names,
        retention: options.retention,
        createdAt: now(),
        expiresAt: Date.parse(uploaded.expiresAt),
      }),
    };
  } catch (error) {
    return { ok: false, problem: sharingProblem(error) };
  }
}

export type OpenedShare = Readonly<{
  payload: SharePayload;
  createdAt: number | undefined;
  expiresAt: number | undefined;
}>;

// Opens the share a link names. The key is checked before anything is fetched, so a link without a usable key, or a
// page that cannot decrypt, sends no request. A share made by a newer analysis version is refused: its numbers may
// come from rules this page does not have.
export async function openShare(
  id: string,
  keyText: string,
  api: { fetchShare: (id: string) => Promise<FetchedShare> } = { fetchShare },
): Promise<
  ({ ok: true } & OpenedShare) | { ok: false; problem: SharingProblem }
> {
  if (keyText === "") return { ok: false, problem: "missing-key" };
  try {
    const key = await importShareKey(keyText);
    const { blob, createdAt, expiresAt } = await api.fetchShare(id);
    const payload = await decodeShare(blob, key);
    if (payload.analysisVersion > ANALYSIS_VERSION)
      return { ok: false, problem: "newer" };
    return { ok: true, payload, createdAt, expiresAt };
  } catch (error) {
    return { ok: false, problem: sharingProblem(error) };
  }
}

// The number the viewer gives a shared report's first pull.
export const firstPullOf = (payload: SharePayload) => payload.pullNumber ?? 1;

// The file list entry a shared report shows as: one finished file without a name, marked with its analysis version
// when an earlier one computed it.
export const shareEntry = (payload: SharePayload): Entry =>
  Object.freeze({
    file: Object.freeze({ name: "", size: 0, lastModified: 0 }),
    state: "done",
    read: 0,
    header: undefined,
    report: payload.report,
    partial: false,
    failure: undefined,
    failureKind: undefined,
    region: "",
    version: payload.gameVersion ?? "",
    kept: undefined,
    savedAt: undefined,
    stale:
      payload.analysisVersion === ANALYSIS_VERSION
        ? undefined
        : payload.analysisVersion,
  });
