// Annuaire automatique de Turf Pro (04/12/2026) : entraîneurs, écuries de propriétaires, jockeys et drivers
// (professionnels et amateurs : un cavalier ou driver vu dans une course réservée aux amateurs est marqué « amateur »),
// créés à partir des partants officiels du PMU (courses françaises), sans attendre qu'ils nous contactent.
// - Entraîneurs : tous (métier exercé publiquement : licence, résultats officiels).
// - Écuries : seulement les noms d'écurie ou de société (Écurie…, Haras…, Stud…, SARL…). Un propriétaire qui court
//   sous son nom de personne n'a pas de fiche automatique : il peut la réclamer lui-même.
// - Éleveurs (04/12/2026) : tous, comme le PMU les publie (nom officiel lié aux chevaux nés chez eux), sans la civilité.
// - Rien d'inventé : nom, discipline, chevaux vus au départ, places officielles, casaque, liens entraîneur/écurie.
// - Un pro peut faire retirer sa fiche : l'administrateur la masque (colonne masque).
// Alimentation : quelques courses à chaque appel (aujourd'hui, demain, puis les résultats), et un rattrapage
// des jours passés lancé depuis l'administration.
import { BASE, cache, get } from './_pmu.js';
import { prepChevaux, fichePmuStmt, infosCourse, infosPartant, detailsCourse } from './_chevaux.js';

