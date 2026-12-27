import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { prepChevaux } from '../_chevaux.js';

// Croisement virtuel (Coulisses des Courses, 19/12/2026, Bruno : « on construit comme ça et on recherche ensuite ce qui manque »).
// Public. Ne prédit rien : montre seulement des faits passés tirés des chevaux vus sur nos courses (ch_fiches).
//   GET ?d=Trot|Galop&etalon=X&jument=Y
//   GET ?d=…&juments=début → suggestions de noms de juments (mères connues)
// Au galop, le PMU donne le père de la mère (pmere) : on montre les « affinités » étalon × père de la jument.
// Au trot, le père de la mère n'est pas fourni : la partie affinités est absente (dit clairement à l'écran).
const S = 'COUNT(*) AS produits, SUM(courses) AS courses, SUM(victoires) AS victoires, SUM(places) AS places, SUM(gains) AS gains';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepChevaux(db);
  try { await db.prepare('CREATE INDEX IF NOT EXISTS ch_fiches_mere ON ch_fiches (pays, fam, mere)').run(); } catch (e) { /* */ }
  const q = new URL(request.url).searchParams;
  const fam = q.get('d') === 'Galop' ? 'Galop' : 'Trot';
  const net = (x) => String(x || '').trim().toUpperCase().replace(/[%_]/g, '').slice(0, 60);
  const cache = { 'cache-control': 'public, max-age=1800' };

  if (q.has('juments')) {
    const m = net(q.get('juments'));
    if (m.length < 2) return json({ juments: [] });
    const r = await db.prepare(`SELECT mere AS nom, COUNT(*) n FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND mere LIKE ? GROUP BY mere ORDER BY n DESC LIMIT 15`).bind(fam, m + '%').all();
    return json({ juments: r.results || [] }, 200, cache);
  }

  const etalon = net(q.get('etalon')), jument = net(q.get('jument'));
  if (!etalon || !jument) return json({ erreur: 'Choisissez un étalon et une jument.' }, 400);

  const E = await db.prepare(`SELECT ${S} FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ?`).bind(fam, etalon).first();
  const J = await db.prepare(`SELECT ${S}, MAX(pmere) AS pmere FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND mere = ?`).bind(fam, jument).first();
  // les produits de la jument (avec leur père) : ses autres mariages
  const produitsJ = (await db.prepare(`SELECT nom, sexe, age, pere, courses, victoires, places, gains FROM ch_fiches
    WHERE pays = 'FR' AND fam = ? AND mere = ? ORDER BY gains DESC LIMIT 12`).bind(fam, jument).all()).results || [];
  // le croisement existe déjà ? (frères et sœurs propres)
  const deja = produitsJ.filter((p) => p.pere === etalon);
  // la jument a-t-elle couru elle-même (fiche connue) ? on en tire son père et sa mère
  const fJ = await db.prepare("SELECT nom, pere, mere, pmere, courses, victoires, gains FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(fam, jument).first();
  const fE = await db.prepare("SELECT nom, pere, mere, pmere, courses, victoires, gains FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(fam, etalon).first();
  const pereJ = (fJ && fJ.pere) || (J && J.pmere) || '';
  // affinités : produits de l'étalon dont la mère est une fille du même père que la jument (galop seulement)
  let affinite = null, affList = [];
  if (fam === 'Galop' && pereJ) {
    affinite = await db.prepare(`SELECT ${S} FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ? AND pmere = ?`).bind(fam, etalon, pereJ).first();
    affList = (await db.prepare(`SELECT nom, mere, courses, victoires, gains FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ? AND pmere = ? ORDER BY gains DESC LIMIT 8`)
      .bind(fam, etalon, pereJ).all()).results || [];
  }
  // pedigree connu du poulain (jusqu'aux grands-parents quand on les a) et ancêtres communs repérés
  const ped = {
    pere: etalon, pereDuPere: (fE && fE.pere) || '', mereDuPere: (fE && fE.mere) || '',
    mere: jument, pereDeLaMere: pereJ, mereDeLaMere: (fJ && fJ.mere) || '',
  };
  const anc = [ped.pereDuPere, ped.mereDuPere, (fE && fE.pmere) || '', ped.pereDeLaMere, ped.mereDeLaMere].filter(Boolean);
  const communs = [...new Set(anc.filter((a, i) => anc.indexOf(a) !== i))];
  return json({ fam, etalon: { nom: etalon, ...(E || {}) }, jument: { nom: jument, ...(J || {}), couru: fJ || null }, produitsJ, deja,
    affinite: affinite && affinite.produits ? affinite : null, affList, ped, communs, affDispo: fam === 'Galop' }, 200, cache);
}
