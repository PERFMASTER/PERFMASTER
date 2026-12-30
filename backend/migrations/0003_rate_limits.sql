-- PERFMASTER — compteurs de limites de fréquence (30 déc. 2026)
-- Plafonds de dépense des endpoints coûteux (IA Gemini, USDA, push) :
-- fenêtre fixe par (bucket, clé), incrément atomique côté code
-- (functions/api/_guard.js). Le code crée aussi cette table au besoin
-- (CREATE TABLE IF NOT EXISTS) : cette migration est donc optionnelle,
-- elle documente le schéma. Aucune donnée utilisateur ici, seulement
-- des compteurs (clé = id utilisateur, « all », ou IP hachée).
CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket TEXT NOT NULL,
  rl_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, rl_key)
);
