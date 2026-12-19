// Qualifications du trot (19/12/2026) — d'après les pages publiques de LeTrot (letrot.com/courses/qualifications).
// Les pages contiennent leurs données en JSON dans un attribut (:program / :current-meeting) : on le lit, sans rien d'autre.
import { cache } from './_pmu.js';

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
  const par = {}; arch.concat(cal).forEach((x) => { par[x.id] = x; });
  const tout = Object.values(par).sort((a, b) => (a.jour + a.heure < b.jour + b.heure ? 1 : -1)).slice(0, 1500);
  const finies = tout.filter((x) => x.termine);
  if (finies.length !== arch.length || (cal[0] && !arch.some((x) => x.id === cal[0].id && x.termine === cal[0].termine))) {
    try { await db.prepare('INSERT INTO pmu_cache (cle, data, expire) VALUES (?, ?, ?) ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire')
      .bind('qualifs:archive', JSON.stringify(finies), Date.now() + 3650 * 86400000).run(); } catch (e) {}
  }
  return tout;
}

async function calendrier7(db) {
  return cache(db, 'qualifs:cal2', 1200, async () => {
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
// Résultats d'une séance terminée : qualifiés seulement (temps réalisé), du plus rapide au plus lent
export async function resultats(db, s) {
  if (!s.termine || !s.url) return null;
  return cache(db, 'qualifs:res:' + s.id, 3650 * 86400, async () => {
    const m = attrJson(await page(s.url.replace(BASE, '')), 'meeting-detail', ':current-meeting');
    const q = m && m.qualification && m.qualification.qualifResults;
    if (!q || !Array.isArray(q.results)) throw new Error('résultats illisibles');
    const L = q.results.filter((x) => x.reduction && !QUALIF_VIDE.test(x.reduction)).map((x) => ({
      nom: x.name, sexe: x.sexe, age: x.age, pere: x.father, mere: x.mother, pm: x.fathersMother, entr: x.coach,
      red: x.reduction, spec: x.speciality && x.speciality !== '-' ? x.speciality : '', lot: x.lot }));
    return { presentes: Number(q.nbPresent) || 0, qualifies: Number(q.nbQualifie) || L.length, chevaux: L };
  });
}
