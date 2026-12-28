// Alertes des joueurs (19/12/2026, idée de Bruno) — un membre suit des chevaux, des propriétaires, des entraîneurs
// ou des jockeys/drivers ; dès que le programme PMU (courses françaises) les fait courir aujourd'hui ou demain,
// il est averti (pastille 🔔 sur le site et l'icône de l'appli, page « Mes alertes ») ; après la course, la place
// et les rapports simples s'ajoutent.
// Pas d'e-mail (Bruno : la dernière fois, ça s'était mal passé).
//
// Fonctionnement : quelques courses du programme sont lues à chaque appel (pastille des membres connectés, page
// « Mes alertes »), sans dépasser la limite d'appels de Cloudflare. Les partants lus sont gardés dans al_partants ;
// chaque nouvelle course lue est comparée aux suivis de tous les membres et les correspondances vont dans al_hits.
// La pastille ne fait donc qu'un comptage.
import { BASE, cache, get, lotCache, prefere, typeDe, simplesComplets } from './_pmu.js';

export const TYPES = { cheval: 'Cheval', prop: 'Propriétaire', entr: 'Entraîneur', monte: 'Jockey ou driver' };
export const MAX_SUIVIS = 200;

let _pret = false;
export async function initAlertes(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS al_suivis (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type TEXT NOT NULL,
      nom TEXT NOT NULL, cle TEXT NOT NULL, cree TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (user_id, type, cle))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS al_courses (jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, heure INTEGER,
      etat INTEGER NOT NULL DEFAULT 0, lu TEXT, essai INTEGER, PRIMARY KEY (jour, r, c))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS al_partants (jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, num INTEGER NOT NULL,
      cheval TEXT, prop TEXT, entr TEXT, monte TEXT, hippo TEXT, disc TEXT, prix TEXT, heure INTEGER, np INTEGER NOT NULL DEFAULT 0,
      place INTEGER, PRIMARY KEY (jour, r, c, num))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS al_hits (user_id INTEGER NOT NULL, jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL,
      num INTEGER NOT NULL, type TEXT NOT NULL, nom TEXT, vu INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, jour, r, c, num, type))`),
    db.prepare('CREATE INDEX IF NOT EXISTS al_hits_u ON al_hits (user_id, vu, jour)'),
    db.prepare('CREATE TABLE IF NOT EXISTS al_jours (jour TEXT PRIMARY KEY, prog INTEGER)'),
  ]);
  _pret = true;
}

export const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const discDe = (d) => (/ATTELE|MONTE/.test(d || '') ? 'Trot' : /HAIE|STEEPLE|CROSS/.test(d || '') ? 'Obstacle' : /PLAT/.test(d || '') ? 'Plat' : '');

// Clé de recherche d'un nom : sans accents, sans civilité, sans ponctuation, en minuscules
const CIV = /^(m|mm|mme|mmes|mlle|mr|mrs|ms|dr|sr|sra)$/;
export function mots(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !CIV.test(w)); }
export function cleDe(type, nom) { const m = mots(nom); return type === 'cheval' ? m.join('') : m.join(' '); }

// Le nom suivi correspond-il au nom du programme ? Cheval : nom identique (espaces et ponctuation ignorés).
// Personnes : chaque mot suivi se retrouve dans le nom du PMU, dans n'importe quel ordre ; une initiale du PMU
// (« R. BOUCHERA ») vaut le prénom (« Robert Bouchera »).
export function correspond(type, cle, nomPmu) {
  if (!cle || !nomPmu) return false;
  if (type === 'cheval') return cleDe('cheval', nomPmu) === cle;
  const P = mots(nomPmu);
  return cle.split(' ').every((w) => P.some((p) => p === w || (p.length === 1 && w.length > 1 && w[0] === p)));
}
const COL = { cheval: 'cheval', prop: 'prop', entr: 'entr', monte: 'monte' };

// Correspondances d'une liste de partants avec une liste de suivis → requêtes d'insertion dans al_hits
function hitsStmts(db, partants, suivis) {
  const q = [];
  for (const p of partants) for (const s of suivis) {
    if (correspond(s.type, s.cle, p[COL[s.type]])) q.push(db.prepare('INSERT OR IGNORE INTO al_hits (user_id, jour, r, c, num, type, nom) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(s.user_id, p.jour, p.r, p.c, p.num, s.type, s.nom));
  }
  return q;
}
async function lots(db, q) { for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50)); }

// Programme d'un jour : met les courses françaises en file et reporte les places des courses courues
async function lireProgramme(db, iso) {
  const d = pmuDate(iso);
  const prog = await cache(db, 'prog-' + d, 600, () => get(`${BASE}/${d}`));
  const R = ((prog && prog.programme && prog.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
  const q = [];
  const sansPlace = new Set(((await db.prepare('SELECT DISTINCT r, c FROM al_partants WHERE jour = ? AND place IS NULL AND np = 0').bind(iso).all()).results || []).map((x) => x.r + '-' + x.c));
  for (const r of R) for (const c of r.courses || []) {
    q.push(db.prepare('INSERT OR IGNORE INTO al_courses (jour, r, c, heure) VALUES (?, ?, ?, ?)').bind(iso, r.numOfficiel, c.numOrdre, c.heureDepart || null));
    const G = Array.isArray(c.ordreArrivee) ? c.ordreArrivee.map((g) => (Array.isArray(g) ? g : [g]).map(Number)) : [];
    if (G.length && sansPlace.has(r.numOfficiel + '-' + c.numOrdre)) {
      let rang = 1; const pl = {};
      for (const g of G) { for (const n of g) pl[n] = rang; rang += g.length; }
      // les chevaux hors de l'arrivée publiée : 0 (non placés)
      q.push(db.prepare('UPDATE al_partants SET place = 0 WHERE jour = ? AND r = ? AND c = ? AND np = 0 AND place IS NULL').bind(iso, r.numOfficiel, c.numOrdre));
      for (const n in pl) q.push(db.prepare('UPDATE al_partants SET place = ? WHERE jour = ? AND r = ? AND c = ? AND num = ?').bind(pl[n], iso, r.numOfficiel, c.numOrdre, +n));
    }
  }
  // l'ordre compte : les places exactes passent après la mise à 0
  await lots(db, q);
  await db.prepare('INSERT INTO al_jours (jour, prog) VALUES (?, ?) ON CONFLICT(jour) DO UPDATE SET prog = excluded.prog').bind(iso, Date.now()).run();
  return prog;
}

// Avance la lecture : programme (au plus toutes les 15 minutes par jour), puis quelques courses
let _dernier = 0;
export async function avancer(db, max = 6) {
  if (Date.now() - _dernier < 40000) return 0; // une fois toutes les 40 secondes par instance
  _dernier = Date.now();
  await initAlertes(db);
  const auj = jourParis(0), dem = jourParis(1), now = Date.now();
  const J = new Map(((await db.prepare('SELECT jour, prog FROM al_jours WHERE jour IN (?, ?)').bind(auj, dem).all()).results || []).map((x) => [x.jour, x.prog]));
  const progs = {};
  for (const iso of [auj, dem]) {
    if (!J.get(iso) || now - J.get(iso) > 15 * 60000) { try { progs[iso] = await lireProgramme(db, iso); } catch (e) { /* PMU indisponible */ } }
  }
  // courses à lire : jamais lues, ou lues la veille (relues le jour même : non-partants, montes)
  const L = (await db.prepare(`SELECT jour, r, c, etat FROM al_courses WHERE jour IN (?, ?) AND (etat = 0 OR (jour = ? AND (lu IS NULL OR lu < ?)))
    AND (essai IS NULL OR essai < ?) ORDER BY jour, r, c LIMIT ?`).bind(auj, dem, auj, auj, now - 10 * 60000, max).all()).results || [];
  if (L.length) {
    const prog = {};
    for (const x of L) if (!prog[x.jour]) prog[x.jour] = progs[x.jour] || await cache(db, 'prog-' + pmuDate(x.jour), 600, () => get(`${BASE}/${pmuDate(x.jour)}`));
    const items = L.map((x) => { const d = pmuDate(x.jour); return { cle: `part-${d}-R${x.r}C${x.c}`, url: `${BASE}/${d}/R${x.r}/C${x.c}/participants`, ttl: () => 1800 }; });
    const M = await lotCache(db, items);
    const suivis = (await db.prepare('SELECT user_id, type, nom, cle FROM al_suivis').all()).results || [];
    const q = [], nouveaux = [];
    for (const x of L) {
      const d = pmuDate(x.jour), parts = M.get(`part-${d}-R${x.r}C${x.c}`);
      const P = (parts && parts.participants) || [];
      if (!P.length) { q.push(db.prepare('UPDATE al_courses SET essai = ? WHERE jour = ? AND r = ? AND c = ?').bind(now, x.jour, x.r, x.c)); continue; }
      const reu = ((prog[x.jour] && prog[x.jour].programme && prog[x.jour].programme.reunions) || []).find((r) => r.numOfficiel === x.r);
      const co = reu && (reu.courses || []).find((k) => k.numOrdre === x.c);
      const hippo = (reu && reu.hippodrome && (reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong)) || '';
      q.push(db.prepare('DELETE FROM al_partants WHERE jour = ? AND r = ? AND c = ? AND place IS NULL').bind(x.jour, x.r, x.c));
      for (const p of P) {
        const row = { jour: x.jour, r: x.r, c: x.c, num: p.numPmu, cheval: p.nom || '', prop: String(p.proprietaire || '').trim(), entr: String(p.entraineur || '').trim(),
          monte: String(p.driver || p.jockey || '').trim() };
        nouveaux.push(row);
        q.push(db.prepare(`INSERT OR IGNORE INTO al_partants (jour, r, c, num, cheval, prop, entr, monte, hippo, disc, prix, heure, np) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(x.jour, x.r, x.c, p.numPmu, row.cheval, row.prop, row.entr, row.monte, hippo, discDe(co && co.discipline), (co && co.libelle) || '', (co && co.heureDepart) || null, p.statut === 'NON_PARTANT' ? 1 : 0));
      }
      q.push(db.prepare('UPDATE al_courses SET etat = 1, lu = ?, essai = ? WHERE jour = ? AND r = ? AND c = ?').bind(auj, now, x.jour, x.r, x.c));
    }
    await lots(db, q.concat(hitsStmts(db, nouveaux, suivis)));
  }
  // ménage (une fois par jour et par instance) : partants de plus de 10 jours, alertes de plus de 60 jours
  if (!avancer._menage || avancer._menage !== auj) {
    avancer._menage = auj;
    const vieux = jourParis(-10), tresVieux = jourParis(-60);
    try { await db.batch([db.prepare('DELETE FROM al_partants WHERE jour < ?').bind(vieux), db.prepare('DELETE FROM al_courses WHERE jour < ?').bind(vieux),
      db.prepare('DELETE FROM al_jours WHERE jour < ?').bind(vieux), db.prepare('DELETE FROM al_hits WHERE jour < ?').bind(tresVieux)]); } catch (e) { /* */ }
  }
  return L.length;
}

