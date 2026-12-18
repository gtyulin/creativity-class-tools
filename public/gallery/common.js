// 原型分享卡片網站：共用（登入、資料、跑關規則、卡片樣式）
const V = "10.12.2", G = "https://www.gstatic.com/firebasejs/" + V;
import { ADMINS, GROUP_COUNT } from "./config.js";
export { ADMINS };
export const STAGES = [[0, 0], [1, 1], [1, 2], [2, 1], [2, 2], [3, 0]];
export const stageName = (sec, seg) => sec === 0 ? "還沒開始" : sec === 3 ? "分享結束" : `第${sec === 1 ? "一" : "二"}節・${seg === 1 ? "前段（組內）" : "後段（跨組）"}`;
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const nxt = (g, k) => "G" + String((parseInt(g.slice(1)) - 1 + k) % GROUP_COUNT + 1).padStart(2, "0");

// 跨組時要往後走幾組：預設等於自己的號次；roster 有 go 就用 go（個別對調用，不影響報告順序）
export const dest = p => nxt(p.group, p.go || p.num);

export let fb = {};
export async function boot(onUser) {
  const { initializeApp } = await import(G + "/firebase-app.js");
  const A = await import(G + "/firebase-auth.js");
  const F = await import(G + "/firebase-firestore.js");
  const cfg = await (await fetch("/__/firebase/init.json")).json();
  const app = initializeApp(cfg);
  const auth = A.getAuth(app), db = F.getFirestore(app);
  fb = { A, F, auth, db };
  // iPad／iPhone 的 Safari 會擋跨網域的登入資料：登入一律在 authDomain 同網域（firebaseapp.com）進行，且改用整頁跳轉
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  fb.login = () => { const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
    if (iOS) return A.signInWithRedirect(auth, p);
    return A.signInWithPopup(auth, p).catch(e => { if (/popup-blocked|operation-not-supported/.test(e.code || "")) return A.signInWithRedirect(auth, p); throw e; }); };
  fb.logout = () => A.signOut(auth).then(() => location.reload());
  let redirErr = ""; // 整頁登入回來若失敗，把原因顯示出來
  await A.getRedirectResult(auth).catch(e => { redirErr = e.code || e.message; });
  A.onAuthStateChanged(auth, u => {
    if (!u && location.hostname.endsWith(".web.app")) { location.replace("https://" + cfg.authDomain + location.pathname + location.search + location.hash); return; }
    onUser(u);
    if (!u && redirErr) { const g = document.getElementById("gmsg"); if (g) g.textContent = "登入沒有完成：" + redirErr; }
  });
}
export const ref = p => fb.F.doc(fb.db, p);
export const getD = async p => { const s = await fb.F.getDoc(ref(p)); return s.exists() ? s.data() : null; };

// 跑關：我現在的角色與要看的人
export function plan(me, roster, sec, seg) {
  if (!me) return null;
  if (sec === 0) return { kind: "wait" };
  if (sec === 3) return { kind: "end" };
  const pres = g => roster.filter(p => p.group === g && p.sec === sec).sort((a, b) => a.num - b.num);
  if (me.sec === sec) {
    const visitors = roster.filter(p => p.sec !== sec && (seg === 1 ? p.group === me.group : dest(p) === me.group));
    return { kind: "presenter", group: me.group, visitors, presenters: pres(me.group) };
  }
  const target = seg === 1 ? me.group : dest(me);
  return { kind: "listener", group: target, moved: target !== me.group, presenters: pres(target) };
}
// 我整場的行程（四段）
export function itinerary(me, roster) {
  return STAGES.filter(([s]) => s === 1 || s === 2).map(([s, g]) => {
    const p = plan(me, roster, s, g);
    return { s, g, text: p.kind === "presenter" ? `當攤主，留在 ${me.group}` : `到 ${p.group} 聽：${p.presenters.map(x => x.name).join("、") || "（無攤主）"}` };
  });
}

export function timeLeft(st) { if (!st) return 0; return st.running ? Math.max(0, st.endsAt - Date.now()) : (st.remainMs || 0); }
// 輪換提示：每段依 tl（r 報告、f 回饋、w 撰寫，單位分鐘）排成「報告→回饋」三輪，最後撰寫；只有兩位攤主的組，第三輪是自由討論
// 進度＝全長減剩餘時間，所以老師按暫停、＋1 分、−1 分，提示會一起停、延後或提前
export const SLOTS = 3;
export const tlMin = tl => SLOTS * (tl.r + tl.f) + tl.w;
export function turn(st) {
  if (!st || !st.tl || (st.sec !== 1 && st.sec !== 2)) return null;
  const M = 60000, { r, f, w } = st.tl, left = timeLeft(st);
  if (left <= 0) return { k: "over", i: -1, left: 0 };
  const e = Math.max(0, tlMin(st.tl) * M - left);
  const seq = [];
  for (let i = 0; i < SLOTS; i++) seq.push({ k: "rep", i, m: r }, { k: "fb", i, m: f });
  seq.push({ k: "write", i: -1, m: w });
  let t = 0;
  for (let n = 0; n < seq.length; n++) {
    t += seq[n].m * M;
    if (e < t) return { ...seq[n], left: n === 0 ? Math.max(t - e, left - (tlMin(st.tl) * M - t)) : t - e, next: seq[n + 1] || null };
  }
  return { k: "over", i: -1, left: 0 };
}
// 把輪換階段套上某一組的攤主：沒有第三位時，第三輪整段合併成自由討論
export function turnFor(st, pres) {
  const T = turn(st); if (!T) return null;
  const who = x => x && x.i >= 0 ? pres[x.i] || null : null;
  const free = x => !!x && x.i >= 0 && !pres[x.i];
  if (free(T)) return { k: "free", left: T.left + (T.k === "rep" ? st.tl.f * 60000 : 0), next: { k: "write" } };
  return { ...T, p: who(T), next: T.next ? (free(T.next) ? { k: "free" } : { ...T.next, p: who(T.next) }) : null };
}
export const mmss = ms => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

