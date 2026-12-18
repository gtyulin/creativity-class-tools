// 把名單與作品卡片寫進 Firestore（cg_cards、cg_who、cg_meta/roster；cg_state/live 只在不存在時建立）
// 用你部署時登入的 Firebase CLI 帳號寫入，不需要另外下載服務帳號金鑰。
// 用法（在 repo 根目錄）：
//   npm install -g firebase-tools && firebase login
//   node tools/gallery-data/push.js <你的專案ID> [資料檔，預設 tools/gallery-data/sample-data.json] [--reset-state]
const fs = require("fs"), path = require("path");
// 找 firebase-tools：先照一般方式找，找不到就從 firebase 指令的安裝位置推回去（電腦裝了兩套 Node.js 時會用到）
function ft(mod) {
  try { return require("firebase-tools/" + mod); } catch (e) {
    const bin = require("child_process").execSync("command -v firebase", { encoding: "utf8", shell: "/bin/sh" }).trim();
    const root = path.resolve(path.dirname(fs.realpathSync(bin)), "..", "..");
    return require(path.join(root, mod));
  }
}
const { requireAuth } = ft("lib/requireAuth");
const { Client } = ft("lib/apiv2");
const args = process.argv.slice(2).filter(a => !a.startsWith("--"));
const PROJECT = args[0];
if (!PROJECT) { console.error("請給專案 ID，例如：node tools/gallery-data/push.js my-class-2026"); process.exit(1); }
const FILE = args[1] || path.join(__dirname, "sample-data.json");
const P = `projects/${PROJECT}/databases/(default)/documents`;
const enc = v => v === null || v === undefined ? { nullValue: null }
  : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const doc = (p, obj) => ({ update: { name: `${P}/${p}`, fields: enc(obj).mapValue.fields } });
(async () => {
  const acct = ft("lib/auth").getGlobalDefaultAccount();
  if (!acct) throw new Error("請先執行 firebase login");
  await requireAuth({ user: acct.user, tokens: acct.tokens });
  const c = new Client({ urlPrefix: "https://firestore.googleapis.com", apiVersion: "v1", auth: true });
  const d = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const writes = [];
  d.cards.forEach(x => writes.push(doc(`cg_cards/${x.sid}`, x)));
  Object.entries(d.allow).forEach(([e, sid]) => writes.push(doc(`cg_who/${e.toLowerCase()}`, { sid })));
  writes.push(doc("cg_meta/roster", { people: d.roster, updated: new Date().toISOString() }));
  let hasState = true;
  try { await c.get(`/${P}/cg_state/live`); } catch (e) { hasState = false; }
  if (!hasState || process.argv.includes("--reset-state"))
    writes.push(doc("cg_state/live", { sec: 0, seg: 0, running: false, endsAt: 0, remainMs: 20 * 60000, dur: 20 * 60000, msg: "", msgAt: 0, autoNext: false, ts: Date.now() }));
  for (let i = 0; i < writes.length; i += 400)
    await c.post(`/${P}:commit`, { writes: writes.slice(i, i + 400) });
  console.log("寫入", writes.length, "筆；上課狀態", hasState ? "保留" : "新建");
})().catch(e => { console.error("失敗：", e.message); process.exit(1); });
