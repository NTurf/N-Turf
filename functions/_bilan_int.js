// BILAN DES SYNTHÈSES À L'ÉTRANGER (05/12/2026, demande de Bruno : « exactement le même schéma que pour la France »)
// Pour chaque course étrangère qui a une synthèse (N-TURF par les chiffres, et/ou celle des membres de La Balançoire
// à l'étranger), on enregistre UNE fois après l'arrivée : les deux synthèses figées, l'arrivée officielle, les rapports
// simple gagnant et simple placé, les cotes définitives et les non-partants (table ai_bilan). Les bilans se lisent
// ensuite dans la table, sans rien relire chez ATG ou au PMU :
//   - ce que la synthèse a donné (gagnant dans les 3 premiers / dans les 8, couplé, trio, 4 premiers ; rang du gagnant) ;
//   - à masse égale : 1 € gagnant et 1 € placé sur chacun des 3 premiers ;
//   - répartition simple gagnant : 20 € répartis sur les 3 premiers (même calcul que la France, _repart_calc.js).
// Rapports d'ATG (pour 1 couronne) et du PMU (pour 1 €) : multiplicateurs appliqués tels quels à des euros fictifs.
// Règle n° 3 : un gagnant sans rapport n'est jamais compté perdant (la course reste « en attente »).
import { cache, get, BASE, lireRapports } from './_pmu.js';
import { prepInt, estRidPmu, PAYS } from './_annuaire_int.js';
import { prepJeuInt } from './_jeu_int.js';
import NTREP from './_repart_calc.js';

export const DEBUT_INT = '2026-12-05';
const ATG = 'https://www.atg.se/services/racinginfo/v1/api';
const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const r2 = (x) => Math.round(x * 100) / 100;
const J = (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } };

let _pret = false;
export async function prepBilanInt(db) {
  if (_pret) return;
  await prepInt(db); await prepJeuInt(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ai_bilan (rid TEXT PRIMARY KEY, pays TEXT NOT NULL, jour TEXT NOT NULL, hippo TEXT, num INTEGER,
      sel TEXT, selm TEXT, joueurs INTEGER, arr TEXT, sg TEXT, sp TEXT, cotes TEXT, np TEXT, etat TEXT NOT NULL, essais INTEGER NOT NULL DEFAULT 0, essai INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ai_bilan_pays ON ai_bilan (pays, jour)'),
  ]);
  _pret = true;
}

// ---------- Synthèse des membres à l'étranger (même règle que la France, _jeu.js) ----------
// Un joueur = une voix par cheval, quel que soit le montant ; à égalité, le nombre de joueurs qui l'ont joué en simple
// (l'équivalent d'une base), puis le numéro. Les 8 premiers.
export async function syntheseMembresInt(db, rids) {
  await prepJeuInt(db);
  const out = {};
  if (!rids.length) return out;
  const rows = [];
  for (let i = 0; i < rids.length; i += 80) {
    const lot = rids.slice(i, i + 80);
    rows.push(...((await db.prepare(`SELECT user_id, rid, t, jeu FROM bi_paris WHERE statut != 'annule' AND rid IN (${lot.map(() => '?').join(',')})`).bind(...lot).all()).results || []));
  }
  const C = new Map();
  for (const x of rows) {
    const j = J(x.jeu, {});
    let c = C.get(x.rid); if (!c) { c = { joueurs: new Set(), ch: new Map() }; C.set(x.rid, c); }
    c.joueurs.add(x.user_id);
    for (const n of new Set(j.chevaux || [])) {
      let h = c.ch.get(n); if (!h) { h = { voix: new Set(), bases: new Set() }; c.ch.set(n, h); }
      h.voix.add(x.user_id); if (x.t === 'SG' || x.t === 'SP') h.bases.add(x.user_id);
    }
  }
  for (const [rid, c] of C) {
    out[rid] = { joueurs: c.joueurs.size, sel: [...c.ch].map(([n, h]) => ({ n: +n, v: h.voix.size, b: h.bases.size }))
      .sort((a, b) => b.v - a.v || b.b - a.b || a.n - b.n).slice(0, 8).map((x) => x.n) };
    // le détail (voix par cheval) pour la page Course par course, comme en France
    out[rid].top = [...c.ch].map(([n, h]) => ({ n: +n, voix: h.voix.size, b: h.bases.size })).sort((a, b) => b.voix - a.voix || b.b - a.b || a.n - b.n).slice(0, 8);
  }
  return out;
}

