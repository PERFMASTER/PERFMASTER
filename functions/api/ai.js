// PERFMASTER — proxy IA Gemini (Cloudflare Pages Function)
//
// PRINCIPE DE ROUTAGE (2026-12-23) : Gemini est le cerveau principal
// d'interprétation de l'assistant. N'importe quel utilisateur, avec
// n'importe quels mots — formel, slang, fautes, sans accents, anglais
// mélangé, phrase incomplète — doit être compris. Le parseur local du
// navigateur ne sert que de repli rapide pour les cas évidents
// (aliments simples strictement quantifiés, cibles) et hors-ligne; il
// ne contredit jamais l'IA et ne produit aucune action sur une phrase
// ambiguë. Toute phrase ambiguë, mal orthographiée ou nouvelle arrive
// ici. Si l'intention reste incertaine, l'IA pose UNE question de
// clarification utile (action "clarify") plutôt que « je n'ai pas
// compris ». Confirmation avant toute écriture/suppression : côté app,
// inchangée.
//
// La clé Gemini vit UNIQUEMENT côté serveur, dans le secret Cloudflare
// GEMINI_API_KEY. Elle n'apparaît jamais dans index.html ni dans le
// navigateur. Sans secret, on répond 503 { error:"ai_not_configured" }
// et le front retombe sur son parseur local + clarification.
//
// Le front appelle POST /api/ai avec { text, today, sessions, context,
// history, pending } ou { image:{mimeType,data} }.

import { json, authUser, dbOr503, readJsonLimited, rateLimit, tooMany } from "./_guard.js";

const MAX_TEXT = 2000;
const MAX_IMAGE_B64 = 6_000_000; // ~4,5 Mo d'image
const MAX_BODY = 6_500_000;      // image + texte + contexte, rien de plus
const MAX_CONTEXT_CHARS = 8000;  // le contexte du jour reste un résumé
// Plafonds de dépense (30 déc. 2026) : session obligatoire, puis
// 20 requêtes/min et 400/jour par utilisateur, 30 photos/jour, et un
// plafond global de 3000/jour qui borne la facture Gemini même si
// plusieurs comptes sont créés. Au-delà : 429, le front retombe sur
// son parseur local + clarification.
const LIMITS = [
  ["ai-min", 20, 60],
  ["ai-day", 400, 86400],
];
// Chaîne de modèles : le modèle par défaut historique (gemini-2.0-flash)
// répond 404 depuis son retrait — constaté en production le 1er janv.
// 2027, ce qui cassait l'assistant ET l'analyse photo (repli local
// fautif côté app). On essaie donc plusieurs modèles, dans l'ordre :
// celui configuré dans Cloudflare (GEMINI_MODEL) d'abord, puis des
// modèles récents. Un 404/400 (modèle inconnu/retiré) passe au suivant;
// un 429 (quota) arrête tout de suite pour ne pas brûler le plafond.
let LAST_GOOD_MODEL = null; // mémorisé par isolate : évite de retenter les modèles morts à chaque requête
export function modelChain(env) {
  const chain = [env?.GEMINI_MODEL, LAST_GOOD_MODEL, "gemini-3.5-flash-lite",
    "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"]
    .map((m) => String(m || "").trim()).filter(Boolean);
  return [...new Set(chain)];
}

export async function callGemini(env, parts, fetchFn = fetch) {
  const isImage = parts.some((p) => p.inlineData);
  let lastStatus = 0;
  for (const model of modelChain(env)) {
    let res;
    try {
      res = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          // Timeout court par modèle : un modèle mort ne doit pas faire
          // attendre 30 s avant le repli (constaté : 33 s pour un 404).
          signal: AbortSignal.timeout(isImage ? 20000 : 12000),
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 1024 },
          }),
        }
      );
    } catch {
      lastStatus = 0; // réseau/timeout : essayer le modèle suivant
      continue;
    }
    if (res.ok) { LAST_GOOD_MODEL = model; return { res, model }; }
    lastStatus = res.status;
    if (res.status === 429) break; // quota : ne pas insister
    // 404/400/403 = modèle retiré ou non accessible avec cette clé :
    // modèle suivant. 5xx : idem, borné par la longueur de la chaîne.
  }
  return { res: null, status: lastStatus };
}

