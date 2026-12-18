// 選用：讓 AI 雛形工具站能寄信（新派工單、問題回報通知老師；老師回覆時寄給學生）
// 部署方式：
//   1. 到 https://script.google.com 新增專案，把這整段貼上
//   2. 把 PASS 改成一串自己想的長通關碼；TEACHER 改成要收通知的信箱
//   3. 部署 → 新增部署作業 → 類型選「網頁應用程式」→ 執行身分「我」、存取權「所有人」→ 複製網址
//   4. 網址填進 functions/config.js 的 mailRelayUrl；
//      在終端機執行 firebase functions:secrets:set CREATPROTO_RELAY_PASS，貼上同一串通關碼
// 信會從部署者的 Gmail 寄出，受 Gmail 每日寄信上限限制。
const PASS = "請改成你自己的長通關碼";
const TEACHER = "teacher@example.edu.tw";

function doPost(e) {
  const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.pass !== PASS) return out({ ok: false, error: "pass" });
    const to = d.to || TEACHER; // 沒指定收件人就寄給老師
    MailApp.sendEmail(to, String(d.subject || "").slice(0, 200), String(d.body || "").slice(0, 20000));
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}
