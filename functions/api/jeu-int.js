import { json, initDb, currentUser, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { PAYS, programmeInt, avancerInt, completerMusique, syntheseInt } from '../_annuaire_int.js';
import { syntheseMembresInt } from '../_bilan_int.js';
import { synthesesOuvertes, limitation } from '../_acces.js';
import { prepJeuInt, compteInt, courseInt, controlerInt, ecrireInt, reglerInt, classementInt, jourParis, TYPES, ORDRE, CREDIT, MISE_MIN, CLOTURE } from '../_jeu_int.js';
import { appliquerCadeauNouvelAn } from '../_cadeau_nouvel_an.js';

// La Balançoire à l'étranger (Suède, Finlande) — réservée aux membres connectés, une tirelire et un classement par pays
// GET ?pays=SE&compte=1 · ?pays=SE&programme=AAAA-MM-JJ · ?pays=SE&course=<rid> · ?pays=SE&paris=1 · ?pays=SE&mouvements=1 · ?pays=SE&classement=1
// POST {pays, action:'parier', rid, jeux:[{t, chevaux, toutOrdre, mise}]} · {pays, action:'annuler', id} · {pays, action:'banque'|'retrait'|'rembourser', montant}
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const nf = (x) => r2(x).toFixed(2).replace('.', ',');
const isoOk = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '');
const ridOk = (r) => /^\d{4}-\d{2}-\d{2}_\d+_\d+$/.test(r || '');

