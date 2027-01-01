// Tests PERFMASTER — phrases exactes rapportées par l'utilisateur
// (captures du 23 déc. 2026, revérifiées le 1er janv. 2027) + chaîne de
// modèles Gemini + rappels push. Lancer : node tests/perfmaster.test.mjs
import fs from 'fs';
import assert from 'assert';
import { modelChain, callGemini } from '../functions/api/ai.js';
import { sanitizeReminders } from '../functions/api/push/reminders.js';

let n = 0;
const ok = (cond, msg) => { assert(cond, msg); n++; console.log('ok -', msg); };

// ---- Chaîne de modèles : un 404 (modèle retiré) passe au suivant ----
ok(modelChain({}).includes('gemini-2.5-flash'), 'chaîne inclut un modèle récent');
ok(modelChain({ GEMINI_MODEL: 'modele-configure' })[0] === 'modele-configure', 'modèle configuré en premier');
{
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (calls.length < 3) return { ok: false, status: 404 };
    return { ok: true, status: 200 };
  };
  const { res } = await callGemini({ GEMINI_API_KEY: 'x' }, [{ text: 'hi' }], fetchFn);
  ok(res && res.ok && calls.length === 3, '404 sur modèle retiré -> modèle suivant jusqu’à succès');
}
{
  let calls = 0;
  const fetchFn = async () => { calls++; return { ok: false, status: 429 }; };
  const { res, status } = await callGemini({ GEMINI_API_KEY: 'x' }, [{ text: 'hi' }], fetchFn);
  ok(!res && status === 429 && calls === 1, '429 quota -> arrêt immédiat, pas d’insistance');
}

// ---- Rappels push : futur seulement, dédup, URL relative ----
{
  const now = Date.now();
  const out = sanitizeReminders([
    { dedupeKey: 'a', sendAt: now + 60000, title: 'A', url: 'https://evil.example/' },
    { dedupeKey: 'a', sendAt: now + 60000, title: 'A2' },
    { dedupeKey: 'past', sendAt: now - 1000, title: 'P' },
    { dedupeKey: 'far', sendAt: now + 30 * 86400000, title: 'F' },
  ], now);
  ok(out.length === 1 && out[0].url === './', 'rappels: dédup + futur borné + URL relative forcée');
}

// ---- Assistant : extraction du script réel de index.html ----
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('/* ===== Assistant IA PERFMASTER');
const code = html.slice(start, html.indexOf('</script>', start));
const Fline = html.split('\n').find(l => l.startsWith('const F='));
const sandbox = `
${Fline}
let PLAN={ev:[{id:'bk',label:'Déjeuner',type:'bk',t:480}],tgt:{kcal:3000,c:450,p:136,f:90}};
let SESSIONS={},PLANS={},LOGS={},CFG={},DEF={dur:'0',ride:'09:30',sport:'bike'};
let ACTIVE_SESSION_ID=null;
const $=id=>({value:id==='day'?iso(new Date()):id==='ftp'?'320':id==='kg'?'62':'',classList:{contains:()=>false,toggle:()=>{}},focus:()=>{}});
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const addD=(k,n)=>{const d=new Date(k+'T12:00');d.setDate(d.getDate()+n);return iso(d)};
const tm=s=>{const m=String(s).match(/(\\d+):(\\d+)/);return m?+m[1]*60+ +m[2]:570};
const fm=m=>Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');
const sportLabel=s=>'🚴 Vélo';
const dayLogs=()=>LOGS[iso(new Date())]||[];
const sessionList=k=>SESSIONS[k]||[];
const render=()=>{};const cal=()=>{};const loadDay=()=>{};const persistBatch=()=>{};const persistLocal=()=>{};
const rememberDeletedSession=()=>{};const syncPushReminders=()=>{};const delLog=()=>{};
let PUSHED=[];const push=(m,name,c,p,f)=>PUSHED.push({m,name,c,p,f});
const localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
let SAID=[];let ACTIONS=[];
`;
eval(sandbox + code + `
aiSay=(t)=>{SAID.push(t);return {remove:()=>{}}};
aiActions=(b)=>{ACTIONS.push(b.map(x=>x[0]))};
globalThis.__api={aiIsQuestion,aiParseSessionIntent,aiSimpleQuantifiedFoods,aiIsComposedDish,aiParseFoods,
 aiLocalObvious,aiHandlePending,aiTryLocal,aiConfirmFoods,aiCorrectFoodsLocal,
 setPending:v=>{AI_PENDING=v},getPending:()=>AI_PENDING,setSessions:v=>{SESSIONS=v},
 said:()=>SAID,actions:()=>ACTIONS,pushed:()=>PUSHED,clear:()=>{SAID=[];ACTIONS=[];PUSHED=[]},iso};
`);
const A = globalThis.__api;
const today = A.iso(new Date());

