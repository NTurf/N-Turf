// Étude « Jouer / Passer » du Multi en 6 (12/12/2026) : récupération unique des cotes PMU des courses françaises
// du 01/11/2026 au 11/12/2026 (archive du fichier course par course), pour tester des réglages sur les vraies cotes.
// Très léger : au plus toutes les 15 secondes par instance, soit un programme du jour, soit 3 courses.
// Une fois la file vide, plus aucun appel au PMU (la fonction s'arrête dès la première lecture).
import { BASE, get, lireRapports } from './_pmu.js';

const DEBUT = '2026-11-01', FIN = '2026-12-11';
let _pret = false, _dernier = 0, _fini = false;

function jours() {
  const L = []; const d = new Date(DEBUT + 'T12:00:00Z'); const f = new Date(FIN + 'T12:00:00Z');
  while (d <= f) { L.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return L;
}
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

async function preparer(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS etude_cotes (jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, hippo TEXT,
      nb INTEGER, cotes TEXT, etat INTEGER NOT NULL DEFAULT 0, essais INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (jour, r, c))`),
    db.prepare('CREATE TABLE IF NOT EXISTS etude_cotes_jours (jour TEXT PRIMARY KEY, fait INTEGER NOT NULL DEFAULT 0)'),
  ]);
  await db.batch(jours().map((j) => db.prepare('INSERT OR IGNORE INTO etude_cotes_jours (jour) VALUES (?)').bind(j)));
  // 12/12/2026 (v2) : on garde aussi la place de chaque partant et les rapports définitifs (2 sur 4, couplés, trio, multi…)
  for (const q of ['ALTER TABLE etude_cotes ADD COLUMN rap TEXT', 'ALTER TABLE etude_cotes ADD COLUMN v INTEGER NOT NULL DEFAULT 0']) {
    try { await db.prepare(q).run(); } catch (e) { /* colonne déjà là */ }
  }
  _pret = true;
}

export async function avancerCotes(db, n = 3, force = false) {
  if (!force && (_fini || Date.now() - _dernier < 15000)) return 0;
  _dernier = Date.now();
  await preparer(db);
  // 1) un jour pas encore mis en file : on lit son programme et on note ses courses françaises
  const j = await db.prepare('SELECT jour FROM etude_cotes_jours WHERE fait = 0 ORDER BY jour LIMIT 1').first();
  if (j) {
    const P = await get(`${BASE}/${pmuDate(j.jour)}`);
    const R = (P && P.programme && P.programme.reunions) || [];
    const st = [];
    for (const re of R) {
      if (!re.pays || re.pays.code !== 'FRA') continue;
      const h = (re.hippodrome && re.hippodrome.libelleCourt) || '';
      for (const c of re.courses || []) st.push(db.prepare('INSERT OR IGNORE INTO etude_cotes (jour, r, c, hippo) VALUES (?, ?, ?, ?)').bind(j.jour, re.numOfficiel, c.numOrdre, h));
    }
    st.push(db.prepare('UPDATE etude_cotes_jours SET fait = 1 WHERE jour = ?').bind(j.jour));
    await db.batch(st);
    return 1;
  }
  // 2) les cotes de n courses (cote directe = la dernière avant le départ, et cote de référence du matin)
  const L = (await db.prepare('SELECT jour, r, c FROM etude_cotes WHERE v < 2 AND essais < 3 ORDER BY jour, r, c LIMIT ?').bind(n).all()).results || [];
  if (!L.length) { _fini = true; return 0; }
  await Promise.all(L.map(async (x) => {
    try {
      const [D, B] = await Promise.all([get(`${BASE}/${pmuDate(x.jour)}/R${x.r}/C${x.c}/participants`),
        get(`${BASE}/${pmuDate(x.jour)}/R${x.r}/C${x.c}/rapports-definitifs`).catch(() => null)]);
      const P = (D && D.participants) || [];
      const cotes = {};
      for (const p of P) {
        if (p.statut && p.statut !== 'PARTANT') continue;
        const dir = p.dernierRapportDirect && p.dernierRapportDirect.rapport;
        const ref = p.dernierRapportReference && p.dernierRapportReference.rapport;
        cotes[p.numPmu] = [dir == null ? null : dir, ref == null ? null : ref, p.ordreArrivee || 0];
      }
      const raps = lireRapports(B);
      await db.prepare('UPDATE etude_cotes SET cotes = ?, nb = ?, etat = ?, rap = ?, v = 2 WHERE jour = ? AND r = ? AND c = ?')
        .bind(JSON.stringify(cotes), Object.keys(cotes).length, P.length ? 1 : 2, JSON.stringify(raps), x.jour, x.r, x.c).run();
    } catch (e) {
      await db.prepare('UPDATE etude_cotes SET essais = essais + 1 WHERE jour = ? AND r = ? AND c = ?')
        .bind(x.jour, x.r, x.c).run();
    }
  }));
  return L.length;
}

// Avancement (page d'administration)
export async function etatCotes(db) {
  await preparer(db);
  const a = await db.prepare('SELECT (SELECT COUNT(*) FROM etude_cotes_jours) AS jt, (SELECT COUNT(*) FROM etude_cotes_jours WHERE fait = 1) AS jf, (SELECT COUNT(*) FROM etude_cotes) AS ct, (SELECT COUNT(*) FROM etude_cotes WHERE v = 2 OR essais >= 3) AS cf').first();
  return a;
}