async function base(env, request, pays, visiteurOk) {
  if (!env.DB) return { err: noDb() };
  const db = env.DB; await initDb(db); await preparer(db); await prepJeuInt(db);
  try { await appliquerCadeauNouvelAn(db); } catch (e) { /* repris à la prochaine visite */ }
  const u = await currentUser(db, request);
  if (!u && !visiteurOk) return { err: json({ erreur: 'Connecte-toi pour jouer à La Balançoire.' }, 401) };
  if (!PAYS[pays] || PAYS[pays].source !== 'ATG') return { err: json({ erreur: 'Pays inconnu.' }, 400) };
  return { db, u };
}
function vue(x) {
  let j = {}; try { j = JSON.parse(x.jeu); } catch (e) { j = { chevaux: [] }; }
  let d = []; try { d = x.detail ? JSON.parse(x.detail) : []; } catch (e) { d = []; }
  return { id: x.id, jour: x.jour, rid: x.rid, hippo: x.hippo, c: x.course, heure: x.heure, t: x.t, nom: (TYPES[x.t] || {}).nom || x.t, ecrit: j.chevaux ? ecrireInt(j) : '',
    formule: 'unitaire', nb: x.nb, mise: x.mise, total: x.total, statut: x.statut, gains: x.gains, detail: d, annulable: x.statut === 'attente' && !!x.heure && Date.now() < x.heure - CLOTURE };
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams, pays = String(q.get('pays') || '').toUpperCase();
  // 05/12/2026 : même page que la France (jeu.html?pays=…) ; le programme et la course se consultent sans inscription
  const { err, db, u } = await base(env, request, pays, !!(q.get('programme') || q.get('course'))); if (err) return err;
  try { await reglerInt(db); } catch (e) { /* on réessaiera */ }
  if (q.get('compte')) return json({ pseudo: u.pseudo, compte: await compteInt(db, u.id, pays), regles: { credit: CREDIT, miseMin: MISE_MIN, cloture: CLOTURE / 60000 } });
  if (q.get('programme')) {
    const jour = isoOk(q.get('programme')) ? q.get('programme') : jourParis();
    try { await avancerInt(db, pays, 3); } catch (e) { /* ATG indisponible */ }
    try { await completerMusique(db, pays, 1); } catch (e) { /* plus tard */ }
    const p = await programmeInt(db, pays, jour);
    const rids = u ? (await db.prepare("SELECT rid, COUNT(*) AS n FROM bi_paris WHERE user_id = ? AND pays = ? AND jour = ? AND statut != 'annule' GROUP BY rid").bind(u.id, pays, jour).all()).results || [] : [];
    const now = Date.now();
    // identifiant ATG de chaque course (pour l'ouvrir) et état : ouvert / fermé / couru
    const C = (await db.prepare('SELECT rid, hippo, num, hdep, etat FROM ai_courses WHERE pays = ? AND jour = ?').bind(pays, jour).all()).results || [];
    // heure de départ (heure de Paris « 13:30 ») → millisecondes
    const msParis = (j, h) => { if (!h) return null; const t = Date.parse(j + 'T' + h + ':00Z'); const loc = new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).replace(' ', 'T') + 'Z'; return t - (Date.parse(loc) - t); };
    const id = {}; C.forEach((c) => { id[(c.hippo || '?') + '|' + c.num] = c; });
    for (const r of p.reunions) for (const c of r.courses) {
      const x = id[r.hippodrome + '|' + c.num] || {};
      c.rid = x.rid || null;
      const h = msParis(jour, x.hdep);
      c.etat = c.couru ? 'couru' : h && now < h - CLOTURE ? 'ouvert' : 'ferme';
      c.ms = h || null;
      c.partants = undefined;
    }
    return json({ ...p, visiteur: !u, mesParis: rids, compte: u ? await compteInt(db, u.id, pays) : null });
  }
  if (q.get('course')) {
    const rid = q.get('course'); if (!ridOk(rid)) return json({ erreur: 'Course invalide.' }, 400);
    let crs = null; try { crs = await courseInt(db, rid); } catch (e) { return json({ erreur: 'Programme ATG indisponible pour le moment.' }, 502); }
    if (!crs) return json({ erreur: 'Course introuvable au programme ATG.' }, 404);
    const mes = u ? (await db.prepare("SELECT * FROM bi_paris WHERE user_id = ? AND rid = ? AND statut != 'annule' ORDER BY id DESC").bind(u.id, rid).all()).results || [] : [];
    // musique, driver et entraîneur (avec leur fiche de l'annuaire) des chevaux
    try {
      const M = (await db.prepare('SELECT x.num, x.musique, x.entr, x.monte, e.nom AS entraineur, d.nom AS driver FROM ai_partants x LEFT JOIN ai_pros e ON e.id = x.entr LEFT JOIN ai_pros d ON d.id = x.monte WHERE x.rid = ?').bind(rid).all()).results || [];
      const mu = {}; M.forEach((x) => { mu[x.num] = x; });
      crs.partants.forEach((p) => { const x = mu[p.n] || {}; p.musique = x.musique || ''; p.entraineur = x.entraineur || ''; p.idEntr = x.entr || null; p.idDriver = x.monte || null; if (!p.driver) p.driver = x.driver || ''; });
    } catch (e) { /* pas de musique */ }
    let site = null; try { const y = await syntheseInt(db, pays, rid); if (y && y.sel && y.sel.length) site = { sel: y.sel, nom: 'Synthèse N-TURF', provisoire: !y.cotes }; } catch (e) { site = null; }
    // visiteur : les 3 premiers seulement (même règle que la France)
    const lim = site ? await limitation(db, u) : false; // 15/12/2026 : membre qui n'a pas encore joué aujourd'hui = 3 premiers
    if (site && lim) site = { nom: site.nom, sel: site.sel.slice(0, 3), masques: Math.max(0, site.sel.length - 3) };
    // arrivée et rapports officiels lisibles (pour 1 couronne, ou 1 euro en Finlande)
    const R = crs.resultats, rap = [];
    if (R) {
      const nom = { SG: 'Gagnant', SP: 'Placé', CG: 'Couplé gagnant', CO: 'Couplé ordre', TO: 'Trio ordre' };
      for (const t of ORDRE) {
        const W = R[t] && R[t].winners; if (!W) continue;
        if (t === 'SG') W.forEach((w) => { if (w.odds > 0) rap.push({ nom: nom[t], comb: [w.number], euros: w.odds / 100 }); });
        else if (t === 'SP') [].concat(W.first || [], W.second || [], W.third || []).forEach((w) => { if (w.odds > 0) rap.push({ nom: nom[t], comb: [w.number], euros: w.odds / 100 }); });
        else W.forEach((w) => { if (w.odds > 0 && Array.isArray(w.combination)) rap.push({ nom: nom[t], comb: w.combination, euros: w.odds / 100 }); });
      }
    }
    const arrivee = crs.partants.filter((p) => p.place > 0).sort((a, b) => a.place - b.place).map((p) => p.n);
    // les autres courses de la même réunion (boutons C1, C2…)
    let autres = [];
    try { autres = ((await db.prepare('SELECT rid, num, hdep FROM ai_courses WHERE pays = ? AND jour = ? AND hippo = (SELECT hippo FROM ai_courses WHERE rid = ?) ORDER BY num').bind(pays, rid.slice(0, 10), rid).all()).results || []).map((x) => ({ c: x.num, rid: x.rid })); } catch (e) { autres = []; }
    return json({ visiteur: !u, jouer: lim === 'jouer', site, course: { ...crs, resultats: undefined, arrivee: R ? arrivee : [] }, rapports: crs.resultats, rap, types: TYPES, ordre: ORDRE,
      ouvert: !!crs.heure && Date.now() < crs.heure - CLOTURE && !crs.resultats && !crs.annulee, cloture: crs.heure ? crs.heure - CLOTURE : null, autres,
      mesParis: mes.map(vue), compte: u ? await compteInt(db, u.id, pays) : null });
  }
  // synthèse des membres d'une course : même règle que la France (participants du jour, administrateur, modérateurs)
  if (q.get('synthese')) {
    const rid = q.get('synthese'); if (!ridOk(rid)) return json({ erreur: 'Course invalide.' }, 400);
    if (!(await synthesesOuvertes(db, u, rid.slice(0, 10)))) return json({ verrou: true });
    const M = await syntheseMembresInt(db, [rid]);
    return json({ synthese: M[rid] || null });
  }
  if (q.get('paris')) {
    const jp = isoOk(q.get('jour')) ? q.get('jour') : null;
    const rows = (jp ? await db.prepare("SELECT * FROM bi_paris WHERE user_id = ? AND pays = ? AND jour = ? AND statut != 'annule' ORDER BY heure, id").bind(u.id, pays, jp).all()
      : await db.prepare("SELECT * FROM bi_paris WHERE user_id = ? AND pays = ? AND statut != 'annule' ORDER BY jour DESC, heure DESC, id DESC LIMIT 100").bind(u.id, pays).all()).results || [];
    return json({ paris: rows.map(vue), compte: await compteInt(db, u.id, pays) });
  }
  if (q.get('mouvements')) {
    const rows = (await db.prepare('SELECT quand, type, montant, texte FROM bi_mouv WHERE user_id = ? AND pays = ? ORDER BY id DESC LIMIT 60').bind(u.id, pays).all()).results || [];
    return json({ mouvements: rows, compte: await compteInt(db, u.id, pays) });
  }
  if (q.get('classement')) return json({ mois: jourParis().slice(0, 7), classement: await classementInt(db, pays) });
  return json({ erreur: 'Demande inconnue.' }, 400);
}

