# Mneme

[English](README.md) · 繁體中文 · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Mneme 是《FINAL FANTASY XIV》的戰鬥復盤工具。在瀏覽器裡打開 ACT 紀錄，就能看到團隊發生了什麼、自己可以改什麼，每個答案都能跳回戰鬥中的那一刻。

網站：https://mneme.0x148.com

## 為什麼這樣設計

打完一場，玩家想知道三件事：為什麼滅團、自己能怎麼打得更好、該回去看戰鬥的哪一段。下面四個事實決定了 Mneme 的做法。

1. 戰鬥紀錄是私人的，而且很大。一晚的團本就有幾百 MB。所以 Mneme 在你的瀏覽器裡、用背景 worker 一段一段讀檔，不上傳、不用帳號、沒有伺服器。第一次開過之後，斷網也能用。
2. 算錯的數字比沒有數字更糟。每一項分析都用另外寫的腳本在真實紀錄上逐筆比對過，兩邊要完全一致才算數。估計值會標成估計，紀錄裡沒有的資料會說明缺了什麼。
3. 遊戲資料隨版本和地區改變。冷卻時間、職業量譜、增益 id 在不同版本都可能不同。每份資料表都記下來源版本；只有地區、遊戲版本和 ACT 外掛版本都用真實紀錄驗證過，頁面才會標「已驗證」。
4. 建議要能查證。每一項發現都寫出發生時間、判斷依據和確定程度，並連回時間軸上的那一刻。Mneme 不給總分、不追究責任，也不宣稱拿不出依據的傷害提升。

## 可以看到什麼

- 檔案與場次：可以一次開多份紀錄。依副本和進場分組，列出通關或滅團、滅團時 Boss 剩下的 HP，以及目前最好的一次。
- 單場總覽：DPS（含扣除團隊增益的 aDPS、nDPS、rDPS）、承傷、治療與溢補、死亡、全團傷害與減傷，以及戰鬥中的主要事件。
- 時間軸：團隊或個人的每秒傷害、Boss HP、敵方詠唱、增益時段、死亡與復活、無法選取的時段。拖曳框選一段時間就能重算區間統計。
- 死前回放：死亡前受到的傷害與治療、每一擊前的 HP，以及當時身上的狀態。
- 個人分析：GCD 運轉率、冷卻延遲、插入能力技、爆發對齊、防禦技能、職業量譜，以及 21 個戰鬥職業各自的檢查（依據 xivanalysis 的規則）。
- 多場趨勢：同一個 Boss 跨場次、跨檔案比較。

介面有繁體中文、簡體中文、英文和日文（繁中以外都是審過的草稿），配色有淺色、深色和兩種復古風格。玩家預設以編號顯示，切換一下就能看角色名稱。

## 怎麼用

1. 找到 ACT 的 network 紀錄。FFXIV 外掛會寫成 `Network_*.log`，預設在 `%APPDATA%\Advanced Combat Tracker\FFXIVLogs`。
2. 打開 https://mneme.0x148.com，把一份或多份檔案拖到頁面上。
3. 替每份檔案選地區和遊戲版本。紀錄裡沒有遊戲版本，頁面要靠它判斷結果是否已驗證。
4. 選副本，再選其中一場。點成員就能看個人分析。

## 目前進度

1.0 到 1.6 已發布。1.6 讓返回鍵留在網站裡；跳到時間軸時會標出位置，也能回到原處；選取時間區間時會標出名次的變化。之後的版本還沒排定（[規劃](docs/product.md)）。

目前只驗證過一個組合：繁中伺服器、遊戲版本 7.3、ACT FFXIV 外掛 3.0.3.7。其他地區和版本的紀錄也能開、也會分析，但頁面會標示「未驗證」。GNB、AST、NIN、BRD、DNC、VPR、SMN 這七個職業在樣本紀錄裡沒有 100 級玩家，職業檢查只用合成紀錄測過。完整的限制見 [docs/support.md](docs/support.md)。

## 運作方式

```
檔案 → 位元組切塊 → 行 → 型別化事件 → 戰鬥場次 → 各項分析 → 報表 → 頁面
```

- `packages/source-act` 把 ACT network log 的每一行解成型別化事件，切出戰鬥場次，並在一趟讀檔裡跑完所有分析（`summarizeLog`）。
- `packages/combat` 放和紀錄格式無關的統計。
- `apps/web` 是 Vue 3 網站。Web Worker 讀檔並組出報表，頁面只負責呈現。

核心套件是純 TypeScript，不碰 DOM、網路或系統時間，所以每一層都能單獨測試。

## 開發

需要 Node 24 和 npm 11。

```sh
npm ci
npm run dev      # 本機開發伺服器
npm run check    # lint、型別檢查、測試和正式建置
```

| 文件                                         | 要找什麼就讀它                                       |
| -------------------------------------------- | ---------------------------------------------------- |
| [docs/product.md](docs/product.md)           | 產品範圍、使用流程、發布順序，以及每一版的驗收條件   |
| [docs/architecture.md](docs/architecture.md) | 資料流、介面契約，以及每條規則和資料來源的決定與理由 |
| [docs/support.md](docs/support.md)           | 已驗證的組合、已知限制、如何驗證新的地區或版本       |
| [docs/verification.md](docs/verification.md) | 各項分析在真實紀錄上的比對結果                       |
| [docs/development.md](docs/development.md)   | 目錄結構、指令、檢查與部署                           |
| [AGENTS.md](AGENTS.md)                       | 給在這個 repo 工作的 coding agent 的規則             |

## 授權

Mneme 自己的程式碼採用 [MIT 授權](LICENSE)。第三方內容沿用各自的授權：

- cactbot，[Apache-2.0](third-party/cactbot/LICENSE)：[職業縮寫表](packages/source-act/src/job-abbreviations.ts)和[團隊增益表](packages/source-act/src/party-buffs.ts)。檔頭保留著作權聲明、來源和 Mneme 做的修改。
- xivanalysis，[MIT](third-party/xivanalysis/LICENSE)：冷卻、量譜和職業規則的資料。

《FINAL FANTASY XIV》的遊戲資料與素材（包括技能名稱、圖示、冷卻時間和充能次數）不在 MIT 授權範圍內。詳見[資料來源與素材使用規範](third-party/xivapi/README.md)。

© SQUARE ENIX
