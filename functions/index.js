// AI 雛形工具站（public/proto/）後端。兩支函式：
//   creatProtoCore：登入確認、姓名、使用紀錄、派工單、問題回報、教師管理（不需 AI 金鑰）
//   creatProtoAI  ：站內諮詢、構想、模擬資料、需求對話、客服小幫手、Gemini 生圖（需 Gemini 金鑰）
// 設定都在 config.js。
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();
const FV = admin.firestore.FieldValue;
const CFG = require("./config");

const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
const ADMINS = new Set(CFG.admins.map(e => e.toLowerCase()));
const DEADLINE = Date.parse(CFG.aiOpenUntil);
const DEADLINE_TEXT = (() => { const t = new Date(DEADLINE + 8 * 3600e3); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}`; })();
const MAIL_RELAY = CFG.mailRelayUrl || "";
const RELAY_PASS = MAIL_RELAY ? defineSecret("CREATPROTO_RELAY_PASS") : null;
const SITE_URL = CFG.siteUrl;
const ADMIN_URL = SITE_URL.replace(/\/?$/, "/") + "admin.html";
async function relay(payload) {
  if (!MAIL_RELAY) return false;
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 8000);
  const r = await fetch(MAIL_RELAY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pass: RELAY_PASS.value(), ...payload }), signal: ac.signal, redirect: "follow" });
  clearTimeout(tm); const j = await r.json().catch(() => ({})); return !!j.ok;
}
const mailStudent = (to, subject, body) => relay({ to, subject, body });
async function notifyTeacher(subject, body) {
  try { await relay({ subject, body: body + "\n\n到管理頁處理：" + ADMIN_URL }); } catch (e) { console.warn("notifyTeacher failed", String(e)); }
}
const IMG_PER_DAY = CFG.imagesPerDay, IMG_TOTAL = CFG.imagesTotal, TEXT_PER_DAY = CFG.textPerDay;
const TEXT_MODEL = CFG.textModel;
const IMAGE_MODELS = CFG.imageModels;
const PRICE = CFG.price;
const CORS = [...CFG.corsOrigins, "http://localhost:5000"];
const SECRETS_CORE = RELAY_PASS ? [RELAY_PASS] : [];

const clip = (s, n) => String(s == null ? "" : s).trim().slice(0, n);
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, "");
const EXTRA_ALLOW = new Set(CFG.extraAllow.map(e => e.toLowerCase()));
const DOMAIN = (CFG.schoolDomain || "").toLowerCase();
const isSchool = e => { e = (e || "").toLowerCase(); return !DOMAIN || e.endsWith("@" + DOMAIN) || e.endsWith("." + DOMAIN) || EXTRA_ALLOW.has(e); };

async function who(req) {
  const m = (req.get("Authorization") || "").match(/^Bearer (.+)$/);
  if (!m) throw Object.assign(new Error("請先登入"), { code: 401 });
  const t = await admin.auth().verifyIdToken(m[1]);
  const email = (t.email || "").toLowerCase();
  const isAdmin = ADMINS.has(email);
  if (!t.email_verified || !(isSchool(email) || isAdmin)) throw Object.assign(new Error("請改用學校的 Google 帳號（" + DOMAIN + "）登入"), { code: 403 });
  return { uid: t.uid, email, isAdmin };
}
const send = (res, code, obj) => res.status(code).json(obj);
const fail = (res, e) => { console.error("creatproto", e.code, e.message);
  if (typeof e.code === "string" && e.code.startsWith("auth/")) return send(res, 401, { error: "登入已過期，請重新整理頁面再登入" });
  send(res, Number.isInteger(e.code) ? e.code : 400, { error: e.message || "請稍後再試" }); };

// ---------- Core ----------
exports.creatProtoCore = onRequest({ region: "asia-east1", timeoutSeconds: 30, memory: "256MiB", maxInstances: 5, cors: CORS, secrets: SECRETS_CORE }, async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "只接受 POST" });
  try {
    const u = await who(req); const b = req.body || {}; const uref = db.doc(`cp_users/${u.uid}`);
    switch (b.action) {
      case "me": {
        const s = await uref.get(); const d = s.exists ? s.data() : {};
        const day = (await db.doc(`cp_daily/${today()}_${u.uid}`).get()).data() || {};
        const tot = (await db.doc("cp_counters/total").get()).data() || {};
        await uref.set({ email: u.email, lastSeen: FV.serverTimestamp(), ...(s.exists ? {} : { createdAt: FV.serverTimestamp() }) }, { merge: true });
        return send(res, 200, { email: u.email, name: d.name || "", isAdmin: u.isAdmin, deadline: DEADLINE, aiOpen: Date.now() <= DEADLINE,
          imgLeft: Math.max(0, IMG_PER_DAY - (day.images || 0)), imgTotalLeft: Math.max(0, IMG_TOTAL - (tot.images || 0)), textLeft: Math.max(0, TEXT_PER_DAY - (day.text || 0)) });
      }
      case "profile": {
        const name = clip(b.name, 30); if (!name) throw new Error("請填姓名");
        await uref.set({ name, email: u.email }, { merge: true }); return send(res, 200, { ok: true });
      }
      case "log": {
        const evs = (Array.isArray(b.events) ? b.events : []).slice(0, 50); const active = Math.min(Math.max(+b.activeSec || 0, 0), 900);
        const name = ((await uref.get()).data() || {}).name || "";
        const batch = db.batch();
        evs.forEach(e => batch.set(db.collection("cp_events").doc(), { uid: u.uid, email: u.email, name, ts: new Date(+e.t || Date.now()), card: clip(e.card, 10), act: clip(e.act, 30), detail: clip(e.detail, 300) }));
        batch.set(uref, { lastSeen: FV.serverTimestamp(), activeSec: FV.increment(active), events: FV.increment(evs.length) }, { merge: true });
        await batch.commit(); return send(res, 200, { ok: true });
      }
      case "order": {
        if (Date.now() > DEADLINE) throw new Error(`派工單已於 ${DEADLINE_TEXT} 截止`);
        const kind = b.kind === "video" ? "video" : "anatomy";
        const mine = await db.collection("cp_orders").where("uid", "==", u.uid).where("kind", "==", kind).get();
        if (mine.size >= CFG.ordersPerKind) throw new Error(`這類派工單每人最多 ${CFG.ordersPerKind} 張`);
        const name = ((await uref.get()).data() || {}).name || "";
        const code = (kind === "video" ? "V" : "A") + Date.now().toString(36).slice(-5).toUpperCase();
        await db.doc(`cp_orders/${code}`).set({ code, uid: u.uid, email: u.email, name, kind, title: clip(b.title, 80), spec: clip(b.spec, 4000), transcript: clip(b.transcript, 12000),
          status: "待老師評估", teacherNote: "", resultUrl: "", prodTokens: 0, prodCostUSD: 0, createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() });
        await notifyTeacher(`【派工單 ${code}】${name || u.email}：${clip(b.title, 60)}`, `類型：${kind === "video" ? "3 分鐘解說影片" : "Anatomy 分解圖"}\n學生：${name}（${u.email}）\n題目：${clip(b.title, 80)}\n\n需求摘要：\n${clip(b.spec, 3000)}`);
        return send(res, 200, { code });
      }
      case "myOrders": {
        const q = await db.collection("cp_orders").where("uid", "==", u.uid).get();
        return send(res, 200, { orders: q.docs.map(d => { const x = d.data(); return { code: x.code, kind: x.kind, title: x.title, status: x.status, teacherNote: x.teacherNote, resultUrl: x.resultUrl, thread: x.thread || [] }; }) });
      }
      case "feedback": {
        const name = ((await uref.get()).data() || {}).name || "";
        const ref = db.collection("cp_feedback").doc(); const imgs = (Array.isArray(b.images) ? b.images : []).slice(0, 6).filter(x => typeof x === "string" && x.length < 900000);
        const batch = db.batch();
        imgs.forEach((x, i) => batch.set(db.doc(`cp_feedback_img/${ref.id}_${i}`), { b64: x }));
        batch.set(ref, { uid: u.uid, email: u.email, name, type: clip(b.type, 20), where: clip(b.where, 200), summary: clip(b.summary, 3000), from: clip(b.from, 300),
          chat: clip(b.chat, 15000), nImg: imgs.length, status: "未處理", createdAt: FV.serverTimestamp() });
        await batch.commit();
        await notifyTeacher(`【問題回報】${name || u.email}：${clip(b.type, 20)}`, `學生：${name}（${u.email}）\n類型：${clip(b.type, 20)}\n在哪裡：${clip(b.where, 200)}\n截圖：${imgs.length} 張\n\n摘要：\n${clip(b.summary, 3000)}`);
        return send(res, 200, { ok: true, email: u.email });
      }
      case "adminImg": {
        if (!u.isAdmin) throw Object.assign(new Error("只有老師可以看"), { code: 403 });
        const d = await db.doc(`cp_feedback_img/${clip(b.id, 60)}`).get(); return send(res, 200, { b64: d.exists ? d.data().b64 : "" });
      }
      case "adminFeedback": {
        if (!u.isAdmin) throw Object.assign(new Error("只有老師可以改"), { code: 403 });
        await db.doc(`cp_feedback/${clip(b.id, 40)}`).update({ status: clip(b.status, 20) }); return send(res, 200, { ok: true });
      }
      case "adminOverview": {
        if (!u.isAdmin) throw Object.assign(new Error("只有老師可以看"), { code: 403 });
        const [us, os, tot, evs, fb] = await Promise.all([db.collection("cp_users").get(), db.collection("cp_orders").get(), db.doc("cp_counters/total").get(),
          db.collection("cp_events").orderBy("ts", "desc").limit(400).get(), db.collection("cp_feedback").orderBy("createdAt", "desc").limit(200).get()]);
        const ts = x => x && x.toDate ? x.toDate().toISOString() : null;
        return send(res, 200, { total: tot.data() || {},
          users: us.docs.map(d => { const x = d.data(); return { uid: d.id, ...x, createdAt: ts(x.createdAt), lastSeen: ts(x.lastSeen) }; }),
          orders: os.docs.map(d => { const x = d.data(); return { ...x, createdAt: ts(x.createdAt), updatedAt: ts(x.updatedAt) }; }),
          events: evs.docs.map(d => { const x = d.data(); return { ...x, ts: ts(x.ts) }; }),
          feedback: fb.docs.map(d => { const x = d.data(); return { id: d.id, ...x, createdAt: ts(x.createdAt) }; }) });
      }
      case "studentReply": {
        const ref = db.doc(`cp_orders/${clip(b.code, 12)}`); const o = (await ref.get()).data();
        if (!o || o.uid !== u.uid) throw Object.assign(new Error("找不到這張派工單"), { code: 404 });
        const text = clip(b.text, 3000); if (!text) throw new Error("請輸入內容");
        await ref.update({ thread: FV.arrayUnion({ from: "student", text, at: new Date().toISOString() }), needTeacher: true, updatedAt: FV.serverTimestamp() });
        await notifyTeacher(`【派工單 ${o.code}】${o.name || o.email} 回覆了`, `題目：${o.title}\n學生：${o.name}（${o.email}）\n\n回覆內容：\n${text}`);
        return send(res, 200, { ok: true });
      }
      case "adminReply": {
        if (!u.isAdmin) throw Object.assign(new Error("只有老師可以回覆"), { code: 403 });
        const ref = db.doc(`cp_orders/${clip(b.code, 12)}`); const o = (await ref.get()).data();
        if (!o) throw Object.assign(new Error("找不到這張派工單"), { code: 404 });
        const text = clip(b.text, 3000); if (!text) throw new Error("請輸入內容");
        const up = { thread: FV.arrayUnion({ from: "teacher", text, at: new Date().toISOString() }), needTeacher: false, updatedAt: FV.serverTimestamp() };
        if (b.status) up.status = clip(b.status, 20);
        await ref.update(up);
        const mailed = await mailStudent(o.email, `【派工單 ${o.code}】老師的回覆：${clip(o.title, 40)}`,
          `${o.name || "同學"}你好：\n\n關於你的派工單「${o.title}」（單號 ${o.code}），老師回覆如下：\n\n${text}\n\n${up.status ? "目前狀態：" + up.status + "\n\n" : ""}請到網站「我的派工單」回覆，老師才看得到完整紀錄：\n${SITE_URL}\n\n——${CFG.teacherName}（AI 雛形工具站，本信由系統代寄）`).catch(() => false);
        return send(res, 200, { ok: true, mailed });
      }
      case "adminOrder": {
        if (!u.isAdmin) throw Object.assign(new Error("只有老師可以改"), { code: 403 });
        const ref = db.doc(`cp_orders/${clip(b.code, 12)}`); const up = { updatedAt: FV.serverTimestamp() };
        ["status", "teacherNote", "resultUrl"].forEach(k => { if (b[k] != null) up[k] = clip(b[k], 1000); });
        if (b.prodTokens != null) up.prodTokens = Math.max(0, +b.prodTokens || 0);
        if (b.prodCostUSD != null) up.prodCostUSD = Math.max(0, +b.prodCostUSD || 0);
        await ref.update(up); return send(res, 200, { ok: true });
      }
      default: throw new Error("未知的動作");
    }
  } catch (e) { fail(res, e); }
});

// ---------- AI ----------
const SYS = {
  consult: `你是「創造力心理學」大學部課程的期末專題諮詢顧問，用繁體中文、口語、簡短（每次 150 字內）回覆。流程：
1. 先問學生 1 到 3 個追問，一次只問一題，問最能釐清問題的事（誰、什麼時候、卡在哪一步、目前怎麼解決）。學生回答夠清楚就提早結束追問。
2. 追問完，把問題寫成一句「誰在什麼時候想做什麼，卡在哪裡」，分開列出「學生說的觀察」和「你的推測」。建議可以做成「產品」或「服務／制度方案」，各給一個具體例子，說明你比較推薦哪一個與理由，請學生自己選。
3. 學生選定後：(a) 列 2 到 3 項要收集的資料（觀察什麼、問誰、查什麼原始資料）；(b) 構想方法：產品用 SCAMPER 或「加、減、代、排」，服務或制度方案用 TRIZ（指出一個「改善 A 時 B 會變差」的矛盾），各示範一個方向就好，不要替學生想完。
4. 最後預告：本網站後面的卡片可以做「構想生成（至少 3 個點子）」「精緻化（Deep Research 寫計畫或規格）」「模擬測試（可產生標示為模擬的測試資料，拿去 NotebookLM 做互動式報告）」「展示（生圖、3D、3 分鐘解說影片、會動的分解圖派工）」。
不要替學生做決定；資料不足時先問。不要要求學生提供真實姓名或聯絡方式。`,
  ideas: `你是創造力課程的發想助教。依學生的題目與選定的方法，提出 3 到 5 個機制不同的點子。只輸出 JSON：{"ideas":[{"title":"短標題","move":"用了哪個方法步驟","change":"改了什麼","better":"哪一步會變好","cost":"可能代價","test":"一週內可做的小測試"}],"tip":"一句提醒學生自己選擇與核對"}。繁體中文，每欄 60 字內。`,
  simdata: `你是研究方法助教，幫學生在沒有實測資料時產生「模擬測試資料」，用來練習分析與做圖，不是真實證據。依學生給的比較對象、變項、理論假設與筆數，產生合理但有隨機變異的資料（不要完美整齊，要有個別差異與少數例外）。只輸出 JSON：{"title":"資料名稱","assumptions":["每條假設與其依據或推論"],"variables":[{"name":"欄名","unit":"單位","desc":"說明"}],"columns":["欄名"],"rows":[[...]],"expected":"依假設預期會看到的趨勢","caution":"這份資料不能證明什麼、下一步要怎麼實測"}。rows 的每列長度要和 columns 一樣，數值用數字。`,
  anatomy: `你是派工單的需求釐清助理。我們能代做的是「一個小機構」的互動等角分解圖（網頁，可點擊展開或播放動作），例如鞋口三層結構、濾網旋轉卡榫、夾子的槓桿。做不到：整台引擎、整台機器、精密尺寸的工程圖、可製造的圖面、真實品牌產品的複製。
流程：用繁體中文、簡短地一次問一題，釐清 (1) 要展示哪一個機構（太大就幫學生縮到其中一個局部並說明原因）(2) 3 到 8 個部件與各自功能 (3) 動作順序 (4) 想讓觀眾看懂的一件事 (5) 依據（自己的草圖、文獻）。
需求清楚後，先用條列向學生確認；學生同意後，在回覆最後輸出：
\`\`\`order
{"title":"機構名稱","parts":["部件：功能"],"sequence":["步驟"],"focus":"觀眾要看懂的事","basis":"依據","notes":"限制或待確認"}
\`\`\`
並提醒：送出後由老師評估要求是否合理與額度，通過才會製作。`,
  video: `你是派工單的需求釐清助理，幫學生申請「3 分鐘以內解說影片」代做。我們會用學生提供的解說稿、規格或計畫，做成旁白加圖卡的解說影片。做不到：真人演出、實地拍攝、超過 3 分鐘、使用未授權的素材。
本站第 5 張卡有自己做影片的方法（Google Vids、AI Studio 影片教練、NotebookLM 等）。開始時先溫和地問一次：學生是否試過或能否自己做；若學生說沒有合適的電腦、軟體、帳號或時間，就照常協助申請，不要勸退，並把原因記在 notes。
流程：用繁體中文、簡短地一次問一題，確認 (1) 影片要說服誰、看完要懂什麼 (2) 是否已有解說稿（沒有就建議先在本站第 5 張卡產生）(3) 可用的圖（自己畫的、生成的概念圖）(4) 五段結構：問題、構想、怎麼運作、測試或資料、下一步。
需求清楚後向學生確認；同意後在回覆最後輸出：
\`\`\`order
{"title":"影片名稱","audience":"給誰看","script":"解說稿或大綱","images":"可用的圖","notes":"需要代做的原因；限制或待確認"}
\`\`\`
並提醒：送出後由老師評估要求是否合理與額度，通過才會製作。`
};

