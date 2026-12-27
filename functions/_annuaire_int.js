// Annuaire international des Coulisses des Courses (05/12/2026) : un annuaire par pays, jamais mélangé avec la France.
// Premier pays : la Suède (SE), à partir du programme public d'ATG (partants, entraîneurs, drivers, propriétaires,
// éleveurs, résultats officiels). Même règles que l'annuaire français (functions/_annuaire.js) :
// - rien d'inventé : nom, discipline, chevaux vus au départ, places officielles, liens entraîneur/écurie ;
// - écuries : seulement les noms de société ou d'écurie (AB, HB, Stall, Stuteri…), pas les particuliers ;
// - un pro peut faire retirer sa fiche (colonne masque) ;
// - programme d'un jour relu au plus toutes les 12 heures, puis quelques courses à chaque appel (quota Cloudflare).
// Les identifiants sont ceux du pays (ex. « se-ent-9025 » = entraîneur n° 9025 chez ATG) : deux homonymes ne se mélangent pas.
import { cache, get, BASE, rangDe, groupesArrivee } from './_pmu.js';
import { prepChevaux, fichePmuStmt, ficheAtgStmt } from './_chevaux.js';

export const PAYS = {
  SE: { nom: 'Suède', nomLocal: 'Sverige', drapeau: '🇸🇪', source: 'ATG', atg: 'SE' },
  // Finlande (05/12/2026) : les courses finlandaises que publie ATG (Vermo et les grandes réunions). ATG n'y donne ni
  // numéro de pro ni éleveur : la fiche est repérée par le nom (« fi-ent-pekka-korpi »), et il n'y a pas d'éleveurs.
  FI: { nom: 'Finlande', nomLocal: 'Suomi', drapeau: '🇫🇮', source: 'ATG', atg: 'FI' },
  // Norvège et Danemark (05/12/2026) : les courses norvégiennes (Bjerke…) et danoises (Århus, Odense…) que publie ATG
  NO: { nom: 'Norvège', nomLocal: 'Norge', drapeau: '🇳🇴', source: 'ATG', atg: 'NO' },
  DK: { nom: 'Danemark', nomLocal: 'Danmark', drapeau: '🇩🇰', source: 'ATG', atg: 'DK' },
  // Belgique (05/12/2026) : les réunions belges (Mons…) que publie le PMU (pays BEL). Course codée « jour_9RR_C »
  // (ex. Mons en R5 → « 2026-12-06_905_3 ») ; pros repérés par leur nom (« be-ent-daniel-moes ») ; musique du PMU.
  BE: { nom: 'Belgique', nomLocal: 'Belgique', drapeau: '🇧🇪', source: 'PMU', pmu: 'BEL' },
  // Allemagne et Pays-Bas (05/12/2026) : les réunions de trot que reprend le PMU (Gelsenkirchen, Berlin, Munich… ; Wolvega, Duindigt).
  // Galop allemand ajouté le 05/12/2026 avec la synthèse galop.
  DE: { nom: 'Allemagne', nomLocal: 'Deutschland', drapeau: '🇩🇪', source: 'PMU', pmu: 'DEU' },
  NL: { nom: 'Pays-Bas', nomLocal: 'Nederland', drapeau: '🇳🇱', source: 'PMU', pmu: 'NLD', trot: true },
  // Hong Kong (05/12/2026) : Sha Tin et Happy Valley, galop, reprises par le PMU ; synthèse adaptée au galop (poids, corde, jockey)
  HK: { nom: 'Hong Kong', nomLocal: 'Hong Kong', drapeau: '🇭🇰', source: 'PMU', pmu: 'HKG' },
};
// Course belge : numéro d'hippodrome ≥ 900 dans l'identifiant de course (900 + numéro de réunion PMU)
// Synthèse « par les chiffres » : 4 chevaux au plus, comme le pronostic statistique de la France (05/12/2026)
export const NBS = 4;
export const estRidPmu = (rid) => +String(rid || '').split('_')[1] >= 900;
const ATG = 'https://www.atg.se/services/racinginfo/v1/api';

