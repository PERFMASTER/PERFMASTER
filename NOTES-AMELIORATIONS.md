# PERFMASTER — améliorations du 23 décembre 2026

Demandes de Gabriel (liste « App » + bulle IA) et état réel de chacune.

## Fait et testé dans ce code

### 1. Fenêtre 72 h (nutrition)
Il existait déjà un début de fenêtre 72 h, mais il **ajoutait** des calories
et des glucides par-dessus le total. Corrigé selon la spec : l'algorithme
change seulement la **répartition glucides/lipides**, jamais le total kcal
ni les protéines.
- Classification : `big` = TSS ≥ 120 ou durée ≥ 3 h; `light` = TSS < 60 et
  durée < 1,5 h; sinon `medium`. Fenêtre : hier, aujourd'hui, demain.
- **Enchaînées** (big + big à côté) : glucides 11 g/kg visés, plafond
  12 g/kg, lipides au plancher 0,9 g/kg, le reste des kcal en glucides
  (puis en lipides si le plafond glucides est atteint).
- **Veille de grosse journée** : glucides montés vers 8 g/kg (plafond 8,5),
  lipides réduits jusqu'à 0,8 g/kg pour y arriver, dans le même total.
- **Grosse isolée** : glucides plafonnés à 10 g/kg, lipides ≥ 1,6 g/kg.
- **Récupération / normale** : calcul existant, total maintenu.
- Le déficit de glucides de la veille est récupéré **dans** le total du
  jour, pas en plus.
- Le mode 72 h s'affiche sur l'accueil sous l'objectif du jour.
- Tests (62 kg) : veille 23 déc. → 489 g glucides (7,9 g/kg), lipides 50 g,
  total inchangé; grosse isolée 24 déc. → 620 g (10 g/kg), lipides 120 g;
  enchaînées type Málaga → 744 g (12 g/kg), total inchangé.

### 2. Bulle IA ✦ (bas à gauche)
- Panneau de chat : texte, **dictée vocale** (Web Speech API, fr-CA, si le
  navigateur la supporte), **photo** de repas (aperçu + envoi), boutons
  rapides.
- **Parseur local français** (aucune clé requise) :
  - Logger : « j'ai mangé 2 bananes et 80 g d'avoine » → items + macros,
    confirmation, loggé dans le repas le plus proche (ou celui nommé :
    déjeuner/dîner/souper/collation). Aliments connus : la base intégrée
    (banane, avoine, œufs, riz, pâtes, poulet, saumon, yogourt grec, whey,
    lait, miel, bagel, pain, quinoa, tofu, avocat, etc.).
  - Planifier : « demain zone 2, 3 h », « vendredi 1 h zone 1 »,
    « samedi muscu 1 h », « … + sprints / VO2 / tempo ». La séance est
    créée dans le calendrier (plusieurs séances/jour supportées), watts
    estimés depuis le FTP et la zone, nutrition + fenêtre 72 h recalculées,
    bouton Annuler.
  - Cibles : « mes cibles du jour », « il me reste combien de glucides ? »
    → cibles, loggé, reste, mode 72 h.
- **Gemini via le serveur** : le front appelle `POST /api/ai`
  (`functions/api/ai.js`, Cloudflare Pages Function). La fonction lit le
  secret `GEMINI_API_KEY` côté serveur et appelle Gemini (texte + vision).
  Intentions retournées en JSON structuré : `log_food` (items, quantités,
  macros), `plan_session` (date, sport, durée, zone), `edit_log`,
  `delete_log`, `reply`. Le front demande toujours confirmation avant
  d'écrire. Sans secret configuré : réponse 503 propre et repli sur le
  parseur local avec message clair.

#### ⚠️ Pourquoi la clé n'est PAS dans l'app
Une clé « cachée » dans le code du navigateur (index.html, même obfusquée)
reste visible par n'importe qui : F12 → Sources/Réseau, et la clé est là.
Elle peut être copiée et utilisée aux frais du propriétaire. La bonne
façon : secret côté serveur Cloudflare, le navigateur ne voit jamais la clé.

#### Étapes exactes pour activer Gemini
1. Créer une clé sur Google AI Studio (aistudio.google.com → Get API key).
2. Cloudflare Dashboard → **Workers & Pages** → projet **perfmaster** →
   **Settings** → **Environment variables** → **Add variable**.
3. Nom : `GEMINI_API_KEY`, valeur : la clé, cocher **Encrypt** (Secret).
   L'ajouter pour **Production** (et Preview si tu testes les previews).
4. Optionnel : `GEMINI_MODEL` (défaut `gemini-2.0-flash`).
5. **Redéployer** le projet Pages (les variables ne s'appliquent qu'aux
   nouveaux déploiements).
6. Tester : ouvrir `https://perfmaster.pages.dev/api/ai` →
   `{"ok":true,"configured":true}`, puis envoyer une photo dans la bulle ✦.
   Note : les Pages Functions exigent un déploiement Git ou Wrangler; le
   glisser-déposer ZIP du dashboard ne les prend pas en charge (déjà noté
   pour USDA dans README-CLOUDFLARE-USDA.txt).

### 3. Modifier ce qu'on a consommé
Les items loggés sont maintenant **cliquables** (✏️) dans chaque repas et
dans le fuel intra : nom, glucides/protéines/lipides, repas de rattachement,
suppression, totaux recalculés immédiatement. L'IA peut aussi proposer
`edit_log` / `delete_log` (avec confirmation).

### 4. Moins complexe
- Accès rapides sur l'accueil : **Logger un repas**, **Planifier**,
  **Sync programme** (un tap chacun, au lieu de naviguer dans les écrans).
- La bulle ✦ remplace plusieurs formulaires par une phrase.
- Le mode 72 h est expliqué en une ligne sur l'accueil.
- Reste complexe (à simplifier plus tard, voir priorités) : l'écran
  Entraînement a beaucoup de champs; le profil mélange réglages, connexions
  et serveur. Piste : mode « simple » par défaut (sport, durée, zone) et
  champs avancés repliés.

