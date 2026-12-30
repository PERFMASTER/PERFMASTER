// POST /api/push/test — envoie une vraie notification push à tous les
// appareils abonnés de l'utilisateur connecté. Sert à valider la chaîne
// complète (clés VAPID, abonnement, service worker) après configuration.
import { json, authUser, dbOr503, rateLimit, tooMany } from "./_auth.js";
import { sendWebPush, pushConfigured } from "../../_push-lib.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  const noDb = dbOr503(env); if (noDb) return noDb;
  if (!pushConfigured(env)) return json({ error: "push_not_configured" }, 503);
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  // Bouton de test explicite seulement, et borné : 6 envois/heure.
  const rl = await rateLimit(env, "push-test-hour", user.id, 6, 3600);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  const { results } = await env.PERFMASTER_DB.prepare(
    "SELECT endpoint, p256dh, auth_secret FROM push_subscriptions_v2 WHERE user_id = ? LIMIT 10")
    .bind(user.id).all();
  if (!results.length) return json({ error: "no_subscription" }, 404);
  const payload = {
    title: "PERFMASTER",
    body: "Notification push de test : ça marche, même app fermée. 🎉",
    url: "./", tag: "perfmaster-push-test",
  };
  const statuses = [];
  for (const row of results) {
    const sub = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_secret } };
    try {
      const r = await sendWebPush(sub, payload, env);
      statuses.push(r.status);
      if (r.status === 404 || r.status === 410) {
        await env.PERFMASTER_DB.prepare(
          "DELETE FROM push_subscriptions_v2 WHERE endpoint = ? AND user_id = ?")
          .bind(row.endpoint, user.id).run();
      }
    } catch (e) {
      statuses.push(String(e?.message || e));
    }
  }
  return json({ ok: statuses.some((s) => s >= 200 && s < 300), statuses });
}
