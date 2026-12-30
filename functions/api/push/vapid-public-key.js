// GET /api/push/vapid-public-key -> { publicKey, configured:true }
// La paire VAPID est générée automatiquement par le serveur au premier
// usage et stockée dans D1 (table push_config) : aucun secret à saisir
// dans le dashboard. Si des secrets VAPID_* existent, ils ont priorité.
// Seule la clé publique sort d'ici; la privée ne quitte jamais le serveur.
import { json, rateLimit, tooMany, hashKey } from "../_guard.js";
import { getVapidKeys } from "../../_push-lib.js";

export async function onRequestGet(context) {
  // Clé publique seulement; la limite évite juste de marteler D1.
  // L'IP n'est jamais stockée en clair (hachée avant compteur).
  if (context.env.PERFMASTER_DB) {
    const ipHash = await hashKey(context.request.headers.get("CF-Connecting-IP") || "unknown");
    const rl = await rateLimit(context.env, "vapid-key-min", ipHash, 60, 60);
    if (!rl.ok) return tooMany(rl.retryAfterSec);
  }
  try {
    const keys = await getVapidKeys(context.env);
    if (!keys) return json({ error: "push_not_configured", configured: false }, 503);
    return json({ publicKey: keys.publicKey, configured: true });
  } catch (e) {
    return json({ error: "push_config_failed", configured: false }, 503);
  }
}