### 5. Programme qui s'uploade tout seul (sync)
Déjà en place, vérifié dans le code : **Intervals.icu** se synchronise
automatiquement (au démarrage, toutes les 5 min, au retour sur l'app) et
importe activités **et séances planifiées** + récupération, si la clé API
Intervals.icu est dans le profil. Bouton « Sync programme » ajouté sur
l'accueil pour forcer une synchro. Donc : si le coach met le programme dans
TrainingPeaks et que TrainingPeaks → Intervals.icu est lié, le programme
arrive tout seul dans PERFMASTER. À vérifier côté comptes : le lien
TrainingPeaks → Intervals.icu dans les réglages Intervals.icu.

## Préparé, mais demande tes comptes (pas simulé)

### 6. Abonnement pour avoir accès à l'app
Préparé dans le code : champ `CFG.plan` (`free`/`pro`, visible dans les
réglages de la bulle ✦). **Aucun faux paiement, aucune garde active** :
bloquer l'app avant que le paiement existe enfermerait les utilisateurs
dehors. Pour l'activer pour vrai, il faut, dans l'ordre :
1. Comptes utilisateurs côté serveur actifs (le backend Cloudflare/D1 est
   préparé dans `backend/`, mais la connexion de la PWA n'y est pas encore
   reliée — voir README_FR.md). Sans comptes serveur, un abonnement ne
   peut pas être vérifié.
2. Un compte **Stripe** (produits/prix, Checkout ou Payment Links).
3. Une Pages Function `functions/api/stripe-webhook.js` qui reçoit les
   événements Stripe (signature vérifiée avec le secret webhook) et écrit
   le statut `pro` dans D1; le front lit le statut depuis le backend,
   jamais depuis localStorage (modifiable par l'utilisateur).
4. Décider ce qui est gratuit vs pro (ex. IA photo et fenêtre 72 h en pro,
   log de base gratuit) — décision produit, pas technique.
Prompt prêt à donner à une IA de code pour ce morceau :
> « Dans PERFMASTER (PWA index.html + backend Cloudflare Worker/D1 dans
> backend/), relie d'abord la connexion de la PWA au backend (register/
> login/sessions bearer déjà dans backend/src/index.js), avec migration
> des données locales gb27* vers PUT /api/data après confirmation. Ajoute
> ensuite Stripe : table subscriptions (user_id, status, current_period_end),
> fonction functions/api/stripe-checkout.js qui crée une session Checkout,
> functions/api/stripe-webhook.js qui vérifie la signature et met à jour le
> statut, et une garde côté front qui lit le statut depuis GET /api/me.
> Ne mets aucun secret Stripe dans le code client; secrets Cloudflare
> uniquement. »

### 7. TrainingDojo
TrainingDojo est un connecteur vers TrainingPeaks; son accès complet
demande le plan Pro de TrainingDojo et/ou un accès API partenaire — ce
n'est pas quelque chose que le code de PERFMASTER peut contourner.
Chemin réaliste et déjà fonctionnel : **TrainingPeaks → Intervals.icu →
PERFMASTER** (sync auto ci-dessus). Si Gabriel prend TrainingDojo Pro et
obtient une clé API, le point d'intégration serait une Pages Function
`functions/api/trainingdojo.js` sur le même modèle que `/api/ai`
(secret côté serveur, jamais dans le navigateur).

## Autres améliorations repérées (priorisées)
1. **Sécurité** : la clé Intervals.icu est stockée en localStorage (déjà
   noté dans les README). La déplacer derrière le backend authentifié
   quand les comptes serveur seront reliés. Idem pour tout futur secret.
2. **Comptes serveur + sync multi-appareils** : le backend D1 est prêt,
   il manque le branchement front (connexion, migration des données
   locales, sync automatique). C'est le prérequis de l'abonnement.
3. **Mode simple / avancé** sur l'écran Entraînement et le profil
   (demande « moins complexe ») : cacher pace/allures/spécificités 2
   derrière un « Plus d'options ».
4. **Historique IA** : garder la conversation de la bulle entre les
   ouvertures (localStorage), et un bouton « répéter mon déjeuner
   habituel » basé sur les logs récents.
5. **Photo → confirmation visuelle** : afficher les items détectés avec
   quantités ajustables par +/- avant de logger (l'édition après log
   existe déjà).
6. **Rappels intelligents** : push déjà préparé côté service worker;
   manque l'émetteur VAPID côté Worker (noté dans README_FR.md).
7. **Export/partage coach** : résumé hebdomadaire (charge, glucides
   moyens, mode 72 h) exportable en PDF/texte pour le coach.
8. **Tests automatisés** : extraire l'algorithme nutrition dans un module
   testable (les cas 72 h ci-dessus feraient de bons tests de régression).
9. **Accessibilité** : libellés aria sur les boutons icônes restants,
   contraste des petits textes gris.
10. **Hors-ligne** : vérifier que la bulle IA dégrade proprement sans
    réseau (le parseur local fonctionne déjà hors-ligne).

## Déploiement de cette version
1. Sauvegarder/exporter les données locales actuelles (Profil → Export).
2. Déployer le contenu du dossier sur Cloudflare Pages via **Git ou
   Wrangler** (pas le glisser-déposer ZIP, sinon `functions/api/ai.js` et
   `nutrition-search.js` ne seront pas pris en charge) :
   `npx wrangler pages deploy . --project-name perfmaster`
   depuis la racine du projet (index.html à la racine publiée).
3. Ajouter le secret `GEMINI_API_KEY` (étapes ci-dessus) et redéployer.
4. Vérifier `https://perfmaster.pages.dev/api/ai` → `configured:true`,
   puis fermer/rouvrir l'app installée (cache PWA bumpé :
   `perfmaster-ai-72h-v3`) et tester la bulle ✦.


## Correctifs du 23 décembre 2026 (retours de Gabriel après test réel)

1. **Calcul / fenêtre 72 h** — trois causes trouvées et corrigées :
   - Un tableau `SESSIONS` vide pour le lendemain (ou une séance future
     marquée `planned=false` par la sync) **cachait** la séance planifiée
     dans `PLANS` : la veille de grosse journée n'était jamais détectée.
     `entriesFor` fusionne maintenant SESSIONS + PLANS, déduplique, parse
     les durées « 3:00 », et infère planifié/fait selon la date.
   - La dépense de base tombait au **BMR seul** dès 1 h d'entraînement
     (aucune activité quotidienne) : environ 400-500 kcal manquantes, donc
     cibles trop basses (capture : 283 g glucides / 2381 kcal). Base =
     BMR × PAL ajustée pendant les heures de séance.
   - En veille de grosse journée, si la dépense du jour ne permet pas
     8 g/kg de glucides sans écraser les lipides, le **préchargement**
     manquant est ajouté au total du jour (carb-loading, plafond +25 %).
   - L'accueil affiche ce que le calcul voit demain, ou avertit si aucune
     séance n'est vue. Test jsdom avec ses données (62 kg, aujourd'hui
     1 h vélo + 1 h muscu, demain 3 h zone 2) : mode veille détecté,
     **496 g glucides (8 g/kg), 136 g protéines, 62 g lipides, 3086 kcal**,
     dépense estimée 3037 kcal.
