import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { cache, preparer } from '../../_pmu.js';

// Stats Quinté+ pour les membres (13/12/2026) : des RÉSULTATS seulement, jamais la recette.
// - TCR, ALGO et PERSO rang par rang : part des courses où le cheval de ce rang finit 1er, dans les 3, dans les 5
// - bilan « à mise égale » du 1er de chaque liste (1 € gagnant + 1 € placé), donné en rendement (%), jamais en euros
// - la page Score du fichier (dernière publiée)
// Arrivées et rapports : officiels PMU (table etude_cotes), pas ceux recopiés à la main.
const DEPUIS = { TCR: '2026-03-21', PERSO: '2026-03-21', ALGO: '2026-07-19' };
const RANGS = { TCR: 12, ALGO: 8, PERSO: 8 };

export async function calculer(db) {
  // arrivées et rapports officiels du Quinté+ de chaque jour
  const R = (await db.prepare("SELECT jour, cotes, rap FROM etude_cotes WHERE v = 2 AND rap LIKE '%Quinté+%'").all()).results || [];
  const pmu = {};
  for (const x of R) {
    let rap = [], co = {};
    try { rap = JSON.parse(x.rap || '[]'); co = JSON.parse(x.cotes || '{}'); } catch { continue; }
    if (!rap.some((p) => /^Quinté\+ (ordre|désordre)/.test(p.nom || ''))) continue;
    let arr = (rap.find((p) => p.nom === 'Quinté+ ordre' && Array.isArray(p.comb)) || {}).comb;
    if (!arr || arr.length < 5) arr = Object.keys(co).map((n) => [+n, +(co[n] || [])[2] || 0]).filter((v) => v[1] > 0).sort((a, b) => a[1] - b[1]).map((v) => v[0]).slice(0, 5);
    if (arr.length < 3) continue;
    const g = rap.find((p) => p.nom === 'Gagnant'), pl = {};
    rap.forEach((p) => { const m = /^Placé (\d+)$/.exec(p.nom || ''); if (m) pl[+m[1]] = +p.euros || 0; });
    pmu[x.jour] = { arr, sg: g ? +g.euros || 0 : 0, sp: pl };
  }
  // les listes publiées (fichier du jour ou Archive du fichier)
  const C = (await db.prepare("SELECT cle, data FROM contenu WHERE cle LIKE 'quinte-____-__-__'").all()).results || [];
  const L = { TCR: [], ALGO: [], PERSO: [] };
  let score = null, scoreJour = '', scoreCourses = null;
  for (const c of C) {
    let q; try { q = JSON.parse(c.data); } catch { continue; }
    const jour = c.cle.slice(7); // les 5 jours décalés de l'Archive ont été remis à leur vraie date le 13/12/2026
    if (q.score && jour > scoreJour) { score = q.score; scoreJour = jour; scoreCourses = q.scoreCourses || null; }
    const P = pmu[jour]; if (!P) continue;
    const ap = q.approches || {};
    const listes = { TCR: ap.TCR && ap.TCR.selection, ALGO: ap.ALGO && ap.ALGO.selection, PERSO: q.perso };
    for (const k of Object.keys(L)) {
      const s = (listes[k] || []).map(Number).filter((n) => n > 0);
      if (s.length >= 3 && jour >= DEPUIS[k]) L[k].push({ jour, s: s.slice(0, RANGS[k]), tout: s, P });
    }
  }
  const pc = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const out = { depuis: DEPUIS, listes: {}, score, scoreJour, scoreCourses };
  for (const k of Object.keys(L)) {
    const rangs = [];
    for (let i = 0; i < RANGS[k]; i++) {
      let n = 0, g1 = 0, t3 = 0, t5 = 0;
      for (const x of L[k]) {
        const h = x.s[i]; if (!h) continue;
        n++; const pos = x.P.arr.indexOf(h);
        if (pos === 0) g1++; if (pos >= 0 && pos < 3) t3++; if (pos >= 0 && pos < 5) t5++;
      }
      if (n) rangs.push({ rang: i + 1, gagnant: pc(g1, n), dans3: pc(t3, n), dans5: pc(t5, n) });
    }
    // 1er de la liste, à mise égale : 1 € gagnant + 1 € placé à chaque course
    let n = 0, rg = 0, rp = 0;
    for (const x of L[k]) { const h = x.s[0]; n++; if (x.P.arr[0] === h) rg += x.P.sg; rp += x.P.sp[h] || 0; }
    // résultat « à plat » : la liste entière (quel que soit son nombre de chevaux) contenait-elle les 3, 4, 5 premiers ?
    let t3 = 0, q4 = 0, q5 = 0, tailles = 0;
    for (const x of L[k]) { const A = x.P.arr, S = x.tout; tailles += S.length;
      if (A.slice(0, 3).every((h) => S.includes(h))) t3++;
      if (A.length >= 4 && A.slice(0, 4).every((h) => S.includes(h))) q4++;
      if (A.length >= 5 && A.slice(0, 5).every((h) => S.includes(h))) q5++; }
    const aplat = { tierce: t3, quarte: q4, quinte: q5, taille: L[k].length ? Math.round((tailles / L[k].length) * 10) / 10 : 0 };
    out.listes[k] = { courses: L[k].length, rangs, aplat, premier: { gagnant: pc(rg, n), place: pc(rp, n), ensemble: pc(rg + rp, 2 * n) } };
  }
  return out;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Réservé aux membres.' }, 401);
  // recalculé au plus toutes les 3 heures (une seule lecture pour tous les membres)
  try { return json(await cache(db, 'stats-quinte-v4', 3 * 3600, () => calculer(db))); }
  catch (e) { return json({ erreur: 'Statistiques indisponibles pour le moment.' }, 502); }
}
