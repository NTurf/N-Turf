// ÉTUDE « PRESSE · COEF · INDICE » DU QUINTÉ+ (06/12/2026, idée du fichier d'un ami de Bruno, en automatique)
// Chaque jour, pour la course Quinté+, six classements de 8 chevaux sont gardés AVANT le départ, puis comparés à l'arrivée :
//   - Presse : consensus des journaux relevés sur stats-quinte.com (page « presse-quinte »), barème 10-8-6-4-3-2-1-1
//     selon la place du cheval dans chaque journal (égalité : le plus cité, puis le plus petit numéro)
//   - Paris-Turf : le pronostic du journal Paris-Turf dans cette même liste
//   - Coef de réussite : 5 dernières courses DANS LA SPÉCIALITÉ du jour (musique PMU), coefficients 5-4-3-2-1 de la plus
//     récente à la plus ancienne, × (11 − place) ; 0, D, A, T, R ou place au-delà de 9 = 10 ; divisé par le nombre de
//     courses comptées (au moins 3). Plus c'est haut, mieux c'est. (Vérifié le 06/12 sur 2 Quintés du fichier de l'ami.)
//   - Indice de forme : place moyenne (même règle du 10) des courses des 3 derniers mois au trot (5 au galop), seulement
//     pour un cheval qui a couru depuis moins de 2 mois (performances détaillées du PMU) ; au moins 3 courses comptées
//     (il manque des courses : 10 chacune). Plus c'est bas, mieux c'est. Méthode approchée de celle de Paris-Turf.
//   - Coef + Indice : barème 10-8-6-4-3-2-1-1-0,9…0,1 sur les deux classements additionnés
//   - Synthèse N-TURF : celle du fichier Quinté+ publié par Bruno pour ce jour-là
// Bilan en euros et en nombres (pas de pourcentages, Bruno) : 1er cité joué 1 € gagnant + 1 € placé, et combien de fois
// les 8 chevaux contiennent le Tiercé, le Quarté+ et le Quinté+ (désordre).
import { BASE, cache, get, detailCourse } from './_pmu.js';
import { lireContenu } from './_auth.js';

const SQ = 'https://stats-quinte.com/presse-quinte/';
const BAREME8 = [10, 8, 6, 4, 3, 2, 1, 1];
const BAREME18 = [10, 8, 6, 4, 3, 2, 1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0];
export const NOMS_PCIF = [['presse', 'Presse'], ['pturf', 'Paris-Turf'], ['cr', 'Coef de réussite'], ['if', 'Indice de forme'], ['crif', 'Coef + Indice'], ['nturf', 'Synthèse N-TURF']];
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

let _pret = false;
async function prep(db) {
  if (_pret) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS etude_pcif (jour TEXT PRIMARY KEY, data TEXT NOT NULL, maj INTEGER NOT NULL)').run();
  _pret = true;
}
const isoParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuD = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const frD = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const val10 = (p) => (!p || p < 1 || p > 9 ? 10 : p);

