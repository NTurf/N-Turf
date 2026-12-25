import { json, initDb, currentUser, noDb, hashPassword } from '../../_auth.js';
import { prepAnalyses, AUTEURS, rubriqueChoisie } from '../../_analyses.js';
import { initMdp } from '../../_mdp.js';
import { prepJeu, reglerCourse, ecrire, nomJeu, TYPES, bilanJoueur } from '../../_jeu.js';

const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;

// La Balançoire (25/12/2026) : compte, paris et mouvements d'un membre, pour l'administrateur seul.
// Sert à comprendre un gain non affiché et, au besoin, à régler la course, corriger le pari ou créditer à la main.
// Vue complète d'un joueur (Bruno, 25/12/2026) : en cliquant un pseudo, l'administrateur voit
// exactement le bilan que le joueur voit dans « 📒 Mon bilan » (même calcul bilanJoueur, mêmes
// chiffres), en lecture seule. Strictement réservé au rôle admin, vérifié dans onRequestGet/Post.
async function balancoire(db, q, per) {
  await prepJeu(db);
  const mot = String(q || '').trim();
  if (!mot) return { erreur: 'Indique un pseudo.' };
  let m = await db.prepare("SELECT id, pseudo, email FROM users WHERE pseudo_lc = ? AND role != 'robot'").bind(mot.toLowerCase()).first();
  if (!m) {
    const L = (await db.prepare("SELECT id, pseudo, email FROM users WHERE pseudo_lc LIKE ? AND role != 'robot' ORDER BY pseudo_lc LIMIT 10")
      .bind('%' + mot.toLowerCase().replace(/[%_]/g, '') + '%').all()).results || [];
    if (!L.length) return { erreur: 'Aucun membre à ce pseudo.' };
    if (L.length > 1) return { choix: L };
    m = L[0];
  }
  const c = await db.prepare('SELECT capital, banque, dette, jour FROM bj_comptes WHERE user_id = ?').bind(m.id).first();
  const paris = (await db.prepare(`SELECT p.*,
      COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type = 'gain'), 0) AS crediteGain,
      COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('ajustement', 'correction')), 0) AS crediteRegul,
      COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('gain', 'ajustement', 'correction')), 0) AS credite
    FROM bj_paris p WHERE p.user_id = ? ORDER BY p.id DESC LIMIT 30`).bind(m.id).all()).results || [];
  const mouv = (await db.prepare('SELECT id, quand, type, montant, texte, pari_id FROM bj_mouv WHERE user_id = ? ORDER BY id DESC LIMIT 20').bind(m.id).all()).results || [];
  return { membre: m, bilan: await bilanJoueur(db, m.id, per),
    compte: c ? { capital: r2(c.capital), banque: r2(c.banque), dette: r2(c.dette), jour: c.jour } : null,
    paris: paris.map((x) => { let jeu = null, detail = null, jj = null;
      try { jj = JSON.parse(x.jeu); jeu = ecrire(jj); } catch (e) { /* jeu illisible */ }
      try { detail = x.detail ? JSON.parse(x.detail) : null; } catch (e) { detail = x.detail; }
      return { id: x.id, jour: x.jour, reunion: x.reunion, course: x.course, hippo: x.hippo, type: nomJeu(jj) || x.t,
        formule: x.formule, jeu, nb: x.nb, mise: r2(x.mise), total: r2(x.total), statut: x.statut,
        gains: x.gains == null ? null : r2(x.gains), credite: r2(x.credite), crediteGain: r2(x.crediteGain), crediteRegul: r2(x.crediteRegul), detail, cree: x.cree, regle: x.regle }; }),
    mouvements: mouv.map((x) => ({ ...x, montant: r2(x.montant) })) };
}

