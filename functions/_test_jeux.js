// Banc d'essai « jeux conseillés » (12/12/2026, demande de Bruno) — visible seulement par l'administrateur, rien n'est joué.
// Pour chaque course du course par course publié : un jeu conseillé (ou « Passer ») calculé AVANT le départ avec les cotes
// du moment, puis FIGÉ au départ (le conseil n'est plus jamais retouché). Après l'arrivée : mise, gain et net avec les vrais
// rapports du PMU, à 1 € la combinaison. Un conseil qui n'a pas pu être calculé avant le départ est marqué « tardif » et
// n'entre pas dans les bilans (honnêteté du test).
// Règles de départ (étude du 12/12/2026 sur les courses du 01/11 au 11/12) :
//  - chevaux marqués = tes notes ★ + tes coups de cœur ❤ (fichier et Administration), seulement s'ils sont cotés 15/1 ou moins ;
//  - Simple gagnant + placé (1 € + 1 €) sur chaque cheval marqué coté entre 6/1 et 15/1 ;
//  - Trio (10 combinaisons) : les 4 premiers de la synthèse + le cheval marqué le mieux coté, s'il n'y est pas déjà ;
//  - 2 sur 4 (6 combinaisons) : les 3 premiers de la synthèse + ce cheval (s'il est dans les 3 : les 4 premiers) ;
//  - Passer : aucun cheval marqué coté 15/1 ou moins.
//  - 12/12/2026 (soir) : ⚡ alertes N-TURF (orphelin seul / cité 4e par les 2 journaux) : 1 € gagnant + 1 € placé sur chaque ⚡,
//    quelle que soit sa cote, en jeu à part (« Éclair ⚡ gagnant + placé ») pour mesurer ce qu'elles valent.
import { BASE, norm, cache, get, trouverReunion, detailReunion } from './_pmu.js';
import { cpcAvecCoeurs } from './_coeurs.js';

const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const frDate = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
export const DEBUT_TEST = '2026-12-12';

