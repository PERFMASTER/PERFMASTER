// PERFMASTER — Web Push (VAPID + chiffrement aes128gcm, RFC 8291/8292)
// Compatible Cloudflare Workers / Pages Functions : Web Crypto seulement,
// aucune dépendance Node. Aucun secret dans ce fichier ni à saisir dans
// le dashboard : la paire VAPID est générée automatiquement par le
// serveur au premier usage et stockée dans D1 (table push_config),
// jamais affichée ni renvoyée par une API. Si des secrets VAPID_*
// existent dans l'environnement, ils ont priorité (compatibilité),
// mais aucun n'est requis. Formats : publique base64url, point non
// compressé de 65 octets; privée base64url, scalaire P-256 de 32 octets.
// Contact : VAPID_SUBJECT optionnel (mailto: ou https:).

export function b64urlEncode(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(str) {
  const x = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(x + "=".repeat((4 - (x.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function concatBytes(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

// --- Paire VAPID : environnement en priorité, sinon D1 auto-générée ---
export async function generateVapidKeyPair() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { publicKey: b64urlEncode(pubRaw), privateKey: jwk.d };
}

const PUSH_CONFIG_SQL = `CREATE TABLE IF NOT EXISTS push_config (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`;

// Retourne { publicKey, privateKey, source } ou null si ni secrets
// d'environnement ni base D1. Génération concurrente protégée :
// INSERT OR IGNORE sur la clé primaire fixe 'vapid', puis relecture —
// tout le monde repart avec la même paire, une seule fois créée.
export async function getVapidKeys(env) {
  if (env && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, source: "env" };
  }
  const db = env && env.PERFMASTER_DB;
  if (!db) return null;
  await db.prepare(PUSH_CONFIG_SQL).run();
  const read = () => db.prepare(
    "SELECT public_key, private_key FROM push_config WHERE id = 'vapid'").first();
  let row = await read();
  if (!row) {
    const pair = await generateVapidKeyPair();
    await db.prepare(
      "INSERT OR IGNORE INTO push_config (id, public_key, private_key) VALUES ('vapid', ?, ?)")
      .bind(pair.publicKey, pair.privateKey).run();
    row = await read();
  }
  if (!row) throw new Error("push_config illisible après génération VAPID");
  return { publicKey: row.public_key, privateKey: row.private_key, source: "d1" };
}

// --- VAPID : JWT ES256 signé avec la clé privée (env ou D1) ---
export async function vapidAuthorization(endpoint, env, nowSec = Math.floor(Date.now() / 1000)) {
  const keys = env && env._vapidKeys ? env._vapidKeys : await getVapidKeys(env);
  if (!keys) throw new Error("Clés VAPID indisponibles (ni secrets, ni D1)");
  const pub = b64urlDecode(keys.publicKey);
  if (pub.length !== 65 || pub[0] !== 0x04) throw new Error("VAPID_PUBLIC_KEY invalide");
  const jwk = {
    kty: "EC", crv: "P-256",
    x: b64urlEncode(pub.slice(1, 33)),
    y: b64urlEncode(pub.slice(33, 65)),
    d: keys.privateKey,
  };
  const key = await crypto.subtle.importKey(
    "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = b64urlEncode(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64urlEncode(new TextEncoder().encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: nowSec + 12 * 3600,
    sub: env.VAPID_SUBJECT || "mailto:perfmaster@example.com",
  })));
  const unsigned = header + "." + payload;
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return "vapid t=" + unsigned + "." + b64urlEncode(sig) + ", k=" + keys.publicKey;
}

// --- Chiffrement du payload (RFC 8291, aes128gcm) ---
export async function encryptPushPayload(subscription, plaintext) {
  const uaPublic = b64urlDecode(subscription.keys.p256dh); // 65 octets
  const authSecret = b64urlDecode(subscription.keys.auth); // 16 octets
  const serverKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const uaKey = await crypto.subtle.importKey(
    "raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaKey }, serverKeys.privateKey, 256));

  const enc = new TextEncoder();
  const keyInfo = concatBytes(enc.encode("WebPush: info\0"), uaPublic, serverPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  // Un seul enregistrement : données + délimiteur 0x02 (dernier bloc).
  const record = concatBytes(enc.encode(plaintext), new Uint8Array([0x02]));
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, record));

  // En-tête aes128gcm : salt(16) || rs(4, gros-boutiste) || idlen(1) || clé serveur
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  return concatBytes(salt, rs, new Uint8Array([serverPublic.length]), serverPublic, ciphertext);
}

// Envoie une notification. Retourne { status } ; 404/410 = abonnement mort.
export async function sendWebPush(subscription, payloadObject, env, fetchFn = fetch) {
  const plaintext = JSON.stringify(payloadObject);
  // Plafond de taille : un payload push reste un rappel court.
  if (plaintext.length > 3500) throw new Error("Payload push trop volumineux");
  const body = await encryptPushPayload(subscription, plaintext);
  const res = await fetchFn(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, env),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "normal",
    },
    body,
    // Délai maximal : un service de push lent ne bloque pas le cron,
    // et il n'y a aucun réessai automatique (un seul envoi, borné).
    signal: AbortSignal.timeout(10000),
  });
  return { status: res.status, ok: res.status >= 200 && res.status < 300 };
}

// Configuré dès qu'on peut obtenir une paire : secrets d'environnement
// OU base D1 (génération automatique au premier usage).
export function pushConfigured(env) {
  return !!(env && ((env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) || env.PERFMASTER_DB));
}