// ---------- Résultats d'une course (rapports, cotes définitives, non-partants) ----------
async function resultatsAtg(db, rid) {
  const g = await cache(db, 'atg-vpf-' + rid, 600, () => get(`${ATG}/games/vp_${rid}`));
  const r = g && Array.isArray(g.races) ? g.races[0] : null;
  if (!r) return null;
  const P = r.pools || {}, sg = {}, sp = {}, cotes = {}, np = [], place = {};
  for (const s of r.starts || []) {
    if (s.scratched) np.push(s.number);
    const o = s.pools && s.pools.vinnare && s.pools.vinnare.odds; if (o > 0) cotes[s.number] = o / 100;
    if (s.result && s.result.place > 0) place[s.number] = s.result.place;
  }
  const W = P.vinnare && P.vinnare.result && P.vinnare.result.winners;
  for (const w of W || []) if (w.odds > 0) sg[w.number] = w.odds / 100;
  const PW = P.plats && P.plats.result && P.plats.result.winners;
  for (const w of [].concat((PW && PW.first) || [], (PW && PW.second) || [], (PW && PW.third) || [])) if (w.odds > 0) sp[w.number] = w.odds / 100;
  const arr = Object.keys(place).map(Number).sort((a, b) => place[a] - place[b] || a - b);
  return { sg, sp, cotes, np, arr, annulee: /cancel/i.test(r.status || '') };
}
async function resultatsPmu(db, rid) {
  const [jour, t, cs] = String(rid).split('_'), d = pmuDate(jour), R = +t - 900;
  const parts = await cache(db, `bparts-${d}-R${R}C${cs}`, 600, () => get(`${BASE}/${d}/R${R}/C${cs}/participants`));
  const raps = lireRapports(await cache(db, `brap-${d}-R${R}C${cs}`, 600, () => get(`${BASE}/${d}/R${R}/C${cs}/rapports-definitifs`)));
  const sg = {}, sp = {}, cotes = {}, np = [], place = {};
  for (const p of (parts && parts.participants) || []) {
    if (p.statut === 'NON_PARTANT') np.push(p.numPmu);
    const c = (p.dernierRapportDirect && +p.dernierRapportDirect.rapport) || (p.dernierRapportReference && +p.dernierRapportReference.rapport);
    if (c > 0) cotes[p.numPmu] = c;
    if (+p.ordreArrivee > 0) place[p.numPmu] = +p.ordreArrivee;
  }
  for (const x of raps) {
    if (x.nom === 'Gagnant') { if (x.comb && x.comb.length === 1) sg[x.comb[0]] = x.euros; }
    const m = /^Placé (\d+)$/.exec(x.nom); if (m) sp[+m[1]] = x.euros;
  }
  const arr = Object.keys(place).map(Number).sort((a, b) => place[a] - place[b] || a - b);
  // gagnant sans combinaison (pas de dead-heat) : le rapport « Gagnant » est celui du 1er
  if (!Object.keys(sg).length && arr.length) { const g = raps.find((x) => x.nom === 'Gagnant'); if (g) sg[arr[0]] = g.euros; }
  return { sg, sp, cotes, np, arr, annulee: false };
}