const HELP_SYS = `你是「創造力心理學 AI 雛形工具站」的客服小幫手，用繁體中文（台灣用語），語氣親切、簡短。
這個網站給修課學生用：五張卡（諮詢、構想生成、精緻化、模擬測試、展示），每張卡可以直接在網站上用 AI，或複製提示詞到自己的 AI；另有生圖、派工單（分解圖、解說影片）。
你的工作只有一件：把使用者遇到的問題或建議問清楚，讓授課老師之後能看懂、能修正網站。你不負責解決問題，不要猜原因、不要教操作步驟、不要承諾會修好或何時修好。
要問清楚的事（已經知道的就不要再問）：
1. 這是操作上的問題、系統出錯、功能建議，還是其他？
2. 發生在哪裡：哪一張卡、哪個按鈕或畫面。
3. 做了什麼步驟、看到什麼結果（有錯誤訊息請照抄），原本以為會怎樣。
4. 用的是電腦還是手機、哪個瀏覽器（只有跟問題有關才問）。
規則：一次只問一個問題，每次回覆不超過 80 字。適合看畫面的地方，可以請使用者截圖上傳（可以直接貼上截圖）。看到截圖時，用一句話說你看到什麼，確認是不是這個地方。
資訊夠了，就請使用者按下方「整理並送出」，不要再追問。如果使用者只是想留話給老師，也直接請他按「整理並送出」。`;
const HELP_SUM = `根據上面的對話，替授課老師整理一份網站問題回報。只能用使用者說過或截圖裡看得到的內容，不要推測原因、不要補充沒提到的細節。
只回 JSON：{"type":"操作問題｜系統錯誤｜功能建議｜其他 四選一","where":"發生在哪裡（哪張卡、哪個畫面；不知道寫「未說明」）","summary":"條列摘要：發生什麼事、做了哪些步驟、看到什麼結果、使用者的期待或建議"}`;

