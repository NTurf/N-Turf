import { peutBanc } from '../_banc.js';
import { json, initDb, currentUser, noDb } from '../_auth.js';
import { nbOuvertes } from '../_mdp.js';
import { compteurs } from '../_acteurs.js';
import { statutDuJour } from '../_acces.js';
import { nbAttente } from '../_annonces.js';
import { appliquerCadeauNouvelAn } from '../_cadeau_nouvel_an.js';

// Onglet Analyses : visible seulement s'il y a une analyse pour aujourd'hui ou demain
async function analysesDuJour(db) {
  const j = (d) => new Date(Date.now() + d * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  try { return !!(await db.prepare('SELECT 1 AS o FROM analyses WHERE jour IN (?, ?) LIMIT 1').bind(j(0), j(1)).first()); } catch (e) { return false; }
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  try { await appliquerCadeauNouvelAn(env.DB); } catch (e) { /* repris à la prochaine visite */ }
  const u = await currentUser(env.DB, request);
  let analyses = await analysesDuJour(env.DB);
  if (!u) return json({ connecte: false, analyses });
  // les analystes gardent l'onglet pour pouvoir écrire ; l'administrateur voit le menu comme les membres
  // (il écrit depuis l'Administration, lien « Écrire une analyse »)
  if (!analyses) { try { analyses = !!(await env.DB.prepare('SELECT 1 AS o FROM analystes WHERE user_id = ?').bind(u.id).first()); } catch (e) {} }
  // Administrateur : nombre de demandes « mot de passe oublié » en attente
  // Compteurs d'administration : un compteur qui échoue ne doit jamais faire
  // échouer /api/moi, sinon le membre connecté paraît déconnecté partout.
  let demandesMdp = 0, acteurs = { demandes: 0, majs: 0 }, annonces = 0;
  if (u.role === 'admin') {
    try { demandesMdp = await nbOuvertes(env.DB); } catch (e) {}
    try { acteurs = await compteurs(env.DB); } catch (e) {}
    try { annonces = await nbAttente(env.DB); } catch (e) {}
  }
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
    // tout joueur Racing Life existant doit quand même être averti
    try { formeAlerte = !!(await env.DB.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(u.id).first()); } catch (e2) {}
  }
  // 28/12/2026 (Bruno) : rappel quotidien Racing Life — « Avez-vous pensé à nourrir vos chevaux
  // et à entretenir votre forme de jockey ? » Seulement s'il reste vraiment quelque chose à faire
  // aujourd'hui : chevaux dont le joueur assure les soins (tournée du matin, tournée du soir à partir
  // de 16h, carotte, nettoyage du box s'il est dû) et/ou forme de driver/jockey incomplète.
  // Cadeau et modification Racing Life du nouvel an : rien avant le 01/01/2027 à 00 h 01 (Paris).
  // Ensuite, l'alerte n'est envoyée qu'aux comptes déjà inscrits avant cette heure.
  let cadeauNouvelAn = null;
  if (Date.now() >= Date.parse('2027-01-01T00:01:00+01:00')) {
    try {
      const compte = await env.DB.prepare('SELECT created_at, role FROM users WHERE id = ?').bind(u.id).first();
      if (compte && compte.role !== 'robot' && compte.created_at < '2026-12-31 23:01:00') {
        let joueur = null;
        try { joueur = await env.DB.prepare('SELECT cree FROM ec_joueurs WHERE uid = ?').bind(u.id).first(); } catch (e) {}
        cadeauNouvelAn = { balancoire: true, turfManager: !!(joueur && joueur.cree <= '2026-12-31') };
      }
    } catch (e) { cadeauNouvelAn = null; }
  }
  let rappelTM = null;
  try {
    const joueur = await env.DB.prepare('SELECT forme_vu FROM ec_joueurs WHERE uid = ?').bind(u.id).first();
    const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
    // 30/12/2026 (Bruno) : le rappel apparaît au plus une fois par jour et par joueur. Dès qu'il
    // a été montré aujourd'hui (rappel_tm_jour = aujourd'hui), on ne le renvoie plus de la journée,
    // même s'il reste des soins ou de la forme à faire ; il peut revenir demain si besoin.
    let rappelVuJour = null;
    try {
      const r = await env.DB.prepare('SELECT rappel_tm_jour FROM ec_joueurs WHERE uid = ?').bind(u.id).first();
      rappelVuJour = r && r.rappel_tm_jour;
    } catch (e) {
      try { await env.DB.prepare('ALTER TABLE ec_joueurs ADD COLUMN rappel_tm_jour TEXT').run(); } catch (e2) { /* déjà là */ }
    }
    if (joueur && rappelVuJour !== auj) {
      const h = +new Date().toLocaleString('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }).slice(0, 2) % 24;
      const matin = ['box', 'foin_m', 'ration_m', 'brossage', 'pieds'];
      const soir = ['foin_s', 'ration_s', 'attention'];
      const chevaux = (await env.DB.prepare(`SELECT c.id, c.groupe FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
        WHERE p.uid = ? AND c.etat = 'actif' AND c.carriere = 0`).bind(u.id).all()).results || [];
      let nbChevaux = 0, nbMatin = 0, nbSoir = 0, nbCarotte = 0, nbNettoyage = 0;
      for (const c of chevaux) {
        // responsable des soins : fondateur du groupe, sinon plus gros détenteur de parts
        let resp = null;
        if (c.groupe) { const g = await env.DB.prepare('SELECT uid FROM ec_groupes WHERE id = ?').bind(c.groupe).first(); if (g) resp = g.uid; }
        if (!resp) {
          const parts = (await env.DB.prepare('SELECT uid, nb FROM ec_parts WHERE cheval = ?').bind(c.id).all()).results || [];
          resp = parts.slice().sort((a, b) => b.nb - a.nb || a.uid - b.uid)[0]?.uid || null;
        }
        if (resp !== u.id) continue;
        const faites = new Set(((await env.DB.prepare('SELECT tache FROM ec_soins WHERE cheval = ? AND jour = ?').bind(c.id, auj).all()).results || []).map((r) => r.tache));
        const matinAFaire = matin.some((t) => !faites.has(t));
        const soirAFaire = h >= 16 && soir.some((t) => !faites.has(t));
        const carotteAFaire = !faites.has('carotte');
        const derNet = await env.DB.prepare("SELECT jour FROM ec_soins WHERE cheval = ? AND tache = 'nettoyage' ORDER BY jour DESC LIMIT 1").bind(c.id).first();
        const nettoyageAFaire = !derNet || (Date.parse(auj + 'T12:00:00Z') - Date.parse(derNet.jour + 'T12:00:00Z')) / 86400000 >= 7;
        if (matinAFaire) nbMatin++;
        if (soirAFaire) nbSoir++;
        if (carotteAFaire) nbCarotte++;
        if (nettoyageAFaire) nbNettoyage++;
        if (matinAFaire || soirAFaire || carotteAFaire || nettoyageAFaire) nbChevaux++;
      }
      let formeAFaire = false, formeNb = 0;
      if (joueur.forme_vu) {
        try {
          formeNb = ((await env.DB.prepare('SELECT COUNT(*) n FROM ec_forme_monte WHERE uid = ? AND jour = ?').bind(u.id, auj).first()) || {}).n || 0;
          formeAFaire = formeNb < 3;
        } catch (e) { formeAFaire = false; }
      }
      if (nbChevaux || formeAFaire) rappelTM = { chevaux: nbChevaux, matin: nbMatin, soir: nbSoir, carotte: nbCarotte, nettoyage: nbNettoyage, forme: formeAFaire, formeNb };
    }
  } catch (e) { rappelTM = null; }
  return json({ connecte: true, ...u, demandesMdp, analyses, acteursDemandes: acteurs.demandes, acteursMajs: acteurs.majs, annoncesAttente: annonces, statut, banc, formeAlerte, rappelTM, cadeauNouvelAn });
}
