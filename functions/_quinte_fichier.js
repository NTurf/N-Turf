// Fichier Quinté de Bruno conservé tel quel : le site le lit et absorbe
// synthèse, Perso, tickets et arrivées côté site. Il ne le réécrit jamais :
// l'export rend le fichier déposé à l'identique, octet pour octet,
// formules, feuilles et macros intactes (macros jamais exécutées ici).

export async function initQuinteFichier(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS quinte_fichier (id INTEGER PRIMARY KEY CHECK (id = 1),
      nom TEXT NOT NULL, taille INTEGER NOT NULL, maj TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS quinte_fichier_morceaux (idx INTEGER PRIMARY KEY, data TEXT NOT NULL)`),
  ]);
}

const MORCEAU = 60000;
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
function deb64(t) {
  const s = atob(t), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function stockerQuinteFichier(db, nom, bytes) {
  await initQuinteFichier(db);
  const morceaux = [];
  for (let i = 0; i < bytes.length; i += MORCEAU) morceaux.push(b64(bytes.subarray(i, i + MORCEAU)));
  const stmts = [
    db.prepare('DELETE FROM quinte_fichier_morceaux'),
    db.prepare(`INSERT INTO quinte_fichier (id, nom, taille, maj) VALUES (1, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, taille = excluded.taille, maj = excluded.maj`)
      .bind(nom, bytes.length),
    ...morceaux.map((m, i) => db.prepare('INSERT INTO quinte_fichier_morceaux (idx, data) VALUES (?, ?)').bind(i, m)),
  ];
  await db.batch(stmts);
  return { taille: bytes.length, morceaux: morceaux.length };
}

export async function lireQuinteFichier(db) {
  await initQuinteFichier(db);
  const meta = await db.prepare('SELECT nom, taille FROM quinte_fichier WHERE id = 1').first();
  if (!meta) return null;
  const rows = ((await db.prepare('SELECT data FROM quinte_fichier_morceaux ORDER BY idx').all()).results) || [];
  const out = new Uint8Array(meta.taille);
  let p = 0;
  for (const r of rows) { const b = deb64(r.data); out.set(b.subarray(0, meta.taille - p), p); p += b.length; }
  if (p < meta.taille) return null;
  return { nom: meta.nom, bytes: out };
}


// 30/12/2026 au soir (Bruno) : le site ne réécrit plus jamais son fichier.
// L'ancien export « corrigé » figeait la date de Saisie B1 à la place de sa
// formule automatique, laissait un état ARCHIVE bloqué et remplaçait des
// formules par des valeurs : les tickets ne se fabriquaient plus dans le
// fichier rendu. Règle désormais : le site lit le fichier déposé, absorbe
// synthèse, Perso, tickets et arrivées côté site, et l'export rend le
// fichier conservé à l'identique, octet pour octet, formules, feuilles et
// macros intactes. Aucune cellule n'est figée, vidée ni réécrite.
export async function corrigerClasseur(bytes) {
  return bytes;
}
