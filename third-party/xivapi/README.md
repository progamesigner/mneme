# XIVAPI 技能資料

`packages/source-act/src/action-data.ts` 由 `scripts/gen-action-data.mjs` 產生，資料取自 [XIVAPI v2](https://v2.xivapi.com) 的 Action 表
（7.3 版，game data version 994cabd497f33d52，schema exdschema@2:rev:04c6c0831280e8ece7442cbd10b13e6715f9cd24，取得日期 2026-12-16）。

- 只收技能編號、是否在 GCD 上、基礎冷卻（Recast100ms）與充能次數（MaxCharges），不收名稱、圖示或說明文字。
- `packages/source-act/src/trait-data.ts` 由 `scripts/gen-trait-data.mjs` 產生，取自 Trait 與 TraitTransient 表（同為 7.3 版 994cabd497f33d52，
  取得日期 2026-12-16）：只收技能編號、等級、冷卻與充能數字與特性編號；說明文字只在產生時讀，不放進專案。
- 這些數值來自《FINAL FANTASY XIV》的遊戲資料，著作權屬於 SQUARE ENIX；XIVAPI 只是提供資料的服務，沒有另外授權這些內容。
- 改用 XIVAPI 是使用者的決定，因為 cactbot 沒有 GCD 與冷卻資料。若要公開散布，請先確認是否符合 Square Enix 的素材使用規範。

## 遊戲圖示

`apps/web/src/icon-data.ts` 由 `scripts/gen-icons.mjs` 產生，只有技能編號對應的圖示編號（Action 表的 Icon 欄位）與 game data version
a6763f1ad063eb10（取得日期 2026-12-15）。職業圖示是 062101–062143（62100 + 職業代碼，有外框的職業圖示）。圖示本身不在專案裡：
頁面在瀏覽器直接連結 XIVAPI v2 的 asset 端點（固定同一個 version、WebP），看過的由 service worker 快取。

- 圖示是《FINAL FANTASY XIV》的遊戲美術，著作權屬於 SQUARE ENIX。找過的來源都沒有開放授權：xivapi/classjob-icons（commit 766cb47）的 MIT
  只涵蓋 XIVAPI 的整理，美術本身仍是 Square Enix 的，而且只有職業、沒有技能圖示。FF Logs、xivanalysis 等工具同樣依賴 Square Enix 的非商業素材使用規範。
- Square Enix 北美〈FINAL FANTASY XIV Materials Usage Policy〉（https://support.na.square-enix.com/rule.php?id=5382&la=1&tag=authc ，
  2026-12-03 生效，2026-12-15 查閱）：涵蓋官方網站的文字與圖片、遊戲內顯示的文字、遊戲內截圖與影片，以及音樂；給予可撤回的非商業使用許可，
  不得收取任何形式的費用或收入（影音平台分潤等例外），不得過度修改，Square Enix 要求移除時必須立即移除，使用時附上 `© SQUARE ENIX`。
  它沒有提到遊戲圖示、從客戶端取出的資料或工具類網站，也沒有說能否把圖檔原封不動打包散布。歐洲、日本帳號各有自己的政策；
  繁中版（宇峻奧汀代理）沒有找到另外公開的素材規範。
- XIVAPI v2 的〈Retrieving Assets〉（https://v2.xivapi.com/docs/guides/assets/ ）說 asset 回應就是轉好的檔案，等於可以直接連結（hotlinking），
  而且明說鼓勵這麼做，好處是跨版本保持最新、各站不必各自存檔；正式環境使用建議加入它的 Discord。文件沒有寫速率限制、使用條款或圖片授權。
- 決定（使用者授權由我判斷）：不打包圖檔，改用連結。理由：素材政策沒有明確允許散布從客戶端取出的圖檔，而 XIVAPI 明確鼓勵直接連結，
  專案因此不再複製、散布任何圖檔；圖示只是文字旁的裝飾，離線或 XIVAPI 停止服務時文字照常。代價：第一次看到某個圖示要連網，
  瀏覽器會向 XIVAPI 送出圖示路徑與使用者的 IP（不送 referrer，也不送紀錄內容），頁尾已說明。
  這不是法律意見；Square Enix 要求移除時，把 `GameIcon` 改成不顯示即可全部撤下。
- 頁面只把圖示當成文字旁的裝飾：圖示缺少或離線時沒有快取，文字照常顯示。

## 技能名稱

`apps/web/public/names/*.json` 由 `scripts/gen-name-data.mjs` 產生，只有技能編號與名稱。英文與日文取自 XIVAPI v2 的 Action 表
（game data version a6763f1ad063eb10，取得日期 2026-12-15）；繁中與簡中取自 thewakingsands/ffxiv-datamining-tc 與 ffxiv-datamining-cn 的 Action.csv
（ver 2026.11.05.0000.0000 與 ver 2026.11.25.0000.0000）。名稱是《FINAL FANTASY XIV》遊戲內的文字，著作權屬於 SQUARE ENIX，
兩個 datamining 專案也沒有另外授權。素材使用規範涵蓋「遊戲內顯示的文字」的非商業使用；Square Enix 要求移除時，刪掉這些檔案，頁面會改顯示紀錄裡的名稱。