// Bug 1 : suppression avec faute « planifier » + « ce matin »
{
  const intent = A.aiParseSessionIntent("Supprime l'entraînement planifier ce matin");
  ok(intent && intent.kind === 'delete' && intent.opts.period === 'morning' && intent.opts.date === today,
    'bug1: supprime + planifier + ce matin -> delete matin aujourd’hui');
  A.clear();
  A.setSessions({ [today]: [{ id: 's0', label: 'Zone 2', cfg: { sport: 'bike', dur: '1', ride: '08:00' } }] });
  ok(A.aiTryLocal("Supprime l'entraînement planifier ce matin") && /Supprimer la séance/.test(A.said()[0]),
    'bug1: confirmation de suppression proposée en repli local');
}
// Bug 2 : modifier tantôt -> 18h20, puis suivi « Deplace la a 18h20 »
{
  const intent = A.aiParseSessionIntent('Peu tu modifier mon entrainement de tantot pour le faire partir de 18h20 plutot');
  ok(intent && intent.kind === 'modify' && intent.opts.newTime === '18:20',
    'bug2: peu tu/tantot/plutot -> modify 18:20');
  A.clear();
  A.setPending({ type: 'choose_session', kind: 'modify', opts: { newTime: '18:20' }, found: [
    { date: today, x: { id: 's1', label: 'Zone 2 + sprints', cfg: { sport: 'bike', dur: '1', ride: '18:25' } } },
    { date: today, x: { id: 's2', label: 'Muscu', cfg: { sport: 'strength', dur: '1', ride: '07:00' } } },
  ] });
  ok(A.aiHandlePending('Deplace la a 18h20') && /Zone 2 \+ sprints/.test(A.said()[0]),
    'bug2: suivi « déplace-la » vise la séance de 18 h 25, pas la muscu du matin');
}
// Bug 3 : question-conseil, jamais un repas
{
  const q = 'C tu une bonne idee de pas manger sur le velo ajd pour perdre du poids';
  ok(A.aiIsQuestion(q) && !A.aiIsComposedDish(q) && A.aiLocalObvious(q) === null,
    'bug3: « c tu une bonne idee… » = question, pas un repas');
  ok(A.aiLocalObvious('C quoi mes cibles du jour') === 'targets', 'bug3: cibles du jour reconnues');
}
// Bug 4 : plat resto + boisson -> composé, jamais poulet générique local
{
  const p = 'Enregistrer le bol de poulet et fines herbes du tim hortons et un rafraichi tim medium pour le repas du midi';
  ok(A.aiIsComposedDish(p) && A.aiSimpleQuantifiedFoods(p) === null,
    'bug4: bol Tim Hortons + rafraîchi = plat composé (IA), pas parseur local');
  ok(A.aiTryLocal(p) === false, 'bug4: repli local refuse d’écraser le plat en poulet 100 g');
}
// Bug 6 : liste déjeuner complète, pain brun, quantités réalistes
{
  const foods = A.aiParseFoods('2 toast de pain brun, 3 mini toast, un café latte, un peu de beurre de peanut et confiture');
  const names = foods.map(f => f.name).join(' | ');
  ok(foods.length === 5, 'bug6: 5 items reconnus (' + names + ')');
  ok(/Pain brun.*80 g/.test(names) && !/Pain blanc/.test(names), 'bug6: pain brun 80 g, pas pain blanc 40 g');
  ok(/Mini-toast · 36 g/.test(names) && /Café latte · 250 g/.test(names), 'bug6: mini-toasts et latte présents');
  ok(/Confiture · 20 g/.test(names) && /Beurre d’arachide · 15 g/.test(names),
    'bug6: confiture 20 g (pas 100), beurre de peanut 15 g (« un peu »)');
}
// Correction conversationnelle
{
  const foods = A.aiParseFoods('2 toast de pain brun, un café latte et confiture');
  const noJam = A.aiCorrectFoodsLocal('enlève la confiture', foods);
  ok(noJam && !noJam.some(f => /Confiture/.test(f.name)), 'correction: « enlève la confiture »');
  const less = A.aiCorrectFoodsLocal('mets 40 g de pain', foods);
  ok(less && less.some(f => /Pain brun.*40 g/.test(f.name)), 'correction: « mets 40 g de pain »');
  A.clear(); A.setPending(null);
  A.aiConfirmFoods(foods, 'J’ai compris', 'ce matin');
  ok(A.getPending() && A.getPending().type === 'confirm_food', 'correction: proposition en attente');
  ok(A.aiHandlePending('oui') && A.pushed().length === foods.length, 'correction: « oui » enregistre la proposition');
}
// Aliments simples quantifiés toujours instantanés
ok(!!A.aiSimpleQuantifiedFoods("j'ai mangé 2 bananes et 80 g d'avoine"),
  'repli: aliments simples quantifiés reconnus');

console.log('\n' + n + ' tests OK');
