import { json, initDb, currentUser, lireContenu, ecrireContenu, noDb } from '../_auth.js';
import { preparer, detailCourse, trouverReunion, norm } from '../_pmu.js';
import { prog, programme, courseBrute, jourParis } from '../_jeu.js';
import { appliquerRegleCpc } from '../_cpc.js';
import { limitation } from '../_acces.js';
import { slug } from '../_annuaire.js';
import { infosCourse } from '../_chevaux.js';
import { ecartsPros } from '../_ecarts.js';

// Mon algorithme course par course (01/01/2027, Bruno) : outil membres,
// inséré dans le course par course. Données et calibrages strictement
// séparés de l'algorithme Quinté+ (clé de calibrages propre, aucune donnée
// Quinté lue ici). Synthèse course par course du jour, partants réels et
// archives du site (an_partants, ch_fiches). Aucune provenance ni méthode
// publique : seulement la synthèse N-TURF déjà publiée et les faits de course.
const cleCalibrages = (uid) => 'outil-cpc-calibrages-' + uid;
const isoOk = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '');

async function membre(env, request) {
  if (!env.DB) return { erreur: noDb() };
  await initDb(env.DB); await preparer(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return { erreur: json({ erreur: 'Connecte-toi avec ton compte membre pour ouvrir Mon algorithme course par course.' }, 403) };
  return { u, db: env.DB };
}

async function syntheseCpc(db, jour, reunions, R, Cn) {
  const fr = jour.slice(8, 10) + '/' + jour.slice(5, 7) + '/' + jour.slice(0, 4);
  for (const cle of ['cpc-' + jour, 'cpc', 'cpc_attente', 'cpc_prive-' + jour]) {
    let d = null;
    try { d = await lireContenu(db, cle); } catch (e) { d = null; }
    if (!d || d.date !== fr || !Array.isArray(d.reunions)) continue;
    try { appliquerRegleCpc(d); } catch (e) { /* déjà écrite */ }
    for (const re of d.reunions) {
      const pr = trouverReunion(reunions, norm(re.brut || re.hippodrome), re.nom);
      if (!pr || pr.numOfficiel !== R) continue;
      const c = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === Cn);
      if (c && Array.isArray(c.synthese) && c.synthese.length) {
        return { sel: c.synthese.slice(0, 8).map(Number), choix: (c.choix || []).map(Number), notes: (c.notes || []).map(Number) };
      }
    }
  }
  return null;
}