export async function onRequestPost({ request, env }) {
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  const pays = String(b.pays || '').toUpperCase();
  const { err, db, u } = await base(env, request, pays); if (err) return err;
  const cpt = await compteInt(db, u.id, pays);
  const mouv = (type, montant, texte, pid) => db.prepare('INSERT INTO bi_mouv (user_id, pays, type, montant, texte, pari_id) VALUES (?, ?, ?, ?, ?, ?)').bind(u.id, pays, type, r2(montant), texte, pid || null);

  if (['banque', 'retrait', 'rembourser'].includes(b.action)) {
    const m = r2(b.montant);
    if (!(m > 0)) return json({ erreur: 'Indique un montant.' }, 400);
    let res;
    if (b.action === 'banque') {
      res = await db.prepare('UPDATE bi_comptes SET capital = ROUND(capital - ?, 2), banque = ROUND(banque + ?, 2) WHERE user_id = ? AND pays = ? AND capital >= ? - 0.001').bind(m, m, u.id, pays, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
      await mouv('banque', -m, `Placé à la banque de Picsou : ${nf(m)} neurones`).run();
    } else if (b.action === 'retrait') {
      res = await db.prepare('UPDATE bi_comptes SET capital = ROUND(capital + ?, 2), banque = ROUND(banque - ?, 2) WHERE user_id = ? AND pays = ? AND banque >= ? - 0.001').bind(m, m, u.id, pays, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Ta réserve à la banque n'est que de ${nf(cpt.banque)} neurones.` }, 400);
      await mouv('retrait', m, `Retiré de la banque de Picsou : ${nf(m)} neurones`).run();
    } else {
      if (m > cpt.dette + 0.001) return json({ erreur: `Tu ne dois que ${nf(cpt.dette)} neurones à Picsou.` }, 400);
      res = await db.prepare('UPDATE bi_comptes SET capital = ROUND(capital - ?, 2), dette = ROUND(MAX(0, dette - ?), 2) WHERE user_id = ? AND pays = ? AND capital >= ? - 0.001 AND dette >= ? - 0.001').bind(m, m, u.id, pays, m, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
      await mouv('remboursement', -m, `Remboursé à Picsou : ${nf(m)} neurones`).run();
    }
    return json({ ok: true, compte: await compteInt(db, u.id, pays) });
  }

  if (b.action === 'annuler') {
    const x = await db.prepare("SELECT * FROM bi_paris WHERE id = ? AND user_id = ? AND pays = ? AND statut = 'attente'").bind(+b.id, u.id, pays).first();
    if (!x) return json({ erreur: 'Sélection introuvable.' }, 404);
    if (!x.heure || Date.now() >= x.heure - CLOTURE) return json({ erreur: 'Trop tard : les sélections sont closes 5 minutes avant le départ.' }, 403);
    await db.batch([
      db.prepare("INSERT INTO bi_mouv (user_id, pays, type, montant, texte, pari_id) SELECT ?, ?, 'annulation', ?, ?, ? WHERE EXISTS (SELECT 1 FROM bi_paris WHERE id = ? AND statut = 'attente')").bind(u.id, pays, x.total, `Sélection annulée : ${TYPES[x.t].nom} ${x.hippo || ''} C${x.course}`, x.id, x.id),
      db.prepare("UPDATE bi_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ? AND pays = ? AND EXISTS (SELECT 1 FROM bi_paris WHERE id = ? AND statut = 'attente')").bind(x.total, u.id, pays, x.id),
      db.prepare("UPDATE bi_paris SET statut = 'annule', regle = datetime('now') WHERE id = ? AND statut = 'attente'").bind(x.id),
    ]);
    return json({ ok: true, compte: await compteInt(db, u.id, pays) });
  }

  if (b.action === 'parier') {
    const rid = String(b.rid || ''); if (!ridOk(rid)) return json({ erreur: 'Choisis une course.' }, 400);
    const jour = rid.slice(0, 10);
    if (jour !== jourParis(0) && jour !== jourParis(1)) return json({ erreur: 'On joue sur les courses d\'aujourd\'hui ou de demain.' }, 400);
    let crs = null; try { crs = await courseInt(db, rid, 60); } catch (e) { return json({ erreur: 'Programme ATG indisponible pour le moment.' }, 502); }
    if (!crs) return json({ erreur: 'Course introuvable au programme ATG.' }, 404);
    if (!crs.heure || Date.now() >= crs.heure - CLOTURE || crs.resultats || crs.annulee) return json({ erreur: 'Sélections closes : on ne joue plus 5 minutes avant le départ.' }, 403);
    const L = Array.isArray(b.jeux) ? b.jeux.slice(0, 30) : [];
    if (!L.length) return json({ erreur: 'Ton ticket est vide.' }, 400);
    const jeux = [];
    for (const x of L) { const c = controlerInt(x, crs.paris, crs.partants); if (c.erreur) return json({ erreur: c.erreur }, 400); jeux.push(c.jeu); }
    const total = r2(jeux.reduce((s, j) => s + j.total, 0));
    const res = await db.prepare('UPDATE bi_comptes SET capital = ROUND(capital - ?, 2) WHERE user_id = ? AND pays = ? AND capital >= ? - 0.001').bind(total, u.id, pays, total).run();
    if (!res.meta || !res.meta.changes) return json({ erreur: `Sélection de ${nf(total)} neurones : tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
    const q = [];
    for (const j of jeux) {
      q.push(db.prepare('INSERT INTO bi_paris (user_id, pays, jour, rid, hippo, course, heure, t, jeu, nb, mise, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(u.id, pays, jour, rid, crs.hippo, crs.num, crs.heure, j.t, JSON.stringify(j), j.nb, j.mise, j.total));
      q.push(mouv('mise', -j.total, `${TYPES[j.t].nom} ${crs.hippo} C${crs.num} : ${ecrireInt(j)} (${j.nb} × ${nf(j.mise)})`));
    }
    try { await db.batch(q); } catch (e) {
      await db.prepare('UPDATE bi_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ? AND pays = ?').bind(total, u.id, pays).run();
      return json({ erreur: 'La sélection n\'a pas pu être enregistrée. Tes neurones sont rendus.' }, 500);
    }
    return json({ ok: true, total, compte: await compteInt(db, u.id, pays) });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