function systemPrompt(today, sessions, dayContext, history, pending) {
  return `Tu es le cerveau d'interprétation de l'assistant PERFMASTER, une app de nutrition et d'entraînement d'endurance. Ton travail : comprendre ce que l'utilisateur veut, quelles que soient ses formulations — français formel ou informel québécois, slang, fautes d'orthographe, sans accents, anglais mélangé, abréviations (ajd, tantot, c tu, peu tu), phrase incomplète ou dictée vocale approximative. Ne dépends d'aucun mot-clé précis : raisonne sur l'intention.
Date du jour : ${today}.
Séances planifiées des 14 prochains jours : ${JSON.stringify(sessions || [])}
Contexte du jour (cibles, déjà enregistré, reste, dépense estimée) : ${typeof dayContext === 'string' ? dayContext : JSON.stringify(dayContext || {})}
Historique récent de la conversation (pour le contexte, ex. « déplace-la », « celui de tantôt », « oui mais à 18 h ») : ${JSON.stringify(history || [])}
Question en attente de l'assistant, si l'utilisateur y répond : ${JSON.stringify(pending || null)}

Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, dans UN de ces formats. Ajoute toujours "intent" (mot court) et "confidence" (0 à 1). Si ta confiance est sous 0.6 ou si deux interprétations plausibles mènent à des actions différentes, choisis "clarify" avec une question courte et précise, jamais une action devinée.

1. Enregistrer un repas ou une boisson, quelle que soit la formulation (« j'ai mangé », « enregistrer le bol… », « lunch was… », « 2 toasts au beurre de pinottes », photo) :
{"action":"log_food","intent":"log_food","confidence":0.9,"foods":[{"name":"Riz cuit · 200 g","grams":200,"c":56,"p":5,"f":1}]}
c/p/f = glucides/protéines/lipides en grammes pour la quantité indiquée. Estime les quantités raisonnables si elles ne sont pas données, en le reflétant dans le nom.
PLAT COMPOSÉ / RESTAURANT / MARQUE (bol, burger, poutine, pizza, sandwich, sushi, boisson de marque, n'importe quel plat servi complet, avec ou sans marque nommée) : estime le PLAT COMPLET tel que servi, en UN item nommé avec le plat et la marque si elle est dite, ex. {"name":"Bol poulet et fines herbes (Tim Hortons)","grams":450,"c":55,"p":38,"f":16}. Macros réalistes de portion complète (féculent, sauce, gras de cuisson inclus); un plat complet fait rarement moins de 400 kcal. N'écrase JAMAIS un plat en un seul ingrédient générique (jamais « poulet cuit 100 g » pour un bol au poulet). Plusieurs items si l'utilisateur en nomme plusieurs (plat + boisson). Si le plat est vraiment trop inconnu pour estimer honnêtement, choisis clarify et demande sa composition.

2. Planifier une séance, quelle que soit la formulation (« je vais rouler… », « demain gros bloc », « add a ride friday », « muscu tantôt 1 h ») :
{"action":"plan_session","intent":"plan_session","confidence":0.9,"date":"YYYY-MM-DD","time":"HH:MM ou null","sport":"bike|run|strength|swim|ski","hours":3,"zone":2,"label":"Zone 2"}
Résous la date à partir de la date du jour : demain, après-demain, dans X jours, jour de semaine = prochaine occurrence, « le 28 », ce soir/ce matin/tantôt = aujourd'hui. Sans date dite, aujourd'hui. time = heure de départ si dite, sinon null. hours estimé si non dit mais déductible; sinon clarify. zone 1 à 5 si mentionnée, sinon 2.

3. Supprimer une séance planifiée, quelle que soit la formulation (« supprime », « annule », « enlève-moi ça », « cancel tomorrow's ride », « je ferai pas celle de ce matin ») :
{"action":"delete_session","intent":"delete_session","confidence":0.9,"date":"YYYY-MM-DD","sport":"bike|run|strength|swim|ski ou null","period":"morning|afternoon|evening ou null"}
Utilise les séances ci-dessus pour identifier la bonne; si aucune ne correspond, réponds quand même avec la date dite, l'app le dira honnêtement. Si plusieurs correspondent et que rien ne les départage, clarify en les nommant.

4. Modifier/déplacer une séance planifiée (heure, durée ou jour; « déplace-la à 18h20 », « mets-la plus courte », « push it to friday ») :
{"action":"modify_session","intent":"modify_session","confidence":0.9,"date":"YYYY-MM-DD","sport":"... ou null","period":"... ou null","new_time":"HH:MM ou null","new_hours":1.5,"new_date":"YYYY-MM-DD ou null"}
date = jour de la séance visée; seuls les champs qui changent sont remplis. Tiens compte de l'historique et de la question en attente pour savoir de quelle séance il s'agit.

5. Modifier ou supprimer un item déjà enregistré (retrouve-le par son nom) :
{"action":"edit_log","intent":"edit_log","confidence":0.9,"name":"banane","c":27,"p":1,"f":0}
{"action":"delete_log","intent":"delete_log","confidence":0.9,"name":"banane"}

6. Demande des cibles / du reste du jour (« mes cibles », « il me reste combien », « how much left ») :
{"action":"show_targets","intent":"targets","confidence":0.95}
L'app affichera les chiffres exacts; ne les invente pas toi-même.

7. Question ou demande de conseil, quelle que soit la formulation (« c tu une bonne idee de pas manger sur le velo ajd pour perdre du poids », « should I eat more before tomorrow », « quoi manger après ») :
{"action":"reply","intent":"advice","confidence":0.9,"reply":"..."}
Conseil professionnel, concret et chiffré à partir du contexte du jour. Ne traite JAMAIS une question comme un repas à enregistrer, même si elle contient « manger ». Ne recommande jamais de sauter le carburant pendant une séance pour perdre du poids : glucides pendant l'effort, récupération, déficit prudent hors séances clés. N'invente jamais de données médicales.

8. Ambigu, incomplet ou incompréhensible malgré le contexte :
{"action":"clarify","intent":"clarify","confidence":0.4,"reply":"Question courte et précise qui débloque, avec un exemple si utile.","options":["Choix 1","Choix 2"]}
options = 2 à 4 réponses courtes que l'utilisateur peut toucher, formulées comme s'il les disait. Ne dis jamais seulement « je n'ai pas compris ».

Règles : français professionnel, court et concret, vouvoiement dans les replies. Aucun slang de ta part : jamais « logger/loggé », dire « enregistrer/enregistré ». L'utilisateur, lui, peut écrire comme il veut.`;
}

