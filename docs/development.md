# Development

## Layout

| Path                  | What it holds                                                                                                                                                                                                    |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/source-act` | Reads ACT network logs: splits lines, decodes events, finds fights and runs every analysis. Entry point: `summarizeLog` in `fast-summary.ts`                                                                     |
| `packages/combat`     | Statistics that do not depend on the log format: fight totals and per-second series                                                                                                                              |
| `apps/api`            | The Worker behind `/api/`: keeps encrypted share blobs in R2. `protocol.ts` holds what it and the page agree on                                                                                                  |
| `apps/web`            | The Vue 3 site. `report.worker.ts` reads files in a worker, `report.ts` builds the report, `jobs/` holds the job checks, `locales/` the four languages. What changes with a game version is in `*-data.ts` files |
| `scripts`             | Generators for game data tables (XIVAPI, xivanalysis, datamining CSVs). Usage is at the top of each file                                                                                                         |
| `third-party`         | Licences and notes on using third-party data and assets                                                                                                                                                          |

Dependencies point one way: `apps/web` → `source-act` → `combat`, and `apps/web` uses only `protocol.ts` from `apps/api`. The two packages are plain TypeScript with no DOM, Vue, network or clock access, so each layer can be tested on its own.

## Running it

Requires Node 24 and npm 11. Use npm workspaces and the lockfile at the repository root.

```sh
npm ci
npm run dev        # Vite dev server
npm run check      # Biome, type checks for every workspace, all tests (the Worker's too), production build,
                   # then npm run test:built -w @review/web on the built files
