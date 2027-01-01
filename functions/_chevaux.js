// Les chevaux (05/12/2026, un membre : « Bruno, tu as oublié l'essentiel : les chevaux ») : une fiche par cheval, dans chaque pays.
// Rien d'inventé : l'historique vient des partants et des places officielles que le site enregistre déjà (an_partants pour la
// France, ai_partants pour l'étranger) ; l'identité et le palmarès complet (courses, victoires, places, gains, origines)
// viennent du programme officiel (PMU, ou ATG pour la Scandinavie), gardés dans ch_fiches à chaque lecture d'une course.
import { cache, get, BASE } from './_pmu.js';
import { assurerNotesCheval, prepNotes } from './_notes_course.js';

const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
// Trot ou Galop (Plat, Obstacle, Haies, Steeple, Cross)
export const famille = (d) => (/trot|ATTELE|MONTE/i.test(d || '') ? 'Trot' : d ? 'Galop' : 'Trot');
const J = (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } };

let _pret = false;
export async function prepChevaux(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ch_fiches (pays TEXT NOT NULL, fam TEXT NOT NULL, nom TEXT NOT NULL, sexe TEXT, age INTEGER, race TEXT, robe TEXT,
      pere TEXT, mere TEXT, prop TEXT, entr TEXT, elev TEXT, musique TEXT, courses INTEGER, victoires INTEGER, places INTEGER,
      gains REAL, gains_an REAL, devise TEXT, jour TEXT, PRIMARY KEY (pays, fam, nom))`),
  ]);
  // 07/12/2026 (fiche du cheval refaite) : père de la mère et casaque portée en course (urlCasaque du PMU)
  // 25/12/2026 (Bruno) : qualification du jeune poulain (jour, hippodrome, réduction, spécialité) — sa fiche Coulisses des Courses
  // est créée dès la qualification, avant sa première course ; ces colonnes survivent aux mises à jour PMU/ATG.
  for (const c of ['pmere TEXT', 'casaque TEXT', 'qjour TEXT', 'qhippo TEXT', 'qred TEXT', 'qspec TEXT']) { try { await db.prepare('ALTER TABLE ch_fiches ADD COLUMN ' + c).run(); } catch (e) { /* déjà là */ } }
  try { await db.prepare('CREATE INDEX IF NOT EXISTS ch_fiches_mere ON ch_fiches (pays, mere)').run(); } catch (e) { /* */ }
  // recherche par nom : un index sur le nom du cheval (France et étranger)
  try { await db.prepare('CREATE INDEX IF NOT EXISTS an_part_cheval ON an_partants (cheval)').run(); } catch (e) { /* table pas encore créée */ }
  try { await db.prepare('CREATE INDEX IF NOT EXISTS ai_part_cheval ON ai_partants (pays, cheval)').run(); } catch (e) { /* table pas encore créée */ }
  _pret = true;
}

// Identité et palmarès d'un partant du PMU (France, Belgique, Allemagne, Pays-Bas, Hong Kong) — gains en centimes au PMU
const SEXE = { MALES: 'Mâle', FEMELLES: 'Femelle', HONGRES: 'Hongre' };
export function fichePmuStmt(db, pays, disc, p, jour) {
  const g = p.gainsParticipant || {};
  return db.prepare(`INSERT INTO ch_fiches (pays, fam, nom, sexe, age, race, robe, pere, mere, prop, entr, elev, musique, courses, victoires, places, gains, gains_an, devise, jour, pmere, casaque)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '€', ?, ?, ?) ON CONFLICT(pays, fam, nom) DO UPDATE SET
    sexe = excluded.sexe, age = excluded.age, race = excluded.race, robe = excluded.robe, pere = excluded.pere, mere = excluded.mere, prop = excluded.prop,
    entr = excluded.entr, elev = excluded.elev, musique = excluded.musique, courses = excluded.courses, victoires = excluded.victoires, places = excluded.places,
    gains = excluded.gains, gains_an = excluded.gains_an, jour = excluded.jour,
    pmere = COALESCE(excluded.pmere, ch_fiches.pmere), casaque = COALESCE(excluded.casaque, ch_fiches.casaque) WHERE excluded.jour >= COALESCE(ch_fiches.jour, '')`)
    .bind(pays, famille(disc), String(p.nom || '').trim(), SEXE[p.sexe] || p.sexe || null, +p.age || null, p.race || null, (p.robe && p.robe.libelleLong) || null,
      p.nomPere || null, p.nomMere || null, p.proprietaire || null, p.entraineur || null, p.eleveur || null, p.musique || null,
      +p.nombreCourses || 0, +p.nombreVictoires || 0, +p.nombrePlaces || 0,
      g.gainsCarriere != null ? Math.round(+g.gainsCarriere) / 100 : null, g.gainsAnneeEnCours != null ? Math.round(+g.gainsAnneeEnCours) / 100 : null, jour,
      p.nomPereMere || null, p.urlCasaque || null);
}

// Fiche d'un jeune poulain qualifié au trot (LeTrot, 25/12/2026, Bruno : « les fiches des jeunes poulains
// qualifiés doivent être mises en ligne automatiquement dans les Coulisses des Courses »). Créée dès le résultat de qualification,
// avant toute course : origines et entraîneur connus, aucune carrière ni gain inventés (courses 0, gains NULL).
// Ne écrase jamais une fiche plus riche issue des courses : on ne remplit que les cases vides, et l'âge /
// l'entraîneur ne sont repris que si la fiche n'a pas été rafraîchie depuis (jour <= qualification, pas encore couru).
// La fiche PMU ultérieure (jour >=) complète ensuite normalement, qualification conservée.
const SEXE_Q = { M: 'Mâle', F: 'Femelle', H: 'Hongre' };
export function ficheQualifStmt(db, c, s) {
  const nom = String(c.nom || '').toUpperCase().trim();
  const maj = `COALESCE(ch_fiches.courses, 0) = 0 AND excluded.qjour >= COALESCE(ch_fiches.qjour, '') AND COALESCE(ch_fiches.jour, '') <= excluded.qjour`;
  return db.prepare(`INSERT INTO ch_fiches (pays, fam, nom, sexe, age, pere, mere, entr, courses, victoires, places, gains, gains_an, devise, jour, pmere, qjour, qhippo, qred, qspec)
    VALUES ('FR', 'Trot', ?, ?, ?, ?, ?, ?, 0, 0, 0, NULL, NULL, '€', ?, ?, ?, ?, ?, ?) ON CONFLICT(pays, fam, nom) DO UPDATE SET
    sexe = COALESCE(ch_fiches.sexe, excluded.sexe),
    age = CASE WHEN ${maj} THEN excluded.age ELSE ch_fiches.age END,
    pere = COALESCE(ch_fiches.pere, excluded.pere), mere = COALESCE(ch_fiches.mere, excluded.mere),
    pmere = COALESCE(ch_fiches.pmere, excluded.pmere),
    entr = CASE WHEN ${maj} THEN COALESCE(excluded.entr, ch_fiches.entr) ELSE COALESCE(ch_fiches.entr, excluded.entr) END,
    qjour = CASE WHEN excluded.qjour >= COALESCE(ch_fiches.qjour, '') THEN excluded.qjour ELSE ch_fiches.qjour END,
    qhippo = CASE WHEN excluded.qjour >= COALESCE(ch_fiches.qjour, '') THEN excluded.qhippo ELSE ch_fiches.qhippo END,
    qred = CASE WHEN excluded.qjour >= COALESCE(ch_fiches.qjour, '') THEN excluded.qred ELSE ch_fiches.qred END,
    qspec = CASE WHEN excluded.qjour >= COALESCE(ch_fiches.qjour, '') THEN excluded.qspec ELSE ch_fiches.qspec END`)
    .bind(nom, SEXE_Q[c.sexe] || c.sexe || null, +c.age || null,
      String(c.pere || '').toUpperCase().trim() || null, String(c.mere || '').toUpperCase().trim() || null, c.entr || null,
      s.jour, String(c.pm || '').toUpperCase().trim() || null, s.jour, s.hippo || null, c.red || null, c.spec || null);
}

// Identité et palmarès d'un partant ATG (Suède, Finlande, Norvège, Danemark) — 07/12/2026.
// ATG donne l'âge, le sexe, la robe, le père, la mère et le père de la mère, le propriétaire, l'éleveur et la carrière
// (gains en öre : /100 = couronnes suédoises). Places = 2e et 3e (comme le PMU, sans les victoires). Pas d'image de casaque chez ATG.
const SEXE_ATG = { mare: 'Femelle', stallion: 'Mâle', gelding: 'Hongre' };
// robes en suédois / norvégien / danois → français (sinon le mot d'origine)
const ROBE_ATG = { svart: 'noir', sort: 'noir', brun: 'bai', 'mörkbrun': 'bai brun', 'mørkbrun': 'bai brun', fux: 'alezan', rød: 'alezan', 'mörk fux': 'alezan brûlé', skimmel: 'gris', 'grå': 'gris', gulbrun: 'isabelle' };
export function ficheAtgStmt(db, pays, disc, st, jour) {
  const h = st.horse || {}, L = (h.statistics && h.statistics.life) || {}, pl = L.placement || {}, an = String(jour).slice(0, 4);
  const Y = (h.statistics && h.statistics.years && h.statistics.years[an]) || null, pd = h.pedigree || {}, tr = h.trainer || {};
  const nomTr = [tr.firstName, tr.lastName].filter(Boolean).join(' ') || null;
  return db.prepare(`INSERT INTO ch_fiches (pays, fam, nom, sexe, age, race, robe, pere, mere, prop, entr, elev, musique, courses, victoires, places, gains, gains_an, devise, jour, pmere, casaque)
    VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'SEK', ?, ?, NULL) ON CONFLICT(pays, fam, nom) DO UPDATE SET
    sexe = excluded.sexe, age = excluded.age, robe = excluded.robe, pere = excluded.pere, mere = excluded.mere, prop = excluded.prop, entr = excluded.entr,
    elev = excluded.elev, courses = excluded.courses, victoires = excluded.victoires, places = excluded.places, gains = excluded.gains, gains_an = excluded.gains_an,
    devise = excluded.devise, jour = excluded.jour, pmere = COALESCE(excluded.pmere, ch_fiches.pmere) WHERE excluded.jour >= COALESCE(ch_fiches.jour, '')`)
    .bind(pays, famille(disc), String(h.name || '').trim(), SEXE_ATG[h.sex] || h.sex || null, +h.age || null, h.color ? ROBE_ATG[String(h.color).toLowerCase()] || h.color : null,
      (pd.father && pd.father.name) || null, (pd.mother && pd.mother.name) || null, (h.owner && h.owner.name) || null, nomTr, (h.breeder && h.breeder.name) || null,
      L.starts != null ? +L.starts : null, +pl['1'] || 0, (+pl['2'] || 0) + (+pl['3'] || 0),
      L.earnings != null ? Math.round(+L.earnings) / 100 : null, Y && Y.earnings != null ? Math.round(+Y.earnings) / 100 : null, jour,
      (pd.grandfather && pd.grandfather.name) || null);
}

// ---------- Détail des courses (06/12/2026, Bruno : « comme ZEturf ») ----------
// Pour chaque course enregistrée : attelé/monté/plat…, distance, corde, piste, ferrure, recul et réduction kilométrique
// (chrono), lus dans le programme et les partants officiels du PMU. Rien d'inventé : une case vide = le PMU ne l'a pas donnée.
const SPEC = { ATTELE: 'Attelé', MONTE: 'Monté', PLAT: 'Plat', HAIE: 'Haies', STEEPLECHASE: 'Steeple', CROSS: 'Cross' };
const PISTE = { HERBE: 'Herbe', SABLE: 'Sable', CENDREE: 'Cendrée', PSF: 'PSF', FIBRE: 'Fibre', MACHEFER: 'Mâchefer', POUZZOLANE: 'Pouzzolane', GAZON: 'Herbe' };
export const FER = { DEFERRE_ANTERIEURS_POSTERIEURS: 'D4', DEFERRE_ANTERIEURS: 'DA', DEFERRE_POSTERIEURS: 'DP', PROTEGE_ANTERIEURS_POSTERIEURS: 'P4', PROTEGE_ANTERIEURS: 'PA',
  PROTEGE_POSTERIEURS: 'PP', PROTEGE_ANTERIEURS_DEFERRE_POSTERIEURS: 'PA DP', DEFERRE_ANTERIEURS_PROTEGE_POSTERIEURS: 'DA PP' };
const cap = (x) => { x = String(x || '').replace(/_/g, ' ').toLowerCase(); return x ? x.charAt(0).toUpperCase() + x.slice(1) : ''; };
export function infosCourse(c) {
  const pen = c.penetrometre && c.penetrometre.intitule ? String(c.penetrometre.intitule) : '';
  return { dist: +c.distance || null, spec: SPEC[c.discipline] || cap(c.discipline) || null,
    corde: c.corde === 'CORDE_GAUCHE' ? 'G' : c.corde === 'CORDE_DROITE' ? 'D' : null,
    piste: [c.typePiste ? PISTE[c.typePiste] || cap(c.typePiste) : '', pen].filter(Boolean).join(' · ') || null };
}
export function infosPartant(p, dist) {
  return { fer: p.deferre ? FER[p.deferre] || null : null, rk: +p.reductionKilometrique || null, tps: +p.tempsObtenu || null,
    recul: p.handicapDistance && dist && +p.handicapDistance > dist ? +p.handicapDistance - dist : 0 };
}
// Programme d'un jour passé : gardé en mémoire (le rattrapage va jour par jour), sinon le cache même expiré, sinon le PMU
// (sans le garder : 300 programmes de 400 Ko n'ont rien à faire dans la base)
const _prog = { d: null, p: null };
export async function programmeJour(db, d) {
  if (_prog.d === d) return _prog.p;
  let p = null;
  const r = await db.prepare('SELECT data FROM pmu_cache WHERE cle = ?').bind('prog-' + d).first();
  if (r) p = J(r.data, null);
  if (!p) p = await get(`${BASE}/${d}`);
  _prog.d = d; _prog.p = p;
  return p;
}
// Lit le détail d'une course déjà courue et le range dans an_partants (det = 1 dans an_courses)
export async function detailsCourse(db, jour, reunion, course) {
  const d = pmuDate(jour);
  const prog = await programmeJour(db, d);
  const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === reunion);
  const c = reu && (reu.courses || []).find((k) => k.numOrdre === course);
  const q = [];
  if (c) {
    const ic = infosCourse(c);
    const parts = await get(`${BASE}/${d}/R${reunion}/C${course}/participants`);
    for (const p of (parts && parts.participants) || []) {
      const ip = infosPartant(p, ic.dist);
      q.push(db.prepare('UPDATE an_partants SET dist = ?, spec = ?, corde = ?, piste = ?, fer = ?, rk = ?, tps = ?, recul = ? WHERE jour = ? AND reunion = ? AND course = ? AND num = ?')
        .bind(ic.dist, ic.spec, ic.corde, ic.piste, ip.fer, ip.rk, ip.tps, ip.recul, jour, reunion, course, p.numPmu));
    }
  }
  q.push(db.prepare('UPDATE an_courses SET det = 1 WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, reunion, course));
  for (let i = 0; i < q.length; i += 60) await db.batch(q.slice(i, i + 60));
}

// Les 5 dernières courses que donne le PMU (performances détaillées), même d'avant 2026
const parisISO = (ms) => new Date(ms).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
async function perfsPmu(db, x, nom) {
  const d = pmuDate(x.jour);
  const P = await cache(db, `perf-${d}-R${x.reunion}C${x.course}`, x.jour < jourParis(0) ? 7 * 86400 : 3 * 3600,
    () => get(`https://online.turfinfo.api.pmu.fr/rest/client/61/programme/${d}/R${x.reunion}/C${x.course}/performances-detaillees/pretty`));
  const me = ((P && P.participants) || []).find((y) => String(y.nomCheval || '').trim() === nom);
  return ((me && me.coursesCourues) || []).map((k) => {
    const m = (k.participants || []).find((y) => y.itsHim) || {}, pl = m.place || {};
    const hip = typeof k.hippodrome === 'string' ? k.hippodrome : (k.hippodrome && (k.hippodrome.libelleCourt || k.hippodrome.libelleLong)) || '';
    return { jour: k.date ? parisISO(+k.date) : null, hippo: hip, prix: k.nomPrix || '', spec: SPEC[k.discipline] || cap(k.discipline) || null,
      dist: +m.distanceParcourue || +k.distance || null, corde: m.corde || null, partants: +k.nbParticipants || null,
      place: pl.place != null ? +pl.place : 0, statut: pl.place != null ? '' : (pl.rawValue || ''), jockey: m.nomJockey || '', rk: +m.reductionKilometrique || null, pmu: true };
  }).filter((k) => k.jour);
}

