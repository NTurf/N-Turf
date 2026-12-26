import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { peutBanc } from '../../_banc.js';
import { cpcDuJour, coursesDe, figerMarqueurs, bilanMarqueurs, MARQUEURS_DEBUT } from '../../_banc_marqueurs.js';
import { jourParis } from '../../_jeu.js';
import { bilanSuiviQuinte } from '../../_quinte.js';
import { photographierCotes, figerDecision, decisionDuJour, bilanDecision, testArchiveCotes } from '../../_banc_decision.js';

// Banc d'essai refait (25/12/2026) : courses du jour publié avec leurs badges + suivi gelé des marqueurs.
// Réservé à Bruno et aux membres autorisés (lecture seule), comme avant. Aucun nom de source, jamais.
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');

// Journée du jour terminée : toutes les arrivées connues, ou dernier départ passé depuis plus d'une heure.
function journeeFinie(courses) {
  if (!courses.length) return true;
  if (courses.every((x) => x.arrivee && x.arrivee.length >= 2)) return true;
  const heures = courses.map((x) => x.heure || 0).filter(Boolean);
  return heures.length === courses.length && Date.now() > Math.max(...heures) + 60 * 60000;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db);
  const u = await currentUser(db, request);
  if (!(await peutBanc(db, u))) return json({ erreur: 'Réservé au banc d’essai.' }, 403);
  const auj = jourParis(), demain = jourParis(1);
  const demande = new URL(request.url).searchParams.get('date') || '';
  // Les deux journées publiées, toutes leurs réunions : aujourd'hui et demain (préparée la veille)
  const parJour = {};
  for (const j of [auj, demain]) {
    try { parJour[j] = await cpcDuJour(db, j); } catch (e) { parJour[j] = null; }
    // Le suivi se fige tout seul, sans geste, sur toutes les réunions des deux journées publiées
    try { if (parJour[j]) await figerMarqueurs(db, parJour[j]); } catch (e) { /* on réessaiera */ }
  }
  // aujourd'hui ou demain pour les invités ; l'administrateur peut regarder un autre jour publié
  let iso;
  if (/^\d{4}-\d{2}-\d{2}$/.test(demande) && (u.role === 'admin' || demande === auj || demande === demain)) {
    iso = demande;
  } else {
    // Sans choix explicite : si demain est publié et que la journée du jour est finie, ou que le site
    // est déjà basculé sur demain, on ouvre sur demain (règle du site : demain se prépare la veille).
    // Sinon le banc s'ouvrait sur aujourd'hui, parfois une seule réunion, et demain passait inaperçu.
    let siteDemain = false;
    try { const cpc = await lireContenu(db, 'cpc'); siteDemain = !!(cpc && isoDe(cpc.date) === demain); } catch (e) { /* clé absente */ }
    const coursesAuj = parJour[auj] ? coursesDe(parJour[auj]) : [];
    iso = parJour[demain] && (!parJour[auj] || siteDemain || journeeFinie(coursesAuj)) ? demain : auj;
  }
  const d = parJour[iso] !== undefined ? parJour[iso] : await cpcDuJour(db, iso);
  const courses = d ? coursesDe(d) : [];
  const parReunion = [];
  for (const x of courses) {
    const cle = (x.reuNom || '') + '|' + x.hippo;
    let r = parReunion.find((y) => y.cle === cle);
    if (!r) { r = { cle, nom: x.reuNom || '', hippo: x.hippo, courses: 0 }; parReunion.push(r); }
    r.courses++;
  }
  const compte = (j) => {
    const cs = parJour[j] ? coursesDe(parJour[j]) : [];
    return { publie: !!parJour[j], courses: cs.length, reunions: new Set(cs.map((x) => (x.reuNom || '') + '|' + x.hippo)).size };
  };
  // arrivée déjà connue dans la synthèse publiée : on la montre, sans rien recalculer
  // Banc décisionnel (26/12/2026) : personnel à Bruno, jamais envoyé aux membres autorisés
  // (les comptes de joueurs en aveugle ne doivent pas fuiter). Photos et figement au passage.
  let decision = null, bilanDec = null, testCotes = null, decisionErreur = null;
  if (u.role === 'admin') {
    try { await photographierCotes(db); } catch (e) { /* photos au prochain passage */ }
    try { await figerDecision(db); } catch (e) { /* figement au prochain passage */ }
    try { decision = await decisionDuJour(db, iso, d); } catch (e) {
      // Jamais de section invisible en silence : on renvoie une vue vide + la cause,
      // la page l'affiche en gros au lieu de cacher la Sélection décisionnelle.
      decisionErreur = String((e && e.message) || e);
      decision = { jour: iso, courses: [], avecSelection: 0, erreur: decisionErreur };
    }
    try { bilanDec = await bilanDecision(db); } catch (e) { bilanDec = null; }
    try { testCotes = await testArchiveCotes(db); } catch (e) { testCotes = null; }
  }
  if (decision && decision.courses) for (const x of courses) {
    const dc = decision.courses.find((y) => y.course === x.course && y.hippo === x.hippo);
    if (dc && dc.arrivee && dc.arrivee.length >= 2) x.arrivee = dc.arrivee;
  }
  let bilan = null, bilanQuinte = null;
  try { bilan = await bilanMarqueurs(db); } catch (e) { bilan = null; }
  try { bilanQuinte = await bilanSuiviQuinte(db, auj); } catch (e) { bilanQuinte = null; }
  return json({
    jour: iso, aujourdhui: auj, demain, publie: !!d, debut: MARQUEURS_DEBUT,
    jours: { aujourdhui: compte(auj), demain: compte(demain) },
    courses,
    resume: {
      courses: courses.length,
      reunions: parReunion.length,
      parReunion: parReunion.map(({ nom, hippo, courses: n }) => ({ nom, hippo, courses: n })),
      accordFort: courses.filter((x) => x.accord === 'fort').length,
      accordFaible: courses.filter((x) => x.accord === 'faible').length,
      trot: courses.filter((x) => x.trot).length,
      solide: courses.filter((x) => x.accord === 'fort' && x.trot).length,
      fragile: courses.filter((x) => x.accord === 'faible').length,
    },
    bilan, bilanQuinte, decision, bilanDecision: bilanDec, testCotes, decisionErreur,
    decisionReservee: u.role !== 'admin',
  });
}
