// Repérés de Fanny : noms des chevaux, arrivées, couplé gagnant et gagnants, d'après le PMU
// Lecture groupée du cache (lotCache) : une seule lecture et une seule écriture en base, quel que soit le nombre de courses
import { BASE, cache, get, lireRapports, lotCache } from './_pmu.js';

export async function resultatsFanny(db, f) {
  if (!f || !Array.isArray(f.lignes) || !/^\d{2}\/\d{2}\/\d{4}$/.test(f.date || '')) return f;
  const d = f.date.split('/').join('');
  const prog = await cache(db, 'prog-' + d, 60, () => get(`${BASE}/${d}`));
  const reunions = (prog && prog.programme && prog.programme.reunions) || [];
  const arr = (c) => (c && Array.isArray(c.ordreArrivee) ? c.ordreArrivee.map((a) => Array.isArray(a) ? a[0] : a) : []);
  const infos = f.lignes.map((l) => {
    const re = reunions.find((r) => r.numOfficiel === l.r);
    return { l, c: re && (re.courses || []).find((k) => k.numOrdre === l.c) };
  });
  // Partants (pour les noms) et rapports (si arrivée) de toutes les courses en une fois
  const items = [];
  for (const { l, c } of infos) {
    items.push({ cle: `part-${d}-R${l.r}C${l.c}`, url: `${BASE}/${d}/R${l.r}/C${l.c}/participants`, ttl: () => 1800 });
    if (arr(c).length && l.ch.includes(arr(c)[0])) items.push({ cle: `rap2-${d}-R${l.r}C${l.c}`, url: `${BASE}/${d}/R${l.r}/C${l.c}/rapports-definitifs`, ttl: (x) => (lireRapports(x).length ? 86400 : 60) });
  }
  let M = new Map();
  try { M = await lotCache(db, items); } catch (e) {}
  const lignes = infos.map(({ l, c }) => {
    const x = { ...l, arrivee: [], gagnant: null, cg: null, noms: {}, heure: (c && c.heureDepart) || null, libelle: (c && c.libelle) || '' };
    const P = (M.get(`part-${d}-R${l.r}C${l.c}`) || {}).participants || [];
    for (const p of P) {
      if (!l.ch.includes(p.numPmu)) continue;
      x.noms[p.numPmu] = p.nom || '';
      if (p.statut === 'NON_PARTANT') (x.np = x.np || []).push(p.numPmu);
    }
    const a = arr(c);
    if (a.length) {
      x.arrivee = a.slice(0, 4);
      const w = a[0], s = a[1];
      if (l.ch.includes(w)) {
        const raps = lireRapports(M.get(`rap2-${d}-R${l.r}C${l.c}`));
        const g = raps.find((r) => r.nom === 'Gagnant');
        x.gagnant = { n: w, nom: x.noms[w] || '', euros: g ? g.euros : null };
        if (l.ch.includes(s)) { const k = raps.find((r) => r.nom === 'Couplé gagnant'); x.cg = { euros: k ? k.euros : null }; }
      }
    }
    return x;
  });
  return { ...f, lignes };
}