// Fiche d'un cheval français : historique + identité (lue au PMU si on ne l'a pas encore)
async function ficheFR(db, nom, fam) {
  const lire = async () => ((await db.prepare(`SELECT x.jour, x.reunion, x.course, x.num, x.hippo, x.prix, x.disc, x.place, x.entr, x.monte, x.elev, x.ecurie,
      x.dist, x.spec, x.corde, x.piste, x.fer, x.rk, x.tps, x.recul,
      (SELECT COUNT(*) FROM an_partants y WHERE y.jour = x.jour AND y.reunion = x.reunion AND y.course = x.course AND y.place IS NOT NULL) AS nb_partants,
      e.nom AS entraineur, m.nom AS jockey FROM an_partants x LEFT JOIN an_pros e ON e.id = x.entr LEFT JOIN an_pros m ON m.id = x.monte
      WHERE x.cheval = ? ORDER BY x.jour DESC, x.reunion, x.course LIMIT 200`).bind(nom).all()).results || [])
    .filter((x) => !fam || famille(x.disc) === fam);
  let H = await lire();
  if (!H.length) {
    // Poulain seulement qualifié, jamais couru (25/12/2026) : sa fiche Coulisses des Courses existe quand même,
    // créée à la qualification. Origines, entraîneur et qualification, aucune fausse carrière.
    const noms = [...new Set([nom, nom.toUpperCase()])];
    let id = null;
    for (const n of noms) {
      id = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(fam || 'Trot', n).first();
      if (id) { nom = n; break; }
    }
    if (!id || !id.qjour) return null;
    id = { ...id };
    // âge donné le jour de la qualification : au trot, un an de plus chaque 1er janvier
    if (id.age && (id.jour || '') <= id.qjour) id.age += Math.max(0, +jourParis(0).slice(0, 4) - +id.qjour.slice(0, 4));
    let fratrie = [], entrId = null;
    if (id.mere) { try { fratrie = (await db.prepare(`SELECT nom, fam, sexe, age, pere, courses, victoires, gains FROM ch_fiches WHERE pays = 'FR' AND mere = ? AND nom != ? ORDER BY gains DESC LIMIT 12`).bind(id.mere, nom).all()).results || []; } catch (e) { /* */ } }
    if (id.entr) { try { const r = await db.prepare("SELECT id FROM an_pros WHERE type = 'entraineur' AND nom = ? COLLATE NOCASE ORDER BY partants DESC LIMIT 1").bind(id.entr).first(); entrId = r && r.id || null; } catch (e) { /* annuaire pas encore là */ } }
    return { pays: 'FR', nom, fam: fam || 'Trot', identite: id, record: {}, casaque: id.casaque || null, habituel: null, fratrie,
      qualification: { jour: id.qjour, hippo: id.qhippo, red: id.qred, spec: id.qspec },
      pros: { entr: id.entr ? { id: entrId, nom: id.entr } : null, elev: null, ecurie: null }, prochaines: [], courses: [] };
  }
  // détail pas encore lu (courses d'avant le 06/12/2026) : on le lit tout de suite pour ses 8 dernières courses
  const manque = H.filter((x) => x.place !== null && x.dist == null).slice(0, 8);
  if (manque.length) {
    try { await Promise.all(manque.map((x) => detailsCourse(db, x.jour, x.reunion, x.course))); H = await lire(); } catch (e) { /* à la prochaine visite */ }
  }
  const f = fam || famille(H[0].disc);
  let id = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(f, nom).first();
  // identité absente ou ancienne : relue dans les partants de sa dernière course (gardés en cache)
  if (!id || (id.jour || '') < H[0].jour || (!id.casaque && !id.pmere)) {
    try {
      const x = H[0], d = pmuDate(x.jour);
      const parts = await cache(db, `part-${d}-R${x.reunion}C${x.course}`, x.jour < jourParis(0) ? 86400 : 600, () => get(`${BASE}/${d}/R${x.reunion}/C${x.course}/participants`));
      const p = ((parts && parts.participants) || []).find((y) => String(y.nom || '').trim() === nom);
      if (p) { await fichePmuStmt(db, 'FR', x.disc, p, x.jour).run(); id = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(f, nom).first(); }
    } catch (e) { /* identité à la prochaine visite */ }
  }
  // 07/12/2026 (Bruno : « sa dernière course n'est pas encore à jour concernant les gains ») : le palmarès du PMU est celui
  // d'AVANT la course où on l'a lu. On y ajoute les courses courues depuis, avec les allocations officielles du programme
  // (montantOffert1er … 5eme ; au trot 6e et 7e = 2 % et 1 % de l'allocation, barème officiel). Places au trot : 2e à 7e (comme le PMU).
  if (id) {
    const apres = H.filter((x) => x.place !== null && x.jour >= (id.jour || '')).reverse();
    if (apres.length) {
      id = { ...id, ajout: [] };
      for (const x of apres) {
        let g = null;
        try {
          const prog = await programmeJour(db, pmuDate(x.jour));
          const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === x.reunion);
          const c = reu && (reu.courses || []).find((k) => k.numOrdre === x.course);
          const p = +x.place;
          if (c && p >= 1 && p <= 5) g = +c['montantOffert' + (p === 1 ? '1er' : p + 'eme')] || 0;
          else if (c && famille(x.disc) === 'Trot' && (p === 6 || p === 7)) g = Math.round((+c.montantTotalOffert || +c.montantPrix || 0) * (p === 6 ? 0.02 : 0.01));
          else if (c) g = 0;
        } catch (e) { /* programme indisponible : gains de cette course à la prochaine visite */ }
        id.courses = (id.courses || 0) + 1;
        if (+x.place === 1) id.victoires = (id.victoires || 0) + 1;
        else if (famille(x.disc) === 'Trot' && x.place >= 2 && x.place <= 7) id.places = (id.places || 0) + 1;
        if (g) { id.gains = (id.gains || 0) + g; if (x.jour.slice(0, 4) === jourParis(0).slice(0, 4)) id.gains_an = (id.gains_an || 0) + g; }
        id.ajout.push({ jour: x.jour, hippo: x.hippo, place: x.place, gains: g });
      }
    }
  }
  const auj = jourParis(0);
  // les 5 dernières courses du PMU : celles qu'on n'a pas (avant 2026), et le chrono quand le nôtre manque
  let pmu = [];
  try { pmu = await perfsPmu(db, H[0], nom); } catch (e) { /* PMU indisponible */ }
  const nos = H.filter((x) => x.place !== null);
  const avant = pmu.filter((k) => !nos.some((x) => x.jour === k.jour));
  pmu.forEach((k) => { const x = nos.find((y) => y.jour === k.jour); if (x && !x.rk && k.rk) x.rk = k.rk; });
  const courses = nos.map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, r: x.reunion, c: x.course, num: x.num, place: x.place, disc: x.disc, jockey: x.jockey, monte: x.monte, entraineur: x.entraineur, entr: x.entr,
    spec: x.spec, dist: x.dist, corde: x.corde, piste: x.piste, fer: x.fer, rk: x.rk, recul: x.recul, partants: x.nb_partants || null }))
    .concat(avant.map((k) => ({ jour: k.jour, hippo: k.hippo, prix: k.prix, place: k.place, statut: k.statut, jockey: k.jockey, spec: k.spec, dist: k.dist, corde: k.corde, rk: k.rk, partants: k.partants, pmu: true })))
    .sort((a, b) => (a.jour < b.jour ? 1 : a.jour > b.jour ? -1 : 0));
  // 12/12/2026 (Bruno) : la cote au départ de chaque course, gardée par le site depuis le 01/11/2026 (table etude_cotes)
  try {
    const avecRC = courses.filter((x) => x.r && x.c && x.num && x.jour >= '2026-11-01').slice(0, 60);
    if (avecRC.length) {
      const jours = [...new Set(avecRC.map((x) => x.jour))];
      const C = (await db.prepare(`SELECT jour, r, c, cotes FROM etude_cotes WHERE jour IN (${jours.map(() => '?').join(',')})`).bind(...jours).all()).results || [];
      const M = new Map(C.map((k) => [k.jour + '|' + k.r + '|' + k.c, k.cotes]));
      for (const x of avecRC) {
        const t = M.get(x.jour + '|' + x.r + '|' + x.c); if (!t) continue;
        const v = (JSON.parse(t) || {})[x.num]; const cote = v && (v[0] != null ? v[0] : v[1]);
        if (cote) x.cote = cote;
      }
    }
  } catch (e) { /* cotes pas encore enregistrées */ }
  // 28/12/2026 (Bruno) : le commentaire détaillé de ses 5 dernières courses —
  // parcours, effort, fin de course — lu et gardé par course, jamais inventé.
  await assurerNotesCheval(db, nom, courses).catch(() => {});
  // meilleure réduction kilométrique connue (trot), par attelé et par monté
  const record = {};
  courses.forEach((x) => { if (x.rk && x.spec && (!record[x.spec] || x.rk < record[x.spec].rk)) record[x.spec] = { rk: x.rk, jour: x.jour, hippo: x.hippo, dist: x.dist }; });
  // casaque : celle portée à sa dernière course (PMU) ; sinon celle de son écurie dans l'annuaire
  let casaque = id && id.casaque || null;
  const ec = H.find((x) => x.ecurie);
  if (!casaque && ec) { try { const r = await db.prepare('SELECT casaque FROM an_pros WHERE id = ?').bind(ec.ecurie).first(); casaque = r && r.casaque || null; } catch (e) { /* */ } }
  // driver / jockey habituel : le plus souvent en selle sur ses 10 dernières courses
  const nb = new Map();
  H.slice(0, 10).forEach((x) => { if (x.monte && x.jockey) { const o = nb.get(x.monte) || { id: x.monte, nom: x.jockey, n: 0 }; o.n++; nb.set(x.monte, o); } });
  const habituel = [...nb.values()].sort((a, b) => b.n - a.n)[0] || null;
  // frères et sœurs : les chevaux de la même mère que le site connaît
  let fratrie = [];
  if (id && id.mere) {
    try { fratrie = (await db.prepare(`SELECT nom, fam, sexe, age, pere, courses, victoires, gains FROM ch_fiches WHERE pays = 'FR' AND mere = ? AND nom != ? ORDER BY gains DESC LIMIT 12`).bind(id.mere, nom).all()).results || []; } catch (e) { /* */ }
  }
  return {
    pays: 'FR', nom, fam: f, identite: id || null, record, casaque, habituel, fratrie,
    qualification: id && id.qjour ? { jour: id.qjour, hippo: id.qhippo, red: id.qred, spec: id.qspec } : null,
    pros: { entr: H.find((x) => x.entr) ? { id: H.find((x) => x.entr).entr, nom: H.find((x) => x.entr).entraineur } : null,
      elev: H.find((x) => x.elev) ? { id: H.find((x) => x.elev).elev } : null, ecurie: H.find((x) => x.ecurie) ? { id: H.find((x) => x.ecurie).ecurie } : null },
    prochaines: H.filter((x) => x.place === null && x.jour >= auj).reverse().map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, r: x.reunion, c: x.course, num: x.num, jockey: x.jockey, monte: x.monte })),
    courses,
  };
}

