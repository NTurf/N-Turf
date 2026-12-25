import { json, initDb, hashPassword, createSession, currentUser, noDb } from '../../_auth.js';
import { initActeurs, TYPES, nettoyer, ficheDe, METIERS, PAYS_PRO, annuaireListe, fichesDoublons } from '../../_acteurs.js';

// Espace pro (14/12/2026) : l'entrée des professionnels, sans passer par les pronostics ni le jeu.
// - Arrivé tout seul : il crée son accès (e-mail + mot de passe), sa page est créée tout de suite ; il la remplit,
//   elle paraît après vérification par N-TURF (masque = 1 et data.attenteVerif tant que ce n'est pas vérifié).
// - Invité par N-TURF (lien personnel ?inv=…) : sa page est à lui tout de suite et paraît sans attendre.
const KICK = { eleveur: 'Éleveur', entraineur: 'Entraîneur', jockey: 'Jockey / driver', ecurie: 'Écurie de propriétaires', ecole: 'École / centre de formation', metier: 'Métier du cheval' };
const simple = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');

async function invitation(db, jeton) {
  if (!/^[a-z0-9]{16,40}$/.test(String(jeton || ''))) return null;
  const i = await db.prepare('SELECT * FROM acteurs_invitations WHERE jeton = ? AND utilise IS NULL').bind(jeton).first();
  if (!i) return null;
  if (i.fiche_id) { const f = await db.prepare('SELECT id, type, data, user_id FROM acteurs_fiches WHERE id = ?').bind(i.fiche_id).first(); if (!f || f.user_id) return null; i.nom = JSON.parse(f.data).nom || i.nom; i.type = f.type; }
  return i;
}
// pseudo tiré du nom, rendu unique (3 à 20 caractères permis)
async function pseudoLibre(db, nom) {
  let base = simple(nom).replace(/[^A-Za-z0-9_.-]+/g, '').slice(0, 16);
  if (base.length < 3) base = 'Pro' + base;
  for (let i = 0; i < 50; i++) {
    const p = i ? base.slice(0, 16) + (i + 1) : base;
    if (!(await db.prepare('SELECT 1 FROM users WHERE pseudo_lc = ?').bind(p.toLowerCase()).first())) return p;
  }
  return 'Pro' + Date.now().toString(36).slice(-8);
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request), q = new URL(request.url).searchParams;
  const i = q.get('inv') ? await invitation(env.DB, q.get('inv')) : null;
  const f = u ? await ficheDe(env.DB, u.id) : null;
  return json({ connecte: !!u, pseudo: u ? u.pseudo : null, aUneFiche: !!f, invitation: i ? { nom: i.nom, type: i.type } : (q.get('inv') ? { invalide: true } : null) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await initActeurs(db);
  let b; try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  let u = await currentUser(db, request), cookie = null;
  const inv = b.inv ? await invitation(db, b.inv) : null;
  if (b.inv && !inv) return json({ erreur: 'Ce lien d\'invitation n\'est plus valable. Écrivez-nous : n.turf.contact@gmail.com' }, 400);
  const type = inv ? inv.type : b.type;
  // 19/12/2026 : une page pro est réservée aux personnes majeures qui représentent la structure (une fiche « école » avait été créée par un enfant de 13 ans)
  if (b.majeur !== true) return json({ erreur: 'Cochez la case « Je certifie être majeur… » : les pages pros sont réservées aux personnes majeures qui représentent la structure.' }, 400);
  if (!KICK[type]) return json({ erreur: 'Choisissez votre métier : éleveur, entraîneur, jockey / driver, écurie, école ou métier du cheval.' }, 400);
  const metier = type === 'metier' ? String(b.metier || '') : '';
  if (type === 'metier' && !METIERS[metier]) return json({ erreur: 'Choisissez votre métier : maréchal-ferrant, vétérinaire, photographe…' }, 400);
  const pays = PAYS_PRO.includes(String(b.pays || '').toUpperCase()) ? String(b.pays).toUpperCase() : 'FR';
  const nom = String((inv && inv.nom) || b.nom || '').trim().slice(0, 120);
  if (nom.length < 2) return json({ erreur: 'Indiquez votre nom, celui de votre élevage ou de votre écurie.' }, 400);
  if (u && await ficheDe(db, u.id)) return json({ erreur: 'Vous avez déjà votre page : ouvrez « Ma page ».', deja: true }, 400);
  // Anti-doublon (25/12/2026) : une fiche au même nom et même métier existe déjà (ex. préparée par N-TURF) :
  // on ne crée pas une deuxième page, on renvoie vers N-TURF pour reprendre la fiche existante.
  if (!(inv && inv.fiche_id)) {
    const dbl = await fichesDoublons(db, type, nom);
    if (dbl.length) return json({ erreur: 'Une fiche « ' + nom + ' » existe déjà sur N-TURF. Pour éviter les doublons, écrivez-nous : n.turf.contact@gmail.com — nous vous enverrons le lien pour reprendre votre fiche.', doublon: true }, 409);
  }

  // l'accès : un e-mail et un mot de passe (si pas déjà connecté)
  if (!u) {
    const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return json({ erreur: 'L\'adresse e-mail n\'est pas valide.' }, 400);
    if (password.length < 8 || password.length > 200) return json({ erreur: 'Le mot de passe doit faire au moins 8 caractères.' }, 400);
    if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return json({ erreur: 'Un compte existe déjà avec cette adresse : connectez-vous, puis revenez sur cette page.', connexion: true }, 409);
    const pseudo = await pseudoLibre(db, nom), { hash, salt } = await hashPassword(password);
    const r = await db.prepare("INSERT INTO users (pseudo, pseudo_lc, email, pass_hash, pass_salt, role) VALUES (?, ?, ?, ?, ?, 'membre')").bind(pseudo, pseudo.toLowerCase(), email, hash, salt).run();
    u = { id: r.meta.last_row_id, pseudo };
    cookie = await createSession(db, u.id);
  }

  let ficheId;
  if (inv && inv.fiche_id) {
    // la page préparée par N-TURF devient la sienne, publiée comme avant
    await db.prepare('UPDATE acteurs_fiches SET user_id = ?, maj_vue = 0 WHERE id = ? AND user_id IS NULL').bind(u.id, inv.fiche_id).run();
    ficheId = inv.fiche_id;
  } else {
    const d = nettoyer({ nom, sousTitre: metier ? METIERS[metier] : KICK[type] });
    d.pays = pays; if (metier) d.metier = metier;
    if (b.annuaire) d.annuaire = annuaireListe(b.annuaire);
    if (!inv) d.attenteVerif = 1;
    const r = await db.prepare('INSERT INTO acteurs_fiches (user_id, type, data, visible, masque, maj_vue) VALUES (?, ?, ?, 1, ?, 0)').bind(u.id, type, JSON.stringify(d), inv ? 0 : 1).run();
    ficheId = r.meta.last_row_id;
  }
  if (inv) await db.prepare("UPDATE acteurs_invitations SET utilise = datetime('now') WHERE jeton = ?").bind(inv.jeton).run();
  else {
    const moi = await db.prepare('SELECT pseudo, email FROM users WHERE id = ?').bind(u.id).first();
    await db.prepare('INSERT INTO acteurs_demandes (user_id, type, nom, verif, message, fiche_id, demandeur_pseudo, demandeur_email, origine) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(u.id, type, nom, String(b.verif || '').trim().slice(0, 300), 'Espace pro : page créée, à vérifier avant publication', ficheId,
        (moi && moi.pseudo) || u.pseudo || null, (moi && moi.email) || null, 'espace-pro').run();
  }
  return json({ ok: true, publie: !!inv }, 200, cookie ? { 'set-cookie': cookie } : {});
}
