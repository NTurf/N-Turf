import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer, detailCourse } from '../../_pmu.js';
import { statsJeu, classements, poids, MIN_TYPE, MIN_TOUT, MIN_JOURS, SERIE } from '../../_jeu_stats.js';
import { cache } from '../../_pmu.js';
import { prepJeu, compte, prog, programme, courseBrute, parisCourse, controler, ecrire, regler, jourParis, syntheseJour, TYPES, ORDRE, CREDIT, MISE_MIN, CLOTURE } from '../../_jeu.js';

// La Balançoire — jeu virtuel en neurones (réservé aux membres connectés)
// GET ?compte=1                         : mon compte (capital, banque, dette, engagés) — renouvelé chaque jour
// GET ?programme=AAAA-MM-JJ             : réunions et courses du jour
// GET ?course=1&jour=…&r=…&c=…          : la course (partants, paris proposés, clôture) et mes paris dessus
// GET ?paris=1[&jour=…]                 : mes paris (les 150 derniers, ou ceux d'un jour)
// GET ?mouvements=1                     : mes 60 derniers mouvements de neurones
// POST {action:'parier', jour, r, c, jeux:[{t, formule, chevaux, bases, associes, toutOrdre, mise}]}
// POST {action:'annuler', id}           : annuler un pari (jusqu'à la clôture, 5 min avant le départ)
// POST {action:'banque'|'retrait'|'rembourser', montant}
const isoOk = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '');
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const nf = (x) => r2(x).toFixed(2).replace('.', ',');

async function base(env, request) {
  if (!env.DB) return { err: noDb() };
  const db = env.DB; await initDb(db); await preparer(db); await prepJeu(db);
  const u = await currentUser(db, request);
  if (!u) return { err: json({ erreur: 'Connecte-toi pour jouer à La Balançoire.' }, 401) };
  return { db, u };
}
function vuePari(x) {
  let j = {}; try { j = JSON.parse(x.jeu); } catch (e) { j = {}; }
  let detail = []; try { detail = x.detail ? JSON.parse(x.detail) : []; } catch (e) { detail = []; }
  detail = detail.map((d) => String(d).replace(/ €/g, ' neurones'));
  return { id: x.id, jour: x.jour, r: x.reunion, c: x.course, hippo: x.hippo, heure: x.heure, t: x.t, nom: (TYPES[x.t] || {}).nom || x.t, formule: x.formule,
    ecrit: ecrire(j), nb: x.nb, mise: x.mise, total: x.total, statut: x.statut, gains: x.gains, detail, cree: x.cree,
    annulable: x.statut === 'attente' && !!x.heure && Date.now() < x.heure - CLOTURE };
}

