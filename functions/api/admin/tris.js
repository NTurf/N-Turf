import { peutBanc } from '../../_banc.js';
import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { preparer, detailCourse, memeHippo } from '../../_pmu.js';
import { CPC_HISTO } from '../../_cpc_histo.js';
import { prog } from '../../_jeu.js';
import { TRIS as TRIS5, prepTris, calculerTris, rapportsUtiles, resultatTri, syntheseStats, syntheseGlobale, resultatsPlus, groupeDisc } from '../../_tris.js';
// la mini synthèse des stats en tête, puis les 5 tris
// 14/12/2026 : synthèse du site (journaux), synthèse des stats, synthèse globale des deux, puis les 5 tris
const TRIS = [['site', '📰 Synthèse du site'], ['syn', '🧮 Synthèse des stats'], ['glob', '⭐ Synthèse globale']].concat(TRIS5);
const GROUPES = ['tous', 'trot', 'plat', 'obstacle'];
// la synthèse du site pour une course (fichier course par course publié, sinon l'historique d'avant le 23/11)
function syntheseSite(cpc, histo, hippo, c) {
  if (cpc && Array.isArray(cpc.reunions)) for (const re of cpc.reunions) {
    if (!memeHippo(re.brut || re.hippodrome || '', hippo)) continue;
    const k = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === +c);
    if (k && Array.isArray(k.synthese) && k.synthese.length) return k.synthese.slice(0, 8).map(Number);
  }
  for (const x of histo || []) if (+x.c === +c && memeHippo(x.h, hippo)) return x.s.slice(0, 8).map(Number);
  return [];
}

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
  const deja = new Map((((await db.prepare('SELECT jour, r, c, tris, disc FROM tri_courses WHERE jour >= ?').bind(DEBUT[type]).all()).results) || []).map((x) => [x.jour + '|' + x.r + '|' + x.c, x]));
  // arrivées et rapports officiels (table etude_cotes) ; non-partants = chevaux sans aucune cote
  const E = new Map((((await db.prepare('SELECT jour, r, c, cotes, rap FROM etude_cotes WHERE jour >= ? AND v = 2').bind(DEBUT[type]).all()).results) || []).map((x) => [x.jour + '|' + x.r + '|' + x.c, x]));
  const TJ = type === 'cpc' ? new Map((((await db.prepare('SELECT jour, r, c, cotes, arrivee, syn FROM tj_courses WHERE jour >= ?').bind(DEBUT.cpc).all()).results) || []).map((x) => [x.jour + '|' + x.r + '|' + x.c, x])) : new Map();
  let faits = 0, stockes = 0;
  for (const x of U.sort((a, b) => (a.jour < b.jour ? 1 : -1))) {
    const k = x.jour + '|' + x.r + '|' + x.c;
    if (deja.has(k) || faits >= 2) continue;
    let np = [];
    const e = E.get(k);
    if (e) { try { const co = JSON.parse(e.cotes || '{}'); np = Object.keys(co).filter((n) => !(co[n] && (co[n][0] || co[n][1]))).map(Number); } catch (er) { /* */ } }
    else if (TJ.has(k)) { try { x.seuls = Object.keys(JSON.parse(TJ.get(k).cotes || '{}')).map(Number); } catch (er) { /* */ } } // cotes du Banc d'essai : partants seulement
    let tris = null;
    try { tris = await calculerTris(db, x.jour, x.r, x.c, np); } catch (er) { tris = null; }
    if (tris && x.seuls && x.seuls.length) for (const t of Object.keys(tris)) tris[t] = tris[t].filter((n) => x.seuls.includes(n));
    // demain : calculé à chaque affichage, gardé seulement le jour même (les courses de ce soir comptent encore dans les stats)
    if (x.jour <= auj) { await db.prepare('INSERT OR REPLACE INTO tri_courses (jour, r, c, hippo, type, tris) VALUES (?, ?, ?, ?, ?, ?)').bind(x.jour, x.r, x.c, x.hippo, type, JSON.stringify(tris)).run(); stockes++; }
    deja.set(k, { tris: JSON.stringify(tris) });
    faits++;
  }
  // 15/12/2026 : un appel qui vient de calculer des courses s'arrête là (temps de calcul limité chez Cloudflare :
  // calculs + bilans de tout l'historique dans le même appel faisaient tomber la page) ; la page rappelle tout de suite
  // (la course de demain, jamais gardée, ne compte pas : sinon la page tournait sans fin au Quinté+ et au Pick 5)
  if (stockes) return json({ type, calcul: true, reste: U.filter((x) => !deja.has(x.jour + '|' + x.r + '|' + x.c)).length || 1 });
  // discipline des courses (trot, plat, obstacle) : lue au programme PMU, au plus 3 journées par appel, puis gardée
  const sansDisc = [...new Set(U.filter((x) => x.jour <= auj && deja.has(x.jour + '|' + x.r + '|' + x.c) && !deja.get(x.jour + '|' + x.r + '|' + x.c).disc).map((x) => x.jour))].slice(0, 3);
  for (const j of sansDisc) {
    let p = null; try { p = await prog(db, j); } catch (er) { continue; }
    const q = [];
    for (const r of (p && p.programme && p.programme.reunions) || []) for (const c of r.courses || []) {
      const k = j + '|' + r.numOfficiel + '|' + c.numOrdre, d = deja.get(k); if (!d || d.disc) continue;
      d.disc = groupeDisc(c.discipline) || '?';
      q.push(db.prepare('UPDATE tri_courses SET disc = ? WHERE jour = ? AND r = ? AND c = ?').bind(d.disc, j, r.numOfficiel, c.numOrdre));
    }
    if (q.length) await db.batch(q);
  }
  // synthèses du site : fichiers course par course publiés (une seule lecture)
  const CPC = {};
  if (type !== 'cpc') for (const x of ((await db.prepare("SELECT cle, data FROM contenu WHERE cle >= ? AND cle LIKE 'cpc-2%'").bind('cpc-' + DEBUT[type]).all()).results || [])) { try { CPC[x.cle.slice(4)] = JSON.parse(x.data); } catch (er) { /* */ } }
  const reste = U.filter((x) => !deja.has(x.jour + '|' + x.r + '|' + x.c) || (x.jour <= auj && !deja.get(x.jour + '|' + x.r + '|' + x.c).disc)).length;
  // résultats
  const nouveau = () => ({ courses: 0, en4: 0, en5: 0, mise4: 0, gain4: 0, mise5: 0, gain5: 0, attente: 0, multi: 0, miseM: 0, gainM: 0, attM: 0, sc: 0, sg: 0, sp: 0, miseS: 0, gainS: 0, attS: 0, cplC: 0, cg3: 0, gcg3: 0, acg3: 0, cp3: 0, pp3: 0, gcp3: 0, acp3: 0, cg4: 0, gcg4: 0, acg4: 0, cp4: 0, pp4: 0, gcp4: 0, acp4: 0, cg5: 0, gcg5: 0, acg5: 0, cp5: 0, pp5: 0, gcp5: 0, acp5: 0 });
  // bilans par type de course : tous, trot, plat, obstacle
  const bilans = {}; for (const g of GROUPES) { bilans[g] = {}; for (const [t] of TRIS) bilans[g][t] = nouveau(); }
  const bilan = bilans.tous;
  const courses = [], touches = [];  // 14/12/2026 : courses touchées, ligne par ligne (liste et comparaison de l'onglet Stats)
  for (const x of U.sort((a, b) => (a.jour < b.jour ? 1 : a.jour > b.jour ? -1 : a.r - b.r || a.c - b.c))) {
    const k = x.jour + '|' + x.r + '|' + x.c, d = deja.get(k);
    let tris = null; try { tris = JSON.parse((d && d.tris) || 'null'); } catch (er) { tris = null; }
    if (!tris) continue;
    tris.syn = syntheseStats(tris);
    tris.site = type === 'cpc' ? (() => { try { return JSON.parse((TJ.get(k) || {}).syn || '[]').map(Number).slice(0, 8); } catch (er) { return []; } })() : syntheseSite(CPC[x.jour], CPC_HISTO[x.jour], x.hippo, x.c);
    tris.glob = syntheseGlobale(tris.site, tris.syn);
    const e = E.get(k), disc = (d && d.disc) || '';
    let rapsE = [];
    let arr = [], R = { trio: null, tierceD: null };
    if (e) {
      let rap = [], co = {}; try { rap = JSON.parse(e.rap || '[]'); co = JSON.parse(e.cotes || '{}'); } catch (er) { /* */ }
      rapsE = rap;
      // arrivée la plus complète : ordre d'arrivée des cotes, ou la plus longue combinaison « ordre » des rapports
      const oa = Object.keys(co).map((n) => [+n, +(co[n] || [])[2] || 0]).filter((v) => v[1] > 0).sort((a, b) => a[1] - b[1]).map((v) => v[0]);
      const cb = rap.filter((p) => /ordre$/i.test(p.nom || '') && Array.isArray(p.comb)).map((p) => p.comb).sort((x, y) => y.length - x.length)[0] || [];
      arr = cb.length > oa.length ? cb : oa;
      R = rapportsUtiles(rap);
    } else if (x.arr && x.arr.length) { arr = x.arr; R = rapportsUtiles(x.rap || []);
    } else if (TJ.has(k)) { try { arr = JSON.parse(TJ.get(k).arrivee || '[]'); } catch (er) { arr = []; } }
    const tc = { j: x.jour, h: x.hippo, c: x.c, d: disc, a: arr.slice(0, 5), t: {} };
    const res = {}, nb = (() => { try { return Object.keys(JSON.parse((e && e.cotes) || '{}')).length; } catch (er) { return 0; } })();
    if (arr.length >= 3) for (const [t] of TRIS) {
      const L = tris[t] || []; if (!L.length) continue;
      const r = resultatTri(L, arr, R), plus = resultatsPlus(L, arr, rapsE, nb); res[t] = Object.assign({}, r, plus);
      if (e) {
        const o = {};
        if (r.en4) o.q = 1; if (r.en5) o.f = 1; if ((r.en4 || r.en5) && r.rap) o.r = r.rap;
        if (plus.multi && plus.multi.ok) o.m = plus.multi.gain === null ? -1 : plus.multi.gain;
        if (plus.simple && plus.simple.g) o.g = 1; if (plus.simple && plus.simple.p) o.p = 1;
        if (plus.simple && (plus.simple.g || plus.simple.p)) o.s = plus.simple.gain === null ? -1 : plus.simple.gain;
        if (plus.cpl && plus.cpl[5]) for (const n of [3, 4, 5]) { const q = plus.cpl[n]; if (q.gok) o['g' + n] = q.g === null ? -1 : q.g; if (q.pn) o['p' + n] = q.p === null ? -1 : q.p; }
        if (Object.keys(o).length) tc.t[t] = o;
      }
      for (const g of ['tous', disc].filter((v) => GROUPES.includes(v))) {
        const B = bilans[g][t];
        if (!e) { B.attente++; continue; }   // rapports officiels pas encore relevés : pas compté
        B.courses++; B.mise4 += 4; B.mise5 += 10;
        if (r.en4) { B.en4++; B.gain4 += r.rap || 0; } if (r.en5) { B.en5++; B.gain5 += (r.rap || 0); }
        if (plus.multi) { B.miseM += 3; if (plus.multi.ok) { B.multi++; if (plus.multi.gain === null) B.attM++; else B.gainM += plus.multi.gain; } }
        if (plus.cpl && plus.cpl[5]) {
          B.cplC++;
          for (const n of [3, 4, 5]) { const q = plus.cpl[n];
            if (q.gok) { B['cg' + n]++; if (q.g === null) B['acg' + n]++; else B['gcg' + n] += q.g; }
            if (q.pn) { B['cp' + n]++; B['pp' + n] += q.pn; if (q.p === null) B['acp' + n]++; else B['gcp' + n] += q.p; } }
        }
        if (plus.simple) { B.sc++; B.miseS += 2; if (plus.simple.g) B.sg++; if (plus.simple.p) B.sp++; if (plus.simple.gain === null) B.attS++; else B.gainS += plus.simple.gain; }
      }
    }
    if (e && arr.length >= 3) touches.push(tc);
    courses.push({ jour: x.jour, hippo: x.hippo, r: x.r, c: x.c, disc, tris, arr: arr.slice(0, 5), res, rapports: !!e });
  }
  for (const g of GROUPES) for (const t of Object.keys(bilans[g])) { const B = bilans[g][t]; for (const f of ['gain4', 'gain5', 'gainM', 'gainS', 'gcg3', 'gcp3', 'gcg4', 'gcp4', 'gcg5', 'gcp5']) B[f] = Math.round(B[f] * 100) / 100; }
  return json({ type, tris: TRIS, bilan, bilans, touches, courses: courses.slice(0, type === 'cpc' ? 60 : 60), reste });
}
