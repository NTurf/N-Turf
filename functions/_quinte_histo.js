// Interface privée Quinté / historique complet (27/12/2026).
// Toutes les courses françaises au programme PMU depuis 2014 sont enregistrées
// (jour, hippodrome, prix, discipline, arrivée). Le détail complet — partants,
// ferrures/déferrages, cotes et tous les rapports — est aspiré d'office pour
// chaque Quinté+, et à la demande (au clic) pour n'importe quelle autre course.
// Réservé à l'administrateur : rien ici n'est public, le fichier maître de
// Bruno n'est ni lu ni modifié par cet outil.
import { BASE, get, groupesArrivee, rangDe } from './_pmu.js';

export const QH_DEBUT = '2014-01-01';
const FER = { DEFERRE_ANTERIEURS_POSTERIEURS: 'D4', DEFERRE_ANTERIEURS: 'DA', DEFERRE_POSTERIEURS: 'DP', PROTEGE_ANTERIEURS_POSTERIEURS: 'P4', PROTEGE_ANTERIEURS: 'PA', PROTEGE_POSTERIEURS: 'PP', PROTEGE_ANTERIEURS_DEFERRE_POSTERIEURS: 'PA DP', DEFERRE_ANTERIEURS_PROTEGE_POSTERIEURS: 'DA PP' };
const OEIL = { OEILLERES_CLASSIQUE: 'Œillères', OEILLERES_AUSTRALIENNES: 'Œill. australiennes' };
const SPEC = { ATTELE: 'Attelé', MONTE: 'Monté', PLAT: 'Plat', HAIES: 'Haies', STEEPLECHASE: 'Steeple', CROSS: 'Cross' };
const PISTE = { HERBE: 'Herbe', GAZON: 'Herbe', SABLE: 'Sable', CENDREE: 'Cendrée', PSF: 'PSF', FIBRE: 'Fibre', MACHEFER: 'Mâchefer', POUZZOLANE: 'Pouzzolane' };
// État du terrain (galop plat et obstacle/haies, demande de Bruno 27/12/2026) :
// pénétromètre PMU, intitulé officiel (lourd, collant, souple, PSF standard…)
// + commentaire éventuel, et valeur chiffrée quand l'intitulé la porte.
export function terrainDe(c) {
  const pen = (c && c.penetrometre) || {};
  const intitule = String(pen.intitule || '').replace(/\s+/g, ' ').trim();
  const commentaire = String(pen.commentaire || '').replace(/\s+/g, ' ').trim();
  const terrain = [intitule, commentaire].filter(Boolean).join(' · ');
  const m = terrain.match(/(\d+)[,.](\d+)/);
  return { piste: c && c.typePiste ? (PISTE[c.typePiste] || String(c.typePiste).toLowerCase()) : '',
    terrain, terrainVal: m ? parseFloat(m[1] + '.' + m[2]) : null };
}

let _pret = false;
export async function prepQuinteHisto(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS qh_jours (jour TEXT PRIMARY KEY, etat INTEGER NOT NULL DEFAULT 0,
      courses INTEGER NOT NULL DEFAULT 0, quintes INTEGER NOT NULL DEFAULT 0, maj INTEGER, erreur TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS qh_courses (jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL,
      hippo TEXT, prix TEXT, disc TEXT, spec TEXT, dist INTEGER, corde TEXT, allocation INTEGER, heure INTEGER,
      quinte INTEGER NOT NULL DEFAULT 0, arrivee TEXT, groupes TEXT, rapports TEXT, detail INTEGER NOT NULL DEFAULT 0,
      partants_nb INTEGER, PRIMARY KEY (jour, reunion, course))`),
    db.prepare('CREATE INDEX IF NOT EXISTS qh_courses_quinte ON qh_courses (quinte, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS qh_courses_disc ON qh_courses (disc, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS qh_courses_hippo ON qh_courses (hippo, jour)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS qh_partants (jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL,
      num INTEGER NOT NULL, nom TEXT, place INTEGER, np INTEGER NOT NULL DEFAULT 0, age INTEGER, sexe TEXT,
      musique TEXT, monte TEXT, entr TEXT, ecurie TEXT, elev TEXT, fer TEXT, fer_brut TEXT, oeil TEXT,
      corde INTEGER, recul INTEGER, poids REAL, cote REAL, cote_ref REAL, gains INTEGER, nb_courses INTEGER,
      nb_victoires INTEGER, nb_places INTEGER, rk INTEGER, PRIMARY KEY (jour, reunion, course, num))`),
    db.prepare('CREATE INDEX IF NOT EXISTS qh_part_fer ON qh_partants (fer, place)'),
    db.prepare('CREATE INDEX IF NOT EXISTS qh_part_nom ON qh_partants (nom, jour)'),
    db.prepare('CREATE TABLE IF NOT EXISTS qh_meta (cle TEXT PRIMARY KEY, valeur TEXT)'),
  ]);
  // terrain galop/haies ajouté après coup : colonnes sur la table existante,
  // sans toucher au curseur ni aux jours déjà aspirés (2022/2023 déjà faits).
  for (const col of ['piste TEXT', 'terrain TEXT', 'terrain_val REAL']) {
    try { await db.prepare('ALTER TABLE qh_courses ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ }
  }
  try { await db.prepare('CREATE INDEX IF NOT EXISTS qh_courses_terrain ON qh_courses (disc, terrain)').run(); } catch (e) { /* */ }
  _pret = true;
}

const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const jourMoins = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10);
export const jourParis = (delta = 0) => new Date(Date.now() + delta * 86400000)
  .toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
