// Auth des endpoints push : voir ../_guard.js (session Bearer partagée
// avec le backend perfmaster-api, limites de fréquence, corps bornés).
// Ce fichier ne fait que réexporter pour garder les imports existants.
export { json, authUser, dbOr503, readJsonLimited, rateLimit, tooMany, validPushEndpoint } from "../_guard.js";