// Fiche d'un cheval étranger (ATG ou PMU)
async function ficheInt(db, pays, nom, fam) {
  const H = ((await db.prepare(`SELECT x.rid, x.jour, x.hippo, x.course, x.num, x.prix, x.disc, x.place, x.entr, x.monte, x.elev, x.ecurie, x.musique, x.stats,
      e.nom AS entraineur, m.nom AS jockey, l.nom AS eleveur FROM ai_partants x LEFT JOIN ai_pros e ON e.id = x.entr LEFT JOIN ai_pros m ON m.id = x.monte LEFT JOIN ai_pros l ON l.id = x.elev
      WHERE x.pays = ? AND x.cheval = ? ORDER BY x.jour DESC, x.rid LIMIT 200`).bind(pays, nom).all()).results || [])
    .filter((x) => !fam || famille(x.disc) === fam);
  if (!H.length) return null;
  const f = fam || famille(H[0].disc);
  let id = await db.prepare('SELECT * FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(pays, f, nom).first();
  if (!id) {
    // ATG : carrière du cheval (courses, victoires, places) d'après ses derniers chiffres
    const st = J(H[0].stats, {}) || {}, ch = st.ch || null;
    id = { pays, fam: f, nom, musique: H[0].musique || null, courses: ch ? ch.c : null, victoires: ch ? ch.v : null, places: ch ? ch.p : null,
      gains: null, gains_an: null, gpc: st.gpc || null, entr: H[0].entraineur || null, elev: H[0].eleveur || null };
  }
  const auj = jourParis(0);
  // 07/12/2026 : comme en France — driver/jockey habituel et frères et sœurs (même mère, même pays)
  const nb = new Map();
  H.slice(0, 10).forEach((x) => { if (x.monte && x.jockey) { const o = nb.get(x.monte) || { id: x.monte, nom: x.jockey, n: 0 }; o.n++; nb.set(x.monte, o); } });
  const habituel = [...nb.values()].sort((a, b) => b.n - a.n)[0] || null;
  let fratrie = [];
  if (id && id.mere) { try { fratrie = (await db.prepare('SELECT nom, fam, sexe, age, pere, courses, victoires, gains, devise FROM ch_fiches WHERE pays = ? AND mere = ? AND nom != ? ORDER BY gains DESC LIMIT 12').bind(pays, id.mere, nom).all()).results || []; } catch (e) { /* */ } }
  return {
    pays, nom, fam: f, identite: id, casaque: (id && id.casaque) || null, habituel, fratrie,
    pros: { entr: H.find((x) => x.entr) ? { id: H.find((x) => x.entr).entr, nom: H.find((x) => x.entr).entraineur } : null, elev: H.find((x) => x.elev) ? { id: H.find((x) => x.elev).elev, nom: H.find((x) => x.elev).eleveur } : null,
      ecurie: H.find((x) => x.ecurie) ? { id: H.find((x) => x.ecurie).ecurie } : null },
    prochaines: H.filter((x) => (x.place === null) && x.jour >= auj).reverse().map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, c: x.course, num: x.num, rid: x.rid, jockey: x.jockey, monte: x.monte })),
    courses: H.filter((x) => x.place !== null).map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, c: x.course, num: x.num, place: x.place, disc: x.disc, rid: x.rid, jockey: x.jockey, monte: x.monte, entraineur: x.entraineur, entr: x.entr })),
  };
}

