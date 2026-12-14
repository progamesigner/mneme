# XIVAPI 技能資料

`packages/source-act/src/action-data.ts` 由 `scripts/gen-action-data.mjs` 產生，資料取自 [XIVAPI v2](https://v2.xivapi.com) 的 Action 表
（game data version a6763f1ad063eb10，schema exdschema@2:rev:e773c41a90aed788cf4c1c48469fa85618ef01fb，取得日期 2026-12-14）。

- 只收技能編號、是否在 GCD 上、基礎冷卻（Recast100ms）與充能次數（MaxCharges），不收名稱、圖示或說明文字。
- 這些數值來自《FINAL FANTASY XIV》的遊戲資料，著作權屬於 SQUARE ENIX；XIVAPI 只是提供資料的服務，沒有另外授權這些內容。
- 改用 XIVAPI 是使用者的決定，因為 cactbot 沒有 GCD 與冷卻資料。若要公開散布，請先確認是否符合 Square Enix 的素材使用規範。

## 遊戲圖示

`apps/web/public/icons/<圖示編號>.webp` 與 `apps/web/src/icon-data.ts` 由 `scripts/gen-icons.mjs` 產生：技能圖示依 Action 表的 Icon 欄位，
職業圖示是 062101–062143（62100 + 職業代碼，有外框的職業圖示），透過 XIVAPI v2 的 asset 端點轉成 40 px WebP（game data version a6763f1ad063eb10，取得日期 2026-12-15）。

- 圖示是《FINAL FANTASY XIV》的遊戲美術，著作權屬於 SQUARE ENIX。找過的來源都沒有開放授權：xivapi/classjob-icons（commit 766cb47）的 MIT
  只涵蓋 XIVAPI 的整理，美術本身仍是 Square Enix 的，而且只有職業、沒有技能圖示。FF Logs、xivanalysis 等工具同樣依賴 Square Enix 的非商業素材使用規範。
- Square Enix 的〈FINAL FANTASY XIV 素材使用授權〉允許非商業使用並要求附上版權標示，頁尾已附 `© SQUARE ENIX`。
  這份授權是否涵蓋從遊戲資料取出、隨離線網頁散布的圖示，以及國際、繁中、中國各區的規定，仍需在公開部署前確認（docs/product.md）。
- 頁面只把圖示當成文字旁的裝飾：圖示缺少或離線時沒有快取，文字照常顯示。
