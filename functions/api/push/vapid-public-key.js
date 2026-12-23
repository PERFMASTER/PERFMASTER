// GET /api/push/vapid-public-key -> { publicKey, configured:true }
// La paire VAPID est générée automatiquement par le serveur au premier
// usage et stockée dans D1 (table push_config) : aucun secret à saisir
// dans le dashboard. Si des secrets VAPID_* existent, ils ont priorité.
// Seule la clé publique sort d'ici; la privée ne quitte jamais le serveur.
import { json } from "./_auth.js";
import { getVapidKeys } from "../../_push-lib.js";

export async function onRequestGet(context) {
  try {
    const keys = await getVapidKeys(context.env);
    if (!keys) return json({ error: "push_not_configured", configured: false }, 503);
    return json({ publicKey: keys.publicKey, configured: true });
  } catch (e) {
    return json({ error: "push_config_failed", configured: false }, 503);
  }
}
