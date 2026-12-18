// 卡片網站設定：換成你自己的課程資料
// 管理員名單要跟 firestore.rules 裡 cgTeacher() 的名單一致（前端只決定畫面，真正的權限由規則把關）
export const ADMINS = ["teacher@example.edu.tw", "ta@example.edu.tw"];
export const COURSE = "原型分享";            // 顯示在學生登入頁
export const LOGIN_HINT = "學校的 Google 帳號"; // 學生登入提示
export const GROUP_COUNT = 3;                // 組數（範例資料是 G01～G03；你的班分幾組就改成幾）；跨組時依號次往後走幾組，超過最後一組就繞回 G01
export const CSV_NAME = "原型分享回饋.csv";    // 管理頁下載回饋的檔名
