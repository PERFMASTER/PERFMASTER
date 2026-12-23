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