async function archives(db, jour, hippo, disc, distance, partants, piste) {
  const out = {};
  const noms = partants.map((p) => p.nom).filter(Boolean);
  try {
    if (noms.length) {
      const ph = noms.map(() => '?').join(',');
      const rows = ((await db.prepare(
        `SELECT cheval, COUNT(*) n, SUM(CASE WHEN place=1 THEN 1 ELSE 0 END) v,
                SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) pl,
                MIN(CASE WHEN rk>0 THEN rk END) rkMin, MAX(jour) dernier,
                SUM(CASE WHEN hippo=? THEN 1 ELSE 0 END) nHippo,
                SUM(CASE WHEN hippo=? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plHippo,
                SUM(CASE WHEN dist BETWEEN ? AND ? THEN 1 ELSE 0 END) nDist,
                SUM(CASE WHEN dist BETWEEN ? AND ? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plDist,
                SUM(CASE WHEN disc=? THEN 1 ELSE 0 END) nDisc,
                SUM(CASE WHEN disc=? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plDisc,
                SUM(CASE WHEN piste=? THEN 1 ELSE 0 END) nPiste,
                SUM(CASE WHEN piste=? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plPiste,
                SUM(CASE WHEN corde IS NOT NULL AND CAST(corde AS INTEGER) BETWEEN 1 AND 5 THEN 1 ELSE 0 END) nCordeIn,
                SUM(CASE WHEN corde IS NOT NULL AND CAST(corde AS INTEGER) BETWEEN 1 AND 5 AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plCordeIn
         FROM an_partants WHERE cheval IN (${ph}) AND jour < ? AND place IS NOT NULL GROUP BY cheval`)
        .bind(hippo, hippo, (distance || 0) - 200, (distance || 0) + 200, (distance || 0) - 200, (distance || 0) + 200,
          disc, disc, piste || '', piste || '', ...noms, jour).all()).results || []);
      for (const r of rows) out[r.cheval] = { ...r };
      const fiches = ((await db.prepare(
        `SELECT nom, gains, courses, victoires FROM ch_fiches WHERE pays='FR' AND nom IN (${ph}) ORDER BY jour DESC`)
        .bind(...noms).all()).results || []);
      for (const f of fiches) {
        out[f.nom] = out[f.nom] || {};
        if (out[f.nom].gains === undefined) { out[f.nom].gains = f.gains; out[f.nom].coursesFiche = f.courses; out[f.nom].victoiresFiche = f.victoires; }
      }
    }
  } catch (e) { /* archives indisponibles : faits du jour seulement */ }
  // Forme driver/jockey et entraîneur, 90 derniers jours
  const forme = async (col, type, noms2) => {
    const map = {};
    try {
      const ids = [...new Set(noms2.filter(Boolean).map((n) => slug(type, n)))];
      if (!ids.length) return map;
      const depuis = new Date(Date.parse(jour + 'T12:00:00Z') - 90 * 86400000).toISOString().slice(0, 10);
      const ph = ids.map(() => '?').join(',');
      const rows = ((await db.prepare(
        `SELECT ${col} id, COUNT(*) n, SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) pl
         FROM an_partants WHERE ${col} IN (${ph}) AND jour >= ? AND jour < ? AND place IS NOT NULL GROUP BY ${col}`)
        .bind(...ids, depuis, jour).all()).results || []);
      for (const r of rows) map[r.id] = r;
    } catch (e) { /* sans forme inventée */ }
    return map;
  };
  const fMonte = await forme('monte', 'jockey', partants.map((p) => p.monte));
  const fEntr = await forme('entr', 'entraineur', partants.map((p) => p.entr));
  const eMonte = await ecartsPros(db, 'monte', partants.map((p) => p.monte && slug('jockey', p.monte)), jour);
  const eEntr = await ecartsPros(db, 'entr', partants.map((p) => p.entr && slug('entraineur', p.entr)), jour);
  for (const p of partants) {
    const a = out[p.nom] || {};
    const fm = p.monte ? fMonte[slug('jockey', p.monte)] : null;
    const fe = p.entr ? fEntr[slug('entraineur', p.entr)] : null;
    p.arch = {
      courses: a.n || 0, victoires: a.v || 0, places: a.pl || 0, rkMin: a.rkMin || null,
      dernier: a.dernier || null, nHippo: a.nHippo || 0, plHippo: a.plHippo || 0,
      nDist: a.nDist || 0, plDist: a.plDist || 0, nDisc: a.nDisc || 0, plDisc: a.plDisc || 0,
      gains: a.gains || null, nPiste: a.nPiste || 0, plPiste: a.plPiste || 0, nCordeIn: a.nCordeIn || 0, plCordeIn: a.plCordeIn || 0,
      formeMonte: fm && fm.n >= 3 ? Math.round(100 * fm.pl / fm.n) : null,
      formeEntr: fe && fe.n >= 3 ? Math.round(100 * fe.pl / fe.n) : null,
      ecartMonte: p.monte && eMonte[slug('jockey', p.monte)] ? eMonte[slug('jockey', p.monte)].ecart : null,
      ecartEntr: p.entr && eEntr[slug('entraineur', p.entr)] ? eEntr[slug('entraineur', p.entr)].ecart : null,
    };
  }
}

// ---------- Test du réglage sur les courses déjà courues (01/01/2027, Bruno) ----------
// Même notation que la page, appliquée aux courses course par course déjà
// courues : synthèse publiée, partants officiels (an_partants), faits connus
// avant le départ seulement (historique strictement avant le jour de la
// course, cote/musique/gains figés à la publication quand ils existent).
// L'arrivée officielle ne sert qu'à marquer les places et compter touches,
// mises, retours, net et rendement (1 € gagnant + 1 € placé par cheval
// ressorti, rapports officiels, même convention que le bilan course par
// course). Aucune provenance ni méthode : synthèse N-TURF seulement.
const CRITERES_OK = ['synthese', 'souvent', 'regularite', 'discipline', 'outsiders', 'objectif',
  'chronos', 'ferrure', 'ageSexe', 'gains', 'repos', 'oeilleres',
  'driver', 'entraineur', 'ecartGrand', 'ecartPetit', 'cote', 'parcours', 'terrain', 'corde', 'distance', 'recul'];