// Aperçu au survol d'un cheval (28/12/2026, Bruno) : le commentaire de ses
// 5 dernières courses. Les notes gardées sont relues en base ; celles qui
// manquent sont lues et gardées comme sur la fiche complète (31/12/2026,
// Bruno : les partants du jour dont les dernières sorties datent de
// plusieurs semaines n'avaient aucun passé lisible, les notes n'étant
// fabriquées que pour la veille et à l'ouverture d'une fiche). Chaque
// course lue remplit les notes de tous ses partants en une fois, donc le
// passé se complète au fil des consultations. Si le parcours d'une sortie
// reste illisible, on donne les faits officiels, sans rien inventer.
// « remplir » (29/12/2026) reste accepté pour « Comment ils ont couru ».
export async function apercuCheval(db, nom, fam, remplir) {
  nom = String(nom || '').trim(); if (!nom) return null;
  // 29/12/2026 (Bruno) : le compte rendu manquait dans le course par course.
  // Les partants du jour arrivent en « Fashion Monger » ou « PATTON (SWE) »,
  // la base garde « FASHION MONGER » : on cherche sans la casse ni le pays.
  const nomBase = nom.replace(/\s*\([A-Z]{2,3}\)\s*$/, '').toUpperCase();
  fam = fam === 'Trot' || fam === 'Galop' ? fam : null;
  await prepNotes(db).catch(() => {});
  let rows = [];
  try {
    rows = ((await db.prepare(`SELECT x.jour, x.reunion, x.course, x.hippo, x.prix, x.disc, x.place, x.num, x.dist, x.spec, x.fer, x.rk, x.recul,
        (SELECT COUNT(*) FROM an_partants y WHERE y.jour = x.jour AND y.reunion = x.reunion AND y.course = x.course AND y.place IS NOT NULL) AS partants,
        n.texte AS note
      FROM an_partants x
      LEFT JOIN notes_chevaux n ON n.jour = x.jour AND n.reunion = x.reunion AND n.course = x.course AND n.num = x.num
      WHERE x.cheval = ? AND x.place IS NOT NULL
      ORDER BY x.jour DESC, x.reunion, x.course LIMIT 30`).bind(nomBase).all()).results || [])
      .filter((x) => !fam || famille(x.disc) === fam).slice(0, 5);
  } catch (e) { rows = []; }
  // « remplir » (« Comment ils ont couru », demandé pour chaque cheval de la
  // synthèse dès l'ouverture de la course) ne lit que la dernière course ;
  // l'aperçu d'un cheval regardé remplit ses cinq dernières courses.
  const manquantes = rows.filter((x) => !x.note && (!remplir || x === rows[0]));
  if (rows.length) {
    const cibles = rows.map((x) => ({ jour: x.jour, r: x.reunion, c: x.course, num: x.num,
      place: x.place, hippo: x.hippo || '', prix: x.prix || '', partants: x.partants, dist: x.dist, spec: x.spec, fer: x.fer, rk: x.rk, recul: x.recul, ligne: x }));
    await assurerNotesCheval(db, nomBase, cibles).catch(() => {});
    for (const cible of cibles) if (cible.note) cible.ligne.note = cible.note;
  }
  return { nom, courses: rows.map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix,
    place: x.place, partants: x.partants || null, note: x.note || '' })) };
}