npm run format     # apply Biome formatting
```

`npm test -w @review/source-act` runs only the `source-act` package tests (decoding, fight splitting and the core analyses). The build goes to `apps/web/dist`.

Generated files are not edited by hand: the action name files in `apps/web/public/names` and the game data tables (`action-data.ts`, `cooldown-data.ts`, `level-data.ts` and the rest). Their sources and versions are listed in [support.md](support.md).

## Rules for changes

- Start a bug fix with a test that fails.
- An analysis change must give the same result on the fast path and on the general decoder. `test-log.ts` compares both in every analysis test.
- An analysis change needs zero mismatches against real logs (see below), and the new numbers go in [verification.md](verification.md).
- A change that does not touch analysis (layout, text) must leave the report JSON of the same log unchanged.
- A change to the report JSON of the same log, even a new field or a game data table update, must raise `ANALYSIS_VERSION` in `apps/web/src/analysis-version.ts`. A saved report records the version that made it, and an older one is out of date. `analysis-version.test.ts` pins a digest of the report for fixed synthetic logs; when it fails, it gives the new version and digest to write in. A change only to what the page computes from a report (personal and job checks, findings, the timeline) needs no new version, because the page computes those again for every report it shows.
- A share blob (`apps/web/src/share.ts`) must keep opening in every later version: links to it may already be out there. `apps/web/src/share-fixtures` holds committed blobs of every format, each with its key and the plaintext it decodes to, and `share.test.ts` decodes them. Never regenerate or edit those files. The format number covers the header, the encryption, the compression, the JSON encoding and the payload's own fields; the report inside follows `ANALYSIS_VERSION`, as saved reports do. A change to any of the former needs a new format number, a reader for every older format, and new fixtures beside the old ones. Format 2 is format 1 plus the game version, and is written only when that version is later than 7.3, so other links still open on a page that has not updated yet. Dropping a format that people received breaks their links, which is a major version (see Versions). A share without names has its window starts moved to hide the time of day (`shareSlice`), so a page that shows it gives each pull's date in UTC and no clock time.
- Explain a rule or data source in [how-it-works.md](how-it-works.md) when a reader would otherwise ask why.

## Checking against real logs

Synthetic tests show that a rule does what its author meant. Real logs show whether that was the right rule. To check an analysis on your own logs:

1. Write the expected values with a separate script that shares no code with Mneme. Mneme's tests used Python; run such scripts with `python3 -I`.
2. Compare Mneme's output with the script entry by entry, reading the file in 64 KiB slices and again in 4097-byte slices. Both runs must show zero mismatches.
3. Change one expected value on purpose and confirm the comparison reports exactly one mismatch, so you know the script can catch a mistake.

Logs contain other players' names and actions, so keep them out of the repository.

## Browser checks

Previews and screenshots that others will see use synthetic logs, never real ones. "Sample log" on the home page opens the report of `apps/web/src/synthetic-log.ts` with one click, so a browser check needs no file at all; it is the same log `analysis-version.test.ts` pins, so changing it changes that digest. Check interface changes at 320 px and desktop width, in all four themes, and with the keyboard alone.

## Styles

Pages share one look through `apps/web/src/theme.css` (colors, corners and the five text sizes) and `apps/web/src/ui.css` (cards, lists, buttons, tags and the small layout classes). Use those first, and write a component's own style only for what is particular to it. Space is 4, 8, 12, 16, 24 or 32 px. `scale.test.ts` fails when a style leaves that scale. A component's rule wins over a shared class of the same name, so give a new component class a name that `ui.css` does not use.

## Deployment

The site is static files on Cloudflare Workers. A small Worker (`apps/api`) answers only `/api/*`, because `runWorkerFirst` in `apps/api/cloudflare.config.ts` lists only that path; every other request is a static file and never runs Worker code. The Worker stores share blobs, which the page has already encrypted with a key that stays in the link's fragment, so it never holds anything it can read. The build adds a content security policy to the `/*` rule of `_headers` (`csp.ts`): Mneme's own files, XIVAPI's icons, index.html's inline theme script by the hash of the page as built, so editing that script needs no other change, and the popover polyfill's fallback stylesheet by its hash. That stylesheet is a `<style>` element the polyfill adds only in browsers without popovers or constructed stylesheets, such as Safari 16.0 to 16.3; the build runs the installed polyfill to get its text, so updating the polyfill needs no other change either. `apps/web/public/_headers` caches `/assets/*` for a year and makes the page and `sw.js` revalidate every time, so open pages see the update prompt after a release. The service worker never answers `/api/*` from its cache.

### The share API

- `POST /api/share?retention=7|30|90` takes the blob as `application/octet-stream` (8 MiB at most, starting with a share format the page writes) and returns `{id, deleteToken, expiresAt}`. Retention defaults to 30 days.
- `GET /api/share/<id>` returns the blob, with `Cache-Control: no-store`, so a deleted share is gone at once, and `Content-Disposition: attachment`, so a blob opened directly in a tab downloads as `share.bin` instead of showing. The headers `Mneme-Share-Created` and `Mneme-Share-Expires` give when it was stored and when it expires, as ISO 8601 times.
- `DELETE /api/share/<id>` with `Authorization: Bearer <deleteToken>` deletes it. Only a SHA-256 hash of the token is stored.
- Errors are JSON `{"error": "<code>"}`; the codes are in `apps/api/src/protocol.ts`.
- An id is the retention in days and 128 random bits, such as `30-AbC…`. The blob is stored under the folder of its retention (`7d/`, `30d/`, `90d/`) with its expiry time in the object's metadata. An R2 lifecycle rule per folder deletes old objects, and the Worker refuses to serve one past its expiry, because lifecycle deletion can run a day late.
- Uploads are limited to 5 a minute per client by a Workers rate limiting binding: per address for IPv4, and per /64 network for IPv6, because one IPv6 client usually holds a whole /64. It counts in each Cloudflare location separately, so it slows abuse rather than stopping it. Cloudflare names the client in `CF-Connecting-IP` on every request, and the local previews set it too. An upload without it is refused with `no-client-address`: all such uploads would otherwise share one counter, and a header the client sets itself, such as `X-Forwarded-For`, could change with every request.
- The page talks to it through `apps/web/src/share-api.ts`. `share-flow.ts` makes and opens links, and `my-shares.ts` keeps the sharer's list in its own IndexedDB database (`mneme-shares`).
- A share link is `/s/<id>#<key>`. `apps/web/public/_redirects` serves the app for `/s/*` (every other unknown path stays 404), and `_headers` sends `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff` on every page. Offline, the service worker answers `/s/` navigations with the cached page; the share itself still needs the network.

### Setting up a fork

Deployment uses `cf`, the Cloudflare CLI, which the project installs. Run it from `apps/api`, where `cloudflare.config.ts` describes the Worker. `cf build` builds the Worker with the Cloudflare Vite plugin (`apps/api/vite.config.ts`) and takes the static files from `apps/web/dist`, so run `npm run build` first. `cf` sends Cloudflare anonymous usage data about its own commands, such as which command ran, how long it took and whether it ran in CI; it never sends your logs, your shares or the site's visitors' data. To turn it off on your machine, run `npx cf cli telemetry disable` once. The workflow sets `DO_NOT_TRACK=1`, which turns it off there.

In `apps/api/cloudflare.config.ts`, change `name`, the domain in `domains`, the two bucket names and, if another Worker on your account already uses them, the two rate limit `namespace`s. Then sign in and create the buckets and their lifecycle rules once:

```sh
cd apps/api
npx cf auth login
npx cf r2 buckets create --name <bucket>
npx cf r2 buckets lifecycle replace <bucket> --rules '[
  {"id": "Default Multipart Abort Rule", "enabled": true, "conditions": {"prefix": ""},
   "abortMultipartUploadsTransition": {"condition": {"type": "Age", "maxAge": 604800}}},
  {"id": "expire-7d", "enabled": true, "conditions": {"prefix": "7d/"},
   "deleteObjectsTransition": {"condition": {"type": "Age", "maxAge": 604800}}},
  {"id": "expire-30d", "enabled": true, "conditions": {"prefix": "30d/"},
   "deleteObjectsTransition": {"condition": {"type": "Age", "maxAge": 2592000}}},
  {"id": "expire-90d", "enabled": true, "conditions": {"prefix": "90d/"},
   "deleteObjectsTransition": {"condition": {"type": "Age", "maxAge": 7776000}}}
]'
```

Do this for the production bucket and for the preview bucket. `lifecycle replace` sets the whole list, so it keeps the rule that R2 adds to every new bucket for unfinished uploads. The ages are in seconds: 7, 30 and 90 days.

`cloudflare.config.ts` has two modes. Without `--mode`, or with `--mode production`, it gives production: the production bucket and the custom domain. Branch previews use `--mode preview`: the same Worker, with its own bucket and rate limit counters and no domain, so a preview never reads or writes real shares. It refuses any other mode, so a mistyped one fails instead of falling back to the production bucket. Never deploy with `--mode preview`, which would point production at the preview bucket.

GitHub Actions runs `npm run check` (Biome, typechecks, tests and the production build) on pull requests, merge groups and branch pushes through `.github/workflows/checks.yaml`. Branch pushes run `.github/workflows/deploy.yaml`, which waits for those checks before deploying a preview. All branches, including `main`, build with `--mode preview` and upload a version under a branch alias. Preview builds use their own share bucket and rate limit counters, and the upload rejects a build made in another mode. The run summary shows the preview URL. Dependabot pushes only build and test. Cloudflare credentials (`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`) are available only to the deployment step. The token needs permission to edit Workers and R2.

Push a `v*` tag that exactly matches the version in `apps/web/package.json` (for example, `v1.2.3` for `1.2.3`). `.github/workflows/release.yaml` requires a successful `main` push run of `deploy.yaml` for that same commit, checks that the remote tag still points to it, then publishes a GitHub Release without repeating the checks. A SemVer prerelease such as `v1.2.3-rc.1` is marked as a prerelease and stops there. Only a stable release calls the production job in `deploy.yaml`, which builds with `cf build --mode production` and deploys to the production share bucket and custom domain. If deployment fails, rerun the release workflow for the same tag. It reuses the published release and verifies the tag again before deploying.

The Worker's tests (`npm test -w @review/api`) run the real `cloudflare.config.ts` locally, so they need no Cloudflare account. The share API tests run inside the Workers runtime through `@cloudflare/vitest-plugin` and call the Worker directly. The static file tests and the page's share tests build the Worker with the Vite plugin and serve it with `vite preview`, which routes requests the way Cloudflare does: `_headers`, `_redirects` and only `/api/*` to the Worker first. The binding types in `apps/api/worker-configuration.d.ts` come from `cloudflare.config.ts` itself when TypeScript checks, so a binding change needs nothing else. The file also holds the Workers runtime types for the compatibility date; after changing that date or updating `cf`, run `npx cf workers types -o worker-configuration.d.ts` in `apps/api`.

## Versions

The version is in `apps/web/package.json`, and the footer shows `v<version>+<short commit>`. A release is tagged `v<version>`.

People always get the latest version when they open the site, so a version number does not tell them whether to upgrade. It tells them whether what the site promises them has changed.

- **Major** (1 → 2): the promise changes, and people need to understand the site again before they trust it.
- **Minor** (1.6 → 1.7): new abilities under the same promise.
- **Patch** (1.6.0 → 1.6.1): fixes. What people expect from the site does not change.

Version 1 promised that a log is read only in your browser, with no server, account, AI or remote data. Version 2 promises what [how-it-works.md](how-it-works.md#what-stays-in-your-browser-and-what-is-sent) lists:

- The log file never leaves the browser; reading and analysis run in the page.
- Finished reports stay in the browser until the person deletes them. There is no account.
- Data leaves the browser only when the person presses a button that says it sends data. Share uploads one report, encrypted in the browser with a key that exists only in the link, by default with player numbers instead of names and dates without the time of day, kept for 7, 30 or 90 days and deletable sooner; anyone with the full link can read it.
- No tracking or analytics. The only other site the page contacts is XIVAPI, for game icons, and it gets only the icon's path. `requests.test.ts` fails when the page's code names any other site, and the content security policy (`apps/web/src/csp.ts`) lets the browser reach no other site either.

Sending data on any other path, such as without a button press or to a site the person was not told about, is a major change. So is breaking a public link format, such as a share link. A new feature that sends data only when the person presses a button that says what it sends and where is a minor change.

The size of a feature or the time it took does not decide the number.
