// GET /api/push/vapid-public-key -> { publicKey } ou 503 si non configuré.
// La clé publique n'est pas un secret; la privée reste dans le secret
// Cloudflare VAPID_PRIVATE_KEY et ne transite jamais par le navigateur.
import { json } from "./_auth.js";

export async function onRequestGet(context) {
  const key = context.env.VAPID_PUBLIC_KEY;
  if (!key) return json({ error: "push_not_configured", configured: false }, 503);
  return json({ publicKey: key, configured: true });
}
