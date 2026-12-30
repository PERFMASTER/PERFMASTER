// POST /api/push/reminders { reminders: [{ dedupeKey, sendAt, title, body, url, tag }] }
// L'app calcule ses rappels (préparation 1 h avant / veille 20 h, repas
// -15 min, récupération +15 min) et les envoie ici.
//
// Resynchronisation par DIFF, jamais par remplacement aveugle :
// - un rappel inchangé (même dedupe_key, même send_at, même contenu)
//   n'est ni supprimé ni réécrit;
// - sent_at n'est JAMAIS réinitialisé : un rappel déjà envoyé ne repart
//   pas, même si l'app resynchronise à chaque ouverture;
// - seuls les rappels futurs non envoyés absents de la nouvelle liste
//   (séance déplacée/supprimée) sont retirés; un changement d'heure crée
//   une nouvelle dedupe_key (prep:...:start) et l'ancienne, future et non
//   envoyée, est retirée dans la même synchro.
import { json, authUser, dbOr503, readJsonLimited, rateLimit, tooMany } from "./_auth.js";

const MAX_REMINDERS = 200;
const MAX_AHEAD_MS = 14 * 86400000;

export function sanitizeReminders(input, now = Date.now()) {
  if (!Array.isArray(input)) return null;
  const seen = new Set();
  const out = [];
  for (const r of input.slice(0, MAX_REMINDERS)) {
    if (!r || typeof r.dedupeKey !== "string" || !r.dedupeKey || r.dedupeKey.length > 200) continue;
    const sendAt = Number(r.sendAt);
    // Strictement futur : un rappel dont l'heure est déjà passée n'est pas
    // (ré)inséré, donc jamais envoyé immédiatement à la resynchronisation.
    if (!Number.isFinite(sendAt) || sendAt <= now || sendAt > now + MAX_AHEAD_MS) continue;
    if (seen.has(r.dedupeKey)) continue;
    seen.add(r.dedupeKey);
    out.push({
      dedupeKey: r.dedupeKey,
      sendAt: Math.round(sendAt),
      title: String(r.title || "PERFMASTER").slice(0, 120),
      body: String(r.body || "").slice(0, 400),
      // URL relative seulement : un rappel ne doit jamais ouvrir un
      // site externe au toucher (hameçonnage via notification).
      url: typeof r.url === "string" && r.url.length < 300
        && (r.url.startsWith("./") || (r.url.startsWith("/") && !r.url.startsWith("//")))
        ? r.url : "./",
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
  // L'app resynchronise de façon débouncée et seulement si la liste
  // change; 60/min laisse une large marge sans permettre de marteler D1.
  const rl = await rateLimit(env, "push-reminders-min", user.id, 60, 60);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  const parsed = await readJsonLimited(request, 200000);
  if (parsed.response) return parsed.response;
  const p = parsed.value;
  const now = Date.now();
  const reminders = sanitizeReminders(p?.reminders, now);
  if (!reminders) return json({ error: "invalid_reminders" }, 400);

  const db = env.PERFMASTER_DB;
  const { results: existing } = await db.prepare(
    `SELECT dedupe_key, send_at, title, body, url, tag, sent_at
     FROM scheduled_notifications WHERE user_id = ?`)
    .bind(user.id).all();
  const byKey = new Map(existing.map(r => [r.dedupe_key, r]));
  const wanted = new Set(reminders.map(r => r.dedupeKey));
  const statements = [];
  let unchanged = 0, upserted = 0, removed = 0;

  for (const r of reminders) {
    const cur = byKey.get(r.dedupeKey);
    if (cur && cur.send_at === r.sendAt && cur.title === r.title &&
        cur.body === r.body && cur.url === r.url && cur.tag === r.tag) {
      unchanged++; // inchangé (envoyé ou non) : on ne touche à rien
      continue;
    }
    if (cur && cur.sent_at !== null) {
      // Déjà envoyé avec un contenu différent : ne jamais le ressusciter.
      unchanged++;
      continue;
    }
    upserted++;
    statements.push(db.prepare(
      `INSERT INTO scheduled_notifications(id, user_id, dedupe_key, send_at, title, body, url, tag)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, dedupe_key) DO UPDATE SET
         send_at = excluded.send_at, title = excluded.title, body = excluded.body,
         url = excluded.url, tag = excluded.tag
       WHERE scheduled_notifications.sent_at IS NULL`)
      .bind(crypto.randomUUID(), user.id, r.dedupeKey, r.sendAt, r.title, r.body, r.url, r.tag));
  }
  for (const cur of existing) {
    if (cur.sent_at === null && cur.send_at > now && !wanted.has(cur.dedupe_key)) {
      removed++;
      statements.push(db.prepare(
        "DELETE FROM scheduled_notifications WHERE user_id = ? AND dedupe_key = ? AND sent_at IS NULL")
        .bind(user.id, cur.dedupe_key));
    }
  }
  if (statements.length) await db.batch(statements);
  return json({ ok: true, stored: reminders.length, unchanged, upserted, removed });
}
