// PERFMASTER — Worker cron d'envoi des notifications Web Push.
// Pages Functions n'ont pas de cron : ce petit Worker tourne aux
// 5 minutes, lit les rappels dus dans la même D1 que l'app, envoie
// le push à chaque appareil abonné de l'utilisateur, marque envoyé
// et nettoie les abonnements expirés (404/410).
//
// Aucun secret à saisir : la paire VAPID est générée automatiquement
// par le serveur au premier usage et stockée dans D1 (push_config).
// Si des secrets VAPID_* existent, ils ont priorité (compatibilité).
// Binding D1 requis : PERFMASTER_DB (même base que perfmaster-api).

import { sendWebPush, pushConfigured, getVapidKeys } from "./push-lib.js";

const BATCH = 100;
const LATE_MS = 2 * 3600000; // un rappel de plus de 2 h en retard n'est plus envoyé

export async function runDueNotifications(env, now = Date.now(), fetchFn = fetch) {
  if (!env.PERFMASTER_DB) throw new Error("Binding D1 PERFMASTER_DB absent");
  if (!pushConfigured(env)) throw new Error("Push non configuré (binding D1 absent)");
  const db = env.PERFMASTER_DB;
  const runEnv = { ...env, _vapidKeys: await getVapidKeys(env) };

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
    // Réservation AVANT envoi : si deux exécutions du cron se
    // chevauchent, une seule gagne cette mise à jour conditionnelle et
    // envoie; l'autre passe son tour. Jamais de doublon, jamais de
    // réessai en boucle — au pire, un rappel réservé puis interrompu
    // n'est pas renvoyé (registre anti-doublon sent_at conservé).
    const claim = await db.prepare(
      "UPDATE scheduled_notifications SET sent_at = ? WHERE id = ? AND sent_at IS NULL")
      .bind(now, n.id).run();
    if (!claim.meta || claim.meta.changes !== 1) continue;
    const { results: subs } = await db.prepare(
      "SELECT endpoint, p256dh, auth_secret FROM push_subscriptions_v2 WHERE user_id = ? LIMIT 10")
      .bind(n.user_id).all();
    const payload = { title: n.title, body: n.body, url: n.url || "./", tag: n.tag || n.id };
    let delivered = 0, permanent = 0;
    for (const row of subs) {
      const sub = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_secret } };
      try {
        const r = await sendWebPush(sub, payload, runEnv, fetchFn);
        if (r.ok) { sent++; delivered++; }
        if (r.status === 404 || r.status === 410) { permanent++;
          await db.prepare("DELETE FROM push_subscriptions_v2 WHERE endpoint = ? AND user_id = ?")
            .bind(row.endpoint, n.user_id).run();
          cleaned++;
        }
      } catch (e) {
        console.error("push send failed", e?.message || e);
      }
    }
    // Aucun appareil livré et échec non définitif (réseau, 5xx, ou
    // aucun abonnement pour l'instant) : on libère la réservation et on
    // réessaiera au prochain cron, borné par la fenêtre LATE_MS (2 h)
    // au-delà de laquelle le rappel est abandonné sans spam. Avant, un
    // échec transitoire perdait le rappel pour toujours.
    if (delivered === 0 && !(subs.length > 0 && permanent === subs.length)) {
      await db.prepare(
        "UPDATE scheduled_notifications SET sent_at = NULL, send_at = ? WHERE id = ?")
        .bind(now + 5 * 60000, n.id).run();
    }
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
