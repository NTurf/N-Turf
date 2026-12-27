// Qualifications du trot (19/12/2026) — d'après les pages publiques de LeTrot (letrot.com/courses/qualifications).
// Les pages contiennent leurs données en JSON dans un attribut (:program / :current-meeting) : on le lit, sans rien d'autre.
import { cache } from './_pmu.js';
import { prepChevaux, ficheQualifStmt } from './_chevaux.js';

const BASE = 'https://www.letrot.com';
const ENT = { '&quot;': '"', '&#039;': "'", '&#39;': "'", '&amp;': '&', '&lt;': '<', '&gt;': '>' };
const deco = (s) => s.replace(/&(quot|#0?39|amp|lt|gt);/g, (m) => ENT[m] || m);

export function attrJson(html, tag, attr) {
  const i = html.indexOf('<' + tag); if (i < 0) return null;
  const k = html.indexOf(attr + '="', i); if (k < 0) return null;
  const d = k + attr.length + 2, f = html.indexOf('"', d); if (f < 0) return null;
  try { return JSON.parse(deco(html.slice(d, f))); } catch (e) { return null; }
}

async function page(chemin) {
  const r = await fetch(BASE + chemin, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; N-TURF; +https://n-turf.net)', 'Accept': 'text/html' } });
  if (!r.ok) throw new Error('LeTrot ' + r.status);
  return r.text();
}

const seance = (m) => ({ id: m.seanceId, jour: m.dateReunion, heure: m.heureReunion, hippo: m.nomHippodrome, engages: m.nbEngages || 0,
  qualifies: m.nbQualifies || 0, termine: !!m.termine, annule: !!m.annule, filme: !!m.isFilmed, url: BASE + (m.url || ('/courses/qualifications/' + m.dateReunion + '/' + m.numHippodrome + '/' + m.seanceId)) });

// Liste des séances : 7 jours passés + 7 jours à venir
export async function calendrier(db) {
  const cal = await calendrier7(db);
  let arch = [];
  try { const r = await db.prepare('SELECT data FROM pmu_cache WHERE cle = ?').bind('qualifs:archive').first(); if (r) arch = JSON.parse(r.data); } catch (e) {}
  // Historique (une seule fois) : LeTrot sert les séances passées par intervalle de dates
  if (!arch.some((x) => x.jour < '2026-12-01')) {
    try {
      const auj = new Date().toISOString().slice(0, 10);
      for (const iv of ['2025-01-01_2025-12-31', '2026-01-01_' + auj]) {
        const j = attrJson(await page('/courses/qualifications/interval?interval=' + iv), 'program-qualification', ':program');
        const M = (j && j.meetings) || {};
        for (const d of Object.keys(M)) for (const m of M[d] || []) { const x = seance(m); if (x.termine && !x.annule) arch.push(x); }
      }
    } catch (e) {}
  }
  const par = {}; arch.concat(cal).forEach((x) => { par[x.id] = x; });
  const tout = Object.values(par).sort((a, b) => (a.jour + a.heure < b.jour + b.heure ? 1 : -1)).slice(0, 4000);
  const finies = tout.filter((x) => x.termine && !x.annule);
  if (finies.length !== arch.length || (cal[0] && !arch.some((x) => x.id === cal[0].id && x.termine === cal[0].termine))) {
    try { await db.prepare('INSERT INTO pmu_cache (cle, data, expire) VALUES (?, ?, ?) ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire')
      .bind('qualifs:archive', JSON.stringify(finies), Date.now() + 3650 * 86400000).run(); } catch (e) {}
  }
  return tout;
}

async function calendrier7(db) {
  return cache(db, 'qualifs:cal2', 600, async () => {
    const L = [];
    for (const p of ['/courses/qualifications/precedents-jours', '/courses/qualifications/prochains-jours']) {
      const j = attrJson(await page(p), 'program-qualification', ':program');
      const M = (j && j.meetings) || {};
      for (const d of Object.keys(M)) for (const m of M[d] || []) L.push(seance(m));
    }
    const vus = {}; return L.filter((s) => s.id && !vus[s.id] && (vus[s.id] = 1)).sort((a, b) => (a.jour + a.heure < b.jour + b.heure ? 1 : -1));
  });
}

const QUALIF_VIDE = /^0'00/;

// Fiches Coulisses des Courses des poulains qualifiés (25/12/2026, Bruno) : à chaque résultat récupéré, la fiche de chaque
// qualifié est créée automatiquement dans ch_fiches si elle n'existe pas (voir ficheQualifStmt, qui n'écrase
// jamais une fiche de course plus riche). Un marqueur par séance évite de refaire le travail à chaque passage.
export async function publierSeance(db, s, r) {
  if (!s || !r || !Array.isArray(r.chevaux) || !r.chevaux.length) return 0;
  const cle = 'qualifs:fiche:' + s.id;
  try { if (await db.prepare('SELECT cle FROM pmu_cache WHERE cle = ?').bind(cle).first()) return 0; } catch (e) { return 0; }
  await prepChevaux(db);
  const vus = new Set(), q = [];
  for (const c of r.chevaux) {
    const nom = String(c.nom || '').toUpperCase().trim();
    if (!nom || vus.has(nom)) continue;
    vus.add(nom); q.push(ficheQualifStmt(db, c, s));
  }
  q.push(db.prepare('INSERT INTO pmu_cache (cle, data, expire) VALUES (?, ?, ?) ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire')
    .bind(cle, '1', Date.now() + 3650 * 86400000));
  for (let i = 0; i < q.length; i += 60) await db.batch(q.slice(i, i + 60));
  return vus.size;
}

// Rattrapage des fiches pour les résultats déjà gardés avant cette fonction : borné par passage (12 séances),
// début de l'année en cours d'abord, puis le reste dans l'ordre chronologique, comme le rattrapage des résultats.
export async function publierFiches(db, cal, G, budget = 12) {
  const annee = new Date().toISOString().slice(0, 4);
  const faites = new Set();
  try {
    const L = (await db.prepare("SELECT cle FROM pmu_cache WHERE cle LIKE 'qualifs:fiche:%'").all()).results || [];
    L.forEach((x) => faites.add(Number(x.cle.slice(14))));
  } catch (e) { return { publiees: 0, restantes: 0 }; }
  // 26/12/2026 (Bruno : trop peu de qualifiés) : les séances récentes d'abord, leurs poulains n'ont pas encore couru.
  const manque = cal.filter((s) => s.termine && !s.annule && G[s.id] && !faites.has(s.id))
    .sort((a, b) => (a.jour < b.jour ? 1 : -1));
  const file = manque.filter((s) => s.jour >= annee + '-01-01').concat(manque.filter((s) => s.jour < annee + '-01-01')).slice(0, budget);
  let n = 0;
  for (const s of file) { try { n += await publierSeance(db, s, G[s.id]); } catch (e) { /* à la prochaine visite */ } }
  return { publiees: n, restantes: manque.length - file.length };
}

// Résultats d'une séance terminée : qualifiés seulement (temps réalisé), du plus rapide au plus lent
export async function resultats(db, s) {
  if (!s.termine || !s.url) return null;
  const r = await cache(db, 'qualifs:res:' + s.id, 3650 * 86400, async () => {
    const m = attrJson(await page(s.url.replace(BASE, '')), 'meeting-detail', ':current-meeting');
    const q = m && m.qualification && m.qualification.qualifResults;
    if (!q || !Array.isArray(q.results)) throw new Error('résultats illisibles');
    const L = q.results.filter((x) => x.reduction && !QUALIF_VIDE.test(x.reduction)).map((x) => ({
      nom: x.name, sexe: x.sexe, age: x.age, pere: x.father, mere: x.mother, pm: x.fathersMother, entr: x.coach,
      red: x.reduction, spec: x.speciality && x.speciality !== '-' ? x.speciality : '', lot: x.lot }));
    return { presentes: Number(q.nbPresent) || 0, qualifies: Number(q.nbQualifie) || L.length, chevaux: L };
  });
  // Leurs fiches Coulisses des Courses sont mises en ligne automatiquement, sans bloquer l'affichage si ça échoue.
  try { await publierSeance(db, s, r); } catch (e) { /* à la prochaine visite */ }
  return r;
}

// Rattrapage historique (25/12/2026, Bruno : les qualifiés quasiment depuis le début de l'année) :
// les séances anciennes sont archivées mais leurs résultats n'ont jamais été récupérés (chevaux: null).
// À chaque passage, on en cherche un lot borné, les plus anciennes de l'année en cours d'abord,
// puis celles de l'année précédente, en parallèle par petits paquets pour ne pas marteler LeTrot.
export async function rattraper(db, cal, G, budget = 12) {
  const annee = new Date().toISOString().slice(0, 4);
  const manque = cal.filter((s) => s.termine && !s.annule && !G[s.id] && s.jour >= (Number(annee) - 1) + '-01-01')
    .sort((a, b) => (a.jour < b.jour ? 1 : -1));
  // 26/12/2026 (Bruno : une cinquantaine de qualifiés seulement) : priorité aux séances récentes de l'année
  // en cours (poulains pas encore courus, disponibles en droits d'éleveur), puis le reste en remontant.
  const file = manque.filter((s) => s.jour >= annee + '-01-01').concat(manque.filter((s) => s.jour < annee + '-01-01')).slice(0, budget);
  for (let i = 0; i < file.length; i += 6) {
    await Promise.all(file.slice(i, i + 6).map(async (s) => { try { G[s.id] = await resultats(db, s); } catch (e) {} }));
  }
  return { cherchees: file.length, restantes: manque.length - file.length };
}

// Tous les résultats déjà gardés, en une lecture
export async function resultatsGardes(db) {
  const R = {};
  try {
    const L = (await db.prepare("SELECT cle, data FROM pmu_cache WHERE cle LIKE 'qualifs:res:%'").all()).results || [];
    for (const x of L) { try { R[Number(x.cle.slice(12))] = JSON.parse(x.data); } catch (e) {} }
  } catch (e) {}
  return R;
}
