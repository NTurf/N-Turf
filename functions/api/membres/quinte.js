import { json, initDb, currentUser, lireContenu, ecrireContenu, noDb } from '../../_auth.js';
import { quinteVisiteur, limitation, jourDe } from '../../_acces.js';
import { completerScoreQuinte, recalculerQuinte, retirerCoteMidiAvantMidi } from '../../_quinte.js';
import { quintePourJour, quinteAAfficher } from '../../_ticket_test.js';
import { jourParis } from '../../_jeu.js';

// Quinté complet pour les membres connectés ; un visiteur ne voit que les 3 premiers de la synthèse (04/12/2026)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  // Bascule automatique du matin : le Quinté préparé la veille en attente devient
  // celui du jour dès la première visite, sans geste en plus (29/12/2026).
  const auj = jourParis();
  try { await quintePourJour(env.DB, auj); } catch (e) { /* on sert le Quinté en ligne tel quel */ }
  // Le soir, une fois le Quinté du jour couru, la page montre celui de
  // demain déjà déposé (29/12/2026, Bruno), sans attendre le matin.
  let q = await quinteAAfficher(env.DB);
  // 29/12/2026 (Bruno) : jamais le tableau d'hier présenté comme celui du
  // jour. Si le Quinté en ligne est daté d'un jour passé et que la bascule
  // n'a pas pu le réparer, la page dit que le Quinté du jour arrive.
  const isoQ = q && /^\d{2}\/\d{2}\/\d{4}$/.test(q.date || '') ? q.date.split('/').reverse().join('-') : null;
  if (q && isoQ && isoQ < auj) q = null;
  // Avant midi le jour de la course, la ligne cote midi reste vide. On
  // nettoie aussi la copie gardée, pour que les cotes déposées la veille
  // ne réapparaissent pas toutes seules à midi.
  if (q && retirerCoteMidiAvantMidi(q)) {
    for (const cle of ['quinte_attente', 'quinte', 'quinte-' + isoQ]) {
      try {
        const copie = await lireContenu(env.DB, cle);
        if (copie && copie.date === q.date && retirerCoteMidiAvantMidi(copie)) {
          await ecrireContenu(env.DB, cle, copie);
        }
      } catch (e) { /* la réponse servie est déjà nettoyée */ }
    }
  }
  const lim = await limitation(env.DB, u, jourDe(q && q.date)); // 15/12/2026 : membre qui n'a pas joué = 3 premiers
  // Cases colorées : journée saisie sur le site sans la page Score du fichier =
  // on reprend le dernier classement Score connu (27/12/2026).
  if (!lim && q) await completerScoreQuinte(env.DB, q);
  // 29/12/2026 (Bruno) : les croisements manquaient sur la page Pronos Quinté.
  // Si le Quinté en ligne a ses lignes A-D mais pas ses citations/croisements
  // (publié ou basculé sans eux), on les recalcule avant de servir la page.
  if (!lim && q && q.lignes && (!q.citations || !q.communs)) {
    try { recalculerQuinte(q); } catch (e) { /* on sert le Quinté tel quel */ }
  }
  return json({ quinte: lim ? quinteVisiteur(q, lim === 'jouer') : q, visiteur: !u, jouer: lim === 'jouer' });
}
