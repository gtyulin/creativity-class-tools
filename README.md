# 課堂互動工具：原型分享卡片網站＋AI 雛形工具站

張雨霖老師在師大「創造力心理學」課程（2026 年秋季）實際用過的兩個網站。程式碼開放出來，歡迎自由修改後用在自己的課。

| 工具 | 給誰用 | 做什麼 |
|---|---|---|
| **原型分享卡片網站**（`public/gallery/`） | 學生＋老師 | 期末原型分享課用。學生用平板登入後，畫面跟著老師的進度自動切換：告訴他現在當攤主還是聆聽者、要移動到哪一組、輪到誰報告。聆聽者聽完直接在攤主的作品卡片下面寫回饋。老師在管理頁切換段落、計時、廣播，並可看卡片牆、跑關總覽，下載全部回饋。 |
| **AI 雛形工具站**（`public/proto/`） | 學生 | 期末專題的五張卡：諮詢與探索、構想生成（SCAMPER／TRIZ）、精緻化、模擬測試、展示（生圖、分解圖、解說影片）。每張卡都可以直接在網站上用 AI（老師的額度），或複製提示詞到學生自己的 AI。另有派工單、問題回報小幫手與老師管理頁。 |

兩個工具都放在同一個 Firebase 專案，用 Google 帳號登入。

## 原型分享課怎麼進行（卡片網站的設計）

- 全班分成若干組（G01、G02⋯），每組的人分成「第一節攤主」與「第二節攤主」，各有報告號次。
- 每節分兩段：**前段組內**（聽自己組的攤主）、**後段跨組**（依自己的號次往後走幾組）。
- 每段時間＝3 輪「報告＋回饋」＋最後撰寫，預設每位報告 3 分鐘、回饋 3 分鐘、撰寫 2 分鐘，在管理頁可改。
- 學生畫面最上方會提示「現在輪到誰報告、剩幾分鐘、接下來是誰」；老師按暫停、＋1 分、−1 分時，提示會跟著停或調整。只有兩位攤主的組，第三輪自動變成自由討論。

## 架設步驟

