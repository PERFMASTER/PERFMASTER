// PERFMASTER — proxy IA Gemini (Cloudflare Pages Function)
//
// La clé Gemini vit UNIQUEMENT côté serveur, dans le secret Cloudflare
// GEMINI_API_KEY (Pages > Settings > Environment variables, chiffrée).
// Elle n'apparaît jamais dans index.html ni dans le navigateur : une clé
// « cachée » dans du code client reste visible par n'importe qui qui ouvre
// les outils de développement, et elle peut alors être volée et utilisée
// aux frais du propriétaire.
//
// Configuration (dashboard Cloudflare) :
//   Workers & Pages > perfmaster > Settings > Environment variables
//   > Add variable : GEMINI_API_KEY = <clé>  (Encrypt / Secret)
//   Optionnel : GEMINI_MODEL = gemini-2.0-flash (défaut ci-dessous)
// Puis redéployer le projet Pages.
//
// Le front appelle POST /api/ai avec { text } ou { image: {mimeType, data} }.
// Sans secret configuré, on répond 503 { error: "ai_not_configured" } et le
// front retombe proprement sur son parseur local.

const MAX_TEXT = 2000;
const MAX_IMAGE_B64 = 6_000_000; // ~4,5 Mo d'image

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function systemPrompt(today, sessions, mode, dayContext) {
  return `Tu es l'assistant de PERFMASTER, une app de nutrition et d'entraînement d'endurance.
Date du jour : ${today}.
Séances planifiées des 14 prochains jours (contexte, pour identifier une séance à supprimer/modifier) : ${JSON.stringify(sessions || [])}
Contexte du jour (cibles, déjà enregistré, reste, dépense estimée) : ${JSON.stringify(context || {})}
${mode === "advice" ? "MODE CONSEIL : le message est une QUESTION (ex. « c'est-tu une bonne idée de pas manger sur le vélo aujourd'hui pour perdre du poids », sans accents, français informel québécois). Réponds UNIQUEMENT en format 7 reply, avec un conseil professionnel, concret et chiffré à partir du contexte du jour. Ne traite JAMAIS une question comme un repas à enregistrer, même si elle contient « manger ». Ne recommande jamais de sauter le carburant pendant une séance pour perdre du poids : explique les glucides pendant l'effort, la récupération et où un déficit prudent peut se créer." : ""}
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, dans UN de ces formats :

1. Enregistrer un repas (texte ou photo) :
{"action":"log_food","foods":[{"name":"Riz cuit · 200 g","grams":200,"c":56,"p":5,"f":1}]}
c/p/f = glucides/protéines/lipides en grammes pour la quantité indiquée. Estime les quantités si elles ne sont pas données.
PLAT COMPOSÉ / RESTAURANT / MARQUE (ex. « bol poulet et fines herbes de Tim Hortons », burger, poutine, pizza, sandwich, sushi, rafraîchi/refresher ou boisson de marque, plat de restaurant; « enregistrer le bol… du Tim Hortons et un rafraîchi Tim moyen » = log_food avec le bol complet ET la boisson, deux items) : estime le PLAT COMPLET tel que servi, en UN item nommé avec le plat et la marque si elle est dite, ex. {"name":"Bol poulet et fines herbes (Tim Hortons)","grams":450,"c":55,"p":38,"f":16}. Macros réalistes pour une portion complète de restaurant (riz/pâtes/pain, sauce et gras de cuisson inclus) : un bol ou une assiette complète fait rarement moins de 400 kcal. N'écrase JAMAIS un plat composé en un seul ingrédient générique (jamais « poulet cuit 100 g » pour un bol au poulet). Si le plat est trop inconnu pour estimer honnêtement, choisis reply et demande sa composition et les quantités approximatives plutôt que d'inventer.
Pour plan_session : time = heure de départ si l'utilisateur la dit (« à 10 h » -> "10:00", « à 14 h 30 » -> "14:30"), sinon null. « rouler 3 h à 10 h » = hours 3, time "10:00".

2. Créer une séance planifiée :
{"action":"plan_session","date":"YYYY-MM-DD","time":"HH:MM ou null","sport":"bike|run|strength|swim|ski","hours":3,"zone":2,"label":"Zone 2"}
zone = 1 à 5 si mentionnée, sinon 2. Résous TOUJOURS la date dite à partir de la date du jour ci-dessus, jamais la date du jour par défaut si une autre date est dite : « demain » = jour+1, « après-demain » = jour+2, « dans 2 jours » = jour+2, un jour de semaine (« vendredi ») = sa prochaine occurrence, « le 28 » = le 28 du mois courant (mois suivant s'il est déjà passé), « ce soir »/« ce matin »/« aujourd'hui » = date du jour. Sans aucune date dite, date = date du jour. Exemple : si la date du jour est 2026-12-23 (mercredi), « demain zone 2 3 h à 10 h » -> date "2026-12-24", time "10:00", hours 3; « vendredi 1 h zone 1 » -> date "2026-12-25"; « le 28, 4 h zone 2 » -> date "2026-12-28".

3. Supprimer une séance planifiée (« supprime l'entraînement planifié ce matin », « annule la séance de demain ») :
{"action":"delete_session","date":"YYYY-MM-DD","sport":"bike|run|strength|swim|ski ou null","period":"morning|afternoon|evening ou null"}
Résous la date comme pour plan_session (« ce matin »/« aujourd'hui » = date du jour, period "morning"). Utilise le contexte des séances ci-dessus pour choisir date/sport/period; si aucune séance ne correspond, réponds quand même delete_session avec la date dite : l'app le dira honnêtement.

4. Modifier / déplacer une séance planifiée (« déplace la séance de demain à 14 h », « mets la sortie de vendredi à 1 h 30 », « déplace l'entraînement de ce matin à demain ») :
{"action":"modify_session","date":"YYYY-MM-DD","sport":"... ou null","period":"... ou null","new_time":"HH:MM ou null","new_hours":1.5,"new_date":"YYYY-MM-DD ou null"}
date = jour de la séance visée; new_time/new_hours/new_date = seulement ce qui change, sinon null.

5. Modifier un item déjà enregistré (retrouve-le par son nom) :
{"action":"edit_log","name":"banane","c":27,"p":1,"f":0}
Ne mets que les macros à changer.

6. Supprimer un item enregistré :
{"action":"delete_log","name":"banane"}

7. Réponse simple (question sur les cibles, conseils généraux, incompréhension) :
{"action":"reply","reply":"..."}

Règles : français professionnel, court et concret, vouvoiement dans les replies. Aucun slang : jamais « logger/loggé », dire « enregistrer/enregistré ». N'invente jamais de données médicales. Si le message est ambigu, choisis reply et pose une question courte.`;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const key = env.GEMINI_API_KEY;
  if (!key) return json({ error: "ai_not_configured" }, 503);

  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }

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
  const mode = body.mode === "advice" ? "advice" : "action";
  const dayContext = body.context && typeof body.context === "object" ? body.context : {};
  const parts = [{ text: systemPrompt(today, sessions, mode, dayContext) }];
  if (typeof body.text === "string" && body.text.trim()) {
    parts.push({ text: "Message de l'athlète : " + body.text.slice(0, MAX_TEXT) });
  }
  if (body.image && typeof body.image.data === "string") {
    if (body.image.data.length > MAX_IMAGE_B64) return json({ error: "image_too_large" }, 413);
    const mime = /^image\/(jpeg|png|webp|heic|heif)$/.test(body.image.mimeType || "")
      ? body.image.mimeType : "image/jpeg";
    parts.push({ text: "Identifie les aliments de cette photo de repas, estime quantités (g) et macros. action=log_food." });
    parts.push({ inlineData: { mimeType: mime, data: body.image.data } });
  }
  if (parts.length === 1) return json({ error: "empty_request" }, 400);

  const model = env.GEMINI_MODEL || "gemini-2.0-flash";
  let res;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
      }
    );
  } catch {
    return json({ error: "gemini_unreachable" }, 502);
  }
  if (!res.ok) return json({ error: "gemini_error", status: res.status }, 502);

  let data;
  try { data = await res.json(); } catch { return json({ error: "gemini_bad_response" }, 502); }
  const text = data?.candidates?.[0]?.content?.parts?.map((x) => x.text || "").join("") || "";
  let action;
  try { action = JSON.parse(text); }
  catch { return json({ action: "reply", reply: text.slice(0, 500) || "Je n'ai pas compris." }); }

  if (mode === "advice" && action?.action !== "reply") {
    return json({ action: "reply", reply: action?.reply || "Non, ne sautez pas le carburant pendant la séance : les glucides pendant l'effort protègent la qualité et la récupération. Visez vos cibles du jour et créez tout déficit prudemment hors des séances clés." });
  }
  const allowed = ["log_food", "plan_session", "delete_session", "modify_session", "edit_log", "delete_log", "reply"];
  if (!action || !allowed.includes(action.action)) {
    return json({ action: "reply", reply: "Je n'ai pas compris. Essayez par exemple « j'ai mangé… », « demain zone 2, 3 h » ou « supprime l'entraînement planifié ce matin »." });
  }
  return json(action);
}

export async function onRequestGet(context) {
  // Test rapide : GET /api/ai -> { ok:true, configured:true/false }
  return json({ ok: true, service: "perfmaster-ai", configured: !!context.env.GEMINI_API_KEY });
}
