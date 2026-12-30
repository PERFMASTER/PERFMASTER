// POST   /api/push/subscribe  { endpoint, keys: { p256dh, auth } }
// DELETE /api/push/subscribe  { endpoint }
// Table push_subscriptions_v2 : séparée de l'ancienne push_subscriptions
// (schéma inconnu en prod) pour ne rien casser.
import { json, authUser, dbOr503, readJsonLimited, rateLimit, tooMany, validPushEndpoint } from "./_auth.js";

// Consentement : cet endpoint n'est appelé que depuis le bouton
// « Activer les notifications » (ou le test explicite), après la
// permission du navigateur. Aucun abonnement automatique à l'ouverture.
// La ligne créée ici (created_at) est la trace du consentement; le
// bouton « Désactiver sur cet appareil » la supprime (DELETE ci-dessous).
const MAX_DEVICES = 10;

function validSubscription(p) {
  return p && validPushEndpoint(p.endpoint)
    && typeof p.keys?.p256dh === "string" && p.keys.p256dh.length < 300
    && typeof p.keys?.auth === "string" && p.keys.auth.length < 100;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const noDb = dbOr503(env); if (noDb) return noDb;
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  const rl = await rateLimit(env, "push-subscribe-hour", user.id, 30, 3600);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  const parsed = await readJsonLimited(request, 30000);
  if (parsed.response) return parsed.response;
  const p = parsed.value;
  if (!validSubscription(p)) return json({ error: "invalid_subscription" }, 400);
  const id = crypto.randomUUID();
  await env.PERFMASTER_DB.prepare(
    `INSERT INTO push_subscriptions_v2(id, user_id, endpoint, p256dh, auth_secret, user_agent)
     VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id, p256dh = excluded.p256dh,
       auth_secret = excluded.auth_secret, user_agent = excluded.user_agent,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
    .bind(id, user.id, p.endpoint, p.keys.p256dh, p.keys.auth,
      (request.headers.get("User-Agent") || "").slice(0, 300)).run();
  // Plafond d'appareils par utilisateur : au-delà, les plus anciens
  // abonnements de CE compte sont retirés (jamais ceux d'un autre).
  await env.PERFMASTER_DB.prepare(
    `DELETE FROM push_subscriptions_v2 WHERE user_id = ? AND endpoint NOT IN
       (SELECT endpoint FROM push_subscriptions_v2 WHERE user_id = ?
        ORDER BY updated_at DESC LIMIT ?)`)
    .bind(user.id, user.id, MAX_DEVICES).run();
  return json({ ok: true });
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  const noDb = dbOr503(env); if (noDb) return noDb;
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  const parsed = await readJsonLimited(request, 30000);
  if (parsed.response) return parsed.response;
  const p = parsed.value;
  if (!p?.endpoint || typeof p.endpoint !== "string") return json({ error: "endpoint_required" }, 400);
  await env.PERFMASTER_DB.prepare(
    "DELETE FROM push_subscriptions_v2 WHERE user_id = ? AND endpoint = ?")
    .bind(user.id, p.endpoint).run();
  return json({ ok: true });
}