export async function onRequestGet({ request, env }) {
  const { err, db, u } = await base(env, request); if (err) return err;
  const q = new URL(request.url).searchParams;
  try { await regler(db); } catch (e) { /* on réessaiera */ }

  if (q.get('compte')) return json({ pseudo: u.pseudo, compte: await compte(db, u.id), regles: { credit: CREDIT, miseMin: MISE_MIN, cloture: CLOTURE / 60000 } });

  if (q.get('programme')) {
    const jour = isoOk(q.get('programme')) ? q.get('programme') : jourParis();
    let p = null; try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme PMU indisponible pour le moment.' }, 502); }
    const reunions = programme(p);
    const mes = (await db.prepare("SELECT reunion, course, COUNT(*) AS n FROM bj_paris WHERE user_id = ? AND jour = ? AND statut != 'annule' GROUP BY reunion, course").bind(u.id, jour).all()).results || [];
    return json({ jour, reunions, mesParis: mes.map((x) => ({ r: x.reunion, c: x.course, n: x.n })) });
  }

  if (q.get('course')) {
    const jour = q.get('jour'), R = +q.get('r'), Cn = +q.get('c');
    if (!isoOk(jour) || !R || !Cn) return json({ erreur: 'Course invalide.' }, 400);
    let p = null; try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme PMU indisponible pour le moment.' }, 502); }
    const b = courseBrute(p, R, Cn);
    if (!b) return json({ erreur: 'Course introuvable au programme PMU.' }, 404);
    const det = await detailCourse(db, jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4), R, b.c);
    const hippo = (b.reu.hippodrome && (b.reu.hippodrome.libelleCourt || b.reu.hippodrome.libelleLong)) || 'R' + R;
    const mes = (await db.prepare("SELECT * FROM bj_paris WHERE user_id = ? AND jour = ? AND reunion = ? AND course = ? AND statut != 'annule' ORDER BY id DESC").bind(u.id, jour, R, Cn).all()).results || [];
    return json({
      jour, r: R, c: Cn, hippo, course: { ...det, rapports: undefined }, rapports: det.rapports,
      paris: parisCourse(b.c), types: TYPES, ordre: ORDRE,
      ouvert: !!det.heure && Date.now() < det.heure - CLOTURE && !(det.arrivee || []).length, cloture: det.heure ? det.heure - CLOTURE : null,
      autres: (b.reu.courses || []).map((x) => ({ c: x.numOrdre, heure: x.heureDepart || null })),
      mesParis: mes.map(vuePari), compte: await compte(db, u.id),
    });
  }

  if (q.get('paris')) {
    const jour = isoOk(q.get('jour')) ? q.get('jour') : null;
    const rows = (jour
      ? await db.prepare("SELECT * FROM bj_paris WHERE user_id = ? AND jour = ? AND statut != 'annule' ORDER BY heure, id").bind(u.id, jour).all()
      : await db.prepare("SELECT * FROM bj_paris WHERE user_id = ? AND statut != 'annule' ORDER BY jour DESC, heure DESC, id DESC LIMIT 150").bind(u.id).all()).results || [];
    return json({ paris: rows.map(vuePari), compte: await compte(db, u.id) });
  }

  // Synthèse des membres d'un jour : réservée à ceux qui ont joué au moins un pari ce jour-là (administrateur et modérateurs toujours)
  if (q.get('synthese')) {
    const jour = isoOk(q.get('synthese')) ? q.get('synthese') : jourParis();
    const joue = await db.prepare("SELECT 1 AS o FROM bj_paris WHERE user_id = ? AND jour = ? AND statut != 'annule' LIMIT 1").bind(u.id, jour).first();
    if (!joue && u.role !== 'admin' && !u.moderateur) return json({ jour, verrou: true });
    const W = await cache(db, 'jeu-poids-' + jour, 600, () => poids(db, jour));
    return json({ jour, syntheses: await syntheseJour(db, jour, W) });
  }

  // Statistiques (cahier des charges, points 13 à 15) : chacun voit toujours les siennes ; celles des autres et les classements
  // sont réservés à ceux qui ont déjà joué. Les mises réelles des autres ne sont jamais montrées (seulement à masse égale).
  if (q.get('stats')) {
    const S = await cache(db, 'jeu-stats', 300, () => statsJeu(db));
    const moi = S.find((x) => x.id === u.id) || null;
    const a = u.role === 'admin' || !!u.moderateur || !!(await db.prepare('SELECT 1 AS o FROM bj_paris WHERE user_id = ? LIMIT 1').bind(u.id).first());
    const regles = { minType: MIN_TYPE, minTout: MIN_TOUT, minJours: MIN_JOURS, serie: SERIE };
    if (!a) return json({ verrou: true, moi, regles });
    const sans = (i) => { const o = { ...i }; delete o.mise; delete o.gains; delete o.net; return o; };
    const membres = S.map((x) => ({ pseudo: x.pseudo, moi: x.id === u.id, tout: x.id === u.id ? x.tout : sans(x.tout), familles: x.familles.map((f) => (x.id === u.id ? f : sans(f))), valeur: x.valeur }))
      .sort((a, b) => b.tout.paris - a.tout.paris);
    return json({ moi, membres, classements: classements(S), regles });
  }

  if (q.get('mouvements')) {
    const rows = (await db.prepare('SELECT quand, type, montant, texte FROM bj_mouv WHERE user_id = ? ORDER BY id DESC LIMIT 60').bind(u.id).all()).results || [];
    return json({ mouvements: rows, compte: await compte(db, u.id) });
  }
  return json({ erreur: 'Demande inconnue.' }, 400);
}