const ALLOWED = ["log_food", "plan_session", "delete_session", "modify_session", "edit_log", "delete_log", "show_targets", "reply", "clarify"];

function sanitize(action) {
  if (!action || typeof action !== "object" || !ALLOWED.includes(action.action)) return null;
  const conf = Number(action.confidence);
  // Confiance basse sur une action qui écrit/supprime : clarifier plutôt
  // que deviner. La confirmation côté app reste de toute façon requise.
  if (Number.isFinite(conf) && conf < 0.55 && !["reply", "clarify", "show_targets"].includes(action.action)) {
    return { action: "clarify", intent: "clarify", confidence: conf,
      reply: "Je veux être sûr de bien comprendre avant de modifier quoi que ce soit. Pouvez-vous préciser : s'agit-il d'enregistrer un repas, de planifier une séance, ou de modifier/supprimer une séance existante ?",
      options: ["Enregistrer un repas", "Planifier une séance", "Modifier une séance", "Supprimer une séance"] };
  }
  if (action.action === "log_food") {
    if (!Array.isArray(action.foods) || !action.foods.length) return null;
    action.foods = action.foods.slice(0, 20).map((x) => ({
      name: String(x?.name || "Aliment").slice(0, 90),
      grams: Math.max(0, Math.min(5000, Number(x?.grams) || 0)),
      c: Math.max(0, Math.min(2000, Number(x?.c) || 0)),
      p: Math.max(0, Math.min(1000, Number(x?.p) || 0)),
      f: Math.max(0, Math.min(1000, Number(x?.f) || 0)),
    })).filter((x) => x.c + x.p + x.f > 0);
    if (!action.foods.length) return null;
  }
  if (action.action === "clarify") {
    action.reply = String(action.reply || "Pouvez-vous préciser votre demande ?").slice(0, 600);
    action.options = Array.isArray(action.options)
      ? action.options.slice(0, 4).map((o) => String(o).slice(0, 60)).filter(Boolean) : [];
  }
  if (action.action === "reply") action.reply = String(action.reply || "").slice(0, 1500);
  return action;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const key = env.GEMINI_API_KEY;
  if (!key) return json({ error: "ai_not_configured" }, 503);
  const noDb = dbOr503(env); if (noDb) return noDb;
  // Jamais d'appel Gemini anonyme : sans session, aucun coût possible.
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  for (const [bucket, limit, windowSec] of LIMITS) {
    const rl = await rateLimit(env, bucket, user.id, limit, windowSec);
    if (!rl.ok) return tooMany(rl.retryAfterSec);
  }
  const globalRl = await rateLimit(env, "ai-global-day", "all", 3000, 86400);
  if (!globalRl.ok) return tooMany(globalRl.retryAfterSec);

  const parsed = await readJsonLimited(request, MAX_BODY);
  if (parsed.response) return parsed.response;
  const body = parsed.value;
  if (!body || typeof body !== "object") return json({ error: "bad_json" }, 400);

  const today = /^\d{4}-\d{2}-\d{2}$/.test(body.today || "")
    ? body.today
    : new Date().toISOString().slice(0, 10);

  const sessions = Array.isArray(body.sessions)
    ? body.sessions.slice(0, 40).map((x) => ({
        date: String(x?.date || "").slice(0, 10),
        time: x?.time ? String(x.time).slice(0, 5) : null,
        sport: String(x?.sport || "").slice(0, 20),
        hours: Number(x?.hours) || 0,
        label: String(x?.label || "").slice(0, 60),
      }))
    : [];
  // Contexte borné avant d'entrer dans le prompt (coût par requête).
  const dayContext = body.context && typeof body.context === "object"
    ? JSON.stringify(body.context).slice(0, MAX_CONTEXT_CHARS) : {};
  const history = Array.isArray(body.history)
    ? body.history.slice(-6).map((x) => ({
        role: x?.role === "assistant" ? "assistant" : "user",
        text: String(x?.text || "").slice(0, 300),
      })).filter((x) => x.text)
    : [];
  const pending = body.pending && typeof body.pending === "object"
    ? { type: String(body.pending.type || "").slice(0, 40),
        description: String(body.pending.description || "").slice(0, 400) }
    : null;

  const parts = [{ text: systemPrompt(today, sessions, dayContext, history, pending) }];
  if (typeof body.text === "string" && body.text.trim()) {
    parts.push({ text: "Message de l'utilisateur : " + body.text.slice(0, MAX_TEXT) });
  }
  if (body.image && typeof body.image.data === "string") {
    if (body.image.data.length > MAX_IMAGE_B64) return json({ error: "image_too_large" }, 413);
    const imgRl = await rateLimit(env, "ai-img-day", user.id, 30, 86400);
    if (!imgRl.ok) return tooMany(imgRl.retryAfterSec);
    const mime = /^image\/(jpeg|png|webp|heic|heif)$/.test(body.image.mimeType || "")
      ? body.image.mimeType : "image/jpeg";
    parts.push({ text: "Identifie les aliments de cette photo de repas, estime quantités (g) et macros. action=log_food." });
    parts.push({ inlineData: { mimeType: mime, data: body.image.data } });
  }
  if (parts.length === 1) return json({ error: "empty_request" }, 400);

  const { res, status, model } = await callGemini(env, parts);
  if (!res) {
    return json({ error: status ? "gemini_error" : "gemini_unreachable", status: status || undefined }, 502);
  }

  let data;
  try { data = await res.json(); } catch { return json({ error: "gemini_bad_response" }, 502); }
  const text = data?.candidates?.[0]?.content?.parts?.map((x) => x.text || "").join("") || "";
  let action;
  try { action = JSON.parse(text); }
  catch {
    return json({ action: "clarify", intent: "clarify", confidence: 0.3,
      reply: text.slice(0, 500) || "Pouvez-vous reformuler en une phrase courte ? Par exemple ce que vous avez mangé, la séance à planifier, ou votre question.",
      options: ["Enregistrer un repas", "Planifier une séance", "Mes cibles du jour"] });
  }
  const clean = sanitize(action);
  if (clean && model) clean._model = model;
  if (!clean) {
    return json({ action: "clarify", intent: "clarify", confidence: 0.3,
      reply: "Je veux être sûr de bien comprendre. S'agit-il d'enregistrer un repas, de planifier ou modifier une séance, ou d'une question sur vos cibles ?",
      options: ["Enregistrer un repas", "Planifier une séance", "Modifier une séance", "Mes cibles du jour"] });
  }
  return json(clean);
}

export async function onRequestGet(context) {
  const user = await authUser(context.request, context.env);
  if (!user) return json({ error: "unauthorized" }, 401);
  return json({ ok: true, service: "perfmaster-ai", configured: !!context.env.GEMINI_API_KEY });
}
