// Repérés de Fanny : noms des chevaux, arrivées, couplé gagnant et gagnants, d'après le PMU
// Lecture groupée du cache (lotCache) : une seule lecture et une seule écriture en base, quel que soit le nombre de courses
import { BASE, cache, get, lireRapports, lotCache, simplesComplets } from './_pmu.js';

export async function resultatsFanny(db, f) {
  if (!f || !Array.isArray(f.lignes) || !/^\d{2}\/\d{2}\/\d{4}$/.test(f.date || '')) return f;
  const d = f.date.split('/').join('');
  const prog = await cache(db, 'prog-' + d, 60, () => get(`${BASE}/${d}`));
  const reunions = (prog && prog.programme && prog.programme.reunions) || [];
  const arr = (c) => (c && Array.isArray(c.ordreArrivee) ? c.ordreArrivee.flatMap((a) => (Array.isArray(a) ? a : [a])) : []);
  const infos = f.lignes.map((l) => {
    const re = reunions.find((r) => r.numOfficiel === l.r);
    return { l, c: re && (re.courses || []).find((k) => k.numOrdre === l.c) };
  });
  // Partants (pour les noms) et rapports (si arrivée) de toutes les courses en une fois
  const items = [];
  for (const { l, c } of infos) {
    items.push({ cle: `part-${d}-R${l.r}C${l.c}`, url: `${BASE}/${d}/R${l.r}/C${l.c}/participants`, ttl: () => 1800 });
    if (arr(c).length && l.ch.includes(arr(c)[0])) items.push({ cle: `rap3-${d}-R${l.r}C${l.c}`, url: `${BASE}/${d}/R${l.r}/C${l.c}/rapports-definitifs`, ttl: (x) => (simplesComplets(x) ? 86400 : 60) });
  }
  let M = new Map();
  try { M = await lotCache(db, items); } catch (e) {}
  const lignes = infos.map(({ l, c }) => {
    const x = { ...l, arrivee: [], gagnant: null, cg: null, noms: {}, cotes: {}, heure: (c && c.heureDepart) || null, libelle: (c && c.libelle) || '' };
    const P = (M.get(`part-${d}-R${l.r}C${l.c}`) || {}).participants || [];
    for (const p of P) {
      if (!l.ch.includes(p.numPmu)) continue;
      x.noms[p.numPmu] = p.nom || '';
      x.cotes[p.numPmu] = (p.dernierRapportDirect && p.dernierRapportDirect.rapport) || (p.dernierRapportReference && p.dernierRapportReference.rapport) || null;
      if (p.statut === 'NON_PARTANT') (x.np = x.np || []).push(p.numPmu);
    }
    const a = arr(c);
    if (a.length) {
      // Arrivées (Bruno, 29/12/2026) : 5 premiers Quinté+ et Super 5, 4 premiers les autres courses.
      const limite = c && (c.paris || []).some((p) => p.codePari === 'QUINTE_PLUS' || /PICK/.test(String(p.codePari || ''))) ? 5 : 4;
      x.arrivee = a.slice(0, limite);
      const w = a[0], s = a[1];
      if (l.ch.includes(w)) {
        const raps = lireRapports(M.get(`rap3-${d}-R${l.r}C${l.c}`));
        const g = raps.find((r) => r.nom === 'Gagnant');
        x.gagnant = { n: w, nom: x.noms[w] || '', euros: g ? g.euros : null };
        if (l.ch.includes(s)) { const k = raps.find((r) => r.nom === 'Couplé gagnant'); x.cg = { euros: k ? k.euros : null }; }
      }
    }
    return x;
  });
  return { ...f, lignes };
}

// ---------------------------------------------------------------------------
// Bilan de Fanny, à masse égale : chaque cheval 1 € gagnant + 1 € placé,
// et le couplé gagnant en combiné sur ses chevaux de la course (1 € la combinaison).
// Non-partant : remboursé (ni mise ni gain). Course courue sans rapport publié : « en attente », jamais perdante.
// Couplé gagnant compté seulement s'il existe (plus de 7 partants).
const comb2 = (n) => (n >= 2 ? (n * (n - 1)) / 2 : 0);

