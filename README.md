# Mneme

讓 FFXIV 玩家在自己的瀏覽器打開 ACT 紀錄，從團隊表現找到值得回看的時間點，再查看個人操作建議。

目前是可執行的開發範例。使用合成的四人傷害資料，點「首秒」可看到排名改變，重新整理會保留時間範圍偏好。尚未提供 ACT 匯入、離線快取或正式部署。

## 本機開發

在包含本檔和 package-lock.json 的工作樹執行。已用 Node 24、npm 11 驗證。

```sh
npm ci
npm run dev
```

執行 `npm run check` 會依序檢查 Biome、TypeScript、各工作區測試和正式建置。執行 `npm run format` 可套用格式。網站輸出在 `apps/web/dist`。

- [接手入口與下一項工作](AGENTS.md)
- [使用流程、版本與驗收](docs/product.md)
- [資料流、技術選型與測試](docs/architecture.md)