// ---------- Avance le bilan : quelques courses arrivées à chaque appel ----------
export async function avancerBilanInt(db, max = 2) {
  await prepBilanInt(db);
  const now = Date.now();
  // les courses étrangères arrivées qui ont une synthèse N-TURF ou au moins un pari de membre, pas encore enregistrées
  const L = (await db.prepare(`SELECT c.rid, c.pays, c.jour, c.hippo, c.num, b.essais FROM ai_courses c LEFT JOIN ai_bilan b ON b.rid = c.rid
    WHERE c.etat = 2 AND c.jour >= ? AND (b.rid IS NULL OR (b.etat = 'attente' AND (b.essai IS NULL OR b.essai < ?)))
    AND (EXISTS (SELECT 1 FROM ai_synth s WHERE s.rid = c.rid) OR EXISTS (SELECT 1 FROM bi_paris p WHERE p.rid = c.rid AND p.statut != 'annule'))
    ORDER BY c.jour DESC, c.heure DESC LIMIT ?`).bind(DEBUT_INT, now - 10 * 60000, max).all()).results || [];
  if (!L.length) return 0;
  const M = await syntheseMembresInt(db, L.map((x) => x.rid));
  for (const x of L) {
    let res = null;
    try { res = estRidPmu(x.rid) ? await resultatsPmu(db, x.rid) : await resultatsAtg(db, x.rid); } catch (e) { res = null; }
    const s = await db.prepare('SELECT sel FROM ai_synth WHERE rid = ?').bind(x.rid).first();
    const sel = s ? J(s.sel, []) : [], m = M[x.rid] || { joueurs: 0, sel: [] };
    const essais = (x.essais || 0) + 1;
    // fini : arrivée et rapport du gagnant connus ; course annulée ; ou jour passé après 6 essais (on n'insiste pas indéfiniment)
    const complet = res && res.arr.length && Object.keys(res.sg).length;
    const etat = complet ? 'fini' : res && res.annulee ? 'annulee' : (x.jour < jourParis(0) && essais >= 6) ? 'sansrapport' : 'attente';
    await db.prepare(`INSERT INTO ai_bilan (rid, pays, jour, hippo, num, sel, selm, joueurs, arr, sg, sp, cotes, np, etat, essais, essai)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(rid) DO UPDATE SET sel = excluded.sel, selm = excluded.selm, joueurs = excluded.joueurs,
      arr = excluded.arr, sg = excluded.sg, sp = excluded.sp, cotes = excluded.cotes, np = excluded.np, etat = excluded.etat, essais = excluded.essais, essai = excluded.essai`)
      .bind(x.rid, x.pays, x.jour, x.hippo || '', x.num || 0, JSON.stringify(sel), JSON.stringify(m.sel), m.joueurs,
        JSON.stringify(res ? res.arr.slice(0, 5) : []), JSON.stringify(res ? res.sg : {}), JSON.stringify(res ? res.sp : {}),
        JSON.stringify(res ? res.cotes : {}), JSON.stringify(res ? res.np : []), etat, essais, now).run();
  }
  return L.length;
}

