// Salon privé « famille » (25/12/2026) — voir functions/_salon.js pour les règles.
// GET  ?cheval=NOM : les étapes publiques du fil de vie de ce cheval (sans connexion, rien d'autre)
// GET              : mes salons, mes invitations, mon éligibilité à en ouvrir un
// GET  ?id=N       : un salon (membres actifs seulement) — membres, journal, fils privés, étapes
// POST {action:…}  : demanderValidation, creer, inviter, accepter, refuser, retirer, quitter, journal, prive,
//                    etape, etapeVisibilite, etapeSuppr
// Chaque action vérifie côté serveur l'appartenance active ; un non-membre reçoit 403 sans aucun contenu.
// L'administrateur n'a aucun passe-droit : il ne voit un salon que s'il en est membre comme les autres.
import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initActeurs, ficheDe, membreParNom } from '../../_acteurs.js';
import { initSalon, ROLES_SALON, TYPES_PRO, chevalCle, appartenance, membreActif } from '../../_salon.js';

const roleNom = (r) => ROLES_SALON[r] || r || '';
const textePropre = (s, max) => String(s || '').trim().slice(0, max);

// Fiche d'acteur validée de type entraîneur / écurie / éleveur : éligible à ouvrir un salon « pro »
async function fichePro(db, userId) {
  const f = await ficheDe(db, userId);
  return f && TYPES_PRO.includes(f.type) && !f.masque ? f : null;
}

// Garde-fou : un propriétaire n'ouvre un salon qu'après validation par l'administrateur
// (demande acteurs_demandes type='proprietaire', sans fiche). État = dernière demande.
async function validationProprietaire(db, userId) {
  const d = await db.prepare(`SELECT statut FROM acteurs_demandes
    WHERE user_id = ? AND type = 'proprietaire' AND fiche_id IS NULL ORDER BY id DESC LIMIT 1`).bind(userId).first();
  if (!d) return 'aucune';
  return d.statut === 'acceptee' ? 'validee' : d.statut === 'refusee' ? 'refusee' : 'attente';
}

// Rôle signé publiquement sur le fil de vie : le rôle validé, jamais celui attribué à l'invitation
async function roleValide(db, userId) {
  const f = await fichePro(db, userId);
  if (f) return f.type;
  return (await validationProprietaire(db, userId)) === 'validee' ? 'proprietaire' : 'membre';
}

