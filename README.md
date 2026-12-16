# Mneme

讓 FFXIV 玩家在自己的瀏覽器打開 ACT 紀錄，從團隊表現找到值得回看的時間點，再查看個人操作建議。

紀錄只在瀏覽器內讀取，不會上傳。第一次開啟後可離線使用。介面有繁中、簡中、英文與日文（簡中、英文、日文是待審的譯文），技能名稱跟著語言切換。目前只驗證過繁中伺服器 7.3、ACT 外掛 3.0.3.7 的紀錄（見 [docs/support.md](docs/support.md)）。

## 本機開發

在包含本檔和 package-lock.json 的工作樹執行。已用 Node 24、npm 11 驗證。

```sh
npm ci
npm run dev
```

技能名稱檔（`apps/web/public/names`）由 `scripts/gen-name-data.mjs` 產生，用法寫在檔案開頭。

執行 `npm run check` 會依序檢查 Biome、TypeScript、各工作區測試和正式建置。執行 `npm run format` 可套用格式。網站輸出在 `apps/web/dist`。

## 部署

網站跑在 Cloudflare Workers 上，只提供靜態檔案，沒有 Worker 程式。`wrangler.jsonc` 上傳 `apps/web/dist`；`apps/web/public/_headers` 讓 `/assets/*` 快取一年，頁面和 `sw.js` 每次重新確認，新版部署後頁面才會出現更新提示。

```sh
npm run build
npm run deploy         # 上傳 apps/web/dist（需要先 npx wrangler login）
```

GitHub Actions 用 `.github/workflows/deploy.yaml` 部署：每次 push 都會跑 `npm run check`，push 到 `main` 部署正式版，其他分支上傳以分支命名的預覽版本，網址寫在該次執行的摘要裡。workflow 需要 repository secrets `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID`；網站本身不需要任何執行期變數或 secret。自訂網域 `mneme.0x148.com` 由 `wrangler.jsonc` 的 routes 設定；正式版的 `workers.dev` 網址關閉，預覽網址保留。

- [接手入口與下一項工作](AGENTS.md)
- [使用流程、版本與驗收](docs/product.md)
- [資料流、技術選型與測試](docs/architecture.md)

## 授權

本專案的 [MIT 授權](LICENSE) 只適用於 Mneme 的原創程式碼。第三方內容沿用各自的授權。

- cactbot 採用 [Apache-2.0](third-party/cactbot/LICENSE)。[職業縮寫表](packages/source-act/src/job-abbreviations.ts)和[團隊增益表](packages/source-act/src/party-buffs.ts)的檔頭保留了著作權聲明，並列出來源和 Mneme 做的修改。
- xivanalysis 採用 [MIT 授權](third-party/xivanalysis/LICENSE)。

《FINAL FANTASY XIV》的遊戲資料與素材（包括技能名稱、圖示、冷卻時間和充能次數）不在本專案的 MIT 授權範圍內。詳見[資料來源與素材使用規範](third-party/xivapi/README.md)。

© SQUARE ENIX