let _pret = false;
export async function prepInt(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ai_pros (id TEXT PRIMARY KEY, pays TEXT NOT NULL, type TEXT NOT NULL, nom TEXT NOT NULL, disc TEXT,
      lieu TEXT, premier TEXT, dernier TEXT, partants INTEGER NOT NULL DEFAULT 0, victoires INTEGER NOT NULL DEFAULT 0,
      places INTEGER NOT NULL DEFAULT 0, masque INTEGER NOT NULL DEFAULT 0)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ai_pros_type ON ai_pros (pays, type, masque, victoires)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS ai_partants (rid TEXT NOT NULL, num INTEGER NOT NULL, pays TEXT NOT NULL, jour TEXT NOT NULL,
      hippo TEXT, course INTEGER, prix TEXT, disc TEXT, cheval TEXT, entr TEXT, ecurie TEXT, monte TEXT, elev TEXT, place INTEGER,
      PRIMARY KEY (rid, num))`),
    db.prepare('CREATE INDEX IF NOT EXISTS ai_part_entr ON ai_partants (entr, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ai_part_ecu ON ai_partants (ecurie, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ai_part_monte ON ai_partants (monte, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ai_part_elev ON ai_partants (elev, jour)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS ai_courses (rid TEXT PRIMARY KEY, pays TEXT NOT NULL, jour TEXT NOT NULL, heure INTEGER,
      etat INTEGER NOT NULL DEFAULT 0, essai INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ai_courses_etat ON ai_courses (pays, etat, essai)'),
  ]);
  // Programme du jour (05/12/2026) : heure, nom, distance et départ de chaque course. À la première fois, les courses
  // d'hier, d'aujourd'hui et de demain sont relues pour remplir ces colonnes.
  let neuf = false;
  try { await db.prepare('ALTER TABLE ai_courses ADD COLUMN hdep TEXT').run(); neuf = true; } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ai_courses ADD COLUMN hippo TEXT').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ai_courses ADD COLUMN num INTEGER').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ai_courses ADD COLUMN nom TEXT').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ai_courses ADD COLUMN dist INTEGER').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ai_courses ADD COLUMN depart TEXT').run(); } catch (e) { /* déjà là */ }
  await db.prepare('CREATE INDEX IF NOT EXISTS ai_courses_jour ON ai_courses (pays, jour)').run();
  // musique des chevaux (05/12/2026) : calculée à partir des dernières courses publiées par ATG
  try { await db.prepare('ALTER TABLE ai_partants ADD COLUMN musique TEXT').run(); } catch (e) { /* déjà là */ }
  if (neuf) await db.prepare("UPDATE ai_courses SET etat = 0, essai = NULL WHERE jour >= ?").bind(jourParis(-1)).run();
  // Synthèse N-TURF par les chiffres (05/12/2026) : chiffres de chaque partant (réussite du cheval, du driver, de l'entraîneur)
  // et synthèse gardée par course (figée au départ). À la première fois, les courses d'aujourd'hui et de demain sont relues.
  let neuf2 = false;
  try { await db.prepare('ALTER TABLE ai_partants ADD COLUMN stats TEXT').run(); neuf2 = true; } catch (e) { /* déjà là */ }
  await db.prepare(`CREATE TABLE IF NOT EXISTS ai_synth (rid TEXT PRIMARY KEY, pays TEXT NOT NULL, jour TEXT NOT NULL, sel TEXT NOT NULL,
    cotes INTEGER NOT NULL DEFAULT 0, maj INTEGER)`).run();
  if (neuf2) await db.prepare('UPDATE ai_courses SET etat = 0, essai = NULL WHERE jour >= ? AND etat = 1').bind(jourParis(0)).run();
  _pret = true;
}

const sansAccent = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
// Nom de société ou d'écurie (formes suédoises, norvégiennes, danoises, finlandaises comprises)
const SOCIETE = /\b(ab|hb|kb|aps|as|a\/s|oy|ky|ay|oyj|stall|stallet|travstall|stuteri|gard|talli|tallit|ravitalli|ecurie|haras|stud|stable|stables|racing|team|ltd|llc|gmbh|inc|sarl|scuderia|syndicat|srl|sprl|bvba|bv|nv|sa|klubb|kommanditbolag|aktiebolag|handelsbolag)\b/i;
const estEcurie = (nom) => SOCIETE.test(sansAccent(nom));
const cle = (nom) => sansAccent(nom).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
// identifiant d'un pro : numéro donné par la source (ATG en Suède), sinon le nom (Finlande)
const idDe = (p, t, num, nom) => (num && Number(num) > 0 ? `${p}-${t}-${num}` : nom ? `${p}-${t}-${cle(nom)}` : null);
// Heure de départ à l'heure de Paris (« 13:20 »). ATG donne l'heure avec ou sans fuseau : sans fuseau, c'est l'heure de Suède
// (= Paris) ; avec fuseau (ex. +02:00 en Finlande), on la ramène à Paris.
const heureParis = (st) => {
  if (!st) return null;
  if (/(Z|[+-]\d\d:?\d\d)$/.test(st)) { const d = new Date(st); return isNaN(d) ? null : d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }); }
  const m = /T(\d\d:\d\d)/.exec(st); return m ? m[1] : null;
};
const nomP = (p) => [p && p.firstName, p && p.lastName].filter(Boolean).join(' ').trim();
const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
// Lecture d'une source (05/12/2026) : un jour passé (rattrapage) n'est pas gardé dans le cache de la base, seulement en
// mémoire 10 minutes (sinon un rattrapage d'un an ajouterait des centaines de Mo à la base) ; aujourd'hui et demain : cache normal.
const _memo = new Map();
async function lire(db, cleC, url, iso, ttl = 600) {
  if (iso && iso < jourParis(-1)) {
    const m = _memo.get(cleC); if (m && Date.now() - m.t < 600000) return m.d;
    const d = await get(url);
    _memo.set(cleC, { t: Date.now(), d }); if (_memo.size > 60) _memo.delete(_memo.keys().next().value);
    return d;
  }
  return cache(db, cleC, ttl, () => get(url));
}
// type → colonne de ai_partants
const COL = { ent: 'entr', eco: 'ecurie', joc: 'monte', ele: 'elev' };
const colDe = (id) => COL[String(id).split('-')[1]];

// Les courses d'un pays pour un jour, mises en file (programme relu au plus toutes les 12 heures par jour et par instance)
const _enfile = {};
async function enfiler(db, pays, iso, force) {
  const k = pays + iso;
  if (!force && Date.now() - (_enfile[k] || 0) < 12 * 3600000) return null;
  _enfile[k] = Date.now();
  if (PAYS[pays].source === 'PMU') return enfilerPmu(db, pays, iso);
  const cal = await lire(db, 'atg-cal-' + iso, `${ATG}/calendar/day/${iso}`, iso);
  const T = ((cal && cal.tracks) || []).filter((t) => t.countryCode === PAYS[pays].atg);
  const q = [];
  for (const t of T) for (const r of t.races || []) {
    const h = r.startTime ? Date.parse(r.startTime) - 3600000 : null; // heure locale de Suède et de Finlande (Finlande : +1 h, l'heure affichée est celle de Paris)
    q.push(db.prepare('INSERT OR IGNORE INTO ai_courses (rid, pays, jour, heure, hippo, num, hdep) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(r.id, pays, iso, isNaN(h) ? null : h, t.name || null, r.number || null, heureParis(r.startTime)));
  }
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
  return { nb: q.length };
}

// Écriture d'un partant sans effacer sa musique déjà lue (05/12/2026 : l'ancien INSERT OR REPLACE la vidait à chaque relecture)
const UPSERT = `INSERT INTO ai_partants (rid, num, pays, jour, hippo, course, prix, disc, cheval, entr, ecurie, monte, elev, place, stats)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(rid, num) DO UPDATE SET hippo = excluded.hippo, course = excluded.course,
  prix = excluded.prix, disc = excluded.disc, cheval = excluded.cheval, entr = excluded.entr, ecurie = excluded.ecurie, monte = excluded.monte,
  elev = excluded.elev, place = excluded.place, stats = excluded.stats`;
// Réussite d'un pro dans l'année (victoires et courses) ; l'année d'avant s'il a moins de 20 courses cette année
const anneePro = (st, an) => {
  const Y = (st && st.years) || {}, a = Y[an], b = Y[String(+an - 1)];
  const c = a && a.starts >= 20 ? a : b && b.starts > ((a && a.starts) || 0) ? b : a;
  return c && c.starts ? { c: c.starts, v: (c.placement && c.placement['1']) || 0, p: ((c.placement && (c.placement['1'] || 0) + (c.placement['2'] || 0) + (c.placement['3'] || 0)) || 0) } : null;
};
// Chiffres d'un partant ATG : cheval (carrière), driver et entraîneur (année), cote moyenne de ses 5 dernières courses
function statsAtg(s, jour) {
  const h = s.horse || {}, an = String(jour).slice(0, 4), L = (h.statistics && h.statistics.life) || {}, pl = L.placement || {};
  return { ch: L.starts ? { c: L.starts, v: pl['1'] || 0, p: (pl['1'] || 0) + (pl['2'] || 0) + (pl['3'] || 0) } : null,
    gpc: L.earningsPerStart || null, dr: anneePro(s.driver && s.driver.statistics, an), en: anneePro(h.trainer && h.trainer.statistics, an),
    co5: (h.statistics && h.statistics.lastFiveStarts && h.statistics.lastFiveStarts.averageOdds) || null };
}
// Chiffres d'un partant PMU (Belgique) : carrière du cheval et dernière cote connue
function statsPmu(s) {
  const c = +s.nombreCourses || 0;
  return { ch: c ? { c, v: +s.nombreVictoires || 0, p: +s.nombrePlaces || 0 } : null, gpc: c && s.gainsParticipant ? Math.round((+s.gainsParticipant.gainsCarriere || 0) / c) : null,
    cote: (s.dernierRapportDirect && +s.dernierRapportDirect.rapport) || (s.dernierRapportReference && +s.dernierRapportReference.rapport) || null,
    pd: +s.handicapPoids || +s.poidsConditionMonte || null, cd: +s.placeCorde || null }; // galop : poids porté (hg) et place à la corde
}

// ---------- Source PMU (Belgique) ----------
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const hm = (ms) => (ms ? new Date(ms).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }) : null);
// « MONS (GHLIN) » → « Mons (Ghlin) »
const joli = (s) => String(s || '').toLowerCase().replace(/(^|[\s(\-'])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const progPmu = (db, iso) => lire(db, 'prog-' + pmuDate(iso), `${BASE}/${pmuDate(iso)}`, iso);
const reunionsPmu = (prog, code) => ((prog && prog.programme && prog.programme.reunions) || []).filter((r) => r.pays && r.pays.code === code
  && (!Object.values(PAYS).some((x) => x.pmu === code && x.trot) || (r.disciplinesMere || []).includes('TROT')));
const hippoPmu = (r) => joli((r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || ('R' + r.numOfficiel));
async function enfilerPmu(db, pays, iso) {
  const prog = await progPmu(db, iso);
  const q = [];
  for (const r of reunionsPmu(prog, PAYS[pays].pmu)) for (const c of r.courses || []) {
    q.push(db.prepare('INSERT OR IGNORE INTO ai_courses (rid, pays, jour, heure, hippo, num, hdep, nom, dist) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(`${iso}_${900 + r.numOfficiel}_${c.numOrdre}`, pays, iso, c.heureDepart || null, hippoPmu(r), c.numOrdre, hm(c.heureDepart), joli(c.libelleCourt || c.libelle || '') || null, c.distance || null));
  }
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
  return { nb: q.length };
}
// Musique du PMU « Da1a7a(25)3m » → « Da 1a 7a (25) 3m »
const musiquePmu = (m) => (String(m || '').match(/\(\d+\)|[0-9DATR][a-z]/g) || []).join(' ');
const sansCiv = (s) => String(s || '').replace(/^\s*(m\.|mr\.?|mme|mlle|mad\.|mrs?\.?)\s+/i, '').trim();
async function traiterPmu(db, x) {
  const [, t, cs] = String(x.rid).split('_'), R = +t - 900, C = +cs, d = pmuDate(x.jour);
  const prog = await progPmu(db, x.jour);
  const reu = reunionsPmu(prog, PAYS[x.pays].pmu).find((r) => r.numOfficiel === R);
  const c = reu && (reu.courses || []).find((k) => k.numOrdre === C);
  if (!c) { await db.prepare('UPDATE ai_courses SET etat = 2 WHERE rid = ?').bind(x.rid).run(); return []; }
  const G = groupesArrivee(c), couru = G.length > 0;
  const disc = /ATTELE|MONTE/.test(c.discipline || '') ? 'Trot' : c.discipline ? 'Galop' : '';
  const hippo = hippoPmu(reu), prix = joli(c.libelleCourt || c.libelle || '');
  const parts = await lire(db, `part-${d}-R${R}C${C}`, `${BASE}/${d}/R${R}/C${C}/participants`, x.jour);
  const L = ((parts && parts.participants) || []).filter((p) => p.statut !== 'NON_PARTANT');
  if (!L.length && !couru) {
    await db.prepare('UPDATE ai_courses SET etat = ?, essai = ? WHERE rid = ?').bind(x.jour < jourParis(0) ? 2 : 0, Date.now(), x.rid).run();
    return [];
  }
  await prepChevaux(db);
  const q = [], touches = [], p = x.pays.toLowerCase();
  const pro = (id, type, nom) => {
    touches.push(id);
    q.push(db.prepare(`INSERT INTO ai_pros (id, pays, type, nom, disc, premier, dernier) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET disc = CASE WHEN instr(COALESCE(ai_pros.disc, ''), excluded.disc) > 0 THEN ai_pros.disc ELSE trim(COALESCE(ai_pros.disc, '') || ' ' || excluded.disc) END,
      premier = MIN(ai_pros.premier, excluded.premier), dernier = MAX(ai_pros.dernier, excluded.dernier)`).bind(id, x.pays, type, nom, disc, x.jour, x.jour));
  };
  for (const s of L) {
    const entr = String(s.entraineur || '').trim(), prop = String(s.proprietaire || '').trim(), dr = String(s.driver || s.jockey || '').trim(), elv = sansCiv(s.eleveur);
    const eid = entr ? idDe(p, 'ent', 0, entr) : null, did = dr ? idDe(p, 'joc', 0, dr) : null;
    const cid = prop && estEcurie(prop) ? idDe(p, 'eco', 0, prop) : null, lid = elv ? idDe(p, 'ele', 0, elv) : null;
    if (eid) pro(eid, 'entraineur', entr);
    if (did) pro(did, 'jockey', dr);
    if (cid) pro(cid, 'ecurie', prop);
    if (lid) pro(lid, 'eleveur', elv);
    q.push(db.prepare(UPSERT).bind(x.rid, s.numPmu, x.pays, x.jour, hippo, C, prix, disc, s.nom || '', eid, cid, did, lid, couru ? rangDe(G, s.numPmu) : null, JSON.stringify(statsPmu(s))));
    q.push(db.prepare('UPDATE ai_partants SET musique = ? WHERE rid = ? AND num = ?').bind(musiquePmu(s.musique), x.rid, s.numPmu));
    q.push(fichePmuStmt(db, x.pays, disc, s, x.jour)); // fiche du cheval (05/12/2026)
  }
  if (L.length) q.push(db.prepare(`DELETE FROM ai_partants WHERE rid = ? AND num NOT IN (${L.map(() => '?').join(',')})`).bind(x.rid, ...L.map((s) => s.numPmu)));
  q.push(db.prepare('UPDATE ai_courses SET etat = ?, essai = ?, hippo = ?, num = ?, nom = ?, dist = ?, hdep = COALESCE(?, hdep), heure = COALESCE(?, heure) WHERE rid = ?')
    .bind(couru ? 2 : 1, Date.now(), hippo, C, prix || null, c.distance || null, hm(c.heureDepart), c.heureDepart || null, x.rid));
  for (let i = 0; i < q.length; i += 60) await db.batch(q.slice(i, i + 60));
  return touches;
}

// Une course : partants (première lecture), puis places officielles quand les résultats sont là
// Une course précise (statistiques des partants, 05/12/2026) : ses partants sont lus tout de suite s'ils ne l'ont pas encore été
export async function lireCourseInt(db, pays, rid) {
  await prepInt(db);
  let x = await db.prepare('SELECT rid, pays, jour, etat FROM ai_courses WHERE rid = ?').bind(rid).first();
  if (!x) { try { await enfiler(db, pays, String(rid).slice(0, 10), true); } catch (e) { /* source indisponible */ } x = await db.prepare('SELECT rid, pays, jour, etat FROM ai_courses WHERE rid = ?').bind(rid).first(); }
  if (x && x.etat === 0) { try { await traiter(db, x); } catch (e) { /* on réessaiera */ } }
}
async function traiter(db, x) {
  if (PAYS[x.pays] && PAYS[x.pays].source === 'PMU') return traiterPmu(db, x);
  const c = await lire(db, 'atg-race-' + x.rid, `${ATG}/races/${x.rid}`, x.jour);
  if (!c) { await db.prepare('UPDATE ai_courses SET etat = 2 WHERE rid = ?').bind(x.rid).run(); return []; }
  if (/cancel/i.test(c.status || '')) { await db.prepare('UPDATE ai_courses SET etat = 2 WHERE rid = ?').bind(x.rid).run(); return []; }
  const couru = c.status === 'results';
  const disc = c.sport === 'trot' ? 'Trot' : c.sport === 'gallop' ? 'Galop' : '';
  const hippo = (c.track && c.track.name) || '', prix = c.name || '', num = c.number || Number(String(x.rid).split('_')[2]) || null;
  const S = (c.starts || []).filter((s) => !s.scratched);
  await prepChevaux(db);
  const q = [], touches = [];
  const pro = (id, type, nom, lieu) => {
    touches.push(id);
    q.push(db.prepare(`INSERT INTO ai_pros (id, pays, type, nom, disc, lieu, premier, dernier) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET nom = excluded.nom,
      disc = CASE WHEN instr(COALESCE(ai_pros.disc, ''), excluded.disc) > 0 THEN ai_pros.disc ELSE trim(COALESCE(ai_pros.disc, '') || ' ' || excluded.disc) END,
      lieu = COALESCE(excluded.lieu, ai_pros.lieu), premier = MIN(ai_pros.premier, excluded.premier), dernier = MAX(ai_pros.dernier, excluded.dernier)`)
      .bind(id, x.pays, type, nom, disc, lieu || null, x.jour, x.jour));
  };
  const p = x.pays.toLowerCase();
  for (const s of S) {
    const h = s.horse || {}, tr = h.trainer || {}, dr = s.driver || {}, ow = h.owner || {}, br = h.breeder || {};
    const eid = nomP(tr) ? idDe(p, 'ent', tr.id, nomP(tr)) : null;
    const did = nomP(dr) ? idDe(p, 'joc', dr.id, nomP(dr)) : null;
    const cid = ow.name && estEcurie(ow.name) ? idDe(p, 'eco', ow.id, String(ow.name).trim()) : null;
    const lid = br.name ? idDe(p, 'ele', br.id, String(br.name).trim()) : null;
    if (eid) pro(eid, 'entraineur', nomP(tr), h.homeTrack && h.homeTrack.name);
    if (did) pro(did, 'jockey', nomP(dr), null);
    if (cid) pro(cid, 'ecurie', String(ow.name).trim(), null);
    if (lid) pro(lid, 'eleveur', String(br.name).trim(), br.location || null);
    const pl = couru ? ((s.result && s.result.place) || 0) : null;
    q.push(db.prepare(UPSERT).bind(x.rid, s.number, x.pays, x.jour, hippo, num, prix, disc, h.name || '', eid, cid, did, lid, pl, JSON.stringify(statsAtg(s, x.jour))));
    if (h.name) q.push(ficheAtgStmt(db, x.pays, disc, s, x.jour)); // fiche du cheval (07/12/2026)
  }
  if (S.length) q.push(db.prepare(`DELETE FROM ai_partants WHERE rid = ? AND num NOT IN (${S.map(() => '?').join(',')})`).bind(x.rid, ...S.map((s) => s.number)));
  q.push(db.prepare('UPDATE ai_courses SET etat = ?, essai = ?, hippo = ?, num = ?, nom = ?, dist = ?, depart = ?, hdep = COALESCE(?, hdep) WHERE rid = ?')
    .bind(couru ? 2 : 1, Date.now(), hippo || null, num, prix || null, c.distance || null, c.startMethod || null, heureParis(c.startTime), x.rid));
  for (let i = 0; i < q.length; i += 60) await db.batch(q.slice(i, i + 60));
  return touches;
}

async function recompter(db, ids) {
  const q = [];
  for (const id of ids) {
    const col = colDe(id); if (!col) continue;
    q.push(db.prepare(`UPDATE ai_pros SET
      partants = (SELECT COUNT(*) FROM ai_partants WHERE ${col} = ?1),
      victoires = (SELECT COUNT(*) FROM ai_partants WHERE ${col} = ?1 AND place = 1),
      places = (SELECT COUNT(*) FROM ai_partants WHERE ${col} = ?1 AND place BETWEEN 1 AND 3) WHERE id = ?1`).bind(id));
  }
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
}

// Avance l'annuaire d'un pays de quelques courses (jours : par défaut aujourd'hui et demain)
export async function avancerInt(db, pays, max = 1, jours = null, compter = false) {
  if (!PAYS[pays]) return { traitees: 0, reste: 0 };
  await prepInt(db);
  for (const j of jours || [-7,-6,-5,-4,-3,-2,-1,0,1].map(jourParis)) { try { await enfiler(db, pays, j, !!jours); } catch (e) { /* ATG indisponible */ } }
  const now = Date.now();
  // partants pas encore lus, ou course partie dont on attend le résultat (une tentative toutes les 10 minutes au plus)
  const L = (await db.prepare(`SELECT rid, pays, jour, etat FROM ai_courses INDEXED BY ai_courses_etat WHERE pays = ? AND etat IN (0, 1)
    AND (etat = 0 OR heure IS NULL OR heure < ?) AND (essai IS NULL OR essai < ?)
    ORDER BY CASE WHEN etat = 1 AND jour <= '${jourParis(0)}' THEN 0 WHEN etat = 0 AND jour >= '${jourParis(-14)}' THEN 1 ELSE 2 END, jour DESC, rid LIMIT ?`)
    .bind(pays, now, now - 10 * 60000, max).all()).results || [];
  const touches = new Set();
  for (const x of L) {
    try {
      const avant = (await db.prepare('SELECT entr, ecurie, monte, elev FROM ai_partants WHERE rid = ?').bind(x.rid).all()).results || [];
      avant.forEach((p) => { if (p.entr) touches.add(p.entr); if (p.ecurie) touches.add(p.ecurie); if (p.monte) touches.add(p.monte); if (p.elev) touches.add(p.elev); });
      (await traiter(db, x)).forEach((id) => touches.add(id));
    }
    catch (e) { await db.prepare('UPDATE ai_courses SET essai = ? WHERE rid = ?').bind(now, x.rid).run(); }
  }
  if (touches.size) await recompter(db, [...touches]);
  const reste = compter ? (await db.prepare('SELECT COUNT(*) AS n FROM ai_courses WHERE pays = ? AND (etat = 0 OR (etat = 1 AND (heure IS NULL OR heure < ?)))').bind(pays, now).first()).n : null;
  return { traitees: L.length, reste };
}
export async function enfilerJourInt(db, pays, iso) { await prepInt(db); return enfiler(db, pays, iso, true); }

// ---------- Lecture (pages publiques) ----------
export async function listeInt(db, pays, type, q, tri, page, disc) {
  await prepInt(db);
  const f = (q ? ' AND nom LIKE ?' : '') + (disc === 'Trot' ? " AND disc LIKE '%Trot%'" : disc === 'Galop' ? " AND (disc LIKE '%Plat%' OR disc LIKE '%Obstacle%' OR disc LIKE '%Galop%')" : ''), args = [pays, type].concat(q ? ['%' + q.replace(/[%_]/g, '') + '%'] : []);
  const n = (await db.prepare(`SELECT COUNT(*) AS n FROM ai_pros WHERE pays = ? AND type = ? AND masque = 0${f}`).bind(...args).first()).n;
  const ord = tri === 'nom' ? 'nom COLLATE NOCASE' : tri === 'recent' ? 'dernier DESC, victoires DESC' : 'victoires DESC, places DESC, partants DESC';
  const L = (await db.prepare(`SELECT id, nom, disc, lieu, partants, victoires, places, premier, dernier FROM ai_pros WHERE pays = ? AND type = ? AND masque = 0${f}
    ORDER BY ${ord} LIMIT 50 OFFSET ?`).bind(...args, Math.max(0, (page || 0) * 50)).all()).results || [];
  return { pays, total: n, page: page || 0, fiches: L };
}
export async function ficheInt(db, id) {
  await prepInt(db);
  const p = await db.prepare('SELECT * FROM ai_pros WHERE id = ? AND masque = 0').bind(id).first();
  if (!p) return null;
  const col = colDe(id), autre = p.type === 'entraineur' ? 'ecurie' : 'entr', auj = jourParis(0);
  const courses = (await db.prepare(`SELECT jour, rid, course, num, hippo, prix, disc, cheval, place FROM ai_partants WHERE ${col} = ? ORDER BY jour DESC, rid LIMIT 60`).bind(id).all()).results || [];
  const liens = (await db.prepare(`SELECT a.id, a.nom, COUNT(*) AS n FROM ai_partants x JOIN ai_pros a ON a.id = x.${autre} WHERE x.${col} = ? AND a.masque = 0 GROUP BY a.id ORDER BY n DESC LIMIT 12`).bind(id).all()).results || [];
  const chevaux = (await db.prepare(`SELECT cheval, COUNT(*) AS n, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS v, MAX(jour) AS dernier FROM ai_partants WHERE ${col} = ? GROUP BY cheval ORDER BY dernier DESC, n DESC LIMIT 40`).bind(id).all()).results || [];
  return {
    fiche: { id: p.id, pays: p.pays, type: p.type, nom: p.nom, disc: p.disc, lieu: p.lieu, amateur: false, partants: p.partants, victoires: p.victoires, places: p.places, premier: p.premier, dernier: p.dernier },
    prochains: courses.filter((c) => c.place === null && c.jour >= auj).reverse(), resultats: courses.filter((c) => c.place !== null).slice(0, 30), chevaux, liens,
  };
}
export const estIdInt = (id) => /^[a-z]{2}-(ent|eco|joc|ele)-/.test(String(id || ''));

// ---------- Programme du jour d'un pays (05/12/2026) ----------
// Réunions (par hippodrome), courses (heure de Paris, nom, distance, départ), partants (numéro, cheval, driver, entraîneur)
// et arrivée officielle (les 4 premiers) dès qu'elle est là.
export async function programmeInt(db, pays, jour) {
  await prepInt(db);
  const C = (await db.prepare('SELECT rid, hippo, num, hdep, nom, dist, depart, etat FROM ai_courses WHERE pays = ? AND jour = ? ORDER BY hippo, num').bind(pays, jour).all()).results || [];
  const P = (await db.prepare(`SELECT x.rid, x.num, x.cheval, x.place, x.entr, x.monte, x.musique, x.disc, e.nom AS entraineur, d.nom AS driver FROM ai_partants x
    LEFT JOIN ai_pros e ON e.id = x.entr LEFT JOIN ai_pros d ON d.id = x.monte WHERE x.pays = ? AND x.jour = ? ORDER BY x.rid, x.num`).bind(pays, jour).all()).results || [];
  const SY = {}; for (const y of (await db.prepare('SELECT rid, sel, cotes FROM ai_synth WHERE pays = ? AND jour = ?').bind(pays, jour).all()).results || []) SY[y.rid] = { sel: JSON.parse(y.sel).slice(0, NBS), cotes: !!y.cotes };
  const par = {};
  const DI = {}; for (const p of P) if (p.disc && !DI[p.rid]) DI[p.rid] = p.disc; // discipline de la course (Trot / Galop)
  for (const p of P) (par[p.rid] = par[p.rid] || []).push({ num: p.num, cheval: p.cheval, musique: p.musique || '', driver: p.driver || '', idDriver: p.monte, entraineur: p.entraineur || '', idEntr: p.entr, place: p.place });
  const R = {};
  for (const c of C) {
    const h = c.hippo || '?';
    const L = par[c.rid] || [];
    const arr = L.filter((p) => p.place > 0).sort((a, b) => a.place - b.place).slice(0, 4).map((p) => p.num);
    (R[h] = R[h] || []).push({ num: c.num || Number(String(c.rid).split('_')[2]) || 0, heure: c.hdep || '', nom: c.nom || '', dist: c.dist || null,
      depart: c.depart === 'auto' ? 'autostart' : c.depart === 'volte' ? 'volte' : (c.depart || ''), couru: c.etat === 2 && arr.length > 0, arrivee: arr, partants: L, rid: c.rid, synth: SY[c.rid] || null, disc: DI[c.rid] || null });
  }
  const manque = P.filter((p) => p.musique === null).length; // musiques pas encore lues (la page se recharge toute seule)
  return { pays, jour, manque, reunions: Object.keys(R).map((h) => ({ hippodrome: h, courses: R[h].sort((a, b) => a.num - b.num) })) };
}

// ---------- Musique des chevaux (05/12/2026) ----------
// Comme en France : les places des dernières courses, de la plus récente à la plus ancienne, « a » pour l'attelé,
// 0 au-delà de la 9e place, D pour un disqualifié, (25) quand on passe à l'année précédente. Les forfaits ne comptent pas.
export function musiqueDe(records, an) {
  const L = (Array.isArray(records) ? records : []).filter((r) => r && !r.scratched && !r.withdrawn).slice(0, 6);
  let out = [], y = an;
  for (const r of L) {
    const ry = String(r.date || '').slice(0, 4);
    if (ry && ry !== y) { out.push('(' + ry.slice(2) + ')'); y = ry; }
    const monte = r.sport === 'monte' || /mont/i.test(String(r.startMethod || '')) || r.monte;
    if (r.disqualified || r.galloped && !(+r.place > 0)) { out.push('D' + (monte ? 'm' : 'a')); continue; }
    const p = parseInt(r.place, 10);
    out.push((p >= 1 && p <= 9 ? p : 0) + (monte ? 'm' : 'a'));
  }
  return out.join(' ');
}
// Courses dont les partants n'ont pas encore leur musique : le jour regardé passe en premier (05/12/2026 : la musique de
// demain n'arrivait pas, une seule course était complétée par visite, au hasard). Les chevaux d'une course sont lus
// en même temps (environ 12 appels à ATG, gardés 12 heures).
export async function completerMusique(db, pays, max = 1, jour = null) {
  await prepInt(db);
  const auj = jourParis(0);
  const C = (await db.prepare(`SELECT rid FROM ai_partants WHERE pays = ? AND jour >= ? AND musique IS NULL GROUP BY rid
    ORDER BY CASE WHEN jour = ? THEN 0 ELSE 1 END, jour, rid LIMIT ?`).bind(pays, auj, jour || auj, max).all()).results || [];
  await Promise.all(C.map(async (c) => {
    if (estRidPmu(c.rid)) { await db.prepare("UPDATE ai_partants SET musique = '' WHERE rid = ? AND musique IS NULL").bind(c.rid).run(); return; } // musique déjà donnée par le PMU
    const P = (await db.prepare('SELECT num FROM ai_partants WHERE rid = ? AND musique IS NULL').bind(c.rid).all()).results || [];
    const q = await Promise.all(P.map(async (p) => {
      let m = '';
      try {
        const st = await cache(db, `atg-st-${c.rid}-${p.num}`, 12 * 3600, () => get(`${ATG}/races/${c.rid}/start/${p.num}`));
        const rec = st && st.horse && st.horse.results && st.horse.results.records;
        m = musiqueDe(rec, auj.slice(0, 4));
      } catch (e) { return null; } // ATG n'a pas répondu : on réessaiera à la prochaine visite
      return db.prepare('UPDATE ai_partants SET musique = ? WHERE rid = ? AND num = ?').bind(m, c.rid, p.num);
    }));
    const ok = q.filter(Boolean);
    if (ok.length) await db.batch(ok);
  }));
  return C.length;
}

// ---------- Synthèse N-TURF « par les chiffres » (05/12/2026) ----------
// Pas de presse ni de pronostiqueurs gratuits pour ces pays : le site classe lui-même les partants de chaque course avec
// ce que publient ATG (ou le PMU pour la Belgique). Cinq critères, chacun transformé en rang dans la course :
//   cote du cheval (le jeu des parieurs) · forme (musique, les courses récentes comptent plus) · réussite du cheval
//   (victoires et places sur sa carrière) · réussite du driver dans l'année · réussite de l'entraîneur dans l'année.
// Sans cote (course de demain), la synthèse est provisoire et repose sur les quatre autres critères.
// Elle est gardée et figée au départ de la course, pour pouvoir la comparer honnêtement à l'arrivée.
const POIDS = { cote: 0.35, forme: 0.25, cheval: 0.15, driver: 0.15, entr: 0.10 };
// Galop (05/12/2026) : le jockey remplace le driver, et deux critères propres au galop : le poids porté (plus léger = mieux,
// surtout dans les handicaps) et la place à la corde (corde basse = mieux, surtout sur les pistes serrées comme Happy Valley).
const POIDS_G = { cote: 0.35, forme: 0.20, cheval: 0.10, driver: 0.15, entr: 0.10, poids: 0.05, corde: 0.05 };
const PTS = { 1: 10, 2: 8, 3: 7, 4: 6, 5: 5, 6: 3, 7: 2, 8: 1, 9: 1 };
export function formeDe(musique) {
  const T = (String(musique || '').match(/[0-9DATR][a-z]/g) || []).slice(0, 5);
  if (!T.length) return null;
  const W = [1, 0.85, 0.7, 0.55, 0.4];
  let s = 0, w = 0;
  T.forEach((t, i) => { s += (PTS[t[0]] || 0) * W[i]; w += W[i]; });
  return s / w;
}
const taux = (x, k) => (x && x.c ? (x.v * 2 + x.p) / (x.c + k) : null); // victoires comptées double ; k : prudence sur peu de courses
// rang → note de 0 à 1 (le meilleur 1) ; plus grand = meilleur sauf si inverse (cote)
function notes(L, f, inverse) {
  const V = L.map((x) => ({ n: x.num, v: f(x) })).filter((x) => x.v !== null && x.v !== undefined && !isNaN(x.v));
  const out = {};
  if (V.length < 2) return out;
  V.sort((a, b) => (inverse ? a.v - b.v : b.v - a.v));
  V.forEach((x, i) => { out[x.n] = 1 - i / (V.length - 1); });
  return out;
}
export function classer(L, cotes, galop) {
  const avecCote = L.filter((x) => cotes[x.num] > 0).length >= Math.max(2, Math.ceil(L.length / 2));
  const N = {
    poids: notes(L, (x) => x.st.pd || null, true),
    corde: notes(L, (x) => x.st.cd || null, true),
    cote: avecCote ? notes(L, (x) => cotes[x.num] || null, true) : {},
    forme: notes(L, (x) => formeDe(x.musique)),
    cheval: notes(L, (x) => taux(x.st.ch, 3)),
    driver: notes(L, (x) => taux(x.st.dr, 10)),
    entr: notes(L, (x) => taux(x.st.en, 10)),
  };
  const P = { ...(galop ? POIDS_G : POIDS) }; if (!avecCote) delete P.cote;
  const tot = Object.values(P).reduce((a, b) => a + b, 0);
  const sc = L.map((x) => {
    let s = 0;
    for (const k of Object.keys(P)) s += P[k] * (N[k][x.num] !== undefined ? N[k][x.num] : 0.5);
    return { num: x.num, s: s / tot, cote: cotes[x.num] || null };
  }).sort((a, b) => b.s - a.s || (a.cote || 999) - (b.cote || 999) || a.num - b.num);
  return { avecCote, ordre: sc.map((x) => x.num) };
}
async function cotesDe(db, pays, rid) {
  const out = {}, np = new Set();
  if (estRidPmu(rid)) {
    const [jour, t, cs] = String(rid).split('_'), d = pmuDate(jour), R = +t - 900;
    const parts = await cache(db, `part-${d}-R${R}C${cs}`, 300, () => get(`${BASE}/${d}/R${R}/C${cs}/participants`));
    for (const p of (parts && parts.participants) || []) {
      if (p.statut === 'NON_PARTANT') np.add(p.numPmu);
      const c = (p.dernierRapportDirect && +p.dernierRapportDirect.rapport) || (p.dernierRapportReference && +p.dernierRapportReference.rapport);
      if (c > 0) out[p.numPmu] = c;
    }
  } else {
    const g = await cache(db, 'atg-vp-' + rid, 300, () => get(`${ATG}/games/vp_${rid}`));
    const r = g && Array.isArray(g.races) ? g.races[0] : null;
    for (const s of (r && r.starts) || []) {
      if (s.scratched) np.add(s.number);
      const o = s.pools && s.pools.vinnare && s.pools.vinnare.odds;
      if (o > 0) out[s.number] = o / 100;
    }
  }
  return { cotes: out, np };
}
export async function syntheseInt(db, pays, rid) {
  await prepInt(db);
  const c = await db.prepare('SELECT rid, jour, heure, etat FROM ai_courses WHERE rid = ? AND pays = ?').bind(rid, pays).first();
  if (!c) return null;
  const old = await db.prepare('SELECT sel, cotes, maj FROM ai_synth WHERE rid = ?').bind(rid).first();
  const parti = c.etat === 2 || (c.heure && c.heure < Date.now());
  if (old && (parti || Date.now() - old.maj < 5 * 60000)) return { rid, sel: JSON.parse(old.sel).slice(0, NBS), cotes: !!old.cotes, figee: parti };
  if (parti && !old) return { rid, sel: [], cotes: false, figee: true }; // pas de synthèse faite avant le départ : on n'en invente pas après
  const R = (await db.prepare('SELECT num, cheval, musique, stats, disc, monte, entr FROM ai_partants WHERE rid = ? ORDER BY num').bind(rid).all()).results || [];
  const L = R.map((x) => ({ num: x.num, cheval: x.cheval, musique: x.musique, st: (() => { try { return JSON.parse(x.stats || '{}') || {}; } catch (e) { return {}; } })() }));
  const galop = R.some((x) => x.disc === 'Galop');
  // PMU (Belgique, Allemagne, Pays-Bas, Hong Kong) : pas de chiffres de jockey/driver ni d'entraîneur dans le programme ;
  // on les calcule sur l'année d'après les arrivées déjà enregistrées par le site (rien d'inventé : places officielles)
  if (estRidPmu(rid)) {
    try {
      const debut = new Date(Date.parse(c.jour) - 365 * 86400000).toISOString().slice(0, 10);
      const reussite = async (col) => {
        const ids = [...new Set(R.map((x) => x[col]).filter(Boolean))]; if (!ids.length) return {};
        const T = (await db.prepare(`SELECT ${col} AS k, COUNT(*) AS c, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS v, SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS p
          FROM ai_partants WHERE pays = ? AND ${col} IN (${ids.map(() => '?').join(',')}) AND jour >= ? AND jour < ? AND place IS NOT NULL GROUP BY ${col}`).bind(pays, ...ids, debut, c.jour).all()).results || [];
        const o = {}; T.forEach((t) => { o[t.k] = { c: t.c, v: t.v, p: t.p }; }); return o;
      };
      const DR = await reussite('monte'), EN = await reussite('entr');
      R.forEach((x, i) => { if (!L[i].st.dr && DR[x.monte]) L[i].st.dr = DR[x.monte]; if (!L[i].st.en && EN[x.entr]) L[i].st.en = EN[x.entr]; });
    } catch (e) { /* sans les chiffres des pros */ }
  }
  if (L.length < 2) return { rid, sel: [], cotes: false, figee: false };
  let co = { cotes: {}, np: new Set() };
  try { co = await cotesDe(db, pays, rid); } catch (e) { /* cotes indisponibles : synthèse sans cote */ }
  const P = L.filter((x) => !co.np.has(x.num));
  const k = classer(P, co.cotes, galop);
  const sel = k.ordre.slice(0, NBS); // 4 chevaux au plus (05/12/2026, Bruno)
  await db.prepare('INSERT INTO ai_synth (rid, pays, jour, sel, cotes, maj) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(rid) DO UPDATE SET sel = excluded.sel, cotes = excluded.cotes, maj = excluded.maj')
    .bind(rid, pays, c.jour, JSON.stringify(sel), k.avecCote ? 1 : 0, Date.now()).run();
  return { rid, sel, cotes: k.avecCote, figee: false };
}
// Synthèses préparées d'avance (05/12/2026) : la course la plus proche du départ (dans les 90 minutes) dont la synthèse
// manque ou date de plus de 10 minutes est calculée, sans attendre qu'un visiteur l'ouvre — le bilan compte ainsi toutes les courses.
export async function preparerSyntheses(db, pays, max = 1) {
  await prepInt(db);
  const now = Date.now();
  const L = (await db.prepare(`SELECT c.rid FROM ai_courses c LEFT JOIN ai_synth s ON s.rid = c.rid WHERE c.pays = ? AND c.etat = 1
    AND c.heure > ? AND c.heure < ? AND (s.maj IS NULL OR s.maj < ?) ORDER BY c.heure LIMIT ?`).bind(pays, now + 60000, now + 90 * 60000, now - 10 * 60000, max).all()).results || [];
  for (const x of L) { try { await syntheseInt(db, pays, x.rid); } catch (e) { /* on réessaiera */ } }
  return L.length;
}
