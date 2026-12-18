// AI 雛形工具站設定（前端）：換成你自己的課程資料
// 後端另有 functions/config.js：登入網域、額外允許的帳號、AI 開放期限要跟這裡一致（真正把關在後端）
window.SITE = {
  course: "創造力課程",                       // 顯示在標題與頁尾
  schoolDomain: "example.edu.tw",            // 只收這個網域（含子網域）的 Google 帳號；留空字串＝任何 Google 帳號
  extraAllow: ["teacher@example.edu.tw"],    // 網域外也允許登入的帳號（老師、學校帳號有問題的同學）
  aiOpenUntil: "2027-01-31T23:59:59+08:00"   // 站內 AI 開放到何時（之後只剩「複製提示詞」）
};
window.SITE.okMail = function (e) {
  e = String(e || "").toLowerCase();
  var d = window.SITE.schoolDomain.toLowerCase();
  if (!d) return true;
  return e.endsWith("@" + d) || e.endsWith("." + d) || window.SITE.extraAllow.map(function (x) { return x.toLowerCase(); }).indexOf(e) >= 0;
};
window.SITE.untilText = function () { var t = new Date(Date.parse(window.SITE.aiOpenUntil)); return t.getFullYear() + "/" + (t.getMonth() + 1) + "/" + t.getDate(); };
