// STATISTIQUES DES PARTANTS (05/12/2026, à la manière de Paris-Turf, vidéo de Bruno) — tous les pays
// Pour chaque cheval d'une course, à partir de nos annuaires (toutes ses courses depuis le début de l'annuaire) :
//   courses, victoires (1er), places (2e et 3e) — en tout, avec le driver du jour, avec l'entraîneur du jour, sur
//   l'hippodrome du jour — et le nombre de jours depuis sa dernière course.
// En nombres, pas en pourcentages (Bruno). Les homonymes sont écartés en ne gardant que la même discipline.
import { lireCourseAnnuaire } from './_annuaire.js';
import { prepInt } from './_annuaire_int.js';
import { lireCourseInt } from './_annuaire_int.js';

let _idx = false;
async function index(db) {
  if (_idx) return;
  await db.prepare('CREATE INDEX IF NOT EXISTS an_part_cheval ON an_partants (cheval, jour)').run();
  await prepInt(db);
  await db.prepare('CREATE INDEX IF NOT EXISTS ai_part_cheval ON ai_partants (pays, cheval, jour)').run();
  _idx = true;
}
const vide = () => ({ c: 0, v: 0, p: 0 });
function compter(jour, P, H) {
  const out = {};
  for (const x of P) {
    const s = { tout: vide(), driver: vide(), entr: vide(), hippo: vide(), jours: null };
    let der = null;
    for (const h of H) {
      if (h.cheval !== x.cheval || h.jour >= jour || h.place === null || h.place === undefined) continue;
      if (x.disc && h.disc && h.disc !== x.disc) continue;
      const add = (k) => { s[k].c++; if (h.place === 1) s[k].v++; else if (h.place === 2 || h.place === 3) s[k].p++; };
      add('tout');
      if (x.monte && h.monte === x.monte) add('driver');
      if (x.entr && h.entr === x.entr) add('entr');
      if (x.hippo && h.hippo === x.hippo) add('hippo');
      if (!der || h.jour > der) der = h.jour;
    }
    if (der) s.jours = Math.round((Date.parse(jour + 'T12:00:00Z') - Date.parse(der + 'T12:00:00Z')) / 86400000);
    out[x.num] = s;
  }
  return out;
}
async function histo(db, table, cle, noms, extra) {
  const H = [];
  for (let i = 0; i < noms.length; i += 40) {
    const lot = noms.slice(i, i + 40);
    H.push(...((await db.prepare(`SELECT cheval, jour, disc, entr, monte, hippo, place FROM ${table} WHERE ${extra ? extra + ' AND ' : ''}cheval IN (${lot.map(() => '?').join(',')})`)
      .bind(...cle, ...lot).all()).results || []));
  }
  return H;
}
// France : course du jour par réunion et numéro (comme le PMU)
export async function statsCourseFr(db, jour, r, c) {
  await index(db);
  await lireCourseAnnuaire(db, jour, r, c);
  const P = (await db.prepare('SELECT num, cheval, disc, entr, monte, hippo FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, r, c).all()).results || [];
  if (!P.length) return { attente: true, chevaux: {} };
  const H = await histo(db, 'an_partants', [], [...new Set(P.map((x) => x.cheval))], '');
  return { debut: (await db.prepare('SELECT MIN(jour) AS d FROM an_partants').first()).d, chevaux: compter(jour, P, H) };
}
// Étranger : une course par son identifiant (rid)
export async function statsCourseInt(db, pays, rid) {
  await index(db);
  await lireCourseInt(db, pays, rid);
  const P = (await db.prepare('SELECT num, cheval, disc, entr, monte, hippo, jour FROM ai_partants WHERE rid = ? AND pays = ?').bind(rid, pays).all()).results || [];
  if (!P.length) return { attente: true, chevaux: {} };
  const H = await histo(db, 'ai_partants', [pays], [...new Set(P.map((x) => x.cheval))], 'pays = ?');
  return { debut: (await db.prepare('SELECT MIN(jour) AS d FROM ai_partants WHERE pays = ?').bind(pays).first()).d, chevaux: compter(P[0].jour, P, H) };
}