// ---------- Presse (stats-quinte.com) ----------
export function lirePagePresse(html) {
  const t = norm(String(html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  // date du Quinté+ annoncé par la page : « … du dimanche 06 decembre 2026 »
  const m = t.match(/(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(\d{1,2})\s+([a-z]+)\s+(\d{4})/);
  const mois = m ? MOIS.indexOf(m[2]) : -1;
  const jour = m && mois >= 0 ? `${m[3]}-${String(mois + 1).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}` : null;
  const i = String(html || '').search(/Prono de la presse quint/i);
  const journaux = [];
  if (i >= 0) {
    const bloc = String(html).slice(i, i + 60000);
    const fin = bloc.search(/<\/table>/i);
    for (const x of (fin > 0 ? bloc.slice(0, fin) : bloc).matchAll(/<td[^>]*>([^<]{2,80})<\/td>\s*<td[^>]*>\s*([\d][\d\s\-]*)<\/td>/g)) {
      const L = x[2].split(/[^\d]+/).filter(Boolean).map(Number).filter((n) => n > 0 && n < 30);
      if (L.length >= 3) journaux.push({ nom: x[1].replace(/&#8217;/g, '’').replace(/&amp;/g, '&').trim(), L: L.slice(0, 8) });
    }
  }
  return { jour, journaux };
}
async function presseDuJour(db) {
  return cache(db, 'sq-presse', 1200, async () => {
    const r = await fetch(SQ, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', 'accept': 'text/html', 'accept-language': 'fr-FR,fr' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('stats-quinte ' + r.status);
    return lirePagePresse(await r.text());
  });
}
export function classerPresse(journaux, partants) {
  const pts = {}, cit = {};
  for (const j of journaux) j.L.forEach((n, i) => { pts[n] = (pts[n] || 0) + (BAREME8[i] || 0); cit[n] = (cit[n] || 0) + 1; });
  return Object.keys(pts).map(Number).filter((n) => !partants || partants.includes(n))
    .sort((a, b) => pts[b] - pts[a] || cit[b] - cit[a] || a - b);
}

// ---------- Coef de réussite (musique PMU) ----------
const LETTRE = (spec) => { const s = String(spec || '').toUpperCase(); return /MONTE/.test(s) ? 'm' : /ATTELE/.test(s) ? 'a' : /HAIE/.test(s) ? 'h' : /STEEPLE/.test(s) ? 's' : /CROSS/.test(s) ? 'c' : /PLAT/.test(s) ? 'p' : null; };
export function coefMusique(musique, lettre) {
  const L = [];
  for (const x of String(musique || '').replace(/\(\d+\)/g, ' ').matchAll(/(\d+|[A-Z])([a-z])/g)) {
    if (lettre && x[2] !== lettre) continue;
    L.push(val10(/^\d+$/.test(x[1]) ? +x[1] : 0));
    if (L.length === 5) break;
  }
  if (!L.length) return null;
  return L.reduce((s, p, i) => s + (5 - i) * (11 - p), 0) / Math.max(L.length, 3);
}

// ---------- Indice de forme (performances détaillées PMU) ----------
const famille = (d) => (/ATTELE|MONTE|TROT/i.test(String(d || '')) ? 'T' : 'G');
export function indiceForme(courses, jourMs, fam) {
  const K = (courses || []).map((k) => {
    const m = (k.participants || []).find((y) => y.itsHim) || {}, pl = m.place || {};
    return { j: Math.round((jourMs - +k.date) / 86400000), fam: famille(k.discipline), p: pl.place != null ? +pl.place : 0 };
  }).filter((k) => k.j > 0 && k.fam === fam);
  if (!K.length || Math.min(...K.map((k) => k.j)) > 60) return null;
  const P = K.filter((k) => k.j <= (fam === 'T' ? 92 : 153)).map((k) => val10(k.p));
  if (!P.length) return null;
  const n = Math.max(P.length, 3);
  return (P.reduce((a, b) => a + b, 0) + (n - P.length) * 10) / n;
}

function simples(det) {
  const out = { g: 0, gn: det.arrivee[0] || null, p: {} };
  for (const r of det.rapports || []) {
    if (r.nom === 'Gagnant') out.g = r.euros;
    const m = String(r.nom).match(/^Placé\s+(\d+)$/);
    if (m) out.p[m[1]] = r.euros;
  }
  return out;
}

// Mise à jour (au plus toutes les 10 minutes, toutes visites confondues) : veille, jour et lendemain
export async function avancerPcif(db, force) {
  await prep(db);
  const now = Date.now();
  if (!force) {
    const t = await db.prepare("SELECT expire FROM pmu_cache WHERE cle = 'pcif-tick'").first();
    if (t && t.expire > now) return;
    await db.prepare("INSERT INTO pmu_cache (cle, data, expire) VALUES ('pcif-tick', '1', ?) ON CONFLICT(cle) DO UPDATE SET expire = excluded.expire").bind(now + 600000).run();
  }
  let presse = null;
  try { presse = await presseDuJour(db); } catch (e) { presse = null; }
  const q = await lireContenu(db, 'quinte').catch(() => null);
  for (const iso of [isoParis(-1), isoParis(0), isoParis(1)]) {
    try { await majJour(db, iso, presse, q); } catch (e) { /* le jour suivant quand même */ }
  }
}

async function majJour(db, iso, presse, q) {
  const r0 = await db.prepare('SELECT data FROM etude_pcif WHERE jour = ?').bind(iso).first();
  const X = r0 ? JSON.parse(r0.data) : { jour: iso };
  if (X.fini) return;
  const d = pmuD(iso);
  const prog = await cache(db, 'prog-' + d, 120, () => get(`${BASE}/${d}`));
  let reu = null, c = null;
  for (const r of (prog && prog.programme && prog.programme.reunions) || []) { const x = (r.courses || []).find((k) => (k.paris || []).some((p) => p.codePari === 'QUINTE_PLUS')); if (x) { reu = r; c = x; break; } }
  if (!c) return;
  const det = await detailCourse(db, d, reu.numOfficiel, c);
  const vivants = det.partants.filter((p) => !p.np);
  const nums = vivants.map((p) => p.n);
  const avant = !det.arrivee.length && (!det.heure || Date.now() < det.heure);
  Object.assign(X, { R: reu.numOfficiel, C: c.numOrdre, hippo: (reu.hippodrome && (reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong)) || '', prix: det.libelle, heure: det.heure, nb: nums.length,
    noms: Object.fromEntries(det.partants.map((p) => [p.n, p.nom])), np: det.partants.filter((p) => p.np).map((p) => p.n) });
  if (avant || !X.cr) {
    // Coef de réussite et Indice de forme (recalculés jusqu'au départ : non-partants, musiques à jour)
    const lettre = LETTRE(det.specialite || det.discipline);
    const crv = Object.fromEntries(vivants.map((p) => [p.n, coefMusique(p.musique, lettre)]));
    let ifv = {};
    try {
      const P = await cache(db, `perf-${d}-R${X.R}C${X.C}`, avant ? 3 * 3600 : 7 * 86400, () => get(`https://online.turfinfo.api.pmu.fr/rest/client/61/programme/${d}/R${X.R}/C${X.C}/performances-detaillees/pretty`));
      const jourMs = Date.parse(iso + 'T12:00:00Z'), fam = famille(det.specialite || det.discipline);
      for (const y of (P && P.participants) || []) {
        const p = vivants.find((v) => String(v.nom).trim() === String(y.nomCheval || '').trim() || v.n === +y.numPmu);
        if (p) ifv[p.n] = indiceForme(y.coursesCourues, jourMs, fam);
      }
    } catch (e) { ifv = X.ifv || {}; }
    const cr = nums.slice().sort((a, b) => (crv[b] ?? -1) - (crv[a] ?? -1) || (ifv[a] ?? 99) - (ifv[b] ?? 99) || a - b);
    const ifc = nums.slice().sort((a, b) => (ifv[a] ?? 99) - (ifv[b] ?? 99) || (crv[b] ?? -1) - (crv[a] ?? -1) || a - b);
    const pts = {};
    cr.forEach((n, i) => { pts[n] = (pts[n] || 0) + (BAREME18[i] || 0); });
    ifc.forEach((n, i) => { pts[n] = (pts[n] || 0) + (BAREME18[i] || 0); });
    const crif = nums.slice().sort((a, b) => pts[b] - pts[a] || cr.indexOf(a) - cr.indexOf(b));
    const rond = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, Math.round(v * 10) / 10]));
    Object.assign(X, { cr: cr.slice(0, 8), if: ifc.slice(0, 8), crif: crif.slice(0, 8), crv: rond(crv), ifv: rond(ifv) });
  }
  if ((avant || !X.presse) && presse && presse.jour === iso && presse.journaux.length >= 5) {
    X.presse = classerPresse(presse.journaux, nums).slice(0, 8);
    X.journaux = presse.journaux.length;
    const pt = presse.journaux.find((j) => /^paris\s*-?\s*turf$/.test(norm(j.nom)));
    X.pturf = pt ? pt.L.filter((n) => nums.includes(n)).slice(0, 8) : null;
  }
  if ((avant || !X.nturf) && q && q.date === frD(iso) && Array.isArray(q.synthese) && q.synthese.length) X.nturf = q.synthese.map(Number).filter((n) => n > 0).slice(0, 8);
  if (det.arrivee.length >= 3) {
    X.arrivee = det.arrivee.slice(0, 5);
    const s = simples(det);
    if (s.g) { X.simples = s; X.fini = det.arrivee.length >= 5 && (det.rapports || []).some((x) => /quint/i.test(String(x.nom || ''))); }
  }
  await db.prepare('INSERT INTO etude_pcif (jour, data, maj) VALUES (?, ?, ?) ON CONFLICT(jour) DO UPDATE SET data = excluded.data, maj = excluded.maj')
    .bind(iso, JSON.stringify(X), Date.now()).run();
}

// Bilan de tous les jours courus
export function bilanPcif(jours) {
  const out = {};
  for (const [k] of NOMS_PCIF) out[k] = { courses: 0, g: 0, p: 0, retourG: 0, retourP: 0, t: 0, q: 0, qp: 0, dans5: 0 };
  for (const X of jours) {
    if (!X.simples || !X.arrivee || X.arrivee.length < 5) continue;
    const A = X.arrivee;
    for (const [k] of NOMS_PCIF) {
      const L = X[k];
      if (!Array.isArray(L) || !L.length) continue;
      const b = out[k], n = L[0];
      b.courses++;
      if (n === A[0]) { b.g++; b.retourG += X.simples.g || 0; }
      const pl = X.simples.p[String(n)];
      if (pl) { b.p++; b.retourP += pl; }
      const S = L.slice(0, 8);
      if (A.slice(0, 3).every((x) => S.includes(x))) b.t++;
      if (A.slice(0, 4).every((x) => S.includes(x))) b.q++;
      if (A.slice(0, 5).every((x) => S.includes(x))) b.qp++;
      b.dans5 += A.slice(0, 5).filter((x) => S.includes(x)).length;
    }
  }
  for (const k in out) { const b = out[k]; b.retourG = Math.round(b.retourG * 100) / 100; b.retourP = Math.round(b.retourP * 100) / 100; b.netG = Math.round((b.retourG - b.courses) * 100) / 100; b.netP = Math.round((b.retourP - b.courses) * 100) / 100; }
  return out;
}

export async function lirePcif(db) {
  await prep(db);
  const R = (await db.prepare('SELECT data FROM etude_pcif ORDER BY jour DESC LIMIT 120').all()).results || [];
  const jours = R.map((r) => JSON.parse(r.data));
  return { jours, bilan: bilanPcif(jours), noms: NOMS_PCIF };
}
