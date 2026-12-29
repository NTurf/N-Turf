import { json, initDb, currentUser, peutPublier, ecrireContenu, lireContenu, noDb } from '../../_auth.js';
import { enrichirQuinte, ecartsQuinte, retirerCoteMidiAvantMidi } from '../../_quinte.js';
import { figerChevalJour } from '../../_cheval_jour.js';
import { quintePourJour, reconnaitreQuinteDemain } from '../../_ticket_test.js';
import { jourParis, prog } from '../../_jeu.js';

// Réception du Quinté lu dans le fichier Excel (administrateur seulement).
// 25/12/2026 : le site recalcule tout depuis les lignes A-D, aspire drivers et cotes,
// stocke la version corrigée en privé et fige le suivi gelé avant le départ.
export async function onRequestPost({ request, env }) {
  const attente = new URL(request.url).searchParams.get('attente') === '1';
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  let d;
  try { d = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  if (JSON.stringify(d).length > 200000) return json({ erreur: 'Données trop volumineuses.' }, 400);
  if (!d || !Array.isArray(d.synthese)) return json({ erreur: 'Synthèse absente.' }, 400);
  const auj0 = jourParis(), demain0 = jourParis(1);
  const isoD0 = /^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '') ? d.date.split('/').reverse().join('-') : null;
  // 29/12/2026 au soir (Bruno) : fichier déposé, mise à jour cliquée, et la
  // page montrait toujours le Quinté du jour déjà couru. Deux cas, dits en
  // toutes lettres au lieu d'un silence : le contenu est bien celui de
  // demain mais la date du fichier est restée celle du jour (on le range en
  // attente sous sa vraie date, il s'affiche dès ce soir) ; ou le fichier
  // contient encore la journée du jour déjà courue (on ne republie rien en
  // douce, on le dit, et demain reste à déposer).
  let demainReconnu = null;
  if (isoD0 && isoD0 <= auj0) demainReconnu = await reconnaitreQuinteDemain(env.DB, d);
  if (demainReconnu) d = demainReconnu;
  else if (isoD0 === auj0 && !attente) {
    let parti = false;
    try {
      const p = await prog(env.DB, auj0);
      for (const re of (p && p.programme && p.programme.reunions) || []) for (const c of re.courses || [])
        if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS'))
          parti = !!(c.heureDepart && Date.now() > c.heureDepart + 45 * 60000);
    } catch (e) { /* programme illisible : on laisse publier comme avant */ }
    if (parti) {
      const fr = (iso) => iso.split('-').reverse().join('/');
      const aDesRapports = (d.arrivee || []).length
        || Object.values(d.rapports || {}).some((v) => v !== null && v !== '');
      if (!aDesRapports) return json({ erreur: 'Ton fichier contient encore la journée du ' + fr(auj0)
        + ', déjà courue, et pas celle de demain ' + fr(demain0) + '. Rien n\'a été publié, c\'est pour cela que la page ne changeait pas. '
        + 'Dans ton fichier, archive la journée du ' + fr(auj0) + ', saisis celle de demain, vérifie la date en case B1 de la feuille Saisie, puis redépose le fichier ici.' }, 400);
    }
  }
  // 29/12/2026 au soir (Bruno) : une attente datée du jour ou de la veille,
  // non reconnue comme demain, était gardée en silence et la page ne
  // changeait pas. On refuse en toutes lettres, sans rien garder.
  if (attente && isoD0 && isoD0 <= auj0 && !demainReconnu) {
    const fr = (iso) => iso.split('-').reverse().join('/');
    return json({ erreur: 'Ton fichier est daté du ' + fr(isoD0) + ' et son contenu n\'est pas reconnu comme le Quinté de demain '
      + fr(demain0) + '. Rien n\'a été gardé en attente, c\'est pour cela que la page ne changeait pas. '
      + 'Vérifie la date en case B1 de la feuille Saisie et le nombre de partants en case E2, puis redépose le fichier ici.' }, 400);
  }
  // Avant midi le jour de la course, aucune cote midi n'est gardée.
  retirerCoteMidiAvantMidi(d);
  const avant = JSON.parse(JSON.stringify({ citations: d.citations || null, communs: d.communs || null }));
  let resume = null;
  try {
    const r = await enrichirQuinte(env.DB, d);
    resume = r.resume; resume.ecarts = ecartsQuinte(avant, d);
  } catch (e) { resume = null; }
  if (attente || demainReconnu) {
    await ecrireContenu(env.DB, 'quinte_attente', d);
    return json({ ok: true, attente: true, date: d.date, dateReparee: demainReconnu ? d.date : undefined, quinte: resume });
  }
  // 29/12/2026 (Bruno) : un fichier déposé le jour même avec la date de la
  // veille dans la case B1 ne doit ni remettre le tableau d'hier en page
  // d'accueil des Pronos, ni écraser l'archive de la veille. Si son contenu
  // est bien celui du jour, sa date est réparée et il devient le Quinté du
  // jour ; sinon il est rangé en archive à sa vraie date et le Quinté en
  // ligne ne bouge pas.
  const isoD = /^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '') ? d.date.split('/').reverse().join('-') : null;
  const auj = jourParis();
  if (isoD && isoD < auj) {
    const avantQ = await lireContenu(env.DB, 'quinte');
    await ecrireContenu(env.DB, 'quinte', d);
    let repare = null;
    try { repare = await quintePourJour(env.DB, auj); } catch (e) { repare = null; }
    const memeContenu = repare && JSON.stringify(repare.synthese || []) === JSON.stringify(d.synthese || [])
      && JSON.stringify(repare.perso || []) === JSON.stringify(d.perso || []);
    if (repare && memeContenu && repare.date === auj.split('-').reverse().join('/')) {
      try { await figerChevalJour(env.DB, auj); } catch (e) { /* la page Ticket le figera avant le départ */ }
      return json({ ok: true, quinte: resume, dateReparee: repare.date });
    }
    const isoAvant = avantQ && /^\d{2}\/\d{2}\/\d{4}$/.test(avantQ.date || '') ? avantQ.date.split('/').reverse().join('-') : null;
    if (avantQ && isoAvant && isoAvant >= auj) await ecrireContenu(env.DB, 'quinte', avantQ);
    else if (repare && repare.date === auj.split('-').reverse().join('/')) await ecrireContenu(env.DB, 'quinte', repare);
    await ecrireContenu(env.DB, 'quinte-' + isoD, d);
    return json({ ok: true, quinte: resume, archive: d.date });
  }
  await ecrireContenu(env.DB, 'quinte', d);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '')) {
    await ecrireContenu(env.DB, 'quinte-' + d.date.split('/').reverse().join('-'), d);
    // Cheval du jour N-TURF : figé tout seul à la publication, si Bruno n'a rien choisi à la main
    try { await figerChevalJour(env.DB, d.date.split('/').reverse().join('-')); } catch (e) { /* la page Ticket le figera avant le départ */ }
  }
  return json({ ok: true, quinte: resume });
}