// Un nouveau suivi : cherche tout de suite ses partants d'aujourd'hui et de demain déjà lus
export async function hitsDuSuivi(db, s) {
  const col = COL[s.type];
  const mot = s.type === 'cheval' ? null : s.cle.split(' ').sort((a, b) => b.length - a.length)[0];
  const sql = `SELECT jour, r, c, num, ${col} AS v FROM al_partants WHERE jour >= ?` + (mot ? ` AND lower(${col}) LIKE ?` : '');
  const args = mot ? [jourParis(0), '%' + mot + '%'] : [jourParis(0)];
  const L = ((await db.prepare(sql).bind(...args).all()).results || []).filter((p) => correspond(s.type, s.cle, p.v));
  await lots(db, L.map((p) => db.prepare('INSERT OR IGNORE INTO al_hits (user_id, jour, r, c, num, type, nom) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(s.user_id, p.jour, p.r, p.c, p.num, s.type, s.nom)));
  return L.length;
}

// Rapports simples (gagnant, placé) d'un cheval, pour 1 €
export function simples(blocs, num) {
  const out = {}; const pick = {};
  for (const b of Array.isArray(blocs) ? blocs : []) {
    if (!b || b.rembourse) continue;
    const k = typeDe(b);
    if (k !== 'SIMPLE_GAGNANT' && k !== 'SIMPLE_PLACE') continue;
    if (prefere(pick[k], b)) pick[k] = b;
  }
  for (const k of Object.keys(pick)) {
    const r = (pick[k].rapports || []).find((x) => String(x.combinaison || '').trim().split(/\D+/).filter(Boolean).map(Number).join('-') === String(num));
    if (r && Number(r.dividendePourUnEuro) > 0) out[k === 'SIMPLE_GAGNANT' ? 'g' : 'p'] = Number(r.dividendePourUnEuro) / 100;
  }
  return out;
}

// Les alertes d'un membre (du jour il y a 7 jours à demain)
export async function alertesDe(db, uid) {
  const L = (await db.prepare(`SELECT h.jour, h.r, h.c, h.num, h.type, h.nom, h.vu, p.cheval, p.prop, p.entr, p.monte, p.hippo, p.disc, p.prix, p.heure, p.np, p.place
    FROM al_hits h LEFT JOIN al_partants p ON p.jour = h.jour AND p.r = h.r AND p.c = h.c AND p.num = h.num
    WHERE h.user_id = ? AND h.jour >= ? ORDER BY h.jour DESC, p.heure, h.r, h.c, h.num`).bind(uid, jourParis(-7)).all()).results || [];
  const par = new Map();
  for (const x of L) {
    const k = x.jour + '-' + x.r + '-' + x.c + '-' + x.num;
    if (!par.has(k)) par.set(k, { jour: x.jour, r: x.r, c: x.c, num: x.num, cheval: x.cheval, prop: x.prop, entr: x.entr, monte: x.monte, hippo: x.hippo,
      disc: x.disc, prix: x.prix, heure: x.heure, np: !!x.np, place: x.place, nouveau: false, raisons: [] });
    const a = par.get(k);
    a.raisons.push({ type: x.type, typeNom: TYPES[x.type], nom: x.nom });
    if (!x.vu) a.nouveau = true;
  }
  const A = [...par.values()];
  // rapports simples des chevaux placés (au plus 12 courses par appel)
  const pl = A.filter((a) => a.place >= 1 && a.place <= 3).slice(0, 12);
  if (pl.length) {
    try {
      const M = await lotCache(db, pl.map((a) => { const d = pmuDate(a.jour); return { cle: `rap3-${d}-R${a.r}C${a.c}`, url: `${BASE}/${d}/R${a.r}/C${a.c}/rapports-definitifs`, ttl: (x) => (simplesComplets(x) ? 86400 : 60) }; }));
      for (const a of pl) a.rapports = simples(M.get(`rap3-${pmuDate(a.jour)}-R${a.r}C${a.c}`), a.num);
    } catch (e) { /* rapports pas encore publiés */ }
  }
  return A;
}

export async function nonVus(db, uid) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM (SELECT DISTINCT jour, r, c, num FROM al_hits WHERE user_id = ? AND vu = 0 AND jour >= ?)').bind(uid, jourParis(0)).first();
  return (r && r.n) || 0;
}