// Gestion des membres : réservée à l'administrateur (Bruno) seul
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  const sp = new URL(request.url).searchParams;
  const qBal = sp.get('balancoire');
  if (qBal !== null) { const d = await balancoire(env.DB, qBal, sp.get('periode')); return json(d, d.erreur ? 404 : 200); }
  await prepAnalyses(env.DB);
  const r = await env.DB.prepare(`SELECT u.id, u.pseudo, u.email, u.role, u.moderateur, u.publier, u.banni, u.hippo, u.redacteur, u.equipe, u.fanny, u.created_at, u.last_login, a.auteur AS analyste FROM users u LEFT JOIN analystes a ON a.user_id = u.id WHERE u.role != 'robot' ORDER BY u.created_at DESC`).all();
  await initMdp(env.DB);
  const dem = (await env.DB.prepare('SELECT d.id, d.quand, d.login, d.contact, d.user_id, u.pseudo, u.email FROM mdp_demandes d LEFT JOIN users u ON u.id = d.user_id WHERE d.traite = 0 ORDER BY d.id').all()).results || [];
  return json({ membres: r.results || [], auteurs: AUTEURS, demandes: dem });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  // Demande « mot de passe oublié » classée (traitée ou sans suite)
  if (b.demandeTraitee) { await initMdp(env.DB); await env.DB.prepare('UPDATE mdp_demandes SET traite = 1 WHERE id = ?').bind(parseInt(b.demandeTraitee, 10)).run(); return json({ ok: true }); }
  // ---- La Balançoire : régler une course, créditer, corriger un pari (administrateur seul, déjà vérifié) ----
  if (b.action === 'reglerCourse' || b.action === 'crediter' || b.action === 'corrigerPari' || b.action === 'rattacherRegul') {
    const db = env.DB; await prepJeu(db);
    if (b.action === 'reglerCourse') {
      const jour = String(b.jour || ''), R = parseInt(b.reunion, 10), C = parseInt(b.course, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || !(R > 0) || !(C > 0)) return json({ erreur: 'Jour, réunion et course à préciser.' }, 400);
      const avant = await db.prepare("SELECT COUNT(*) AS n FROM bj_paris WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(jour, R, C).first();
      await reglerCourse(db, jour, R, C);
      const paris = (await db.prepare('SELECT id, user_id, t, statut, gains FROM bj_paris WHERE jour = ? AND reunion = ? AND course = ? ORDER BY id').bind(jour, R, C).all()).results || [];
      return json({ ok: true, enAttenteAvant: avant.n, paris: paris.map((x) => ({ ...x, gains: x.gains == null ? null : r2(x.gains) })) });
    }
    if (b.action === 'crediter') {
      const montant = r2(b.montant), texte = String(b.texte || '').trim().slice(0, 200);
      const cibleBal = await db.prepare('SELECT id, pseudo FROM users WHERE id = ?').bind(parseInt(b.id, 10)).first();
      if (!cibleBal) return json({ erreur: 'Membre introuvable.' }, 404);
      if (!montant || Math.abs(montant) > 10000) return json({ erreur: 'Montant en neurones, non nul, entre -10 000 et 10 000.' }, 400);
      if (!texte) return json({ erreur: 'Indique le motif du crédit (il apparaîtra dans ses mouvements).' }, 400);
      await db.batch([
        db.prepare('INSERT OR IGNORE INTO bj_comptes (user_id) VALUES (?)').bind(cibleBal.id),
        db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ?').bind(montant, cibleBal.id),
        db.prepare("INSERT INTO bj_mouv (user_id, type, montant, texte) VALUES (?, 'ajustement', ?, ?)").bind(cibleBal.id, montant, (montant > 0 ? '✅ Régularisation N-TURF : +' + montant.toFixed(2).replace('.', ',') + ' neurones sur ton capital — ' : 'Régularisation N-TURF : ') + texte),
      ]);
      const c = await db.prepare('SELECT capital, banque FROM bj_comptes WHERE user_id = ?').bind(cibleBal.id).first();
      return json({ ok: true, pseudo: cibleBal.pseudo, capital: r2(c.capital), banque: r2(c.banque), destination: 'capital' });
    }
    if (b.action === 'rattacherRegul') {
      // Rattacher un crédit manuel (sans pari) au pari qu'il régularise : aucun neurone ne bouge,
      // le pari passe « gagné — régularisé » avec le total réellement reçu, pour lever tout malentendu.
      const mouv = await db.prepare("SELECT * FROM bj_mouv WHERE id = ? AND type IN ('ajustement', 'correction') AND pari_id IS NULL").bind(parseInt(b.mouv, 10)).first();
      if (!mouv) return json({ erreur: 'Régularisation introuvable ou déjà rattachée à un pari.' }, 404);
      const pari = await db.prepare('SELECT * FROM bj_paris WHERE id = ? AND user_id = ?').bind(parseInt(b.pari, 10), mouv.user_id).first();
      if (!pari) return json({ erreur: 'Pari introuvable pour ce membre.' }, 404);
      if (pari.statut === 'annule' || pari.statut === 'attente') return json({ erreur: 'On ne rattache une régularisation qu\'à un pari déjà réglé (gagné, perdu ou remboursé).' }, 400);
      const avant = await db.prepare("SELECT COALESCE(SUM(montant), 0) AS s, COALESCE(SUM(CASE WHEN type = 'gain' THEN montant ELSE 0 END), 0) AS g FROM bj_mouv WHERE pari_id = ? AND type IN ('gain', 'ajustement', 'correction')").bind(pari.id).first();
      const total = r2(r2(avant.s) + r2(mouv.montant));
      let detail = []; try { detail = pari.detail ? JSON.parse(pari.detail) : []; } catch (e) { detail = []; }
      if (!Array.isArray(detail)) detail = [String(detail)];
      detail.push('Régularisation N-TURF rattachée à ce pari : total reçu ' + total.toFixed(2).replace('.', ',') + ' neurones');
      await db.batch([
        db.prepare('UPDATE bj_mouv SET pari_id = ? WHERE id = ? AND pari_id IS NULL').bind(pari.id, mouv.id),
        db.prepare("UPDATE bj_paris SET statut = 'gagne', gains = ?, detail = ?, regle = datetime('now') WHERE id = ? AND EXISTS (SELECT 1 FROM bj_mouv WHERE id = ? AND pari_id = ?)")
          .bind(total, JSON.stringify(detail), pari.id, mouv.id, pari.id),
      ]);
      const c = await db.prepare('SELECT capital, banque FROM bj_comptes WHERE user_id = ?').bind(pari.user_id).first();
      return json({ ok: true, pari: pari.id, mise: r2(pari.total), remboursement: r2(avant.g), regularisation: r2(mouv.montant),
        totalRecu: total, capital: c ? r2(c.capital) : null, banque: c ? r2(c.banque) : null });
    }
    // corrigerPari : le pari passe « gagné » avec le gain indiqué ; on ne crédite que la différence
    // avec ce qui a déjà été crédité pour ce pari (jamais de double crédit silencieux).
    const gains = r2(b.gains);
    if (!(gains >= 0) || gains > 100000) return json({ erreur: 'Gain en neurones, entre 0 et 100 000.' }, 400);
    const pari = await db.prepare('SELECT * FROM bj_paris WHERE id = ?').bind(parseInt(b.pari, 10)).first();
    if (!pari) return json({ erreur: 'Pari introuvable.' }, 404);
    if (pari.statut === 'annule') return json({ erreur: 'Ce pari est annulé : utilise plutôt le crédit manuel avec un motif.' }, 400);
    const dejaL = await db.prepare("SELECT COALESCE(SUM(montant), 0) AS s FROM bj_mouv WHERE pari_id = ? AND type != 'mise'").bind(pari.id).first();
    const deja = r2(dejaL.s), diff = r2(gains - deja);
    // Garde anti-double / anti-écran périmé : l'écran envoie le « déjà reçu » qu'il affichait.
    // Si entre-temps un autre crédit est passé, on refuse au lieu de payer une seconde fois.
    if (b.dejaCredite != null && Math.abs(r2(b.dejaCredite) - deja) > 0.001) {
      return json({ erreur: 'Ce pari a déjà été corrigé entre-temps : déjà reçu ' + deja.toFixed(2).replace('.', ',') + ' neurones. Recharge le compte avant de recommencer, pour ne pas payer deux fois.' }, 409);
    }
    let detail = []; try { detail = pari.detail ? JSON.parse(pari.detail) : []; } catch (e) { detail = []; }
    if (!Array.isArray(detail)) detail = [String(detail)];
    detail.push('Gain corrigé par l\'administrateur : ' + gains.toFixed(2).replace('.', ',') + ' neurones');
    let nomPari = pari.t; try { nomPari = nomJeu(JSON.parse(pari.jeu)) || pari.t; } catch (e) { /* jeu illisible : on garde le type */ }
    // Conditions sur l'ancien état : si un double clic / un second envoi arrive après le premier,
    // le mouvement et le crédit ne repartent pas (le pari a déjà changé de statut/gain).
    const cond = "EXISTS (SELECT 1 FROM bj_paris WHERE id = ? AND statut = ? AND ((gains IS NULL AND ? IS NULL) OR gains = ?))";
    const ops = [db.prepare('INSERT OR IGNORE INTO bj_comptes (user_id) VALUES (?)').bind(pari.user_id)];
    if (diff) {
      ops.push(db.prepare("INSERT INTO bj_mouv (user_id, type, montant, texte, pari_id) SELECT ?, 'ajustement', ?, ?, ? WHERE " + cond)
        .bind(pari.user_id, diff, `✅ Régularisation N-TURF : ${diff > 0 ? '+' : ''}${diff.toFixed(2).replace('.', ',')} neurones sur ton capital — ${nomPari} ${pari.hippo || 'R' + pari.reunion} C${pari.course} du ${pari.jour.slice(8, 10)}/${pari.jour.slice(5, 7)} : gain total dû ${gains.toFixed(2).replace('.', ',')} neurones, déjà reçu ${deja.toFixed(2).replace('.', ',')}`, pari.id, pari.id, pari.statut, pari.gains, pari.gains));
      ops.push(db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ? AND ' + cond)
        .bind(diff, pari.user_id, pari.id, pari.statut, pari.gains, pari.gains));
    }
    ops.push(db.prepare("UPDATE bj_paris SET statut = 'gagne', gains = ?, detail = ?, regle = datetime('now') WHERE id = ? AND statut = ? AND ((gains IS NULL AND ? IS NULL) OR gains = ?)")
      .bind(gains, JSON.stringify(detail), pari.id, pari.statut, pari.gains, pari.gains));
    await db.batch(ops);
    const c = await db.prepare('SELECT capital, banque FROM bj_comptes WHERE user_id = ?').bind(pari.user_id).first();
    return json({ ok: true, pari: pari.id, mise: r2(pari.total), gains, dejaCredite: deja, difference: diff, capital: r2(c.capital), banque: r2(c.banque), destination: 'capital',
      avertissement: diff < 0 ? 'Le gain corrigé est inférieur à ce qui avait déjà été crédité : la différence a été reprise sur son capital.' : null });
  }
  const cible = await env.DB.prepare('SELECT id, role, pseudo FROM users WHERE id = ?').bind(parseInt(b.id, 10)).first();
  if (!cible) return json({ erreur: 'Membre introuvable.' }, 404);
  if (cible.role === 'admin') return json({ erreur: 'On ne modifie pas le compte administrateur.' }, 400);
  // Mot de passe oublié : l'administrateur donne un mot de passe provisoire (le membre le change ensuite dans Mon compte)
  if (b.nouveauMdp) {
    const A = 'abcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(8));
    const mdp = [...r].map((x) => A[x % A.length]).join('');
    const { hash, salt } = await hashPassword(mdp);
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').bind(hash, salt, cible.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(cible.id),
    ]);
    await initMdp(env.DB); await env.DB.prepare('UPDATE mdp_demandes SET traite = 1 WHERE user_id = ?').bind(cible.id).run();
    return json({ ok: true, mdp, pseudo: cible.pseudo });
  }
  const champs = ['moderateur', 'publier', 'banni', 'hippo', 'redacteur', 'equipe', 'fanny'].filter((k) => k in b);
  for (const k of champs) {
    await env.DB.prepare(`UPDATE users SET ${k} = ? WHERE id = ?`).bind(b[k] ? 1 : 0, cible.id).run();
  }
  if ('analyste' in b) {
    await prepAnalyses(env.DB);
    if (!b.analyste) await env.DB.prepare('DELETE FROM analystes WHERE user_id = ?').bind(cible.id).run();
    else {
      const rub = rubriqueChoisie(b.analyste, cible.pseudo);
      if (!rub) return json({ erreur: 'Rubrique inconnue.' }, 400);
      await env.DB.prepare('INSERT INTO analystes (user_id, auteur) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET auteur = excluded.auteur').bind(cible.id, rub).run();
      return json({ ok: true, rubrique: rub });
    }
  }
  if (b.banni) await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(cible.id).run();
  return json({ ok: true });
}