export async function ficheCheval(db, pays, nom, fam) {
  await prepChevaux(db);
  nom = String(nom || '').trim(); if (!nom) return null;
  fam = fam === 'Trot' || fam === 'Galop' ? fam : null;
  return pays === 'FR' ? ficheFR(db, nom, fam) : ficheInt(db, pays, nom, fam);
}

// Annuaire des chevaux : recherche par le début du nom, ou les derniers gagnants (deux derniers jours)
export async function listeChevaux(db, pays, q, fam) {
  await prepChevaux(db);
  q = String(q || '').trim().slice(0, 40);
  const famOk = (d) => !fam || famille(d) === fam;
  let L;
  if (pays === 'FR') {
    if (q) {
      const motif = q.toUpperCase().replace(/[*?[\]]/g, '') + '*';
      L = (await db.prepare(`SELECT cheval AS nom, MAX(disc) AS disc, COUNT(*) AS n, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS v,
        SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS p, MAX(jour) AS dernier FROM an_partants WHERE cheval GLOB ? GROUP BY cheval, disc ORDER BY dernier DESC LIMIT 120`).bind(motif).all()).results || [];
    } else {
      L = (await db.prepare(`SELECT cheval AS nom, disc, hippo, prix, jour AS dernier, 1 AS v FROM an_partants WHERE jour >= ? AND place = 1 ORDER BY jour DESC, reunion DESC, course DESC LIMIT 120`)
        .bind(jourParis(-2)).all()).results || [];
    }
  } else if (q) {
    L = (await db.prepare(`SELECT cheval AS nom, MAX(disc) AS disc, COUNT(*) AS n, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS v,
      SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS p, MAX(jour) AS dernier FROM ai_partants WHERE pays = ? AND cheval LIKE ? GROUP BY cheval, disc ORDER BY dernier DESC LIMIT 120`)
      .bind(pays, q.replace(/[%_]/g, '') + '%').all()).results || [];
  } else {
    L = (await db.prepare(`SELECT cheval AS nom, disc, hippo, prix, jour AS dernier, 1 AS v FROM ai_partants WHERE pays = ? AND rid >= ? AND place = 1 ORDER BY rid DESC LIMIT 120`)
      .bind(pays, jourParis(-2)).all()).results || [];
  }
  // un cheval = son nom dans une famille (Trot / Galop) : les lignes Plat et Obstacle d'un même galopeur sont réunies
  const M = new Map();
  for (const x of L) {
    if (!x.nom || !famOk(x.disc)) continue;
    const k = famille(x.disc) + '|' + x.nom, o = M.get(k);
    if (!o) M.set(k, { ...x, fam: famille(x.disc) });
    else if (q) { o.n += x.n; o.v += x.v; o.p += x.p; if (x.dernier > o.dernier) o.dernier = x.dernier; }
  }
  // 25/12/2026 : les poulains seulement qualifiés ont une fiche mais aucun partant — la recherche les trouve aussi.
  if (pays === 'FR' && q) {
    try {
      const motif = q.toUpperCase().replace(/[*?[\]]/g, '') + '*';
      const F = (await db.prepare(`SELECT nom, fam, jour AS dernier, qjour, qhippo, courses FROM ch_fiches
        WHERE pays = 'FR' AND nom GLOB ? ORDER BY jour DESC LIMIT 60`).bind(motif).all()).results || [];
      for (const x of F) {
        if (!x.nom || (fam && x.fam !== fam) || M.has(x.fam + '|' + x.nom)) continue;
        M.set(x.fam + '|' + x.nom, { nom: x.nom, fam: x.fam, disc: x.fam, dernier: x.dernier, qjour: x.qjour, qhippo: x.qhippo, n: 0, v: 0, p: 0 });
      }
    } catch (e) { /* fiches pas encore créées */ }
  }
  return { pays, q, recherche: !!q, chevaux: [...M.values()].sort((a, b) => (b.dernier > a.dernier ? 1 : b.dernier < a.dernier ? -1 : 0)).slice(0, 60) };
}