2. **Modifier un item = quantité** : l'écran d'édition demande la quantité
   prise (g/ml/portions, raccourcis 20-200 g), macros recalculées
   proportionnellement en direct; macros manuelles reléguées en « avancé ».
   La quantité est stockée (`qty`/`unit`) à l'ajout (IA, recherche, scan).
3. **Heure de départ comprise par l'IA** : « je vais rouler 3 h à 10 h en
   zone 2 », « je roule à 14 h 30 pendant 2 h », « de 10 h à 13 h » →
   `cfg.ride` enregistré, repas recalculés autour. Aussi dans le prompt
   Gemini (`time` dans le JSON plan_session).
4. **Interface nettoyée** : plus aucun texte technique sur la clé API ni
   de réglage gratuit/pro dans l'app (détails ici seulement). Message
   simple si l'analyse photo n'est pas disponible.
5. **Boutons** : bulles IA et + remontées au-dessus de la navigation
   (z-index 45, bottom 96 px), toast non bloquant, clic hors fenêtre
   ferme la fenêtre. Testés en jsdom : navigation 5 onglets, bulle IA,
   accès rapides, +, overlay.
6. **Planifier** : début de prompt à compléter « Je vais rouler … h à
   … h en zone … » au lieu d'un entraînement pré-rempli.
7. **Notifications** : notification quand la sync Intervals importe des
   activités/séances; rappels avant les repas (10/15/30 min, réglable
   dans le profil, défaut 15) tant que l'app/PWA est ouverte ou
   récemment en arrière-plan. **Limite honnête** : sans serveur d'envoi
   push (VAPID + backend qui pousse aux heures voulues), pas de
   notification fiable app complètement fermée. Le service worker reçoit
   déjà les push; il reste le serveur d'envoi à brancher.

## Passe du 23 décembre (soir) — soustractions, BMR, heat training, préparation

1. **Soustractions énergie** : la capture de Gabriel (dépense 2377, mangé
   600, « bilan » −658, direct −314) mélangeait mangé + repas prévus
   restants sous le nom « bilan fin de journée (mangé − dépensé) », et les
   repas passés non enregistrés disparaissaient du calcul sans le dire.
   Maintenant, chiffres définis et affichés tels quels : dépense estimée
   (base + séances nettes), mangé (enregistré), **reste à manger =
   dépense − mangé**, et bilan prévisionnel = mangé + repas prévus
   restants − dépense, avec les trois nombres écrits dans la phrase.
   Énergie en direct = mangé − dépensé jusqu'à maintenant; la dépense
   cumulée finit exactement à la dépense estimée (répartition des séances
   normalisée sur EE − base). Test avec ses chiffres : 599 mangés,
   2377 dépensés → reste 1778; prévisionnel expliqué nombre par nombre.
2. **Coefficient BMR/PAL** : l'ancienne règle de Gabriel (« PAL gardé si
   entraînement < 1 h, enlevé sinon ») faisait chuter la base au BMR seul
   dès 1 h. Remplacée proprement : base quotidienne = BMR × PAL (vie hors
   entraînement) moins la part d'activité pendant les heures de séance;
   dépense totale = base + calories **nettes** des séances (brutes − BMR
   pendant la séance). Aucune chute, aucun double comptage. Gabriel
   (BMR 1629, PAL 1,3) : repos 2118 kcal; 0,5 h → base 2108; 1 h → 2097;
   aujourd'hui 1 h vélo 210 W + 1 h muscu → base 2077 + 960 nettes =
   **3037**; demain 3 h zone 2 → 2057 + 2153 = **4210**; grosse journée
   4 h à 220 W → 2036 + 3021 = **5057**.
3. **Heat training** : option « 🥵 Heat training (suit) » dans les options
   de séance (implique température chaude), panneau conseils + suivi
   d'hydratation intégré à la séance (`cfg.heat`, `cfg.hydration`) :
   bu avant/pendant/après (ml), poids avant/après, température max.
   Conseils du guide fourni à Gabriel : ~5 ml/kg + sodium avant,
   400–800 ml/h pendant à la soif, cible ~38,5 °C tenue 45–60 min à
   basse intensité, suit sur base mince, plafond 39 °C, arrêt si
   étourdissement/nausée/maux de tête/confusion, remplacer 125–150 %
   des pertes après (calculé automatiquement depuis les pesées).
4. **Notifications de préparation** : 1 h avant chaque séance planifiée,
   conseils adaptés (longue sortie : bidons/glucides; intervalles : repas
   2–3 h avant + caféine si prévue; heat : hydratation/sodium/suit/
   thermomètre; muscu : protéines). Séance tôt le matin (départ avant
   8 h) → conseils la **veille à 20 h**. Même limite honnête que les
   rappels repas : app ouverte ou récemment en arrière-plan; le vrai
   push app fermée demande le serveur d'envoi (pas encore branché).

## Correctifs 2026-12-23 (3 bugs signalés par Gabriel)

1. **Boutons sport du calendrier inertes** : `sessionList(d)` renvoie une
   liste temporaire non enregistrée pour un jour sans séance; `newSession`
   y poussait la séance sans la rattacher à `SESSIONS[d]`, donc
   `editSession` ne la retrouvait pas et sortait en silence. Corrigé
   (`SESSIONS[d]=list`), boutons sport en `type="button"`, et
   `editSession` affiche un toast si la séance est introuvable au lieu de
   ne rien faire. Vérifié pour les 5 sports sur jour vide + heat training.
2. **Écran bleu au clic** : surbrillance de sélection de texte + tap
   highlight mobile (seule la nav était protégée). CSS global :
   `-webkit-tap-highlight-color:transparent`, `user-select:none` +
   `-webkit-touch-callout:none` + `touch-action:manipulation` sur les
   surfaces interactives, champs de texte et messages IA toujours
   sélectionnables, `::selection` doux, outline seulement en
   `:focus-visible`.
