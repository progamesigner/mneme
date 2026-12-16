# 架構決策

以下為目標架構與各切片的決策。已發布的範圍見 [product.md](product.md) 的發布順序，真實紀錄的驗證結果見 [verification.md](verification.md)。採 npm workspaces、Vue 3、Vite、嚴格 TypeScript、Biome lint 與 format。Biome 的 Vue 全檔支援屬實驗功能，另以 vue-tsc 檢查模板型別。按功能引入相依套件，增加編譯邊界時再加 TypeScript project references。

## 資料與依賴

檔案讀取 → 來源解析 → 標準事件 → 場次與狀態重建 → 統計及規則 → 報表查詢 → Vue。外層組裝依賴。各層以輸入輸出契約隔離，可先用同一套件中的模組實作。

| 責任     | 契約及獨立驗證                                                                                                                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 讀取     | File 與 Web Streams 提供位元組和取消。檔案位置與格式分開。用任意切塊的記憶體資料測試。                                                                                                                                                     |
| 來源轉換 | ACT 格式留在 adapter。保留事件來源、可用欄位、時間、順序、來源及目標 ID。區分一次技能與多次命中。用相同事件契約測不同來源，不依賴 FF Logs 或 XIVAnalysis。                                                                                 |
| 遊戲資料 | 分開地區、遊戲 patch/build、紀錄格式、資料版、規則版與介面語言。按技能 ID 配合版本快照查詢。未知版本只顯示有依據的結果，舊版回歸測試不可被新版影響。                                                                                       |
| 重建     | 保留開戰前狀態、召喚物歸屬、死亡、狀態區間與不可攻擊期間。狀態不確定時保留原因。以合成事件測同時刻、轉場和殘缺紀錄。                                                                                                                       |
| 統計     | 目前 summarize 只接受已歸屬的傷害，`summarizeWindows` 逐場呼叫它，場次視窗使用毫秒閉區間 [start,end+500 ms]，其他範圍用半開區間；全員採相同秒數（end−start）。需先重建完整狀態再裁切區間。分段傷害可加總，DPS 依時間加權，最後才四捨五入。 |
| 建議     | 規則只讀事件與狀態。輸出規則 ID、角色、嚴重性、確定程度、時間範圍、技能、證據事件、訊息鍵與參數。以正例、反例、資訊不足各自驗證。                                                                                                          |
| 應用     | 排程、進度、取消和查詢使用注入的讀取器與儲存介面。測試時用記憶體替身模擬慢回應、亂序、重試及局部失敗。                                                                                                                                     |
| 呈現     | 時間座標與可見範圍為純函式。分別驗證縮放往返、命中測試、Vue 區塊更新及整頁互動。                                                                                                                                                           |

## 現行模組結構（1.0）

- `packages/source-act`：`lines.ts`／`envelope.ts`（切行與紀錄）→ `events.ts`（型別化事件）→ `encounters.ts`（場次狀態機）→ 各分析的追蹤器
  （`castTracker`、`healingTracker`、`deathTracker`、`progressTracker`、`castBarTracker`、`targetableTracker`、`nameTracker`、`reviveTracker`、
  `outcomeTracker`、`uptimeTracker`，加上 `summarizeJobInputs` 與 combat 的 `seriesTracker`）。`fast-summary.ts` 的 `summarizeLog` 是唯一的分析入口：
  一趟讀完，事件交給每個追蹤器。共用小工具：`actors.ts`（ID 前綴、玩家判斷、寵物算給主人）、`windowed.ts`（關閉場次的時間範圍、[start, end+500] 判斷、每場清單）。
- `summarizeLog` 每個場次在關閉時輸出一個 `{ type: "window", result, uptime?, healing?, series?, progress?, casts?, bars?, targetable?, revives? }`；
  死亡、通關判定、角色名稱與診斷照讀到的順序串流輸出（死亡可能在場次結束後才到，判定最多等 10 秒）。`decodeOnly` 讓每一行都走一般解碼器，
  測試（`test-log.ts`）每次都比對兩種方式的輸出相同；`fast-summary.test.ts` 另把 300 份隨機紀錄的輸出固定成 vitest snapshot 摘要。
- 以下各節沿用切片當時的函式名稱（例如 `playerCasts`、`statusUptime`）描述規則；1.0 起這些只給測試用的 generator 已移除，規則由同名檔案的追蹤器實作，
  「等於 X(decodeActEvents(...))」的比對改為 `summarizeLog` 與 `decodeOnly` 的比對，private 檢查的「一般模式」也改用 `decodeOnly`。
  `summarizeWithJobs` 與 `attributeActionEffects` 仍保留，職業與隊伍測試從型別化事件餵入。
- `apps/web`：`report.ts`（報表型別、`buildReport` 與依檔案、依副本分組；只依賴兩個套件）、`timeline.ts`（時間軸、區間統計、游標、階段與主要事件）、`gcd.ts`（GCD 長度、空轉、插入能力技）、`cooldowns.ts`（區段運算、
  倒地區段、冷卻與防禦技能）、`statuses.ts`（個人狀態與減傷名稱）、`personal.ts`（建議，以及 `personalAnalysis(場次, 玩家)`：
  以 `WeakMap` 依不可變的場次物件快取，個人頁與時間軸共用同一份結果，量譜只在被讀取時才模擬）。
  1.3 加上：`team.ts`（GCD 運轉率、團隊重點、成員排序、歷次 DPS、爆發對齊與傷害來源）、`trends.ts` 的 `listFights`、`roles.ts`、`format.ts`（`useFormat`）、
  `settings.ts`（角色名稱開關）、`members.ts`（固定的成員編號）、`trends.ts` 的 `onlyFile`、`burst.ts` 的 `burstRows`、`timeline.ts` 的 `axisTicks`，
  以及畫面：`TopBar`、`HomeView`、`SessionView`、`PullView`、`DamageTimeline`，`pull/`（單次嘗試的各區塊，以 provide/inject 共用場次與動作），
  `ui/`（共用元件，見「介面結構」）。

## 第一個 ACT 輸入切片

`packages/source-act` 的 `decodeActStream(chunks: Iterable<Uint8Array>)` 是同步 generator，
按輸入順序逐筆產生凍結的 `{ type: "record" | "diagnostic" }` 項目，不保留已輸出的內容。
`decodeAct` 建在它之上，回傳凍結的 `{ records, diagnostics }`，會把全部紀錄留在記憶體；
非同步檔案讀取、大小限制尚未實作（Worker 與取消在網頁端，見「瀏覽器報表」）。此 adapter 使用標準 Encoding API，
不依賴 Vue、檔案系統或統計套件。

效能做法：用原生 `indexOf` 找換行；沒有篩選時，一次解碼整段完整的行，遇到無效 UTF-8 才退回逐行解碼，因此每一行仍各自產生診斷。
時間戳只在日期部分（前 10 字元）改變時才跑完整的 zod 檢查，其餘部分用等價的 regex。
第二個參數 `kinds` 是選用的類型篩選：只解碼「第一個 `|` 之前的位元組（略過開頭 BOM）」等於其中一種類型的行。
其他行不輸出紀錄或任何診斷，連無效 UTF-8 也不報，但仍計入行號與位元組位置。`decodeActEvents` 也接受同一個參數。
`summaryKinds`（`01`、`03`、`21`、`22`、`260`）是 `summarizeWithJobs` 會讀的類型；合成測試確認篩選前後的彙總相同，
三份真實紀錄在 64 KiB 與 4097 B 下也比對過 `buildReport` 與未篩選管線的結果，0 筆不一致。

`summarizeLog(chunks)`（fast-summary.ts）是網頁報表唯一的分析入口，它的職業彙總與 `summarizeWithJobs(attributeActionEffects(decodeActEvents(chunks, summaryKinds)))` 相同。
它跨過來源與標準事件的分層：`21`／`22`、`24`、`26`／`30` 行直接從位元組讀出需要的欄位，不建立欄位陣列和事件物件。
解碼器會做的檢查它都做：53 個欄位、十六進位與計數欄位、目標序號規則、整行 UTF-8（和 fatal 模式的 TextDecoder 一致）、時間戳。
時間戳的日期必須等於先前由解碼器驗證過的日期；時間部分用和 zod 等價的規則檢查。任何一項不符就交給一般解碼器處理，
其他類型（`01`、`03`、`11`、`20`、`25`、`33`、`34`、`260`）一律走一般解碼器，兩邊共用同一個場次狀態機（`encounterScanner`）與各追蹤器。
跨日後的第一行因為日期還沒驗證過，也走一般解碼器。場次外的 `21`／`22` 行只在目標是玩家時讀（死前回放）；目標不是玩家的 `24`、`26`／`30` 行讀到目標欄就停。合成測試用 300 份隨機紀錄（含錯誤欄位、無效 UTF-8、跨日、各種時區與分隔錯誤）和隨機切塊比對兩條路徑；
刻意改壞擁有者、結果類型或時間分隔檢查，測試都會失敗。三份真實紀錄在 64 KiB 與 4097 B 下逐項深度比對，0 筆不一致；
一般管線另外與獨立的 Python 預期檔比對（串流、職業、彙總），也都是 0 筆不一致。

