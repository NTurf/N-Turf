// Annuaire automatique des Coulisses des Courses (04/12/2026) : entraîneurs, écuries de propriétaires, jockeys et drivers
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
import { ecartsPros, engagementsJour } from './_ecarts.js';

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
  await db.prepare('CREATE INDEX IF NOT EXISTS an_part_hippo ON an_partants (hippo, disc, jour)').run();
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
  // Historique 2014-2025 (25/12/2026, Bruno : « plus on est complet, plus on est pertinent ») : agrégats par pro
  // et par année seulement (partants, victoires, places, allocations) — jamais chaque partant ancien, stockage minuscule.
  // Périmètre : trot, réunions françaises au programme PMU (les réunions de province PMH hors programme PMU n'y sont pas).
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS an_agregats (pro_id TEXT NOT NULL, annee INTEGER NOT NULL, disc TEXT NOT NULL,
      partants INTEGER NOT NULL DEFAULT 0, victoires INTEGER NOT NULL DEFAULT 0, places INTEGER NOT NULL DEFAULT 0,
      allocations INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (pro_id, annee, disc))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS an_histo_jours (jour TEXT PRIMARY KEY, etat INTEGER NOT NULL DEFAULT 0,
      courses INTEGER NOT NULL DEFAULT 0, faites INTEGER NOT NULL DEFAULT 0, maj INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS an_histo_courses (jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL,
      ordre TEXT, allocs TEXT, etat INTEGER NOT NULL DEFAULT 0, essai INTEGER, PRIMARY KEY (jour, reunion, course))`),
    db.prepare('CREATE TABLE IF NOT EXISTS an_meta (cle TEXT PRIMARY KEY, valeur TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS an_agregats_disc_annee ON an_agregats (disc, annee, victoires)'),
    // Galop 2014-2025 (26/12/2026) : file séparée du trot, plat et obstacle distingués course par course
    db.prepare(`CREATE TABLE IF NOT EXISTS an_histo_galop_jours (jour TEXT PRIMARY KEY, etat INTEGER NOT NULL DEFAULT 0,
      courses INTEGER NOT NULL DEFAULT 0, faites INTEGER NOT NULL DEFAULT 0, maj INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS an_histo_galop_courses (jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL,
      disc TEXT NOT NULL, ordre TEXT, allocs TEXT, etat INTEGER NOT NULL DEFAULT 0, essai INTEGER, PRIMARY KEY (jour, reunion, course))`),
  ]);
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
  // 25/12/2026 (Bruno : tout à jour chaque jour) : après la course, on relit les partants officiels —
  // changements de driver/jockey, d'entraîneur, non-partants et palmarès des chevaux sont ainsi corrigés,
  // pas seulement les places. Lecture fraîche (pas le cache d'avant course).
  if (x.etat === 0 || couru) {
    await prepChevaux(db);
    const parts = couru ? await get(`${BASE}/${d}/R${x.reunion}/C${x.course}/participants`)
      : await cache(db, `part-${d}-R${x.reunion}C${x.course}`, 600, () => get(`${BASE}/${d}/R${x.reunion}/C${x.course}/participants`));
    const L = ((parts && parts.participants) || []).filter((p) => p.statut !== 'NON_PARTANT');
    if (L.length) q.push(db.prepare(`DELETE FROM an_partants WHERE jour = ? AND reunion = ? AND course = ? AND num NOT IN (${L.map(() => '?').join(',')})`)
      .bind(x.jour, x.reunion, x.course, ...L.map((p) => p.numPmu)));
    if (!L.length && couru) { const rows = (await db.prepare('SELECT num FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course).all()).results || []; for (const r of rows) q.push(db.prepare('UPDATE an_partants SET place = ? WHERE jour = ? AND reunion = ? AND course = ? AND num = ?').bind(place[r.num] || 0, x.jour, x.reunion, x.course, r.num)); }
    else if (!L.length && !couru) {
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
  } else if (couru) { /* partants illisibles : au moins les places officielles */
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
// 25/12/2026 : bug corrigé — les ids d'écurie commencent par « ecu » (slug('ecurie')), pas « eco » (préfixe des
// annuaires étrangers) : les totaux des écuries n'étaient jamais recomptés (Écurie Julry : 17 partants affichés
// pour 195 rattachés). Réparation progressive ci-dessous + recomptage à la lecture d'une fiche/liste d'écuries.
const COL = { ent: 'entr', ecu: 'ecurie', joc: 'monte', ele: 'elev' };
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

async function metaLire(db, cle) { try { const r = await db.prepare('SELECT valeur FROM an_meta WHERE cle = ?').bind(cle).first(); return r ? r.valeur : null; } catch (e) { return null; } }
async function metaEcrire(db, cle, valeur) { await db.prepare('INSERT INTO an_meta (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur').bind(cle, String(valeur)).run(); }

// Réparation des totaux d'écuries (bug « eco » ci-dessus) : recomptage par lots avec curseur, sans geste de Bruno.
// Une fois terminée, les écuries touchées par les nouvelles courses sont recomptées comme les autres fiches.
export async function reparerEcuries(db, max = 25) {
  await prepAnnuaire(db);
  if (await metaLire(db, 'ecu_repare')) return { faites: 0, reste: 0, termine: true };
  const curseur = (await metaLire(db, 'ecu_curseur')) || '';
  const L = (await db.prepare("SELECT id FROM an_pros WHERE type = 'ecurie' AND id > ? ORDER BY id LIMIT ?").bind(curseur, max).all()).results || [];
  if (L.length) { await recompter(db, L.map((x) => x.id)); await metaEcrire(db, 'ecu_curseur', L[L.length - 1].id); }
  const reste = (await db.prepare("SELECT COUNT(*) AS n FROM an_pros WHERE type = 'ecurie' AND id > ?").bind(L.length ? L[L.length - 1].id : curseur).first()).n;
  if (!reste) await metaEcrire(db, 'ecu_repare', jourParis(0));
  return { faites: L.length, reste, termine: !reste };
}

// Avance l'annuaire de quelques courses. jours : les jours à mettre en file (par défaut aujourd'hui et demain).
export async function avancerAnnuaire(db, max = 3, jours = null, compter = false) {
  await prepAnnuaire(db);
  // hier aussi (25/12/2026) : un jour sans visite ne doit pas laisser un trou définitif dans les fiches
  for (const j of jours || [-7,-6,-5,-4,-3,-2,-1,0,1].map(jourParis)) { try { await enfiler(db, j, !!jours); } catch (e) { /* PMU indisponible */ } } // 7 jours en arrière : aucun trou si le site n'est pas visité un jour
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
      const avant = (await db.prepare('SELECT entr, ecurie, monte, elev FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course).all()).results || [];
      avant.forEach((p) => { if (p.entr) touches.add(p.entr); if (p.ecurie) touches.add(p.ecurie); if (p.monte) touches.add(p.monte); if (p.elev) touches.add(p.elev); });
      await traiter(db, x);
      const r = (await db.prepare('SELECT entr, ecurie, monte, elev FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(x.jour, x.reunion, x.course).all()).results || [];
      r.forEach((p) => { if (p.entr) touches.add(p.entr); if (p.ecurie) touches.add(p.ecurie); if (p.monte) touches.add(p.monte); if (p.elev) touches.add(p.elev); });
    } catch (e) { await db.prepare('UPDATE an_courses SET essai = ? WHERE jour = ? AND reunion = ? AND course = ?').bind(now, x.jour, x.reunion, x.course).run(); }
  }
  if (touches.size) await recompter(db, [...touches]);
  try { await reparerEcuries(db, 25); } catch (e) { /* réparation des écuries à la prochaine visite */ }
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

// ---------- Historique trot 2014-2025 (25/12/2026) ----------
// Rattrapage en arrière-plan, du 31/12/2025 vers le 01/01/2014 (les années récentes d'abord), par lots bornés
// avec point de reprise (curseur + file du jour en cours) : aucun geste de Bruno, rythme poli (au plus une
// course toutes les 30 s via les visites publiques ; lots plus gros depuis l'Administration, page ouverte).
// Périmètre : courses de trot des réunions françaises au programme PMU. Limite dite sur les fiches : les
// réunions de province PMH hors programme PMU n'y sont pas, les totaux peuvent donc rester sous les chiffres
// officiels complets pour les entraîneurs de province. Allocations officielles du programme (montantOffert
// 1er à 5eme ; au trot 6e = 2 % et 7e = 1 % de l'allocation totale, barème déjà utilisé dans _chevaux.js),
// ex aequo : somme des places occupées partagée. Une course n'est comptée qu'une fois : agrégats et marquage
// de la course partent dans le même lot d'écritures.
const HISTO_DEBUT = '2014-01-01', HISTO_FIN = '2025-12-31';
const jourMoins1 = (iso) => new Date(Date.parse(iso + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);

async function chargerJourHisto(db, jour) {
  const d = pmuDate(jour);
  const prog = await get(`${BASE}/${d}`); // pas de cache : les programmes anciens ne doivent pas gonfler pmu_cache
  const R = ((prog && prog.programme && prog.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
  const q = [];
  let n = 0;
  for (const r of R) for (const c of r.courses || []) {
    if (!/ATTELE|MONTE/.test(c.discipline || '')) continue; // trot seulement (périmètre des affiches)
    const ordre = Array.isArray(c.ordreArrivee) ? c.ordreArrivee.map((g) => (Array.isArray(g) ? g : [g]).map(Number)) : [];
    if (!ordre.length) continue; // course annulée ou sans arrivée officielle : rien à compter
    const allocs = [1, 2, 3, 4, 5].map((p) => +c['montantOffert' + (p === 1 ? '1er' : p + 'eme')] || 0);
    allocs.push(+c.montantTotalOffert || +c.montantPrix || 0);
    q.push(db.prepare('INSERT OR IGNORE INTO an_histo_courses (jour, reunion, course, ordre, allocs) VALUES (?, ?, ?, ?, ?)')
      .bind(jour, r.numOfficiel, c.numOrdre, JSON.stringify(ordre), JSON.stringify(allocs)));
    n++;
  }
  q.push(db.prepare('INSERT OR IGNORE INTO an_histo_jours (jour, etat, courses, faites, maj) VALUES (?, 0, ?, 0, ?)').bind(jour, n, Date.now()));
  for (let i = 0; i < q.length; i += 60) await db.batch(q.slice(i, i + 60));
  return n;
}

async function traiterCourseHisto(db, x, disc = 'Trot', galop = false) {
  const d = pmuDate(x.jour), annee = +x.jour.slice(0, 4);
  const parts = await get(`${BASE}/${d}/R${x.reunion}/C${x.course}/participants`);
  const L = ((parts && parts.participants) || []).filter((p) => p.statut !== 'NON_PARTANT');
  const ordre = JSON.parse(x.ordre || '[]'), allocs = JSON.parse(x.allocs || '[]');
  const allocPlace = (r) => (r >= 1 && r <= 5 ? allocs[r - 1] || 0 : disc === 'Trot' && r === 6 ? Math.round((allocs[5] || 0) * 0.02) : disc === 'Trot' && r === 7 ? Math.round((allocs[5] || 0) * 0.01) : 0); // galop : allocations officielles 1er à 5e seulement
  const rang = {}, gain = {}; let r = 1;
  for (const g of ordre) { const part = g.reduce((s, _, i) => s + allocPlace(r + i), 0) / g.length; for (const num of g) { rang[num] = r; gain[num] = Math.round(part); } r += g.length; }
  const agg = new Map();
  const ajouter = (id, type, nom, casaque, place, alloc) => {
    if (!id) return;
    const a = agg.get(id) || { id, type, nom, casaque: casaque || null, partants: 0, victoires: 0, places: 0, allocations: 0 };
    a.partants++; if (place === 1) a.victoires++; if (place >= 1 && place <= 3) a.places++; a.allocations += alloc || 0;
    if (!a.casaque && casaque) a.casaque = casaque;
    agg.set(id, a);
  };
  for (const p of L) {
    const place = rang[p.numPmu] || 0, alloc = gain[p.numPmu] || 0;
    const entr = String(p.entraineur || '').trim(), prop = String(p.proprietaire || '').trim();
    const dr = String(p.driver || p.jockey || '').trim(), elv = sansCivilite(p.eleveur);
    ajouter(entr ? slug('entraineur', entr) : null, 'entraineur', entr, null, place, alloc);
    ajouter(dr ? slug('jockey', dr) : null, 'jockey', dr, null, place, alloc);
    ajouter(prop && estEcurie(prop) ? slug('ecurie', prop) : null, 'ecurie', prop, p.urlCasaque || null, place, alloc);
    ajouter(elv ? slug('eleveur', elv) : null, 'eleveur', elv, null, place, alloc);
  }
  const q = [];
  for (const a of agg.values()) {
    // fiche créée si le pro n'était pas encore connu (retraité, province…) ; les totaux an_pros restent ceux de 2026
    q.push(db.prepare(`INSERT INTO an_pros (id, type, nom, disc, casaque, premier, dernier) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET disc = CASE WHEN instr(COALESCE(an_pros.disc, ''), excluded.disc) > 0 THEN an_pros.disc ELSE trim(COALESCE(an_pros.disc, '') || ' ' || excluded.disc) END,
      casaque = COALESCE(an_pros.casaque, excluded.casaque), premier = MIN(an_pros.premier, excluded.premier)`)
      .bind(a.id, a.type, a.nom, disc, a.casaque, x.jour, x.jour));
    q.push(db.prepare(`INSERT INTO an_agregats (pro_id, annee, disc, partants, victoires, places, allocations) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(pro_id, annee, disc) DO UPDATE SET partants = partants + excluded.partants, victoires = victoires + excluded.victoires,
      places = places + excluded.places, allocations = allocations + excluded.allocations`)
      .bind(a.id, annee, disc, a.partants, a.victoires, a.places, a.allocations));
  }
  q.push(db.prepare(`UPDATE ${galop ? 'an_histo_galop_courses' : 'an_histo_courses'} SET etat = 2 WHERE jour = ? AND reunion = ? AND course = ?`).bind(x.jour, x.reunion, x.course));
  q.push(db.prepare(`UPDATE ${galop ? 'an_histo_galop_jours' : 'an_histo_jours'} SET faites = faites + 1, maj = ? WHERE jour = ?`).bind(Date.now(), x.jour));
  await db.batch(q); // un seul lot : agrégats et marquage ensemble, jamais de double compte en cas de reprise
}

export async function avancerHistorique(db, max = 1, delaiMs = 30000) {
  await prepAnnuaire(db);
  if (delaiMs) {
    const dernier = +(await metaLire(db, 'histo_dernier')) || 0;
    if (Date.now() - dernier < delaiMs) return { faites: 0, attente: true };
    await metaEcrire(db, 'histo_dernier', Date.now());
  }
  let faites = 0, joursCharges = 0;
  while (faites < max) {
    const curseur = (await metaLire(db, 'histo_curseur')) || HISTO_FIN;
    if (curseur < HISTO_DEBUT) return { faites, curseur, termine: true };
    let jour = await db.prepare('SELECT jour, courses, faites FROM an_histo_jours WHERE jour = ?').bind(curseur).first();
    if (!jour) {
      if (++joursCharges > 3) break; // au plus quelques programmes anciens par appel (rythme poli)
      try { await chargerJourHisto(db, curseur); } catch (e) { break; } // PMU indisponible : on reprendra au même jour
      jour = await db.prepare('SELECT jour, courses, faites FROM an_histo_jours WHERE jour = ?').bind(curseur).first();
      if (!jour) break;
    }
    const x = await db.prepare('SELECT jour, reunion, course, ordre, allocs FROM an_histo_courses WHERE jour = ? AND etat = 0 ORDER BY reunion, course LIMIT 1').bind(curseur).first();
    if (!x) {
      // jour terminé : on efface sa file et on recule le curseur (point de reprise)
      await db.batch([
        db.prepare('UPDATE an_histo_jours SET etat = 1, maj = ? WHERE jour = ?').bind(Date.now(), curseur),
        db.prepare('DELETE FROM an_histo_courses WHERE jour = ?').bind(curseur),
      ]);
      await metaEcrire(db, 'histo_curseur', jourMoins1(curseur));
      continue;
    }
    try { await traiterCourseHisto(db, x); faites++; }
    catch (e) {
      await db.prepare('UPDATE an_histo_courses SET essai = ? WHERE jour = ? AND reunion = ? AND course = ?').bind(Date.now(), x.jour, x.reunion, x.course).run();
      break; // on ne force pas : reprise à la prochaine visite, même course
    }
  }
  return { faites, curseur: (await metaLire(db, 'histo_curseur')) || HISTO_FIN, termine: false };
}


// ---------- Historique galop 2014-2025 (26/12/2026, Bruno : même chose que les trotteurs) ----------
// Plat et obstacle séparés dans les agrégats, curseur et file propres : le rattrapage trot n'est pas touché.
async function chargerJourHistoGalop(db, jour) {
  const d = pmuDate(jour);
  const prog = await get(`${BASE}/${d}`);
  const R = ((prog && prog.programme && prog.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
  const q = []; let n = 0;
  for (const r of R) for (const c of r.courses || []) {
    const disc = discDe(c.discipline);
    if (disc !== 'Plat' && disc !== 'Obstacle') continue;
    const ordre = Array.isArray(c.ordreArrivee) ? c.ordreArrivee.map((g) => (Array.isArray(g) ? g : [g]).map(Number)) : [];
    if (!ordre.length) continue;
    const allocs = [1, 2, 3, 4, 5].map((p) => +c['montantOffert' + (p === 1 ? '1er' : p + 'eme')] || 0);
    allocs.push(+c.montantTotalOffert || +c.montantPrix || 0);
    q.push(db.prepare('INSERT OR IGNORE INTO an_histo_galop_courses (jour, reunion, course, disc, ordre, allocs) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(jour, r.numOfficiel, c.numOrdre, disc, JSON.stringify(ordre), JSON.stringify(allocs)));
    n++;
  }
  q.push(db.prepare('INSERT OR IGNORE INTO an_histo_galop_jours (jour, etat, courses, faites, maj) VALUES (?, 0, ?, 0, ?)').bind(jour, n, Date.now()));
  for (let i = 0; i < q.length; i += 60) await db.batch(q.slice(i, i + 60));
  return n;
}

export async function avancerHistoriqueGalop(db, max = 1, delaiMs = 30000) {
  await prepAnnuaire(db);
  if (delaiMs) {
    const dernier = +(await metaLire(db, 'histo_galop_dernier')) || 0;
    if (Date.now() - dernier < delaiMs) return { faites: 0, attente: true };
    await metaEcrire(db, 'histo_galop_dernier', Date.now());
  }
  let faites = 0, joursCharges = 0;
  while (faites < max) {
    const curseur = (await metaLire(db, 'histo_galop_curseur')) || HISTO_FIN;
    if (curseur < HISTO_DEBUT) return { faites, curseur, termine: true };
    let jour = await db.prepare('SELECT jour, courses, faites FROM an_histo_galop_jours WHERE jour = ?').bind(curseur).first();
    if (!jour) {
      if (++joursCharges > 3) break;
      try { await chargerJourHistoGalop(db, curseur); } catch (e) { break; }
      jour = await db.prepare('SELECT jour, courses, faites FROM an_histo_galop_jours WHERE jour = ?').bind(curseur).first();
      if (!jour) break;
    }
    const x = await db.prepare('SELECT jour, reunion, course, disc, ordre, allocs FROM an_histo_galop_courses WHERE jour = ? AND etat = 0 ORDER BY reunion, course LIMIT 1').bind(curseur).first();
    if (!x) {
      await db.batch([
        db.prepare('UPDATE an_histo_galop_jours SET etat = 1, maj = ? WHERE jour = ?').bind(Date.now(), curseur),
        db.prepare('DELETE FROM an_histo_galop_courses WHERE jour = ?').bind(curseur),
      ]);
      await metaEcrire(db, 'histo_galop_curseur', jourMoins1(curseur));
      continue;
    }
    try { await traiterCourseHisto(db, x, x.disc, true); faites++; }
    catch (e) {
      await db.prepare('UPDATE an_histo_galop_courses SET essai = ? WHERE jour = ? AND reunion = ? AND course = ?').bind(Date.now(), x.jour, x.reunion, x.course).run();
      break;
    }
  }
  return { faites, curseur: (await metaLire(db, 'histo_galop_curseur')) || HISTO_FIN, termine: false };
}

export async function etatHistorique(db) {
  await prepAnnuaire(db);
  const curseur = (await metaLire(db, 'histo_curseur')) || HISTO_FIN;
  const termine = curseur < HISTO_DEBUT;
  const n = async (sql) => { try { return (await db.prepare(sql).first()).n; } catch (e) { return 0; } };
  const anneeCurseur = +curseur.slice(0, 4);
  return {
    curseur, termine, debut: HISTO_DEBUT, fin: HISTO_FIN,
    joursTermines: await n('SELECT COUNT(*) AS n FROM an_histo_jours WHERE etat = 1'),
    coursesFaites: await n('SELECT COALESCE(SUM(faites), 0) AS n FROM an_histo_jours'),
    prosCouverts: await n('SELECT COUNT(DISTINCT pro_id) AS n FROM an_agregats'),
    anneesCompletes: termine ? [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]
      : Array.from({ length: Math.max(0, 2025 - anneeCurseur) }, (_, i) => 2025 - i),
    anneeEnCours: termine ? null : anneeCurseur,
    galop: await (async () => {
      const cg = (await metaLire(db, 'histo_galop_curseur')) || HISTO_FIN;
      return { curseur: cg, termine: cg < HISTO_DEBUT,
        joursTermines: await n('SELECT COUNT(*) AS n FROM an_histo_galop_jours WHERE etat = 1'),
        coursesFaites: await n('SELECT COALESCE(SUM(faites), 0) AS n FROM an_histo_galop_jours'),
        prosCouverts: await n("SELECT COUNT(DISTINCT pro_id) AS n FROM an_agregats WHERE disc IN ('Plat','Obstacle')") };
    })(),
    ecuries: await reparerEcuries(db, 0).catch(() => null),
  };
}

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
  // écuries : totaux recomptés à la lecture tant que la réparation de fond n'est pas finie (bug « eco », 25/12/2026)
  if (type === 'ecurie' && L.length) {
    try {
      await recompter(db, L.map((x) => x.id));
      const ids = L.map((x) => x.id);
      const R = (await db.prepare(`SELECT id, partants, victoires, places FROM an_pros WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results || [];
      const parId = {}; R.forEach((r) => { parId[r.id] = r; });
      L.forEach((x) => { const r = parId[x.id]; if (r) { x.partants = r.partants; x.victoires = r.victoires; x.places = r.places; } });
    } catch (e) { /* totaux à la prochaine visite */ }
  }
  // étiquette honnête : les totaux des cartes sont ceux de 2026, l'historique 2014-2025 arrive fiche par fiche
  return { total: n, page: page || 0, fiches: L, periode: 'depuis 2026' };
}
export async function ficheAnnuaire(db, id) {
  await prepAnnuaire(db);
  let p = await db.prepare(`SELECT * FROM an_pros WHERE id = ? AND ${sansMasque}`).bind(id).first();
  if (!p) return null;
  if (p.type === 'ecurie') { // totaux d'écurie recomptés à la lecture (bug « eco », 25/12/2026)
    try { await recompter(db, [id]); p = await db.prepare(`SELECT * FROM an_pros WHERE id = ? AND ${sansMasque}`).bind(id).first() || p; } catch (e) { /* */ }
  }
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
  // Historique trot 2014-2025 (25/12/2026) : bilan par année au fur et à mesure du rattrapage, période dite
  // honnêtement (curseur), plus la ligne 2026 au trot lue dans les partants du site (allocations non stockées).
  let historique = null;
  try {
    const disciplines = [];
    for (const disc of ['Trot', 'Plat', 'Obstacle']) {
      const annees = (await db.prepare('SELECT annee, partants, victoires, places, allocations FROM an_agregats WHERE pro_id = ? AND disc = ? ORDER BY annee DESC').bind(id, disc).all()).results || [];
      const curseur = (await metaLire(db, disc === 'Trot' ? 'histo_curseur' : 'histo_galop_curseur')) || HISTO_FIN;
      const anCourante = auj.slice(0, 4);
      const a2026 = await db.prepare(`SELECT COUNT(*) AS partants, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS victoires,
        SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS places FROM an_partants WHERE ${col} = ? AND disc = ? AND jour >= '2026-01-01' AND jour < '2027-01-01'`).bind(id, disc).first();
      const aCourante = await db.prepare(`SELECT COUNT(*) AS partants, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS victoires,
        SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS places FROM an_partants WHERE ${col} = ? AND disc = ? AND jour >= ? AND jour < ?`).bind(id, disc, anCourante + '-01-01', String(+anCourante + 1) + '-01-01').first();
      disciplines.push({ disc, annees, curseur, termine: curseur < HISTO_DEBUT, debut: HISTO_DEBUT,
        anneeCourante: { annee: +anCourante, partants: aCourante && aCourante.partants || 0, victoires: aCourante && aCourante.victoires || 0, places: aCourante && aCourante.places || 0, allocations: null },
        annee2026: a2026 && a2026.partants ? { annee: 2026, partants: a2026.partants, victoires: a2026.victoires || 0, places: a2026.places || 0, allocations: null } : null });
    }
    const trotH = disciplines[0];
    historique = { annees: trotH.annees, curseur: trotH.curseur, termine: trotH.termine, debut: HISTO_DEBUT, anneeCourante: trotH.anneeCourante, annee2026: trotH.annee2026, disciplines };
  } catch (e) { /* historique à la prochaine visite */ }
  let ecart = null;
  try {
    const m = await ecartsPros(db, col, [id], null);
    if (m[id]) ecart = { ...m[id], engagementsAujourdhui: await engagementsJour(db, col, id, auj) };
  } catch (e) { /* écart à la prochaine visite */ }
  return {
    ecart,
    fiche: { id: p.id, type: p.type, nom: p.nom, disc: p.disc, casaque, amateur: !!p.amateur, partants: p.partants, victoires: p.victoires, places: p.places, premier: p.premier, dernier: p.dernier, periode: 'depuis 2026' },
    prochains: courses.filter((c) => c.place === null && c.jour >= auj).reverse(), resultats: courses.filter((c) => c.place !== null).slice(0, 30), chevaux, liens, historique,
  };
}

// Une course précise (05/12/2026, statistiques des partants) : ses partants sont lus tout de suite s'ils ne l'ont pas encore été
export async function lireCourseAnnuaire(db, jour, reunion, course) {
  await prepAnnuaire(db);
  let x = await db.prepare('SELECT jour, reunion, course, etat FROM an_courses WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, reunion, course).first();
  if (!x) { try { await enfiler(db, jour, false); } catch (e) { /* PMU indisponible */ } x = await db.prepare('SELECT jour, reunion, course, etat FROM an_courses WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, reunion, course).first(); }
  if (x && x.etat === 0) { try { await traiter(db, x); } catch (e) { /* on réessaiera */ } }
}
