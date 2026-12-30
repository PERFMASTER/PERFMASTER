-- PERFMASTER — vraies notifications Web Push (préparé le 2026-12-23)
-- À appliquer sur la D1 existante APRÈS l'inventaire Cloudflare.
-- Ne touche à aucune table existante. Une table push_subscriptions existe
-- déjà en production avec un schéma non confirmé : on utilise donc une
-- table séparée push_subscriptions_v2, sans ALTER sur l'ancienne.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS push_subscriptions_v2 (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth_secret TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_push_v2_user ON push_subscriptions_v2(user_id);

-- Rappels calculés par l'app (préparation, repas, récupération),
-- envoyés par le Worker cron push-worker/ quand send_at est atteint.
-- send_at / sent_at : millisecondes epoch (UTC), calculées côté app
-- dans le fuseau de l'utilisateur.
CREATE TABLE IF NOT EXISTS scheduled_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT './',
  tag TEXT,
  sent_at INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_sched_due
  ON scheduled_notifications(sent_at, send_at);
CREATE INDEX IF NOT EXISTS idx_sched_user
  ON scheduled_notifications(user_id, send_at);

-- Paire VAPID générée automatiquement par le serveur au premier usage
-- (une seule ligne, id='vapid'). Aucun secret à saisir dans le
-- dashboard; la clé privée ne quitte jamais le serveur. Le code crée
-- aussi cette table au besoin (CREATE TABLE IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS push_config (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- 30 déc. 2026 — compteurs de limites de fréquence (optionnel : le code
-- crée aussi cette table au besoin). Voir backend/migrations/0003.
CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket TEXT NOT NULL,
  rl_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, rl_key)
);