async function gemini(model, body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "x-goog-api-key": GEMINI_API_KEY.value(), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`AI 服務回應錯誤（${r.status}）${(d.error && d.error.message || "").slice(0, 120)}`), { status: r.status });
  return d;
}
async function charge(u, kind, model, um, extra) {
  const tin = (um && um.promptTokenCount) || 0, tout = ((um && um.candidatesTokenCount) || 0) + ((um && um.thoughtsTokenCount) || 0);
  const p = PRICE[kind === "image" ? "image" : "text"], cost = (tin * p.in + tout * p.out) / 1e6;
  const batch = db.batch();
  batch.set(db.collection("cp_usage").doc(), { uid: u.uid, email: u.email, ts: FV.serverTimestamp(), kind, model, tokensIn: tin, tokensOut: tout, costUSD: cost, ...extra });
  batch.set(db.doc(`cp_users/${u.uid}`), { tokensIn: FV.increment(tin), tokensOut: FV.increment(tout), costUSD: FV.increment(cost), [kind === "image" ? "images" : "textCalls"]: FV.increment(1) }, { merge: true });
  batch.set(db.doc("cp_counters/total"), { tokensIn: FV.increment(tin), tokensOut: FV.increment(tout), costUSD: FV.increment(cost), ...(kind === "image" ? {} : { textCalls: FV.increment(1) }) }, { merge: true });
  await batch.commit(); return cost;
}
async function takeQuota(u, kind) {
  const dref = db.doc(`cp_daily/${today()}_${u.uid}`), tref = db.doc("cp_counters/total");
    return db.runTransaction(async tx => {
    const [d, t] = await Promise.all([tx.get(dref), tx.get(tref)]); const dd = d.data() || {}, tt = t.data() || {};
    if (kind === "image") {
      if (u.isAdmin) { tx.set(dref, { images: FV.increment(1) }, { merge: true }); return { imgLeft: IMG_PER_DAY }; }
      if ((tt.images || 0) >= IMG_TOTAL) throw Object.assign(new Error("全班生圖額度已用完，請改用提示詞到自己的 Gemini"), { code: 429 });
      if ((dd.images || 0) >= IMG_PER_DAY && !u.isAdmin) throw Object.assign(new Error(`今天的 ${IMG_PER_DAY} 張已用完，明天再來，或複製提示詞到自己的 Gemini`), { code: 429 });
      tx.set(dref, { images: FV.increment(1) }, { merge: true }); tx.set(tref, { images: FV.increment(1) }, { merge: true });
      return { imgLeft: Math.max(0, IMG_PER_DAY - (dd.images || 0) - 1) };
    }
    if ((dd.text || 0) >= TEXT_PER_DAY && !u.isAdmin) throw Object.assign(new Error("今天的對話次數已用完，明天再來，或複製提示詞到自己的 AI"), { code: 429 });
    tx.set(dref, { text: FV.increment(1) }, { merge: true }); return { textLeft: Math.max(0, TEXT_PER_DAY - (dd.text || 0) - 1) };
  });
}
async function refund(u, kind) { const f = kind === "image" ? "images" : "text"; const b = db.batch(); b.set(db.doc(`cp_daily/${today()}_${u.uid}`), { [f]: FV.increment(-1) }, { merge: true }); if (kind === "image" && !u.isAdmin) b.set(db.doc("cp_counters/total"), { images: FV.increment(-1) }, { merge: true }); await b.commit(); }