// ---------- Lecture : les courses d'un pays pour une synthèse (nturf ou membres) ----------
function totaux(L) {
  const t = { courses: L.length, jouees: 0, nonjouables: 0, gagnantes: 0, mise: 0, retour: 0, net: 0 };
  for (const x of L) {
    if (x.etat === 'joue') { t.jouees++; t.mise += x.mise; t.retour += x.retour; if (x.retour > 0) t.gagnantes++; }
    else t.nonjouables++;
  }
  t.mise = r2(t.mise); t.retour = r2(t.retour); t.net = r2(t.retour - t.mise);
  return t;
}
export async function bilanInt(db, pays, src, disc) {
  await prepBilanInt(db);
  const col = src === 'membres' ? 'selm' : 'sel';
  // trot et galop séparés (05/12/2026, Bruno : « dans un autre onglet ») : la discipline vient des partants de la course
  const tout = (await db.prepare(`SELECT rid, jour, hippo, num, ${col} AS s, joueurs, arr, sg, sp, cotes, np, (SELECT disc FROM ai_partants p WHERE p.rid = ai_bilan.rid AND disc != '' LIMIT 1) AS disc
    FROM ai_bilan WHERE pays = ? AND etat = 'fini' ORDER BY jour, hippo, num`).bind(pays).all()).results || [];
  const discs = [...new Set(tout.map((x) => x.disc || 'Trot'))].sort().reverse(); // « Trot » puis « Galop »
  const rows = disc ? tout.filter((x) => (x.disc || 'Trot') === disc) : tout;
  const courses = [], rep = [];
  for (const x of rows) {
    const s = (src === 'membres' ? J(x.s, []) : J(x.s, []).slice(0, 4)), a = J(x.arr, []), sg = J(x.sg, {}), sp = J(x.sp, {}), cotes = J(x.cotes, {}), np = J(x.np, []);
    if (!s.length || !a.length) continue;
    // même format que les statistiques françaises : d = date, a = arrivée, s = synthèse, g = rapport gagnant, p = rapports placés (1er, 2e, 3e)
    courses.push({ d: x.jour.split('-').reverse().join('/'), jour: x.jour, hippo: x.hippo, num: x.num, joueurs: x.joueurs || 0, a, s,
      g: sg[a[0]] || null, p: a.slice(0, 3).map((n) => sp[n] || null) });
    // répartition 20 € sur les 3 premiers, cotes définitives (même calcul que la France)
    const partants = Object.keys(cotes).map((n) => ({ n: +n, cote: cotes[n], np: np.includes(+n) })).concat(np.filter((n) => cotes[n] === undefined).map((n) => ({ n, np: true })));
    const gagnants = Object.keys(sg).map(Number);
    const raps = gagnants.map((n) => ({ nom: 'Gagnant', euros: sg[n], comb: [n] }));
    const r = NTREP.calculer(s, partants, gagnants, raps);
    if (r.etat === 'sanscote' || r.etat === 'attente') continue;
    rep.push({ jour: x.jour, hippo: x.hippo, course: x.num, etat: r.etat, mise: r.mise || 0, retour: r.retour || 0, net: r.net || 0, chevaux: r.chevaux || [] });
  }
  const auj = jourParis(0), dt = new Date(auj + 'T12:00:00Z'), lundi = new Date(dt.getTime() - ((dt.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
  const parJour = {}; for (const x of rep) (parJour[x.jour] = parJour[x.jour] || []).push(x);
  return {
    pays, discs, disc: disc || null, nom: PAYS[pays] ? PAYS[pays].nom : pays, src: src === 'membres' ? 'membres' : 'nturf', debut: DEBUT_INT, mise: NTREP.MISE, courses,
    repart: { annee: auj.slice(0, 4), anneePrecedente: String(+auj.slice(0, 4) - 1), jour: totaux(rep.filter((x) => x.jour === auj)), semaine: totaux(rep.filter((x) => x.jour >= [lundi, auj.slice(0, 8) + '01', auj.slice(0, 4) + '-01-01'].sort().pop() && x.jour.slice(0, 7) === auj.slice(0, 7))), mois: totaux(rep.filter((x) => x.jour.slice(0, 7) === auj.slice(0, 7))), moisPrecedent: totaux(rep.filter((x) => x.jour.slice(0, 7) === new Date(Date.UTC(+auj.slice(0,4), +auj.slice(5,7)-2, 1)).toISOString().slice(0,7))),
      bilanAnnee: totaux(rep.filter((x) => x.jour.slice(0, 4) === auj.slice(0, 4))), bilanAnneePrecedente: totaux(rep.filter((x) => x.jour.slice(0, 4) === String(+auj.slice(0, 4) - 1))),
      tout: totaux(rep), jours: Object.keys(parJour).sort().reverse().map((j) => ({ jour: j, ...totaux(parJour[j]), courses: parJour[j] })) },
  };
}
