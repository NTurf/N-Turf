import { peutBanc } from '../../_banc.js';
import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { preparer, detailCourse } from '../../_pmu.js';
import { prog } from '../../_jeu.js';
import { TRIS as TRIS5, prepTris, calculerTris, rapportsUtiles, resultatTri, syntheseStats } from '../../_tris.js';
// la mini synthèse des stats en tête, puis les 5 tris
const TRIS = [['syn', '🧮 Synthèse stats']].concat(TRIS5);

// Banc d'essai (13/12/2026) : les tris de l'outil « Stats des partants » sur la course Quinté+, la course Super Pick 5
// et les courses du course par course. GET ?type=quinte|pick5|cpc
// Chaque appel calcule au plus 3 courses manquantes (limite de requêtes Cloudflare) ; la page se recharge jusqu'au bout.
const DEBUT = { quinte: '2026-11-01', pick5: '2026-11-01', cpc: '2026-12-12' };

async function univers(db, type, auj) {
  const L = [];
  if (type === 'quinte') {
    const R = (await db.prepare("SELECT jour, r, c, hippo FROM etude_cotes WHERE jour >= ? AND rap LIKE '%Quinté+ %'").bind(DEBUT.quinte).all()).results || [];
    for (const x of R) L.push({ jour: x.jour, r: x.r, c: x.c, hippo: x.hippo });
  } else if (type === 'pick5') {
    const J = ((await lireContenu(db, 'pick5-jours')) || {}).jours || {};
    for (const j of Object.keys(J)) if (!J[j].aucune && J[j].r) L.push({ jour: j, r: J[j].r, c: J[j].c, hippo: J[j].hippo });
  } else {
    const R = (await db.prepare('SELECT jour, r, c, hippo FROM tj_courses WHERE jour >= ? AND r IS NOT NULL').bind(DEBUT.cpc).all()).results || [];
    for (const x of R) L.push({ jour: x.jour, r: x.r, c: x.c, hippo: x.hippo });
  }
  // aujourd'hui (Quinté+ / Pick 5) : d'après le programme, avant l'arrivée
  // aujourd'hui et demain (Quinté+ / Pick 5) : d'après le programme
  const demain = new Date(Date.parse(auj + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
  for (const jj of type === 'cpc' ? [] : [auj, demain]) {
    if (L.some((x) => x.jour === jj)) continue;
    try {
      const p = await prog(db, jj);
      for (const r of (p && p.programme && p.programme.reunions) || []) for (const c of r.courses || []) {
        const codes = (c.paris || []).map((x) => String(x.codePari || ''));
        if ((type === 'quinte' && codes.includes('QUINTE_PLUS')) || (type === 'pick5' && codes.some((k) => /PICK/.test(k))))
          { const x = { jour: jj, r: r.numOfficiel, c: c.numOrdre, hippo: (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '' };
            // course déjà courue : arrivée et rapports lus en direct au PMU (la table des cotes n'est remplie qu'ensuite)
            x.arr = (Array.isArray(c.ordreArrivee) ? c.ordreArrivee.flat() : []).map(Number);
            if (x.arr.length) try { const d = await detailCourse(db, jj, r.numOfficiel, c); x.rap = (d && d.rapports) || []; } catch (e) { /* rapports pas encore publiés */ }
            L.push(x); }
      }
    } catch (e) { /* programme indisponible */ }
  }
  return L;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepTris(db);
  const u = await currentUser(db, request);
  if (!(await peutBanc(db, u))) return json({ erreur: 'Réservé.' }, 403);
  const type = ['quinte', 'pick5', 'cpc'].includes(new URL(request.url).searchParams.get('type')) ? new URL(request.url).searchParams.get('type') : 'quinte';
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const U = await univers(db, type, auj);
  const deja = new Map((((await db.prepare('SELECT jour, r, c, tris FROM tri_courses WHERE jour >= ?').bind(DEBUT[type]).all()).results) || []).map((x) => [x.jour + '|' + x.r + '|' + x.c, x]));
  // arrivées et rapports officiels (table etude_cotes) ; non-partants = chevaux sans aucune cote
  const E = new Map((((await db.prepare('SELECT jour, r, c, cotes, rap FROM etude_cotes WHERE jour >= ? AND v = 2').bind(DEBUT[type]).all()).results) || []).map((x) => [x.jour + '|' + x.r + '|' + x.c, x]));
  const TJ = type === 'cpc' ? new Map((((await db.prepare('SELECT jour, r, c, cotes, arrivee FROM tj_courses WHERE jour >= ?').bind(DEBUT.cpc).all()).results) || []).map((x) => [x.jour + '|' + x.r + '|' + x.c, x])) : new Map();
  let faits = 0;
  for (const x of U.sort((a, b) => (a.jour < b.jour ? 1 : -1))) {
    const k = x.jour + '|' + x.r + '|' + x.c;
    if (deja.has(k) || faits >= 3) continue;
    let np = [];
    const e = E.get(k);
    if (e) { try { const co = JSON.parse(e.cotes || '{}'); np = Object.keys(co).filter((n) => !(co[n] && (co[n][0] || co[n][1]))).map(Number); } catch (er) { /* */ } }
    else if (TJ.has(k)) { try { x.seuls = Object.keys(JSON.parse(TJ.get(k).cotes || '{}')).map(Number); } catch (er) { /* */ } } // cotes du Banc d'essai : partants seulement
    let tris = null;
    try { tris = await calculerTris(db, x.jour, x.r, x.c, np); } catch (er) { tris = null; }
    if (tris && x.seuls && x.seuls.length) for (const t of Object.keys(tris)) tris[t] = tris[t].filter((n) => x.seuls.includes(n));
    // demain : calculé à chaque affichage, gardé seulement le jour même (les courses de ce soir comptent encore dans les stats)
    if (x.jour <= auj) await db.prepare('INSERT OR REPLACE INTO tri_courses (jour, r, c, hippo, type, tris) VALUES (?, ?, ?, ?, ?, ?)').bind(x.jour, x.r, x.c, x.hippo, type, JSON.stringify(tris)).run();
    deja.set(k, { tris: JSON.stringify(tris) });
    faits++;
  }
  const reste = U.filter((x) => !deja.has(x.jour + '|' + x.r + '|' + x.c)).length;
  // résultats
  const bilan = {}; for (const [t] of TRIS) bilan[t] = { courses: 0, en4: 0, en5: 0, mise4: 0, gain4: 0, mise5: 0, gain5: 0, attente: 0 };
  const courses = [];
  for (const x of U.sort((a, b) => (a.jour < b.jour ? 1 : a.jour > b.jour ? -1 : a.r - b.r || a.c - b.c))) {
    const k = x.jour + '|' + x.r + '|' + x.c, d = deja.get(k);
    let tris = null; try { tris = JSON.parse((d && d.tris) || 'null'); } catch (er) { tris = null; }
    if (!tris) continue;
    tris.syn = syntheseStats(tris);
    const e = E.get(k);
    let arr = [], R = { trio: null, tierceD: null };
    if (e) {
      let rap = [], co = {}; try { rap = JSON.parse(e.rap || '[]'); co = JSON.parse(e.cotes || '{}'); } catch (er) { /* */ }
      // arrivée la plus complète : ordre d'arrivée des cotes, ou la plus longue combinaison « ordre » des rapports
      const oa = Object.keys(co).map((n) => [+n, +(co[n] || [])[2] || 0]).filter((v) => v[1] > 0).sort((a, b) => a[1] - b[1]).map((v) => v[0]);
      const cb = rap.filter((p) => /ordre$/i.test(p.nom || '') && Array.isArray(p.comb)).map((p) => p.comb).sort((x, y) => y.length - x.length)[0] || [];
      arr = cb.length > oa.length ? cb : oa;
      R = rapportsUtiles(rap);
    } else if (x.arr && x.arr.length) { arr = x.arr; R = rapportsUtiles(x.rap || []);
    } else if (TJ.has(k)) { try { arr = JSON.parse(TJ.get(k).arrivee || '[]'); } catch (er) { arr = []; } }
    const res = {};
    if (arr.length >= 3) for (const [t] of TRIS) {
      const r = resultatTri(tris[t] || [], arr, R); res[t] = r; const B = bilan[t];
      if (!e) { B.attente++; continue; }   // rapports officiels pas encore relevés : pas compté
      B.courses++; B.mise4 += 4; B.mise5 += 10;
      if (r.en4) { B.en4++; B.gain4 += r.rap || 0; } if (r.en5) { B.en5++; B.gain5 += (r.rap || 0); }
    }
    courses.push({ jour: x.jour, hippo: x.hippo, r: x.r, c: x.c, tris, arr: arr.slice(0, 5), res, rapports: !!e });
  }
  for (const t of Object.keys(bilan)) { bilan[t].gain4 = Math.round(bilan[t].gain4 * 100) / 100; bilan[t].gain5 = Math.round(bilan[t].gain5 * 100) / 100; }
  return json({ type, tris: TRIS, bilan, courses: courses.slice(0, type === 'cpc' ? 60 : 60), reste });
}
