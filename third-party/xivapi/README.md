# XIVAPI 技能資料

`packages/source-act/src/action-data.ts` 由 `scripts/gen-action-data.mjs` 產生，資料取自 [XIVAPI v2](https://v2.xivapi.com) 的 Action 表
（game data version a6763f1ad063eb10，schema exdschema@2:rev:e773c41a90aed788cf4c1c48469fa85618ef01fb，取得日期 2026-12-14）。

- 只收技能編號、是否在 GCD 上、基礎冷卻（Recast100ms）與充能次數（MaxCharges），不收名稱、圖示或說明文字。
- 這些數值來自《FINAL FANTASY XIV》的遊戲資料，著作權屬於 SQUARE ENIX；XIVAPI 只是提供資料的服務，沒有另外授權這些內容。
- 改用 XIVAPI 是使用者的決定，因為 cactbot 沒有 GCD 與冷卻資料。若要公開散布，請先確認是否符合 Square Enix 的素材使用規範。
