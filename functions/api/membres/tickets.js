import { json, initDb, currentUser, lireContenu, ecrireContenu, noDb } from '../../_auth.js';
import { extrasResultats } from '../../_td.js';
import { quinteVisiteur, limitation } from '../../_acces.js';
import { classementCommunQuinte } from '../../_quinte_calcul.js';
import { quinteAAfficher } from '../../_ticket_test.js';
import { jourParis } from '../../_jeu.js';

// Les tickets du Quinté+. Ce sont toujours les derniers tickets publiés, avec le Quinté+ de LEUR jour (arrivée, rapports, partants).
// Quand le Quinté+ du lendemain est déjà en ligne mais pas encore ses tickets, ceux de la veille restent lisibles avec leur résultat
// (avant, ils disparaissaient de la page dès la publication du Quinté+ suivant).
// 30/12/2026 (Bruno) : la page montrait encore les tickets du 26/12 alors que le Quinté+ du jour était en ligne.
// Les tickets étaient un contenu séparé, publié à la main, sans génération à la parution du Quinté+ du jour.
// Désormais, dès que le Quinté+ en ligne n'a pas ses tickets et que la course n'est pas courue, ils sont construits
// automatiquement, sans geste de Bruno, avec la même construction que les derniers tickets publiés :
// Quinté+ combiné en 6 chevaux (mise 2), Tiercé combiné en 5 chevaux (mise 1), 2 sur 4 en 3 chevaux (mise 3),
// depuis la synthèse déjà en ligne. Des tickets préparés en attente pour ce jour-là passent toujours devant,
// et une publication manuelle de Bruno écrase ensuite les tickets automatiques.
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : null);

function ticketsAutomatiques(q0) {
  const np = new Set([...((q0.calcul && q0.calcul.nonPartants) || []), ...(q0.nonPartants || [])].map(Number));
  const partants = Number(q0.partants) || 0;
  const propre = (a) => [...new Set((Array.isArray(a) ? a : []).map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && !np.has(n) && (!partants || n <= partants)))];
  let choix = propre(q0.synthese);
  if (choix.length < 6) choix = propre([...choix, ...classementCommunQuinte(q0)]);
  if (choix.length < 6) return null; // pas assez de chevaux en ligne : on ne fabrique rien
  const iso = isoDe(q0.date);
  const ticket = (pari, chevaux, mise, i) => ({
    formule: 'combine', chevaux, bases: [], associes: [],
    id: 'auto-' + iso + '-' + i, auteur: 'Choix Bruno', pari, mise,
  });
  return {
    date: q0.date,
    tickets: [
      ticket('Quinté+', choix.slice(0, 6), 2, 1),
      ticket('Tiercé', choix.slice(0, 5), 1, 2),
      ticket('2 sur 4', choix.slice(0, 3), 3, 3),
    ],
    extras: { cheval: null, reports: [], autres: [], titre: '', texte: '' },
    auto: true,
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  // Les tickets sont ouverts à tous (04/12/2026) ; un visiteur ne reçoit du Quinté+ que les 3 premiers de la synthèse
  const u = await currentUser(env.DB, request);
  let t = await lireContenu(env.DB, 'tickets');
  // 30/12/2026 au soir (Bruno) : le Quinté de demain basculé dès le soir,
  // celui du jour déjà couru, s'affiche sur la page Pronos Quinté+ via
  // quinteAAfficher, mais le contenu « quinte » courant reste celui du jour.
  // Les tickets lisaient ce contenu courant, donc ils restaient ceux du jour
  // et ceux de demain ne se fabriquaient pas. On lit le Quinté affiché,
  // comme la page Pronos Quinté+, pour fabriquer les tickets de demain de
  // suite ce soir. L'archive des tickets du jour reste intacte ci-dessous.
  let q0 = null;
  try { q0 = await quinteAAfficher(env.DB); } catch (e) { q0 = null; }
  if (!q0) q0 = await lireContenu(env.DB, 'quinte');
  // Tickets du Quinté+ en ligne absents, course pas encore courue : on les publie tout de suite.
  const isoQ = isoDe(q0 && q0.date);
  if (q0 && isoQ && isoQ >= jourParis() && !(q0.arrivee || []).length && (!t || t.date !== q0.date)) {
    const attente = await lireContenu(env.DB, 'tickets_attente');
    const nouveau = (attente && attente.date === q0.date && (attente.tickets || []).length)
      ? attente : ticketsAutomatiques(q0);
    if (nouveau) {
      // Archive du jour écoulé gardée telle quelle avant la bascule.
      const isoT = isoDe(t && t.date);
      if (t && isoT && isoT !== isoQ) {
        const archive = await lireContenu(env.DB, 'tickets-' + isoT);
        if (!archive) await ecrireContenu(env.DB, 'tickets-' + isoT, t);
      }
      await ecrireContenu(env.DB, 'tickets', nouveau);
      await ecrireContenu(env.DB, 'tickets-' + isoQ, nouveau);
      if (nouveau === attente) {
        try { await env.DB.prepare('DELETE FROM contenu WHERE cle = ?').bind('tickets_attente').run(); } catch (e) { /* déjà basculé */ }
      }
      t = await lireContenu(env.DB, 'tickets');
    }
  }
  const lim = await limitation(env.DB, u, isoDe(q0 && q0.date)), q = lim ? quinteVisiteur(q0, lim === 'jouer') : q0;
  // cheval du jour, reports et texte publiés avec les tickets, complétés du résultat
  let extras = null; try { extras = t ? await extrasResultats(env.DB, isoDe(t.date), t.extras) : null; } catch (e) { extras = null; }
  if (!t || !t.date || !q || !q.date || t.date === q.date) return json({ tickets: t, quinte: q, extras });
  const iso = isoDe(t.date);
  const qt0 = (iso && (await lireContenu(env.DB, 'quinte-' + iso))) || { date: t.date }, qt = lim ? quinteVisiteur(qt0, lim === 'jouer') : qt0;
  return json({ tickets: t, quinte: qt, veille: true, quinteDuJour: q.date, extras });
}
