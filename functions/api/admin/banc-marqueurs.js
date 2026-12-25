import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { peutBanc } from '../../_banc.js';
import { cpcDuJour, coursesDe, figerMarqueurs, bilanMarqueurs, MARQUEURS_DEBUT } from '../../_banc_marqueurs.js';
import { jourParis } from '../../_jeu.js';

// Banc d'essai refait (25/12/2026) : courses du jour publié avec leurs badges + suivi gelé des marqueurs.
// Réservé à Bruno et aux membres autorisés (lecture seule), comme avant. Aucun nom de source, jamais.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db);
  const u = await currentUser(db, request);
  if (!(await peutBanc(db, u))) return json({ erreur: 'Réservé au banc d’essai.' }, 403);
  const auj = jourParis(), demain = jourParis(1);
  const demande = new URL(request.url).searchParams.get('date') || '';
  // aujourd'hui ou demain pour les invités ; l'administrateur peut regarder un autre jour publié
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(demande) && (u.role === 'admin' || demande === auj || demande === demain) ? demande : auj;
  // Le suivi se fige tout seul, sans geste : journée du jour et de demain si elles sont publiées
  for (const j of [auj, demain]) {
    try { const d = await cpcDuJour(db, j); if (d) await figerMarqueurs(db, d); } catch (e) { /* on réessaiera */ }
  }
  const d = await cpcDuJour(db, iso);
  const courses = d ? coursesDe(d) : [];
  // arrivée déjà connue dans la synthèse publiée : on la montre, sans rien recalculer
  let bilan = null;
  try { bilan = await bilanMarqueurs(db); } catch (e) { bilan = null; }
  return json({
    jour: iso, aujourdhui: auj, demain, publie: !!d, debut: MARQUEURS_DEBUT,
    courses,
    resume: {
      courses: courses.length,
      accordFort: courses.filter((x) => x.accord === 'fort').length,
      accordFaible: courses.filter((x) => x.accord === 'faible').length,
      trot: courses.filter((x) => x.trot).length,
      solide: courses.filter((x) => x.accord === 'fort' && x.trot).length,
      fragile: courses.filter((x) => x.accord === 'faible').length,
    },
    bilan,
  });
}