格式依據為 [cactbot 的 ACT network log 說明](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#network-log-lines)：
以 `|` 分隔，首欄是十進位類型，第 2 欄是含時區的時間戳。這個切片只驗證共通欄位，
不驗證各類型的欄位數量、內容或尾端 checksum，也不接受以冒號分隔的 parsed log。
這一層辨識的類型見 `lines.ts` 的 `knownKinds`，欄位在這一層皆原樣保留。
其他十進位類型也保留，但附上 `unknown-record-type`，表示 adapter 尚未辨識該類型。
這不代表已能解讀戰鬥事件或支援任何地區、遊戲版本。

- 每筆紀錄包含從 1 起算的 `lineNumber`、從 0 起算的原始 `byteOffset`、`kind`、
  `timestamp` 及 `fields`。行號與位元組位置包含無效行；陣列維持輸入順序，不按時間排序。
- 時間戳由 Zod 的 ISO datetime 驗證器檢查，必須有 `Z` 或 `±HH:MM`。
  保留原字串的時區偏移與小數精度，不經 `Date` 轉換，也不推斷地區。
- 先按 LF 分行，再用嚴格 UTF-8 解碼完整行，因此 UTF-8 字元與 CRLF 可跨任意讀取邊界。
  僅移除 LF 前的 CR；結尾無換行仍解析。只移除檔案開頭的 UTF-8 BOM，位置計算仍包含 BOM。
  空檔案與最後一個 LF 不產生額外空行；實際空行則是無效紀錄。
- 無效行依序回報 `invalid-utf8`、`invalid-record` 或 `invalid-timestamp` 中第一個錯誤，
  略過該行後繼續。每個 diagnostic 只有錯誤碼與行位置，不複製私人內容。
  未知類型的有效行同時出現在紀錄與 diagnostics 中。

測試只使用合成資料，涵蓋每個單一位元組切點、每種固定區塊大小、重用讀取 buffer、
無效輸入後恢復與不可變結果。三份實際 ACT 3.0.3.7 紀錄（共 483 萬行）已與獨立逐行腳本逐筆比對，行號、位置、類型、時間戳及欄位內容皆一致，型別化的 `01` 與 `260` 另以獨立 Python 腳本逐筆比對（見 verification.md），`21`／`22` 的傷害事件另見下節；`summarize` 已在「場次彙總」一節接上 ACT 資料，Vue 頁面的讀取方式見「瀏覽器報表」一節。

### 型別化解碼

`decodeActEvents` 接在 `decodeActStream` 之後，型別化 `01`、`03`、`11`、`20`、`21`／`22`、`24`、`25`、`26`／`30`、`33`、`34` 與 `260`（各類型見後面各節），其他類型以 `{ type: "raw", record }` 原樣輸出。本節是最早的 `01`／`260`。
欄位依 cactbot LogGuide 的 [Line 01](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line01) 與
[Line 260](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line260)：
`01` 為 `id`（十六進位）、`name`；`260` 為 `inACTCombat`、`inGameCombat`、`isACTChanged`、`isGameChanged`，皆為 `0` 或 `1`。
兩者之後各有一個不透明的 `checksum` 欄位，原樣保留，不驗證。該文件描述的是目前版本，
未逐版對照 ACT 3.0.3.7；三份 3.0.3.7 紀錄的欄位數與值域與文件一致，這是實測而非文件保證。

- 欄位數必須剛好是 3（`01`）或 5（`260`），`id` 必須是 1–8 位十六進位，旗標必須是 `0` 或 `1`。
  不符時不猜測，輸出 `raw` 事件並附 `invalid-fields` diagnostic，不複製欄位內容。
- `260` 現在屬於已辨識類型，不再產生 `unknown-record-type`。
- 型別化事件帶有 `lineNumber`、`byteOffset` 與原時間戳字串。

### 戰鬥場次視窗

`windowEncounters(items: Iterable<ActEventItem>)` 接在 `decodeActEvents` 之後，是同步 generator，逐筆讀入、逐筆輸出，
只保留目前的區域與一個開啟中的視窗。它暫放在 `packages/source-act`，因為輸入仍是 ACT 專屬的型別化事件；
出現第二種來源或標準事件契約時，再移到「場次與狀態重建」層。輸出為凍結的 `{ type: "encounter" }` 或 `{ type: "diagnostic" }`，
上游 diagnostic 原樣轉出。視窗在結束時才輸出，因此順序依結束行排列。

- 視窗以 `260` 的 `inGameCombat` 為準，不看 `inACTCombat`。`inGameCombat` 為 1 且沒有開啟中的視窗時開啟，為 0 時以 `combat-ended` 結束。
- 開啟中遇到 `01` 即以 `zone-changed` 結束，結束點是該 `01` 行；視窗保留開啟時的區域，新區域從該行起生效。
  換區後遊戲旗標若仍為 1，不推測戰鬥延續，要等下一個 `260`。
- 輸入結束時仍開啟，輸出 `end` 為 `undefined`、`endReason` 為 `unterminated` 的視窗，並附 `unterminated-encounter`（位置為開始行）。
- 開啟時尚未見過 `01`，視窗的 `zone` 為 `undefined`，並附 `unknown-zone`。區域 ID 的意義不在此層解讀。
- `gameChanged` 表示這行是否改變了 `inGameCombat`。`260` 也會因 ACT 旗標改變而出現，故值不變且 `gameChanged` 為 0 的重複行是常態，靜默忽略。
  值不變卻 `gameChanged` 為 1，開始時回報 `duplicate-combat-start`、結束時回報 `combat-end-without-start`，狀態不變。
  值有變但 `gameChanged` 為 0，仍照值開啟或結束，並附 `unflagged-combat-change`。
- 無效的 `01`／`260` 在上游已成為 `raw` 並附 `invalid-fields`，本層不處理它們，視窗不因此改變。
- 位置只含行號、位元組位置與時間戳字串，不轉為 `Date`，也不計算時長。

三份 3.0.3.7 紀錄（61／12／9 場）已與獨立 Python 腳本逐筆比對（見 verification.md）。這些紀錄沒有換區中斷或未結束的場次，
這兩種行為只由合成測試涵蓋。

### 技能效果（21／22）

`decodeActEvents` 也解 `21`（NetworkAbility）與 `22`（NetworkAOEAbility），輸出 `action-effect` 事件，`aoe` 表示來自 `22`。
欄位依 cactbot LogGuide 的 [Line 21](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line21)
及其「Action Effects」「Effect Types」「Ability Damage」三節，22 與 21 同一版面。該文件描述目前版本，未逐版對照 ACT 3.0.3.7；
三份 3.0.3.7 紀錄的欄位版面與文件一致，這是實測而非文件保證。

- 版面（去掉類型與時間戳後共 53 欄）：來源 ID、名稱、技能 ID、技能名稱、目標 ID、目標名稱，接著 8 組 flags／value，
  序號（第 42 欄）、`targetIndex`（43）、`targetCount`（44）、擁有者 ID（45），最後是不透明的 checksum。其餘欄位（HP、座標、動畫鎖等）本層不讀。
  LogGuide 的欄位表漏了 target heading 一列，欄位以同文件的 regex 為準：去掉類型與時間戳後，序號是第 42 欄、擁有者是第 45 欄，三份紀錄實測一致。
- 欄位數必須剛好 53，三個 ID 與 16 個 flags／value 必須是 1–8 位十六進位，擁有者欄必須是空字串或 1–8 位十六進位，`targetIndex`、`targetCount` 必須是十進位整數
  且 `targetIndex < targetCount`。不符時輸出 `raw` 並附 `invalid-fields`，不複製欄位內容。
  例外：無目標行（目標 ID `E0000000`、無效果）在三份紀錄中是 `targetIndex` 0、`targetCount` 0，與文件範例的 1 不同；
  只接受 0／0 這一組，其餘不符仍為無效。這是實測，不是文件。
- 8 組 flags／value 中兩者皆為 0 的略過，其餘依序保留原字串（`flags`、`value`）。文件說明不可依賴效果的位置，所以不假設第一組是傷害。
- flags 最右一個位元組為 `03`、`05`、`06` 時是傷害效果（`outcome` 為 `damage`、`blocked`、`parried`），其餘類型一律是 `other`，
  只帶原字串，不解讀治療、狀態或 MP。傷害效果的 `critical`、`directHit` 取 flags 第二個位元組的 `0x20`、`0x40`；該位元組的其他位元不解讀，原字串仍保留。
- 傷害值：`value` 補齊成 8 位十六進位，前兩個位元組為傷害；若 `0x4000` 遮罩成立，位元組 ABCD 取 D A B 三位元組。
  `0x0100` 遮罩（文件稱 hallowed，無傷害）時 `damage` 為 `undefined`，不當成 0。最左位元組的加成百分比不解讀，
  `0x03` 以外的傷害類型是否適用同一公式，文件沒有逐項說明，這裡沿用同一公式（該類型在三份紀錄皆未出現 `0x0100` 遮罩）。
- 文件的傷害值是遊戲內顯示值的編碼，這一層不核對遊戲內數字；驗證只證明解碼符合文件規則。

### 傷害歸入場次

`attributeActionEffects(items)` 與 `windowEncounters` 共用同一個狀態機（`scanEncounters`），同步 generator、逐筆處理。
每筆 `action-effect` 立即輸出 `{ type: "action-effect", event, window }`，`window` 是輸入當下開啟中視窗的開始標記（以 `lineNumber` 識別），
不在任何視窗內則為 `undefined`；視窗與 diagnostic 照舊在結束時輸出，內容與 `windowEncounters` 相同。
視窗外的傷害不丟棄，也不歸入前後任一場。`21`／`22` 行不會是 `260` 或 `01` 行，所以視窗邊界上沒有歸屬歧義。
來源與目標仍是遊戲物件 ID；不做玩家、寵物或召喚物歸屬，也不寫入 `packages/combat`。

### 玩家與寵物歸屬

`playerDamage(items)` 接在 `attributeActionEffects` 之後，同步 generator，逐筆處理，每個傷害效果輸出一列凍結的
`{ player, viaOwner, targetId, outcome, amount, lineNumber, timestamp, window }`。ID 一律補成 8 位大寫十六進位。
`ActionEffect.ownerId` 讀自第 45 欄，空字串或全 0 時為 `undefined`。

- 玩家：ID 第一個位元組為 `10`。依據是 LogGuide「Object ID」（玩家 `10`，敵人與寵物 `40`，無目標為 `E0000000`），
  該文件對應 FF14 7.55、plugin 3.0.2.7，未對照 3.0.3.7 原始碼（找不到可讀的原始碼）。
  三份 3.0.3.7 紀錄實測：03 的 `10` 開頭共 5313 筆全有職業，`40` 開頭共 6017 筆職業皆為 00。
- 寵物與召喚物：來源不是玩家、且 21／22 的擁有者是玩家 ID 時，傷害記給擁有者並標 `viaOwner`。
  這與 ACT 的「Combine Pets with Owner」預設一致（ravahn/FFXIV_ACT_Plugin issue #146），FFLogs 資料模型也有 `pet_owner`。
  只用 21／22 的擁有者欄、不用 03：兩者在 2058 筆有擁有者的行上完全一致，沒有一個來源有兩個擁有者，也沒有擁有者鏈。
  擁有者不是玩家 ID 時不歸屬。
- 友方互傷：目標是玩家 ID 就不算輸出（含自傷與寵物打玩家）。其他目標一律當敵方；`40` 開頭的目標是否可能是友方 NPC，
  文件沒說，三份紀錄也沒有可驗證的案例，這一點未驗證。
- 只計有傷害值的 `damage`／`blocked`／`parried` 效果；`other` 與 hallowed 無數字的效果不產生列。窗外的傷害照樣輸出，`window` 為 `undefined`，由後續步驟決定。
- 沒有技能資料的視窗（1207 紀錄中 50 個視窗落在 21／22 行數為 0 的區域，ACT 旗標也是 0）不是切分錯誤，這層不處理；彙總時標為「沒有技能資料」。

### 時間戳轉毫秒與場次彙總

`timestampMs(timestamp)`（`packages/source-act/src/time.ts`）把 ACT 的 ISO 時間戳轉成 epoch 毫秒整數，決定如下：

- 只接受 `YYYY-MM-DDTHH:MM:SS[.fraction]` 加 `Z` 或 `±HH:MM`，與 envelope 的 Zod 驗證相同的集合（含 `0001` 年與 `±23:59`）；其他輸入回傳 `undefined`，不猜測。
- 偏移按瞬間換算（`+08:00` 的牆上時間減 8 小時），因此跨日、跨偏移的紀錄落在同一條時間軸上。不用 `Date`、本機時區或系統時間：日期以 proleptic Gregorian 的整數公式換算，避免 `Date.UTC` 對 0–99 年的特例。
- 小數秒取前三位**截斷**，不四捨五入。ACT 給 7 位（100 ns），超過毫秒的部分丟棄。選截斷是因為四捨五入會讓 `.9996` 變成下一秒，改變落在 `[start,end]` 的歸屬；代價是最多 1 ms 的偏低，同一規則套用在開始、結束與每筆傷害，差值不變。
- 毫秒精度與 ACT 紀錄的實際時鐘精度無關；跨檔比較需要另外確認各檔偏移相同或可信。

`combatInput(items)`（`packages/source-act/src/combat-input.ts`）接在 `attributeActionEffects` 之後，逐筆把 `playerDamage` 與視窗轉成 `packages/combat` 的 `WindowInput`：
傷害列為 `{ type: "damage", windowId, actor, timeMs, amount }`，`windowId` 是視窗開始行，`actor` 是玩家 ID 的數值（寵物已記在主人名下）；視窗列為 `{ type: "window", windowId, startMs, endMs }`。
不在視窗內的傷害不輸出（照舊不算）；時間戳無法轉換的傷害輸出 `invalid-timestamp` diagnostic 並略過，視窗端點無法轉換時以 `NaN` 交給 combat，結果為 `invalid`。
依賴方向是 `source-act` → `combat`：標準輸入契約由統計層擁有，來源 adapter 去符合它，`combat` 不認識 ACT。

`summarizeWindows(items)`（`packages/combat/src/index.ts`）是同步 generator。傷害列先到、視窗在結束時到，因此只暫存尚未收尾的視窗的列，視窗一到就呼叫既有的 `summarize(rows, startMs, endMs, true, END_GRACE_MS)` 並輸出凍結結果，不保留已完成的視窗。

- `summary`：該視窗有傷害列，全員共用 `(endMs−startMs)/1000` 秒為分母。
- `no-skill-data`：視窗存在但沒有任何傷害列。保留在結果中，不隱藏、也不當成 0 DPS。
- `invalid`：沒有可信的分母（`unterminated`、`end <= start`、時間戳無法轉換）或傷害列無效。
- 場次範圍是 `[startMs,endMs+500 ms]`（`END_GRACE_MS`，閉區間）：只看行號已歸入該視窗的列，時間戳早於開始的不計，晚於結束超過 500 ms 的不計。
  分母決定為 `endMs−startMs`，不加 1 ms：時間戳已截斷到毫秒，開始與結束各有 <1 ms 誤差，加 1 ms 並不更準，且 `end==start` 仍是 `invalid`（零長度不產生 DPS）。
  代價是結束之後 0–500 ms 的傷害進分子而不進分母；在三份紀錄中這使被收進的列最多占所屬視窗傷害的 0.84%。分母維持 `endMs−startMs`，因為偏早的是結束 260 的時間戳，不是傷害列。
- 相鄰場次首尾相接（前一場結束與下一場開始同一毫秒）不會重複計算：傷害列在 `combatInput` 就以行號歸屬於唯一一個視窗 ID，`summarizeWindows` 只在該視窗的列中篩選。
  `summarize(events, start, end)` 本身仍預設半開 `[start,end)`（相鄰範圍的邊界只算一次，有測試），閉區間由 `endInclusive` 明確開啟，只有 `summarizeWindows` 使用。
- 為什麼要容差：結束 260 的時間戳會被回溯。檢查每個結束 260 之前 300 行裡最晚的時間戳，三份紀錄依序有 11、12、9 個視窗出現比 260 更晚的行，最大差 465、452、486 ms。
  帶傷害的那部分是 17、0、1 列（行號在結束行之前 33–281 行，晚於結束 44–317 ms，全是玩家本人對同一隻敵人的單體技能，占所屬視窗傷害 0.08%–0.84%）。這些列的時間戳沒有問題。
  500 ms 蓋過觀察到的最大回溯 486 ms；沒有資料支持更大的值，且 1207 紀錄有兩場只隔 91 ms，不放寬。這是蓋住最大觀察值的保守值，不是從分布導出的（樣本只有 18 列、6 個視窗）。
- 行號在結束 260 之後的傷害列一律不收（由 `attributeActionEffects` 的視窗歸屬決定，不看時間戳）。三份紀錄中這類列在結束後 1000 ms 內為 0 列，沒有證據需要。
- 相鄰兩場只隔 91 ms 時也不會重複計算：容差只在該視窗自己的列中篩選，列從不會被兩個視窗同時持有（測試涵蓋）。若改成只看時間戳從全體列挑，91 ms 的間隔就會重複。
- 不要求目標必須是該場的敵人：18 列全是同視窗先前被打過的目標，加了條件在這三份紀錄中不改變結果。
- 傷害列的視窗 ID 沒有對應視窗列（輸入截斷）時不產生結果。
- 玩家 ID 轉成數值（最大 `0x10FFFFFF`，在安全整數內）；視窗內的玩家依傷害由大到小排序，同值依首次出現順序。

三份 3.0.3.7 紀錄與獨立 Python 腳本逐筆比對：每場的 `[start,end+500]` 毫秒範圍、每位玩家的傷害與 DPS、每場總量與 DPS，皆 0 mismatch（見 verification.md）。

### 隊伍成員（11）與零傷害玩家

`decodeActEvents` 把 11 行解成 `party-list`：`partyCount`、`ids`、`checksum`（[LogGuide Line 11](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line11)：
隊伍組成改變時送出，最多 24 個 ID）。欄位要 2–26 個，`partyCount` 是 1–2 位十進位，每個 ID 是 1–8 位十六進位，否則 `raw` 加 `invalid-fields`。
單人時是 `0` 且沒有 ID；團隊副本（1207 紀錄）的 `partyCount` 是 8，但列出全部 24 人，所以成員看 ID，不看 `partyCount`。

- 一場的成員是「開始行當下生效的名單」加上「場次內每一筆 11 的名單」（`partyTracker`，在 combat-input.ts）。中途離隊的人仍算這場的成員；場次內換的名單成為下一場開始時的名單。
  只取玩家 ID（`10` 開頭）。名單不含自己的情況（單人）不補：單人時自己一定有傷害才有意義。
- `combatInput` 在視窗列之前輸出 `{ type: "member", windowId, actor }`。`summarize` 讓沒有傷害的成員以 0 傷害、0 DPS 列在其他人之後，因此職業、編號與覆蓋率照常產生；
  總傷害與 DPS 不變。只有成員、沒有任何傷害列的場次仍是 `no-skill-data`，不顯示一群 0。
- 三份紀錄裡每一場的成員都有傷害：獨立的 Python 腳本（private/jobs-expect.py 加上自己的 11 解析與成員規則）在 64 KiB 與 4097 B 下逐列 0 筆不一致，零傷害列 0 筆，報表傷害部分的 JSON 雜湊不變。
  所以零傷害的路徑只有合成測試涵蓋（名單在場次中途變更、下一場沿用、每場重新開始、非玩家 ID、只有成員的場次）。

### 職業標記（03）

`decodeActEvents` 也解 `03`（AddCombatant），輸出 `add-combatant` 事件：`id`（原字串）、`name`、`jobId`（數字）、`ownerId`、`checksum`。
欄位依 cactbot LogGuide 的 [Line 03](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line03)：去掉類型與時間戳後共 20 欄，
依序為 id、name、job、level、ownerId、worldId、world、npcNameId、npcBaseId、HP/MP 四欄、兩個未知欄、座標與朝向四欄、checksum。其餘欄位本層不讀。
該文件描述目前版本，未逐版對照 3.0.3.7；三份紀錄的 03 行皆為 20 欄，這是實測而非文件保證。

- 欄位數必須剛好 20，`id` 是 1–8 位十六進位，`job` 是 1–2 位十六進位，`ownerId` 是空字串或 1–8 位十六進位。不符時輸出 `raw` 並附 `invalid-fields`。
  `ownerId` 為空字串或全 0 時是 `undefined`。03 現在屬於已辨識類型，不再產生 `unknown-record-type`。
- `attributeActionEffects` 也輸出 `{ type: "combatant", event }`，順序與輸入相同，其餘下游（`playerDamage`、`combatInput`）忽略它。
- `createJobTable()` 是玩家 ID → 職業的對照表：只收 ID 第一個位元組為 `10`（玩家規則見「玩家與寵物歸屬」）且 job 不為 0 的 03，同一 ID 後來的覆蓋先前的。
  非玩家（`40` 開頭的敵人與寵物）不進表，所以表的大小不超過出現過的玩家 ID 數。表以 ID 為鍵，不存名稱。
- `summarizeWithJobs(items)` 在 `summarizeWindows` 之上替每一列加 `job`：數字（職業代碼）或 `"unknown"`。結果在視窗收尾行被讀到的當下產出，
  因此用的是該行之前最後一筆 03，之後才出現的 03 不影響這一場。寵物的列已記在主人名下，所以帶主人的職業。
- 沒有可用 03 的玩家（沒出現過、或只有 job 0）標為 `"unknown"`，不當成 0、也不猜；`0` 在 03 中代表非玩家職業。真實三份紀錄中每位有傷害的玩家都有 03，這條路徑只由合成測試涵蓋。
- 職業代碼對應英文縮寫，來源是 cactbot `resources/util.ts` 的 `nameToJobEnum`（Apache-2.0，commit 36b206c78a6615bbedfaa9e0b74be24e0d2a9175，取得日期 2026-12-14），
  整理成靜態表 `packages/source-act/src/job-abbreviations.ts`（代碼 1–43；0 是 NONE，不收）。授權全文在 `third-party/cactbot/LICENSE`，該 commit 沒有 NOTICE 檔，檔頭註明來源、授權與改動。
  每個 `summarizeWithJobs` 的列多一個 `abbreviation`：有對應時是縮寫；沒有 03、或有 03 但代碼不在表中時是 `"unknown"`。
- 代碼不在表中時（例如較新的職業），該場結果前輸出 `{ type: "diagnostic", code: "unknown-job-code", windowId, jobId }`，同一場同一代碼只報一次；`job` 仍是原代碼數字。沒有 03 的玩家只顯示 `"unknown"`，不產生此診斷。
- 繁中名稱不在 repo 中。語言版（繁中顯示名稱）留到 1.1，需要另找可引用且可散布的來源；本表只有英文縮寫。
- 43 BST 只在 cactbot 表中，三份紀錄沒有出現，未獨立驗證；表整份跟隨 cactbot。
- 職業取視窗收尾時的最後一筆 03；若玩家在戰鬥中換職業（遊戲內不可能），標記仍是最後一筆。diagnostics 與 `combatInput` 相同（`invalid-timestamp`），在下一筆結果前輸出。

三份 3.0.3.7 紀錄與獨立 Python regex 腳本逐筆比對：每場每位有傷害的玩家，職業代碼與縮寫與 TS 輸出一致，0 mismatch，三份共出現 20 種職業代碼，全部對得到縮寫、0 筆 `unknown-job-code`（見 verification.md）。

### 狀態效果（26／30）

`decodeActEvents` 也解 `26`（NetworkBuff，獲得效果）與 `30`（NetworkBuffRemove，失去效果），分別輸出 `status-add` 與 `status-remove` 事件：
`effectId`（數字）、`effectName`、`duration`、`sourceId`、`sourceName`、`targetId`、`targetName`、`count`（數字）、`checksum`。
欄位依 cactbot LogGuide 的 [Line 26](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line-26-0x1a-networkbuff) 與
[Line 30](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line-30-0x1e-networkbuffremove)（commit 88fb0970cc0c89a02bfb5d39079e4daeb29c3534，2026-12-14 取得）：
去掉類型與時間戳後依序為 effectId、effect、duration（30 行的文件標為「?」）、sourceId、source、targetId、target、count、targetMaxHp、sourceMaxHp，加上 checksum 共 11 欄。
兩個最大 HP 欄位本層不讀。

- 欄位數必須剛好 11；effectId、sourceId、targetId、count 都是 1–8 位十六進位。不符時輸出 `raw` 並附 `invalid-fields`。26、30 現在屬於已辨識類型，不再產生 `unknown-record-type`。
- `duration` 是十進位秒數；欄位不是單純的十進位數字時為 `undefined`，整行仍有效（三份紀錄中有 2 行寫 `NaN`）。
- 名稱可以是空字串（文件與紀錄都有 source 空白的行），ID 保留原字串：紀錄中有 `0000`、`7FFBF0F` 這類不足 8 位的來源 ID，本層不補零也不判斷意義。
- LogGuide 提醒 count 不一定是真的層數，本層只照寫。文件的範例裡有一行 26 是 12 欄（多一個 ID），三份紀錄沒有這種行，目前會被當成 `invalid-fields`。
- 本層只解碼，不配對獲得與失去、不歸入場次、不算覆蓋率。文件說明提早刷新只會再來一行 26、不會先有 30，覆蓋時才有 30，死亡時會有 30；這些規則留給之後計算持續時間的那一層。
- `summaryKinds` 不含 26／30，所以網頁報表的結果與速度不受影響。

三份 3.0.3.7 紀錄與獨立的 Python 腳本（private/status-expect.py，自己切行與欄位，不共用程式碼）逐行比對：行號、位元組位置、類型、effectId、duration、
來源與目標 ID、count 全部一致。64 KiB 與 4097 B（只篩 26／30）以及不篩選的 64 KiB 都是 0 筆不一致，共 49660、46731、20295 行，0 筆 `invalid-fields`；
改壞預期檔的一個 count 會報 1 筆不一致。

### 狀態覆蓋率（每場每位玩家）

`statusUptime(items)`（status-uptime.ts）吃 `decodeActEvents` 的輸出，在每個場次結束時產出 `{ windowId, startMs, endMs, rows }`，
每列是一位玩家身上的一種效果：`target`（8 位大寫十六進位 ID）、`effectId`、`effectName`（這位玩家這個效果最後一筆 26 的名稱）、`uptimeMs`、`share`（`uptimeMs / (endMs - startMs)`）。
列依玩家 ID、再依效果 ID 排序。只算玩家（ID 第一個位元組 `10`）身上的效果；寵物與敵人身上的效果不算。

規則：

- 以（來源、玩家、效果）為一段的鍵，這是 LogGuide 建議的追蹤方式。26 開啟一段，到期時間是時間戳加上 duration 毫秒（四捨五入到整數毫秒）；duration 不可用時（例如 `NaN`）沒有到期時間。
- 同一鍵再來一筆 26：若還沒到期就是刷新，只更新到期時間；若已過到期時間，舊的一段在到期時間結束，再從這筆 26 開新的一段。LogGuide 說明提早刷新不會先有 30。
- 30 在 min(時間戳, 到期時間) 結束這一段；沒有對應開啟中段落的 30 略過。
- 理由：三份紀錄中 30 通常在預期到期時間附近（中位數早約 40 ms），但最晚的晚了 184 秒，各紀錄也有 153–286 段一直沒有 30。用到期時間封頂，避免沒收到 30 的效果一路算到結束。
- 一個場次計入「在場次內（開始行之後、結束行之前）結束的段」以及「結束行時仍開啟的段」（以到期時間為終點），剪到 [startMs, endMs]，
  同一位玩家同一效果的多個來源合併成聯集再加總。場次開始前就結束的段不算；開始前就開啟、場次中仍在的段從 startMs 起算。
- 沒有結束的場次，或結束時間不晚於開始時間的場次，不產出。
- `statusUptime(items, groups)` 可另給「效果 ID → 群組名」的對照，每場再多出 `groups` 列 `{ target, group, uptimeMs, share }`：同一位玩家、同一群組所有效果、所有來源剪好的區段取聯集。
  報表傳入團隊增益清單，讓鼓勵的 511 與 4D7 算成一個「鼓勵」；聯集而不是相加，所以同時有兩個 ID 時不會超過 100%。
- 本層不挑效果：食物、姿態、團隊增益都在列內。要顯示哪些留給報表層決定。
- 每列另有 `spans`：同一位玩家同一效果剪好的區段聯集，依時間排序，相接的區段合併；`uptimeMs` 等於這些區段的長度總和。

三份紀錄與獨立的 Python 腳本（private/status-uptime-expect.py，自己切行、判斷場次、解析時間與套用上面的規則，不共用程式碼）逐列比對，
64 KiB 與 4097 B 都是 0 筆不一致：61、12、9 個場次，2365、4505、3301 列。改壞預期檔的一列報 1 筆；把程式改成「30 不封頂」、「過期不重開」、
「不計結束時仍開啟的段」，分別報 1002、11、4516 筆不一致。玩家前綴的判斷在這些紀錄裡分不出差異，由合成測試涵蓋。
`spans` 由同一支腳本的 S 列比對（每個 U 列之後一列合併後的區段）：一般與快速兩條路徑、64 KiB 與 4097 B 都是 0 筆不一致（6031、18609、17084 段），改壞一段報 1 筆。

### 死亡（25）

`decodeActEvents` 把 `25`（NetworkDeath）解成 `death` 事件：`targetId`、`targetName`、`sourceId`、`sourceName`、`checksum`。
欄位依 cactbot LogGuide 的 [Line 25](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line-25-0x19-networkdeath)：去掉類型與時間戳後共 5 欄。
欄位數必須剛好 5，兩個 ID 必須是 1–8 位十六進位，否則輸出 `raw` 並附 `invalid-fields`。25 現在屬於已辨識類型。三份紀錄的 25 行全是 7 欄（含類型與時間戳），這是實測。

`playerDeaths(items)`（deaths.ts）吃 `decodeActEvents` 的輸出，每一筆玩家（ID 第一個位元組 `10`）的 25 行輸出一列凍結的
`{ windowId, player, timeMs, lineNumber, sourceId, sourceName, afterEnd }`。敵人與寵物的死亡不輸出。

- 死亡行落在開啟中的視窗內，就屬於該視窗。
- 沒有開啟中的視窗時，如果時間戳不晚於上一個關閉視窗的結束行時間戳加 5000 ms（`DEATH_GRACE_MS`），就屬於那個視窗，並標 `afterEnd`；否則 `windowId` 為 `undefined`。
  未結束的視窗不能當作「上一個」。下一個視窗開啟後，死亡就以行號屬於新視窗，所以一筆死亡不會同時屬於兩場。
- 理由：三份紀錄裡，每一筆玩家的 25 行都比該玩家最後一次被 21／22 命中晚 2054–3846 ms，看起來是倒地後才送出（這是實測，文件沒有寫）。
  團滅時結束的 260 常比死亡行早，三份紀錄分別有 7、42、36 筆死亡落在結束行之後，最晚的是結束後不到 4 秒，致命一擊都在場次內。
  寬限從 4000 ms 放到 60000 ms，歸屬結果都相同；降到 2000 ms 時，1210 紀錄有 2 筆會掉到場次外。剩下的 1、1、0 筆場次外死亡，離最近的場次都超過 60 秒。
- 死亡時間是 25 行的時間戳，不是致命一擊的時間。
- 來源照 25 行寫的原樣保留：玩家死亡的來源在三份紀錄裡都是敵人（`40` 開頭）；`E0000000` 表示沒有來源。

### 死前回放（21／22 的治療與 HP、24）

每筆 `PlayerDeath` 帶 `recap`：這位玩家上一次死亡之後、時間戳不早於死亡前 15000 ms（`RECAP_MS`）的每一行傷害或治療，依行號排列，最多保留最後 30 筆（`RECAP_LIMIT`）。
每筆是 `{ lineNumber, timeMs, kind, id, name, sourceId, sourceName, damage, heal, hp, maxHp }`：

- `action`：目標是這位玩家的 21／22。`damage` 是有數字的傷害效果加總（hallowed 不算），`heal` 是治療效果加總；兩者都是 0 的行不收（例如只上狀態的行）。
  `id`、`name` 是技能 ID 與紀錄裡的技能名稱。
- 治療：效果 flags 最右一個位元組為 `04` 時，`decodeActEvents` 輸出 `{ kind: "heal", amount, critical }`。數值用和傷害同一個公式（含 `0x4000` 的三位元組形式），
  `0x0100` 遮罩不適用於治療。這依 LogGuide「Effect Types」與傷害一節的編碼，文件沒有另外寫治療的例外。三份紀錄共 22479 個治療效果，只有 1 個超過目標最大 HP（1210，最大 HP 只有 4619 的目標吃到 35120），
  所以這是治療量、不是實際回復量，溢補沒有扣掉。這是合理性檢查，不是證明。
- HP：21／22 去掉類型與時間戳後第 22、23 欄是目標目前 HP 與最大 HP（`targetHp`、`targetMaxHp`，1–15 位十進位，否則 `undefined`）。
  這是**效果生效前**的 HP：例如 1211 有一筆死亡前同一毫秒的兩擊（49870 與 86260）都記錄滿血 116804；1211 的 82 筆死亡中有 73 筆的最後一擊傷害大於等於這個 HP。
- MP：第 32、33 欄是施放者 HP 與最大 HP，第 34 欄是施放者 MP（`sourceMp`，同樣是 1–15 位十進位）。這是**這次施放扣 MP 之前**的值：
  1211 黑魔開場的大火焰記 10000，接著五發超火焰記 8000、6400、4800、3200、1600，魔泉記 0。`PlayerCast.mp` 取施放第一行的值，寵物的施放沒有；
  技能列依施放順序放在 `SkillRow.mp`。
- `dot`／`hot`：`decodeActEvents` 把 `24`（[LogGuide Line 24](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line-24-0x18-networkdot)）解成 `periodic`：
  去掉類型與時間戳後共 29 欄；目標 ID、效果 ID、數值、來源 ID 必須是 1–8 位十六進位，`which` 必須是 `DoT` 或 `HoT`，否則 `raw` 加 `invalid-fields`。
  數值是十六進位：LogGuide 沒寫明，但三份紀錄的 24 行約三分之二（4078／6254、12080／16015、11720／15646）數值含 A–F。HP 欄位同上。
  LogGuide 說明一行 24 是目標身上**所有** DoT／HoT 合計的一次跳數，所以來源欄不能用來精確歸屬。三份紀錄裡玩家身上的 24 行有 5546、13691、13484 行，DoT 只出現在 1207（148 行），其他都是 HoT；HoT 的效果 ID 多為 0，所以頁面只寫「持續回復」。
- 15 秒的理由：致命一擊比 25 行早 2–4 秒，15 秒約可看到倒下前 11 秒。三份紀錄沒有一筆回放是空的，也沒有一筆碰到 30 筆上限。
  狀態機為了省記憶體，會提早丟掉比最新一筆早 30 秒以上、或超過 60 筆以外的條目；獨立腳本不做這種修剪，兩邊結果相同。

`summarizeLog` 同一趟也輸出 `{ type: "death", death }`，內容等於 `playerDeaths(decodeActEvents(chunks, reportKinds))`（`reportKinds` 加入 25）。
25 行很少，一律走一般解碼器，狀態機與 `playerDeaths` 共用（`deathTracker`）。目標是玩家的 21／22 與 24 行直接從位元組讀成回放條目（名稱與 ID 字串依值快取），
解碼器的檢查一項不少；場次外的 21／22 也要讀，因為回放不看場次。合成測試的 300 份隨機紀錄加入了 25、24、治療與 HP 欄位，另有一個固定案例；
刻意拿掉「場次關閉時通知」「命中」「DoT／HoT」「玩家目標交給回放」「場次外不讀」「DoT／HoT 的長度檢查」「治療不套 0x0100」任一項，測試都會失敗。

三份紀錄與獨立的 Python 腳本（private/deaths-expect.py，自己切行、判斷場次、解析時間與套用寬限規則，不共用程式碼）逐列比對：
一般管線與 `summarizeLog` 在 64 KiB 與 4097 B 下都是 0 筆不一致（場次內 27／86／46 筆、結束後 7／42／36 筆、場次外 1／1／0 筆，
回放條目 199／838／614 筆，自己解傷害、治療、HP 與 24），只篩選 `reportKinds` 的解碼也是 0 筆；改壞一列的結束後標記或一筆回放的 HP，各報 1 筆。
速度（Node，暖機後三次）：1207、1210、1211 從 0.9–1.2、0.36–0.48、0.31–0.34 秒變成 1.0–1.4、0.49–0.67、0.42–0.43 秒，多出的是玩家身上約 3 萬行的讀取。

### 承傷與治療

`takenAndHealing(items)`（healing.ts）吃 `decodeActEvents` 的輸出，每個關閉的場次產出 `{ windowId, startMs, endMs, rows, hot }`；
`rows` 依玩家 ID 排序，每列 `{ player, taken, healing }`，兩者皆為 0 的玩家不列。規則（使用者決定：HoT 另列、治療先用原始數值）：

- 承傷：目標是玩家的 21／22 中有數字的傷害效果，來源不是玩家、也不是擁有者為玩家的寵物（友方互傷不算）；加上目標是玩家的 24 DoT。
- 治療：施放者是玩家、或擁有者是玩家的寵物（算給擁有者）的 21／22 治療效果，目標不限，含溢補。數值是治療量，不是實際回復量。
- HoT：目標是玩家的 24 HoT 合計成場次的 `hot`，不算給任何人，因為一行 24 合計了目標身上所有來源的 HoT（LogGuide）。
- 一行算入開啟中的場次，且時間戳要在 `[startMs, endMs + 500 ms]`，與傷害相同（`END_GRACE_MS`）。未結束或長度不為正的場次不產出。
- 溢補（估計）：`overhealOf(heal, hp, maxHp)` = max(0, 該行治療合計 − max(0, maxHp − hp))，hp／maxHp 是同一行記下、效果生效前的目標 HP 欄位；
  任一欄不明或 maxHp 為 0 時算 0。同一行的多筆治療共用缺血量。每列加 `overheal`，頁面顯示占治療的百分比。
  依據：以目標與序號（欄位 44）對上 37 行的生效後 HP，估計的有效治療在 66–79% 的治療與實際 HP 上升完全相同；合計上，估計有效治療占 45–47%，
  實測上升占 42–45%；差超過該次治療 20% 的只有 2.4–3.6%。差異來自同時發生的傷害、HoT 與護盾，37 行沒有用在計算裡。
- 護盾吸收與 37 行的生效後 HP 都還沒處理；承傷是技能顯示的傷害值，未扣減傷。

`summarizeLog` 同一趟輸出 `{ type: "healing", healing }`，內容等於 `takenAndHealing(decodeActEvents(chunks, reportKinds))`；21／22 與 24 都在快速路徑上直接累加。
報表每列加 `taken`、`healing`，每場加 `hot`；頁面在 DPS 後面加「承傷」「治療」欄，表格下方寫出 HoT 總量與不歸屬的原因。

驗證：獨立的 private/healing-expect.py（自己切行、判斷場次、解析時間、解碼傷害與治療）與 TS 逐列比對，一般管線與 `summarizeLog` 在 64 KiB 與 4097 B 下都是 0 筆不一致
（61／12／9 場、185／96／72 列，含 overheal 欄），只篩 `reportKinds` 也是 0 筆；改壞一列治療或溢補報 1 筆。
場次內估計溢補占治療 50%、58%、64%（1207／1210／1211）。隨機紀錄的等價測試在把快速路徑任一處的溢補改成 0 或互換 HP 欄位時都會失敗。報表裡的承傷、治療與 HoT 總和等於腳本的總和，所以有數字的玩家都在表格中。
合成測試的隨機紀錄比對兩條路徑，刻意改壞快速路徑的「敵方才算承傷」「治療算給擁有者」「DoT 算承傷」「HoT 累加」「非玩家目標的治療」或一般路徑的時間範圍與友方判斷，測試都會失敗。
報表拿掉 `taken`、`healing`、`hot`、`deaths` 後 JSON 雜湊仍和死亡功能之前相同。Node 速度與死前回放版相同（1210 約 0.5–0.66 秒）。

### 時間軸（每秒傷害）

`seriesWindows(items, bucketMs = 1000)`（combat/series.ts）吃與 `summarizeWindows` 相同的輸入，只為有摘要的場次產出 `{ windowId, bucketMs, actors }`。
`[startMs, endMs]` 切成 `ceil((end - start) / bucketMs)` 個桶（至少一個），時間戳在 `[startMs, endMs + 500 ms]` 的傷害列加到第
`floor((t - start) / bucketMs)` 桶，超出的併入最後一桶，所以每個玩家的桶總和等於摘要的傷害，全部桶總和等於場次總傷害（隨機測試檢查）。
`summarizeLog` 讓同一份傷害與場次輸入同時流進 `seriesTracker`，輸出 `{ type: "series", series }`。

報表每場加 `series`（`total` 與依玩家編號排序的 `players`）。頁面的時間軸用 `binSeries` 把桶合併成最多 150 根長條，每根是自己時間長度內的平均 DPS
（最後一根被場次結束截短時用實際長度），可切換全隊或單一玩家；死亡標記在死亡時間（結束後的死亡貼在右緣），點擊會展開該筆死前經過並捲到它。

驗證：獨立的 private/series-expect.py（沿用 summarize-expect.py 的狀態機與解碼）寫出每場每位玩家的每秒桶，一般管線與 `summarizeLog` 在 64 KiB 與
4097 B 下都是 0 筆不一致（11／12／9 場、200／96／72 列，非零桶 9320／19800／18059）；改壞一個桶報 1 筆。三個邊界 mutation（不封頂最後一桶、不計寬限、
桶數改四捨五入）都讓測試失敗。報表拿掉新欄位後雜湊不變；Node 速度與 main 相同（雜訊內）。

### 復活

`playerRevives(items)`（revives.ts）每個有復活的關閉場次一筆 `{ windowId, revives }`，每筆 `{ player, timeMs, raiser, raiseMs }`：

- 復活＝26 行效果 `1A2`（生還，Transcendent）加在 `10` 開頭的玩家身上；遊戲在玩家起身時給這個狀態，來源是 E0000000。
- 施放者＝這位玩家上次死亡（25）與上次復活之後，最後一筆效果 `94`（復活，Raise）的來源與時間；沒有就是 undefined（例如極限技或場外的復活）。
  `94` 與 `1A2` 的時間點不限場次，所以開場前的復活技能也會被算到。效果 id 依紀錄觀察，cactbot 的效果表相同。
- 和施放一樣，算入場次要滿足兩個條件：行在場次內，時間在 [開始, 結束 + 500 ms]。
- 觀察（三份紀錄）：`1A2` 有 20／33／26 行，`94` 有 20／37／27 行；有 3 個 `1A2` 沒有對應的死亡（1207），`94` 多出的就是沒被接受的復活。

`summarizeLog` 在快速路徑上把 26 行交給同一個追蹤器（25 行一律經過解碼器），輸出 `{ type: "revives", revives }`，等於 `playerRevives(decodeActEvents(chunks, reportKinds))`。
報表在每場加 `revives`（玩家編號、距開場毫秒、施放者編號與復活技能的時間）。時間軸底部畫綠色菱形，滑過顯示施放者；死亡清單寫「n 秒後由玩家 m 復活」，
取同一位玩家在這次死亡後、下次死亡前的第一次復活。

驗證：獨立的 private/revives-expect.py（自己的場次狀態機與時間解析）逐筆比對，一般管線、只篩 `reportKinds` 與 `summarizeLog` 在 64 KiB 與 4097 B
下都是 0 筆不一致（19／33／26 筆，其中 14／33／23 筆有施放者）；改壞一筆時間報 1 筆。隨機紀錄的等價測試在快速路徑少呼叫 26 行或 25 行重設時都會失敗。

### 團隊增益時間帶

- `UptimeWindow.bands`：每個有玩家吃到的群組（報表傳入的團隊增益群組）一筆 `{ group, spans }`。spans 是所有玩家身上這組效果的區段
  （與群組列相同：已裁到場次範圍、跨來源與 id），取聯集後依時間排序，相接的合併；時間是毫秒時刻，[from, to)。
  包含所有 `10` 開頭的玩家，不只隊伍成員。
- 報表 `buffBands` 依合併欄位的順序，每欄一筆 `{ name, spans }`，時間改成距開場。時間軸在 DPS 圖下方每個增益畫一列紫色區段，
  滑過顯示起訖；分 id 的勾選框只影響表格，時間帶一律合併。
- 驗證：status-uptime-expect.py 加上 B 列（自己的聯集），uptime-check.mjs 在一般與 `summarizeLog` 路徑、64 KiB 與 4097 B 下都是 0 筆不一致
  （14／24／18 條，24／92／92 段）；改壞一段的結束時間報 1 筆。

### 個人軌道

- 時間軸「顯示」選一位玩家時，圖下方逐列畫出他每個技能的施放時間（`SkillRow.times`，距開場毫秒），最多 14 列，其餘註明筆數。
  刻度與 DPS 圖、敵方詠唱共用同一條時間軸。第一列合併全部 GCD（至少兩種 GCD 時才畫），其餘依 GCD、能力技、其他分組，組內依次數排序；能力技刻度為橘色，其他為灰色。

### 技能資料表（GCD、能力技與冷卻）

- 來源是 XIVAPI v2 的 Action 表（使用者選定；cactbot 沒有冷卻資料）。`scripts/gen-action-data.mjs` 讀存下的整張表（7.3 版 994cabd497f33d52，46,501 列；原本用最新版 a6763f1ad063eb10），
  寫出 `packages/source-act/src/action-data.ts`：非 PvP、屬於玩家（IsPlayerAction、ClassJobLevel > 0 或有 ClassJob）的技能，
  CooldownGroup 或 AdditionalCooldownGroup 為 58（遊戲的 GCD 計時）記為 GCD，其餘 ActionCategory 4（Ability）記為能力技，共 1,584 個。
  改成 7.3 後少了 129 個 7.4 以後的技能，數值只差 3 個（魔元化 120 秒、烈牙 1 層、血壤 120 秒，xivanalysis 7.3 的值相同）；
  三個 7.4 才有的 RDM 魔元化技能（45960–45962）也從量譜規則拿掉。
  不在 GCD 上的魔法或戰技（多半是同名技能的效果列，例如 27524 魂靈風息）時機不明，不收。來源與著作權說明在 `third-party/xivapi/README.md`。
- `actionInfo(id)`（actions.ts）回傳 `{ kind, recastMs, charges }`；不在表內為 `undefined`，`actionKind` 回 `other`（普通攻擊、衝刺、道具、極限技）。
  `recastMs` 對一般 GCD 是基礎 GCD 長度，對有自己冷卻的 GCD（如魂靈風息）與能力技是該技能冷卻；技速、詠速與狀態造成的變化都沒算。
- 報表每個 `SkillRow` 多 `kind`、`recastMs`、`charges`；寵物的技能一律是 `other`。技能表多「類型」與「基礎冷卻」兩欄。
- 驗證：private/actions-expect.py 自己從 XIVAPI 原始資料分類全部 46,501 個 ID，並從 casts 預期檔數出每份紀錄各類施放次數；
  private/actions-check.mjs 逐一比對 `actionInfo`（0 筆不一致），並比對報表各類次數（GCD／能力技／其他／寵物：7873／1852／3660／395、
  13551／6689／10323／538、13801／5806／7199／575，全部相同）。改壞一個 ID 和一份計數報 2 筆。
- 滿等數值（使用者同意）：XIVAPI 的 Recast100ms 與 MaxCharges 是技能本身的數值，不含等級特性（例如神名 2 層充能、即刻詠唱 40 秒）。
  `scripts/gen-cooldown-data.mjs` 讀 xivanalysis（MIT，commit 9ff56fbf9f10bc7efd0cccb2e21790e79ef0bb90，取得日期 2026-12-16）的
  ACTIONS 資料，經 `scripts/xa-data.mjs` 套上 7.3 以前的修補層，寫出 `cooldown-data.ts`（533 個職業與職能技能：cooldown、charges、gcdRecast、
  cooldownGroup；BLU、BST、副本、道具與極限技不收）。授權全文在 `third-party/xivanalysis/LICENSE`。
  原本只讀 root，漏掉修補層的改動（例如光速 7.01 改成 60 秒 2 層、必殺劍・曉天 7.1 改成 5 秒、夜遊魂衣 7.3 改成 5 秒），也漏掉 9 個寫法不同的區塊（例如左大括號後有註解的危險帶（Danger Zone），在 GNB、SAM、VPR）。
  合併規則：類型仍以 XIVAPI 為準；xivanalysis 有 cooldown 或 charges 時兩者都用它（`levelCap`），否則都用 XIVAPI；
  `gcdMs`（GCD 鎖定）用 gcdRecast，沒有就用 min(XIVAPI recast, 2.5 秒)；`group` 是共用充能的群組（該職業列舉的數字，只在同一名玩家的技能之間比較；AST 自稱「不是真的群組」的不收，
  除非修補層改成真的群組，例如 7.05 的 Play II／III 卡片）。
- 修正（`XIVAPI_WINS`）：三份 7.3 紀錄裡，有幾個技能的使用次數超過 xivanalysis 數值的上限，XIVAPI 遊戲資料（版本 a6763f1ad063eb10，7.3 版數值相同）卻允許。
  這些改用 XIVAPI 的冷卻與充能：無中生有（Thin Air）60 秒 2 層（xivanalysis 寫 120 秒，修補層也沒改）、
  減色混合（Subtractive Palette）1 秒（xivanalysis 的 20 秒其實是調色量表的限制，不是冷卻，所以不再列入冷卻延遲）。
  原本也在這裡的黑魔紋 2 層、光速 2 層、星極／靈極抽卡 55 秒，套上修補層後 xivanalysis 已經是這些數值，所以拿掉。
  光速因此從 90 秒改成 60 秒（7.01 層；XIVAPI 寫 90 秒，紀錄 7 次最短間隔 65 秒，分不出兩者）。
  兩份資料其餘 74 個不同處多半是等級特性（xivanalysis 的數值已含），沒有紀錄反證，不改。
  驗證：private/xa_actions.py 自己解析 root 與修補層（不共用程式），得到和 `cooldown-data.ts` 相同的 533 個技能與數值；
  actions-check 0 筆不一致（之前因為 Python 端沒有這些修正，一直有 38 筆），改壞光速一列報 1 筆；
  cooldown、gcd-idle、defensive、rotation 檢查在 64 KiB 與 4097 B 都是 0 筆不一致，提早使用仍是 3 次。
- 縮短冷卻（`recastReductions`）：遊戲說明文字（XIVAPI ActionTransient／TraitTransient 搜尋「recast time of」）列出的 PvE 縮短，加上 xivanalysis 的
  WAR Infuriate 與 MCH oGCDCharges 模組：Blazing Shot 每次讓 Double Check 和 Checkmate 各少 15 秒；Heat Blast 讓 Gauss Round 和 Ricochet 各少 15 秒；
  Fell Cleave、Decimate（特性 157）、Inner Chaos、Chaotic Cyclone 讓 Infuriate 少 5 秒；Unmend 讓 Shadowstride 少 5 秒（特性 422）。
  xivanalysis 的 MCH 模組只認 Heat Blast，但 100 級的機工士用的是 Blazing Shot（三份紀錄 0 次 Heat Blast、854 次 Blazing Shot），所以照遊戲說明加上。
  不收：Tempera Coat（要看護盾是否被打破）、詩人的 Repertoire（隨機觸發；相關技能冷卻也不到 20 秒）。
- 依等級的冷卻與充能（使用者決定：用遊戲資料修正同步等級）：`scripts/gen-trait-data.mjs` 讀 XIVAPI 7.3 版的 Trait 與 TraitTransient
  （994cabd497f33d52），從特性說明的三種句型（「Reduces X recast time/timer to N seconds」「Allows the accumulation of charges ... Maximum
  Charges: N」「Allows a third charge of X」）取出每個技能在哪個等級改成多少，寫成 `trait-data.ts`（40 個技能、42 步）。技能名用特性所屬職業
  或其基本職業對應到 Action 表有習得等級的技能；Striking Muse 在遊戲資料裡掛在職業 0，所以沒有同職業的才找職業 0／-1。
  其他提到 recast 或 charge 的特性（每次施放縮短、重置、速度、量譜）不收；句型讀不懂時產生器會停下來。
  `actionInfo(id, 等級)`：特性會改的技能，冷卻與充能 = XIVAPI 7.3 基礎值加上該等級以前學到的特性（100 級就是全部）；其他技能照舊。
  `recastReductions` 也看等級（Enhanced Infuriate 66、Enhanced Unmend 84）。技能列、冷卻延遲與防禦技能都用玩家 03 行的等級（同步等級）。
  例：光速 6 級起 90 秒 2 層，68 級（Hyper Lightspeed）起 60 秒；即刻詠唱 94 級前 60 秒。
  100 級時與 xivanalysis 只差一個：極光（Aurora）xivanalysis 寫 1 層，特性 425（84 級）是 2 層，改用遊戲資料（測試固定這個差異）。
  驗證：private/xa_actions.py 自己讀特性（同樣的輸入，不共用程式），得到的表與 `trait-data.ts` 相同；cooldown-expect.py 與 defensive-expect.py
  自己從 03 行讀等級：三份紀錄 64 KiB 與 4097 B 都 0 筆不一致。同步的 07 紀錄因此改了 3 列冷卻延遲（同步 60 級的戰士沒有 Enhanced Infuriate）
  與 48 列防禦技能可用次數（例如天星交錯、極光、神祝禱在 84／88 級前只有 1 層），轉好後放著的總時間 58,780 → 58,012 秒；10、11 紀錄不變。
- 缺口：滿等數值的 xivanalysis 是國際版最新，臺灣伺服器是 7.3，個別技能可能不同；沒有中文技能名，畫面用紀錄中的名稱。
  GCD 鎖定（gcdRecast）與量譜、循環檢查仍只用滿等數值（後兩者在 100 級以下不顯示）。

### 無法選取的時段（34）

- `decodeActEvents` 把 34 行解成 `targetable`（[LogGuide Line 34 NetworkNameToggle](https://github.com/OverlayPlugin/cactbot/blob/main/docs/LogGuide.md#line-34-0x22-networknametoggle)：
  sourceId、source、targetId、target、toggle 00／01、checksum，6 欄；其他排列保留原始並報 invalid-fields）。
  LogGuide 說這行是名牌顯示（01）或隱藏（00），可以用來判斷何時能選取；這裡把它當成可選取與否的近似，不是遊戲直接給的旗標。
- `targetability`（targetable.ts）列出每個關閉場次內（依行號）、時間在 [start, end + 500] 的 34 行，只留 40 開頭的目標；`summarizeLog` 一樣交給一般解碼器，輸出 targetable 項目。
  `BossProgress.enemies` 是場次內被玩家（或玩家寵物）打到、HP 已知的敵人 ID。
- `downtimeSpans(toggles, enemies, start, end)`：每個被打到的敵人預設可選取；若它在場次內第一筆 34 是 01，之前算不可選取；之後依 34 切換。
  所有這些敵人都不可選取的時段就是停機（`WindowReport.downtime`，距開場毫秒）。沒有被打到的敵人（寵物、沒人打的 NPC）不看；沒有敵人就沒有停機。
  死掉的敵人不會發 34，所以仍算可選取：只扣得到能證明的停機。
- 無敵：xivanalysis 的停機（Downtime）也只用「無法選取」與玩家無法行動的時段，它的「無敵」時段預設是照抄無法選取，個別頭目再由專屬模組補。
  三份紀錄裡敵人身上的 26 狀態沒有任何無敵類效果（最多的是死亡烙印、牽制、雪仇等），沒有樣本可以驗證無敵狀態清單，所以不另外扣；遇到再加。
- 紀錄裡的例子：青龍 66 秒不可選取，93 秒小怪出現（34 為 01），中間 27 秒是停機。三份紀錄 6、12、9 段，合計 47.0、309.8、243.2 秒。
- GCD 空轉扣掉落在停機的部分（`downtimeMs`），冷卻延遲把停機和死亡時段合併（`mergeSpans`）後一起扣。時間軸多一列「敵人都無法選取」。
- 驗證：private/downtime-expect.py（自己的分行、場次、ISO 時間與規則）逐場寫出停機，private/downtime-check.mjs 比對報表：三份紀錄在 64 KiB 與 4097 B 下 0 筆不一致；改壞一段報 1 筆。
  隨機測試加入 34 行（含錯的 toggle 與 ID），一般與快速路徑相同；快速路徑不送 34 的突變會失敗。gcd-idle 與 cooldown 檢查加上停機後仍是 0 筆不一致；
  三份合計空轉占 GCD 跨度從 26.1% 降到 22.5%（扣掉 4,083 秒）。

### GCD 空轉

- `gcdIdle(skills, deathOffsets)`（apps/web/src/gcd.ts）取一位玩家自己（不含寵物）所有 GCD 技能的施放時間排序，
  相鄰兩次的間隔扣掉前一次的鎖定時間（`gcdMs`：xivanalysis 的 gcdRecast，例如赤魔的魔連攻 1.5 秒；沒有就用 min(XIVAPI recast, 2.5 秒)）就是空轉，
  負的算 0。兩次之間有這位玩家的死亡（`deaths` 的 offsetMs）就整段不算（`skipped`）。至少兩個 GCD 才有結果。
- 空轉 >= 2 秒的段落列出（`gaps`，起點是前一次 GCD 加鎖定時間），>= 10 秒標 `long`：可能是轉場、Boss 無法選取或不能施放的機制，紀錄分不出來，畫面寫「無法確定」。
- 畫面：展開玩家先看「GCD 空轉」：總秒數、占第一到最後一個 GCD 之間的比例、約少打幾個 GCD（空轉除以 2.5 秒取整）、最長 5 段、依據與下次可試的做法。
  個人軌道第一列（全部 GCD）用紅色區段標出 >= 2 秒的空轉。
- 限制：鎖定時間用每位玩家估計的 GCD（見下一節），估不出來時用 2.5 秒（空轉是下限）；
  開場第一個 GCD 之前與最後一個之後不算；敵人都無法選取的時段已扣除，其他不能施放的機制沒有排除，只用 10 秒門檻提示。
- 驗證：private/gcd-idle-expect.py 自己從 XIVAPI 原始資料選 GCD，從 casts 與 deaths 預期檔取施放與死亡、依行號回讀紀錄取得玩家 ID，
  每場每位玩家寫出 GCD 數、空轉、跨度、略過段數、>= 2 秒與 >= 10 秒段數；private/gcd-idle-check.mjs 對報表逐列比對，
  三份紀錄在 64 KiB 與 4097 B 下都是 0 筆不一致（200、96、72 列；改用 gcdMs 後 681、1025、845 段）；改壞一筆報 1 筆。
  三份合計 35,225 個 GCD，空轉占跨度 26.1%（含滅團、轉場與長時間無法攻擊的段落），74 段因死亡略過。

### 個人頁的回看建議

- `playerAdvice(window, player)`（personal.ts）最多給三項，每類一項：倒地最久的一次死亡（到復活或場次結束）、
  最長的 GCD 空轉（`gcdIdle` 列出的段落，排除 10 秒以上、可能是機制的空檔）、造成傷害的冷卻技能中最長的一段「轉好後放著」（至少 10 秒，`ADVICE_HOLD_MS`）。
- 排序依確定程度，不依長度：死亡、空轉一定是損失；冷卻放著可能是在等團隊增益。三份紀錄若依長度排，冷卻會在 96 列中的 79 列、72 列中的 63 列排第一。
- 每項寫出時間、依據與下次可試的做法，按鈕把時間軸切到這位玩家並選取該段前後各 5 秒（`FOCUS_PAD_MS`），死亡另可開啟死前經過。
  冷卻有比資料表早用的紀錄、或只有 XIVAPI 基礎數值時標示不確定。
- 這些項目都由已驗證的 `gcdIdle`、`cooldownUses`、`deadSpans` 組成；挑選規則由單元測試涵蓋。三份紀錄：200/96/72 列中 45/0/0 列沒有建議。

### 減傷與防禦技能

- `scripts/gen-defensive-data.mjs` 從 xivanalysis（MIT，9ff56fb）各職業的 Defensives／Mitigation 模組取出追蹤的技能（`this.data.actions.KEY`），
  加上核心模組的職能技能（坦克：鐵壁、雪仇；近戰：牽制、浴血、內丹；遠敏：內丹；法系：昏亂；治療：無），以 ACTIONS（套上 7.3 以前的修補層）換成 id 與英文名稱，
  寫出 `defensive-data.ts`（21 個職業、74 個技能；改讀修補層後內容不變）。
- `defensiveUses(職業, skills, 場次長度)`：每個技能的使用次數、最多可用次數（充能數，至少 1，加上場次長度除以滿等冷卻）與使用時間。
  用過的技能顯示紀錄裡的名稱，沒用過的顯示英文名稱。共用冷卻的技能分開列，最多可用次數會重疊。玩家細節以表格列出，並說明這是用量，不判斷對錯。
- 驗證：private/defensive-expect.py（自己解析 xivanalysis 模組與職能表、自己的 03 職業與場次結束行、xa_actions 的冷卻）對每場、每位有施放的玩家比對
  （職業、技能、次數、最多可用）：三份紀錄在 64 KiB 與 4097 B 下 0 筆不一致（1007、528、387 列），改壞一筆報 1 筆。
  三份合計用了 2129 次、最多可用 8806 次（24%），1922 列中 1268 列一次都沒用。
- 限制：還沒看減傷當時是否有大傷害。

### 職業量譜

- 紀錄裡沒有量譜數值（31 行只記錄錄製者本人），所以用施放推算。`simulateGauges`（apps/web/src/gauges.ts）把一位玩家在一場內的施放、狀態區段與死亡
  依時間重播，`job-gauges.ts` 以職業縮寫列出規則。規則取自 xivanalysis（MIT，9ff56fb）7.3 的量譜模組；以太超流（學者、召喚）與占星卡牌是自己設計的。
- 觸發分五種：施放、接上的連擊（`PlayerCast.combo`）、命中（有傷害效果）、寵物施放、寵物命中；連擊起手技沒有 11B，改用命中。
  選項：狀態下免費（原初的解放、血亂）、狀態下不作用（超荷預備時的超荷）、只在狀態下作用（魔猿形態等）、可有可無的消耗（風來刃）、
  全部用掉（後式自走人偶）、重新補滿並把剩下的算溢出（以太超流、抽卡）、另一個量譜失衡時減半（赤魔）、定時增加（百合與蛇膽停在滿格，
  停住的時間換算成溢出；通曉滿格後增加的算溢出）、狀態期間每 3 秒增加（默想）、狀態期間 GCD 命中增加（嗜血）、計時量譜（暗黑）。
- 狀態判斷含區段結尾：會被施放消耗的狀態，結束時間與施放同一毫秒（1211 的機工，每次消耗超荷預備的超荷都相差 0 毫秒）。
- 死亡時全部歸零；每場從 0 開始，騎士忠義從 100、賢者蛇膽從 3 開始。輸出每個量譜的變化、產生、使用、溢出（與時間）、
  找不到來源的使用量（多半是開怪前累積的），計時量譜另列中斷區段。
- 不重建：吟遊詩人的靈魂之聲與詩心、舞者的幻扇與伶俐（機率觸發，紀錄裡沒有變化）、武僧鬥氣、武士第三之眼的劍氣、賢者蛇刺、
  赤魔的魔元層數，以及等級同步副本的較低等級規則。頁面上以文字說明。
- 交叉檢查：多數職業的 21/22 行在量譜變動時帶效果類型 3E（第二位元組是名目增量，例如戰士 A3E 是 10、赤魔是白／黑兩個位元組；
  忍者、詩人、蝰蛇沒有）。private/gauge-3e-check.py 與 gauge-3e-model.mjs 逐次比對「規則觸發」與「該次施放帶 3E」：
  等級上限的紀錄（1211）裡戰士、機工、赤魔、鐮刀、黑魔、賢者、白魔的增量觸發全部一致，只有 1 次鐮刀的旋轉切割不一致；
  赤魔 1966 次增量中 3 次模型減半而遊戲給全額（失衡規則或開怪前的魔元）。3E 在滿格時也照記名目值，所以它驗證觸發，不驗證溢出。
  1207 的戰士與暗黑騎士在等級同步副本中使用低等級技能（原初之魂、鋼鐵旋風），3E 也不同，模型在那裡不準。
- 等級同步：03 行的第 4 欄是等級（同步副本裡是同步後的等級；1207 的戰士以 50 級用原初之魂、60 級用裂石飛環，1211 的戰士是 100 級）。
  `AddCombatant.level`（1–2 位 16 進位，否則 undefined，該行仍照常解析）隨職業一起記在職業表，`JobRow.level`／`ReportRow.level` 取場次結束前最後一筆。
  等級低於 100 時 `playerGauges` 不推算，只回傳原因；個人分析標題標「同步 N 級」。private/jobs-expect.py 多了等級欄：
  三份紀錄在 64 KiB 與 4097 B 下 0 筆不一致（200／96／72 列），改壞一筆報 1 筆；fast-check（快慢路徑逐項相等）0 筆不一致。
  1207 的 200 列中 192 列是同步（50 級 168、60 級 24），改為不推算；1210、1211 全是 100 級，不受影響。
- 修正狀態結尾後，等級上限紀錄的「找不到來源」：機工熱量 1620／1735 → 5／0，鐮刀魂衣、戰士獸魂 → 0，赤魔 → 8／20，鐮刀靈魂每場約 20（開怪前的勾刃）。
- 畫面：個人軌道在狀態列下方每個量譜一列（折線、紅點是溢出、紅色區段是暗黑中斷）；個人分析頁的「職業量譜」表列出產生、使用、溢出與時間。
  瀏覽器以合成紀錄確認戰士四次戰嚎（兩次溢出 50）、一次裂石飛環與死亡歸零的折線與表格。

### 空白區塊的說明

- 原則：畫面上每個可能空白的區塊都說明缺的是什麼資料、為什麼缺。稽核了 App.vue 與 DamageTimeline.vue 的每個 v-if／v-else 分支。
- 時間軸：`timelineGaps(場次, 玩家?)`（report.ts）列出沒畫出的列與原因——敵人 HP 線（沒有被打到的敵人，或主要目標沒有逐秒 HP）、
  敵方詠唱（沒有 20 行）、無法選取時段、團隊增益；選了玩家時再加施放與狀態。時間軸下方以「沒有畫出：」一行列出，
  職業沒有量譜規則時也列在這裡。
- 文字補上原因：玩家沒有施放（可能在隊伍名單中但沒有出手）、沒有狀態（沒有以這位玩家為對象的 26／30 行）、無傷害場次（沒有玩家的 21／22 傷害行）、
  沒有量譜規則（職業不明或基本職業）。重複選取的檔案（名稱、大小、修改時間相同）會說明略過幾個。
- 其他分支原本就有原因（沒有死亡、死前 15 秒沒有紀錄、GCD 不到兩次、沒有冷卻延遲、不是 ACT 紀錄、缺少開始或結束時間等）。
  瀏覽器以合成紀錄確認團隊與個人的「沒有畫出」一行，以及同一檔案選兩次時的略過說明。

### 個人分析頁

- 點成員表的成員進入「個人分析」（`person`），團隊頁的重點卡片與分頁換成這位成員的區塊（1.3 版面）：
  - 上方是「回團隊總覽」連結與成員切換鈕，再來是職業圖示與標題（名稱・職業名稱，等級或同步等級、估計的 GCD 長度）。
  - 右上是 DPS（含占比）、rDPS、GCD 運轉率圓環、爆發對齊分段圓環（`burstAligned`）；下面一列是死亡、承傷、治療（含溢補）三張數字卡。
  - 「先回看這幾段」是建議卡片，判斷依據收在各卡的 i 說明裡。
  - 時間軸之後是循環（三張數字卡與最長空轉表，「當時」欄列出敵方詠唱）、爆發對齊（`burstRows`：每個團隊增益時段一列、每個爆發狀態一欄，
    ✓ 時間／晚 N 秒（晚 5 秒以上）／✗ 沒開或 30 秒內才開，另有爆發藥欄）、職業量譜（產生、使用、溢出與溢出時間）、冷卻與防禦（圖示、使用／可用、
    閒置長條，最長一段可跳到時間軸）、這位成員自己的死亡、傷害來源六個面板。
    需要寬度的循環、爆發對齊、冷卻與防禦、傷害來源占整列，循環的兩張表與冷卻、防禦兩張表在夠寬時並排；量譜與死亡共用一列。傷害來源（`damageSources`）列出前 6 個技能，其餘合成「其他」；
    完整技能表與狀態覆蓋率收在 `<details>` 裡。
- 時間軸只有一個實例，放在兩種視角共用的位置：切換視角時保留場次、區間與游標，只換成這位成員的軌道（`DamageTimeline` 的 `choose`）。
  回團隊總覽時軌道回到全隊，焦點回到該成員的按鈕；進入時捲到標題並把焦點放在標題。換場次時這位成員也在就留在個人分析，不在就回團隊總覽。
- 個人視角只列這位成員的死亡；團隊的「事件」分頁列出全部。瀏覽器以合成紀錄確認：區間 10–20 秒在兩次切換後不變、軌道切換、焦點位置、320 px 沒有橫向捲動、建議按鈕設定區間並把焦點移到時間軸。

### 個人狀態軌道與死前狀態

- 報表的 `effects` 每項多了 `spans`（狀態覆蓋率的區段，換成距場次開始的毫秒）。
- `mitigationNames(rows)`：這場任一位成員用過的追蹤防禦技能（`defensiveUses` 次數大於 0）在紀錄裡的名稱。名稱相同的狀態算作減傷。
  理由：紀錄裡技能與狀態都是同一語言的名稱，聖光幕簾、鐵壁等減傷技能與它給的狀態同名；別人給的減傷（例如騎士的聖光幕簾落在其他人身上）也要算。
  不同名的狀態（例如技能和狀態名稱不同的減傷）不會標成減傷，只列在其他狀態。
- `personalStatuses(row, names)`：選定玩家身上的狀態，去掉團隊增益（團隊列已有）與占場次 95% 以上的狀態（食物、姿態），
  減傷在前，再依覆蓋率排序，最多 8 列，其餘計數。時間軸的個人軌道在技能列之後畫出這些狀態列：減傷綠色、其他藍色。
- `statusesAt(row, atMs, names)`：在 atMs 前一刻身上的狀態（`from < atMs <= to`；剛好在這一刻結束的算，這一刻才開始的不算），同樣去掉幾乎整場都在的狀態。
- `killingBlow(death)`：死前經過裡最後一筆傷害不小於當時 HP 的命中，沒有就取最後一筆傷害。主要事件與死前經過共用。
  死前經過的第一行列出最後重擊前身上的狀態（沒有傷害紀錄時用死亡行的時間），減傷加註。
- 三份紀錄的概況（private/status-track-stats.mjs，不是獨立驗證；狀態區段本身已由上面的 S 列驗證）：每位玩家平均列出 6.3、8.0、8.0 個狀態；
  最後重擊前身上有減傷的死亡 2/34、41/128、48/82。

### 主要事件與階段

- `windowPhases(window)`：以「敵人都無法選取」的時段（`window.downtime`）切出階段；沒有停機時整場是一個階段。時間軸在圖上標 P1、P2…（只在兩個階段以上時）。
- `windowEvents(window)`：依時間列出階段開始（兩個階段以上時）、無法選取、死亡與復活；同一時間依階段、停機、死亡、復活排序。
  死亡附上「最後重擊」的推測：死前經過中最後一筆傷害大於等於當時 HP 的，沒有就取最後一筆傷害；死前 15 秒內沒有傷害則明說。
- 團隊總覽在時間軸上方列出主要事件；時間按鈕把時間軸切到全隊並選取該時間（前後各 5 秒），死亡另可開啟死前經過。
- 限制：階段只看名牌隱藏，沒有轉場的階段變化（例如血量門檻換技能）不會切分；Boss 無敵但仍可選取的時段也不算停機。

### 遊戲圖示

- 職業欄、技能表與個人軌道在文字旁顯示遊戲圖示（`GameIcon.vue`，`alt=""`，載入失敗就隱藏，文字照常）。
- `scripts/gen-icons.mjs` 依 action-data.ts 的 1713 個技能向 XIVAPI v2 取 Icon 編號（固定 game version），只寫出 `icon-data.ts`
  （`ICON_VERSION` 與每個技能的圖示編號）。職業圖示是 62100 + 職業代碼（062101–062143）。
- 圖示不打包，改連結 XIVAPI 的 asset 端點（使用者授權的決定，理由見 third-party/xivapi/README.md）：
  `https://v2.xivapi.com/api/asset?path=ui/icon/<千位資料夾>/<編號>.tex&format=webp&version=<ICON_VERSION>`。固定版本讓圖示不隨改版變動，
  XIVAPI 回應帶 `Access-Control-Allow-Origin: *` 與 7 天 immutable 快取。`<img>` 用 `crossorigin="anonymous"`（快取存的是可讀回應，
  不是佔大量配額的 opaque 回應）與 `referrerpolicy="no-referrer"`（XIVAPI 只看到圖示路徑）。
- 離線：service worker 以 CacheFirst 快取看過的圖示（`xivapi-icons`），沒看過的在離線時只顯示文字；分析與頁面本身仍完全離線可用。
  頁尾說明圖示從 XIVAPI 載入，不送出紀錄內容。拿掉 1262 個打包圖示（5.0 MB）後，precache 只剩頁面檔案。

### 深淺色主題（1.1）

- 預設跟隨系統。頁尾的「外觀」可選跟隨系統（並顯示目前是深色或淺色）、淺色、深色；只有選淺色或深色時才寫入 localStorage（`color-scheme`），選回跟隨系統就刪除。
  做法依 modern-web-guidance 的 dark-mode 與 dark-mode-toggle：`index.html` 的 `<meta name="color-scheme">` 加上一段內嵌 script，在第一次繪製前套用儲存的值；
  `theme.css` 在 `:root` 保持 `color-scheme: light dark`，用 `:has()` 讀 meta 改成固定的深色或淺色，顏色全部是 `light-dark()` 變數。JS 沒有執行時仍跟隨系統。
- 切換只改 meta，不重新計算或重繪報表，所以選取的場次、個人頁與區間都保留。其他分頁改了設定會透過 `storage` 事件同步；系統設定改變時選單上的「目前」跟著更新。
- 淺色的文字色在 `--bg` 與 `--panel` 上都至少 4.5:1，圖形填色至少 3:1；深色沿用 1.0 的色值（兩個只差一個色碼的橘色合為 `--hold`）。`--line` 兩種模式都約 1.5:1，只用於分隔線與輸入框外框，和 1.0 一樣。

- 1.3：外觀選單移到上方列，多了「復古視窗」（`retro`）與「羊皮紙」（`parch`）兩種配色。它們以 `<html data-theme>` 換掉色票，
  meta 仍是淺色或深色（復古是深色底，羊皮紙是淺色底），所以 `light-dark()` 與系統元件照常運作。標題字型 Cinzel 與 DotGothic16 由 @fontsource 打包（OFL），
  會預先快取，離線也能用。四種色票的文字色在 `--bg`、`--panel`、`--raise` 上都至少 4.5:1；只有裝飾用的 `--line` 與 `--gold` 低於此值。

### 介面結構（1.3）

- 三個畫面：首頁（品牌、拖放區、戰鬥紀錄表、功能介紹、支援範圍與計算方式）、這次紀錄（`SessionView`：依副本與主要目標分組的戰鬥、每場的滅團位置與各次進度）、單次嘗試（`PullView`）。
  上方列依畫面顯示戰鬥、嘗試與成員的選單，並放角色名稱開關、語言與外觀。角色名稱預設顯示，只有關掉時才存進 localStorage（`show-names`）。
  讀完只有一場戰鬥時直接開那一次，否則開這次紀錄。
- 單次嘗試頁：左側是同一戰鬥的各次嘗試，標題列有 Boss 剩餘 HP 圓環與結果標籤。重點卡片（`teamFindings`）最多四張：
  第一次死亡、沒有減傷的全團傷害、錯過最多團隊爆發的人、GCD 運轉率最低且低於 95% 的人。時間軸下方是成員、全團傷害、事件三個分頁（方向鍵切換）。
- 成員表可依每一欄排序（`aria-sort` 只放在目前排序的欄，另以 `role="status"` 朗讀排序結果）。aDPS、nDPS、rDPS 各有自己的 i 說明，
  最右欄「歷次 DPS」把同一戰鬥每次的 DPS 畫成小長條，目前這次以強調色標出。團隊增益覆蓋率欄預設收起，用開關顯示；旁邊的「依 ID 分欄」一直列出，這場沒有合併多個 ID 的欄時停用並說明原因。
  事件分頁在同一位置寫出「時間軸上的 P1、P2 是階段」（只在兩個階段以上時）。
- 說明文字改放在 i 按鈕的 popover（`InfoTip`，原生 `popover`，不支援的瀏覽器才載入 @oddbird/popover-polyfill）。
- 死前經過開在右側的 `SideSheet`（`<dialog closedby="any">` 加 `showModal()`；不支援 closedby 時，點對話框外也會關閉）。
  框內可切換上一次、下一次死亡，並顯示致命一擊、身上的狀態、死前 15 秒的 HP 階梯圖（`hpSteps`）與明細。關閉後焦點回到開啟它的按鈕。
- 設計系統：`ui.css` 定義共用樣式（`.btn`、`.link`、`.time`、`.tag`、`table.data`、`.note`、`.switch`、`.visually-hidden`），
  `ui/` 是共用元件：`BrandMark`（金色品牌，首頁大尺寸加標語）、`ContentCard`（卡片與標題）、`SectionTitle`、`KeyCard`（重點與建議卡：
  分類、標題、說明與動作）、`StatValue`（數字卡）、`ShareMeter`（占比長條）、`ProgressRing`（`<progress>` 外加圓環；遮罩用 `closest-side`，
  環寬就是 `thickness`）、`TabStrip`（分頁與右側工具）、`InfoTip`、`ScrollRegion`（`position: relative`，裡面的隱藏標籤不會撐寬頁面）、`SideSheet`、
  `JobIcon`（無外框，載入前是圓角底色）、`GameIcon`。各頁面只組合這些元件，不再各自寫按鈕、表格與數字的樣式。
- 成員編號：`memberNumbers` 依同一戰鬥所有嘗試的成員，以坦克、治療、輸出，再依職業縮寫排出 1–n，所以同一個人在每一次嘗試都是同一個號碼
  （報表內的玩家編號不變，只換顯示）。
- 時間軸是一張卡片：標題列放說明、全隊／成員選單與右上的區間輸入；游標旁浮出時間、團隊 DPS、Boss HP、死亡與敵方詠唱，取代原本的讀數列；
  敵方詠唱只畫在軌道上，不再另列清單。區間統計是一張含職業圖示與占比長條的表。
- 分析程式與報表型別在 1.3 都沒有改動，報表雜湊與 1.2 相同。

### 職業檢查（1.4）

- 使用者決定：全部 21 個戰鬥職業都要做。三份紀錄在 100 級有 9 場以上的只有 PLD、MCH、SGE、RPR、WHM、SAM、DRG、WAR、RDM、BLM；
  其他職業只用合成案例驗證，頁面與支援表標示「未以實際紀錄驗證」。先做有資料的職業。
- 規則只適用 100 級（同 xivanalysis）；同步等級顯示不適用。來源是 xivanalysis 的職業模組（MIT），逐條抄成 `rotation/jobs.ts` 的規則，
  不自動解析 TSX，因為各模組有自己的過濾與調整。每個職業先寫正常、失誤、不應提示三種測試，再寫規則。
- 增益視窗（`rotation/windows.ts` 的 `checkWindows`，對應 BuffWindow 與 ExpectedGcdCount／ExpectedActions／ExpectedActionGroups）：
  - 視窗是玩家身上該狀態的一段（`EffectUptime.spans`，相連的合併）；只看玩家自己的施放（不含寵物），時間是 `SkillRow.times`。
  - 視窗結束那一毫秒的施放不算，除非規則標 `sameTimestamp`（會用完層數的增益，例如安魂祈禱）。
  - 應打 GCD 數 = min(N, ⌈(視窗長 − 停機 − 250 ms) ÷ GCD 長度⌉)，有層數的增益不扣 250 ms；GCD 長度用 `estimateGcdMs`，算不出來用 2.5 秒。
  - 與 xivanalysis 不同（不應提示的情況）：視窗內停機時間從應打 GCD 數扣掉；玩家倒地的視窗、以及增益還沒到期場次就結束的視窗只列出、不計入。
- PLD：戰逃反應（8 GCD；瀝血劍、悔罪、信念之劍、真理之劍、英勇之劍各 1；王權劍、贖罪劍、祈告劍、葬送劍、聖靈 3 下；榮耀之劍、償贖劍、厄運流轉、調停各 1；
  不算深仁厚澤）與安魂祈禱（由絕對統治給予；悔罪、信念之劍、真理之劍、英勇之劍各 1；聖靈、聖環在 Divine Might（狀態 2673）下不算；停機後不到一個 GCD 時各少 1）。
- 引擎另外支援：由技能開始的視窗（`fromCast`，xivanalysis TimedWindow，如巨龍狂血由武神槍開始 20 秒）、只允許特定 GCD
  （`gcds.allowed`，AllowedGcdsOnly；其他 GCD 記為「不該用的 GCD」）、寵物技能（`pets`）、依狀態結束計數的群組
  （`statusEnds`，MCH 整備以 Reassembled 消耗計，從爆發藥內第一個 GCD 起算），以及每個群組的 `adjust`（拿到視窗開始時間、
  名目時間、視窗內與上一個視窗的施放）。
- 有實際資料的職業規則（都抄自 xivanalysis）：
  - DRG：戰鬥連禱、猛槍、巨龍狂血各 8 GCD 與同一組技能；龍炎衝在上一個視窗用過、且整個視窗都在冷卻時不要求（DfdTracker）。
  - RPR：神秘環（開場 15 秒內只要求一半，向上取整）、夜遊魂衣（視窗最後一毫秒也算）、爆發藥（交錯 2 次，開場 1 次）。
  - SAM 明鏡止水（3 個斬擊 GCD，其他算不該用）；SGE 活化（用 GCD 治療消耗）與爆發藥；RDM 魔元化（7.3 以前；6 個 GCD）。
  - WHM、WAR、MCH、PLD 的爆發藥視窗（Medicated，狀態 49，30 秒；開場 10 秒內 WHM 多要一次 Dia、MCH 只要 5 發 Blazing Shot）。
  - BLM 的三連詠唱要詠唱時間資料，先不做；RDM 鼓勵沒有評估項目，也不做。
- 沒有 100 級實際資料的職業（只有合成測試，面板標「未以實際紀錄驗證」，名單在 `VERIFIED` 之外）：
  - GNB 無情（9 GCD；xivanalysis 拿毫秒的 GCD 跟 2.47 比，所以烈牙一律要求 1 次；終結之心在視窗內有血壤
    或終結之心時才要求）與爆發藥；DRK 嗜血（3 GCD）、血亂（連段或 Impalement 共 3 下）與爆發藥；
  - MNK 紅蓮極意（11 GCD）與義結金蘭（10 GCD），六合星導腳算兩個 GCD；紅蓮極意裡的冥想與 Form Shift 只在停機時允許；
  - NIN 百雷銃（7 GCD，天地人加 1；結印不算 GCD；開場少一次雷遁之術、可用一次強甲破點突）；PCT 星空構想裡不該用加色魔法；
    SMN 灼熱之光裡要用灼熱之閃；VPR 祖靈降臨、蛇靈氣（由施放開始 30 秒）與爆發藥；AST 占卜與爆發藥；
  - DNC 技巧舞步（由技巧舞步結束施放開始 20 秒；舞步不算 GCD；基本連擊算不該用）；BRD 三團輔重疊時（`all`，
    7 GCD 固定要求，軍神的讚美歌結束後的效果裡有 2 個 GCD 時加 1；紛亂箭以輝煌箭或影噬箭之後的消耗計）、
    該效果本身（5 GCD）與三個團輔各自（8 GCD）。
  - AST 抽卡與占卜（`rotation/ast.ts`，xivanalysis AST Draw 與 Divination 的 ExpectedCardsEvaluator、LightspeedEvaluator）：
    開場前的卡算已抽、還沒出（所以開場第一次抽卡若沒先出卡就算覆蓋）；抽卡週期 60 秒（55 秒冷卻加 5 秒對齊占卜），從 0 起算，
    每次抽卡累計超過可用時間的部分，場次結束再加剩餘可用時間減 7.5 秒；少抽 = 累計 ÷ 60 秒取整（負數記 0）；應得卡數 =
    ⌈(場長 − 15 秒) ÷ 60 秒⌉ + 1。死亡清掉手上的卡。占卜視窗取引擎的視窗，[開始, 結束) 內由這位占星放在 10 開頭玩家身上的
    太陽神之衡（3887）或戰爭神之槍（3889）算出卡（目標 2），光速（841）在視窗內出現或消失算有用（整段都在的不算，照原碼）。
    xivanalysis 的 Lightspeed 模組只調整詠唱時間，沒有評估。三份紀錄沒有 100 級 AST 的完整場次，只有合成測試，面板標未驗證。
  - MNK 身形與震腳（`rotation/mnk.ts`，xivanalysis MNK Forms、PerfectBalance、Bookending、Revolution）：同一毫秒先施放、再死亡、
    再依紀錄順序的 26/30（ACT 把身形與震腳的狀態行記在施放之後）。Forms 只在取得身形後、移除前看 GCD（原碼的 hook）；震腳視窗由 3 層的 26 開，
    層數遞減的 26 不另開；移除時若剛好滿持續時間（資料 30 秒）就結束，否則 20 秒後或下一個必殺技結束；其間的身形 GCD 與演武分別計數。
    Nadi：同一種重複取得算溢出，死亡清空，場次結束時依溢出數與手上的 Nadi 算少的夢幻鬥舞；場次結束後的死亡不算。
    驗證：private/mnk-expect.py（自己解析 xivanalysis 資料、自己讀 26/30 與層數）與 mnk-check.mjs，跑法 private/review/run-mnk.sh：
    07 的 100 級 MNK 一場（14 次震腳），64 KiB 與 4097 B 都 0 筆不一致；10、11 沒有完整的 100 級 MNK 場次。改壞一列報 1 筆；
    狀態排在施放前、死亡不清 Nadi、每行震腳都開新視窗的突變報 1、1、14 筆。這位玩家開場連用真空波，xivanalysis 算 Nadi 溢出（4 次，少 2 次夢幻鬥舞）。
    只有一場實際資料，面板標未驗證。
  - DNC 舞步（`rotation/dnc.ts`，xivanalysis DirtyDancing 與 HitTarget、CleanDance、Footloose、ZeroStep 評估）：舞步從標準舞步或技巧舞步開始，
    到收尾（施放即結束，ACT 的施放行就是傷害行）、下一次舞步、死亡或場次結束；收尾的 hit 為否算沒打中；應有時間 = 1.5 秒 + 每步 1 秒 + 1 秒，
    超過場次結束或落在停機（代替無敵）就不要求完整收尾。三份紀錄沒有 100 級 DNC 的完整場次，只有合成測試，面板標未驗證。
  - DRK 掠影示現（`rotation/drk.ts`，xivanalysis EsteemWindow 與 EsteemUsageEvaluator，100 級）：玩家身上每次取得 Scorn（3837）開一輪，
    到下一次 Scorn 或場次結束（沒有持續時間）；只數寵物施放。五個技能各一次為完整，吸血深淵、暗影鋒、血濺（及 Flood、Carve）少的可用多打的補。
    最後一輪常被場次結束切短，頁面標「最後一輪」但照原規則判定。驗證：private/drk-expect.py（自己的 xivanalysis 解析、03 寵物主人、Scorn 26 行）與
    drk-check.mjs（private/review/run-drk.sh）：07 的 100 級 DRK 一場 5 輪，64 KiB 與 4097 B 都 0 筆不一致；改壞一列報 1 筆、改成 20 秒視窗報 5 筆。只有一場，面板標未驗證。
  - BRD 三團輔重疊時，伶牙俐齒的應有次數 = 視窗內玩家自己的施放打到的不同敵人數（至少 1；xivanalysis adjustExpectedBarrageIronJawsCount）。
    為此 `PlayerCast.enemies` 記下一次施放各行打到的非玩家目標（去重、依首次出現），`SkillRow.enemies` 依施放順序放；快速路徑與解碼路徑共用
    castTracker，兩者一致（隨機紀錄快照已更新）。三份紀錄沒有 100 級 BRD，只有合成測試。
  - 沒有移植的模組與評估見下方「xivanalysis 模組盤點」；
    SCH 沒有視窗規則；BLM 的火階段循環與三連詠唱另外移植，見下。
  - 時間軸範圍輸入框顯示起點向下取整、終點向上取整的秒數，和範圍統計用的整秒區間一致。
  - 07 紀錄裡 DRK、MNK、PCT 各一場 100 級，也放進 Python 比對（34 個視窗，0 筆不一致），但只有一場，仍標未驗證。
- 與 xivanalysis 的差異：團隊增益的視窗取自玩家身上的狀態，不分來源；同職業兩人時會合併（三份紀錄沒有這種情況：
  每個戰鬥連禱、猛槍、神秘環視窗開始前 622–668 ms 內都有自己的施放）。
- 驗證：private/rotation-expect.py（自己讀 03 行判斷職業與等級、自己的 GCD 估計、倒地區段與每條規則，輸入沿用已驗證的施放、
  狀態、死亡、停機與詠唱條期望檔）與 rotation-check.mjs，跑法 private/review/run-rotation.sh：三份紀錄 64 KiB 與 4097 B
  都 0 筆不一致（68、786、387 個視窗）；改壞一列報 1 筆，四個程式突變（拿掉龍炎衝調整、開場判斷、明鏡止水最後一毫秒、
  允許清單少一個、上限群組改成下限）各報 35、12/9、75、78、8 筆。WAR、MCH 與 RPR 的爆發藥在三份紀錄裡沒有出現，只有合成測試。
- 實際紀錄中最常少的：戰逃反應內王權劍連段（228 次）與調停（175 次）；戰鬥連禱內的武神槍（38/42 個視窗，常在增益生效前就用掉）；
  神秘環內的收割（200 次）。

- 連擊（共用檢查，`rotation/combos.ts`，xivanalysis core Combos）：`scripts/gen-combo-data.mjs` 用 xivanalysis 自己的 applyLayer 把 ACTIONS root 套上 7.3 以前的
  修補層（`scripts/xa-data.mjs`，esbuild 打包）後產生 `combo-data.ts`（165 個技能：起手、接在哪些技能後、結束、breaksCombo、onGcd）。依施放順序判斷：連擊中間用起手技或接錯招算中斷，
  沒有連擊卻用後段算沒接上，沒打中敵人的連擊技能算沒打中，上一個連擊 GCD 之後超過 30 秒算逾時（逾時那一刻前 1 秒內有停機就不算），
  死亡清掉連擊。只看打到敵人的施放（xivanalysis 讀傷害事件）。SAM：明鏡止水期間非起手技不需要連擊，明鏡止水本身會中斷進行中的連擊
  （已逾時時記為逾時）；RDM：魔元化與讀條開始會中斷。只做 100 級。
  - 與 xivanalysis 的差異：明鏡止水最後一個 GCD 和狀態移除同一毫秒，仍算在明鏡止水內（xivanalysis 的事件順序也是如此；
    遊戲的連擊旗標證實有吃到連擊）。
  - 驗證：private/combos-expect.py（自己解析 xivanalysis 資料、自己的施放與命中、明鏡止水區段、讀條配對）與 combos-check.mjs：
    三份紀錄 64 KiB 與 4097 B 都 0 筆不一致（20、287、138 個問題）；改壞一列報 1 筆，拿掉停機寬限的突變報 274/147 筆。
  - 對照遊戲的連擊旗標（效果 1B 的 0x100）：約 5,900 個連擊後段中，我們判為正常的都有旗標；判為問題卻有旗標的只有 8 個
    （PLD 4、RDM 2、DRG 1、WAR 1；原因沒有逐一查）。
- 自己的狀態行（`source-act/src/status-events.ts`）：summarizeLog 依視窗保留來源是玩家的每一行 26/30（目標不限，含敵人身上的
  DoT），規則同其他視窗清單（行在視窗內、時間在 [start, end+500]）；位元組快速路徑因此不再略過「來源是玩家、目標是敵人」的 26/30。
  報表每列帶 `statusEvents`（相對視窗開始的時間、是否在自己身上、層數）。Node 計時與上一個 commit 相比沒有變慢。
- 觸發效果（共用檢查，`rotation/procs.ts`，xivanalysis core Procs）：`scripts/gen-proc-data.mjs` 讀 xivanalysis 各職業繼承 Procs
  的模組（trackedProcs、PCT 的技能清單與一次吃多個觸發），狀態與技能 id 取自套上 7.3 修補層的資料（例：WAR 原初的解放
  stacksApplied 3、RDM 魔法劍術 3），寫成 `proc-data.ts`（17 個職業 70 個觸發）。效果獲得時開窗，移除時關窗；用掉的次數少於
  stacksApplied 算過期，效果還在時又獲得一次算覆蓋（mayOverwrite 的除外）；比 stacksApplied 少層的 26 是用掉一層，不是新的觸發。
  一次施放只吃最早打開、且能吃的那一個（PCT 繪靈幻景期間的法術可以繼續吃下一個）；停機時的施放不吃觸發。結束在倒地（25 行前
  2.5 秒內或倒地到復活之間）、停機或場次結束的不算過期。RPR 的絞決效果提高 2.3 秒內重複獲得不算（照 xivanalysis）。
  - 只列 xivanalysis 會回報的種類：模組的建議（全部觸發）、問題表（未隱藏的種類）、清單（全部觸發）或點名該狀態的計數。
    因此 RPR 的虛無／交錯收割效果提高與勾刃不列（每次夜遊魂衣結束都剩一個，會變成大量「過期」）；沒回報的觸發仍參與「吃哪一個」。
  - 與 xivanalysis 的差異：xivanalysis 每個模組各自判斷「一次只吃一個」；同一職業的不同模組沒有共用技能，因此合併成一個職業
    計算結果相同。RDM 的顯貴衝擊預備在兩個模組都有，合併後只要任一個回報就回報。無敵（invuln）不做：紀錄裡沒有敵人無敵狀態。
  - 倒地時觸發效果的 30 行比 25 行早約 2 秒（10、11 兩份紀錄各有 26 與 39 個落在 25 行前 1.75 到 2.25 秒），因此用 2.5 秒。
  - 驗證：private/procs-expect.py（自己解析 xivanalysis 模組、資料與修補層，自己讀 26/30，施放、視窗、死亡、復活、停機取自其他
    預期檔）與 procs-check.mjs：三份紀錄 64 KiB 與 4097 B 都 0 筆不一致（15、188、258 列）；兩邊推得的觸發表 70 列完全相同；
    改壞一列報 1 筆；拿掉倒地提前量的突變報 202/293 筆。絞決效果提高的 2.3 秒規則與「一次吃多個」在紀錄裡碰不到，由單元測試抓（兩個突變都會失敗）。

- 持續傷害（共用檢查，`rotation/dots.ts`，xivanalysis core DoTs 與 Statuses.getUptime）：`scripts/gen-dot-data.mjs` 讀各職業繼承
  DoTs 的模組（trackedStatuses、清單規則的需求與目標，預設 95%，DRG 與 SAM 90%），持續時間取自套上 7.3 修補層的資料，另記上
  這個狀態的技能（statusesApplied，供顯示名稱），寫成 `dot-data.ts`（AST、BLM、BRD、DRG、SAM、SCH、SGE、WHM）。只看自己放在
  40 開頭敵人身上的 26/30。每個敵人：上到移除算覆蓋，最後沒移除的算到最後一次續上加資料的持續時間，都切在場次內；覆蓋率除以
  場次長度後對上過的敵人取平均。再上一次時，資料持續時間減去距上次的時間（大於 0 的部分）算提早續上，每個敵人四捨五入成每分鐘
  毫秒後相加。需求把各狀態的覆蓋率相加（BLM、SGE 的兩種互斥 DoT），規則取需求平均（BRD 兩個 DoT）。
  - 照 xivanalysis：敵人無法選取的時間不扣（xivanalysis 只扣無敵，紀錄裡沒有）；小怪活得短，會把平均拉低很多（1210 的
    WHM 有 3 到 4 個敵人的場次天輝約 20%，只有 BOSS 的場次約 78%）。
  - ACT 每上一次 DoT 寫一行 26，到期或移除才寫 30（1210：天輝 297 次施放、291 行 26、61 行 30），與 FFLogs 的 apply/refresh/remove 相同。
  - 驗證：private/dots-expect.py（自己解析模組、資料與修補層，自己讀 26/30，視窗與玩家取自其他預期檔）與 dots-check.mjs：
    三份紀錄 64 KiB 與 4097 B 都 0 筆不一致（7、108、72 列）；兩邊推得的規則表相同；改壞一列報 1 筆；拿掉每個敵人四捨五入的
    突變報 46/27 筆。沒移除的 DoT 算到哪裡在紀錄裡碰不到，由單元測試抓。

- BLM 火階段循環（`rotation/blm.ts`，xivanalysis 7.3 BLM RotationWatchdog、Gauge 與各評估項目，100 級才做）：
  - 量譜：照 Gauge 的施放與命中規則重播星極火、靈極冰、Umbral Heart、悖論與 Astral Soul（7.2 起沒有計時，只會因死亡、靈極冰時用火焰或星極火時用暴雪而中斷）；
    通曉不影響循環，不重播。大火焰在火苗狀態（165）期間施放不吃 Umbral Heart。xivanalysis 的施放與命中是兩個時間點，這裡都放在 21 行的時間，
    先算施放再算命中；「命中」是這次施放對敵人有傷害。
  - 每輪從大暴雪、星靈移位、中暴雪與高階中暴雪施放開始（上一輪沒有動作、星靈移位時在靈極冰、靈極冰未滿三層時不切），3 個動作以下算太短、不評估；
    結束時敵人都無法選取、或是最後一輪，算停機或最後一輪：不要求超火焰與耀星。死亡直接標死亡；元素中斷而期間有 15 秒以上的停機改標停機。
  - 期望次數照 adjustExpectedActionsCount：超火焰由進入星極火時的 Umbral Heart 與 MP（冰階段有三層冰時的冰系魔法或三次靈極魂就算滿 MP，
    否則取進入星極火後第一個 GCD 與滿三層後第一個 GCD 行上的 MP 較大者）算出，悖論扣一次，有魔泉加 6（11 進位成 12），每個火光扣 3；
    絕望與耀星照原式，包括 xivanalysis 在魔泉前火光那段讀「最後一個火光」而不是「魔泉前的火光」的寫法。評估順序與優先度照原檔，
    錯誤只留最高的一個；頁面只列優先度高於「太短」的循環，最後一輪加註。
  - 與 xivanalysis 的差異：開場的大火焰（有時連高階雷電）記在 ACT 開戰的 260 行之前，視窗裡看不到；超火焰、絕望、耀星只能在星極火中施放，
    所以第一個元素相關施放是這三個時，這一輪視為在視窗開始時已是星極火三層（xivanalysis 從 FFLogs 看得到預唱）。拿掉這條，1211 有 7 個開場被誤報
    超火焰未滿層。無敵與無法行動都用敵人都無法選取的時段代替（xivanalysis 的無敵預設也包含無法選取；無法行動的狀態清單是產生檔，不在原始碼裡）。
  - 驗證：private/blm-expect.py（自己解析資料與修補層的 ID、超火焰 MP 與詠唱時間，自己用 XIVAPI 7.3 的冷卻群組 58 判斷 GCD，自己讀第 34 欄 MP
    與火苗的 26/30；施放、視窗、死亡、停機取自其他預期檔）與 blm-check.mjs（private/review/run-blm.sh）：1211 的 9 場 100 級黑魔（同一人）共 118 輪，
    64 KiB 與 4097 B 都 0 筆不一致；1207 是同步等級、1210 沒有黑魔，都是 0 列。改壞一列報 1 筆；拿掉開場預唱、MP 減 1、每次滿三層都更新時間的突變報 7、2、73 筆。
    火苗不吃 Umbral Heart 在紀錄裡碰不到（突變 0 筆），由單元測試抓。1211 的結果：死亡 7、元素中斷 1、超火焰未滿層 1、靈極冰中大火焰 1、魔泉先於絕望 1、
    冰中悖論沒用 6、絕望不足 4、耀星不足 8、整輪沒有火 1，其餘 88 輪沒有問題。結束在滅團的最後一輪也會要求絕望（照 xivanalysis），頁面標「最後一輪」。
- BLM 三連詠唱（`blmTriplecast`，xivanalysis BLM Triplecast：BuffWindow、SAME-TIMESTAMP 與 InstantCastUsageEvaluator）：視窗從三連詠唱狀態（1211）
  出現到移除；資料裡這個狀態沒有持續時間，所以沒有移除就到場次結束，視窗開著時再出現不另開（層數減少時 ACT 會再寫 26）。視窗只收 xivanalysis 資料裡
  在 GCD 上、詠唱時間大於 0 的 13 個黑魔技能，略過火苗期間的大火焰與即刻詠唱（167）期間的施放。視窗中第一個收進來的大暴雪：施放前星極火三層算沒有增益，
  一、二層算持平，其他算有增益（量譜取自火階段循環的重播）。三連詠唱狀態還在時又施放三連詠唱算覆蓋。
  - ACT 把三連詠唱、即刻詠唱、火苗的 26/30 記在施放的同一毫秒、施放行之後，所以同一毫秒先算施放再算狀態：三連詠唱本身不會被當成覆蓋自己，
    用掉最後一層的施放仍在視窗內。
  - 驗證：blm-expect.py 的 T、O 列（自己解析黑魔資料檔的 onGcd 與 castTime，自己讀 26/30）與 blm-check.mjs：1211 共 47 個視窗（40 個 3 發、5 個 2 發、
    1 個 1 發、1 個被覆蓋而延長成 5 發），大暴雪有增益 2、沒有增益 5，覆蓋 1；64 KiB 與 4097 B 都 0 筆不一致。改壞一列報 1 筆；
    狀態排在施放前、不略過即刻詠唱、不略過火苗的突變報 53、1、10 筆。

### xivanalysis 模組盤點（7.3，1.4）

逐一列出 xivanalysis 每個職業的 modules（不含 index、DISPLAY_ORDER、ActionTimeline、常數與資料檔），標出本專案的對應。BLU、BST 不在支援範圍。
已移植 = 照該模組的規則重算並有測試；近似 = 用本專案的通用模型涵蓋同一件事，規則不同；略過 = 刻意不做（附原因）；未移植 = 還沒做；
支援 = 只調整其他模組的輸入或只畫時間軸，本身沒有評估。

共通類別（每個職業都依此判定，下面各職業不再重複）：

- 已移植：Combos（combos.ts）、Procs 類（procs.ts，所有繼承 core Procs 的模組，含 RDM 五個、VPR 三個、WAR Infuriate、WHM 兩個、GNB Continuation、RPR Harpe）、
  DoTs 類（dots.ts：AST Combust、BLM、BRD、DRG Debuffs、SAM Higanbana、SCH、SGE、WHM）、Gauge 類（gauges.ts 的量譜重播，例外見下）、
  Defensives（含 BRD／MCH Mitigation、SMN RadiantAegis；defensiveUses）、Weaving（badWeaves）、AlwaysBeCasting（gcdIdle）、
  Tincture：AST、BRD、DRK、GNB、MCH、PLD、RPR、SGE、VPR、WAR、WHM。
- 近似：CooldownDowntime、OGCDDowntime、GeneralCDDowntime、oGCDs、oGCDCharges、Cooldowns → 通用冷卻延遲 cooldownUses（每個 20 秒以上的技能都看，
  不照各模組的追蹤清單、首次使用時間與允許停機）。
- 支援：CastTime、Fuka、Swiftscaled、GreasedLightning、IncreaseAttackSpeed（GCD 長度由 estimateGcdMs 從紀錄推算）、BLM Elements、
  PetTimeline（MCH QueenTimeline、SCH Pets）、AST ArcanaTracking、MNK MasterfulBlitzStatistics、RiddleOfWind 模組本身、PCT Inspiration、
  RDM Embolden、SAM Hagakure、VPR Snaps、AST Lightspeed（這幾個沒有建議或評估輸出）。
- 已移植（1.4 共用規則，apps/web/src/jobs/common/，鍵 `common.<規則>.*`，私有檢查 `common:<規則>`，三份紀錄 64 KiB 與 4097 B 皆 0 筆不一致）：
  AoEUsages、AoE、AoEChecker、MultiHitSkills（aoe.ts，14 個職業、60 個技能的目標數門檻；青龍那場 BLM 的單體 Flare 與兩體 Freeze 重現）；
  Swiftcast（swiftcast.ts，RDM 短詠唱與 PCT Rainbow Bright 例外；死亡或停機中沒用不算）；Utilities 與 DisengageGcds（utilities.ts，
  GNB、WAR 之外也算 PLD 投盾與 DRK 傷殘，只看可行動時間；不設目標，只給 minor 估計）；Interrupts（interrupts.ts：23 行配對 20 行，
  ReportRow.cancels；目標至多 1 次，2 次 medium、5 次 major，同 xivanalysis 門檻）；Positionals（positionals.ts：21/22 旗標最高位元組是
  傷害加成百分比，和 00 行文字逐筆相符；判定 miss 時排除基礎加成不同的情況，因此 RPR 打對方向但未強化的 10% 不算 miss，與 xivanalysis 不同）；
  Overheal（overheal.ts：清單目標有效治療 65%，即溢補 ≤ 35%；HoT 無法歸屬來源時標為缺資料；護盾新上與覆蓋由狀態區間估計）。
  細節與證據：private/jobs/common-*-report.md。

各職業（只列共通類別以外的模組）：

- AST：已移植 Divination（視窗、出卡、光速）、Draw；未移植 DroppedDefensives、EarthlyStar、Helios（Horoscope）、Macrocosmos、Synastry。
- BLM：已移植 RotationWatchdog、Triplecast（含 InstantCastUsageEvaluator）；未移植 Thunder（模組自己的建議；DoT 覆蓋率已由 dots.ts 涵蓋）、Leylines、HotBlizzard3Info。
- BRD：已移植 BuffWindows（三團輔重疊、軍神的讚美歌、三個團輔、爆發藥）；略過 Coda、Repertoire、SoulVoice（量譜靠隨機觸發，無法由紀錄重建）；未移植 DriftingEa。
- DNC：已移植 Technicalities 視窗（GCD 與技能數）、DirtyDancing 的舞步評估；略過 Gauge（隨機觸發）；
  未移植 Technicalities 的 PooledFeathers、TimelyDevilment、LateStandard 評估，以及 DirtyDancing 的標準舞步與舞伴覆蓋率（95%）。
- DRG：已移植 BattleLitany、LanceCharge、BloodOfTheDragon；未移植 Buffs（Power Surge 覆蓋率）、Tincture。
- DRK：已移植 BloodWeapon、Delirium、EsteemWindow（100 級）；未移植 DarkArtsLost、Darkside、MPUsage、SaltAndDarkness。
- GNB：已移植 NoMercy（NotesEvaluator 的規則併入視窗）；未移植 GnashingFang、Lionheart、SonicBreak。
- MCH：已移植 Tincture（含 Reassemble 消耗）；未移植 Drift、Hypercharge、Reassemble（模組本身）、Wildfire、YassQueen。
- MNK：已移植 RiddleOfFire 與 Brotherhood 的 GCD 數、Forms、PerfectBalance（含 Nadi）、Bookending、Revolution；略過 Chakra（量譜靠爆擊）；
  未移植 RiddleOfFire 的 BlitzEvaluator 與 RiddleOfWindEvaluator、Brotherhood 的 Drift 與 Missed 評估。
- NIN：已移植 KunaisBaneWindow；未移植 KunaisBaneUsage、Kassatsu、Ninjutsu、Raiju。
- PCT：已移植 StarryMuse；未移植 Tincture。
- PLD：已移植 FightOrFlight、Requiescat；未移植 Confiteor、RoyalAuthority。
- RDM：已移植 Manafication（7.3 以前）；未移植 Dualcast、MeleeCombos。
- RPR：已移植 ArcaneCircle、Enshroud；未移植 DeathsDesign、Drift（Gluttony）、Executioner、HarvestMoon、Reaver。
- SAM：已移植 Meikyo；未移植 Buffs（Fugetsu、Fuka 覆蓋率）、Sen、Tincture。
- SCH：沒有視窗模組；未移植 Aetherflow（模組自己的建議；量譜重播用自己的規則）、Tincture。
- SGE：已移植 Zoe；未移植 Kardia。
- SMN：已移植 SearingLight；未移植 Summons、Aetherflow、Physick、Slipstream。
- VPR：已移植 Reawaken、SerpentsIre；未移植 Buffs、SerpentsTail、Vices。
- WAR：未移植 SurgingTempest（覆蓋率）。
- WHM：未移植 Thinair。

### 1.4 範圍與分析架構（計畫）

使用者在 2026-12-16 擴大 1.4 的範圍，盤點只是起點。1.4 要完成三件事：統計正確、共用的職業分析架構，以及全部 21 個戰鬥職業的 xivanalysis 模組與檢查規則。
出發點是兩個問題：玩家想知道哪裡可以改善，以及 ACT 紀錄能證明什麼。比對的目標不是湊出 xivanalysis 或 FFLogs 的數字，因為兩者的來源、版本與定義可能不同。
有差異時要寫明原因，並說明哪一邊有紀錄可以佐證。

回歸案例：1211 紀錄第 9 場青龍（視窗起點第 354836 行，649.5 秒，基準 2fd4bbc）。使用者的截圖與查核數字如下，每項都要判斷實際機會，不能直接照抄：

- 停機：目前只偵測到 1:06–1:33。2:38–3:13 八個人的 GCD 長空檔重疊。紀錄中，159.4 秒 青龍 4000ABD8 的 261 BNpcNameID 改變，接著詠唱雲蒸龍變（159.7–183.7 秒）；
  青之大蛇在 159.5 秒變成 ModelStatus 0；4000ABBA 到 186.3 秒才由 34 變回可選取；186.2 秒大蛇被 04 移除，191.6 秒出現新的大蛇。
  現在的停機只讀 34，沒有解碼 261、04、23，所以抓不到這段。全隊停手只能當線索，不能當證據。
- 分母：BLM 運轉率 87%、空轉 84.235 秒，xivanalysis 是 91.12%、15.31 秒，另有取消 6.24 秒。PLD 87%、86.271 秒，xivanalysis 是 91.63%、34.14 秒，另有插入過多 2.81 秒。
  冷卻可用次數目前按全長計算。PLD 償贖劍與厄運流轉各 18/22（對照 18/19），絕對統治 10/11（10/10），聖光幕簾 4/8（4/6），壁壘 1/8（1/7）。
- PLD：王權劍後續的贖罪劍 20/20、祈告劍 18/20、葬送劍 18/20，合計 93.33%；Divine Might 19/26（聖靈 16、聖環 3），兩個目標 94%。
  戰逃反應少 4 個 GCD；三下組、能力技、核心組各缺 11/17/1。若把 10:37 被截尾的那一輪算進去，是 14/20/1，與對照相同。
  安魂祈禱 10 輪正確、忠義溢出 865、插入過多 1 次都吻合。戰逃 18/20 裡有幾次晚了 9–15 秒，要分開「有用」與「準時對齊」。
- BLM：悖論覆蓋 3 次（2:12、2:28、5:41）；ACT 23 取消 4 次（5:38 大暴雪、7:18 大暴雪、7:19 超暴雪、9:10 耀星），不推定取消原因。
  少絕望 1、靈極魂 3（uptimeSouls 已算但沒有顯示，先核對停機）、AoE 誤用 2；最嚴重的錯誤不能蓋掉其他問題。
  DoT 74.7%（對照 100%），要核對每個目標的存活時間、無敵、浪費的時間與小怪。火循環 2:28、5:03、6:50 三輪吻合。

使用者決定（2026-12-16）：照下面的架構改；主要分母用可行動時間，另附全長算法的數字與差異原因；解碼 23、04 與 261（261 只讀敵人的 ModelStatus、BNpcNameID，並回報速度變化）。

架構（由第一性原理推導，尚未實作）：

1. 事實層（source-act）：照紀錄順序提供施放（21/22）、取消（23，待解碼）、狀態（26/30）、敵人生命週期（03/04，以及 261 的 ModelStatus、BNpcNameID，待解碼）、
   可選取（34）、詠唱（20）、死亡、MP 與 HP。同一毫秒的先後照行號，各規則不自行另訂順序。
2. 共用計算層（web，與職業無關）：
   - 時間範圍：每場 [開始, 結束]；結束時還沒跑完的週期標成截尾，同時列出「含截尾」與「不含截尾」兩種數字。
   - 不可行動區段：玩家倒地；沒有可打的敵人（生命週期、可選取、無敵狀態、轉場）。每段附原因與信心（有紀錄佐證或只是推測）。
     所有分母都用同一個函式取得「可行動時間」：運轉率、空轉、插入過多、取消、冷卻可用次數、DoT 與增益覆蓋率。另外保留全長的數字，方便和 xivanalysis 對照。
   - 冷卻機會：每個技能（或共用組）從第一次可用開始（開場偏移），依等級、特性、充能、減 CD 建模；在可行動時間內累計可用次數；
     「有用到」和「準時」分開算（延遲幾秒）；保留技能與防禦技能另有使用機會的定義。
   - 資源帳：量譜、觸發、層數與狀態一律用「產生／消耗／過期／覆蓋」事件記錄，每一筆都帶時間，可以跳回時間軸。
3. 職業規則層：每條規則宣告式地寫成資料加小函式，輸出 Finding，不直接產生畫面。
4. Finding 契約：職業、規則 key、嚴重度（重大／中等／輕微）、時間或區段、依據（事件參照）、影響（少幾個 GCD 或估計的威力）、
   下次怎麼做（訊息 key）、信心（已驗證／估計／缺資料）、達成數與機會數、對應的 xivanalysis 模組。缺資料時不給建議，只列出缺什麼。
5. 呈現層：個人頁列出職業的目標清單與達成率，按嚴重度與影響排序的具體建議，次要問題可以切換顯示；每條建議都附時間、依據、影響、下次怎麼做，
   並能跳回時間軸。時間軸要補完整技能順序、GCD 延遲明細、23 取消、資源與狀態軌道、技能圖示與局部放大。現有 playerAdvice（死亡、空轉、傷害冷卻）併入 Finding。

已完成（事實層第一步）：decodeActEvents 解碼 04（remove-combatant，與 03 同格式）、23（cancel：來源、十六進位技能編號、名稱、紀錄的原因）
與 261（combatant-memory：Add／Change／Remove、id，只讀 ModelStatus（十進位，32 位元，紀錄裡有 1073743872）與 BNpcNameID（十六進位））；
三種不再算未知種類。驗證：private/lifecycle-expect.py（自己的切欄與規則）與 lifecycle-check.mjs（private/review/run-lifecycle.sh）：
三份紀錄 64 KiB 與 4097 B 都 0 筆不一致、0 個 invalid-fields（07：307／452026／3214 行，10：599／43894／1629，11：653／33122／788，依 23／261／04）；
改壞一列報 1 筆。快速路徑還沒有讀這三種紀錄。

- ModelStatus（查證：private/review/modelstatus-research.md）：是遊戲物件的 RenderFlags（0x118，FFXIVClientStructs；OverlayPlugin 稱 0 可見、2048 未載入、16384 隱藏），
  只表示模型與名牌有沒有畫，不代表可選取。OverlayPlugin 自己算的 IsTargetable 與 ObjectStatus 不寫進 261。三份紀錄約 68,000 下玩家命中，目標的 ModelStatus 全是 0；
  沒有命中落在敵人 25 之後或最後一次 34 為 00 時；有 17 下落在 04 之後（07 的 TEA 大量移除後又加回）。BNpcNameID 在 1211 的 335 次變化都在 44 HP 的輔助物件上，
  雲蒸龍變是輔助物件 4000ABD8 詠唱的，不是青龍 4000ABBA。
- 停機規則候選（研究結果，尚未實作）：被打過的敵人都「尚未出現（03／Add 之前）、已死（25）、已移除（04 且之後沒有加回）或最後的 34 是 00」時算停機。
  青龍那場得到 66.0–93.1 與 153.5–186.3 秒，所有 21 場青龍都有約 32.7 秒的第二段；三份紀錄 82 個視窗內都沒有命中落在這些區段裡。
  被打過的敵人之外，凡是曾經 34 = 01 的敵人也都不在時標「已證實」，否則標「可能」（例：07 的英雄的掠影、后型自走人偶可選取卻沒人打）。
  ModelStatus 只把區段開頭提早約 0.8 秒，所以停機不需要 261。
- 停機（已實作）：targetableTracker 另收 40 開頭的 03（出現）、25（死亡）、04（移除；之後同一 id 又有 03 的不算）；03／04 帶主人的 40 id 是玩家寵物
  （卡邦庫爾、小仙女），從那一行起 34 與生命週期都略過。downtimeSpans：被打過的敵人都「還沒出現、已死、已移除或最後的 34 是 00」時算停機，
  同一毫秒的行一起套用；區段內若有沒人打過、但曾經 34 = 01 的敵人可被選取，標「可能」並列名稱（WindowReport.downtimeLikely），否則已證實。
  快速路徑解碼 04，03 與 25 原本就經過解碼器；23 等取消分析用到時再接；261 不進快速路徑（使用者決定）。
  驗證：private/downtime-expect.py（自己的規則與寵物判斷）與 downtime-check.mjs（private/review/run-downtime.sh），三份紀錄 64 KiB 與 4097 B
  都 0 筆不一致：07／10／11 為 22／22／18 段、218.8／636.9／537.5 秒，全部已證實（先前標「可能」的都是寵物）；改壞一列報 1 筆。
  青龍第 9 場得到 66.0–93.1 與 153.5–186.3 秒。下游比對（gcd-idle、cooldown、defensive、rotation、combos、procs、BLM、MNK、DRK）改讀新停機後都 0 筆不一致；
  各 runner 改用 $TMPDIR，不再讀 /tmp 裡舊規則的停機檔。運轉率的分母（第一個到最後一個 GCD）還沒有扣停機，留給共用分母那一步。
- 瀏覽器檢查（使用者在 garchomp 開的分頁，1211 第 8 次通關，舊版 dist）：頁面各區都有內容。可疑數字列入回歸線索：WHM DoT 27.1%、BLM DoT 69.5%、
  WAR 猛攻「轉好後閒置 307.5 秒」、RPR「靈魂有 20 的使用找不到來源」、PLD 戰逃少 6 GCD。

工作順序：(1) 統計正確（停機模型、23 取消、共用分母、冷卻機會），以回歸案例為驗收；(2) Finding 契約、建議排序與介面；
(3) PLD、BLM 照上面的案例完成；(4) 其他有 100 級實際紀錄的職業（MCH、SGE、RPR、WHM、SAM、DRG、WAR、RDM），
再做只有合成資料的職業（GNB、DRK、MNK、NIN、PCT、SMN、VPR、AST、DNC、BRD、SCH）。
每個職業、每條規則都在「xivanalysis 模組盤點」追蹤五項：實作、顯示、測試（正例／反例／不該警告／邊界）、實際紀錄交叉核對、有意的差異；缺資料的列出限制。
盤點補上原本漏列的 Tincture：BLM、DNC、RDM、SMN 也直接用 core Tincture（只有表格，沒有評估）。

### 介面語言與技能名稱（1.1）

- 介面用 vue-i18n（Composition API）。zh-TW 是原文，打包在主程式裡，也是缺字時的備援；zh-CN、en、ja 第一次選用時才載入（各自一個小 chunk，仍在 precache 內）。
  頁面等選定語言的訊息載入後才掛載，不會先閃一下別的語言。`html lang` 與 `document.title` 跟著換。
- 預設跟隨瀏覽器：`navigator.languages` 依序找第一個支援的語言；zh-TW、zh-HK、zh-MO 與 zh-Hant 用繁中，其他 zh 用簡中，都不符合就用繁中（假設：
  使用者多半在繁中服）。頁尾「語言」只有選定語言時才寫入 localStorage（`locale`），選回跟隨瀏覽器就刪除；其他分頁透過 `storage` 事件同步。
- 切換只換文字與數字格式，報表不重算，選取的場次、個人頁、區間與游標都保留。數字、時間用 `Intl` 依語言格式化。
- 分析模組不產生文字：`timelineGaps` 回傳訊息代碼（gap._），量譜規格只有 key（名稱在 gauge._），`playerGauges` 的 missing 是 `{ key, level }`，
  `cursorInfo` 的詠唱與上一個施放帶技能編號。`CooldownUse.names` 是各技能紀錄裡的名稱。報表的死前經過與敵方詠唱多帶 `actionId`，
  拿掉這兩個欄位後報表雜湊與先前相同。
- 技能名稱：`scripts/gen-name-data.mjs` 把每種語言的 Action 表（所有有名稱的列，約 4 萬到 4.5 萬筆）寫成 `apps/web/public/names/<語言>-<內容雜湊>.json`
  與 `name-files.ts`。繁中、簡中取自 thewakingsands/ffxiv-datamining-tc、-cn 的 Action.csv，英文、日文取自 XIVAPI v2（來源與版本寫在 name-files.ts）。
  頁面只抓目前語言的檔案（約 1 MB），由 service worker 在第一次使用時快取（`action-names`，CacheFirst，不在 precache 內）；
  載入前或查不到時顯示紀錄裡的名稱。技能表、個人軌道、冷卻、防禦技能、死前經過、敵方詠唱與游標說明都用 `actionName`。狀態名稱仍是紀錄裡的名稱。
  三份繁中紀錄裡 597 個玩家技能名稱都和繁中檔一致，所以繁中畫面除了未使用的防禦技能（以前顯示英文名稱）以外不變。
- 譯文：zh-CN、en、ja 是草稿，頁尾標示「譯文待審稿」，由獨立的 Codex 審稿。i18n.test.ts 檢查四種語言的 key 與預留位置一致、沒有 vue-i18n 的連結字元 `@`，
  而且只有帶數量呼叫的訊息才有複數形式（vue-i18n 會去掉 `|` 兩側的空白，所以複數形式不能以空白開頭）。
- 驗證：繁中畫面在新舊版逐字比對（團隊總覽、玩家 1、玩家 2，含 title 與 aria-label），差異只有語言選單、技能名稱來源說明與防禦技能的繁中名稱。
  Codex 審稿三輪（最後一輪 Another round: no）。審稿也改正了繁中原文的量譜名稱（天龍眼、風纏、魔猿／盜龍／猛虎功力）、鬥氣說明的「義結金蘭」，
  以及個人軌道「另有 N 個…」指向個人分析的說明。

### 多場趨勢（1.2）

- `fightTrends`（apps/web/src/trends.ts）把地區編號與主要目標名稱相同、有傷害摘要的時段視為同一戰鬥，跨檔案、跨進出地區依開始時間排序，
  只保留兩次以上的戰鬥。每次帶序號與主要目標剩餘 HP（進度的最後記錄值），整體帶最佳滅團與第一次通關的序號。
  理由：同一地區可能有多個首領（例如水晶塔），只看地區會把不同首領混在一起；只看一次進出又看不到跨天、跨檔案的開荒。
- 團隊總覽在主要事件後列出「同一戰鬥的各次嘗試」：開始、時長、結果與剩餘 HP 條、團隊 DPS、死亡次數；目前這次反白，按序號切換。
- 驗證：三份紀錄有兩場戰鬥符合（至尊亞歷山大 3 次，第 3 次通關；青龍 21 次，最佳滅團剩 2.1%，第 20 次通關），
  和另一支 Python 依地區與目標重新分組的結果相同。遠端 Chrome 用三次嘗試的合成紀錄檢查切換、語言與 320px。
- 假設：首領換名或換編號的轉場仍以最後被打的最大 HP 敵人為主要目標（progress.ts），三份紀錄沒有反例。

### 爆發對齊（1.2）

- 爆發清單（使用者決定用 xivanalysis）：`scripts/gen-burst-data.mjs` 讀 xivanalysis（commit 9ff56fb）各職業繼承 BuffWindow、RaidBuffWindow、
  MuseBuffWindow 的模組，取它們的 buffStatus，再加上所有職業共用的強化藥（Medicated，核心 Tincture 模組），寫成 `burst-data.ts`。
  狀態與技能資料套上 7.3 以前的修補層；唯一的變化是魔元化（Manafication）持續時間從 15 秒改成 30 秒（7.01 層，7.38 遊戲說明也是 30 秒）。
  這個時間只在狀態從沒出現在玩家身上時才用，三份紀錄每名玩家的爆發結果改前改後相同。
  不收：吟遊詩人的軍神的讚美（跟著軍神的讚歌走）、黑魔法師的三連咏唱與武士的明鏡止水（充能整場都在用）、賢者的活化（治療）、
  赤魔法師給隊友的那一份鼓勵，以及青魔法師、BST 這兩個限定職業。戰士、機工士、武士、學者、白魔道士與賢者在 xivanalysis 沒有爆發時段模組，只檢查強化藥。
  每個狀態另外對應同名的技能編號（狀態名稱去掉結尾的 ed 也算），讓頁面用目前語言顯示名稱。
  狀態若從沒出現在玩家身上、但玩家用過同名技能（忍者的介毒之術是上在敵人身上的減益，狀態資料只收玩家身上的狀態），
  就用施放時間加上 xivanalysis 的持續時間推算時段，頁面註明是推算。xivanalysis 自己也把敵人身上的同一狀態算進這個時段。
- `burstCheck`（burst.ts）：團隊增益時段是玩家身上團隊增益（party-buffs.ts）的時段合併而成，同一組團隊增益不跟自己比（連禱不算連禱，鼓勵兩個編號算同一組）。
  每個爆發狀態列出用了幾次、有幾個團隊增益時段和它重疊，以及沒重疊的時段與時段內的團隊增益。陣亡時段碰到的時段、戰鬥最後 10 秒才開始的時段不算。
  強化藥一次 30 秒、冷卻 270 秒，不可能每個時段都對上，所以每次分開看：和團隊增益重疊多久，沒重疊時列出開始時間最近的團隊增益。
  同步到 100 級以下不檢查（部分爆發技能還沒學會）。
- 理由：先試過逐次看每次爆發有沒有和團隊增益重疊，但冷卻 60 秒的技能（嗜血、戰逃反應、猛槍）每隔一次本來就在團隊增益外，會有一半誤報；
  改成以團隊增益時段為準，只問每個時段有沒有用上。
- 實測：1207 的次重量級 4 通關，DRK、MNK 每個時段都對上，PLD、PCT 各漏一個；1210、1211 的青龍開荒裡，團隊增益本身就錯開
  （神秘環在 131、257 秒，戰鬥連禱飄到 215、339 秒），所以沒對上的時段後面列出當時的團隊增益，讓使用者分得出是誰錯開。
- 限制：玩家身上的狀態不分來源，別人給的同名狀態也會算成自己的爆發（例如兩個占星術士）；三份紀錄沒有這種情況。

### nDPS 與 rDPS：增傷 % 類團隊增益（1.2 第一步）

- 數值（使用者同意）：xivanalysis 沒有增益效果數值，遊戲狀態說明也沒有數字，所以取自遊戲技能說明（XIVAPI v2 ActionTransient，
  7.3 最後一版 7.38，版本 3309dd1cf84f989d）：占卜 6%、鼓勵 5%（赤魔法師自己身上那份只加魔法傷害，7.3 是 5%；技能說明是 7.4 改成 10% 之後的版本）、神秘環 3%、義結金蘭 5%、灼熱之光 5%、星空構想 5%，
  技巧舞步 1–4 步為 1/2/3/5%、光明神的最終樂章 1–3 首為 2/4/6%。狀態行不寫步數與樂章數（三份紀錄沒有舞者與吟遊詩人可查），假設是滿的。
  表在 source-act/src/damage-buffs.ts。
- `buffShareTracker`（damage-buffs.ts）跟著 26/30 記錄每位玩家身上的增傷增益與來源（同一種增益只算一個，較新的 26 取代較舊的；30 只有來源相同才結束），
  在 summarizeLog 兩條路徑把每筆計入摘要的傷害拆開：當下的增益讓傷害乘上 Π(1+b)，多出的部分依 ln(1+b) 分給各來源（與套用順序無關），
  自己給自己的留在自己。赤魔法師自己的鼓勵只套用在魔法傷害：傷害種類取 21/22 效果旗標的 16–19 位元，5 是魔法
  （紀錄裡赤魔法師的飛刺是 72xxxx 穿刺、魔回刺是 75xxxx）。每個時段輸出每個對象的 external（別人加給你的）與 given（你加給別人的），與摘要用同一套時段與寬限規則。
- 報表每列多 external、given，時段多 givenOutside（不在名單上的來源）。nDPS = (傷害 − external) ÷ 時長，rDPS = (傷害 − external + given) ÷ 時長，
  分母與 DPS 相同。
- 暴擊、直擊類（第二步，使用者同意的算法）：戰鬥連禱 312 +10% 暴擊率、戰鬥之聲 8D +20% 直擊率（同樣取自技能說明）。每個時段每位玩家的自身機率
  = (暴擊或直擊次數 − 這段期間增益加的機率總和) ÷ 命中數，只算沒有必定出現該結果的命中（見下一項），暴擊至少 5%、上限 95%；
  結果放在 BuffShareWindow.rates。暴擊的那一下，增益機率合計 X、自身機率 p、倍率 m = 1.35 + p，增益合起來擁有這一下暴擊多出部分的 X ÷ (p + X)，
  換成等效倍率 g = m ÷ (1 + p ÷ (p + X) × (m − 1))，每個增益的權重是 ln(g) × 自己的機率 ÷ X；直擊同理用 m = 1.25。沒暴擊或直擊的那一下不分給這類增益。
  權重和 % 類一起決定多出的傷害 amount − amount ÷ e^(權重和) 怎麼分。暴擊倍率 1.35 + 暴擊率來自同一屬性同時決定兩者（基礎 5% 時是 1.4 倍）。
  驗證例（Codex 審查找到的舊公式反例，現為測試）：基礎 10%＋連禱 10%、20 次 145 與 80 次 100，應歸屬 450；先前把比例乘進 ln(m) 的寫法給 491.7。
- 必定暴擊、直擊（使用者選擇以遊戲說明列表）：7.38 技能說明寫「Delivers a critical (direct) hit」的 15 個技能（狂魂、混沌旋風、蠻荒崩裂、盡毀、
  雪月花系列、奧義斬浪、全金屬爆發、流星舞、重錘敲章等），以及讓戰技必定暴擊（直擊）的狀態：狂暴、原初的解放（只限裂石飛環、地毀人亡）、
  整備、龍劍，以及 Opo-opo Form／Perfect Balance（震腳）／Formless Fist（只限連擊、破壞神腳、猿舞連擊的魔猿加成）。狀態按技能命中時是否在身上判斷，
  需要戰技的用 action-data 的 GCD；只承認這一下確實出現的結果。紀錄裡整備、龍劍、原初的解放的 30 都排在那一下之後（同一毫秒或差 1 ms）。
  這些命中不算進自身機率；遊戲說明寫增益機率會轉成傷害，所以權重是 ln(1 + 增益機率 × (倍率 − 1))。
  三份紀錄在 Opo-opo Form 與震腳下 34 次連擊類全暴擊，不在這兩種狀態下的 15 次只有 4 次。
  三份紀錄估出的暴擊率 16–24%；坦克與補師沒有任何直擊，直擊率是 0。
- 敵人身上的減益與單體增益（第三步）：介毒之術 F09／10CF（受到傷害 +5%）、連環計 4C5（受到暴擊 +10%）記在敵人身上，
  命中那個敵人的傷害才算，歸給施放者；位元組路徑的 26/30 原本一遇到非玩家目標就跳過，現在放行這三個 id（兩條路徑測試一致）。
  單體增益：太陽神之衡 F2F、戰爭神之槍 F31（7.38 說明：對應職能 6%，其他 3%；職業取自 03，坦克與近戰吃太陽神之衡，未知職業算 6%）、
  標準舞步結束 71D／839（假設 2 步 5%）、進攻之探戈 721（暴擊、直擊 +20%）。這些部分另計在 BuffShareRow.single。
  三份紀錄只有 1207 有連環計（4 次）與卡片（各 6 次），舞伴、介毒之術、進攻之探戈只有合成測試。
- aDPS（依 FF Logs 定義，只扣單體增益，團隊增益與敵人減益保留）= (傷害 − single) ÷ 時長；成員表在 DPS 後列 aDPS、nDPS、rDPS。
  FF Logs 說明頁對自動請求回 403，定義取自其搜尋摘要；cDPS 不做。
- 驗證：private/buffshare-expect.py（自己的時段、傷害、歸屬與狀態處理，不共用程式）與 buffshare-check.mjs 比對三份紀錄，
  位元組路徑與 decodeOnly、64 KiB 與 4097 B 都 0 不符（61/12/9 個時段，104/96/72 列，自身機率 200/96/72 列，含 single 欄）；改壞一列得 1 個不符。
  32 個有摘要的時段，加總 (傷害 − external + given) + givenOutside 與總傷害的相對誤差最大 2×10⁻¹⁶。報表拿掉新欄位後雜湊（含每個中間快照）與基準相同。

### 全團傷害與減傷（1.2，使用者選擇）

- 資料：scripts/gen-mitigation-data.mjs 讀存下的 XIVAPI v2 Status 表（7.38，版本 3309dd1cf84f989d），依遊戲狀態說明分三類寫入
  source-act/src/mitigation-data.ts（376 個）：t「Damage taken is/are reduced」、「reducing damage taken」或以「(Magic) defense … is/are increased」開頭
  （異想的幻光等；Codex 審查找到漏掉的這類）；s「is/are nullifying (preventing) damage」（護盾）；
  d「Damage dealt is reduced」或以「Physical and magic damage are reduced」開頭（放在敵人身上）。說明寫「nearby party members」的光環本身不算。
  xivanalysis 沒有減傷數值與分類，所以不用它。
- raidwideTracker（raidwides.ts）：t、s 類只看玩家身上的（任何來源）；d 類只看玩家放在非玩家身上的。26 開始、時長或同來源的 30 結束；
  同一狀態再次施加時前一段在那一刻結束、另起一段，所以刷新前的時間點仍查得到（Codex 審查找到的錯：原本直接覆寫）。
  敵方招式＝21/22 行的來源與 owner 都不是玩家、目標是玩家、至少一個傷害效果；依（來源、招式、序號）分組（同一次施放的行序號相同；讀不到序號的行各自一組）。
  時段規則同其他分析，但先逐行套用（行在時段內、時間在 [start, end+500]）再分組（Codex 審查找到兩個方向的邊界錯）。保留的行裡，第一行給這次命中的時間
  與那個敵人身上的 d 類狀態；每位目標的第一行給命中前 HP、最大 HP 與該行時間點身上的減傷；傷害加總保留的行。只輸出命中至少 3 人的組。位元組路徑的 26/30 對非玩家目標放行 d 類 id，兩條路徑測試一致。
  紀錄裡 8 人全中的組有 262/275 個（1210/1211），依序號分組比依時間分組乾淨。
- 報表（apps/web/src/raidwides.ts）：只算成員（摘要列），命中至少 max(3, ⌈成員 × 0.75⌉) 人才列為全團傷害；每筆列時間、招式、命中人數、平均傷害、
  最低剩餘 HP（命中前 HP − 傷害，除以最大 HP）、各減傷涵蓋人數（敵人身上的算全部命中者），沒有任何一項涵蓋至少一半命中者時標「無減傷」。
  團隊總覽在主要事件後列表，時間按鈕把時間軸對到前後 5 秒。狀態名稱用紀錄裡的名稱（紀錄語言），沒有時用資料的英文名。
- 驗證：private/raidwides-expect.py（自己的時段、分組、傷害解碼與狀態分類，從同一份 Status 表重新套規則）與 raidwides-check.mjs：三份紀錄、
  位元組路徑與 decodeOnly、64 KiB 與 4097 B 都 0 不符（102/374/352 組、1022/2722/2610 位目標）；改壞一位目標的傷害得 1。
  報表：70/328/316 筆全團傷害，11/21/28 筆無減傷；最常見的是均衡預後、堅角清汁、聖光幕簾。報表拿掉 raidwides 後雜湊與基準相同。
- 限制：只列狀態，不算減傷百分比與實際少受的傷害；物理或魔法減傷不分招式種類；護盾吸收量不在紀錄裡；最低剩餘 HP 不含同時的治療。
### 窄螢幕與鍵盤

- 表格外層 `.scroll` 是 inline-size 容器。檔案清單在容器窄於 480px 時改成一列一張卡片，欄名由 `data-label` 補在值前面（Modern Web Guidance 的 responsive table 做法）。
- 成員表保留橫向捲動（數字欄要對照），成員欄固定在左側；個人分析不在表內，技能表另有自己的捲動容器。
- 驗證（遠端 Chrome，320px 寬，合成紀錄）：頁面沒有橫向捲動；Tab 依序經過檔案、地區、版本、顯示名稱、清除、場次、玩家、
  回看按鈕、顯示選單、時間游標、區間輸入，每個都有可見的焦點框並捲到畫面內；Enter 開啟個人分析，回看按鈕把焦點移到時間軸標題並設定游標與區間。
- 1.3 起寬表格都包在 `ScrollRegion`（有名稱的 `section`，`tabindex="0"`）：Safari 不會讓捲動容器取得焦點，所以只用鍵盤的人原本捲不動。
  Biome 不允許非互動元素有 tabindex，這一處以單行註解略過該規則。

### 共用游標

- 圖表、敵方詠唱、無法選取、團隊增益與個人軌道共用一條時間游標：滑鼠或觸控移動，或選取時間軸後用方向鍵（Shift 一次 10 秒，Home/End 到頭尾）。
  `[`、`]` 以游標位置設定區間起點與終點，Esc 清除區間。時間軸是 `role="slider"`，`aria-valuetext` 就是讀數。
- `cursorInfo(window, who, ms)`（report.ts）給出這一秒的 DPS（全隊或所選玩家）、主要目標這一秒結束時的 HP、正在詠唱的敵方技能、
  有人身上有的團隊增益，以及所選玩家最近一次施放。切換顯示的玩家時游標與區間保留；換場次時清除。
- 回看建議的按鈕把游標放在該段開頭。

### 插入能力技

- `badWeaves(skills, deathOffsets, downtime)` 照 xivanalysis `AlwaysBeCasting/Weaving.tsx`：相鄰兩個自己的 GCD 之間（以 21 行時間計），
  自己的能力技（XIVAPI 分類 ogcd，不含寵物與道具）超過可插數量，而且下一個 GCD 的起點比前一個的冷卻晚，才算一次。
- 可插數量依前一個 GCD 的詠唱時間（配到的 20 行 castMs，`SkillRow.castMs`）：不到 1 秒 2 個，1 到 2.5 秒 1 個，2.5 秒以上 0 個；
  冷卻（`gcdMs` 依估計的 GCD 縮放）短於 1.8 秒再少 1 個。間隔扣掉無法選取的時段，其中的能力技也不算；中間有死亡的一對略過。
- 和 xivanalysis 不同：開場第一個 GCD 之前、最後一個之後不檢查；藥水等道具不在表中，不算插入。
- 延遲 10 秒以上標為 `long`（比較可能是機制或轉場），不算入合計、不放進建議。三份紀錄共 808 處，其中 72 處是 long，卻占了 2,174 秒延遲；
  其餘延遲多在 1 到 5 秒。最長 GCD 空轉的建議若緊接一處非 long 的插入過多，會註明可能原因。
- 驗證：private/gcd-idle-expect.py 自己實作規則（讀條配對、可插數量、扣停機），gcd-idle-check.mjs 比對每列次數、延遲合計、能力技數與 long 數：
  三份紀錄在 64 KiB 與 4097 B 下 0 筆不一致；改壞一筆報 1 筆。

### 每位玩家的 GCD 長度與 GCD 起點

- GCD 起點：一般 GCD 的 21 行是生效時間；詠唱技能的 GCD 從讀條開始。`skillsOf` 為每次自己的施放找同一玩家、同一技能、
  沒用過、開始時間在施放前 castMs + 1 秒（`BAR_SLACK_MS`，滑步與延遲）以內的最晚一條 20 行，有就以它的開始時間為起點（`SkillRow.starts`），
  沒有就用施放時間。中斷的讀條沒有 21 行，不會被配到。
- `estimateGcdMs(skills, deathOffsets)` 照 xivanalysis（`speedStat.ts`）的做法：相鄰兩個 GCD 起點的間隔（中間有死亡的不算）
  依前一個技能的 `gcdMs` 換算成 2.5 秒基準，以 45 毫秒分組，取次數最多的一組（同數取先出現的）與前後各兩組的加權平均，四捨五入到 10 毫秒，
  夾在 1.5 到 2.5 秒之間；間隔少於 10 個就不估（用 2.5 秒）。xivanalysis 另外扣施法動畫鎖與職業、狀態加速；這裡沒有，結果是「含加速的實際 GCD」。
- `gcdIdle` 用估計值縮放每個技能的鎖定時間（`round(gcdMs × 估計 / 2500)`），並回傳 `estimateMs`；畫面寫出估計的 GCD 長度，估不出來時說明用 2.5 秒。
- 三份紀錄各職業的中位數：武僧 2.05、忍者 1.95、武士 2.16、舞者 2.35 秒，其他多在 2.39–2.50 秒，符合各職業內建加速。
  沒用讀條起點前，赤魔與白魔有 10 列被壓到 1.5 秒下限（連續詠唱後的瞬發讓間隔變短）；改用後 0 列低於 1.8 秒。
- 驗證：private/gcd-idle-expect.py 自己從 bars 預期檔配讀條、自己實作分組估計，private/gcd-idle-check.mjs 比對 GCD 數、空轉、跨度、略過、段數、停機與估計值：
  三份紀錄在 64 KiB 與 4097 B 下 0 筆不一致（200、96、72 列），改壞一筆報 1 筆。三份合計空轉占跨度降到 20.8%，32 列間隔太少而用 2.5 秒。

### 冷卻延遲

- `cooldownUses(skills, durationMs, dead)`（cooldowns.ts）對每個自己的技能（或共用充能的一組）、冷卻 >= 20 秒的，模擬充能：開場全滿，
  不滿時每過一次冷卻回一層，每次使用扣一層。充能全滿卻沒用的時間是「放著」（`held`、`heldMs`），扣掉 `deadSpans`（死亡到下一次復活，沒有就到場次結束）。
  最多可用次數是充能數加上場次長度除以冷卻（取整）；延遲和少用次數分開列。
- 使用時若 500 毫秒內（`READY_TOLERANCE_MS`）就會回一層，算已轉好；仍沒有充能就記為 `early`：資料與 7.3 不同，或還沒收錄的縮短效果。畫面把這些技能標成不確定。
- 自己施放 `recastReductions` 列出的技能時，正在回復的那層提早它的毫秒數；縮短讓這層回來時，回來的時間是施放當下，多出的縮短接到下一層（同 xivanalysis 的 refundPartialCooldown）。
  寵物的施放不算。
- 畫面：展開玩家的「冷卻延遲」列出放著最久的 8 項（有傷害的在前），寫出用了幾次、最多幾次、放著總秒數與最長一段；沒有傷害的技能註明可能是防禦或治療，
  值來自 XIVAPI 基礎數值的也註明。個人軌道在各技能列用淡橘色畫出放著的時段。
- 驗證：private/xa_actions.py 自己讀 xivanalysis 原始檔並和 XIVAPI 合併；private/cooldown-expect.py 用它、casts／deaths／revives 預期檔與依行號回讀的玩家 ID
  獨立模擬，private/cooldown-check.mjs 逐列比對：三份紀錄在 64 KiB 與 4097 B 下 0 筆不一致（580、987、757 列）。actions-check 也比對全部 ID 的新欄位：0 筆不一致。
  修正與縮短也在 cooldown-expect.py 裡自己寫一份（讀 XIVAPI 原始列、自己的縮短表）：仍是 0 筆不一致；改壞一列報 1 筆，拿掉縮短報 24 筆。
  `early` 合計 1、0、2 次（共 3 次，約 12,400 次使用中）；加入修正與縮短前是 1,314 次，其中 1,179 次是 Double Check／Checkmate。
  XIVAPI 原始表與 xivanalysis 原始檔存在 private/xiv（不進版本庫），重新下載的表產生的 action-data.ts 與版本庫內的逐位元組相同。
- 限制：開場一律假設全滿（不知道開打前是否用過）；共用冷卻但不共用充能的情況照 xivanalysis 的群組處理。停機時段已扣除（見上）。

### 區間統計

- 時間軸圖上拖曳（或在「區間（秒）」輸入開始與結束）選一段時間，`rangeStats` 用每秒序列重算這段的全隊與每位玩家傷害、DPS 和占比。
  區間放寬到整秒：開始往下取整、結束往上取整；最後一秒若被場次結束切短，長度只算到結束。選整場時結果等於該場彙總（合成紀錄 351,000 傷害、8,775 DPS）。
  在圖上點一下（沒拖曳）清除區間，換場次也會清除。瀏覽器以合成紀錄確認拖曳 25%–75% 得到 10–30 秒，鍵盤輸入同樣生效。

### 副本分組與通關／滅團

`decodeActEvents` 把 33 行解成 `director`（instance、command 為 8 位十六進位，data0–3 與 checksum；共 7 欄，否則留 raw 加 invalid-fields）；33 不再產生 `unknown-record-type`。
訊號依 cactbot LogGuide 第 33 行（commit 36b206c）：`40000003` Victory、`40000002` Victory (variant/criterion) 是通關；
`40000005` Fade out "(wipe)" 與 `4000000F` Fade in（指南寫的 6.2 之後滅團判定）是滅團。

`encounterOutcomes(items)`（outcomes.ts）每個場次一筆 `{ windowId, zone, visit, outcome }`：

- 場次開啟期間記下的訊號屬於該場：有勝利就是 `clear`，否則有淡出／淡入就是 `wipe`。
  原因：三份紀錄中勝利比結束 260 早 12–47 行、淡出早 1 行出現，但時間戳都比它晚（結束 260 的時間是回填的）。
- 開啟期間沒有訊號、且以 260 結束的場次，等結束後第一個訊號：時間戳 ≤ 結束 + 10 秒（`OUTCOME_GRACE_MS`，餘裕，不是擬合值）才算；
  下一場開啟、01、超時的訊號或輸入結束都讓它成為 `unknown`。被 01 切斷或未結束的場次不等待。
- `visit` 是場次開始前最後一行 01 的行號（沒有則 0）；同一 visit 的連續場次是一組，回到同一副本會另開一組。

`summarizeLog` 讓 33 行走一般解碼器（`reportKinds` 加 33），輸出 `{ type: "outcome", outcome }`，等於 `encounterOutcomes(decodeActEvents(chunks, reportKinds))`。
報表每場加 `zone`、`visit`、`outcome`；`groupWindows` 依 visit 分組並計算通關與滅團數。頁面依時段列出場次與結果標籤，
只有無傷害或無效場次的時段（野外、城鎮）預設收起，可按鈕展開；若沒有任何有傷害的時段則全部顯示。

驗證：獨立的 private/outcomes-expect.py（自己的場次狀態機、01 與 33 解析）逐場比對 windowId、地區 id 與名稱、visit 與結果，一般管線、只篩
`reportKinds` 與 `summarizeLog` 在 64 KiB 與 4097 B 下都是 0 筆不一致；把一場通關改成滅團報 1 筆。結果：1207 為 3 通關、2 滅團、56 未判定
（50 場野外空場次與 6 場水晶塔場次沒有訊號），1210 為 12 滅團，1211 為 7 滅團、2 通關，與按時間戳的分析一致。三份紀錄的 33 行（132／1162／916）全部合格。
寬限改為 0.5 秒或 4 秒結果相同：每一場都在開啟期間就有訊號，所以結束後等待的路徑只有合成測試涵蓋。分組數 20／2／3（1207 只有 3 組有傷害資料）。
報表拿掉新欄位後雜湊不變，Node 速度與 main 相同。

### 滅團進度

`bossProgress(items)`（progress.ts）每個有命中敵人的關閉場次一筆 `{ windowId, targetId, name, hp, maxHp, lineNumber }`：

- 只看場次開啟期間（依行序）的 21／22：施放者是玩家（`10` 開頭）或擁有者是玩家的寵物，目標是 `40` 開頭，HP 與最大 HP（欄位 22／23）都是十進位且最大 HP 不為 0。
- 每個目標記下最後一行的 HP 與最大 HP、第一行的名稱；最大 HP 最高者是主要目標，平手取最早出現者。
- HP 是該行效果生效前的值，所以剩餘量會高估一擊；青龍一擊約占最大 HP 的 0.01%。
- 多階段換 ID 或多個 Boss 的戰鬥可能選到已倒下的目標；三份紀錄沒有這種情況，所以未處理。

`summarizeLog` 在快速路徑上直接讀這兩欄（名稱只在目標第一次出現時解碼），輸出 `{ type: "progress", progress }`，等於 `bossProgress(decodeActEvents(chunks, reportKinds))`。
報表只在有摘要的場次加 `progress`（名稱、HP、最大 HP）；`groupWindows` 加 `bestWipe`（該組滅團中最低的剩餘比例）。
頁面在滅團標籤寫剩餘 %，組名寫「最佳」，場次摘要寫主要目標與剩餘 HP。

驗證：獨立的 private/progress-expect.py（自己的場次狀態機與欄位判斷）逐場比對目標、名稱、HP、最大 HP 與行號，一般管線、只篩 `reportKinds` 與
`summarizeLog` 在 64 KiB 與 4097 B 下都是 0 筆不一致（11／12／9 場）；改壞一個 HP 報 1 筆。主要目標：1210／1211 每場都是青龍（最大 HP 57,943,676，
小怪最多 1,521,464）；1207 是水晶塔各 Boss、至尊亞歷山大與呼嘯之劍。滅團剩餘 9.8–89.5%（1210）與 2.1–57.4%（1211）；通關前最後記下 0.1–0.4%。
隨機紀錄的等價測試與規則測試在刪掉目標前綴、施放者、寵物、最大 HP 0、最後 HP 或最大 HP 更新，或快速路徑的呼叫、欄位與名稱位置時都會失敗。

HP 曲線：`BossProgress.curve` 是主要目標從開場起每秒的 HP，取那一秒內最後一行記下的 HP，沒有新值就沿用前一秒，第一次被打之前算滿血。
計入的行和傷害時間序列相同：時間在 [開始, 結束 + 500 ms]，寬限內的行算進最後一秒；場次沒有有效結束時沒有曲線。
報表的 `progress.curve` 照傳；時間軸在 DPS 長條上畫一條白線（0–100%）。驗證：progress-expect.py 加上自己的時間解析與每秒曲線，
三種路徑在 64 KiB 與 4097 B 下都是 0 筆不一致（共 13,058 秒）；改壞曲線上一個值報 1 筆；快速路徑時間偏移 1 秒的變異會讓隨機測試失敗。
報表拿掉新欄位後雜湊不變。Node 速度慢約 10%（中位數 1210 0.53→0.60 秒、1207 1.11→1.23 秒）；先檢查目標前綴的版本沒有明顯差別，所以沒有保留。

### 施放與技能來源

- `playerCasts`（source-act/src/casts.ts）每個關閉的場次列出玩家（或玩家寵物，算給主人）的每次 21／22 施放，不論目標是誰。
  一次施放從 target index 0 的行開始；同一來源之後 index 大於 0、sequence（第 42 欄，1–8 位十六進位）相同的行併進該來源最近的施放。
  三份 3.0.3.7 紀錄中，同一來源連續同一 sequence 的每一段都從 index 0 開始（35781、31451、15725 段，與 index 0 的行數相同）；sequence 會重複出現，所以不能單靠 sequence 分辨。
- 每次施放記下第一行的時間與行號、目標數（不含 E0000000）、對非玩家目標的傷害（和 `playerDamage` 同樣的數字）與對任何目標的治療。
  各行和傷害一樣，要在場次內（依行號）且時間落在 [start, end + 500 ms] 才算；全部行都不算的施放不列出，施放時間取第一個算進來的行。
- 連擊（`combo`）：施放的某一行帶效果類型 1B 且旗標有 0x100 時記為成功的連擊後續步驟（`isComboFlag`）。這不是文件寫的規則，是從三份紀錄觀察到的：
  1B 的值是連擊起手技的 ID（例如分裂彈 0xB32），起手技只有 1B、成功的後續步驟是 11B；後續步驟沒有 1B 的施放（例如 321 次凶殘裂中有 4 次），
  同一行也沒有量表效果（3E），也就是斷了連擊。量表重建（見下）用它判斷連擊才有的量表增加。
  private/casts-expect.py 自己判斷連擊並多寫一欄：一般與快速路徑、64 KiB 與 4097 B 都是 0 筆不一致（1,498、3,229、2,023 次連擊）。
- `summarizeLog` 同一趟輸出 casts 項目，等於 `playerCasts(decodeActEvents(chunks, reportKinds))`；快速路徑多讀第 42 欄，非十六進位的 sequence 當成 -1（不合併）。
- 報表每列多 `skills`：依（技能、是否寵物）彙總次數、傷害與治療，傷害多的在前。展開玩家時先列技能表（次數、傷害、占比、治療），再列狀態覆蓋率。

驗證：private/casts-expect.py（自己的分行、場次、解碼與合併規則）逐筆寫出每次施放，一般與快速路徑在 64 KiB 與 4097 B 下 0 筆不一致
（13780、31101、27381 次施放，892、2927、2510 次多目標），過濾模式也是 0；改壞一筆報 1 筆。
快速路徑的每位玩家施放傷害加總和同一趟的彙總列完全相同（200、96、72 列）。隨機測試加入 AoE 第二行與各種 sequence，三個快速路徑突變（玩家目標算入傷害、
sequence 一律相同、漏加傷害）都會失敗。Node 上 86 MB 約慢 10–20%（0.54–0.77 秒對 0.66–0.71 秒，起伏大）。

### 敵方詠唱（20）

- `decodeActEvents` 把 20 行（LogGuide NetworkStartsCasting）解成 `cast-start`：來源、技能 ID 與名稱、目標、詠唱時間（秒轉毫秒，非純數字為 `undefined`）；共 12 欄，ID 不是十六進位就保留原樣並報 invalid-fields。
  20 不再算未知類型，所以報表的 diagnostics 計數會少掉這些行。
- `castBars`（cast-bars.ts）每個關閉的場次列出場次內（依行號）且時間在 [start, end + 500 ms] 的 20 行，不分敵我。`summarizeLog` 一律交給解碼器處理 20 行（每份紀錄約五千行），輸出 bars 項目。
- 報表每場多 `enemyCasts`（40 開頭的來源）：距開場時間、來源名稱、技能名稱、詠唱長度。時間軸圖下方畫橘色詠唱條，
  同一來源名稱的同名技能在 0.5 秒內開始的合併成一條（`mergeCasts`，標 ×數量；1210 紀錄 233 次詠唱合成 103 條），重疊的往下排，最多 6 行（1.3 起最多 4 行，不再另列文字清單，游標浮窗列出當下的詠唱）。

驗證：private/bars-expect.py（自己的場次與 20 行檢查）三份紀錄在一般、快速、過濾路徑與 64 KiB、4097 B 下 0 筆不一致（2916、4690、5802 條，其中敵方 427、2168、2079），
改壞一筆報 1 筆。詠唱時間用十進位四捨五入比對，全部相同。玩家自己的詠唱條保留在資料中，個人軌道還沒用到。

## 瀏覽器報表（第一個切片）

- `apps/web/src/report.ts` 的 `buildReport(chunks)` 串起 `decodeActEvents`、`attributeActionEffects` 與 `summarizeWithJobs`，回傳凍結的 `{ windows, diagnostics }`。
  每場有開始時間、長度（未結束為 `undefined`）、狀態、總傷害、DPS 與列；每列有玩家編號、職業縮寫、傷害、DPS 和占比。diagnostics 目前只計數。
- 角色名稱：`playerNames`（names.ts）在 03 行給玩家 ID（10 開頭）非空名稱、且和該 ID 上一個名稱不同時輸出一列；`summarizeLog` 同一趟輸出 name 項目。
  報表的 `names` 是玩家編號到最新名稱的對照。頁面預設只顯示編號，勾「顯示角色名稱」才換成名稱（表格、死亡、時間軸、區間統計），選擇不儲存。
  驗證：private/names-expect.py 三份紀錄 770、588、40 列（每個 ID 都只出現一個名稱），一般與快速路徑在 64 KiB、4097 B 下 0 筆不一致（比對名稱雜湊）。
- 玩家以編號顯示，依第一次出現在彙總列的順序編號。`buildReport(chunks, players)` 可傳入同一個 actor ID 到編號的 Map，讓多份檔案沿用編號。頁面不顯示 ID 與角色名稱；切換顯示名稱尚未實作。
- `report.worker.ts` 在 Web Worker 內用 `FileReaderSync` 每次讀 4 MiB，逐段交給同步 generator，讀完一段回報已讀位元組。主執行緒不解析檔案，記憶體也不隨檔案大小成長。
  取消時直接終止 Worker，不會發布半成品；換檔時舊 Worker 晚到的訊息會被丟棄。這一版直接用 `postMessage`，還沒用 Comlink。
- 頁面接受選取或拖入一份或多份檔案（見下方「多檔匯入與格式辨識」），列出所有場次並預設選第一場有彙總的場次。沒有玩家傷害或時間無效的場次會寫出原因，不顯示 0。
- 時間以瀏覽器所在時區顯示，不是紀錄本身的時區。

三份真實紀錄在 Node 上執行 `buildReport`，場次（61、12、9）、狀態、列數（200、96、72）與玩家數（32、8、8）都和已驗證的 `summarizeWithJobs` 一致，每場占比加總為 1，0 筆未知職業。

另用 browserless Chrome（CDP，透過 agent-browser）載入建置後的頁面，餵入合成紀錄（1.2 MB，3 場、8 名玩家）：三場的狀態、DPS 與總傷害和 Node 結果相同，
空場顯示原因，320px 寬沒有水平捲動。78 MB 的合成紀錄顯示讀取進度，讀到一半取消後回到初始畫面，之後也沒有遲到的結果；完整讀完 180 場約 12 秒。
經使用者同意，三份真實紀錄也在同一個瀏覽器中載入：場次數為 12、9、61，與 Node 相同。

速度（同一個遠端瀏覽器，從選檔到畫面出現場次）：一開始 86、75、356 MB 分別約 5.4、4.8、8.4 秒（每 100 MB 6.6、6.7、2.5 秒）。
加上解碼改寫與類型篩選後，Worker 單獨跑 86 MB 約 2.2 秒，但整頁仍要 5.1 秒。原因是每 1 MiB 回報一次進度、頁面就重繪一次：
在這個 CPU 很少（四個 Worker 並行時每個都慢 2.5 倍，約 1.6 核）、以軟體繪圖的瀏覽器裡，重繪會搶走 Worker 的 CPU。
改成最多每 200 ms 回報一次後，整頁是 2.8、2.3、3.9 秒（每 100 MB 3.4、3.2、1.1 秒）。Node 上 86 MB 約 1.7 秒。
改用 `summarizeLog` 並把讀檔切片從 1 MiB 改成 4 MiB 後，五次量測的中位數是 0.60、0.67、1.28 秒（每 100 MB 0.70、0.89、0.36 秒），
瀏覽器 Worker 產生的報表 JSON 和 Node 的 SHA-256 相同。這台瀏覽器的量測起伏大，75 MB 那份最快 0.31 秒、最慢 1.04 秒。
Node 上暖機後每 100 MB 約 0.3 秒，一般管線約 2.5 秒。剩下的時間主要花在逐行找換行（每行一次原生 `indexOf`）和讀檔（4 MiB 切片讀 86 MB 約 0.1 秒）。
百分比文字有固定最小寬度，所以每列的占比長條起點相同（瀏覽器實測 1210 和 1207 紀錄各只有一個起點）。沒有彙總的場次在清單中以虛線、半透明顯示，並標上「無傷害」或「無效」；1207 紀錄是 50 個標示、11 個正常。

### 報表中的狀態覆蓋率

- `summarizeLog` 同一趟也輸出 `{ type: "uptime", uptime }`，內容等於 `statusUptime(decodeActEvents(chunks, reportKinds))`（`reportKinds` 是 `summaryKinds` 加 26、30）。
  26／30 行同樣直接從位元組讀，解碼器的檢查一項不少（11 欄、十六進位欄位、整行 UTF-8、時間戳；duration 用和 `Number()` 相同的值，超過 15 位數就交回解碼器）；
  目標不是玩家的行不影響結果，讀到目標欄就停。狀態機與 `statusUptime` 共用（`uptimeTracker`）。
- 團隊增益清單是 cactbot `ui/jobs/buff_tracker.ts` 中 `partyOnly: true` 的項目（commit 36b206c78a6615bbedfaa9e0b74be24e0d2a9175，與職業縮寫同一版），
  其 `gainEffect` 經 `resources/effect_id.ts` 換成 ID：312、511、4D7、71E、8D、B94、E65、4A1、756、A27、A8F（`packages/source-act/src/party-buffs.ts`，授權同 `third-party/cactbot/LICENSE`）。
  cactbot 追蹤的敵人身上減益（連環計、搶劫、毒盛）不是玩家狀態，不列入。名稱用紀錄裡 26 行寫的名稱（繁中伺服器就是繁中），repo 不存名稱。
- 每場表格在 DPS 後面加上這場有出現的團隊增益欄，順序同 cactbot 清單，格內是該玩家的覆蓋率，沒有就是「—」。
  預設每個 cactbot 項目一欄（`mergedBuffs`，用群組聯集），511（給隊伍）和 4D7（施放者自己）合成一欄「鼓勵」，欄名取該項目第一個出現的 ID 的名稱。
  兩種欄數不同時表格上方出現「依原始 ID 分欄」的勾選框，勾選後改成每個 ID 一欄（`partyBuffs`），同名的欄名附上 ID。選擇只在這次頁面中有效，不儲存。
- 點選玩家會在下一列展開他這場所有狀態的覆蓋率（包含食物、姿態、減益），依覆蓋率排序，團隊增益以強調色標示。明細一律依原始 ID，同名的團隊增益附上 ID（例如「鼓勵（4D7）」）。
  這場的隊伍成員即使沒有傷害也列在表中（0 DPS），可以展開看覆蓋率。
- 表格不換行、超出寬度時可左右捲動；360px 寬時頁面本身沒有水平捲動。

### 報表中的死亡

- 每場多一個 `deaths`，依行號排列，每筆是 `{ player, offsetMs, source, afterEnd }`。`offsetMs` 從場次開始起算，結束後的死亡會超過場次長度。
  `source` 是敵人（紀錄裡寫的名稱）、另一位玩家（編號），或沒有來源（`E0000000` 或名稱空白）。
- 結束後的死亡在該場的彙總之後才讀到，所以 `buildReport` 讀完整份檔案才把死亡接到各場。玩家編號照舊先依彙總列出現的順序，
  只出現在死亡裡的玩家排在所有彙總列的玩家之後，因此原有的編號不變。
- 表格在 DPS 後面加「死亡」欄，表格下方列出每筆死亡的時間（分:秒.十分之一秒）、玩家與職業、來源，結束後的死亡標「結束後」。
- 每筆死亡有「死前經過」按鈕，展開回放表：距死亡秒數、技能（DoT／HoT 寫「持續傷害」「持續回復」）、來源（玩家以編號顯示）、傷害與治療、命中前 HP 與百分比。
  傷害大於等於命中前 HP 的列以粗體加「≥ HP」標示；同時有幾擊都可能被標，因為 HP 是生效前的值。回放裡才出現的玩家編號排在死亡之後。
- 三份紀錄的報表拿掉 `deaths` 後 JSON 雜湊與上一版相同；死亡筆數 34、128、82，分布在 5、12、9 場。
  在遠端瀏覽器用合成紀錄（4 名玩家，場次內 1 筆、結束後 2 筆死亡，其中 1 筆沒有來源）確認欄位與清單，390px 寬沒有水平捲動。

驗證：三份紀錄在 64 KiB 與 4097 B 下，`summarizeLog` 的覆蓋率與 `statusUptime`（已對獨立 Python 驗證）逐項深度比對 0 筆不一致，傷害部分也仍是 0 筆；
報表去掉新欄位後的 JSON 雜湊和加入覆蓋率前完全相同。合成測試的 300 份隨機紀錄加入了各種 26／30 行，故意改壞 duration、名稱欄、欄數或獲得／失去的判斷都會失敗
（改掉 15 位數的退回不會失敗：覆蓋率只用四捨五入到毫秒的 duration，兩種讀法在這裡結果相同）。

速度：同一個遠端瀏覽器今天整體比先前慢；同一時段量舊版（沒有覆蓋率）與新版 Worker，1207 是 2.3–2.6 秒對 2.2–2.4 秒，1210 是 0.57–0.78 秒對 0.72–0.81 秒，差距在量測起伏內或約 10%。
頁面另外多花的時間主要是進度重繪，進度回報間隔從 200 ms 改成 500 ms。最終五次中位數 0.80、0.69、2.29 秒（每 100 MB 0.92、0.92、0.64 秒），瀏覽器報表 JSON 與 Node 的 SHA-256 相同。

加入合併欄與隊伍成員後：三份紀錄的群組列與獨立 Python（private/status-uptime-expect.py 自己的清單與聯集）在 64 KiB 與 4097 B 下 0 筆不一致（110、192、144 列），改壞一列報 1 筆；
`summarizeLog` 與一般管線（含群組與 11）深度比對 0 筆不一致。這些紀錄裡沒有玩家同一場同時有 511 和 4D7，跨 ID 聯集只有合成測試涵蓋。
報表去掉 `mergedBuffs` 後 JSON 雜湊與上一版相同。遠端瀏覽器五次中位數 0.74、0.63、1.62 秒（每 100 MB 0.86、0.83、0.46 秒），瀏覽器報表與 Node 的 SHA-256 相同。

### 多檔匯入與格式辨識

- `readHeader(bytes, complete)`（source-act/src/header.ts）讀檔案開頭：可解析的 ACT 行數、無法解析的行數（不含未知類型與欄位不符），
  外掛版本（253 行 `FFXIV_ACT_Plugin Version:`）、語言與地區設定（249 行 `Selected Language ID:`、`Region:`，取最後一個）。最後一個換行之後可能是被切斷的行，除非 complete，否則不讀。
- Worker 一次收到一批檔案與目前的玩家編號，依序處理：先讀前 64 KiB 交給 `readHeader`。可解析的行多於無法解析的行才當成 ACT 紀錄、讀完整份；
  否則回報「不是 ACT Network 紀錄」並跳過。每份讀完就送出報表與更新後的玩家編號，頁面立刻顯示這份的場次，下一份繼續讀。
- 頁面：新選的檔案加在清單後面，同名、同大小、同修改時間的檔案略過，同一批依檔名排序（ACT 以日期命名）。讀取中可以再加檔，等目前這批讀完再讀。
  「停止讀取」終止 Worker，留下已讀完的檔案，移除還沒讀完的；「清除全部」也重設玩家編號。
- `groupFiles(reports)` 把每份檔案的場次各自分組（一組不跨檔案），再依開始時間排序；每場帶 `file`、`index`（檔內第幾場）與 `key`（`檔案:windowId`）。
  場次跨過一天以上時，分組標題加上日期；多份檔案時標題註明第幾個檔案。
- 地區與遊戲版本可以手動更正：地區預設「依紀錄」（外掛設定，Global 顯示國際、TraditionalChinese 顯示繁中），版本由使用者填寫，紀錄裡沒有遊戲版本。
  更正只存在這次頁面的記憶體裡，分析還不使用；頁面上有說明。外掛的地區設定可能和實際伺服器不同：1207 紀錄開頭是 Global，但資料來自繁中伺服器。

驗證：三份真實紀錄開頭 64 KiB 都辨識為外掛 3.0.3.7，0 行無法解析；地區 Global、TraditionalChinese、TraditionalChinese，語言 English、TraditionalChinese、TraditionalChinese。
依序用同一個 Map 建三份報表，和各自獨立建的報表比較：玩家編號是一對一的重新標號，0 筆衝突，換回編號後（每秒序列依編號重排）JSON 完全相同；
前面檔案的 32、35 位玩家在後面檔案保持原編號，三份共 36 位。沒傳 Map 時行為不變。
遠端瀏覽器（只走區網，沒開公開通道）用兩份合成紀錄加一份文字檔：文字檔標為略過，兩天的場次依時間排序並顯示日期，第二天的玩家沿用編號；
重複加入同一檔案被略過；70 MB 合成紀錄讀到 24 MB 時停止，已讀完的檔案留著。320px 寬時檔案表可左右捲動，頁面本身不捲動。

### 讀檔途中先開放場次

- `buildReport(chunks, players, onWindow)` 在每個有摘要的場次結束後呼叫 `onWindow(snapshot)`；`snapshot()` 用玩家編號表的複本組出目前的報表，
  所以只出現在死亡或復活裡的玩家不會提前拿到編號，最終報表與不帶回呼時相同（測試比對）。
- Worker 第一個場次立刻送出 `partial`，之後最多每秒一次；頁面顯示「已開放 n 個時段」並可直接點開。結束後 5 秒內的死亡、復活與 10 秒內的通關訊號
  可能還沒進來，等 `done` 取代。按「停止讀取」時，讀到一半的檔案保留已開放的場次，標為「已停止：讀到 x / y MB」。
- 實測：瀏覽器讀 45 MB 合成紀錄（2000 場）時，8 MB 處出現第 1 場，24 MB 處 713 場；停止後保留 713 場。Node 讀 356 MB 真實紀錄，帶與不帶快照都是約 2.0 秒。

### 離線使用

- vite-plugin-pwa（generateSW、prompt、由頁面的 `virtual:pwa-register` 註冊）在建置時產生 service worker，預先快取全部建置檔：頁面、樣式、主程式、報表 Worker 與註冊腳本（5 個檔案，約 197 KiB）。
  不產生 manifest，頁面不需要安裝。Workbox 在新版本全部下載完成後才切換快取，下載中斷就繼續用舊版。
  新版本下載好後先等待，頁面頂端出現「有新版本可用」，按「重新載入」才切換，所以開著的頁面不會在讀檔途中失去它那一版的 Worker 檔。
  （autoUpdate 搭配 script 註冊時，新版本會一直等到所有分頁關閉，重新整理也不會更新，所以改用提示。）瀏覽器實測：舊版頁面重新整理後出現提示，按下後換成新版的腳本。
- 驗證：遠端 Chrome 以 `--unsafely-treat-insecure-origin-as-secure` 把區網測試網址當成安全來源（service worker 需要安全來源；正式站在 HTTPS 上不需要），
  第一次載入後快取有 5 個檔案；切到離線（測試請求失敗）後重新整理，頁面由 service worker 提供，再匯入兩份紀錄，
  從沒載入過的報表 Worker 也從快取取得，兩份都讀出場次。測試紀錄放在另一個快取，測完刪除。
- 依賴：vite-plugin-pwa 2.0.0 與 workbox-build 7.4.1，只在建置時使用；npm audit 列出 4 個 moderate（minimatch，建置工具鏈）。

### 手機與平板（1.5）

使用者決定（2026-12-16）：手機寬度的主要操作放在底部操作列。

- 觸控尺寸：`pointer: coarse` 時按鈕、選單、輸入框、分頁、`summary` 與開關的 label 至少 44 px 高（ui.css；為了蓋過 `.btn.small` 這類精簡尺寸，
  這一條刻意用 `!important`）；其他情況至少 24 px。說明用的 i 按鈕外觀不變，用 `::after` 把點擊範圍擴到 44 px。文字不小於 12 px。
- 頂端列：寬度 720 px 以下時，語言、外觀、角色名稱收進「設定」按鈕後面的原生 popover（同一個元素，寬螢幕時直接排在列上）；
  寬度 720 px 以下或高度 500 px 以下（橫放手機）時，頂端列不固定，跟著頁面捲走。
- 底部操作列（pull/BottomBar.vue，寬度 760 px 以下，也就是左側輪次欄隱藏時）：返回（個人頁回團隊，團隊頁回輪次列表）、上一次、下一次、
  成員、段落。成員與段落從底部滑出（SideSheet `edge="bottom"`）；段落取頁面上可見的 h2 與有 aria-label 的 section。
  `viewport-fit=cover` 加安全區內距，`scroll-padding-block-end` 讓聚焦的元素不被擋住。
- 轉向：keep-anchor.ts 在寬度改變時，把畫面三分之一高度處的那張卡片放回原來的位置（只取葉節點卡片，不取 .panels 這類容器）。
  四個區段在直、橫、平板、直來回切換後位置誤差 0 px（合成紀錄）。
- 表格：容器寬度小於 440 px 時改成堆疊卡片，每格前面加上欄名；成員表在手機上每人一張卡片，排序改用選單。
- 時間軸：觸控時雙指以中點為中心縮放區間（最窄 2 秒，捏回整場就清除），已有區間時單指橫拖平移，點一下顯示游標；
  `touch-action: pan-y` 只設在圖上，頁面的垂直捲動與雙指縮放不受影響。窄卡片時列名放在每一列上方。
- 記憶體：讀檔 worker 當掉（error、messageerror，或 60 秒沒有任何訊息）時，保留已完成的檔案與已顯示的部分報表，
  把讀到一半的檔案標成失敗並建議一次少選幾個檔案，再用新的 worker 讀剩下的檔案。量測（Node）：單一報表留存 12 到 23 MB，
  讀檔峰值 46 到 100 MB；三份一起保留共 51 MB，頁面會讀到所有留存的資料，所以沒有另外釋放。
- 檢查：private/browser/cdp-audit.mjs 直接用 CDP 模擬觸控裝置（390×844、844×390、820×1180、1180×820），逐頁量測側向捲動、
  小於 44 px 的控制項與小於 12 px 的文字；七個畫面都只剩豁免項目（開關本身的 checkbox、句中的連結）。

### 導覽與動態（1.6）

目標：在畫面之間跳轉時不迷路，畫面更新時看得出變了什麼。動畫只用來傳達這兩件事。

- 瀏覽器歷史（nav.ts）：檔案、場次、單場、成員、死亡側欄是「地點」，每次換地點寫一筆 `history.state`（地點、離開時的捲動位置與聚焦元素的 id）。
  網址不變，所以不會帶出任何資料。同一場的成員或死亡側欄翻頁只取代目前那一筆，連續切換不會塞滿返回清單。
  要去的地點剛好是上一筆時（關掉成員頁、關掉死亡側欄）改成 `history.back()`，關掉之後按返回不會再打開。
  返回時還原捲動位置與焦點；原本的按鈕已經不在時，焦點放在 `main`。重新整理或清除後，指向已不存在的場次的紀錄改顯示檔案列表。
  不用 Vue Router：沒有網址路由，也不能把資料放進網址。
- 跳到時間軸（PullView `review`）：時間軸上被選取的區間邊框加粗；允許動態時再閃兩下（各 600 ms，每秒不超過三次）。
  時間軸標題列出現「回到剛才的位置」，按下回到跳轉前的捲動位置並聚焦原本的按鈕。Safari 點按鈕不會聚焦，所以也記下最後點到的控制項。
  換場次或換成員時這個按鈕消失。
- 區間統計：拖曳時不比較；放開（或用鍵盤、輸入框改區間）後，名次和上一個區間不同的成員標上 ↑n／↓n，螢幕閱讀器讀「名次上升 n」。
  每一列的數字本來就會隨區間改變，所以只標名次；拖曳中清掉舊標記。區間統計是同步算出來的，沒有「新資料還沒好」的中間狀態，
  因此不需要保留舊圖。
- 版面穩定：首頁第一區改用固定的上方間距，不再垂直置中，第一份檔案加入時品牌和拖放區不再被往上推（讀檔時的版面位移：
  桌面 0.021 → 0.005、手機 0.049 → 0.0004）。拖放區不再因為有檔案而縮小。
- 動態參數（ui.css）：`--motion-quick` 120 ms（控制項本身的回饋）、`--motion-base` 200 ms（出現或移動的東西）、`--ease-out`。
  動畫只寫在 `prefers-reduced-motion: no-preference` 裡；減少動態時用加粗邊框、文字標記傳達同一件事，不用全域把時間設成 0。
- 底部操作列的上一次／下一次在第一場、最後一場改用 `aria-disabled`，按到盡頭時焦點留在按鈕上（原本 `disabled` 會讓焦點掉到 body）。
- 游標：移動游標時只有時間軸自己重繪，時間軸以外 0 次 DOM 變動；61 次移動的 script 時間 30–170 ms（遠端 Chrome 用軟體繪圖，
  大部分時間花在繪圖），和 1.5 相同，所以沒有拆元件。
- 檢查：private/ui-1.6/measure.mjs 用 CDP 在 1440×900 與 390×844 跑同一組任務（返回鍵、死亡側欄的返回鏈、跳轉與返回、快速切換、游標與拖曳），
  1.5 與 1.6 的結果存在 private/ui-1.6；摘要見 [verification.md](verification.md)。

## 資料安全與不可變狀態

- 核心只依賴純 TypeScript。禁用 DOM、Vue、網路、資料庫及隱含的系統時間。外部輸入先驗證，可採 Valibot 或 Zod。type-fest Tagged 區分 ID 與單位。
- 公開資料採 readonly，巢狀欄位也要唯讀。函式內可用不外洩的 Map 累加。發布快照後不再修改，沿用未變更的參照。小型結果可凍結，避免逐事件深拷貝。測試保留舊快照再重算。
- True Myth 的 Maybe 表示合理缺席，Result 表示預期錯誤。用判別聯集區分觀測、估算、缺資料。外部 null 與 undefined 在邊界轉換。不要把未知傷害或資源當成 0。
- Worker 和 IndexedDB 只傳可結構化複製的純資料，跨界後重建型別。測試往返與版本遷移。大型資料保留在 Worker，必要時轉移專屬 buffer。

## 漸進式計算與畫面

1. 先建索引，保留位元組範圍與必要前置狀態。完整分析使用者選取的場次。使用 Web Worker，可用 Comlink 通訊，需優先權佇列時使用 p-queue。耗時工作分批讓出執行權。
2. 優先處理使用者操作、可見區塊、其他區塊、背景快取。摘要、傷害、死亡、圖表和個人建議各自管理等待、計算、完成、更新、失敗及取消。完成就呈現。區塊失敗可單獨重試。
3. 用實際位元組、事件或已完成項目回報進度。總量未知時顯示階段與數量。估計穩定才顯示剩餘時間。取消後不得發布半成品。驗證第一個結果可用時間與取消回應。
4. Vue Query 管理本機查詢，採 networkMode always。鍵包含來源識別、場次、角色、區間、資料與規則版本。舊任務晚到不得覆蓋新結果。Pinia 僅管理共享選取與偏好，Vue Router 保留導覽上下文，網址不含私人資料。
5. 區塊用穩定 props、shallowRef 與不可變快照。大量列採 TanStack Virtual。游標留在時間軸局部，requestAnimationFrame 合併繪製。用效能工具驗證滑鼠移動不更新玩家表。
6. 原生 CSS Variables、Scoped CSS、容器查詢、Reka UI、Lucide、VueUse、Vue I18n。統計圖用 Observable Plot 和 D3。時間軸用 Canvas 2D 畫可見軌道，HTML 負責焦點、鍵盤和可讀的事件清單。縮小看摘要，放大看技能。按需使用 D3 scale、zoom。

## 儲存與離線

- VueUse useLocalStorage 只放非敏感小型偏好。Dexie.js 操作 IndexedDB，無需 Dexie Cloud。預設僅留記憶體，可選擇保存摘要或完整分析。摘要不能還原時間軸。提供清除與容量提示，配額不足時保留當次檢視。
- Cloudflare Static Assets 只提供靜態站。vite-plugin-pwa 與 Workbox 預先快取程式、Worker、延遲載入模組、資料、圖示與翻譯。完整驗證後才切換快取版本。更新中斷要能回到上一版。
- 以 Playwright 測試快取後斷網重開、新檔匯入、未訪頁面及更新失敗。禁用外部 CDN、追蹤與紀錄上傳。以 fake-indexeddb 加真實瀏覽器驗證交易與清除。

## 品質檢查

採 Vitest、fast-check、Vue Test Utils 與 Playwright。修復錯誤時先建立失敗案例，再驗證同類輸入。效能測試記錄硬體、瀏覽器、資料量、首個可用區塊、總耗時、尖峰記憶體和長任務。初步目標為 100 MB 建索引 3 秒內、500 MB 15 秒內、10 分鐘場次分析 1 秒內、切換成員 100 ms 內，尚未實測。
