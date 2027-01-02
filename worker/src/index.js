// مرسل إشعارات روضة القرآن. المفتاح السري يُحفظ في Cloudflare باسم SERVICE_ACCOUNT ولا يوضع هنا أبدًا.
const PROJECT = "rawdat-quran";
const WEB_KEY = "AIzaSyBD1iGUluyeosRpFWZPHVw3NGQHnqmubnI"; // مفتاح عام
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/`;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const b64 = (x) => btoa(typeof x === "string" ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
let cached;

async function accessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp > now + 60) return cached.token;
  const sa = JSON.parse(env.SERVICE_ACCOUNT);
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const body = b64(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64(JSON.stringify({
    iss: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging" }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(body));
  const r = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: body + "." + b64(sig) }) })).json();
  if (!r.access_token) throw new Error("service account rejected");
  cached = { token: r.access_token, exp: now + 3600 };
  return cached.token;
}

async function doc(path, token) {
  const r = await fetch(DOCS + path, { headers: { Authorization: "Bearer " + token } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("firestore " + r.status);
  const out = {};
  for (const [k, v] of Object.entries((await r.json()).fields || {})) out[k] = Object.values(v)[0];
  return out;
}

async function push(target, title, body, token) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ message: { ...target, notification: { title, body }, android: { priority: "high" } } }) });
  return r.ok;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (request.method !== "POST") return reply({ ok: true, ready: !!env.SERVICE_ACCOUNT });
    try {
      // 1) من المرسل؟ تتحقق Google من رمز الدخول
      const idToken = (request.headers.get("Authorization") || "").replace("Bearer ", "");
      const who = await (await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + WEB_KEY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) })).json();
      const uid = who.users && who.users[0] && who.users[0].localId;
      if (!uid) return reply({ error: "not signed in" }, 401);
      const token = await accessToken(env);
      const me = await doc("users/" + uid, token);
      const input = await request.json();
      const safe = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(s);
      // 2) إعلان الإدارة: يصل إلى جميع الأولياء
      if (input.announcement) {
        if (!me || me.role !== "admin" || !safe(input.announcement)) return reply({ error: "not allowed" }, 403);
        const a = await doc("announcements/" + input.announcement, token);
        if (!a) return reply({ error: "not found" }, 404);
        return reply({ sent: (await push({ topic: "parents" }, "إعلان من المدرسة", a.name, token)) ? 1 : 0 });
      }
      // 3) حصة الأستاذ: عشرة تلاميذ على الأكثر في الطلب الواحد (حدّ الخطة المجانية)
      if (!me || me.role !== "teacher" || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !(Array.isArray(input.students) || input.report)) return reply({ error: "not allowed" }, 403);
      // تقرير نهاية الحصة: إشعار لهاتف الإدارة
      if (input.report) {
        const t = await doc("teachers/" + uid, token);
        const names = (Array.isArray(input.report.away) ? input.report.away : []).filter((n) => typeof n === "string").slice(0, 40).map((n) => n.slice(0, 60));
        const q = await (await fetch(DOCS.slice(0, -1) + ":runQuery", { method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "users" }], where: { fieldFilter: { field: { fieldPath: "role" }, op: "EQUAL", value: { stringValue: "admin" } } }, limit: 3 } }) })).json();
        let admin = 0;
        for (const row of q.filter((x) => x.document)) {
          const a = await doc("tokens/" + row.document.name.split("/").pop(), token);
          if (a && a.token && (await push({ token: a.token }, "انتهت حصة " + ((t && t.name) || "أستاذ"),
            names.length ? `الغائبون (${names.length}): ${names.join("، ")}` : "لا غياب، الجميع حاضرون", token))) admin++;
        }
        return reply({ admin });
      }
      let sent = 0;
      for (const id of input.students.slice(0, 10).filter(safe)) {
        const s = await doc("students/" + id, token);
        if (!s || !me.classId || s.classId !== me.classId || !s.parentUid) continue;
        const t = await doc("tokens/" + s.parentUid, token);
        if (!t || !t.token) continue;
        const d = await doc(`students/${id}/days/${input.date}`, token);
        if (!d) continue;
        const away = d.st === "a";
        if (await push({ token: t.token }, away ? "غياب " + s.name : "حصة " + s.name,
          away ? "تغيّب عن الحصة يوم " + input.date : `الحفظ: ${d.done || "—"} · التكرار: ${d.rev || "—"} · التقدير: ${d.rate || "—"} · الواجب: ${d.next || "—"}`, token)) sent++;
      }
      return reply({ sent });
    } catch (e) {
      return reply({ error: String(e.message || e) }, 500);
    }
  },
};
