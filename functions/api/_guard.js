// PERFMASTER — garde partagée des Pages Functions (30 déc. 2026).
// Authentification (même session Bearer que le backend perfmaster-api,
// tables sessions/users dans la même D1) + limites de fréquence par
// utilisateur (plafonds de dépense : IA, USDA, push) + lecture JSON bornée.
//
// Les compteurs vivent dans D1 (table api_rate_limits, créée au besoin
// comme push_config) : fenêtre fixe, incrément atomique en une requête.
// Aucune table n'est exposée publiquement; chaque endpoint authentifié
// ne lit/écrit que les lignes de l'utilisateur de la session.

export function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashKey(text) {
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text))));
}

// Retourne l'utilisateur de la session ou null. Ne renvoie jamais
// d'autre compte : la jointure part du jeton présenté.
export async function authUser(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || token.length > 512 || !env.PERFMASTER_DB) return null;
  const hash = await hashKey(token);
  const row = await env.PERFMASTER_DB.prepare(
    `SELECT u.id, u.username, s.expires_at FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND u.disabled = 0`).bind(hash).first();
  if (!row || Date.parse(row.expires_at) <= Date.now()) return null;
  return row;
}

export function dbOr503(env) {
  return env.PERFMASTER_DB ? null : json({ error: "db_not_configured" }, 503);
}

// Corps JSON borné : refuse avant analyse si la taille déclarée ou
// réelle dépasse maxBytes. Retourne { value } ou { response } (413/400).
export async function readJsonLimited(request, maxBytes) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > maxBytes) return { response: json({ error: "payload_too_large" }, 413) };
  const text = await request.text();
  if (text.length > maxBytes) return { response: json({ error: "payload_too_large" }, 413) };
  try { return { value: JSON.parse(text) }; }
  catch { return { response: json({ error: "bad_json" }, 400) }; }
}

const RATE_LIMIT_SQL = `CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket TEXT NOT NULL,
  rl_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, rl_key)
)`;

// Fenêtre fixe : au plus `limit` appels par `windowSec` pour ce
// (bucket, key). Retourne { ok, retryAfterSec }. En cas d'erreur D1,
// échec fermé (ok:false) : les endpoints coûteux ne doivent jamais
// devenir illimités parce que le compteur est en panne — de toute
// façon l'authentification dépend de la même base.
export async function rateLimit(env, bucket, key, limit, windowSec, nowSec = Math.floor(Date.now() / 1000)) {
  const db = env && env.PERFMASTER_DB;
  if (!db) return { ok: false, retryAfterSec: windowSec };
  try {
    await db.prepare(RATE_LIMIT_SQL).run();
    const windowStart = Math.floor(nowSec / windowSec) * windowSec;
    const row = await db.prepare(
      `INSERT INTO api_rate_limits(bucket, rl_key, window_start, count)
       VALUES (?, ?, ?, 1)
       ON CONFLICT(bucket, rl_key) DO UPDATE SET
         count = CASE WHEN window_start = excluded.window_start THEN count + 1 ELSE 1 END,
         window_start = excluded.window_start
       RETURNING count`).bind(bucket, String(key), windowStart).first();
    const count = Number(row?.count || 0);
    if (count > limit) {
      return { ok: false, retryAfterSec: Math.max(1, windowStart + windowSec - nowSec) };
    }
    return { ok: true, retryAfterSec: 0 };
  } catch (e) {
    console.error("rateLimit", bucket, e?.message || e);
    return { ok: false, retryAfterSec: 60 };
  }
}

export function tooMany(retryAfterSec) {
  return json({ error: "rate_limited", retryAfterSec },
    429, { "Retry-After": String(Math.max(1, retryAfterSec || 60)) });
}

// Hôtes de push légitimes (Chrome/Edge/Firefox/Safari). Empêche
// d'enregistrer un endpoint arbitraire que le serveur appellerait
// ensuite (SSRF / relais de requêtes) : seuls les services de push
// des navigateurs sont acceptés.
const PUSH_HOSTS = [
  "fcm.googleapis.com",                 // Chrome / Android
  "updates.push.services.mozilla.com",  // Firefox
  "web.push.apple.com",                 // Safari
];
const PUSH_HOST_SUFFIXES = [".notify.windows.com"]; // Edge / Windows

export function validPushEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length >= 2000) return false;
  let url;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host)
    || PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s));
}
