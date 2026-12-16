# 開發與部署

## 目錄

| 路徑                  | 內容                                                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/source-act` | 讀 ACT network log：切行、解碼成型別化事件、切場次，以及各項分析的追蹤器。入口是 `fast-summary.ts` 的 `summarizeLog`，一趟讀完整份紀錄 |
| `packages/combat`     | 和紀錄格式無關的統計：每場傷害彙總（`summarize`）、每秒序列                                                                            |
| `apps/web`            | Vue 3 網站。Web Worker 讀檔（`report.worker.ts`），`report.ts` 組報表，`jobs/` 是各職業的檢查，`locales/` 是四種語言                   |
| `scripts`             | 遊戲資料的產生腳本（XIVAPI、xivanalysis、datamining CSV），用法寫在各檔開頭                                                            |
| `third-party`         | 第三方授權與素材使用說明                                                                                                               |
| `private/`            | 被 git 忽略：真實紀錄、獨立的 Python 驗證腳本、合成紀錄產生器                                                                          |

依賴方向是 `apps/web` → `source-act` → `combat`。核心套件只用純 TypeScript，不碰 DOM、Vue、網路或系統時間。

## 本機開發

需要 Node 24、npm 11，在 repo 根目錄用 npm workspaces 和根目錄的 lockfile：

```sh
npm ci
npm run dev        # Vite 開發伺服器
npm run check      # Biome、三個工作區的型別檢查、全部測試、正式建置
npm run format     # 套用 Biome 格式
```

只測解碼器可以用 `npm test -w @review/source-act`。建置結果在 `apps/web/dist`。

技能名稱檔（`apps/web/public/names`）和各份遊戲資料表（`action-data.ts`、`cooldown-data.ts` 等）由 `scripts/` 產生，不要手改。資料來源與版本見 [support.md](support.md)。

## 修改時的規則

- 修錯誤先寫一個會失敗的測試。
- 分析改動要讓 `summarizeLog` 的一般模式（`decodeOnly`）和快速路徑給出相同結果；`test-log.ts` 在每個分析測試裡都會比對兩者。
- 不改分析的改動（介面、文字），三份真實紀錄的報表 JSON 雜湊要和改動前相同。
- 規則與資料來源的決定寫進 [architecture.md](architecture.md)，真實紀錄的比對結果寫進 [verification.md](verification.md)。

## 真實紀錄檢查

`private/` 只在主 checkout 裡，不會跟著 git 走。`python3 private/review/checks.py` 會平行跑全部比對（可加 `--quick`、`--worktree <path>`，或指定 report／analysis／jobs 群組）。
期望值腳本用 `python3 -I` 執行；對照的 `.mjs` 先用 esbuild 打包再用 node 跑。

## 瀏覽器檢查

合成紀錄產生器在 `private/browser/`，只有這些可以放進要給別人看的預覽，真實紀錄不能。介面改動要在 320 px 和桌面寬度、四種配色、鍵盤操作下看過。

## 部署

網站是 Cloudflare Workers 上的純靜態檔案，沒有 Worker 程式，也沒有執行期變數或 secret。
`wrangler.jsonc` 上傳 `apps/web/dist`，自訂網域 `mneme.0x148.com` 也設在那裡；正式版的 `workers.dev` 網址關閉，預覽網址保留。
`apps/web/public/_headers` 讓 `/assets/*` 快取一年，頁面和 `sw.js` 每次重新確認，所以新版上線後頁面會出現更新提示。

GitHub Actions（`.github/workflows/deploy.yaml`）每次 push 都跑 `npm run check`。push 到 `main` 部署正式版；其他分支上傳以分支命名的預覽版本，網址寫在該次執行的摘要裡。
workflow 需要 repository secrets `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`。

手動部署：

```sh
npm run build
npm run deploy     # 需要先 npx wrangler login
```

版本號在 `apps/web/package.json`，頁尾顯示 `v<版本>+<短 commit>`。發布時打 `v<版本>` tag。
