// Auth partagée des endpoints push : même session que le backend
// perfmaster-api (jeton Bearer, table sessions/users dans la même D1).
// Le binding D1 du projet Pages doit s'appeler PERFMASTER_DB et pointer
// sur la même base que le backend (à confirmer dans l'inventaire).

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function authUser(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !env.PERFMASTER_DB) return null;
  const hash = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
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
