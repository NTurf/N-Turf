import { json, initDb, currentUser, noDb } from '../_auth.js';
import { nbOuvertes } from '../_mdp.js';
import { compteurs } from '../_acteurs.js';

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
  // l'administrateur et les analystes gardent l'onglet pour pouvoir écrire
  if (!analyses && u.role === 'admin') analyses = true;
  if (!analyses) { try { analyses = !!(await env.DB.prepare('SELECT 1 AS o FROM analystes WHERE user_id = ?').bind(u.id).first()); } catch (e) {} }
  // La Balançoire : le lien n'apparaît que pour ses joueurs et l'administrateur
  let balancoire = u.role === 'admin';
  if (!balancoire) { try { balancoire = !!(await env.DB.prepare('SELECT 1 AS o FROM bal_joueurs WHERE user_id = ? AND actif = 1').bind(u.id).first()); } catch (e) {} }
  // Administrateur : nombre de demandes « mot de passe oublié » en attente
  const demandesMdp = u.role === 'admin' ? await nbOuvertes(env.DB) : 0;
  // Administrateur : Acteurs des courses, demandes d'accès en attente et fiches mises à jour
  const acteurs = u.role === 'admin' ? await compteurs(env.DB) : { demandes: 0, majs: 0 };
  return json({ connecte: true, ...u, balancoire, demandesMdp, analyses, acteursDemandes: acteurs.demandes, acteursMajs: acteurs.majs });
}