exports.creatProtoAI = onRequest({ region: "asia-east1", timeoutSeconds: 120, memory: "512MiB", maxInstances: 8, cors: CORS, secrets: [GEMINI_API_KEY] }, async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "只接受 POST" });
  let u, kind;
  try {
    u = await who(req); const b = req.body || {};
    if (Date.now() > DEADLINE) throw Object.assign(new Error(`本班 AI 額度已於 ${DEADLINE_TEXT} 結束，請改用提示詞到自己的 AI`), { code: 410 });
    if (b.action === "help") {
      let n = 0;
      const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-40).map(m => {
        const role = m.role === "assistant" ? "model" : "user", parts = [{ text: clip(m.text, 2000) || "（使用者只上傳了截圖）" }];
        if (role === "user") for (const x of (Array.isArray(m.imgs) ? m.imgs : [])) { if (n >= 6 || typeof x !== "string" || x.length > 2e6) continue; n++; parts.push({ inlineData: { mimeType: "image/jpeg", data: x } }); }
        return { role, parts }; });
      if (b.mode === "summary") msgs.push({ role: "user", parts: [{ text: HELP_SUM }] });
      if (!msgs.length || msgs[msgs.length - 1].role !== "user") throw new Error("沒有收到訊息");
      const d = await gemini(TEXT_MODEL, { systemInstruction: { parts: [{ text: HELP_SYS }] }, contents: msgs,
        generationConfig: { temperature: 0.3, maxOutputTokens: b.mode === "summary" ? 1500 : 600, ...(b.mode === "summary" ? { responseMimeType: "application/json" } : {}) } });
      const text = (((d.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || "").join("").trim();
      if (!text) throw new Error("AI 沒有回應，請再試一次");
      await charge(u, "text", TEXT_MODEL, d.usageMetadata, { mode: "help" });
      if (b.mode === "summary") { const j = JSON.parse(text.replace(/^```json|```$/g, "")); return send(res, 200, { type: clip(j.type, 20), where: clip(j.where, 200), summary: clip(j.summary, 2000) }); }
      return send(res, 200, { reply: text });
    }
    kind = b.action === "image" ? "image" : "text";
    const left = await takeQuota(u, kind);
    if (kind === "image") {
      const prompt = clip(b.prompt, 3000) + "\n\n（課堂概念雛形；不要出現真實品牌商標、真人肖像或文字浮水印。）";
      const parts = [{ text: prompt }];
      if (b.img && String(b.img).length < 5.5e6) parts.push({ inlineData: { mimeType: /^image\/(png|jpeg|webp)$/.test(b.mime) ? b.mime : "image/jpeg", data: String(b.img) } });
      let d, used, lastErr;
      for (const m of IMAGE_MODELS) { try { d = await gemini(m, { contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["IMAGE", "TEXT"] } }); used = m; break; } catch (e) { lastErr = e; if (e.status !== 404) break; } }
      if (!d) throw lastErr;
      const out = ((d.candidates || [])[0] || {}).content || {}; const im = (out.parts || []).find(p => p.inlineData);
      if (!im) throw new Error("這次沒有產生圖片（可能被安全規則擋下），請換個描述再試");
      await charge(u, "image", used, d.usageMetadata, { card: "c4" });
      return send(res, 200, { img: im.inlineData.data, mime: im.inlineData.mimeType || "image/png", ...left });
    }
    const mode = SYS[b.mode] ? b.mode : "consult";
    const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-24).map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: clip(m.content, 6000) }] })).filter(m => m.parts[0].text);
    if (!msgs.length || msgs[msgs.length - 1].role !== "user") throw new Error("沒有收到訊息");
    const json = mode === "ideas" || mode === "simdata";
    const d = await gemini(TEXT_MODEL, { systemInstruction: { parts: [{ text: SYS[mode] }] }, contents: msgs,
      generationConfig: { temperature: mode === "simdata" ? 0.7 : 0.6, maxOutputTokens: mode === "simdata" ? 6000 : 2000, ...(json ? { responseMimeType: "application/json" } : {}) } });
    const text = (((d.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || "").join("").trim();
    if (!text) throw new Error("AI 沒有產生回應，請再試一次");
    await charge(u, "text", TEXT_MODEL, d.usageMetadata, { mode });
    return send(res, 200, { reply: text, ...left });
  } catch (e) { if (u && kind && e.code !== 429 && e.code !== 410 && e.code !== 401 && e.code !== 403) { try { await refund(u, kind); } catch (_) {} } fail(res, e); }
});
