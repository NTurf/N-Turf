// Les chevaux (05/12/2026, un membre : « Bruno, tu as oublié l'essentiel : les chevaux ») : une fiche par cheval, dans chaque pays.
// Rien d'inventé : l'historique vient des partants et des places officielles que le site enregistre déjà (an_partants pour la
// France, ai_partants pour l'étranger) ; l'identité et le palmarès complet (courses, victoires, places, gains, origines)
// viennent du programme officiel (PMU, ou ATG pour la Scandinavie), gardés dans ch_fiches à chaque lecture d'une course.
import { cache, get, BASE } from './_pmu.js';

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
  // recherche par nom : un index sur le nom du cheval (France et étranger)
  try { await db.prepare('CREATE INDEX IF NOT EXISTS an_part_cheval ON an_partants (cheval)').run(); } catch (e) { /* table pas encore créée */ }
  try { await db.prepare('CREATE INDEX IF NOT EXISTS ai_part_cheval ON ai_partants (pays, cheval)').run(); } catch (e) { /* table pas encore créée */ }
  _pret = true;
}

// Identité et palmarès d'un partant du PMU (France, Belgique, Allemagne, Pays-Bas, Hong Kong) — gains en centimes au PMU
const SEXE = { MALES: 'Mâle', FEMELLES: 'Femelle', HONGRES: 'Hongre' };
export function fichePmuStmt(db, pays, disc, p, jour) {
  const g = p.gainsParticipant || {};
  return db.prepare(`INSERT INTO ch_fiches (pays, fam, nom, sexe, age, race, robe, pere, mere, prop, entr, elev, musique, courses, victoires, places, gains, gains_an, devise, jour)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '€', ?) ON CONFLICT(pays, fam, nom) DO UPDATE SET
    sexe = excluded.sexe, age = excluded.age, race = excluded.race, robe = excluded.robe, pere = excluded.pere, mere = excluded.mere, prop = excluded.prop,
    entr = excluded.entr, elev = excluded.elev, musique = excluded.musique, courses = excluded.courses, victoires = excluded.victoires, places = excluded.places,
    gains = excluded.gains, gains_an = excluded.gains_an, jour = excluded.jour WHERE excluded.jour >= COALESCE(ch_fiches.jour, '')`)
    .bind(pays, famille(disc), String(p.nom || '').trim(), SEXE[p.sexe] || p.sexe || null, +p.age || null, p.race || null, (p.robe && p.robe.libelleLong) || null,
      p.nomPere || null, p.nomMere || null, p.proprietaire || null, p.entraineur || null, p.eleveur || null, p.musique || null,
      +p.nombreCourses || 0, +p.nombreVictoires || 0, +p.nombrePlaces || 0,
      g.gainsCarriere != null ? Math.round(+g.gainsCarriere) / 100 : null, g.gainsAnneeEnCours != null ? Math.round(+g.gainsAnneeEnCours) / 100 : null, jour);
}

// Fiche d'un cheval français : historique + identité (lue au PMU si on ne l'a pas encore)
async function ficheFR(db, nom, fam) {
  const H = ((await db.prepare(`SELECT x.jour, x.reunion, x.course, x.num, x.hippo, x.prix, x.disc, x.place, x.entr, x.monte, x.elev, x.ecurie,
      e.nom AS entraineur, m.nom AS jockey FROM an_partants x LEFT JOIN an_pros e ON e.id = x.entr LEFT JOIN an_pros m ON m.id = x.monte
      WHERE x.cheval = ? ORDER BY x.jour DESC, x.reunion, x.course LIMIT 200`).bind(nom).all()).results || [])
    .filter((x) => !fam || famille(x.disc) === fam);
  if (!H.length) return null;
  const f = fam || famille(H[0].disc);
  let id = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(f, nom).first();
  // identité absente ou ancienne : relue dans les partants de sa dernière course (gardés en cache)
  if (!id || (id.jour || '') < H[0].jour) {
    try {
      const x = H[0], d = pmuDate(x.jour);
      const parts = await cache(db, `part-${d}-R${x.reunion}C${x.course}`, x.jour < jourParis(0) ? 86400 : 600, () => get(`${BASE}/${d}/R${x.reunion}/C${x.course}/participants`));
      const p = ((parts && parts.participants) || []).find((y) => String(y.nom || '').trim() === nom);
      if (p) { await fichePmuStmt(db, 'FR', x.disc, p, x.jour).run(); id = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(f, nom).first(); }
    } catch (e) { /* identité à la prochaine visite */ }
  }
  const auj = jourParis(0);
  return {
    pays: 'FR', nom, fam: f, identite: id || null,
    pros: { entr: H.find((x) => x.entr) ? { id: H.find((x) => x.entr).entr, nom: H.find((x) => x.entr).entraineur } : null,
      elev: H.find((x) => x.elev) ? { id: H.find((x) => x.elev).elev } : null, ecurie: H.find((x) => x.ecurie) ? { id: H.find((x) => x.ecurie).ecurie } : null },
    prochaines: H.filter((x) => x.place === null && x.jour >= auj).reverse().map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, r: x.reunion, c: x.course, num: x.num, jockey: x.jockey, monte: x.monte })),
    courses: H.filter((x) => x.place !== null).map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, r: x.reunion, c: x.course, num: x.num, place: x.place, disc: x.disc, jockey: x.jockey, monte: x.monte, entraineur: x.entraineur, entr: x.entr })),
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
  return {
    pays, nom, fam: f, identite: id,
    pros: { entr: H.find((x) => x.entr) ? { id: H.find((x) => x.entr).entr, nom: H.find((x) => x.entr).entraineur } : null, elev: H.find((x) => x.elev) ? { id: H.find((x) => x.elev).elev, nom: H.find((x) => x.elev).eleveur } : null },
    prochaines: H.filter((x) => (x.place === null) && x.jour >= auj).reverse().map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, c: x.course, num: x.num, rid: x.rid, jockey: x.jockey, monte: x.monte })),
    courses: H.filter((x) => x.place !== null).map((x) => ({ jour: x.jour, hippo: x.hippo, prix: x.prix, c: x.course, num: x.num, place: x.place, disc: x.disc, rid: x.rid, jockey: x.jockey, monte: x.monte, entraineur: x.entraineur, entr: x.entr })),
  };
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
  return { pays, q, recherche: !!q, chevaux: [...M.values()].sort((a, b) => (b.dernier > a.dernier ? 1 : b.dernier < a.dernier ? -1 : 0)).slice(0, 60) };
}
