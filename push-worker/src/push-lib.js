// PERFMASTER — Web Push (VAPID + chiffrement aes128gcm, RFC 8291/8292)
// Compatible Cloudflare Workers / Pages Functions : Web Crypto seulement,
// aucune dépendance Node. Aucun secret dans ce fichier : la clé privée
// VAPID vient de l'environnement (secret Cloudflare VAPID_PRIVATE_KEY,
// format base64url du scalaire P-256 de 32 octets), la clé publique de
// VAPID_PUBLIC_KEY (base64url, point non compressé de 65 octets) et le
// contact de VAPID_SUBJECT (mailto: ou https:).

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

// --- VAPID : JWT ES256 signé avec la clé privée du secret Cloudflare ---
export async function vapidAuthorization(endpoint, env, nowSec = Math.floor(Date.now() / 1000)) {
  const pub = b64urlDecode(env.VAPID_PUBLIC_KEY);
  if (pub.length !== 65 || pub[0] !== 0x04) throw new Error("VAPID_PUBLIC_KEY invalide");
  const jwk = {
    kty: "EC", crv: "P-256",
    x: b64urlEncode(pub.slice(1, 33)),
    y: b64urlEncode(pub.slice(33, 65)),
    d: env.VAPID_PRIVATE_KEY,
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
  return "vapid t=" + unsigned + "." + b64urlEncode(sig) + ", k=" + env.VAPID_PUBLIC_KEY;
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
  const body = await encryptPushPayload(subscription, JSON.stringify(payloadObject));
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
  });
  return { status: res.status, ok: res.status >= 200 && res.status < 300 };
}

export function pushConfigured(env) {
  return !!(env && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}
