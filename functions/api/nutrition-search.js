// Cloudflare Pages Function: proxy sécurisé pour USDA FoodData Central.
// Ajouter USDA_API_KEY dans Settings > Variables and Secrets comme Secret chiffré.
//
// 30 déc. 2026 : session obligatoire + limites de fréquence. Avant, cet
// endpoint était public : n'importe qui pouvait brûler le quota USDA de
// la clé serveur. L'app exige déjà une connexion, donc rien ne change
// pour un utilisateur connecté. Réponse en cache privé seulement
// (réponse authentifiée, jamais partagée entre utilisateurs).
import { json, authUser, dbOr503, rateLimit, tooMany } from "./_guard.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const noDb = dbOr503(env); if (noDb) return noDb;
  const user = await authUser(request, env);
  if (!user) return json({ error: "unauthorized", results: [] }, 401);
  // 60 recherches/min et 1000/jour par utilisateur : large pour un
  // usage réel, borné pour le quota de la clé.
  for (const [bucket, limit, windowSec] of [["usda-min", 60, 60], ["usda-day", 1000, 86400]]) {
    const rl = await rateLimit(env, bucket, user.id, limit, windowSec);
    if (!rl.ok) return tooMany(rl.retryAfterSec);
  }

  const url = new URL(request.url);
  const query = String(url.searchParams.get("q") || "").trim();
  if (query.length < 2 || query.length > 100) {
    return json({ error: "Query must contain 2–100 characters", results: [] }, 400);
  }

  const apiKey = env.USDA_API_KEY;
  if (!apiKey) {
    return json({ results: [], error: "USDA_API_KEY is not configured" }, 503);
  }

  try {
    const response = await fetch("https://api.nal.usda.gov/fdc/v1/foods/search?api_key=" + encodeURIComponent(apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        query, pageSize: 8, pageNumber: 1,
        dataType: ["Foundation", "SR Legacy", "Survey (FNDDS)", "Branded"],
      }),
    });
    if (!response.ok) {
      return json({ results: [], error: "USDA API request failed" }, response.status === 429 ? 429 : 502);
    }
    const payload = await response.json();
    const get = (food, pattern) => {
      const item = (food.foodNutrients || []).find(n => pattern.test(String(n.nutrientName || n.name || "")));
      return item && Number.isFinite(Number(item.value)) ? Number(item.value) : null;
    };
    const results = (payload.foods || []).map(food => ({
      id: String(food.fdcId),
      name: food.description || food.lowercaseDescription || "FoodData Central food",
      c: get(food, /carbohydrate, by difference|carbohydrate, total/i),
      p: get(food, /^protein$/i),
      f: get(food, /^total lipid \(fat\)$/i),
      dataType: food.dataType || "",
    })).filter(food => food.c !== null && food.p !== null && food.f !== null);
    return json({ results }, 200, { "Cache-Control": "private, max-age=300" });
  } catch (error) {
    return json({ results: [], error: "USDA service unavailable" }, 502);
  }
}