function bilanCourse(l, c, raps, parts) {
  const np = new Set(((parts && parts.participants) || []).filter((p) => p.statut === 'NON_PARTANT').map((p) => p.numPmu));
  const ch = l.ch.filter((n) => !np.has(n));
  const a = c && Array.isArray(c.ordreArrivee) ? c.ordreArrivee.flatMap((x) => (Array.isArray(x) ? x : [x])) : [];
  if (!a.length || !ch.length) return null; // pas courue (ou rien de joué)
  const R = lireRapports(raps);
  if (!R.some((r) => r.nom === 'Gagnant')) return { attente: true };
  const partants = c.nombreDeclaresPartants ? c.nombreDeclaresPartants - np.size : 99;
  const o = { courses: 1, chevaux: ch.length, gagnants: 0, places: 0, couples: 0, miseS: ch.length * 2, gainS: 0, miseC: 0, gainC: 0, attente: false };
  const g = R.find((r) => r.nom === 'Gagnant');
  if (ch.includes(a[0])) { o.gagnants = 1; o.gainS += g.euros; }
  const pl = R.filter((r) => /^Placé \d+$/.test(r.nom));
  for (const n of ch) {
    const r = pl.find((x) => Number(x.nom.slice(6)) === n);
    if (r) { o.places++; o.gainS += r.euros; }
    else if (!pl.length && a.slice(0, 3).includes(n)) o.attente = true; // placés pas encore publiés
  }
  if (partants > 7 && ch.length >= 2) {
    o.miseC = comb2(ch.length);
    if (ch.includes(a[0]) && ch.includes(a[1])) {
      const k = R.find((r) => r.nom === 'Couplé gagnant');
      if (k) { o.couples = 1; o.gainC = k.euros; } else o.attente = true;
    }
  }
  return o;
}

const vide = () => ({ jours: 0, courses: 0, chevaux: 0, gagnants: 0, places: 0, couples: 0, miseS: 0, gainS: 0, miseC: 0, gainC: 0, attente: 0 });
function ajouter(t, o) { for (const k of ['courses', 'chevaux', 'gagnants', 'places', 'couples', 'miseS', 'gainS', 'miseC', 'gainC']) t[k] += o[k] || 0; }
const arr2 = (x) => Math.round(x * 100) / 100;

export async function bilanFanny(db) {
  return cache(db, 'bilan-fanny', 120, async () => {
    const r = await db.prepare("SELECT cle, data FROM contenu WHERE cle LIKE 'fanny-____-__-__' ORDER BY cle").all();
    const J = (r.results || []).map((x) => { try { return JSON.parse(x.data); } catch (e) { return null; } })
      .filter((f) => f && Array.isArray(f.lignes) && f.lignes.length && /^\d{2}\/\d{2}\/\d{4}$/.test(f.date || ''));
    const dj = (f) => f.date.split('/').join('');
    const P = await lotCache(db, J.map((f) => ({ cle: 'prog-' + dj(f), url: `${BASE}/${dj(f)}`, ttl: () => 600 })));
    const trouve = (f, l) => {
      const re = (((P.get('prog-' + dj(f)) || {}).programme || {}).reunions || []).find((x) => x.numOfficiel === l.r);
      return re && (re.courses || []).find((k) => k.numOrdre === l.c);
    };
    const items = [];
    for (const f of J) for (const l of f.lignes) {
      const c = trouve(f, l), d = dj(f);
      if (!c || !Array.isArray(c.ordreArrivee) || !c.ordreArrivee.length) continue;
      items.push({ cle: `part-${d}-R${l.r}C${l.c}`, url: `${BASE}/${d}/R${l.r}/C${l.c}/participants`, ttl: () => 86400 });
      items.push({ cle: `rap3-${d}-R${l.r}C${l.c}`, url: `${BASE}/${d}/R${l.r}/C${l.c}/rapports-definitifs`, ttl: (x) => (simplesComplets(x) ? 86400 : 60) });
    }
    const M = await lotCache(db, items);
    const jours = [], total = vide();
    for (const f of J) {
      const t = vide(); t.date = f.date;
      for (const l of f.lignes) {
        const c = trouve(f, l), d = dj(f);
        const o = bilanCourse(l, c, M.get(`rap3-${d}-R${l.r}C${l.c}`), M.get(`part-${d}-R${l.r}C${l.c}`));
        if (!o) continue;
        if (o.attente) { t.attente++; continue; } // course entière en attente : ni mise ni gain comptés
        ajouter(t, o);
      }
      if (t.courses || t.attente) { t.jours = 1; jours.push(t); ajouter(total, t); total.jours++; total.attente += t.attente; }
    }
    for (const t of [...jours, total]) for (const k of ['miseS', 'gainS', 'miseC', 'gainC']) t[k] = arr2(t[k]);
    const parAnnee = {};
    for (const t of jours) { const a = t.date.slice(6); const x = parAnnee[a] || (parAnnee[a] = vide()); ajouter(x, t); x.jours++; x.attente += t.attente; }
    for (const x of Object.values(parAnnee)) for (const k of ['miseS', 'gainS', 'miseC', 'gainC']) x[k] = arr2(x[k]);
    return { depuis: jours.length ? jours[0].date : null, jours, total, parAnnee };
  });
}
