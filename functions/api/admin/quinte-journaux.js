import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { preparer, memeHippo, cache } from '../../_pmu.js';
import { prog } from '../../_jeu.js';

// Suivi PRIVÉ (Bruno) du 13/12/2026 : la synthèse du course par course (journaux) de la course du Quinté+,
// jouée en 8 chevaux : Tiercé (1 €), Quarté+ (1,50 €), Quinté+ (2 €) en combiné = 56 + 105 + 112 = 273 € par jour.
// Pour chaque jour : combien de chevaux de la synthèse il fallait (5, 6, 7 ou 8) pour avoir tiercé, quarté, quinté.
// Arrivées et rapports officiels PMU (table etude_cotes). Rapport manquant sur une combinaison gagnante = « en attente ».
const DEBUT = '2026-11-01';
const MISES = { T: 1, Qa: 1.5, Qi: 2 };

function combinaisons(E, k) {
  const out = [], idx = [];
  (function rec(s) { if (idx.length === k) { out.push(idx.map((i) => E[i])); return; } for (let i = s; i < E.length; i++) { idx.push(i); rec(i + 1); idx.pop(); } })(0);
  return out;
}
function rapport(raps, re) { const x = raps.find((p) => re.test(p.nom || '')); return x && x.euros > 0 ? +x.euros : null; }

// ticket de 8 chevaux en combiné : { mise, gain, attente, detail }
export function ticket8(sel, arr, raps) {
  const a3 = arr.slice(0, 3), a4 = arr.slice(0, 4), a5 = arr.slice(0, 5);
  const RT = rapport(raps, /^Tiercé désordre/), RQa = rapport(raps, /^Quarté\+? désordre/), RB3a = rapport(raps, /^Quarté\+? bonus/),
    RQi = rapport(raps, /^Quinté\+? désordre/), RB4 = rapport(raps, /^Quinté\+? bonus 4/), RB3 = rapport(raps, /^Quinté\+? bonus 3/);
  let gain = 0, attente = false; const detail = [];
  const paie = (r, mise, nom) => { if (r === null) { attente = true; detail.push(nom + ' (rapport en attente)'); } else { gain += r * mise; detail.push(nom); } };
  const has = (c, L) => L.every((h) => c.includes(h));
  for (const c of combinaisons(sel, 3)) if (has(c, a3)) paie(RT, MISES.T, 'Tiercé');
  for (const c of combinaisons(sel, 4)) { if (a4.length === 4 && has(c, a4)) paie(RQa, MISES.Qa, 'Quarté+'); else if (has(c, a3)) paie(RB3a, MISES.Qa, 'Bonus 3 Quarté+'); }
  for (const c of combinaisons(sel, 5)) {
    const n5 = a5.filter((h) => c.includes(h)).length;
    if (n5 === 5) paie(RQi, MISES.Qi, 'Quinté+'); else if (n5 === 4) paie(RB4, MISES.Qi, 'Bonus 4 Quinté+'); else if (has(c, a3)) paie(RB3, MISES.Qi, 'Bonus 3 Quinté+');
  }
  const mise = combinaisons(sel, 3).length * MISES.T + combinaisons(sel, 4).length * MISES.Qa + combinaisons(sel, 5).length * MISES.Qi;
  const resume = {}; detail.forEach((d) => { resume[d] = (resume[d] || 0) + 1; });
  return { mise, gain: Math.round(gain * 100) / 100, attente, detail: Object.keys(resume).map((k) => (resume[k] > 1 ? resume[k] + ' × ' : '') + k) };
}

export async function calculer(db, auj) {
  const R = (await db.prepare("SELECT jour, r, c, hippo, cotes, rap FROM etude_cotes WHERE jour >= ? AND v = 2 AND rap LIKE '%Quinté+%'").bind(DEBUT).all()).results || [];
  const pmu = {};
  for (const x of R) {
    let rap = [], co = {};
    try { rap = JSON.parse(x.rap || '[]'); co = JSON.parse(x.cotes || '{}'); } catch { continue; }
    if (!rap.some((p) => /^Quinté\+ (ordre|désordre)/.test(p.nom || ''))) continue;
    let arr = (rap.find((p) => p.nom === 'Quinté+ ordre' && Array.isArray(p.comb)) || {}).comb;
    if (!arr || arr.length < 5) arr = Object.keys(co).map((n) => [+n, +(co[n] || [])[2] || 0]).filter((v) => v[1] > 0).sort((a, b) => a[1] - b[1]).map((v) => v[0]).slice(0, 5);
    pmu[x.jour] = { r: x.r, c: x.c, hippo: x.hippo, arr, rap };
  }
  // aujourd'hui (et demain) : la course Quinté+ d'après le programme, avant l'arrivée
  for (const j of [auj]) {
    if (pmu[j]) continue;
    try {
      const p = await prog(db, j);
      for (const r of (p && p.programme && p.programme.reunions) || []) for (const c of r.courses || []) {
        if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) pmu[j] = { r: r.numOfficiel, c: c.numOrdre, hippo: (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '', arr: [], rap: [] };
      }
    } catch (e) { /* programme indisponible */ }
  }
  const jours = [];
  for (const j of Object.keys(pmu).sort()) {
    const P = pmu[j];
    const cpc = await lireContenu(db, 'cpc-' + j);
    if (!(cpc && Array.isArray(cpc.reunions))) continue;
    let sel = null;
    for (const re of cpc.reunions) {
      if (!memeHippo(re.brut || re.hippodrome || '', P.hippo)) continue;
      const c = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === +P.c);
      if (c && Array.isArray(c.synthese) && c.synthese.length) { sel = c.synthese.slice(0, 8).map(Number); break; }
    }
    if (!sel) continue;
    const jr = { jour: j, hippo: P.hippo, r: P.r, c: P.c, sel, arr: P.arr };
    if (P.arr.length >= 3) {
      // combien de chevaux de la synthèse fallait-il ? (5, 6, 7, 8 ou « non »)
      const besoin = (k) => { const A = P.arr.slice(0, k); if (A.length < k) return null; for (let n = 5; n <= 8; n++) if (A.every((h) => sel.slice(0, n).includes(h))) return n; return 0; };
      jr.tierce = besoin(3); jr.quarte = besoin(4); jr.quinte = besoin(5);
      jr.ticket = ticket8(sel, P.arr, P.rap);
    }
    jours.push(jr);
  }
  // bilan
  const B = { courses: 0, mise: 0, gain: 0, attente: 0, T: {}, Qa: {}, Qi: {} };
  for (const n of [5, 6, 7, 8]) { B.T[n] = 0; B.Qa[n] = 0; B.Qi[n] = 0; }
  for (const j of jours) {
    if (!j.ticket) continue;
    B.courses++; B.mise += j.ticket.mise; B.gain += j.ticket.gain; if (j.ticket.attente) B.attente++;
    for (const n of [5, 6, 7, 8]) { if (j.tierce && j.tierce <= n) B.T[n]++; if (j.quarte && j.quarte <= n) B.Qa[n]++; if (j.quinte && j.quinte <= n) B.Qi[n]++; }
  }
  B.gain = Math.round(B.gain * 100) / 100;
  return { jours: jours.reverse(), bilan: B };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await preparer(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  try { return json(await cache(env.DB, 'quinte-journaux-' + auj, 900, () => calculer(env.DB, auj))); }
  catch (e) { return json({ erreur: 'Suivi indisponible pour le moment.' }, 502); }
}