3. **IA : séance toujours le jour même** : le parseur local ne connaissait
   pas « le 28 », « dans 2 jours », « ce soir », et retombait sur le jour
   sélectionné dans le calendrier; il écrivait aussi sans confirmation.
   `aiParseDate` couvre maintenant demain/après-demain, dans N
   jours/semaines, jours de semaine (prochain inclus), « le 28 »,
   « 28 décembre », 28/12, ce soir/ce matin; repli sans date =
   aujourd'hui (date locale, plus UTC pour Gemini non plus). Confirmation
   obligatoire avant d'écrire, avec la date en clair (jour + date ISO) et
   l'heure; prompt Gemini (`functions/api/ai.js`) aligné avec exemples.
   Cache PWA bumpé (`perfmaster-bugs-calendrier-v6`).
   Tests jsdom : 43/43 (5 sports, CSS, 7 phrases de dates avec
   confirmation, 72 h veille, soustractions, édition quantité, heat,
   notifications).

## Test complet + améliorations performance (2026-12-23, demande Gabriel)

Testé en jsdom comme un utilisateur réel (85 tests : parcours complet,
cas limites, calculs, non-régression des correctifs précédents) avec le
profil de Gabriel (62 kg, FTP 320) et une semaine type + semaine 30 h.

### Bugs trouvés et corrigés
1. **Lipides explosés les grosses journées** : le plafond glucides 12 g/kg
   envoyait tout le reste des kcal en lipides (journée enchaînée 4 h :
   171 g; semaine 30 h : 242 g; sortie 8 h : 477 g — impossible à manger).
   Plafonds physiologiques dans `macroSplit72h` : lipides max 2,0 g/kg,
   glucides max 14 g/kg enchaînées / 11 isolée / 9,5 veille. L'écart
   restant sur les journées énormes est affiché en clair sur l'accueil
   (glucides liquides + rattrapage demain), pas déguisé en lipides.
2. **Veille de course sans charge glucidique** : la cible restait ~364 g
   (5,9 g/kg) parce que le préchargement n'était pas ajouté au total.
   Nouveau mode `eve-of-race` : J-1 course A longue → 10 g/kg (620 g à
   62 kg), J-2 → 8 g/kg, préchargement inclus comme la veille de grosse
   journée.
3. **Mode (perte de poids/performance/masse) qui ne tenait pas** : le plan
   du jour écrasait le mode global à chaque navigation, et `save()`
   n'écrivait pas le mode dans le CFG global. Le mode est maintenant
   global et persiste d'un jour à l'autre (déficit ~300 kcal vérifié).
4. **IA quantités absurdes** : « 5000 g de riz » accepté sans un mot,
   « 0 banane » créait un item à 0 g. Avertissement de confirmation si
   > 1000 g ou > 2500 kcal, items à quantité nulle ignorés.

### Améliorations performance ajoutées
- **Coach accueil priorisé** : HRV nettement sous la référence 7 jours,
  sommeil court et disponibilité énergétique basse passent avant le
  conseil « demain séance dure » (cas réel du 23 déc. : HRV 35 vs 77).
- **Disponibilité énergétique toujours affichée** (tableau de bord,
  kcal/kg de masse maigre, vigilance < 30) + note si l'historique CTL
  est trop court (< 21 jours de séances, CTL/TSB sous-estimés).
- **Résumé semaine coach** (calendrier) : heures, TSS, glucides moyens
  g/kg/j, saut de charge vs semaine précédente (> +30 % = alerte),
  monotonie Foster (> 2 = alerte), grosse semaine + glucides bas.
- **Hydratation du jour sur l'accueil** : base 35 ml/kg + ~500 ml/h de
  séance.