const sortieEtape = (e) => ({ id: e.id, cheval: e.cheval_nom, texte: e.texte || '', photo: e.photo_id || null,
  public: !!e.public, cree: e.cree, auteur: e.pseudo || '', auteurId: e.auteur, role: roleNom(e.auteur_role),
  salon: e.salon_id, mien: !!e.mien });

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await initActeurs(db); await initSalon(db);
  const q = new URL(request.url).searchParams;

  // Public : le fil de vie d'un cheval, étapes publiques seulement (fiche du cheval)
  if (q.get('cheval')) {
    const cle = chevalCle(q.get('cheval'));
    if (!cle) return json({ etapes: [] });
    const L = (await db.prepare(`SELECT e.*, u.pseudo FROM cheval_etapes e LEFT JOIN users u ON u.id = e.auteur
      WHERE e.cheval_cle = ? AND e.public = 1 ORDER BY e.id LIMIT 100`).bind(cle).all()).results || [];
    return json({ etapes: L.map(sortieEtape) });
  }

  const u = await currentUser(db, request);
  if (!u) return json({ connecte: false });

  const id = Number(q.get('id') || 0);
  if (id) {
    const m = await membreActif(db, id, u.id);
    if (!m) return json({ erreur: 'Ce salon est réservé à sa famille.' }, 403);
    const s = await db.prepare('SELECT id, nom, cree_par FROM salon WHERE id = ?').bind(id).first();
    if (!s) return json({ erreur: 'Ce salon est réservé à sa famille.' }, 403);
    const createur = s.cree_par === u.id;
    // Membres actifs pour tous ; invitations en cours visibles par le créateur seulement
    const M = (await db.prepare(`SELECT m.user_id, m.role, m.statut, u.pseudo FROM salon_membres m
      JOIN users u ON u.id = m.user_id WHERE m.salon_id = ? AND (m.statut = 'actif' OR ? = 1)
      ORDER BY m.statut DESC, m.ajoute`).bind(id, createur ? 1 : 0).all()).results || [];
    const J = (await db.prepare(`SELECT j.id, j.texte, j.cree, j.de, u.pseudo FROM salon_journal j
      LEFT JOIN users u ON u.id = j.de WHERE j.salon_id = ? ORDER BY j.id DESC LIMIT 200`).bind(id).all()).results || [];
    // Mes fils privés dans ce salon : uniquement ceux où je suis l'un des deux
    const P = (await db.prepare(`SELECT p.id, p.de, p.a, p.texte, p.cree FROM salon_prive p
      WHERE p.salon_id = ? AND (p.de = ? OR p.a = ?) ORDER BY p.id DESC LIMIT 300`).bind(id, u.id, u.id).all()).results || [];
    // Étapes du salon + étapes publiques des mêmes chevaux venues d'autres salons (continuité du fil de vie)
    const E = (await db.prepare(`SELECT e.*, u.pseudo, (e.auteur = ?) AS mien FROM cheval_etapes e
      LEFT JOIN users u ON u.id = e.auteur
      WHERE e.salon_id = ? OR (e.public = 1 AND e.cheval_cle IN (SELECT cheval_cle FROM cheval_etapes WHERE salon_id = ?))
      ORDER BY e.id LIMIT 200`).bind(u.id, id, id).all()).results || [];
    return json({ salon: { id: s.id, nom: s.nom, createur, moi: u.id, monRole: roleNom(m.role) },
      membres: M.map((x) => ({ id: x.user_id, pseudo: x.pseudo, role: roleNom(x.role), statut: x.statut, createur: x.user_id === s.cree_par })),
      journal: J.reverse().map((x) => ({ id: x.id, texte: x.texte, cree: x.cree, auteur: x.pseudo || '', moi: x.de === u.id })),
      prives: P.reverse().map((x) => ({ id: x.id, texte: x.texte, cree: x.cree, moi: x.de === u.id, avec: x.de === u.id ? x.a : x.de })),
      etapes: E.map(sortieEtape), roles: ROLES_SALON });
  }

  const salons = (await db.prepare(`SELECT s.id, s.nom, s.cree_par, m.role,
      (SELECT COUNT(*) FROM salon_membres x WHERE x.salon_id = s.id AND x.statut = 'actif') AS membres
    FROM salon_membres m JOIN salon s ON s.id = m.salon_id
    WHERE m.user_id = ? AND m.statut = 'actif' ORDER BY s.nom`).bind(u.id).all()).results || [];
  const invitations = (await db.prepare(`SELECT s.id, s.nom, m.role, u.pseudo AS par FROM salon_membres m
      JOIN salon s ON s.id = m.salon_id LEFT JOIN users u ON u.id = m.invite_par
    WHERE m.user_id = ? AND m.statut = 'invite' ORDER BY m.ajoute`).bind(u.id).all()).results || [];
  const f = await fichePro(db, u.id);
  const vp = await validationProprietaire(db, u.id);
  return json({ connecte: true, moi: u.id,
    salons: salons.map((s) => ({ id: s.id, nom: s.nom, role: roleNom(s.role), createur: s.cree_par === u.id, membres: s.membres })),
    invitations: invitations.map((i) => ({ id: i.id, nom: i.nom, role: roleNom(i.role), par: i.par || '' })),
    // Tuile « Mon salon » : salon, invitation, fiche pro validée ou propriétaire validé
    // (le turfiste ordinaire ne la voit pas, et ne peut pas s'auto-déclarer propriétaire).
    eligiblePro: !!f, typePro: f ? roleNom(f.type) : null, validationProprietaire: vp, roles: ROLES_SALON });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await initActeurs(db); await initSalon(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connecte-toi d\'abord à ton compte.' }, 401);
  let b; try { b = await request.json(); } catch { return json({ erreur: 'Demande illisible.' }, 400); }
  const id = Number(b.salon || 0);

  // Demander la validation « propriétaire » à l'administrateur (garde-fou : pas d'auto-déclaration)
  if (b.action === 'demanderValidation') {
    const vp = await validationProprietaire(db, u.id);
    if (vp === 'validee') return json({ erreur: 'Tu es déjà propriétaire validé : tu peux ouvrir ton salon.' }, 400);
    if (vp === 'attente') return json({ erreur: 'Ta demande est déjà en attente de validation par N-TURF.' }, 400);
    const nom = textePropre(b.nom, 120);
    if (nom.length < 2) return json({ erreur: 'Indique ton nom (ou celui de ton écurie de propriétaires).' }, 400);
    const verif = textePropre(b.verif || b.message, 1000);
    if (verif.length < 10) return json({ erreur: 'Dis-nous en quelques mots comment te reconnaître : tes chevaux, ton entraîneur…' }, 400);
    const moi = await db.prepare('SELECT email FROM users WHERE id = ?').bind(u.id).first();
    await db.prepare("INSERT INTO acteurs_demandes (user_id, type, nom, verif, fiche_id, demandeur_pseudo, demandeur_email, origine) VALUES (?, 'proprietaire', ?, ?, NULL, ?, ?, 'salon')")
      .bind(u.id, nom, verif, u.pseudo, (moi && moi.email) || null).run();
    return json({ ok: true, validationProprietaire: 'attente' });
  }

  if (b.action === 'creer') {
    const nom = textePropre(b.nom, 80);
    if (nom.length < 2) return json({ erreur: 'Donne un nom à ton salon (le nom de ton écurie, par exemple).' }, 400);
    // Rôle du créateur : fiche pro validée, ou propriétaire validé par l'administrateur. Aucune auto-déclaration.
    const f = await fichePro(db, u.id);
    const vp = await validationProprietaire(db, u.id);
    let role = null;
    if (f && (!b.role || b.role === f.type)) role = f.type;
    else if ((!b.role || b.role === 'proprietaire') && vp === 'validee') role = 'proprietaire';
    if (!role) return json({ erreur: vp === 'attente'
      ? 'Ta demande de validation propriétaire est en attente : N-TURF doit l\'accepter avant que tu puisses ouvrir ton salon.'
      : 'Pour ouvrir un salon, il faut être validé par N-TURF : fiche d\'entraîneur, d\'écurie ou d\'éleveur acceptée, ou validation propriétaire acceptée. Demande-la ci-dessous.' }, 403);
    const n = await db.prepare('SELECT COUNT(*) AS n FROM salon WHERE cree_par = ?').bind(u.id).first();
    if (n && n.n >= 10) return json({ erreur: 'Tu as déjà 10 salons : c\'est le maximum.' }, 400);
    const r = await db.prepare('INSERT INTO salon (nom, cree_par) VALUES (?, ?)').bind(nom, u.id).run();
    const sid = r.meta.last_row_id;
    await db.prepare("INSERT INTO salon_membres (salon_id, user_id, role, statut, invite_par) VALUES (?, ?, ?, 'actif', ?)")
      .bind(sid, u.id, role, u.id).run();
    return json({ ok: true, id: sid });
  }

  // Accepter / refuser une invitation : la ligne 'invite' est la seule porte d'entrée
  if (b.action === 'accepter' || b.action === 'refuser') {
    const m = await appartenance(db, id, u.id);
    if (!m || m.statut !== 'invite') return json({ erreur: 'Invitation introuvable.' }, 404);
    if (b.action === 'accepter') await db.prepare("UPDATE salon_membres SET statut = 'actif' WHERE salon_id = ? AND user_id = ?").bind(id, u.id).run();
    else await db.prepare('DELETE FROM salon_membres WHERE salon_id = ? AND user_id = ?').bind(id, u.id).run();
    return json({ ok: true, id });
  }

  // Tout le reste exige d'être membre actif du salon
  const m = await membreActif(db, id, u.id);
  if (!m) return json({ erreur: 'Ce salon est réservé à sa famille.' }, 403);
  const s = await db.prepare('SELECT id, nom, cree_par FROM salon WHERE id = ?').bind(id).first();
  if (!s) return json({ erreur: 'Ce salon est réservé à sa famille.' }, 403);
  const createur = s.cree_par === u.id;

  if (b.action === 'inviter') {
    if (!createur) return json({ erreur: 'Seul celui qui a ouvert le salon invite.' }, 403);
    const role = ROLES_SALON[b.role] ? b.role : 'proprietaire';
    const invite = await membreParNom(db, b.qui);
    if (!invite) return json({ erreur: 'Membre introuvable : vérifie son pseudo N-TURF ou son adresse e-mail.' }, 404);
    if (invite.id === u.id) return json({ erreur: 'Tu es déjà dans ton salon.' }, 400);
    const cible = await db.prepare('SELECT banni, role FROM users WHERE id = ?').bind(invite.id).first();
    if (!cible || cible.banni || cible.role === 'robot') return json({ erreur: 'Membre introuvable : vérifie son pseudo N-TURF ou son adresse e-mail.' }, 404);
    const deja = await appartenance(db, id, invite.id);
    if (deja) return json({ erreur: deja.statut === 'actif' ? invite.pseudo + ' est déjà dans le salon.' : 'Invitation déjà envoyée à ' + invite.pseudo + ', en attente de sa réponse.' }, 400);
    await db.prepare("INSERT INTO salon_membres (salon_id, user_id, role, statut, invite_par) VALUES (?, ?, ?, 'invite', ?)")
      .bind(id, invite.id, role, u.id).run();
    return json({ ok: true, pseudo: invite.pseudo });
  }

  if (b.action === 'retirer') {
    if (!createur) return json({ erreur: 'Seul celui qui a ouvert le salon retire un membre.' }, 403);
    const qui = Number(b.user || 0);
    if (qui === s.cree_par) return json({ erreur: 'Le créateur du salon ne peut pas être retiré.' }, 400);
    await db.prepare('DELETE FROM salon_membres WHERE salon_id = ? AND user_id = ?').bind(id, qui).run();
    return json({ ok: true });
  }

  if (b.action === 'quitter') {
    if (createur) return json({ erreur: 'Tu as ouvert ce salon : tu ne peux pas le quitter. Retire les membres si tu veux le fermer.' }, 400);
    await db.prepare('DELETE FROM salon_membres WHERE salon_id = ? AND user_id = ?').bind(id, u.id).run();
    return json({ ok: true });
  }

  if (b.action === 'journal') {
    const texte = textePropre(b.texte, 2000);
    if (!texte) return json({ erreur: 'Message vide.' }, 400);
    await db.prepare('INSERT INTO salon_journal (salon_id, de, texte) VALUES (?, ?, ?)').bind(id, u.id, texte).run();
    return json({ ok: true });
  }

  if (b.action === 'prive') {
    const texte = textePropre(b.texte, 2000);
    if (!texte) return json({ erreur: 'Message vide.' }, 400);
    const a = Number(b.a || 0);
    if (a === u.id) return json({ erreur: 'Choisis un autre membre du salon.' }, 400);
    const dest = await membreActif(db, id, a);
    if (!dest) return json({ erreur: 'Cette personne n\'est pas membre actif du salon.' }, 403);
    await db.prepare('INSERT INTO salon_prive (salon_id, de, a, texte) VALUES (?, ?, ?, ?)').bind(id, u.id, a, texte).run();
    return json({ ok: true });
  }

  if (b.action === 'etape') {
    const chevalNom = textePropre(b.cheval, 60), cle = chevalCle(chevalNom);
    if (cle.length < 2) return json({ erreur: 'Indique le nom du cheval.' }, 400);
    const texte = textePropre(b.texte, 1000);
    let photoId = null;
    if (b.photo) {
      if (typeof b.photo !== 'string' || !b.photo.startsWith('data:image/jpeg;base64,')) return json({ erreur: 'Image invalide.' }, 400);
      if (b.photo.length > 950000) return json({ erreur: 'Image trop lourde.' }, 400);
      const r = await db.prepare('INSERT INTO salon_photos (data) VALUES (?)').bind(b.photo).run();
      photoId = r.meta.last_row_id;
    }
    if (!texte && !photoId) return json({ erreur: 'Écris un mot ou ajoute une photo.' }, 400);
    // Privée par défaut : publique seulement si le publieur le choisit explicitement
    const r = await db.prepare(`INSERT INTO cheval_etapes (cheval_cle, cheval_nom, salon_id, auteur, auteur_role, texte, photo_id, public)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(cle, chevalNom, id, u.id, await roleValide(db, u.id), texte, photoId, b.public ? 1 : 0).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }

  if (b.action === 'etapeVisibilite' || b.action === 'etapeSuppr') {
    const e = await db.prepare('SELECT id, auteur, photo_id FROM cheval_etapes WHERE id = ? AND salon_id = ?')
      .bind(Number(b.etape || 0), id).first();
    if (!e) return json({ erreur: 'Étape introuvable.' }, 404);
    if (e.auteur !== u.id) return json({ erreur: 'Seul l\'auteur peut modifier ou supprimer son étape.' }, 403);
    if (b.action === 'etapeVisibilite') {
      await db.prepare('UPDATE cheval_etapes SET public = ? WHERE id = ?').bind(b.public ? 1 : 0, e.id).run();
    } else {
      const ops = [db.prepare('DELETE FROM cheval_etapes WHERE id = ?').bind(e.id)];
      if (e.photo_id) ops.push(db.prepare('DELETE FROM salon_photos WHERE id = ?').bind(e.photo_id));
      await db.batch(ops);
    }
    return json({ ok: true });
  }

  return json({ erreur: 'Action inconnue.' }, 400);
}
