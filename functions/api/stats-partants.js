import { json, initDb, noDb, currentUser } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { PAYS } from '../_annuaire_int.js';
import { statsCourseFr, statsCourseInt } from '../_stats_partants.js';

// Statistiques des partants d'une course (public, 05/12/2026)
// GET ?jour=AAAA-MM-JJ&r=1&c=3 (France)  ·  GET ?pays=SE&rid=2026-12-05_6_3 (étranger)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  // réservé aux inscrits (05/12/2026, Bruno) : le visiteur voit les boutons de l'outil, mais pas les chiffres
  if (!(await currentUser(db, request))) return json({ verrou: true, chevaux: {} });
  const q = new URL(request.url).searchParams;
  const pays = String(q.get('pays') || '').toUpperCase();
  try {
    if (pays && pays !== 'FR') {
      if (!PAYS[pays]) return json({ erreur: 'Pays inconnu.' }, 400);
      return json(await statsCourseInt(db, pays, String(q.get('rid') || '')));
    }
    const jour = q.get('jour'), r = parseInt(q.get('r'), 10), c = parseInt(q.get('c'), 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour || '') || !(r > 0) || !(c > 0)) return json({ erreur: 'Course inconnue.' }, 400);
    return json(await statsCourseFr(db, jour, r, c));
  } catch (e) { return json({ attente: true, chevaux: {} }); }
}