- **Rappel fenêtre de récupération** : notification 15 min après la fin
  d'une séance ≥ 1 h si le repas de récupération n'est pas enregistré
  (glucides + ~0,3 g/kg de protéines dans l'heure).
- **Profil incomplet averti** sur l'accueil si poids/FTP manquent
  (avant : valeurs par défaut silencieuses).
- Déjà présents et vérifiés : glucides intra selon durée/intensité avec
  plafond entraîné, caféine/betterave timing, HRV/sommeil dans le coach
  récupération, repas de récupération ciblé, sync Intervals.

### Limites honnêtes / plus tard (priorisé)
1. Vrai push app fermée (serveur d'envoi + abonnement navigateur).
2. Abonnement/Stripe + comptes serveur (voir section abonnement).
3. TrainingDojo direct (Pro/API partenaire); chemin TrainingPeaks →
   Intervals.icu déjà fonctionnel.
4. Mode simple/avancé sur l'écran Entraînement (beaucoup de champs).
5. Historique de conversation IA + quantités ajustables sur la photo
   avant de logger.
6. EA calculée sur la cible, pas sur le réel loggé en cours de journée.
Cache PWA bumpé (`perfmaster-test-complet-v7`).

## Vraies notifications Web Push — préparé le 2026-12-23, PAS encore déployé

Code prêt et testé localement, en attente de l'inventaire Cloudflare
(projet Pages, base D1 reliée, bindings, secrets présents). Rien n'a été
publié sur GitHub ni déployé pour cette passe.

### Ce qui est prêt
- **Front** (`index.html`, cache SW `perfmaster-push-v8`) : le bouton
  « Activer les notifications » demande la permission, récupère la clé
  publique via `GET /api/push/vapid-public-key`, s'abonne avec
  `PushManager.subscribe`, envoie l'abonnement à
  `POST /api/push/subscribe` (jeton de session existant), puis transmet
  les rappels calculés des 7 prochains jours à `POST /api/push/reminders`
  (préparation 1 h avant / veille 20 h si départ avant 8 h, récupération
  +15 min, repas du jour affiché −15 min selon réglage). Resync à chaque
  render (débounce 1,5 s). Bouton « Désactiver sur cet appareil »
  (désabonnement navigateur + suppression serveur). Permission refusée
  gérée avec message clair. Sans serveur configuré, repli propre sur les
  notifications locales existantes.
- **Service worker** : `push` → `showNotification` (titre/corps/icône/
  tag), `notificationclick` → focus + navigation vers l'URL du payload.
  (Déjà présent, vérifié.)
- **Serveur Pages Functions** : `functions/api/push/vapid-public-key.js`,
  `subscribe.js` (POST/DELETE), `reminders.js` (remplace les rappels
  futurs non envoyés, déduplication par `dedupe_key`, bornes 14 jours /
  200 rappels), `test.js` (envoi réel à ses appareils). Auth : même
  session Bearer que `perfmaster-api`, validée contre `sessions`/`users`.
  Binding D1 attendu sur le projet Pages : `PERFMASTER_DB`, même base
  que le backend.
- **Envoi Web Push** (`functions/_push-lib.js`, copié dans
  `push-worker/src/push-lib.js`) : VAPID ES256 (RFC 8292) + chiffrement
  aes128gcm (RFC 8291), Web Crypto seulement, aucune dépendance.
- **Worker cron** (`push-worker/`) : `*/5 * * * *`, lit les rappels dus
  dans D1, envoie à chaque appareil abonné, marque `sent_at`, supprime
  les abonnements 404/410, ignore les rappels de plus de 2 h en retard,
  ménage à 30 jours. `GET /health` sans secret.
- **Migration** `backend/migrations/0002_push_notifications.sql` : table
  `scheduled_notifications` (+ index), ne touche à aucune table
  existante (`push_subscriptions` déjà en 0001).
- **Notification de sync Intervals.icu corrigée** : seulement si la sync
  apporte un identifiant jamais vu (séance planifiée ou activité),
  regroupée en une seule notification claire (« 1 nouvelle séance
  synchronisée : demain 10:00 · 3 h vélo (planifiée) »). Identifiants
  vus en local (`perfmaster_sync_seen_ids`, max 500), première sync =
  amorçage silencieux. Jamais de notification pour une sync sans
  nouveauté, jamais répétée à la réouverture. Même règle côté serveur :
  aucun rappel push de sync n'est créé.

### Tests locaux (tous verts)
- Chiffrement aes128gcm déchiffré de bout en bout avec les clés d'un
  abonnement simulé; signature VAPID vérifiée (aud/exp); déduplication
  et bornes des rappels; Worker cron sur fausse D1 (envoi dû, 410
  nettoyé, trop vieux ignoré, futur intact).
- Front : syntaxe des scripts inline; planification (prep −1 h, veille
  20 h si départ < 8 h, récup +15 min, repas −15 min); sync (zéro sans
  nouveauté, une seule si nouveau, zéro à la réouverture).
- Clés VAPID de test jetables générées en mémoire, jamais écrites.

### Étapes exactes pour brancher (simplifiées, aucun secret à saisir)
Les clés VAPID sont générées automatiquement par le serveur au premier
usage et stockées dans D1 (table `push_config`, une seule paire,
génération concurrente protégée par INSERT OR IGNORE + relecture).
La clé privée ne quitte jamais le serveur : aucune réponse API, aucun
log, aucun dashboard. Si des secrets `VAPID_*` existent dans
l'environnement, ils ont priorité (compatibilité), mais aucun n'est
requis. Le front récupère la clé publique via
`GET /api/push/vapid-public-key` (lit ou génère dans D1); les Pages
Functions et le Worker cron lisent la paire depuis D1 pour signer.

1. **Migration D1** : coller `MIGRATION-D1-A-COLLER.sql` dans la console
   D1 de perfmaster-db (nouvelles tables seulement :
   `push_subscriptions_v2`, `scheduled_notifications`, `push_config`;
   aucune table existante touchée). Le code crée aussi `push_config`
   au besoin.
2. **Binding D1 sur le projet Pages** : déjà en place
   (`PERFMASTER_DB` → perfmaster-db, confirmé par inventaire).
3. **Publier le code** sur GitHub (déclenche le déploiement Pages).
4. **Créer le Worker `perfmaster-push`** : déployer `push-worker/`
   (binding `PERFMASTER_DB` → perfmaster-db dans wrangler.toml,
   Cron Trigger `*/5 * * * *`). Aucun secret à saisir.
5. **Test** : `GET /api/push/vapid-public-key` → `configured:true`;
   rouvrir l'app, Profil > Activer les notifications, puis
   `POST /api/push/test` connecté → notification reçue app fermée.
   Planifier une séance dans ~65 min et vérifier le rappel de
   préparation reçu app fermée.

### Inventaire Cloudflare confirmé (2026-12-23) et adaptation
- Pages « perfmaster » (perfmaster.pages.dev), GitHub PERFMASTER/PERFMASTER
  main, déploiements automatiques. Binding D1 production PERFMASTER_DB →
  perfmaster-db (id bafad4ed-4a39-43db-a4a9-906a6a36fd7d) déjà en place.
  Secrets Pages présents : GEMINI_API_KEY, USDA_API_KEY.
- Une table push_subscriptions existe déjà en production avec un schéma
  non confirmé : le code push utilise donc une table séparée
  push_subscriptions_v2 (migration 0002, CREATE TABLE IF NOT EXISTS
  seulement, aucun ALTER, ancienne table intacte).
- Clés VAPID : génération automatique côté serveur dans D1
  (`push_config`) au premier usage — aucun secret à saisir dans le
  dashboard, rien à exposer. La paire générée localement le
  2026-12-23 a été supprimée et ne servira pas.
- push-worker/wrangler.toml : Worker perfmaster-push, cron */5, binding
  PERFMASTER_DB → perfmaster-db avec le vrai database_id.
- Migration prête à coller dans la console D1 du dashboard :
  MIGRATION-D1-A-COLLER.sql (aucun secret dedans). Oui, la console D1
  (Workers & Pages > D1 > perfmaster-db > Console) accepte ces requêtes.

- 23 déc. 2026 : le bouton « Envoyer une notification test » envoie maintenant un vrai push serveur via POST /api/push/test (abonnement vérifié avant, résultat affiché : appareils livrés ou erreur). Test local seulement en repli si le serveur répond non configuré.
- 23 déc. 2026 : correction du rappel de préparation reçu à chaque ouverture de l'app. Cause : le registre local « déjà notifié » était en mémoire seulement (Set) et se réinitialisait à chaque lancement, pendant la fenêtre de 2 h après l'heure prévue; en plus, les rappels locaux doublaient le push serveur. Corrections : registre persistant localStorage (perfmaster_reminders_shown_v1, purge 14 jours), rappels locaux seulement en repli si aucun abonnement push serveur, resync des rappels seulement si la liste change (signature, resync forcée après 6 h), rappels strictement futurs côté app et serveur, et endpoint /api/push/reminders en mode diff (inchangés non réécrits, sent_at jamais réinitialisé, seuls les rappels futurs non envoyés absents de la liste sont retirés). Cache SW v10. Tests : ouvertures avant l'heure = 0, à l'heure = 1, réouvertures = 0, >2 h ignoré, changement d'heure = rappel mis à jour une fois (local + serveur, sqlite réel).
- 23 déc. 2026 (soir) : trois correctifs assistant. (1) Plats composés/restaurant/marques (ex. bol poulet et fines herbes Tim Hortons) : détectés côté app et estimés en plat complet par Gemini (prompt serveur : un item nommé avec marque, macros réalistes de portion complète, jamais écrasé en ingrédient générique type « poulet cuit 100 g »), confirmation avant enregistrement; si l'IA échoue, message honnête demandant composition/quantités au lieu d'inventer 100 g. Aliments simples quantifiés toujours en parseur local; aliment inconnu localement part aussi vers Gemini. (2) Ton professionnel : « Je logge ? / Oui, logge / rien loggé / Logger un repas / Oups / Salut » remplacés par « J'enregistre ? / Oui, enregistrer / Rien n'a été enregistré / Enregistrer un repas », vouvoiement dans l'assistant et le prompt Gemini. (3) Supprimer/modifier/déplacer une séance planifiée dans l'assistant, parseur local + actions Gemini delete_session/modify_session alignées, contexte des séances des 14 prochains jours envoyé au serveur : identification par date (aujourd'hui, ce matin, demain, jour de semaine, le 28), sport et moment de la journée, choix proposé si plusieurs séances correspondent, confirmation avec la séance nommée, puis suppression ou modification d'heure/durée/date avec recalcul repas/72 h et resync des rappels push. Cache SW v11. Tests simulés : 20/20 (détection plat, aliments simples locaux, suppression ce matin, déplacement à 14 h, durée 1 h 30, déplacement de jour, séance introuvable honnête, planification inchangée, action Gemini).

## 2026-12-23 soir — Assistant : questions, plats composés, contexte (retours Gabriel 17 h 06)
- Question conseil (« C tu une bonne idee de pas manger sur le velo ajd pour perdre du poids ») : détectée comme question, envoyée à Gemini en mode conseil avec contexte du jour (cibles/reste/séances); repli local chiffré si le service échoue. Jamais traitée comme un repas.
- Plat composé (« Enregistrer le bol… du tim hortons et un rafraichi tim medium ») : cause = le déclencheur exigeait « mangé/bu… », « enregistrer » manquait, le parseur local reprenait la main. Déclencheurs ajoutés (enregistrer/ajouter/noter, rafraîchi/refresher, boissons de marque, « tim »); le parseur local refuse les plats composés; une réponse IA générique (ingrédient 100 g) est rejetée au profit d'un message honnête.
- Modification (« Peu tu modifier mon entrainement de tantot pour le faire partir de 18h20 plutot » puis « Deplace la a 18h20 ») : « tantôt » vise la séance à venir/du soir, « partir de 18h20 » lu comme heure cible, état conversationnel en attente (choix de séance / quoi modifier) pour interpréter la réponse suivante dans le contexte.
- Normalisation du français informel sans accents partout (ajd, c tu, peu tu, plutot, tantot, rafraichi).
- Tests : phrases exactes de Gabriel + variantes, 14/14 verts (simulation). SW v12.
- Doublons/suppression qui revient : déduplication à l'import et à la lecture (même sourceId, même date/heure/durée/sport, ou planifiée+réalisée Intervals proches = une seule, version réalisée gardée; muscu distincte conservée), tombstones persistants (gb27deletedSessions, synchronisés cloud en union) sur toutes les suppressions (calendrier, assistant, jour de repos) : une séance supprimée n'est jamais réimportée, même sous l'autre identifiant Intervals (événement vs activité). Miroir PLANS resynchronisé après suppression/déduplication. Tests : sync deux fois = 1 séance; supprimer puis resync = reste supprimée.

## 2026-12-23 soir — Routage assistant : Gemini cerveau principal (principe Gabriel)
- Principe : « l'IA doit fonctionner pour tout le monde, donc avec tous les mots, sans être précis ». Fini les listes de mots-clés fragiles qui ne marchent que pour des phrases précises.
- CAUSE RACINE trouvée : functions/api/ai.js plantait à CHAQUE requête (ReferenceError: context is not defined — le paramètre s'appelle dayContext). Gemini n'a donc jamais répondu; tout retombait sur le parseur local, d'où les échecs répétés malgré les correctifs de mots-clés. Corrigé et testé en exécutant le handler.
- Nouveau routage (aiSendText) : réponse à une question en attente si évidente → cas évidents seulement en local (cibles chiffrées exactes; aliments simples STRICTEMENT quantifiés sans aucun mot inconnu, ex. « 2 bananes et 80 g d'avoine »; aide) → TOUT le reste part à Gemini avec contexte complet (cibles/reste du jour, séances 14 jours, historique 6 messages, question en attente). Planifier/supprimer/modifier/question/plat composé/phrase floue : Gemini interprète l'intention, quelle que soit la formulation (formel, slang, fautes, sans accents, anglais mélangé, incomplet).
- Serveur : prompt réécrit autour de l'intention (aucun mot-clé requis), actions log_food/plan_session/delete_session/modify_session/edit_log/delete_log/show_targets/reply/clarify, intent + confidence; confiance < 0,55 sur une action qui écrit/supprime = clarify avec options tactiles, jamais d'action devinée; réponse invalide = clarify utile, jamais « je n'ai pas compris » sec; sanitization des foods.
- Repli hors-ligne/Gemini injoignable : conseil local chiffré pour les questions, message honnête pour les plats composés, parseur local ensuite, sinon clarification avec boutons. Le local ne contredit jamais l'IA (il ne passe qu'avant sur l'évident, ou après un échec IA).
- Confirmation avant toute écriture/suppression : inchangée. Garde-fou plat générique conservé.
- Tests : routage 26/26 formulations variées (formel/slang/fautes/anglais/incomplet : repas simple, plat resto, question, planification, suppression, modification, demande floue), serveur 7/7 avec fetch simulé (plat composé, conseil, confiance basse, clarify, show_targets, action invalide, sans clé 503), syntaxe de tous les scripts vérifiée. SW v13.

## 2026-12-23 (soir) — Connexion bloquée après les tombstones : corrigé
- Cause : la connexion réussie était conditionnée à la synchronisation cloud. L'ajout de `deletedSessions` (15e clé, tombstones) pouvait être refusé par le serveur API déployé (« Trop de clés » / clé non autorisée) → `startCloudSession` échouait après le login, et au démarrage l'échec de sync était traité comme une session expirée (jeton supprimé) → boucle de connexion impossible.
- Correctifs app : (1) un échec de synchronisation ne bloque plus jamais la connexion ni l'entrée dans l'app ; (2) au démarrage, seul un vrai 401 de `/api/me` invalide la session — réseau coupé = mode local, session conservée ; (3) si le serveur refuse une clé récente, la sync réessaie sans elle (tombstones conservés localement) ; (4) clés distantes acceptées avec ou sans préfixe `gb27` ; (5) écran d'auth par défaut en mode « Se connecter » (pas « Créer un compte »). SW v14.
- Backend (dépôt) : `DATA_KEYS` aligné sur les clés envoyées par l'app (sans préfixe + `deletedSessions`), alias `gb27*` normalisés. Le Worker `perfmaster-api` déployé devra être redéployé pour la synchro cross-appareil des tombstones ; ce n'est pas requis pour se reconnecter.
- Vérifié : API `/health` OK (base OK), CORS login OK, `/api/me` sans jeton = 401 propre. Tests simulés : refus de clé → fallback OK ; sync en panne → app ouverte quand même ; 401 → écran login ; hors-ligne → session conservée.

## 2026-12-23 (soir) — Compensation NEAT les grosses journées (retour Gabriel)
- Gabriel trouvait la base quotidienne trop haute les grosses journées : ~2037 kcal avec 4 h de vélo (BMR 1629, PAL 1,3), son intuition ~1800, compromis accepté ~1900. L'ancienne formule ne retirait que l'activité des heures de séance.
- Nouvelle formule dans `dailyBaselineKcal` : compensation progressive de l'activité quotidienne (NEAT = BMR × (PAL − 1)), fraction retirée = 0,75 × (1 − exp(−(durée efficace / 4,2)^1,6)), durée efficace = durée × facteur de charge borné [0,85 ; 1,08] (référence 500 kcal nettes/h). Plafond 75 % du NEAT : base jamais sous BMR + 25 % du NEAT, donc jamais sous le BMR. Repos inchangé, courbe douce, aucune chute.
- Bases avec ses chiffres (vélo ~230 W) : repos 2118; 0,5 h 2104; 1 h 2078; 2 h 2011; 3 h 1941; 4 h 1880; 6 h 1801; 8 h 1767; plancher ~1751. Muscu 2 h : 2041 (compense moins que le vélo dur). Texte du profil mis à jour. SW v15.
- Tests : extraction et exécution de la fonction réelle (repos exact, 1 h quasi inchangée, 4 h ≈ 1900, monotone, aucune chute > 160 kcal, plancher > BMR même à 16 h, muscu < vélo, PAL 1 = BMR) — tous verts.

## 30 décembre 2026 — Sécurité « vibe-coding » (reel du 26 déc., 5 points)

Audit + corrections locales sur les 5 risques du reel, appliqués à PERFMASTER. Rien publié ici : code local seulement, à pousser/déployer ensuite. Aucun calcul nutrition touché.

### 1) Plafonds de dépense + limites de requêtes
- **Faille principale corrigée : `/api/ai` (Gemini) était public** — sans connexion, n'importe qui pouvait brûler la clé serveur. Maintenant : session obligatoire (401 sinon, aucun appel Gemini), corps max 6,5 Mo, contexte du jour borné à 8000 caractères dans le prompt, `maxOutputTokens` 1024, délai max 30 s, et plafonds par utilisateur (20/min, 400/jour, 30 photos/jour) + plafond global 3000/jour qui borne la facture même avec plusieurs comptes. Au-delà : 429 avec `Retry-After`, l'app retombe sur son parseur local.
- `/api/nutrition-search` (USDA) était aussi public : session obligatoire, 60/min et 1000/jour par utilisateur, délai max 10 s, cache `private` (réponse authentifiée, plus de cache public partagé).
- Compteurs dans D1 (`api_rate_limits`, fenêtre fixe, incrément atomique; table créée au besoin par le code, migration `backend/migrations/0003_rate_limits.sql` en documentation). Échec fermé si le compteur est en panne.
- Push : test borné à 6/heure, abonnement 30/heure, resync rappels 60/min, clé VAPID publique 60/min par IP hachée (jamais stockée en clair). Corps JSON bornés partout (rappels 200 Ko, abonnement 30 Ko).
- Backend (correctifs minimaux, voir avertissement plus bas) : inscriptions bornées à 20/15 min par IP (création de comptes en masse), sessions bornées à 10 par utilisateur, `last_seen_at` écrit au plus aux 5 min (moins d'écritures D1).
- L'app envoie maintenant son jeton de session à `/api/ai` et `/api/nutrition-search` (`pushAuthHeaders()`); elle exige déjà une connexion, donc rien ne change pour l'utilisateur connecté.

### 2) Accessibilité clavier + texte alternatif
- Images : déjà toutes avec `alt` (logo décoratif `alt=""` + `aria-hidden`, photos de repas décrites) — vérifié, inchangé.
- Cartes cliquables (séance/repas) : `role="button"`, `tabindex="0"`, `aria-label`, activables Entrée/Espace au clavier (écouteur délégué qui ignore les boutons/champs à l'intérieur).
- 59 labels de formulaire associés à leur champ (`for=`), boutons icônes nommés (✕ = Fermer ×17, ‹ › jour/mois, micro, envoyer, photo), zone de message de l'assistant nommée.
- Feuille modale : `role="dialog"`, `aria-modal`, Échap pour fermer, focus initial sur pointeur fin seulement (pas de clavier virtuel forcé sur téléphone).
- Focus visible élargi (liens, champs, `[tabindex]`), `prefers-reduced-motion` respecté, footer marque « PERFMASTER™ » (pas de version).

### 3) Base de données : autorisation par utilisateur sur chaque table
- Vérifié endpoint par endpoint : aucune route publique ne liste les utilisateurs; chaque lecture/écriture est filtrée par l'utilisateur de la session (`user_data`, `push_subscriptions_v2`, `scheduled_notifications`, sessions). Tests d'isolation entre deux comptes verts (données, rappels).
- Nettoyage des abonnements morts limité au compte (`WHERE endpoint=? AND user_id=?`) dans le test push et le cron.
- Abonnement push : seuls les hôtes de push des navigateurs sont acceptés (FCM, Mozilla, Apple, Windows) — fini l'endpoint arbitraire que le serveur appellerait ensuite (SSRF/relais). Plafond 10 appareils par utilisateur, plus anciens retirés.
- URL des rappels : relative seulement (`./…`), une notification ne peut plus ouvrir un site externe.
- Login : erreur générique conservée, verrouillage existant conservé (8 échecs/15 min), et même travail PBKDF2 quand l'utilisateur n'existe pas (plus de fuite par le temps de réponse). `/health` ne renvoie plus le message d'erreur interne. Hashing/iterations inchangés.

### 4) Consentement avant envoi (ici : notifications, aucun SMS)
- Aucun SMS dans l'app. Notifications : opt-in explicite seulement — l'abonnement serveur n'est créé que depuis « Activer les notifications » (ou le test explicite), après la permission du navigateur; aucun abonnement automatique à l'ouverture, vérifié dans le code. La ligne `push_subscriptions_v2` (avec `created_at`) est la trace du consentement, « Désactiver sur cet appareil » la supprime; la date de consentement est aussi gardée localement et effacée à la désactivation.

### 5) Aucune boucle cloud coûteuse
- Cron push : réservation avant envoi (`UPDATE … WHERE sent_at IS NULL`, une seule exécution gagne) — deux crons qui se chevauchent n'envoient plus en double; registre anti-doublon `sent_at` conservé, aucun réessai automatique, lot borné à 100, appareils bornés à 10 par rappel, délai max 10 s par envoi, payload max 3500 caractères. Compromis assumé : un rappel réservé puis interrompu n'est pas renvoyé (jamais de doublon plutôt que renvoi).
- Aucune fonction qui s'appelle elle-même côté serveur; côté app, intervalles existants bornés (sync Intervals 5 min, rendu 60 s, resync rappels débouncée + signature 6 h) — vérifiés, inchangés.
- Service worker : cache `perfmaster-push-v17`.

### Tests
- 26 tests fonctionnels exécutés localement (D1 simulée sur SQLite, fetch Gemini/USDA/push simulés) : inscription/login (dont utilisateur inexistant), isolation IDOR données + rappels, flood d'inscriptions → 429, IA sans session → 401 sans coût, plafond IA 20/min → 429, USDA sans session → 401, hôte push arbitraire refusé, plafond 10 appareils, URL de rappel externe neutralisée, push test 6/heure → 429, clé VAPID publique seulement, cron concurrent = 1 seul envoi et pas de renvoi. Tous verts.
- `node --check` sur tous les fichiers JS modifiés + scripts inline d'`index.html`. Aucun test automatisé préexistant dans le dépôt.
- Non validé sur le téléphone de Gabriel ni en production : à confirmer après déploiement (assistant IA connecté, recherche USDA, activation/test/désactivation des notifications, navigation clavier).

### ⚠️ Backend : écart possible avec GitHub
- Le HEAD GitHub PERFMASTER (209be64, 24 déc., commit de Gabriel « Refactor authRoute and update password hashing iterations ») est possiblement plus récent que `backend/src/index.js` local. Les correctifs backend ci-dessus sont donc **minimaux et ciblés** (pas de réécriture, hashing/auth non régressés, iterations inchangées à 210000 localement) : vérifier l'écart avec 209be64 avant de pousser ce fichier, et reporter les correctifs à la main si le fichier distant a divergé.

## 1er janv. 2027 — assistant IA, photo, notifications (bugs rapportés par Gabriel)
- **Cause racine IA/photo** : `/api/ai` répondait 502 `gemini_error 404` après ~33 s en production (modèle par défaut `gemini-2.0-flash` retiré). L'assistant et la photo tombaient en repli local, d'où les réponses fautives des captures. Correctif : chaîne de modèles dans `functions/api/ai.js` (GEMINI_MODEL configuré d'abord, puis gemini-3.5-flash-lite, 2.5-flash, 2.5-flash-lite, 2.0-flash), passage au suivant sur 404/400/403/5xx/timeout, arrêt sur 429, timeout 12 s texte / 20 s photo par modèle. Auth + rate limits du 30 déc. inchangés.
- **Photo** : redimensionnement client 1280 px JPEG avant envoi (les photos de téléphone dépassaient la limite serveur), un réessai, messages d'erreur précis (session expirée, limite, trop lourde, format HEIC non décodable).
- **Assistant** : indicateur d'attente, timeout client, erreurs précises; correction conversationnelle d'une proposition de repas (« non c pas bon », « enlève la confiture », « mets 50 g de pain », bouton Corriger, contexte pending envoyé à Gemini); choix de séance désambiguïsé par proximité d'heure (« déplace-la à 18h20 » vise la séance de 18 h 25); parseur local : pain brun/toast/mini-toast/latte/beurre de peanut, « un peu de » = 15 g, confiture 20 g par défaut, alias le plus spécifique d'abord.
- **Notifications** : réparation silencieuse de l'abonnement à l'ouverture/retour au premier plan si consentement déjà donné (expiration, renouvellement navigateur, changement de clé VAPID vérifié et réabonnement si différent); rappels de repas synchronisés sur 3 jours (avant : jour affiché seulement); signature de synchro incluant fuseau + endpoint (voyage Montréal→Málaga recalculé à l'ouverture); repli local réactivé si la synchro serveur date de plus de 24 h; SW v18 avec `pushsubscriptionchange` + `renotify`; worker cron : réessai borné (fenêtre 2 h) si aucun appareil livré pour cause transitoire — **push-worker se déploie manuellement (wrangler), pas par GitHub**.
- Tests : `node tests/perfmaster.test.mjs` (22 tests, phrases exactes des captures).
