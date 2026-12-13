import { peutBanc } from '../../_banc.js';
import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { preparer, memeHippo, cache, detailCourse } from '../../_pmu.js';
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

// classement commun du fichier N-Turf (TCR 8 + ALGO 8 + PERSO 8 + tableau LA-LD) : plus de sources d'abord, puis meilleur rang moyen
export function classementFichier(q) {
  const pos = new Map();
  const ajoute = (h, r) => { h = +h; if (!(h > 0)) return; if (!pos.has(h)) pos.set(h, []); pos.get(h).push(r); };
  const ap = q.approches || {};
  for (const L of [(ap.TCR && ap.TCR.selection) || [], (ap.ALGO && ap.ALGO.selection) || [], q.perso || []]) {
    const vu = new Set(); let r = 0;
    for (const h of L) { if (r >= 8) break; if (vu.has(+h) || !(+h > 0)) continue; vu.add(+h); r++; ajoute(h, r); }
  }
  const tab = new Map();
  for (const k of ['A', 'B', 'C', 'D']) { const vu = []; for (const h of (q.lignes && q.lignes[k]) || []) { if (+h > 0 && !vu.includes(+h)) vu.push(+h); } vu.forEach((h, i) => { if (!tab.has(h) || i + 1 < tab.get(h)) tab.set(h, i + 1); }); }
  for (const [h, r] of tab) ajoute(h, r);
  return [...pos.keys()].map((h, i) => ({ h, i, n: pos.get(h).length, m: pos.get(h).reduce((s, x) => s + x, 0) / pos.get(h).length }))
    .sort((a, b) => b.n - a.n || a.m - b.m || a.i - b.i).map((x) => x.h);
}
// sélection croisée : points selon le rang dans les journaux (8 → 1) + dans le fichier (8 → 1), les 8 meilleurs
export function croiser(journaux, fichier) {
  const sc = new Map(), ordre = [];
  const pts = (L) => L.slice(0, 8).forEach((h, i) => { if (!sc.has(h)) { sc.set(h, 0); ordre.push(h); } sc.set(h, sc.get(h) + 8 - i); });
  pts(journaux); pts(fichier);
  return ordre.map((h, i) => ({ h, i })).sort((a, b) => sc.get(b.h) - sc.get(a.h) || a.i - b.i).slice(0, 8).map((x) => x.h);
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
  const demain = new Date(Date.parse(auj + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
  for (const j of [auj, demain]) {
    if (pmu[j]) continue;
    try {
      const p = await prog(db, j);
      for (const r of (p && p.programme && p.programme.reunions) || []) for (const c of r.courses || []) {
        if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) {
          pmu[j] = { r: r.numOfficiel, c: c.numOrdre, hippo: (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '', arr: [], rap: [] };
          // course déjà courue : arrivée (et rapports s'ils sont publiés) lus en direct au PMU
          pmu[j].arr = (Array.isArray(c.ordreArrivee) ? c.ordreArrivee.flat() : []).map(Number).slice(0, 5);
          if (pmu[j].arr.length) try { const d = await detailCourse(db, j, r.numOfficiel, c); pmu[j].rap = (d && d.rapports) || []; } catch (e) { /* rapports pas encore publiés */ }
        }
      }
    } catch (e) { /* programme indisponible */ }
  }
  // synthèses des journaux d'avant le 23/11/2026 (le course par course n'était pas encore publié sur le site) : reprises de l'Archive Journaux
  const histo = ((await lireContenu(db, 'quinte-journaux-histo')) || {}).synth || {};
  const evaluer = (sel, P) => {
    const o = { sel };
    if (P.arr.length >= 3) {
      const besoin = (k) => { const A = P.arr.slice(0, k); if (A.length < k) return null; for (let n = 5; n <= 8; n++) if (A.every((h) => sel.slice(0, n).includes(h))) return n; return 0; };
      o.tierce = besoin(3); o.quarte = besoin(4); o.quinte = besoin(5);
      o.ticket = ticket8(sel, P.arr, P.rap);
    }
    return o;
  };
  const jours = [];
  for (const j of Object.keys(pmu).sort()) {
    const P = pmu[j];
    let sel = null;
    const cpc = await lireContenu(db, 'cpc-' + j);
    if (cpc && Array.isArray(cpc.reunions)) for (const re of cpc.reunions) {
      if (!memeHippo(re.brut || re.hippodrome || '', P.hippo)) continue;
      const c = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === +P.c);
      if (c && Array.isArray(c.synthese) && c.synthese.length) { sel = c.synthese.slice(0, 8).map(Number); break; }
    }
    if (!sel && Array.isArray(histo[j])) sel = histo[j].slice(0, 8).map(Number);
    if (!sel) continue;
    const q = await lireContenu(db, 'quinte-' + j);
    const fich = q ? classementFichier(q) : [];
    const jr = { jour: j, hippo: P.hippo, r: P.r, c: P.c, arr: P.arr, journaux: evaluer(sel, P) };
    if (fich.length >= 5) jr.croisee = evaluer(croiser(sel, fich), P);
    jours.push(jr);
  }
  // bilans : journaux seuls et sélection croisée
  const bilan = (cle) => {
    const B = { courses: 0, mise: 0, gain: 0, attente: 0, T: {}, Qa: {}, Qi: {} };
    for (const n of [5, 6, 7, 8]) { B.T[n] = 0; B.Qa[n] = 0; B.Qi[n] = 0; }
    for (const jj of jours) {
      const j = jj[cle]; if (!j || !j.ticket) continue;
      B.courses++; B.mise += j.ticket.mise; B.gain += j.ticket.gain; if (j.ticket.attente) B.attente++;
      for (const n of [5, 6, 7, 8]) { if (j.tierce && j.tierce <= n) B.T[n]++; if (j.quarte && j.quarte <= n) B.Qa[n]++; if (j.quinte && j.quinte <= n) B.Qi[n]++; }
    }
    B.gain = Math.round(B.gain * 100) / 100;
    return B;
  };
  return { jours: jours.reverse(), bilans: { journaux: bilan('journaux'), croisee: bilan('croisee') } };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await preparer(env.DB);
  const u = await currentUser(env.DB, request);
  if (!(await peutBanc(env.DB, u))) return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  try { return json(await cache(env.DB, 'quinte-journaux-v4-' + auj, 120, () => calculer(env.DB, auj))); }
  catch (e) { return json({ erreur: 'Suivi indisponible pour le moment.' }, 502); }
}
