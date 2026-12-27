import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initActeurs, TYPES, nettoyer, photosDe, membreParNom, fichesDoublons, fichesProches, annuaireListe, journeesPropres } from '../../_acteurs.js';

// Coulisses des Courses : demandes d'accès et fiches (administrateur seul)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  const dem = await env.DB.prepare(`SELECT d.id, d.quand, d.type, d.nom, d.verif, d.message, d.hippo, d.user_id, d.fiche_id,
      d.demandeur_pseudo, d.demandeur_email, d.origine, us.pseudo, us.email, us.created_at AS compte_cree
    FROM acteurs_demandes d LEFT JOIN users us ON us.id = d.user_id WHERE d.statut = 'attente' ORDER BY d.id`).all();
  // Qui demande, et est-ce une nouvelle fiche, une reprise ou un doublon possible ?
  const demandes = [];
  for (const d of dem.results || []) {
    const existantes = d.type === 'proprietaire' ? [] : await fichesProches(env.DB, d.type, d.nom, d.fiche_id || 0);
    demandes.push({ ...d,
      demandeur: d.demandeur_pseudo || d.pseudo || null,
      demandeurEmail: d.demandeur_email || d.email || null,
      existantes,
      nature: d.type === 'proprietaire' ? 'validation-proprietaire'
        : existantes.length ? 'fiche-existante'
        : d.fiche_id ? 'page-creee-a-verifier' : 'nouvelle-fiche' });
  }
  // Demandes déjà traitées : Bruno peut retrouver qui avait demandé, même après coup
  const tra = await env.DB.prepare(`SELECT d.id, d.quand, d.traite, d.statut, d.type, d.nom, d.fiche_id,
      d.demandeur_pseudo, d.demandeur_email, d.origine, us.pseudo, us.email
    FROM acteurs_demandes d LEFT JOIN users us ON us.id = d.user_id
    WHERE d.statut <> 'attente' ORDER BY d.id DESC LIMIT 30`).all();
  const traitees = (tra.results || []).map((d) => ({ ...d,
    demandeur: d.demandeur_pseudo || d.pseudo || null,
    demandeurEmail: d.demandeur_email || d.email || null }));
  const fr = await env.DB.prepare(`SELECT f.id, f.type, f.data, f.visible, f.masque, f.maj, f.maj_vue, f.user_id, us.pseudo
    FROM acteurs_fiches f LEFT JOIN users us ON us.id = f.user_id ORDER BY f.maj_vue, f.maj DESC, f.id`).all();
  const fiches = [];
  for (const f of fr.results || []) fiches.push({ id: f.id, type: f.type, visible: !!f.visible, masque: !!f.masque, maj: f.maj, nouveau: !f.maj_vue, pseudo: f.pseudo, user_id: f.user_id, ...JSON.parse(f.data), photos: await photosDe(env.DB, f.id) });
  // fiches tenues par N-TURF (data/acteurs.json) pas encore confiées à leur pro
  let statiques = [];
  try {
    const d = await (await env.ASSETS.fetch(new URL('/data/acteurs.json', request.url))).json();
    const repris = new Set(fiches.map((f) => f.source).filter(Boolean));
    statiques = (d.fiches || []).filter((f) => !repris.has(f.id)).map((f) => ({ id: f.id, nom: f.nom, type: f.type, pseudoPro: f.pseudoPro || '' }));
  } catch (e) { /* pas de fichier */ }
  let photosCheval = [];
  try {
    const r = await env.DB.prepare(`SELECT p.id, p.cheval, p.cheval_fam, p.fiche_id, f.data FROM acteurs_photos p
      JOIN acteurs_fiches f ON f.id = p.fiche_id WHERE p.cheval IS NOT NULL AND p.ordre >= 900 ORDER BY p.id`).all();
    photosCheval = (r.results || []).map((p) => { let nom = ''; try { nom = JSON.parse(p.data).nom || ''; } catch (e) { /* */ }
      return { id: p.id, cheval: p.cheval, fam: p.cheval_fam, ficheId: p.fiche_id, photographe: nom }; });
  } catch (e) { /* colonnes pas encore là */ }
  let photosMembres = [];
  try {
    const r = await env.DB.prepare("SELECT id, auteur, cheval, cheval_fam, texte FROM photos_chevaux_membres WHERE statut = 'attente' ORDER BY id").all();
    photosMembres = r.results || [];
  } catch (e) { /* table pas encore là */ }
  return json({ demandes, traitees, fiches, statiques, photosCheval, photosMembres });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  const id = parseInt(b.id, 10);

  // « Nous nous en chargeons » : N-TURF crée la fiche lui-même, à partir de ce que le pro a envoyé (fichier Excel, photos…)
  if (b.action === 'creer') {
    if (!TYPES[b.type]) return json({ erreur: 'Choisis le type de fiche.' }, 400);
    const nom = String(b.nom || '').trim().slice(0, 120);
    if (nom.length < 2) return json({ erreur: 'Indique le nom de la fiche.' }, 400);
    // Anti-doublon : même nom + même type déjà en base -> avertissement, Bruno peut forcer en connaissance de cause
    if (!b.force) { const dbl = await fichesDoublons(env.DB, b.type, nom);
      if (dbl.length) return json({ erreur: 'Une fiche « ' + nom + ' » (' + (TYPES[b.type] || b.type) + ') existe déjà : n° ' + dbl.map((x) => x.id).join(', n° ') + '. Voir « Fiches en double » plus bas, ou confirmer pour créer quand même.', doublons: dbl.map((x) => x.id) }, 409); }
    const hippo = b.type === 'hippodrome' ? String(b.hippo || '').replace(/[^a-z0-9-]/g, '').slice(0, 40) : '';
    if (b.type === 'hippodrome' && !hippo) return json({ erreur: 'Choisis l\'hippodrome.' }, 400);
    const kick = { eleveur: 'Éleveur', entraineur: 'Entraîneur', ecurie: 'Écurie de propriétaires', hippodrome: 'Société des courses', ecole: 'École / centre de formation', metier: 'Métier du cheval' }[b.type];
    const d = nettoyer({ nom, sousTitre: kick, hippo }); d.par = 'nturf';
    const r = await env.DB.prepare('INSERT INTO acteurs_fiches (user_id, type, data, visible, maj_vue) VALUES (NULL, ?, ?, 0, 1)').bind(b.type, JSON.stringify(d)).run();
    return json({ ok: true, id: r.meta && r.meta.last_row_id });
  }

  // Espace pro (14/12/2026) : lien d'invitation personnel — pour une page déjà préparée (fiche) ou pour un pro à venir (type + nom)
  if (b.action === 'inviter') {
    const jeton = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(36).padStart(2, '0')).join('').slice(0, 24);
    const fid = parseInt(b.fiche, 10) || null;
    if (fid) { const f = await env.DB.prepare('SELECT id, user_id FROM acteurs_fiches WHERE id = ?').bind(fid).first(); if (!f) return json({ erreur: 'Fiche introuvable.' }, 404); if (f.user_id) return json({ erreur: 'Cette page a déjà son pro.' }, 400); }
    else if (!['eleveur', 'entraineur', 'jockey', 'ecurie'].includes(b.type) || String(b.nom || '').trim().length < 2) return json({ erreur: 'Choisis le métier et écris le nom du pro.' }, 400);
    if (!fid && !b.force) { const dbl = await fichesDoublons(env.DB, b.type, b.nom);
      if (dbl.length) return json({ erreur: 'Une fiche « ' + String(b.nom).trim() + ' » existe déjà : n° ' + dbl.map((x) => x.id).join(', n° ') + '. Invite plutôt depuis sa fiche (« Lien d\'invitation » plus bas), ou confirme pour inviter quand même.', doublons: dbl.map((x) => x.id) }, 409); }
    await env.DB.prepare('INSERT INTO acteurs_invitations (jeton, fiche_id, type, nom) VALUES (?, ?, ?, ?)').bind(jeton, fid, fid ? null : b.type, fid ? null : String(b.nom).trim().slice(0, 120)).run();
    return json({ ok: true, lien: new URL('/espace-pro.html?inv=' + jeton, request.url).href });
  }

  if (b.action === 'accepter' || b.action === 'refuser') {
    const d = await env.DB.prepare("SELECT * FROM acteurs_demandes WHERE id = ? AND statut = 'attente'").bind(id).first();
    if (!d) return json({ erreur: 'Demande introuvable ou déjà traitée.' }, 404);
    if (d.fiche_id) {
      // Espace pro (14/12/2026) : la page existe déjà ; accepter = la publier, refuser = la laisser cachée
      const f = await env.DB.prepare('SELECT id, data FROM acteurs_fiches WHERE id = ?').bind(d.fiche_id).first();
      if (f && b.action === 'accepter') { const x = JSON.parse(f.data); delete x.attenteVerif; await env.DB.prepare('UPDATE acteurs_fiches SET data = ?, masque = 0 WHERE id = ?').bind(JSON.stringify(x), f.id).run(); }
    } else if (b.action === 'accepter' && d.type !== 'proprietaire') {
      // Demande « proprietaire » (salon privé) : accepter autorise l'ouverture d'un salon, aucune fiche publiée
      const deja = await env.DB.prepare('SELECT id FROM acteurs_fiches WHERE user_id = ?').bind(d.user_id).first();
      if (!deja) {
        const kick = { eleveur: 'Éleveur', entraineur: 'Entraîneur', ecurie: 'Écurie de propriétaires', hippodrome: 'Société des courses', ecole: 'École / centre de formation', metier: 'Métier du cheval' }[d.type] || '';
        await env.DB.prepare('INSERT INTO acteurs_fiches (user_id, type, data, visible, maj_vue) VALUES (?, ?, ?, 0, 1)')
          .bind(d.user_id, TYPES[d.type] ? d.type : 'eleveur', JSON.stringify(nettoyer({ nom: d.nom, sousTitre: kick, hippo: d.hippo || '' }))).run();
      }
    }
    await env.DB.prepare("UPDATE acteurs_demandes SET statut = ?, traite = datetime('now') WHERE id = ?").bind(b.action === 'accepter' ? 'acceptee' : 'refusee', id).run();
    return json({ ok: true });
  }
  // Confier au pro une fiche tenue par N-TURF : elle passe dans la base, sur son compte, avec tout son contenu
  if (b.action === 'confierStatique') {
    let st = null;
    try { st = ((await (await env.ASSETS.fetch(new URL('/data/acteurs.json', request.url))).json()).fiches || []).find((x) => x.id === b.sid); } catch (e) { /* */ }
    if (!st) return json({ erreur: 'Fiche introuvable.' }, 404);
    const m = await membreParNom(env.DB, b.membre);
    if (!m) return json({ erreur: 'Aucun membre ne porte ce pseudo ou cet e-mail : vérifie l\'orthographe dans « Membres ».' }, 404);
    if (await env.DB.prepare('SELECT id FROM acteurs_fiches WHERE user_id = ?').bind(m.id).first()) return json({ erreur: m.pseudo + ' a déjà une fiche.' }, 400);
    const d = nettoyer(st); d.hippo = st.hippo || ''; d.source = st.id; d.photosFixes = (st.photos || []).filter((p) => typeof p === 'string');
    await env.DB.prepare('INSERT INTO acteurs_fiches (user_id, type, data, visible, maj_vue) VALUES (?, ?, ?, 1, 1)').bind(m.id, TYPES[st.type] ? st.type : 'eleveur', JSON.stringify(d)).run();
    return json({ ok: true, pseudo: m.pseudo });
  }
  // Photo de photographe : Bruno valide avant le double affichage (sa page + fiche du cheval)
  if (b.action === 'photoChevalValider' || b.action === 'photoChevalRefuser') {
    const p = await env.DB.prepare('SELECT id, fiche_id FROM acteurs_photos WHERE id = ? AND cheval IS NOT NULL AND ordre >= 900').bind(id).first();
    if (!p) return json({ erreur: 'Photo introuvable (déjà traitée ?).' }, 404);
    if (b.action === 'photoChevalValider') {
      const n = (await photosDe(env.DB, p.fiche_id)).length;
      await env.DB.prepare('UPDATE acteurs_photos SET ordre = ? WHERE id = ?').bind(n + 1, id).run();
    } else await env.DB.prepare('DELETE FROM acteurs_photos WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  // Photo d'un passionné : Bruno valide avant publication sur la fiche du cheval
  if (b.action === 'photoMembreValider' || b.action === 'photoMembreRefuser') {
    const p = await env.DB.prepare("SELECT id FROM photos_chevaux_membres WHERE id = ? AND statut = 'attente'").bind(id).first();
    if (!p) return json({ erreur: 'Photo introuvable (déjà traitée ?).' }, 404);
    if (b.action === 'photoMembreValider') await env.DB.prepare("UPDATE photos_chevaux_membres SET statut = 'validee' WHERE id = ?").bind(id).run();
    else await env.DB.prepare('DELETE FROM photos_chevaux_membres WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  const f = await env.DB.prepare('SELECT id FROM acteurs_fiches WHERE id = ?').bind(id).first();
  if (!f) return json({ erreur: 'Fiche introuvable.' }, 404);
  // « Remettre propre en attendant les photos » : fiche en ligne, mention sobre, aucun texte inventé
  if (b.action === 'preparer') {
    const f2 = await env.DB.prepare('SELECT data FROM acteurs_fiches WHERE id = ?').bind(id).first();
    const x = JSON.parse(f2.data); x.enPreparation = 1; x.annuaire = annuaireListe(x.annuaire);
    await env.DB.prepare('UPDATE acteurs_fiches SET data = ?, visible = 1, masque = 0, maj = datetime(\'now\') WHERE id = ?').bind(JSON.stringify(x), id).run();
    return json({ ok: true });
  }
  // Garder cette fiche, mettre l'autre en pause : on complète les cases vides avec l'autre fiche, photos déplacées
  if (b.action === 'garder') {
    const autreId = parseInt(b.autre, 10);
    if (!autreId || autreId === id) return json({ erreur: 'Choisis l\'autre fiche du doublon.' }, 400);
    const g = await env.DB.prepare('SELECT * FROM acteurs_fiches WHERE id = ?').bind(id).first();
    const a = await env.DB.prepare('SELECT * FROM acteurs_fiches WHERE id = ?').bind(autreId).first();
    if (!a) return json({ erreur: 'Autre fiche introuvable.' }, 404);
    const dg = JSON.parse(g.data), da = JSON.parse(a.data);
    for (const k of ['sousTitre', 'lieu', 'presentation', 'mot', 'vedette', 'vedetteTexte', 'chevaux', 'annonces', 'contact', 'tableau']) if (!dg[k] && da[k]) dg[k] = da[k];
    dg.annuaire = annuaireListe([...annuaireListe(dg.annuaire), ...annuaireListe(da.annuaire)]);
    const userId = g.user_id || a.user_id || null;
    await env.DB.batch([
      env.DB.prepare('UPDATE acteurs_fiches SET data = ?, user_id = ?, visible = 1, masque = 0, maj = datetime(\'now\') WHERE id = ?').bind(JSON.stringify(dg), userId, id),
      env.DB.prepare('UPDATE acteurs_photos SET fiche_id = ? WHERE fiche_id = ?').bind(id, autreId),
      env.DB.prepare('UPDATE acteurs_fiches SET masque = 1, user_id = NULL WHERE id = ?').bind(autreId),
    ]);
    return json({ ok: true });
  }
  // Journée annoncée par un dirigeant d'hippodrome : Bruno valide avant publication
  if (b.action === 'journeeValider' || b.action === 'journeeRefuser') {
    const f = await env.DB.prepare('SELECT * FROM acteurs_fiches WHERE id = ?').bind(id).first();
    if (!f) return json({ erreur: 'Fiche introuvable.' }, 404);
    const d = JSON.parse(f.data);
    d.journees = journeesPropres(d.journees); d.journeeAttente = journeesPropres(d.journeeAttente);
    const j = d.journeeAttente[parseInt(b.index, 10)];
    if (!j) return json({ erreur: 'Journée introuvable (déjà traitée ?).' }, 404);
    d.journeeAttente.splice(parseInt(b.index, 10), 1);
    if (b.action === 'journeeValider') {
      d.journees = journeesPropres([...d.journees, j]);
      if (j.photo) await env.DB.prepare('UPDATE acteurs_photos SET ordre = 850 WHERE id = ? AND fiche_id = ?').bind(j.photo, id).run();
    } else if (j.photo) await env.DB.prepare('DELETE FROM acteurs_photos WHERE id = ? AND fiche_id = ? AND ordre >= 900').bind(j.photo, id).run();
    await env.DB.prepare('UPDATE acteurs_fiches SET data = ? WHERE id = ?').bind(JSON.stringify(d), id).run();
    return json({ ok: true });
  }
  if (b.action === 'vu') { await env.DB.prepare('UPDATE acteurs_fiches SET maj_vue = 1 WHERE id = ?').bind(id).run(); return json({ ok: true }); }
  if (b.action === 'masquer') { await env.DB.prepare('UPDATE acteurs_fiches SET masque = ? WHERE id = ?').bind(b.masque ? 1 : 0, id).run(); return json({ ok: true }); }
  // Confier la fiche à un membre (pseudo ou e-mail) : il pourra la modifier lui-même ; « retirer » la rend à N-TURF
  if (b.action === 'confier') {
    const m = await membreParNom(env.DB, b.membre);
    if (!m) return json({ erreur: 'Aucun membre ne porte ce pseudo ou cet e-mail.' }, 404);
    const deja = await env.DB.prepare('SELECT id FROM acteurs_fiches WHERE user_id = ? AND id <> ?').bind(m.id, id).first();
    if (deja) return json({ erreur: m.pseudo + ' a déjà une fiche.' }, 400);
    await env.DB.prepare('UPDATE acteurs_fiches SET user_id = ? WHERE id = ?').bind(m.id, id).run();
    return json({ ok: true, pseudo: m.pseudo });
  }
  if (b.action === 'retirer') { await env.DB.prepare('UPDATE acteurs_fiches SET user_id = NULL WHERE id = ?').bind(id).run(); return json({ ok: true }); }
  if (b.action === 'supprimer') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM acteurs_photos WHERE fiche_id = ?').bind(id),
      env.DB.prepare('DELETE FROM acteurs_fiches WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