const isoDeTest = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
const numDe = (c) => parseInt(String(c || '').replace(/\D/g, ''), 10) || 0;
const lots = (L, n) => { const o = []; for (let i = 0; i < L.length; i += n) o.push(L.slice(i, i + n)); return o; };

function musiqueScoreTest(m) {
  const L = String(m || '').match(/[0-9]+[a-zA-Z]/g) || []; let s = 0, n = 0;
  L.slice(0, 5).forEach((x, i) => { const p = parseInt(x, 10); if (p > 0) { s += (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 2 : 0) / (i + 1); n++; } });
  return n ? s : 0;
}
const tauxTest = (pl, n) => (n >= 2 ? pl / n : 0);

// Notation identique à celle de la page outil-course-par-course.html.
function noterTest(coches, jour, partants, site) {
  const sel = (site && site.sel) || [], choix = (site && site.choix) || [], notes = (site && site.notes) || [];
  const actifs = Object.keys(coches);
  const tauxL = (pl, n) => (n >= 1 ? (pl + 0.5) / (n + 2) : null);
  const brutes = partants.map((p) => {
    const a = p.arch || {}; const i = sel.indexOf(p.n);
    const repos = a.dernier ? Math.round((Date.parse(jour) - Date.parse(a.dernier)) / 86400000) : null;
    return {
      synthese: i >= 0 ? 100 - i * 10 : 0,
      souvent: a.courses >= 1 ? tauxL(a.places, a.courses) : null,
      regularite: p.musique ? musiqueScoreTest(p.musique) : null,
      discipline: tauxL(a.plDisc, a.nDisc),
      outsiders: p.cote ? -Math.abs(p.cote - 15) : null,
      objectif: (choix.includes(p.n) ? 3 : 0) + (notes.includes(p.n) ? 2 : 0) + (repos > 60 ? 1 : 0) + (/D4/.test(p.fer || '') ? 1 : 0),
      chronos: a.rkMin ? -a.rkMin : null,
      ferrure: /D4/.test(p.fer || '') ? 3 : /DA|DP/.test(p.fer || '') ? 2 : (p.fer ? 1 : 0),
      ageSexe: p.age ? -Math.abs(p.age - 5.5) : null,
      gains: a.gains ? Math.log(a.gains) : null,
      repos: repos != null ? -Math.abs(repos - 35) : null,
      oeilleres: p.oeil ? 1 : 0,
      driver: a.formeMonte != null ? a.formeMonte : null,
      entraineur: a.formeEntr != null ? a.formeEntr : null,
      ecartGrand: Math.max(a.ecartMonte ?? -1, a.ecartEntr ?? -1) >= 0 ? Math.max(a.ecartMonte ?? -1, a.ecartEntr ?? -1) : null,
      ecartPetit: Math.min(a.ecartMonte ?? 9999, a.ecartEntr ?? 9999) < 9999 ? -Math.min(a.ecartMonte ?? 9999, a.ecartEntr ?? 9999) : null,
      cote: p.cote ? -Math.log(p.cote) : null,
      parcours: tauxL(a.plHippo, a.nHippo),
      terrain: tauxL(a.plPiste, a.nPiste),
      corde: p.corde ? -p.corde + (a.nCordeIn >= 1 ? tauxL(a.plCordeIn, a.nCordeIn) * 2 : 0) : null,
      distance: tauxL(a.plDist, a.nDist),
      recul: -(p.recul || 0),
    };
  });
  const points = partants.map(() => ({}));
  for (const k of actifs) {
    const vals = brutes.map((b) => b[k]).filter((v) => v != null && isFinite(v));
    const distinct = [...new Set(vals)];
    partants.forEach((p, idx) => {
      const v = brutes[idx][k];
      if (v == null || !isFinite(v) || distinct.length < 2 || (v === 0 && ['synthese','objectif','oeilleres'].includes(k))) { points[idx][k] = 0; return; }
      const moins = vals.filter((x) => x < v).length;
      const egaux = vals.filter((x) => x === v).length;
      points[idx][k] = Math.round(100 * (moins + (egaux - 1) / 2) / (vals.length - 1));
    });
  }
  return partants.map((p, idx) => ({
    p, s: actifs.length ? actifs.reduce((t, k) => t + points[idx][k], 0) / actifs.length : 0,
  })).sort((x, y) => y.s - x.s || x.p.n - y.p.n);
}