export async function onRequestPost({ request, env }) {
  const { err, db, u } = await base(env, request); if (err) return err;
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  const cpt = await compte(db, u.id); // renouvellement du jour d'abord
  const mouv = (type, montant, texte, pid) => db.prepare('INSERT INTO bj_mouv (user_id, type, montant, texte, pari_id) VALUES (?, ?, ?, ?, ?)').bind(u.id, type, r2(montant), texte, pid || null);

  // ---- Banque de Picsou ----
  if (['banque', 'retrait', 'rembourser'].includes(b.action)) {
    const m = r2(b.montant);
    if (!(m > 0)) return json({ erreur: 'Indique un montant.' }, 400);
    let res;
    if (b.action === 'banque') {
      res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital - ?, 2), banque = ROUND(banque + ?, 2) WHERE user_id = ? AND capital >= ? - 0.001').bind(m, m, u.id, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
      await mouv('banque', -m, `Placé à la banque de Picsou : ${nf(m)} neurones`).run();
    } else if (b.action === 'retrait') {
      res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2), banque = ROUND(banque - ?, 2) WHERE user_id = ? AND banque >= ? - 0.001').bind(m, m, u.id, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Ta réserve à la banque n'est que de ${nf(cpt.banque)} neurones.` }, 400);
      await mouv('retrait', m, `Retiré de la banque de Picsou : ${nf(m)} neurones`).run();
    } else {
      if (m > cpt.dette + 0.001) return json({ erreur: `Tu ne dois que ${nf(cpt.dette)} neurones à Picsou.` }, 400);
      res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital - ?, 2), dette = ROUND(MAX(0, dette - ?), 2) WHERE user_id = ? AND capital >= ? - 0.001 AND dette >= ? - 0.001').bind(m, m, u.id, m, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
      await mouv('remboursement', -m, `Remboursé à Picsou : ${nf(m)} neurones`).run();
    }
    return json({ ok: true, compte: await compte(db, u.id) });
  }

  // ---- Annuler un pari (jusqu'à la clôture) ----
  if (b.action === 'annuler') {
    const x = await db.prepare("SELECT * FROM bj_paris WHERE id = ? AND user_id = ? AND statut = 'attente'").bind(+b.id, u.id).first();
    if (!x) return json({ erreur: 'Sélection introuvable.' }, 404);
    if (!x.heure || Date.now() >= x.heure - CLOTURE) return json({ erreur: 'Trop tard : les sélections sont closes 5 minutes avant le départ.' }, 403);
    await db.batch([
      db.prepare("INSERT INTO bj_mouv (user_id, type, montant, texte, pari_id) SELECT ?, 'annulation', ?, ?, ? WHERE EXISTS (SELECT 1 FROM bj_paris WHERE id = ? AND statut = 'attente')").bind(u.id, x.total, `Sélection annulée : ${TYPES[x.t].nom} ${x.hippo || ''} C${x.course}`, x.id, x.id),
      db.prepare("UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ? AND EXISTS (SELECT 1 FROM bj_paris WHERE id = ? AND statut = 'attente')").bind(x.total, u.id, x.id),
      db.prepare("UPDATE bj_paris SET statut = 'annule', regle = datetime('now') WHERE id = ? AND statut = 'attente'").bind(x.id),
    ]);
    return json({ ok: true, compte: await compte(db, u.id) });
  }

  // ---- Parier (un ou plusieurs jeux sur une course) ----
  if (b.action === 'parier') {
    const jour = b.jour, R = +b.r, Cn = +b.c;
    if (!isoOk(jour) || !R || !Cn) return json({ erreur: 'Choisis une course.' }, 400);
    // Règle n° 1 du site : aujourd'hui et demain
    if (jour !== jourParis(0) && jour !== jourParis(1)) return json({ erreur: 'On joue sur les courses d\'aujourd\'hui ou de demain.' }, 400);
    let p = null; try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme PMU indisponible pour le moment.' }, 502); }
    const br = courseBrute(p, R, Cn);
    if (!br) return json({ erreur: 'Course introuvable au programme PMU.' }, 404);
    const heure = br.c.heureDepart || null;
    if (!heure || Date.now() >= heure - CLOTURE) return json({ erreur: 'Sélections closes : on ne joue plus 5 minutes avant le départ.' }, 403);
    const det = await detailCourse(db, jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4), R, br.c);
    const dispo = parisCourse(br.c);
    const L = Array.isArray(b.jeux) ? b.jeux.slice(0, 40) : [];
    if (!L.length) return json({ erreur: 'Ton ticket est vide.' }, 400);
    const jeux = [];
    for (const x of L) { const c = controler(x, dispo, det.partants); if (c.erreur) return json({ erreur: c.erreur }, 400); jeux.push(c.jeu); }
    const total = r2(jeux.reduce((s, j) => s + j.total, 0));
    const res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital - ?, 2) WHERE user_id = ? AND capital >= ? - 0.001').bind(total, u.id, total).run();
    if (!res.meta || !res.meta.changes) return json({ erreur: `Sélection de ${nf(total)} neurones : tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
    const hippo = (br.reu.hippodrome && (br.reu.hippodrome.libelleCourt || br.reu.hippodrome.libelleLong)) || 'R' + R;
    const q = [];
    for (const j of jeux) {
      q.push(db.prepare('INSERT INTO bj_paris (user_id, jour, reunion, course, hippo, heure, t, formule, jeu, nb, mise, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(u.id, jour, R, Cn, hippo, heure, j.t, j.formule, JSON.stringify(j), j.nb, j.mise, j.total));
      q.push(mouv('mise', -j.total, `${TYPES[j.t].nom} ${hippo} C${Cn} : ${ecrire(j)} (${j.nb} × ${nf(j.mise)})`));
    }
    try { await db.batch(q); } catch (e) {
      await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ?').bind(total, u.id).run();
      return json({ erreur: 'La sélection n\'a pas pu être enregistrée. Tes neurones sont rendus.' }, 500);
    }
    return json({ ok: true, total, compte: await compte(db, u.id) });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