let _pret = false;
export async function prepTest(db) {
  if (_pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS tj_courses (jour TEXT NOT NULL, hippo TEXT NOT NULL, c INTEGER NOT NULL, r INTEGER, heure INTEGER,
    syn TEXT, marques TEXT, cotes TEXT, conseil TEXT, maj INTEGER, fige INTEGER NOT NULL DEFAULT 0, tardif INTEGER NOT NULL DEFAULT 0,
    arrivee TEXT, res TEXT, etat TEXT NOT NULL DEFAULT 'attente', PRIMARY KEY (jour, hippo, c))`).run();
  _pret = true;
}

async function cpcDu(db, jour) {
  const auj = jourParis(0);
  let d = await cpcAvecCoeurs(db, 'cpc-' + jour, 'coeurs-' + jour);
  if (d && Array.isArray(d.reunions)) {
    if (jour === auj) { const x = await cpcAvecCoeurs(db, 'cpc', 'coeurs'); if (x && x.date === frDate(jour) && Array.isArray(x.reunions)) d = x; }
    return d;
  }
  const c = await cpcAvecCoeurs(db, 'cpc', 'coeurs');
  return c && c.date === frDate(jour) && Array.isArray(c.reunions) ? c : null;
}

// Le conseil d'une course, d'après la synthèse, les chevaux marqués et les cotes du moment
export function conseiller(syn, marques, cotes, paris, alertes = []) {
  const part = (n) => cotes[n] !== undefined; // partant (non-partants absents)
  const S = syn.filter(part), Mq = [...new Set(marques)].filter(part);
  const valides = Mq.filter((n) => cotes[n] && cotes[n] <= 15).sort((a, b) => cotes[a] - cotes[b]);
  const eclairs = [...new Set(alertes)].filter(part);
  const jeuxE = eclairs.map((n) => ({ jeu: 'Éclair ⚡ gagnant + placé', chevaux: [n], mise: 2 }));
  if (!valides.length) return jeuxE.length ? { passer: false, eclairs, jeux: jeuxE } : { passer: true, eclairs, raison: Mq.length ? 'Tes chevaux marqués sont cotés au-dessus de 15/1' : 'Aucun cheval marqué', jeux: [] };
  const jeux = [];
  for (const n of valides) if (cotes[n] >= 6) jeux.push({ jeu: 'Simple gagnant + placé', chevaux: [n], mise: 2 });
  const M = valides[0];
  if (paris.has('TRIO') && S.length >= 4 && !S.slice(0, 4).includes(M)) jeux.push({ jeu: 'Trio', chevaux: S.slice(0, 4).concat(M), mise: 10 });
  if (paris.has('DEUX_SUR_QUATRE') && S.length >= 3) {
    const ch = S.slice(0, 3).includes(M) ? S.slice(0, 4) : S.slice(0, 3).concat(M);
    if (ch.length === 4) jeux.push({ jeu: '2 sur 4', chevaux: ch, mise: 6 });
  }
  jeux.push(...jeuxE);
  if (!jeux.length) return { passer: true, eclairs, raison: 'Ton cheval marqué est sous 6/1 et déjà dans la synthèse', jeux: [] };
  return { passer: false, eclairs, jeux };
}

// Résultat d'un conseil, avec les rapports lus par lireRapports (euros pour 1 €). null = rapports pas encore complets.
export function resultat(conseil, arrivee, raps) {
  if (!conseil || conseil.passer) return { jeux: [], mise: 0, gain: 0 };
  const out = []; let manque = false;
  const top4 = arrivee.slice(0, 4);
  for (const j of conseil.jeux) {
    let g = 0;
    if (j.jeu === 'Simple gagnant + placé' || j.jeu === 'Éclair ⚡ gagnant + placé') {
      const n = j.chevaux[0];
      const G = raps.find((r) => r.nom === 'Gagnant' && (r.comb || []).includes(n)); if (G) g += G.euros;
      const P = raps.find((r) => r.nom === 'Placé ' + n); if (P) g += P.euros;
      if (arrivee.slice(0, 3).includes(n) && !G && !P) manque = true;
    } else if (j.jeu === 'Trio') {
      const T = raps.filter((r) => r.nom === 'Trio' && (r.comb || []).length === 3 && r.comb.every((n) => j.chevaux.includes(n)));
      T.forEach((r) => { g += r.euros; });
      if (!T.length && arrivee.slice(0, 3).every((n) => j.chevaux.includes(n))) manque = true;
    } else if (j.jeu === '2 sur 4') {
      const D = raps.find((r) => r.nom === '2 sur 4');
      const paires = [];
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) if (top4.includes(j.chevaux[a]) && top4.includes(j.chevaux[b])) paires.push(1);
      if (paires.length) { if (D) g += D.euros * paires.length; else manque = true; }
    }
    out.push({ jeu: j.jeu, chevaux: j.chevaux, mise: j.mise, gain: Math.round(g * 100) / 100 });
  }
  if (manque) return null; // une combinaison gagnante sans rapport n'est jamais comptée perdante : on attend
  return { jeux: out, mise: out.reduce((s, x) => s + x.mise, 0), gain: Math.round(out.reduce((s, x) => s + x.gain, 0) * 100) / 100 };
}

// Avance le test d'un jour : conseils avant départ (cotes rafraîchies dans les 45 minutes qui précèdent), figés au départ,
// résultats après l'arrivée. force : appel depuis la page d'administration (sinon au plus toutes les 2 minutes).
export async function avancerTest(db, jour = jourParis(0), force = false) {
  await prepTest(db);
  const now = Date.now();
  if (!force) {
    const t = await db.prepare("SELECT expire FROM pmu_cache WHERE cle = 'tj-maj'").first();
    if (t && t.expire > now) return;
    await db.prepare("INSERT INTO pmu_cache (cle, data, expire) VALUES ('tj-maj', '1', ?) ON CONFLICT(cle) DO UPDATE SET expire = excluded.expire").bind(now + 2 * 60000).run();
  }
  if (jour < DEBUT_TEST) return;
  const cpc = await cpcDu(db, jour); if (!cpc) return;
  const d = pmuDate(jour);
  const prog = await cache(db, 'prog-' + d, jour < jourParis(0) ? 86400 : 300, () => get(`${BASE}/${d}`));
  const reunions = (prog && prog.programme && prog.programme.reunions) || [];
  const ex = new Map((((await db.prepare('SELECT hippo, c, fige, maj, etat FROM tj_courses WHERE jour = ?').bind(jour).all()).results) || []).map((x) => [x.hippo + '|' + x.c, x]));
  const q = [];
  // en tâche de fond : une seule réunion par passage, à tour de rôle (quota d'appels Cloudflare) ; depuis la page : toutes
  // 18/12/2026 : un passage sur deux, la réunion dont la prochaine course part le plus tôt (dans les 45 minutes) passe en
  // premier, pour que cotes et alertes soient à jour au moins 15 minutes avant le départ ; l'autre passage, à tour de rôle (résultats)
  const tour = Math.floor(now / 120000);
  const prochaine = (re) => { const pr = trouverReunion(reunions, norm(re.brut || re.hippodrome), re.nom); const h = ((pr && pr.courses) || []).map((x) => x.heureDepart || 0).filter((h) => h > now); return h.length ? Math.min(...h) : Infinity; };
  let urgente = null;
  if (!force && tour % 2 === 0) { const L = cpc.reunions.map((re) => [re, prochaine(re)]).filter((x) => x[1] - now < 45 * 60000).sort((a, b) => a[1] - b[1]); urgente = L.length ? L[0][0] : null; }
  const R = force ? cpc.reunions : [urgente || cpc.reunions[tour % Math.max(1, cpc.reunions.length)]].filter(Boolean);
  for (const re of R) {
    const pr = trouverReunion(reunions, norm(re.brut || re.hippodrome), re.nom); if (!pr) continue;
    // réunion entièrement réglée : rien à relire
    const nums = (re.courses || []).map((c) => parseInt(String(c.course).replace(/\D/g, ''), 10));
    if (nums.length && nums.every((n) => { const x = ex.get(re.hippodrome + '|' + n); return x && x.etat === 'fait'; })) continue;
    let det;
    try { det = await detailReunion(db, d, pr); } catch (e) { continue; }
    for (const c of re.courses || []) {
      const num = parseInt(String(c.course).replace(/\D/g, ''), 10);
      const dc = det.find((x) => x.num === num); if (!dc) continue;
      const pc = (pr.courses || []).find((x) => x.numOrdre === num) || {};
      const paris = new Set((pc.paris || []).map((p) => String(p.codePari || '').replace(/^E_/, '')));
      const old = ex.get(re.hippodrome + '|' + num);
      if (old && old.etat === 'fait') continue;
      const heure = dc.heure || pc.heureDepart || null;
      const syn = (c.synthese || []).map(Number).filter(Boolean);
      const marques = [...(c.notes || []), ...(c.choix || [])].map(Number).filter(Boolean);
      const alertes = (c.alerte || []).map((x) => Number(x && x.n)).filter(Boolean);
      const parti = heure && now >= heure;
      if (!parti && !dc.arrivee.length) {
        // avant le départ : conseil recalculé (cotes fraîches dans les 45 dernières minutes, au plus toutes les 5 minutes)
        let partants = dc.partants;
        if (heure && heure - now < 45 * 60000 && (!old || !old.maj || now - old.maj > 5 * 60000)) {
          try { const P = await get(`${BASE}/${d}/R${pr.numOfficiel}/C${num}/participants`); if (P && P.participants) partants = P.participants.map((p) => ({ n: p.numPmu, np: p.statut === 'NON_PARTANT', cote: (p.dernierRapportDirect && p.dernierRapportDirect.rapport) || (p.dernierRapportReference && p.dernierRapportReference.rapport) || null })); } catch (e) { /* cotes du cache */ }
        }
        const cotes = {}; partants.forEach((p) => { if (!p.np) cotes[p.n] = p.cote || null; });
        const cs = conseiller(syn, marques, cotes, paris, alertes);
        q.push(db.prepare(`INSERT INTO tj_courses (jour, hippo, c, r, heure, syn, marques, cotes, conseil, maj, fige, tardif, etat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'attente')
          ON CONFLICT(jour, hippo, c) DO UPDATE SET r = excluded.r, heure = excluded.heure, syn = excluded.syn, marques = excluded.marques, cotes = excluded.cotes, conseil = excluded.conseil, maj = excluded.maj
          WHERE tj_courses.fige = 0`)
          .bind(jour, re.hippodrome, num, pr.numOfficiel, heure, JSON.stringify(syn), JSON.stringify(marques), JSON.stringify(cotes), JSON.stringify(cs), now));
        continue;
      }
      // parti : on fige. Pas de conseil enregistré avant le départ → calculé maintenant mais « tardif » (hors bilan)
      if (!old) {
        const cotes = {}; dc.partants.forEach((p) => { if (!p.np) cotes[p.n] = p.cote || null; });
        const cs = conseiller(syn, marques, cotes, paris, alertes);
        q.push(db.prepare(`INSERT OR IGNORE INTO tj_courses (jour, hippo, c, r, heure, syn, marques, cotes, conseil, maj, fige, tardif, etat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'attente')`)
          .bind(jour, re.hippodrome, num, pr.numOfficiel, heure, JSON.stringify(syn), JSON.stringify(marques), JSON.stringify(cotes), JSON.stringify(cs), now));
      } else if (!old.fige) q.push(db.prepare('UPDATE tj_courses SET fige = 1 WHERE jour = ? AND hippo = ? AND c = ?').bind(jour, re.hippodrome, num));
      // arrivée et rapports définitifs : résultat
      if (dc.arrivee.length && dc.definitive) {
        const row = old ? await db.prepare('SELECT conseil FROM tj_courses WHERE jour = ? AND hippo = ? AND c = ?').bind(jour, re.hippodrome, num).first() : null;
        let cs = null; try { cs = JSON.parse((row && row.conseil) || 'null'); } catch (e) { cs = null; }
        if (!cs) continue; // conseil tardif tout juste inséré : résultat au prochain passage
        const r = resultat(cs, dc.arrivee, dc.rapports || []);
        if (r) q.push(db.prepare("UPDATE tj_courses SET arrivee = ?, res = ?, etat = 'fait', fige = 1 WHERE jour = ? AND hippo = ? AND c = ?").bind(JSON.stringify(dc.arrivee.slice(0, 4)), JSON.stringify(r), jour, re.hippodrome, num));
      }
    }
  }
  for (let i = 0; i < q.length; i += 40) await db.batch(q.slice(i, i + 40));
}

// Lecture pour la page : les courses du jour et les bilans par jeu (jour, cumul depuis le début du test)
export async function lireTest(db, jour) {
  await prepTest(db);
  const L = ((await db.prepare('SELECT * FROM tj_courses WHERE jour = ? ORDER BY hippo, c').bind(jour).all()).results || []).map((x) => ({
    hippo: x.hippo, c: x.c, r: x.r, heure: x.heure, fige: !!x.fige, tardif: !!x.tardif, etat: x.etat, maj: x.maj,
    syn: JSON.parse(x.syn || '[]'), marques: JSON.parse(x.marques || '[]'), cotes: JSON.parse(x.cotes || '{}'),
    conseil: JSON.parse(x.conseil || 'null'), arrivee: JSON.parse(x.arrivee || '[]'), res: JSON.parse(x.res || 'null'),
  }));
  const T = (await db.prepare("SELECT jour, res FROM tj_courses WHERE etat = 'fait' AND tardif = 0").all()).results || [];
  const bil = (rows) => {
    const o = {};
    for (const x of rows) { const r = JSON.parse(x.res || 'null'); if (!r) continue; for (const j of r.jeux || []) { const b = o[j.jeu] = o[j.jeu] || { joues: 0, touches: 0, mise: 0, gain: 0 }; b.joues++; if (j.gain > 0) b.touches++; b.mise += j.mise; b.gain += j.gain; } }
    Object.values(o).forEach((b) => { b.gain = Math.round(b.gain * 100) / 100; b.net = Math.round((b.gain - b.mise) * 100) / 100; });
    return o;
  };
  const passees = (rows) => rows.filter((x) => { const r = JSON.parse(x.res || 'null'); return r && !(r.jeux || []).length; }).length;
  const J = T.filter((x) => x.jour === jour);
  return { jour, debut: DEBUT_TEST, courses: L, bilanJour: bil(J), passeesJour: passees(J), bilanTout: bil(T), passeesTout: passees(T), jours: [...new Set(T.map((x) => x.jour))].length };
}