let _pret = false;
export async function prepAnnuaire(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS an_pros (id TEXT PRIMARY KEY, type TEXT NOT NULL, nom TEXT NOT NULL, disc TEXT,
      casaque TEXT, premier TEXT, dernier TEXT, partants INTEGER NOT NULL DEFAULT 0, victoires INTEGER NOT NULL DEFAULT 0,
      places INTEGER NOT NULL DEFAULT 0, masque INTEGER NOT NULL DEFAULT 0)`),
    db.prepare('CREATE INDEX IF NOT EXISTS an_pros_type ON an_pros (type, masque, victoires)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS an_partants (jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL, num INTEGER NOT NULL,
      hippo TEXT, prix TEXT, disc TEXT, cheval TEXT, entr TEXT, ecurie TEXT, place INTEGER, PRIMARY KEY (jour, reunion, course, num))`),
    db.prepare('CREATE INDEX IF NOT EXISTS an_part_entr ON an_partants (entr, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS an_part_ecu ON an_partants (ecurie, jour)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS an_courses (jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL,
      etat INTEGER NOT NULL DEFAULT 0, essai INTEGER, heure INTEGER, PRIMARY KEY (jour, reunion, course))`),
  ]);
  // jockeys et drivers (04/12/2026) : colonnes ajoutées ; à la première fois, les courses déjà lues sont relues
  let neuf = false;
  try { await db.prepare('ALTER TABLE an_partants ADD COLUMN monte TEXT').run(); neuf = true; } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE an_pros ADD COLUMN amateur INTEGER NOT NULL DEFAULT 0').run(); } catch (e) { /* déjà là */ }
  await db.prepare('CREATE INDEX IF NOT EXISTS an_part_monte ON an_partants (monte, jour)').run();
  // éleveurs (04/12/2026) : colonne ajoutée ; à la première fois, les courses déjà lues sont relues
  try { await db.prepare('ALTER TABLE an_partants ADD COLUMN elev TEXT').run(); neuf = true; } catch (e) { /* déjà là */ }
  await db.prepare('CREATE INDEX IF NOT EXISTS an_part_elev ON an_partants (elev, jour)').run();
  // les courses à lire se trouvent par l'index (sans relire toute la file à chaque visite)
  await db.prepare('CREATE INDEX IF NOT EXISTS an_courses_etat ON an_courses (etat, essai)').run();
  if (neuf) await db.prepare('UPDATE an_courses SET etat = 0, essai = NULL').run();
  // détail des courses (06/12/2026) : attelé/monté, distance, corde, piste, ferrure, recul, réduction kilométrique, temps.
  // Pas de relecture générale : les courses déjà lues (det = 0) sont complétées peu à peu par avancerDetails.
  for (const [c, t] of [['dist', 'INTEGER'], ['spec', 'TEXT'], ['corde', 'TEXT'], ['piste', 'TEXT'], ['fer', 'TEXT'], ['rk', 'INTEGER'], ['tps', 'INTEGER'], ['recul', 'INTEGER']]) {
    try { await db.prepare(`ALTER TABLE an_partants ADD COLUMN ${c} ${t}`).run(); } catch (e) { /* déjà là */ }
  }
  try { await db.prepare('ALTER TABLE an_courses ADD COLUMN det INTEGER NOT NULL DEFAULT 0').run(); } catch (e) { /* déjà là */ }
  await db.prepare('CREATE INDEX IF NOT EXISTS an_courses_det ON an_courses (det, etat, jour)').run();
  _pret = true;
}

const sansAccent = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
export const slug = (type, nom) => type.slice(0, 3) + '-' + sansAccent(nom).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Nom d'écurie ou de société (pas un particulier)
const SOCIETE = /\b(ecurie|ecuries|haras|stud|stable|stables|sarl|earl|scea|sas|sasu|gaec|eurl|snc|sci|gfa|elevage|elevages|team|racing|scuderia|stall|syndicat|association|club|societe|ste|ltd|gmbh|srl|llc|inc|partnership)\b/i;
export const estEcurie = (nom) => SOCIETE.test(sansAccent(nom));
// Nom d'éleveur sans la civilité (« M. », « Mme », « Mlle », « MM. »…) : la même personne a ainsi une seule fiche
export const sansCivilite = (s) => String(s || '').trim().replace(/^((m|mm|mme|mmes|mlle|mr|mrs|ms|dr)\.?\s+)+/i, '').trim();
const discDe = (d) => (/ATTELE|MONTE/.test(d || '') ? 'Trot' : /HAIE|STEEPLE|CROSS/.test(d || '') ? 'Obstacle' : /PLAT/.test(d || '') ? 'Plat' : '');
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });

// Les courses françaises d'un jour, mises en file (au plus toutes les 12 heures par jour et par instance)
const _enfile = {};
async function enfiler(db, iso, force) {
  if (!force && Date.now() - (_enfile[iso] || 0) < 12 * 3600000) return null; // le programme d'un jour : relu au plus toutes les 12 heures (Bruno, 04/12/2026)
  _enfile[iso] = Date.now();
  const prog = await cache(db, 'prog-' + pmuDate(iso), 600, () => get(`${BASE}/${pmuDate(iso)}`));
  const R = ((prog && prog.programme && prog.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
  const q = [];
  for (const r of R) for (const c of r.courses || []) q.push(db.prepare('INSERT OR IGNORE INTO an_courses (jour, reunion, course, heure) VALUES (?, ?, ?, ?)').bind(iso, r.numOfficiel, c.numOrdre, c.heureDepart || null));
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
  return { prog, nb: q.length };
}

// Une course : partants (étape 1), puis places officielles (étape 2)
async function traiter(db, x) {
  const d = pmuDate(x.jour);
  const prog = await cache(db, 'prog-' + d, 600, () => get(`${BASE}/${d}`));
  const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === x.reunion);
  const c = reu && (reu.courses || []).find((k) => k.numOrdre === x.course);
  if (!c) { await db.prepare('UPDATE an_courses SET etat = 2 WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course).run(); return; }
  const disc = discDe(c.discipline), hippo = (reu.hippodrome && (reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong)) || '';
  const G = Array.isArray(c.ordreArrivee) ? c.ordreArrivee.map((g) => (Array.isArray(g) ? g : [g]).map(Number)) : [];
  const place = {}; let rang = 1; for (const g of G) { for (const n of g) place[n] = rang; rang += g.length; }
  const couru = G.length > 0;
  const ic = infosCourse(c);
  const courseAmateur = /amateur|gentlem/i.test([c.libelle, c.conditions, c.categorieParticularite, c.libelleCourt].filter(Boolean).join(' '));
  const q = [];
  if (x.etat === 0) {
    await prepChevaux(db);
    const parts = await cache(db, `part-${d}-R${x.reunion}C${x.course}`, 600, () => get(`${BASE}/${d}/R${x.reunion}/C${x.course}/participants`));
    const L = ((parts && parts.participants) || []).filter((p) => p.statut !== 'NON_PARTANT');
    if (!L.length && !couru) {
      // pas de partants : jour passé = course annulée (on ne la relit plus) ; sinon on réessaiera dans 10 minutes
      await db.prepare('UPDATE an_courses SET etat = ?, essai = ? WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour < jourParis(0) ? 2 : x.etat, Date.now(), x.jour, x.reunion, x.course).run();
      return;
    }
    for (const p of L) {
      const entr = String(p.entraineur || '').trim(), prop = String(p.proprietaire || '').trim();
      const eid = entr ? slug('entraineur', entr) : null, cid = prop && estEcurie(prop) ? slug('ecurie', prop) : null;
      // jockey ou driver ; amateur s'il monte dans une course réservée aux amateurs (gentlemen, cavalières…)
      const dr = String(p.driver || p.jockey || '').trim(), amat = courseAmateur ? 1 : 0;
      const did = dr ? slug('jockey', dr) : null;
      const elv = sansCivilite(p.eleveur), lid = elv ? slug('eleveur', elv) : null;
      if (lid) q.push(db.prepare(`INSERT INTO an_pros (id, type, nom, disc, premier, dernier) VALUES (?, 'eleveur', ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET disc = CASE WHEN instr(COALESCE(an_pros.disc, ''), excluded.disc) > 0 THEN an_pros.disc ELSE trim(COALESCE(an_pros.disc, '') || ' ' || excluded.disc) END,
        premier = MIN(an_pros.premier, excluded.premier), dernier = MAX(an_pros.dernier, excluded.dernier)`).bind(lid, elv, disc, x.jour, x.jour));
      if (did) q.push(db.prepare(`INSERT INTO an_pros (id, type, nom, disc, premier, dernier, amateur) VALUES (?, 'jockey', ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET disc = CASE WHEN instr(COALESCE(an_pros.disc, ''), excluded.disc) > 0 THEN an_pros.disc ELSE trim(COALESCE(an_pros.disc, '') || ' ' || excluded.disc) END,
        premier = MIN(an_pros.premier, excluded.premier), dernier = MAX(an_pros.dernier, excluded.dernier), amateur = MAX(an_pros.amateur, excluded.amateur)`).bind(did, dr, disc, x.jour, x.jour, amat));
      if (eid) q.push(db.prepare(`INSERT INTO an_pros (id, type, nom, disc, premier, dernier) VALUES (?, 'entraineur', ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET disc = CASE WHEN instr(COALESCE(an_pros.disc, ''), excluded.disc) > 0 THEN an_pros.disc ELSE trim(COALESCE(an_pros.disc, '') || ' ' || excluded.disc) END,
        premier = MIN(an_pros.premier, excluded.premier), dernier = MAX(an_pros.dernier, excluded.dernier)`).bind(eid, entr, disc, x.jour, x.jour));
      if (cid) q.push(db.prepare(`INSERT INTO an_pros (id, type, nom, disc, casaque, premier, dernier) VALUES (?, 'ecurie', ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET disc = CASE WHEN instr(COALESCE(an_pros.disc, ''), excluded.disc) > 0 THEN an_pros.disc ELSE trim(COALESCE(an_pros.disc, '') || ' ' || excluded.disc) END,
        casaque = COALESCE(excluded.casaque, an_pros.casaque), premier = MIN(an_pros.premier, excluded.premier), dernier = MAX(an_pros.dernier, excluded.dernier)`)
        .bind(cid, prop, disc, p.urlCasaque || null, x.jour, x.jour));
      q.push(fichePmuStmt(db, 'FR', disc, p, x.jour)); // fiche du cheval (identité, palmarès, gains) — 05/12/2026
      const ip = infosPartant(p, ic.dist);
      q.push(db.prepare(`INSERT OR REPLACE INTO an_partants (jour, reunion, course, num, hippo, prix, disc, cheval, entr, ecurie, monte, elev, place, dist, spec, corde, piste, fer, rk, tps, recul)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(x.jour, x.reunion, x.course, p.numPmu, hippo, c.libelle || '', disc, p.nom || '', eid, cid, did, lid, couru ? (place[p.numPmu] || 0) : null,
          ic.dist, ic.spec, ic.corde, ic.piste, ip.fer, ip.rk, ip.tps, ip.recul));
    }
  } else if (couru) {
    const rows = (await db.prepare('SELECT num FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course).all()).results || [];
    for (const r of rows) q.push(db.prepare('UPDATE an_partants SET place = ? WHERE jour = ? AND reunion = ? AND course = ? AND num = ?').bind(place[r.num] || 0, x.jour, x.reunion, x.course, r.num));
  }
  q.push(db.prepare('UPDATE an_courses SET etat = ?, essai = ? WHERE jour = ? AND reunion = ? AND course = ?').bind(couru ? 2 : 1, Date.now(), x.jour, x.reunion, x.course));
  // course courue : chronos et ferrures définitives relus dans les partants (une fois)
  if (couru) q.push(db.prepare('UPDATE an_courses SET det = 0 WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course));
  for (let i = 0; i < q.length; i += 60) await db.batch(q.slice(i, i + 60));
}

// Recompte des totaux d'une liste de fiches (partants, victoires, dans les 3)
// Chaque fiche est comptée sur SA colonne (préfixe de l'id), par l'index : l'ancienne version cherchait l'id dans les
// quatre colonnes à la fois (entr OU ecurie OU monte OU elev), ce qui relisait toute la table à chaque fiche
// (des millions de lignes lues pendant un rattrapage : de quoi épuiser le quota de lecture de la base).
const COL = { ent: 'entr', eco: 'ecurie', joc: 'monte', ele: 'elev' };
async function recompter(db, ids) {
  const q = [];
  for (const id of ids) {
    const col = COL[String(id).slice(0, 3)]; if (!col) continue;
    q.push(db.prepare(`UPDATE an_pros SET
    partants = (SELECT COUNT(*) FROM an_partants WHERE ${col} = ?1),
    victoires = (SELECT COUNT(*) FROM an_partants WHERE ${col} = ?1 AND place = 1),
    places = (SELECT COUNT(*) FROM an_partants WHERE ${col} = ?1 AND place BETWEEN 1 AND 3) WHERE id = ?1`).bind(id));
  }
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
}

// Avance l'annuaire de quelques courses. jours : les jours à mettre en file (par défaut aujourd'hui et demain).
export async function avancerAnnuaire(db, max = 3, jours = null, compter = false) {
  await prepAnnuaire(db);
  // hier aussi (25/12/2026) : un jour sans visite ne doit pas laisser un trou définitif dans les fiches
  for (const j of jours || [jourParis(-1), jourParis(0), jourParis(1)]) { try { await enfiler(db, j, !!jours); } catch (e) { /* PMU indisponible */ } }
  const now = Date.now(), auj = jourParis(0), recent = jourParis(-14);
  // 25/12/2026 (Bruno : fiche de Régis Le Vexier, Milady d'As dernière course affichée le 21/11 alors qu'elle
  // avait couru le 21/12) : l'ancien ordre (etat, jour DESC) traitait toujours les partants à venir (etat 0,
  // aujourd'hui et demain en file à chaque visite) avant les résultats en attente (etat 1) — les arrivées
  // récentes restaient donc bloquées des jours. Priorité désormais : 1) résultats en attente des courses
  // parties, les plus récentes d'abord ; 2) partants des 14 derniers jours pas encore lus ; 3) aujourd'hui
  // et demain ; 4) le reste. Une place sur `max` est réservée au plus ancien retard, pour qu'il se résorbe.
  const dispo = `etat IN (0, 1) AND (etat = 0 OR heure IS NULL OR heure < ?) AND (essai IS NULL OR essai < ?)`;
  const prio = `CASE WHEN etat = 1 AND jour <= '${auj}' THEN 0 WHEN etat = 0 AND jour BETWEEN '${recent}' AND '${auj}' THEN 1
    WHEN jour >= '${auj}' THEN 2 ELSE 3 END`;
  let L = (await db.prepare(`SELECT jour, reunion, course, etat FROM an_courses INDEXED BY an_courses_etat WHERE ${dispo}
    ORDER BY ${prio}, jour DESC, reunion, course LIMIT ?`).bind(now, now - 10 * 60000, Math.max(1, max - 1)).all()).results || [];
  if (max > 1) {
    const vieux = (await db.prepare(`SELECT jour, reunion, course, etat FROM an_courses INDEXED BY an_courses_etat WHERE ${dispo}
      ORDER BY jour ASC, reunion, course LIMIT 1`).bind(now, now - 10 * 60000).all()).results || [];
    for (const x of vieux) if (!L.some((y) => y.jour === x.jour && y.reunion === x.reunion && y.course === x.course)) L.push(x);
  }
  const touches = new Set();
  for (const x of L) {
    try {
      await traiter(db, x);
      const r = (await db.prepare('SELECT entr, ecurie, monte, elev FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course).all()).results || [];
      r.forEach((p) => { if (p.entr) touches.add(p.entr); if (p.ecurie) touches.add(p.ecurie); if (p.monte) touches.add(p.monte); if (p.elev) touches.add(p.elev); });
    } catch (e) { await db.prepare('UPDATE an_courses SET essai = ? WHERE jour = ? AND reunion = ? AND course = ?').bind(now, x.jour, x.reunion, x.course).run(); }
  }
  if (touches.size) await recompter(db, [...touches]);
  // le nombre restant n'est compté que pour l'administration (le compter à chaque visite relisait toute la file)
  const reste = compter ? (await db.prepare('SELECT COUNT(*) AS n FROM an_courses WHERE etat = 0 OR (etat = 1 AND (heure IS NULL OR heure < ?))').bind(now).first()).n : null;
  return { traitees: L.length, reste };
}

// Détail des courses déjà courues (06/12/2026) : quelques courses à chaque appel, des plus récentes aux plus anciennes.
// Une course qui échoue est marquée det = 3 (on ne la relit plus, pour ne pas bloquer la file).
export async function avancerDetails(db, max = 2) {
  await prepAnnuaire(db);
  const L = (await db.prepare('SELECT jour, reunion, course FROM an_courses INDEXED BY an_courses_det WHERE det = 0 AND etat = 2 ORDER BY jour DESC, reunion, course LIMIT ?').bind(max).all()).results || [];
  for (const x of L) {
    try { await detailsCourse(db, x.jour, x.reunion, x.course); }
    catch (e) { await db.prepare('UPDATE an_courses SET det = 3 WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course).run(); }
  }
  return L.length;
}

// Rattrapage des jours passés (administration) : met en file un jour donné
export async function enfilerJour(db, iso) { await prepAnnuaire(db); return enfiler(db, iso, true); }

// Infos fraîches d'une liste de chevaux (25/12/2026, Bruno : les fiches pros doivent être à jour) :
// dernière course courue, prochain départ, gains et musique, lus dans les données déjà sur le site
// (an_partants + ch_fiches) à la consultation de la fiche — aucun appel externe, rien d'inventé.
// Clé de retour : nom sans accents, en majuscules (le tableau d'un pro peut écrire « Milady d'As »).
export const cleCheval = (s) => sansAccent(String(s || '').replace(/[’‘]/g, "'")).toUpperCase().replace(/\s+/g, ' ').trim();
export async function fraisChevaux(db, noms) {
  const out = {};
  const cles = [...new Set((noms || []).map(cleCheval).filter((n) => n.length >= 3))].slice(0, 150);
  if (!cles.length) return out;
  await prepAnnuaire(db);
  // variantes de casse (nom tel qu'écrit par le pro + majuscules du programme) pour utiliser l'index sur le nom
  const variantes = [...new Set([...cles, ...(noms || []).map((n) => String(n || '').trim()).filter(Boolean)])].slice(0, 300);
  const auj = jourParis(0), ph = variantes.map(() => '?').join(','), clesQ = variantes;
  try {
    const P = (await db.prepare(`SELECT cheval, jour, hippo, prix, place FROM an_partants WHERE cheval IN (${ph}) ORDER BY jour DESC`).bind(...clesQ).all()).results || [];
    for (const x of P) {
      const k = cleCheval(x.cheval), o = out[k] || (out[k] = {});
      if (x.place !== null && x.jour <= auj && !o.dernier) { o.dernier = x.jour; o.dernierHippo = x.hippo; o.dernierPlace = x.place; }
      if (x.place === null && x.jour >= auj && (!o.prochain || x.jour < o.prochain)) { o.prochain = x.jour; o.prochainHippo = x.hippo; o.prochainPrix = x.prix; }
    }
  } catch (e) { /* partants pas encore là */ }
  try {
    const F = (await db.prepare(`SELECT nom, musique, gains, gains_an, courses, victoires, jour FROM ch_fiches WHERE pays = 'FR' AND nom IN (${ph}) ORDER BY jour DESC`).bind(...clesQ).all()).results || [];
    for (const x of F) {
      const k = cleCheval(x.nom), o = out[k] || (out[k] = {});
      if (o.gains === undefined) { o.gains = x.gains; o.gainsAn = x.gains_an; o.musique = x.musique; o.courses = x.courses; o.victoires = x.victoires; o.ficheJour = x.jour; }
    }
  } catch (e) { /* fiches chevaux pas encore créées */ }
  return out;
}

// ---------- Lecture (pages publiques) ----------
const sansMasque = 'masque = 0';
export async function listeAnnuaire(db, type, q, tri, page, disc) {
  await prepAnnuaire(db);
  // Trot / Galop (05/12/2026) : un onglet par discipline
  const f = (q ? ' AND nom LIKE ?' : '') + (disc === 'Trot' ? " AND disc LIKE '%Trot%'" : disc === 'Galop' ? " AND (disc LIKE '%Plat%' OR disc LIKE '%Obstacle%' OR disc LIKE '%Galop%')" : ''), args = [type].concat(q ? ['%' + q.replace(/[%_]/g, '') + '%'] : []);
  const n = (await db.prepare(`SELECT COUNT(*) AS n FROM an_pros WHERE type = ? AND ${sansMasque}${f}`).bind(...args).first()).n;
  const ord = tri === 'nom' ? 'nom COLLATE NOCASE' : tri === 'recent' ? 'dernier DESC, victoires DESC' : 'victoires DESC, places DESC, partants DESC';
  const L = (await db.prepare(`SELECT id, nom, disc, casaque, amateur, partants, victoires, places, premier, dernier FROM an_pros WHERE type = ? AND ${sansMasque}${f}
    ORDER BY ${ord} LIMIT 50 OFFSET ?`).bind(...args, Math.max(0, (page || 0) * 50)).all()).results || [];
  return { total: n, page: page || 0, fiches: L };
}
export async function ficheAnnuaire(db, id) {
  await prepAnnuaire(db);
  const p = await db.prepare(`SELECT * FROM an_pros WHERE id = ? AND ${sansMasque}`).bind(id).first();
  if (!p) return null;
  // jockey/driver : ses montes, et les entraîneurs pour qui il monte le plus ; écurie : ses entraîneurs ; entraîneur : ses écuries
  // éleveur : les chevaux nés chez lui, et les entraîneurs qui les ont
  const col = p.type === 'ecurie' ? 'ecurie' : p.type === 'jockey' ? 'monte' : p.type === 'eleveur' ? 'elev' : 'entr', autre = p.type === 'entraineur' ? 'ecurie' : 'entr';
  const auj = jourParis(0);
  const courses = (await db.prepare(`SELECT jour, reunion, course, num, hippo, prix, disc, cheval, place FROM an_partants WHERE ${col} = ? ORDER BY jour DESC, reunion, course LIMIT 60`).bind(id).all()).results || [];
  const liens = (await db.prepare(`SELECT a.id, a.nom, COUNT(*) AS n FROM an_partants x JOIN an_pros a ON a.id = x.${autre} WHERE x.${col} = ? AND a.masque = 0 GROUP BY a.id ORDER BY n DESC LIMIT 12`).bind(id).all()).results || [];
  const chevaux = (await db.prepare(`SELECT cheval, COUNT(*) AS n, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS v, MAX(jour) AS dernier FROM an_partants WHERE ${col} = ? GROUP BY cheval ORDER BY dernier DESC, n DESC LIMIT 40`).bind(id).all()).results || [];
  // fraîcheur (25/12/2026) : dernière course courue (pas un engagement à venir), gains, musique, prochain départ
  try {
    const frais = await fraisChevaux(db, chevaux.map((c) => c.cheval));
    for (const c of chevaux) { const o = frais[cleCheval(c.cheval)]; if (o) Object.assign(c, o); }
  } catch (e) { /* infos fraîches à la prochaine visite */ }
  // 07/12/2026 (Bruno : « en cliquant sur M. Clin entraîneur, sa casaque n'apparaît pas ») : un entraîneur n'a pas de casaque
  // à son nom dans le programme ; on prend celle de sa propre écurie (une écurie de ses chevaux qui porte son nom de famille).
  let casaque = p.casaque || null;
  if (!casaque && p.type === 'entraineur') {
    const mots = String(p.nom || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z]+/).filter((m) => m.length >= 3 && !['STE', 'ENT', 'ECURIE', 'SARL', 'EARL', 'SCEA'].includes(m));
    const cle = mots[mots.length - 1];
    if (cle) {
      const ec = liens.find((l) => String(l.nom || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z]+/).includes(cle));
      if (ec) { try { const r = await db.prepare('SELECT casaque FROM an_pros WHERE id = ?').bind(ec.id).first(); casaque = r && r.casaque || null; } catch (e) { /* */ } }
    }
  }
  return {
    fiche: { id: p.id, type: p.type, nom: p.nom, disc: p.disc, casaque, amateur: !!p.amateur, partants: p.partants, victoires: p.victoires, places: p.places, premier: p.premier, dernier: p.dernier },
    prochains: courses.filter((c) => c.place === null && c.jour >= auj).reverse(), resultats: courses.filter((c) => c.place !== null).slice(0, 30), chevaux, liens,
  };
}

// Une course précise (05/12/2026, statistiques des partants) : ses partants sont lus tout de suite s'ils ne l'ont pas encore été
export async function lireCourseAnnuaire(db, jour, reunion, course) {
  await prepAnnuaire(db);
  let x = await db.prepare('SELECT jour, reunion, course, etat FROM an_courses WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, reunion, course).first();
  if (!x) { try { await enfiler(db, jour, false); } catch (e) { /* PMU indisponible */ } x = await db.prepare('SELECT jour, reunion, course, etat FROM an_courses WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, reunion, course).first(); }
  if (x && x.etat === 0) { try { await traiter(db, x); } catch (e) { /* on réessaiera */ } }
}
