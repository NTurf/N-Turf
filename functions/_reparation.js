// Réparation des résultats déjà enregistrés d'une course à dead-heat (chevaux ex aequo).
// Avant la correction du 04/12/2026, le site ne gardait que le 1er cheval de chaque place : au Quinté+ du 02/12/2026
// (Deauville R1C1, arrivée 10-2-15 puis le 3 et le 14 à égalité pour la 4e place), le 14 disparaissait.
// Ce qui se recalcule tout seul : concours Quinté+ (jour resté ouvert), tickets du Quinté+ du Ticket du jour (non finaux).
// Ce qui était déjà enregistré et qu'on refait ici, une seule fois : publications du Ticket du jour, sélections de La Balançoire.
import { prog, courseBrute, evaluer, TYPES } from './_jeu.js';
import { detailCourse } from './_pmu.js';

const COURSES = [{ jour: '2026-12-02', R: 1, C: 1 }];
const r2 = (x) => Math.round(x * 100) / 100;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

let _fait = false;
export async function reparerDeadHeat(db) {
  if (_fait) return; _fait = true;
  for (const x of COURSES) {
    const cle = `repar-dh-${x.jour}-R${x.R}C${x.C}`;
    try {
      const deja = await db.prepare('SELECT 1 FROM pmu_cache WHERE cle = ?').bind(cle).first();
      if (deja) continue;
      const q = [];
      // Ticket du jour : résultats remis à zéro, recalculés avec l'arrivée complète à la prochaine lecture de ce jour
      try { await db.prepare('UPDATE td_pubs SET resultat = NULL WHERE date = ? AND r = ? AND c = ?').bind(x.jour, x.R, x.C).run(); } catch (e) {}
      // La Balançoire : chaque sélection déjà réglée est recalculée ; l'écart éventuel est crédité ou repris, avec une ligne d'explication
      let ok = true;
      try {
        const L = (await db.prepare("SELECT * FROM bj_paris WHERE jour = ? AND reunion = ? AND course = ? AND statut IN ('gagne', 'perdu')").bind(x.jour, x.R, x.C).all()).results || [];
        if (L.length) {
          const b = courseBrute(await prog(db, x.jour), x.R, x.C);
          if (!b) ok = false;
          else {
            const det = await detailCourse(db, pmuDate(x.jour), x.R, b.c);
            if (!det.rapports || !det.rapports.length || det.arrivee.length < 5) ok = false;
            else for (const p of L) {
              const e = evaluer(JSON.parse(p.jeu), det);
              if (!e) { ok = false; continue; }
              const g = r2(e.gains), delta = r2(g - (p.gains || 0));
              if (!delta) continue;
              const st = g > 0 ? 'gagne' : 'perdu';
              const texte = `Correction dead-heat ${p.hippo || 'R' + x.R} C${x.C} (${TYPES[p.t] ? TYPES[p.t].nom : p.t}) : le 3 et le 14 étaient à égalité pour la 4e place`;
              q.push(db.prepare("INSERT INTO bj_mouv (user_id, type, montant, texte, pari_id) VALUES (?, 'correction', ?, ?, ?)").bind(p.user_id, delta, texte, p.id));
              q.push(db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ?').bind(delta, p.user_id));
              q.push(db.prepare("UPDATE bj_paris SET statut = ?, gains = ?, detail = ?, regle = datetime('now') WHERE id = ?").bind(st, g, JSON.stringify(e.detail || []), p.id));
            }
          }
        }
      } catch (e) { if (!/no such table/i.test(String(e && e.message))) ok = false; }
      if (!ok) { _fait = false; continue; } // PMU indisponible : on réessaiera plus tard
      q.push(db.prepare("INSERT INTO pmu_cache (cle, data, expire) VALUES (?, '1', ?) ON CONFLICT(cle) DO UPDATE SET data = '1', expire = excluded.expire").bind(cle, Date.now() + 3650 * 86400000));
      q.push(db.prepare("DELETE FROM pmu_cache WHERE cle = 'bandeau'"));
      await db.batch(q);
    } catch (e) { _fait = false; }
  }
}
