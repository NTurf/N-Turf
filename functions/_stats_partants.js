// STATISTIQUES DES PARTANTS (05/12/2026, à la manière de Paris-Turf, vidéo de Bruno) — tous les pays
// Pour chaque cheval d'une course, à partir de nos annuaires (toutes ses courses depuis le début de l'annuaire) :
//   courses, victoires (1er), places (2e et 3e) — en tout, avec le driver du jour, avec l'entraîneur du jour, sur
//   l'hippodrome du jour — et le nombre de jours depuis sa dernière course.
// En nombres, pas en pourcentages (Bruno). Les homonymes sont écartés en ne gardant que la même discipline.
import { lireCourseAnnuaire } from './_annuaire.js';
import { prepInt } from './_annuaire_int.js';
import { lireCourseInt } from './_annuaire_int.js';
import { cache, get, BASE } from './_pmu.js';
import { infosCourse } from './_chevaux.js';
// Chrono (06/12/2026, Bruno : « qui a le meilleur chrono sur cette distance-là ») : meilleure réduction kilométrique
// de chaque cheval dans chaque filtre, seulement en attelé pour une course attelée (en monté pour une course montée).
// « Sur cette distance » : ses courses à 100 m près de la distance du jour (France ; le détail vient de an_partants).
const PROCHE = 100;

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
    if (x.dist) s.dist = vide();
    let der = null;
    for (const h of H) {
      if (h.cheval !== x.cheval || h.jour >= jour || h.place === null || h.place === undefined) continue;
      if (x.disc && h.disc && h.disc !== x.disc) continue;
      const chr = h.rk && x.spec && h.spec === x.spec;
      const add = (k) => { s[k].c++; if (h.place === 1) s[k].v++; else if (h.place === 2 || h.place === 3) s[k].p++; if (chr && (!s[k].rk || h.rk < s[k].rk)) s[k].rk = h.rk; };
      add('tout');
      if (x.monte && h.monte === x.monte) add('driver');
      if (x.entr && h.entr === x.entr) add('entr');
      if (x.hippo && h.hippo === x.hippo) add('hippo');
      if (s.dist && h.dist && Math.abs(h.dist - x.dist) <= PROCHE && (!x.spec || !h.spec || h.spec === x.spec)) add('dist');
      if (!der || h.jour > der) der = h.jour;
    }
    if (der) s.jours = Math.round((Date.parse(jour + 'T12:00:00Z') - Date.parse(der + 'T12:00:00Z')) / 86400000);
    out[x.num] = s;
  }
  return out;
}
async function histo(db, table, cle, noms, extra, det) {
  const H = [];
  for (let i = 0; i < noms.length; i += 40) {
    const lot = noms.slice(i, i + 40);
    H.push(...((await db.prepare(`SELECT cheval, jour, disc, entr, monte, hippo, place${det ? ', dist, spec, rk' : ''} FROM ${table} WHERE ${extra ? extra + ' AND ' : ''}cheval IN (${lot.map(() => '?').join(',')})`)
      .bind(...cle, ...lot).all()).results || []));
  }
  return H;
}
// France : course du jour par réunion et numéro (comme le PMU)
export async function statsCourseFr(db, jour, r, c) {
  await index(db);
  await lireCourseAnnuaire(db, jour, r, c);
  const P = (await db.prepare('SELECT num, cheval, disc, entr, monte, hippo, dist, spec FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?').bind(jour, r, c).all()).results || [];
  if (!P.length) return carrierePmu(db, jour, r, c);
  // distance et spécialité du jour : lues au programme si la course a été enregistrée avant le 06/12/2026
  let dist = (P.find((x) => x.dist) || {}).dist || null, spec = (P.find((x) => x.spec) || {}).spec || null;
  if (!dist || !spec) {
    try {
      const d = jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4);
      const prog = await cache(db, 'prog-' + d, 600, () => get(`${BASE}/${d}`));
      const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((k) => k.numOfficiel === r);
      const co = reu && (reu.courses || []).find((k) => k.numOrdre === c);
      if (co) { const ic = infosCourse(co); dist = dist || ic.dist; spec = spec || ic.spec; }
    } catch (e) { /* sans distance : pas de filtre « sur cette distance » */ }
  }
  P.forEach((x) => { x.dist = dist; x.spec = spec; });
  const H = await histo(db, 'an_partants', [], [...new Set(P.map((x) => x.cheval))], '', true);
  return { debut: (await db.prepare('SELECT MIN(jour) AS d FROM an_partants').first()).d, dist, spec, chevaux: compter(jour, P, H) };
}
// Réunion étrangère du PMU hors de nos annuaires (Argentine, Uruguay, Afrique du Sud…) : la carrière de chaque cheval
// donnée par le PMU (courses, victoires, places). Pas de détail driver / entraîneur / hippodrome (partiel).
async function carrierePmu(db, jour, r, c) {
  const d = jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4);
  let parts = null;
  try { parts = await cache(db, `part-${d}-R${r}C${c}`, 300, () => get(`${BASE}/${d}/R${r}/C${c}/participants`)); } catch (e) { parts = null; }
  const L = (parts && parts.participants) || [];
  if (!L.length) return { attente: true, chevaux: {} };
  const chevaux = {};
  // 15/12/2026 : le PMU ne donne pas la carrière de certains pays (Espagne : Son Pardo… tout à 0) : on compte alors
  // sur la musique (dernières courses connues) — 1 = victoire, 2 et 3 = places
  const sansCarriere = L.every((p) => !(+p.nombreCourses));
  const parMusique = (m) => {
    const T = String(m || '').replace(/\(\d+\)/g, '').match(/(\d+|[A-Z])[a-z]/g) || [];
    const o = { c: T.length, v: 0, p: 0 }; T.forEach((t) => { const r = parseInt(t, 10); if (r === 1) o.v++; else if (r === 2 || r === 3) o.p++; }); return o;
  };
  for (const p of L) chevaux[p.numPmu] = { tout: sansCarriere ? parMusique(p.musique) : { c: +p.nombreCourses || 0, v: +p.nombreVictoires || 0, p: +p.nombrePlaces || 0 }, driver: null, entr: null, hippo: null, jours: null };
  return { partiel: true, musique: sansCarriere, chevaux };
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