export function tag(p) { return `<span class="tag g">${esc(p.group)}</span><span class="tag">第${p.sec === 1 ? "一" : "二"}節 ${p.num} 號</span>`; }

export function smallCard(c) {
  const th = c.thumb ? `<img src="${esc(c.thumb)}" loading="lazy" alt="">` : `<div class="nothumb">${c.hasCard ? "沒有縮圖" : "尚未上傳"}</div>`;
  return `<div class="sc ${c.hasCard ? "" : "empty"}" data-sid="${esc(c.sid)}">${th}<div class="sct"><b>${esc(c.title || "（尚未上傳卡片）")}</b>
    <div class="scn">${esc(c.name)} ${c.hasCard && !c.public ? '<span class="tag warn">不公開</span>' : ""}</div><div>${tag(c)}</div></div></div>`;
}

function fileBlock(f) {
  const d = f.desc ? `<div class="fdesc">${esc(f.desc)}</div>` : "";
  if (f.kind === "jpg" || f.kind === "png" || f.kind === "gif" || f.kind === "webp") return `<figure><img src="${esc(f.url)}" alt="" class="zoom">${d}</figure>`;
  if (f.kind === "mp4" || f.kind === "mov") return `<figure><video src="${esc(f.url)}" controls playsinline preload="metadata"></video>${d}</figure>`;
  if (f.kind === "pdf") return `<figure><a class="btn2" href="${esc(f.url)}" target="_blank" rel="noopener">開啟 PDF 檔</a>${d}</figure>`;
  if (f.kind === "htmlsrc") return `<figure><button class="btn2 openhtml" data-url="${esc(f.url)}">開啟互動網頁</button>${d}</figure>`;
  return `<figure><a class="btn2" href="${esc(f.url)}" target="_blank" rel="noopener">開啟檔案</a>${d}</figure>`;
}
export function bigCard(c, person) {
  const p = c || person;
  if (!c || !c.hasCard) return `<div class="bc"><div class="bch"><h2>${esc(p.name)}</h2><div>${tag(p)}</div></div>
    <p class="note">這位同學以口頭說明為主，請直接聽他介紹。</p></div>`;
  if (c.hidden) return `<div class="bc"><div class="bch"><h2>${esc(p.name)}</h2><div>${tag(p)}</div></div>
    <p class="note">這位同學沒有公開作品卡片，請聽他口頭說明、看他現場展示的東西。</p></div>`;
  const q = (t, v) => v ? `<section><h4>${t}</h4><p>${esc(v).replace(/\n/g, "<br>")}</p></section>` : "";
  const links = (c.links || []).map(l => `<a class="btn2" href="${esc(/^https?:\/\//i.test(l.url) ? l.url : "https://" + l.url)}" target="_blank" rel="noopener">${esc(l.label || "作品網址")} ↗</a>`).join("");
  return `<div class="bc"><div class="bch"><span class="type">${esc(c.type || "")}</span><h2>${esc(c.title)}</h2>
    <div>${esc(c.name)} ${tag(c)} ${c.public ? "" : '<span class="tag warn">不公開（只有老師與本人看得到）</span>'}</div></div>
    ${c.thumb ? `<img class="bthumb zoom" src="${esc(c.thumb)}" alt="">` : ""}
    ${q("我要解決誰的什麼問題？", c.who)}${q("我的構想怎麼解決？", c.how)}${q("我的依據是什麼？", c.basis)}
    ${c.ask ? `<section class="ask"><h4>💬 我希望同學給我這方面的回饋</h4><p>${esc(c.ask).replace(/\n/g, "<br>")}</p></section>` : ""}
    ${links ? `<section><h4>作品網址</h4><div class="links">${links}</div></section>` : ""}
    ${(c.files || []).length ? `<section><h4>作品檔案</h4>${c.files.map(fileBlock).join("")}</section>` : ""}</div>`;
}
// 互動網頁：在無同源權限的沙盒裡開（避免學生的 HTML 碰到登入資料）
export function wireCard(root) {
  root.querySelectorAll(".openhtml").forEach(b => b.onclick = async () => {
    const src = await (await fetch(b.dataset.url)).text();
    const m = document.createElement("div"); m.className = "modal";
    m.innerHTML = `<div class="mbox wide"><button class="x">✕ 關閉</button><iframe sandbox="allow-scripts allow-forms allow-modals" style="width:100%;height:80vh;border:0;background:#fff"></iframe></div>`;
    m.querySelector("iframe").srcdoc = src; m.querySelector(".x").onclick = () => m.remove(); document.body.append(m);
  });
  root.querySelectorAll("img.zoom").forEach(i => i.onclick = () => {
    const m = document.createElement("div"); m.className = "modal"; m.innerHTML = `<img src="${i.src}" style="max-width:96vw;max-height:94vh">`; m.onclick = () => m.remove(); document.body.append(m);
  });
}
