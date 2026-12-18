// AI 雛形工具站設定（後端）：換成你自己的課程資料
// 登入網域、額外允許的帳號、AI 開放期限要跟 public/proto/config.js 一致
module.exports = {
  teacherName: "授課老師",                          // 寄給學生的信件署名、客服小幫手提到的老師
  admins: ["teacher@example.edu.tw"],              // 可以進管理頁的帳號（小寫）
  schoolDomain: "example.edu.tw",                  // 只收這個網域（含子網域）的 Google 帳號；留空字串＝任何 Google 帳號
  extraAllow: [],                                  // 網域外也允許使用的帳號（小寫）
  aiOpenUntil: "2027-01-31T23:59:59+08:00",        // 站內 AI 與派工單開放期限
  siteUrl: "https://YOUR-PROJECT.web.app/proto/",  // 寄信時附的網址
  corsOrigins: ["https://YOUR-PROJECT.web.app", "https://YOUR-PROJECT.firebaseapp.com"],

  // 額度
  imagesPerDay: 3,      // 每人每天生圖張數（要改的話，前端 index.html 的提示文字也一起改）
  imagesTotal: 2000,    // 全班生圖總張數上限
  textPerDay: 80,       // 每人每天文字 AI 次數
  ordersPerKind: 3,     // 派工單每類每人上限

  // Gemini 模型（金鑰用 firebase functions:secrets:set GEMINI_API_KEY 設定）
  textModel: "gemini-3-flash-preview",
  imageModels: ["gemini-3.1-flash-image", "gemini-3.1-flash-image-preview"], // 第一個找不到才用下一個
  price: { text: { in: 0.5, out: 3.0 }, image: { in: 0.5, out: 60.0 } },   // 美元／每百萬 token，只用來在管理頁估算費用

  // 選填：寄信通知。留空就不寄信，其他功能照常（學生在網站上看得到老師回覆）。
  // 要寄信的話，把 tools/mail-relay.gs 部署成 Google Apps Script 網頁應用程式，網址填這裡，
  // 再用 firebase functions:secrets:set CREATPROTO_RELAY_PASS 設定通關碼（跟 Apps Script 裡的一樣）。
  mailRelayUrl: ""
};
