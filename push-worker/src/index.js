// PERFMASTER — Worker cron d'envoi des notifications Web Push.
// Pages Functions n'ont pas de cron : ce petit Worker tourne aux
// 5 minutes, lit les rappels dus dans la même D1 que l'app, envoie
// le push à chaque appareil abonné de l'utilisateur, marque envoyé
// et nettoie les abonnements expirés (404/410).
//
// Secrets requis (wrangler secret put / dashboard, jamais dans le code) :
//   VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT
// Binding D1 requis : PERFMASTER_DB (même base que perfmaster-api).

import { sendWebPush, pushConfigured } from "./push-lib.js";

const BATCH = 100;
const LATE_MS = 2 * 3600000; // un rappel de plus de 2 h en retard n'est plus envoyé

export async function runDueNotifications(env, now = Date.now(), fetchFn = fetch) {
  if (!env.PERFMASTER_DB) throw new Error("Binding D1 PERFMASTER_DB absent");
  if (!pushConfigured(env)) throw new Error("Clés VAPID absentes (secrets du Worker)");
  const db = env.PERFMASTER_DB;

  // Rappels trop vieux : marqués envoyés sans envoi, pour ne pas spammer.
  await db.prepare(
    "UPDATE scheduled_notifications SET sent_at = ? WHERE sent_at IS NULL AND send_at < ?")
    .bind(now, now - LATE_MS).run();

  const { results: due } = await db.prepare(
    `SELECT id, user_id, title, body, url, tag FROM scheduled_notifications
     WHERE sent_at IS NULL AND send_at <= ? ORDER BY send_at LIMIT ?`)
    .bind(now, BATCH).all();

  let sent = 0, cleaned = 0;
  for (const n of due) {
    const { results: subs } = await db.prepare(
      "SELECT endpoint, p256dh, auth_secret FROM push_subscriptions_v2 WHERE user_id = ?")
      .bind(n.user_id).all();
    const payload = { title: n.title, body: n.body, url: n.url || "./", tag: n.tag || n.id };
    for (const row of subs) {
      const sub = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_secret } };
      try {
        const r = await sendWebPush(sub, payload, env, fetchFn);
        if (r.ok) sent++;
        if (r.status === 404 || r.status === 410) {
          await db.prepare("DELETE FROM push_subscriptions_v2 WHERE endpoint = ?")
            .bind(row.endpoint).run();
          cleaned++;
        }
      } catch (e) {
        console.error("push send failed", e?.message || e);
      }
    }
    await db.prepare("UPDATE scheduled_notifications SET sent_at = ? WHERE id = ?")
      .bind(now, n.id).run();
  }

  // Ménage : rappels envoyés de plus de 30 jours.
  await db.prepare(
    "DELETE FROM scheduled_notifications WHERE sent_at IS NOT NULL AND sent_at < ?")
    .bind(now - 30 * 86400000).run();

  return { due: due.length, sent, cleaned };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDueNotifications(env));
  },
  // GET /health pour vérifier le déploiement sans exposer de secret.
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return new Response(JSON.stringify({
        ok: true, service: "perfmaster-push",
        db: !!env.PERFMASTER_DB, vapid: pushConfigured(env),
      }), { headers: { "Content-Type": "application/json" } });
    }
    return new Response("perfmaster-push", { status: 404 });
  },
};
