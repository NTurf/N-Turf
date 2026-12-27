import { peutBanc } from '../_banc.js';
import { json, initDb, currentUser, noDb } from '../_auth.js';
import { nbOuvertes } from '../_mdp.js';
import { compteurs } from '../_acteurs.js';
import { statutDuJour } from '../_acces.js';
import { nbAttente } from '../_annonces.js';

// Onglet Analyses : visible seulement s'il y a une analyse pour aujourd'hui ou demain
async function analysesDuJour(db) {
  const j = (d) => new Date(Date.now() + d * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  try { return !!(await db.prepare('SELECT 1 AS o FROM analyses WHERE jour IN (?, ?) LIMIT 1').bind(j(0), j(1)).first()); } catch (e) { return false; }
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  let analyses = await analysesDuJour(env.DB);
  if (!u) return json({ connecte: false, analyses });
  // les analystes gardent l'onglet pour pouvoir écrire ; l'administrateur voit le menu comme les membres
  // (il écrit depuis l'Administration, lien « Écrire une analyse »)
  if (!analyses) { try { analyses = !!(await env.DB.prepare('SELECT 1 AS o FROM analystes WHERE user_id = ?').bind(u.id).first()); } catch (e) {} }
  // Administrateur : nombre de demandes « mot de passe oublié » en attente
  const demandesMdp = u.role === 'admin' ? await nbOuvertes(env.DB) : 0;
  // Administrateur : Coulisses des Courses, demandes d'accès en attente et fiches mises à jour
  const acteurs = u.role === 'admin' ? await compteurs(env.DB) : { demandes: 0, majs: 0 };
  // Administrateur : petites annonces à valider (05/12/2026)
  const annonces = u.role === 'admin' ? await nbAttente(env.DB) : 0;
  // Statut du jour (niveaux d'accès du 04/12/2026) : participant du jour = synthèses collectives ouvertes
  // Banc d'essai (13/12/2026) : lien dans le menu de gauche pour l'administrateur et les membres qu'il a choisis
  let banc = false; try { banc = await peutBanc(env.DB, u); } catch (e) { banc = false; }
  let statut = null; try { statut = await statutDuJour(env.DB, u); } catch (e) { statut = null; }
  // 26/12/2026 (Bruno) : forme driver/jockey — chaque joueur est averti à sa prochaine visite,
  // quelle que soit la page, tant qu'il n'a pas cliqué « J'ai compris » (forme_vu encore vide).
  // Aucune pénalité avant cette alerte (voir _monte.js), puis 14 jours de grâce sans malus.
  let formeAlerte = false;
  try {
    const j = await env.DB.prepare('SELECT forme_vu FROM ec_joueurs WHERE uid = ?').bind(u.id).first();
    formeAlerte = !!(j && !j.forme_vu);
  } catch (e) {
    // colonne pas encore créée (personne n'a ouvert les montes depuis le lancement) :
    // tout joueur Turf Manager existant doit quand même être averti
    try { formeAlerte = !!(await env.DB.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(u.id).first()); } catch (e2) {}
  }
  return json({ connecte: true, ...u, demandesMdp, analyses, acteursDemandes: acteurs.demandes, acteursMajs: acteurs.majs, annoncesAttente: annonces, statut, banc, formeAlerte });
}
