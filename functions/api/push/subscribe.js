// POST   /api/push/subscribe  { endpoint, keys: { p256dh, auth } }
// DELETE /api/push/subscribe  { endpoint }
// Table push_subscriptions_v2 : séparée de l'ancienne push_subscriptions
// (schéma inconnu en prod) pour ne rien casser.
import { json, authUser, dbOr503 } from "./_auth.js";

function validSubscription(p) {
  return p && typeof p.endpoint === "string" && /^https:\/\//.test(p.endpoint)
    && p.endpoint.length < 2000
    && typeof p.keys?.p256dh === "string" && p.keys.p256dh.length < 300
    && typeof p.keys?.auth === "string" && p.keys.auth.length < 100;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const noDb = dbOr503(env); if (noDb) return noDb;
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  let p; try { p = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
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
  return json({ ok: true });
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  const noDb = dbOr503(env); if (noDb) return noDb;
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  let p; try { p = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  if (!p?.endpoint) return json({ error: "endpoint_required" }, 400);
  await env.PERFMASTER_DB.prepare(
    "DELETE FROM push_subscriptions_v2 WHERE user_id = ? AND endpoint = ?")
    .bind(user.id, p.endpoint).run();
  return json({ ok: true });
}
