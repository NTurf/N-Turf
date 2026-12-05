// Annuaire international des Acteurs des courses (05/12/2026) : un annuaire par pays, jamais mélangé avec la France.
// Premier pays : la Suède (SE), à partir du programme public d'ATG (partants, entraîneurs, drivers, propriétaires,
// éleveurs, résultats officiels). Même règles que l'annuaire français (functions/_annuaire.js) :
// - rien d'inventé : nom, discipline, chevaux vus au départ, places officielles, liens entraîneur/écurie ;
// - écuries : seulement les noms de société ou d'écurie (AB, HB, Stall, Stuteri…), pas les particuliers ;
// - un pro peut faire retirer sa fiche (colonne masque) ;
// - programme d'un jour relu au plus toutes les 12 heures, puis quelques courses à chaque appel (quota Cloudflare).
// Les identifiants sont ceux du pays (ex. « se-ent-9025 » = entraîneur n° 9025 chez ATG) : deux homonymes ne se mélangent pas.
import { cache, get } from './_pmu.js';

export const PAYS = {
  SE: { nom: 'Suède', nomLocal: 'Sverige', drapeau: '🇸🇪', source: 'ATG', atg: 'SE' },
  // Finlande (05/12/2026) : les courses finlandaises que publie ATG (Vermo et les grandes réunions). ATG n'y donne ni
  // numéro de pro ni éleveur : la fiche est repérée par le nom (« fi-ent-pekka-korpi »), et il n'y a pas d'éleveurs.
  FI: { nom: 'Finlande', nomLocal: 'Suomi', drapeau: '🇫🇮', source: 'ATG', atg: 'FI' },
};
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
  _pret = true;
}

const sansAccent = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
// Nom de société ou d'écurie (formes suédoises, norvégiennes, danoises, finlandaises comprises)
const SOCIETE = /\b(ab|hb|kb|aps|as|a\/s|oy|ky|ay|oyj|stall|stallet|travstall|stuteri|gard|talli|tallit|ravitalli|ecurie|haras|stud|stable|stables|racing|team|ltd|llc|gmbh|inc|sarl|scuderia|syndicat|klubb|kommanditbolag|aktiebolag|handelsbolag)\b/i;
const estEcurie = (nom) => SOCIETE.test(sansAccent(nom));
const cle = (nom) => sansAccent(nom).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
// identifiant d'un pro : numéro donné par la source (ATG en Suède), sinon le nom (Finlande)
const idDe = (p, t, num, nom) => (num && Number(num) > 0 ? `${p}-${t}-${num}` : nom ? `${p}-${t}-${cle(nom)}` : null);
const nomP = (p) => [p && p.firstName, p && p.lastName].filter(Boolean).join(' ').trim();
const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
// type → colonne de ai_partants
const COL = { ent: 'entr', eco: 'ecurie', joc: 'monte', ele: 'elev' };
const colDe = (id) => COL[String(id).split('-')[1]];

// Les courses d'un pays pour un jour, mises en file (programme relu au plus toutes les 12 heures par jour et par instance)
const _enfile = {};
async function enfiler(db, pays, iso, force) {
  const k = pays + iso;
  if (!force && Date.now() - (_enfile[k] || 0) < 12 * 3600000) return null;
  _enfile[k] = Date.now();
  const cal = await cache(db, 'atg-cal-' + iso, 600, () => get(`${ATG}/calendar/day/${iso}`));
  const T = ((cal && cal.tracks) || []).filter((t) => t.countryCode === PAYS[pays].atg);
  const q = [];
  for (const t of T) for (const r of t.races || []) {
    const h = r.startTime ? Date.parse(r.startTime) - 3600000 : null; // heure locale de Suède ≈ heure de Paris
    q.push(db.prepare('INSERT OR IGNORE INTO ai_courses (rid, pays, jour, heure) VALUES (?, ?, ?, ?)').bind(r.id, pays, iso, isNaN(h) ? null : h));
  }
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
  return { nb: q.length };
}

// Une course : partants (première lecture), puis places officielles quand les résultats sont là
async function traiter(db, x) {
  const c = await cache(db, 'atg-race-' + x.rid, 600, () => get(`${ATG}/races/${x.rid}`));
  if (!c) { await db.prepare('UPDATE ai_courses SET etat = 2 WHERE rid = ?').bind(x.rid).run(); return []; }
  if (/cancel/i.test(c.status || '')) { await db.prepare('UPDATE ai_courses SET etat = 2 WHERE rid = ?').bind(x.rid).run(); return []; }
  const couru = c.status === 'results';
  const disc = c.sport === 'trot' ? 'Trot' : c.sport === 'gallop' ? 'Galop' : '';
  const hippo = (c.track && c.track.name) || '', prix = c.name || '', num = c.number || Number(String(x.rid).split('_')[2]) || null;
  const S = (c.starts || []).filter((s) => !s.scratched);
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
    q.push(db.prepare(`INSERT OR REPLACE INTO ai_partants (rid, num, pays, jour, hippo, course, prix, disc, cheval, entr, ecurie, monte, elev, place)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(x.rid, s.number, x.pays, x.jour, hippo, num, prix, disc, h.name || '', eid, cid, did, lid, pl));
  }
  q.push(db.prepare('UPDATE ai_courses SET etat = ?, essai = ? WHERE rid = ?').bind(couru ? 2 : 1, Date.now(), x.rid));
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
  for (const j of jours || [jourParis(0), jourParis(1)]) { try { await enfiler(db, pays, j, !!jours); } catch (e) { /* ATG indisponible */ } }
  const now = Date.now();
  // partants pas encore lus, ou course partie dont on attend le résultat (une tentative toutes les 10 minutes au plus)
  const L = (await db.prepare(`SELECT rid, pays, jour, etat FROM ai_courses INDEXED BY ai_courses_etat WHERE pays = ? AND etat IN (0, 1)
    AND (etat = 0 OR heure IS NULL OR heure < ?) AND (essai IS NULL OR essai < ?) ORDER BY etat, jour DESC, rid LIMIT ?`)
    .bind(pays, now, now - 10 * 60000, max).all()).results || [];
  const touches = new Set();
  for (const x of L) {
    try { (await traiter(db, x)).forEach((id) => touches.add(id)); }
    catch (e) { await db.prepare('UPDATE ai_courses SET essai = ? WHERE rid = ?').bind(now, x.rid).run(); }
  }
  if (touches.size) await recompter(db, [...touches]);
  const reste = compter ? (await db.prepare('SELECT COUNT(*) AS n FROM ai_courses WHERE pays = ? AND (etat = 0 OR (etat = 1 AND (heure IS NULL OR heure < ?)))').bind(pays, now).first()).n : null;
  return { traitees: L.length, reste };
}
export async function enfilerJourInt(db, pays, iso) { await prepInt(db); return enfiler(db, pays, iso, true); }

// ---------- Lecture (pages publiques) ----------
export async function listeInt(db, pays, type, q, tri, page) {
  await prepInt(db);
  const f = q ? ' AND nom LIKE ?' : '', args = [pays, type].concat(q ? ['%' + q.replace(/[%_]/g, '') + '%'] : []);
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
