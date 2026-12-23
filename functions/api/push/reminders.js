// POST /api/push/reminders { reminders: [{ dedupeKey, sendAt, title, body, url, tag }] }
// L'app calcule ses rappels (préparation 1 h avant / veille 20 h, repas
// -15 min, récupération +15 min) et les envoie ici. On remplace les
// rappels futurs non envoyés de l'utilisateur par la nouvelle liste :
// déduplication par dedupe_key, et une séance déplacée/supprimée dans
// l'app disparaît donc aussi côté serveur au prochain envoi.
import { json, authUser, dbOr503 } from "./_auth.js";

const MAX_REMINDERS = 200;
const MAX_AHEAD_MS = 14 * 86400000;

export function sanitizeReminders(input, now = Date.now()) {
  if (!Array.isArray(input)) return null;
  const seen = new Set();
  const out = [];
  for (const r of input.slice(0, MAX_REMINDERS)) {
    if (!r || typeof r.dedupeKey !== "string" || !r.dedupeKey || r.dedupeKey.length > 200) continue;
    const sendAt = Number(r.sendAt);
    if (!Number.isFinite(sendAt) || sendAt < now - 5 * 60000 || sendAt > now + MAX_AHEAD_MS) continue;
    if (seen.has(r.dedupeKey)) continue;
    seen.add(r.dedupeKey);
    out.push({
      dedupeKey: r.dedupeKey,
      sendAt: Math.round(sendAt),
      title: String(r.title || "PERFMASTER").slice(0, 120),
      body: String(r.body || "").slice(0, 400),
      url: typeof r.url === "string" && r.url.length < 300 ? r.url : "./",
      tag: String(r.tag || r.dedupeKey).slice(0, 120),
    });
  }
  return out;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const noDb = dbOr503(env); if (noDb) return noDb;
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  let p; try { p = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const reminders = sanitizeReminders(p?.reminders);
  if (!reminders) return json({ error: "invalid_reminders" }, 400);

  const db = env.PERFMASTER_DB;
  const statements = [
    db.prepare(
      "DELETE FROM scheduled_notifications WHERE user_id = ? AND sent_at IS NULL AND send_at > ?")
      .bind(user.id, Date.now() - 5 * 60000),
  ];
  for (const r of reminders) {
    statements.push(db.prepare(
      `INSERT INTO scheduled_notifications(id, user_id, dedupe_key, send_at, title, body, url, tag)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, dedupe_key) DO UPDATE SET
         send_at = excluded.send_at, title = excluded.title, body = excluded.body,
         url = excluded.url, tag = excluded.tag, sent_at = NULL
       WHERE scheduled_notifications.sent_at IS NULL`)
      .bind(crypto.randomUUID(), user.id, r.dedupeKey, r.sendAt, r.title, r.body, r.url, r.tag));
  }
  await db.batch(statements);
  return json({ ok: true, stored: reminders.length });
}