async function testReglage(db, coches, nombre, maxCourses) {
  const auj = jourParis();
  // Courses course par course déjà courues : synthèse + arrivée connues.
  let snaps = [];
  try {
    const r = await db.prepare("SELECT cle, data FROM contenu WHERE cle LIKE 'cpc-20%' ORDER BY cle DESC LIMIT 60").all();
    snaps = (r.results || []).map((x) => { try { return JSON.parse(x.data); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { snaps = []; }
  const candidates = [];
  for (const d of snaps) {
    const iso = isoDeTest(d.date);
    if (!iso || iso > auj) continue;
    for (const re of d.reunions || []) for (const c of re.courses || []) {
      const arr = (c.resultat && c.resultat.arrivee) || c.arrivee || [];
      const reunion = (c.enrichissement && c.enrichissement.course && c.enrichissement.course.reunion) || numDe(re.nom);
      if (!Array.isArray(c.synthese) || !c.synthese.length || arr.length < 2 || !reunion) continue;
      const rp = (c.resultat && c.resultat.rapports) || {};
      candidates.push({
        jour: iso, reunion, course: numDe(c.course), hippo: re.hippodrome || re.brut || '',
        libelle: (c.enrichissement && c.enrichissement.course && c.enrichissement.course.libelle) || '',
        sel: c.synthese.slice(0, 8).map(Number), choix: (c.choix || []).map(Number), notes: (c.notes || []).map(Number),
        enrichis: new Map((((c.enrichissement || {}).chevaux) || []).map((x) => [x.n, x])),
        g: Number(rp.g || (c.rapports && c.rapports.Gagnant)) || null,
        p: (rp.p || [c.rapports && c.rapports['Placé 1er'], c.rapports && c.rapports['Placé 2e'], c.rapports && c.rapports['Placé 3e']]).map((v) => Number(v) || null),
      });
    }
  }
  candidates.sort((a, b) => b.jour.localeCompare(a.jour) || b.reunion - a.reunion || b.course - a.course);
  // Partants officiels de ces courses (places officielles comprises).
  const parCourse = new Map();
  for (const lot of lots(candidates.slice(0, 220), 30)) {
    const cond = lot.map(() => '(x.jour=? AND x.reunion=? AND x.course=?)').join(' OR ');
    const binds = lot.flatMap((c) => [c.jour, c.reunion, c.course]);
    try {
      const rows = ((await db.prepare(
        `SELECT x.jour, x.reunion, x.course, x.num, x.hippo, x.prix, x.disc, x.cheval, x.entr, x.monte,
                x.place, x.dist, x.corde, x.piste, x.fer, x.recul, e.nom AS entrNom, m.nom AS monteNom
         FROM an_partants x LEFT JOIN an_pros e ON e.id=x.entr LEFT JOIN an_pros m ON m.id=x.monte
         WHERE x.place IS NOT NULL AND (${cond})`).bind(...binds).all()).results || []);
      for (const r of rows) {
        const k = r.jour + '|' + r.reunion + '|' + r.course;
        if (!parCourse.has(k)) parCourse.set(k, []);
        parCourse.get(k).push(r);
      }
    } catch (e) { /* annuaire indisponible : aucune course testable, dit honnêtement */ }
  }
  const testables = [];
  let ecartees = 0;
  for (const c of candidates) {
    const parts = parCourse.get(c.jour + '|' + c.reunion + '|' + c.course) || [];
    if (parts.length >= 4 && parts.some((p) => p.place === 1)) testables.push({ ...c, parts });
    else ecartees++;
    if (testables.length >= maxCourses) break;
  }
  if (!testables.length) return { courses: 0, ecartees, bilan: null, liste: [] };
  // Historique des chevaux concernés, strictement avant chaque course ensuite.
  const noms = [...new Set(testables.flatMap((c) => c.parts.map((p) => p.cheval)).filter(Boolean))];
  const histo = new Map();
  for (const lot of lots(noms, 90)) {
    const ph = lot.map(() => '?').join(',');
    try {
      const rows = ((await db.prepare(
        `SELECT cheval, jour, hippo, disc, dist, piste, corde, rk, place FROM an_partants
         WHERE cheval IN (${ph}) AND jour < ? AND place IS NOT NULL`).bind(...lot, auj).all()).results || []);
      for (const r of rows) { if (!histo.has(r.cheval)) histo.set(r.cheval, []); histo.get(r.cheval).push(r); }
    } catch (e) { /* sans historique inventé */ }
  }
  // Forme driver/jockey et entraîneur, jour par jour (90 jours avant chaque course ensuite).
  const formeJours = async (col, ids) => {
    const map = new Map();
    for (const lot of lots([...new Set(ids.filter(Boolean))], 90)) {
      const ph = lot.map(() => '?').join(',');
      try {
        const rows = ((await db.prepare(
          `SELECT ${col} id, jour, COUNT(*) n, SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) pl
           FROM an_partants WHERE ${col} IN (${ph}) AND jour < ? AND place IS NOT NULL GROUP BY ${col}, jour`)
          .bind(...lot, auj).all()).results || []);
        for (const r of rows) { if (!map.has(r.id)) map.set(r.id, []); map.get(r.id).push(r); }
      } catch (e) { /* sans forme inventée */ }
    }
    return map;
  };
  const fMonte = await formeJours('monte', testables.flatMap((c) => c.parts.map((p) => p.monte)));
  const fEntr = await formeJours('entr', testables.flatMap((c) => c.parts.map((p) => p.entr)));
  const ecartJours = async (col, ids) => {
    const map = new Map();
    for (const lot of lots([...new Set(ids.filter(Boolean))], 90)) {
      const ph = lot.map(() => '?').join(',');
      try {
        const rows = ((await db.prepare(
          `SELECT ${col} id, jour, reunion, course, num, place FROM an_partants
           WHERE ${col} IN (${ph}) AND jour < ? AND place IS NOT NULL ORDER BY jour, reunion, course, num`)
          .bind(...lot, auj).all()).results || []);
        for (const r of rows) { if (!map.has(r.id)) map.set(r.id, []); map.get(r.id).push(r); }
      } catch (e) { /* sans écart inventé */ }
    }
    return map;
  };
  const eMonteT = await ecartJours('monte', testables.flatMap((c) => c.parts.map((p) => p.monte)));
  const eEntrT = await ecartJours('entr', testables.flatMap((c) => c.parts.map((p) => p.entr)));
  const ecartAvant = (map, id, c) => {
    if (!id || !map.has(id)) return null;
    let ecart = 0, vu = false;
    for (const r of map.get(id)) {
      if (r.jour > c.jour || (r.jour === c.jour && (r.reunion > c.reunion || (r.reunion === c.reunion && r.course >= c.course)))) break;
      vu = true; ecart = r.place === 1 ? 0 : ecart + 1;
    }
    return vu ? ecart : null;
  };
  const formePct = (map, id, jour) => {
    if (!id) return null;
    const debut = new Date(Date.parse(jour + 'T12:00:00Z') - 90 * 86400000).toISOString().slice(0, 10);
    let n = 0, pl = 0;
    for (const r of map.get(id) || []) if (r.jour >= debut && r.jour < jour) { n += r.n; pl += r.pl || 0; }
    return n >= 3 ? Math.round(100 * pl / n) : null;
  };
  const bilan = { courses: 0, avecRapports: 0, baseGagnante: 0, basePlacee: 0, gagnantDansSelection: 0,
    deuxDans3: 0, mise: 0, retour: 0 };
  const liste = [];
  for (const c of testables) {
    const partants = c.parts.map((r) => {
      const en = c.enrichis.get(r.num) || {};
      const avant = (histo.get(r.cheval) || []).filter((h) => h.jour < c.jour);
      const pl3 = (L) => L.filter((h) => h.place >= 1 && h.place <= 3).length;
      const hippo = r.hippo || c.hippo, dist = r.dist || 0;
      const arch = {
        courses: avant.length, places: pl3(avant),
        rkMin: avant.reduce((m, h) => (h.rk > 0 && (!m || h.rk < m) ? h.rk : m), null),
        dernier: avant.reduce((m, h) => (!m || h.jour > m ? h.jour : m), null),
        nHippo: avant.filter((h) => h.hippo === hippo).length,
        plHippo: pl3(avant.filter((h) => h.hippo === hippo)),
        nDist: avant.filter((h) => dist && h.dist >= dist - 200 && h.dist <= dist + 200).length,
        plDist: pl3(avant.filter((h) => dist && h.dist >= dist - 200 && h.dist <= dist + 200)),
        nDisc: avant.filter((h) => h.disc === r.disc).length,
        plDisc: pl3(avant.filter((h) => h.disc === r.disc)),
        nPiste: avant.filter((h) => r.piste && h.piste === r.piste).length,
        plPiste: pl3(avant.filter((h) => r.piste && h.piste === r.piste)),
        nCordeIn: avant.filter((h) => +h.corde >= 1 && +h.corde <= 5).length,
        plCordeIn: pl3(avant.filter((h) => +h.corde >= 1 && +h.corde <= 5)),
        gains: en.gains || null,
        formeMonte: formePct(fMonte, r.monte, c.jour),
        formeEntr: formePct(fEntr, r.entr, c.jour),
        ecartMonte: ecartAvant(eMonteT, r.monte, c),
        ecartEntr: ecartAvant(eEntrT, r.entr, c),
      };
      return {
        n: r.num, nom: r.cheval, monte: r.monteNom || en.monte || '', entr: r.entrNom || en.entr || '',
        fer: r.fer || en.fer || '', corde: +r.corde || en.corde || null, recul: r.recul || en.recul || 0,
        cote: en.cote || null, musique: en.musique || '', age: en.age || null, sexe: en.sexe || '',
        oeil: en.oeil || '', place: r.place, arch,
      };
    });
    const top = noterTest(coches, c.jour, partants, c).slice(0, Math.min(nombre, partants.length));
    const arrivee = partants.filter((p) => p.place >= 1 && p.place <= 4)
      .sort((a, b) => a.place - b.place || a.n - b.n);
    bilan.courses++;
    if (top[0] && top[0].p.place === 1) bilan.baseGagnante++;
    if (top[0] && top[0].p.place >= 1 && top[0].p.place <= 3) bilan.basePlacee++;
    if (top.some((x) => x.p.place === 1)) bilan.gagnantDansSelection++;
    if (top.filter((x) => x.p.place >= 1 && x.p.place <= 3).length >= 2) bilan.deuxDans3++;
    let mise = null, retour = null;
    if (c.g > 0 && c.p && c.p[0] > 0) {
      bilan.avecRapports++; mise = 2 * top.length; retour = 0;
      for (const x of top) {
        if (x.p.place === 1) retour += c.g;
        if (x.p.place >= 1 && x.p.place <= 3 && c.p[x.p.place - 1] > 0) retour += c.p[x.p.place - 1];
      }
      bilan.mise += mise; bilan.retour += retour;
    }
    liste.push({
      jour: c.jour, hippo: c.hippo, course: c.course, libelle: c.libelle || (c.parts[0] && c.parts[0].prix) || '',
      selection: top.map((x) => ({ n: x.p.n, nom: x.p.nom, place: x.p.place })),
      arrivee: arrivee.map((p) => ({ n: p.n, nom: p.nom, place: p.place })),
      mise, retour: retour == null ? null : Math.round(retour * 100) / 100,
    });
  }
  bilan.mise = Math.round(bilan.mise * 100) / 100;
  bilan.retour = Math.round(bilan.retour * 100) / 100;
  bilan.net = Math.round((bilan.retour - bilan.mise) * 100) / 100;
  bilan.rendement = bilan.mise ? Math.round((bilan.retour / bilan.mise) * 1000) / 1000 : null;
  return {
    courses: bilan.courses, ecartees, bilan,
    debut: liste.length ? liste[liste.length - 1].jour : null,
    fin: liste.length ? liste[0].jour : null,
    liste: liste.slice(0, 40),
  };
}

export async function onRequestGet({ request, env }) {
  const { u, db, erreur } = await membre(env, request);
  if (erreur) return erreur;
  const q = new URL(request.url).searchParams;
  if (q.get('test')) {
    const coches = {};
    for (const k of String(q.get('criteres') || '').split(',')) if (CRITERES_OK.includes(k)) coches[k] = 1;
    const nombre = Math.min(8, Math.max(1, parseInt(q.get('nombre'), 10) || 3));
    const maxCourses = [30, 60, 100].includes(+q.get('courses')) ? +q.get('courses') : 60;
    return json(await testReglage(db, coches, nombre, maxCourses));
  }
  const jour = isoOk(q.get('jour')) ? q.get('jour') : jourParis();
  let p = null;
  try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme indisponible pour le moment.' }, 502); }
  const reunions = programme(p);
  let calibrages = null;
  try { calibrages = await lireContenu(db, cleCalibrages(u.id)); } catch (e) { /* aucun */ }
  if (!q.get('course')) return json({ jour, reunions, calibrages: (calibrages && calibrages.choix) || null });
  const R = +q.get('r'), Cn = +q.get('c');
  const b = courseBrute(p, R, Cn);
  if (!b) return json({ erreur: 'Course introuvable au programme.' }, 404);
  const det = await detailCourse(db, jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4), R, b.c);
  const hippo = (b.reu.hippodrome && (b.reu.hippodrome.libelleCourt || b.reu.hippodrome.libelleLong)) || 'R' + R;
  let site = null;
  try { site = await syntheseCpc(db, jour, (p && p.programme && p.programme.reunions) || [], R, Cn); } catch (e) { site = null; }
  const lim = site ? await limitation(db, u, jour) : false;
  if (site && lim) site = { sel: site.sel.slice(0, 3), masques: Math.max(0, site.sel.length - 3), choix: [], notes: [] };
  const partants = (det.partants || []).filter((x) => !x.np);
  const piste = (() => { try { return infosCourse(b.c).piste || ''; } catch (e) { return ''; } })();
  // Les archives enrichissent, elles ne doivent jamais bloquer les partants :
  // passé cinq secondes, la sélection part avec les faits du jour seuls.
  for (const p of partants) p.arch = p.arch || {};
  try {
    await Promise.race([
      archives(db, jour, hippo, det.discipline || '', det.distance || 0, partants, piste),
      new Promise((res) => setTimeout(res, 5000)),
    ]);
  } catch (e) { /* faits du jour seulement */ }
  return json({
    jour, r: R, c: Cn, hippo, site,
    course: { libelle: det.libelle, heure: det.heure, discipline: det.discipline, distance: det.distance,
      specialite: det.specialite, allocation: det.allocation, corde: det.corde, piste, arrivee: det.arrivee || [] },
    partants,
    calibrages: (calibrages && calibrages.choix) || null,
  });
}

export async function onRequestPost({ request, env }) {
  const { u, db, erreur } = await membre(env, request);
  if (erreur) return erreur;
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande illisible.' }, 400); }
  if (!b || b.action !== 'calibrages' || !b.choix || typeof b.choix !== 'object') {
    return json({ erreur: 'Action inconnue.' }, 400);
  }
  const propre = {};
  for (const k of ['1', '2', '3']) {
    const c = b.choix[k];
    if (!c || typeof c !== 'object') continue;
    propre[k] = {
      criteres: (Array.isArray(c.criteres) ? c.criteres : []).map((x) => String(x).slice(0, 30)).slice(0, 25),
      nombre: Math.min(8, Math.max(1, parseInt(c.nombre, 10) || 3)),
    };
  }
  await ecrireContenu(db, cleCalibrages(u.id), { choix: propre });
  return json({ ok: true, calibrages: propre });
}
