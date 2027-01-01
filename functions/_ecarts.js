// Écarts entraîneurs, drivers et jockeys (01/01/2027, Bruno) : nombre de
// partants ou de montes depuis la dernière victoire, calculé uniquement
// depuis l'historique N-TURF (an_partants). Aucune donnée de journal.
// avant = jour exclu (avant le départ) ; null = jusqu'à aujourd'hui inclus.
const cle = `jour || printf('%02d%02d%02d', reunion, course, num)`;

export async function ecartsPros(db, col, ids, avant) {
  const map = {};
  const uniq = [...new Set((ids || []).filter(Boolean))];
  if (!uniq.length || !['entr', 'monte', 'ecurie', 'elev'].includes(col)) return map;
  for (let i = 0; i < uniq.length; i += 80) {
    const lot = uniq.slice(i, i + 80);
    const ph = lot.map(() => '?').join(',');
    const condJour = avant ? 'AND jour < ?' : '';
    try {
      // Deux lectures indexées plutôt qu'une sous-requête corrélée par ligne :
      // d'abord la dernière victoire de chacun, ensuite le compte après elle.
      const rows = ((await db.prepare(
        `SELECT ${col} id, COUNT(*) total,
          MAX(CASE WHEN place = 1 THEN jour END) derniereVictoire,
          MAX(CASE WHEN place = 1 THEN ${cle} END) derniereCle
         FROM an_partants WHERE ${col} IN (${ph}) AND place IS NOT NULL ${condJour}
         GROUP BY ${col}`)
        .bind(...lot, ...(avant ? [avant] : [])).all()).results || []);
      const comptes = await db.batch(rows.map((r) => db.prepare(
        `SELECT COUNT(*) ecart FROM an_partants
         WHERE ${col} = ? AND place IS NOT NULL ${condJour} AND (${cle}) > ?`)
        .bind(r.id, ...(avant ? [avant] : []), r.derniereCle || '')));
      rows.forEach((r, i) => {
        const c = comptes[i] && comptes[i].results && comptes[i].results[0];
        map[r.id] = {
          ecart: (c && c.ecart) || 0, total: r.total || 0,
          derniereVictoire: r.derniereVictoire || null,
          sansVictoire: !r.derniereVictoire,
        };
      });
    } catch (e) { /* sans écart inventé */ }
  }
  return map;
}

export async function engagementsJour(db, col, id, jour) {
  try {
    const r = await db.prepare(
      `SELECT COUNT(*) n FROM an_partants WHERE ${col} = ? AND jour = ?`)
      .bind(id, jour).first();
    return r ? r.n || 0 : 0;
  } catch (e) { return 0; }
}