需要：一個 Google 帳號、[Node.js](https://nodejs.org/) 22、Firebase CLI（`npm install -g firebase-tools`）。

1. **建 Firebase 專案**：到 [Firebase 主控台](https://console.firebase.google.com/) 新增專案，然後：
   - Authentication → 開始使用 → 登入方式 → **Google** → 打開「啟用」，在「專案的支援電子郵件地址」選你的信箱 → 儲存
   - Firestore Database → 建立資料庫：版本選 Standard，位置建議選 `asia-east1 (Taiwan)`（選了就不能改），規則選「以正式版模式啟動」（部署時會換成本 repo 的規則）
   - 只用卡片網站可以停在免費的 Spark 方案。要用 AI 雛形工具站（後端函式）就要升級為 Blaze 方案（用多少付多少）。
2. **下載這個 repo**，在資料夾裡執行 `firebase login`，再把 `.firebaserc.example` 複製成 `.firebaserc`，填入你的專案 ID。
3. **改設定檔**。有三個地方要一致，見下一節「設定檔」。
4. **部署**：
   - 只要卡片網站：`firebase deploy --only hosting,firestore:rules`。部署時會出現兩行「Unable to find a valid endpoint for function」警告，是因為 AI 工具站的後端沒部署，不影響卡片網站；這時打開 AI 工具站會顯示「後台暫時連不上」。
   - 兩個都要：先設定 Gemini 金鑰（到 [Google AI Studio](https://aistudio.google.com/apikey) 申請），執行 `firebase functions:secrets:set GEMINI_API_KEY`，照提示貼上金鑰；然後在 `functions/` 執行 `npm install`，回到根目錄執行 `firebase deploy`。
5. **匯入卡片網站的名單與作品卡片**（見「卡片網站的資料」）。

部署好之後，網址是 `https://你的專案ID.web.app/`：首頁有兩個工具的入口。

> 驗證狀況：卡片網站已在全新的 Firebase 專案照本說明從頭架過並測試通過。AI 雛形工具站在原課程實際運作過，但在新專案從頭架時只驗證到登入畫面，後端（Blaze 方案、Gemini 金鑰）請自行摸索。

## 設定檔

| 檔案 | 改什麼 |
|---|---|
| `public/gallery/config.js` | 卡片網站的管理員名單、課程名稱、組數 |
| `firestore.rules` 的 `cgTeacher()` | 卡片網站的管理員名單，**要跟上一列一模一樣**（真正的權限由這裡把關） |
| `public/proto/config.js` | AI 工具站前端：課程名稱、只收哪個學校網域、額外允許的帳號、AI 開放期限 |
| `functions/config.js` | AI 工具站後端：管理員、網域、額外允許的帳號、AI 開放期限（**跟上一列一致**）、網址、每人額度、Gemini 模型、寄信設定 |

改完設定要重新部署才會生效。網站已設定成每次都抓最新的網頁與程式，不會卡在瀏覽器的舊版本。

## 卡片網站的資料

名單和作品卡片不是在網站上填的，是老師整理好一份 JSON 再匯入。格式參考 `tools/gallery-data/sample-data.json`（12 位虛構學生、3 組）：

- `roster`：全班名單。`sid` 學號或任何代號、`name`、`group`（G01⋯）、`sec`（1＝第一節攤主、2＝第二節）、`num`（報告號次）、`hasCard`（有沒有交卡片）。選填 `go`：跨組時改成往後走幾組（個別對調用）。
- `cards`：作品卡片。除了名單欄位，還有 `title`、`type`、`who`（要解決誰的什麼問題）、`how`（構想怎麼解決）、`basis`（依據）、`ask`（想要什麼回饋）、`links`、`files`（`kind` 可為 jpg／png／mp4／pdf／htmlsrc，`url` 指向檔案）、`thumb`（縮圖網址）、`public`（false＝只有老師與本人看得到）。
- `allow`：登入帳號（email）對應到 `sid`。學生要用這裡列的帳號登入才進得去；同一人可以列兩個帳號。

我們實際的做法是請學生用 Google 表單交卡片（含上傳檔案），再用程式把表單回覆轉成這份 JSON。你可以請 AI 幫你寫一支轉檔程式，把你的表單欄位對到上面的格式。圖片與影片可以放進 `public/gallery/` 底下一起部署，或用任何公開網址。

匯入（在 repo 根目錄）：

```bash
node tools/gallery-data/push.js 你的專案ID tools/gallery-data/sample-data.json
```

名單或卡片有更新就再跑一次。加上 `--reset-state` 會把上課進度歸零。

## 費用與隱私

- **AI 費用**：AI 雛形工具站的站內 AI 用的是老師自己的 Gemini 金鑰。在 `functions/config.js` 設每人每天的次數與生圖張數。管理頁會依官方價格估算目前花了多少錢，只是估計值，以 Google 帳單為準。過了開放期限，站內 AI 自動關閉，學生仍可複製提示詞到自己的 AI。
- **存了哪些資料**：
  - 卡片網站：學生的 email、名單、卡片、互相給的回饋。回饋只有老師看得到。
  - AI 工具站：學生的 email、姓名、使用紀錄（開了哪張卡、按了什麼、用了多久）、派工單、問題回報。學生在卡片欄位填的內容只存在他自己的瀏覽器；站內 AI 的對話不保存。
  - 以上資料都在你自己的 Firebase 專案裡，課程結束後請自行刪除。
- **寄信**（選用）：見 `tools/mail-relay.gs`。不設定也能用，只是不會寄通知信。

## 授權

MIT License：可以自由使用、修改、再散布，保留著作權聲明即可。AI 雛形工具站裡的「TRIZ 指令與教材」「概念學習教材」等連結是張雨霖老師的公開教材，可以換成你自己的（`public/proto/index.html` 的 `LINKS`）。