async function metaLire(db, cle) {
  const r = await db.prepare('SELECT valeur FROM qh_meta WHERE cle = ?').bind(cle).first();
  return r ? r.valeur : null;
}
async function metaEcrire(db, cle, valeur) {
  await db.prepare('INSERT INTO qh_meta (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur')
    .bind(cle, String(valeur)).run();
}
const discDe = (d) => /ATTELE|MONTE/.test(d || '') ? 'Trot' : /PLAT/.test(d || '') ? 'Plat' : 'Obstacle';
const estQuinte = (c) => (c.paris || []).some((p) => p.codePari === 'QUINTE_PLUS');

// Tous les rapports, sans filtre : type, audience, libellé, combinaison, euros pour 1 €.
export function tousRapports(blocs) {
  const out = [];
  for (const b of Array.isArray(blocs) ? blocs : []) {
    for (const r of b.rapports || []) {
      const c = Number(r.dividendePourUnEuro);
      if (!Number.isFinite(c) || c <= 0) continue;
      out.push({ type: b.typePari || '', audience: b.audience || '', libelle: r.libelle || '',
        combinaison: r.combinaison || '', euros: c / 100, rembourse: !!b.rembourse });
    }
  }
  return out;
}

// Détail complet d'une course : partants (ferrure comprise) + tous les rapports.
export async function aspirerDetail(db, jour, reunion, course, c) {
  const d = pmuDate(jour);
  const parts = await get(`${BASE}/${d}/R${reunion}/C${course}/participants`);
  let rapports = [];
  try { rapports = tousRapports(await get(`${BASE}/${d}/R${reunion}/C${course}/rapports-definitifs`)); }
  catch (e) { rapports = []; }
  const G = groupesArrivee(c || {});
  const dist = (c && +c.distance) || 0;
  const L = ((parts && parts.participants) || []).filter((p) => p.numPmu);
  const q = [db.prepare('DELETE FROM qh_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, reunion, course)];
  for (const p of L) {
    const g = p.gainsParticipant || {};
    q.push(db.prepare(`INSERT OR REPLACE INTO qh_partants
      (jour, reunion, course, num, nom, place, np, age, sexe, musique, monte, entr, ecurie, elev, fer, fer_brut,
       oeil, corde, recul, poids, cote, cote_ref, gains, nb_courses, nb_victoires, nb_places, rk)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      jour, reunion, course, p.numPmu, p.nom || '', rangDe(G, p.numPmu) || 0,
      p.statut === 'NON_PARTANT' ? 1 : 0, p.age || null, p.sexe ? String(p.sexe).charAt(0) : '',
      p.musique || '', String(p.driver || p.jockey || '').trim(), String(p.entraineur || '').trim(),
      String(p.proprietaire || '').trim(), String(p.eleveur || '').trim(),
      p.deferre ? (FER[p.deferre] || '') : '', p.deferre || '', OEIL[p.oeilleres] || '',
      p.placeCorde || null,
      p.handicapDistance && dist && +p.handicapDistance > dist ? +p.handicapDistance - dist : 0,
      p.handicapPoids ? p.handicapPoids / 10 : (p.poidsConditionMonte ? p.poidsConditionMonte / 10 : null),
      (p.dernierRapportDirect && +p.dernierRapportDirect.rapport) || null,
      (p.dernierRapportReference && +p.dernierRapportReference.rapport) || null,
      g.gainsCarriere ? Math.round(g.gainsCarriere / 100) : null,
      +p.nombreCourses || null, +p.nombreVictoires || null, +p.nombrePlaces || null,
      +p.reductionKilometrique || null));
  }
  const t = terrainDe(c);
  q.push(db.prepare('UPDATE qh_courses SET detail = 1, rapports = ?, partants_nb = ?, piste = ?, terrain = ?, terrain_val = ? WHERE jour = ? AND reunion = ? AND course = ?')
    .bind(JSON.stringify(rapports), L.filter((p) => p.statut !== 'NON_PARTANT').length, t.piste, t.terrain, t.terrainVal, jour, reunion, course));
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
  return { partants: L.length, rapports: rapports.length };
}

// Un jour entier : toutes les courses enregistrées, détail complet des Quinté+.
export async function aspirerJour(db, jour) {
  await prepQuinteHisto(db);
  const d = pmuDate(jour);
  const prog = await get(`${BASE}/${d}`);
  const R = ((prog && prog.programme && prog.programme.reunions) || [])
    .filter((r) => r.pays && r.pays.code === 'FRA');
  const q = []; let courses = 0; const quintes = [];
  for (const r of R) {
    const hippo = (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '';
    for (const c of r.courses || []) {
      const G = groupesArrivee(c);
      if (!G.length) continue; // annulée / sans arrivée officielle
      const quinte = estQuinte(c) ? 1 : 0;
      courses++; if (quinte) quintes.push({ r: r.numOfficiel, c });
      const t = terrainDe(c);
      q.push(db.prepare(`INSERT INTO qh_courses
        (jour, reunion, course, hippo, prix, disc, spec, dist, corde, allocation, heure, quinte, arrivee, groupes, piste, terrain, terrain_val)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(jour, reunion, course) DO UPDATE SET hippo = excluded.hippo, prix = excluded.prix,
          disc = excluded.disc, spec = excluded.spec, dist = excluded.dist, corde = excluded.corde,
          allocation = excluded.allocation, heure = excluded.heure, quinte = excluded.quinte,
          arrivee = excluded.arrivee, groupes = excluded.groupes,
          piste = excluded.piste, terrain = excluded.terrain, terrain_val = excluded.terrain_val`).bind(
        jour, r.numOfficiel, c.numOrdre, hippo, c.libelle || '', discDe(c.discipline),
        SPEC[c.discipline] || c.discipline || '', +c.distance || null,
        c.corde === 'CORDE_GAUCHE' ? 'G' : c.corde === 'CORDE_DROITE' ? 'D' : '',
        +c.montantPrix || +c.montantTotalOffert || null, c.heureDepart || null, quinte,
        JSON.stringify(G.flat()), JSON.stringify(G), t.piste, t.terrain, t.terrainVal));
    }
  }
  q.push(db.prepare(`INSERT INTO qh_jours (jour, etat, courses, quintes, maj) VALUES (?, 1, ?, ?, ?)
    ON CONFLICT(jour) DO UPDATE SET etat = 1, courses = excluded.courses, quintes = excluded.quintes, maj = excluded.maj, erreur = NULL`)
    .bind(jour, courses, quintes.length, Date.now()));
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
  let details = 0;
  for (const x of quintes) {
    try { await aspirerDetail(db, jour, x.r, x.c.numOrdre, x.c); details++; } catch (e) { /* reprise au clic */ }
  }
  return { jour, courses, quintes: quintes.length, details };
}

// Complète le terrain des courses galop/haies DÉJÀ en base (rattrapage déjà
// remonté en 2022/2023 : on ne recommence rien). Un programme PMU par jour,
// aucune relecture des partants ni des rapports, curseur intact. Terrain
// absent au PMU = '' (vérifié, pas à reprendre), NULL = pas encore complété.
export async function completerTerrain(db, maxJours = 4) {
  await prepQuinteHisto(db);
  const jours = ((await db.prepare(
    `SELECT DISTINCT jour FROM qh_courses WHERE terrain IS NULL AND disc IN ('Plat','Obstacle')
     ORDER BY jour DESC LIMIT ?`).bind(maxJours).all()).results) || [];
  let maj = 0;
  for (const { jour } of jours) {
    const prog = await get(`${BASE}/${pmuDate(jour)}`);
    const q = [];
    for (const r of ((prog && prog.programme && prog.programme.reunions) || []).filter((x) => x.pays && x.pays.code === 'FRA')) {
      for (const c of r.courses || []) {
        const t = terrainDe(c);
        q.push(db.prepare('UPDATE qh_courses SET piste = ?, terrain = ?, terrain_val = ? WHERE jour = ? AND reunion = ? AND course = ?')
          .bind(t.piste, t.terrain, t.terrainVal, jour, r.numOfficiel, c.numOrdre));
      }
    }
    // courses du jour absentes du programme relu : marquées vérifiées, pas de boucle
    q.push(db.prepare("UPDATE qh_courses SET terrain = '' WHERE jour = ? AND terrain IS NULL").bind(jour));
    for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
    maj++;
  }
  return maj;
}

// Rattrapage borné, du plus récent vers 2014, point de reprise en base.
export async function avancerQuinteHisto(db, maxJours = 8) {
  await prepQuinteHisto(db);
  const fin = jourMoins(jourParis(0), 1); // hier : la journée finie
  let curseur = (await metaLire(db, 'curseur')) || fin;
  if (curseur > fin) curseur = fin;
  let jours = 0, courses = 0, quintes = 0;
  while (jours < maxJours && curseur >= QH_DEBUT) {
    const deja = await db.prepare('SELECT etat FROM qh_jours WHERE jour = ?').bind(curseur).first();
    if (!deja || deja.etat !== 1) {
      try {
        const r = await aspirerJour(db, curseur);
        courses += r.courses; quintes += r.quintes;
      } catch (e) {
        await db.prepare(`INSERT INTO qh_jours (jour, etat, maj, erreur) VALUES (?, 2, ?, ?)
          ON CONFLICT(jour) DO UPDATE SET etat = 2, maj = excluded.maj, erreur = excluded.erreur`)
          .bind(curseur, Date.now(), String(e && e.message || e).slice(0, 120)).run();
        break; // PMU indisponible : reprise au même jour, rien de sauté
      }
    }
    jours++; curseur = jourMoins(curseur, 1);
    await metaEcrire(db, 'curseur', curseur);
  }
  // en parallèle, sans recommencer : terrain des jours déjà aspirés
  let terrainJours = 0;
  try { terrainJours = await completerTerrain(db, 4); } catch (e) { /* repris au prochain passage */ }
  return { jours, courses, quintes, curseur, terrainJours, termine: curseur < QH_DEBUT };
}

export async function etatQuinteHisto(db) {
  await prepQuinteHisto(db);
  const n = async (sql, ...a) => { try { return (await db.prepare(sql).bind(...a).first()).n || 0; } catch (e) { return 0; } };
  const fin = jourMoins(jourParis(0), 1);
  const totalJours = Math.round((Date.parse(fin + 'T12:00:00Z') - Date.parse(QH_DEBUT + 'T12:00:00Z')) / 86400000) + 1;
  const parDisc = ((await db.prepare('SELECT disc, COUNT(*) AS n, SUM(quinte) AS q FROM qh_courses GROUP BY disc ORDER BY n DESC').all()).results) || [];
  const parAnnee = ((await db.prepare("SELECT substr(jour,1,4) AS annee, COUNT(*) AS n, SUM(quinte) AS q FROM qh_courses GROUP BY annee ORDER BY annee DESC").all()).results) || [];
  return {
    debut: QH_DEBUT, fin, totalJours,
    curseur: (await metaLire(db, 'curseur')) || fin,
    joursFaits: await n('SELECT COUNT(*) AS n FROM qh_jours WHERE etat = 1'),
    joursErreur: await n('SELECT COUNT(*) AS n FROM qh_jours WHERE etat = 2'),
    courses: await n('SELECT COUNT(*) AS n FROM qh_courses'),
    quintes: await n('SELECT COUNT(*) AS n FROM qh_courses WHERE quinte = 1'),
    details: await n('SELECT COUNT(*) AS n FROM qh_courses WHERE detail = 1'),
    partants: await n('SELECT COUNT(*) AS n FROM qh_partants'),
    avecFerrure: await n("SELECT COUNT(*) AS n FROM qh_partants WHERE fer != ''"),
    avecCorde: await n('SELECT COUNT(*) AS n FROM qh_partants WHERE corde IS NOT NULL'),
    avecTerrain: await n("SELECT COUNT(*) AS n FROM qh_courses WHERE terrain IS NOT NULL AND terrain != ''"),
    terrainJoursRestants: await n("SELECT COUNT(DISTINCT jour) AS n FROM qh_courses WHERE terrain IS NULL AND disc IN ('Plat','Obstacle')"),
    avecRapports: await n("SELECT COUNT(*) AS n FROM qh_courses WHERE rapports IS NOT NULL AND rapports != '[]'"),
    premierJour: (await db.prepare('SELECT MIN(jour) AS j FROM qh_courses').first() || {}).j || null,
    dernierJour: (await db.prepare('SELECT MAX(jour) AS j FROM qh_courses').first() || {}).j || null,
    parDisc, parAnnee,
  };
}

// Analyses privées sur les Quinté+ détaillés : ferrure, numéro, cote, recul,
// œillères, et numéro de corde au galop (place à la corde de chaque partant,
// plus sens de la corde de la course) — important pour les arrivées au galop.
export async function analysesQuinteHisto(db, disc = '') {
  await prepQuinteHisto(db);
  const filtre = disc ? ' AND c.disc = ?' : '';
  const args = disc ? [disc] : [];
  const agg = async (expr, extra = '') => ((await db.prepare(
    `SELECT ${expr} AS cle, COUNT(*) AS n,
       SUM(CASE WHEN p.place = 1 THEN 1 ELSE 0 END) AS v,
       SUM(CASE WHEN p.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS top3,
       SUM(CASE WHEN p.place BETWEEN 1 AND 5 THEN 1 ELSE 0 END) AS top5
     FROM qh_partants p JOIN qh_courses c
       ON c.jour = p.jour AND c.reunion = p.reunion AND c.course = p.course
     WHERE c.quinte = 1 AND p.np = 0 ${filtre} ${extra}
     GROUP BY cle ORDER BY cle`).bind(...args).all()).results) || [];
  return {
    ferrure: await agg("CASE WHEN p.fer = '' THEN 'Ferré / non indiqué' ELSE p.fer END"),
    numero: await agg('p.num'),
    cote: await agg(`CASE WHEN p.cote IS NULL THEN 'sans cote' WHEN p.cote < 3 THEN '< 3'
      WHEN p.cote < 5 THEN '3 à 5' WHEN p.cote < 8 THEN '5 à 8' WHEN p.cote < 12 THEN '8 à 12'
      WHEN p.cote < 20 THEN '12 à 20' WHEN p.cote < 40 THEN '20 à 40' ELSE '40 +' END`),
    recul: await agg("CASE WHEN p.recul > 0 THEN 'Au recul' ELSE 'Au premier échelon' END"),
    oeilleres: await agg("CASE WHEN p.oeil != '' THEN 'Avec œillères' ELSE 'Sans œillères' END"),
    corde: await agg(`CASE WHEN p.corde <= 3 THEN 'Corde 1 à 3' WHEN p.corde <= 6 THEN 'Corde 4 à 6'
      WHEN p.corde <= 9 THEN 'Corde 7 à 9' WHEN p.corde <= 12 THEN 'Corde 10 à 12'
      ELSE 'Corde 13 et +' END`, 'AND p.corde IS NOT NULL'),
    cordeNum: await agg('p.corde', 'AND p.corde IS NOT NULL'),
    sensCorde: await agg(`CASE WHEN c.corde = 'G' THEN 'Corde à gauche'
      WHEN c.corde = 'D' THEN 'Corde à droite' ELSE 'Sens non indiqué' END`),
    terrain: await agg("c.terrain", "AND c.terrain IS NOT NULL AND c.terrain != ''"),
    terrainVal: await agg(`CASE WHEN c.terrain_val < 2.5 THEN 'Pénétromètre < 2,5'
      WHEN c.terrain_val < 3.5 THEN 'Pénétromètre 2,5 à 3,5'
      WHEN c.terrain_val < 4.5 THEN 'Pénétromètre 3,5 à 4,5'
      WHEN c.terrain_val < 5.5 THEN 'Pénétromètre 4,5 à 5,5'
      ELSE 'Pénétromètre 5,5 et +' END`, 'AND c.terrain_val IS NOT NULL'),
    piste: await agg("c.piste", "AND c.piste IS NOT NULL AND c.piste != ''"),
  };
}
