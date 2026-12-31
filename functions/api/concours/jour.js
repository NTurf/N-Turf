import { json, initDb, currentUser, noDb, pseudoAffiche } from '../../_auth.js';
import { initConcours, initCorrections, calculerSiPret, courseDuJour, ajouterRobots, jourConcours, isoVersFr, misesDu, miseDu, formatDu, syntheseCollective, tablePronos, joueurTM, JEUX_TM } from '../../_concours.js';
import { prepEcurie } from '../../_ecurie.js';
import { exAequo } from '../../_pmu.js';
import { synthesesOuvertes } from '../../_acces.js';

// Le concours Quinté+ d'un jour : la course, mon pronostic ; après la course, les pronostics de tous
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await initConcours(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Réservé aux membres.' }, 401);
  const sp = new URL(request.url).searchParams, q = sp.get('date');
  // 20/12/2026 : ?salle=tm → le concours de Turf Manager (grilles et classement à part, réservé aux propriétaires)
  const salle = sp.get('salle') === 'tm' ? 'tm' : 'pro', T = tablePronos(salle);
  const tmOk = salle === 'tm' ? await joueurTM(db, u) : true;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(q || '') ? q : await jourConcours(db);
  let j = null, erreurPmu = false;
  try { j = (await calculerSiPret(db, iso)) || (await courseDuJour(db, iso)); } catch (e) { erreurPmu = true; }
  if (salle === 'pro' && j && j.statut !== 'calcule') { try { await ajouterRobots(db, iso, j); } catch (e) {} }
  const moi = await db.prepare(`SELECT chevaux, retenu, gains, detail, saisi${salle === 'tm' ? ', jeux, mise' : ''} FROM ${T} WHERE date = ? AND user_id = ?`).bind(iso, u.id).first();
  const out = { salle, tmOk, admin: u.role === 'admin', date: iso, dateFr: isoVersFr(iso), maintenant: Date.now(), mises: misesDu(iso), miseJour: miseDu(iso), format: formatDu(iso), erreurPmu, course: null, moi: null, tous: null };
  if (j) {
    out.course = { reunion: j.reunion, course: j.course, hippodrome: j.hippodrome, libelle: j.libelle, heure: j.heure,
      cloture: j.heure ? j.heure - 5 * 60000 : null, partants: JSON.parse(j.partants || '[]'), arrivee: JSON.parse(j.arrivee || '[]'),
      calcule: j.statut === 'calcule', rapports: j.rapports ? JSON.parse(j.rapports) : null,
      exaequo: (() => { try { return exAequo(JSON.parse(j.groupes || '[]')); } catch (e) { return []; } })() };
  }
  if (moi) out.moi = { chevaux: JSON.parse(moi.chevaux), retenu: moi.retenu ? JSON.parse(moi.retenu) : null, gains: moi.gains, detail: moi.detail ? JSON.parse(moi.detail) : null, saisi: moi.saisi };
  // 21/12/2026 : Turf Manager en fers — paris au choix, mise retirée de la trésorerie de concours
  if (salle === 'tm') {
    out.jeuxTM = JEUX_TM;
    if (moi) { out.moi.jeux = moi.jeux ? JSON.parse(moi.jeux) : null; out.moi.mise = moi.mise; }
    try { await prepEcurie(db); const e = await db.prepare('SELECT tresor, tresor_c FROM ec_joueurs WHERE uid = ?').bind(u.id).first(); out.tresorC = e ? e.tresor_c : null; out.tresor = e ? e.tresor : null; } catch (e) {}
  }
  // Les pronostics des autres, la synthèse et le classement du jour : réservés aux participants du jour
  // (concours Quinté+ ou une course à La Balançoire), à l'administrateur et aux modérateurs (04/12/2026)
  const calc = j && j.statut === 'calcule';
  // Turf Manager : on voit les autres grilles une fois la sienne validée (ce jour-là), comme dans l'autre salle
  const ouvert = salle === 'tm'
    ? (u.role === 'admin' || u.moderateur || !!moi || !!(await db.prepare(`SELECT 1 FROM ${T} WHERE user_id = ? AND date >= ? LIMIT 1`).bind(u.id, new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })).first()))
    : await synthesesOuvertes(db, u, iso);
  out.verrou = !ouvert;
  if (j && ouvert) {
    await initCorrections(db);
    const corr = salle === 'tm' ? new Set() : new Set(((await db.prepare('SELECT DISTINCT user_id FROM concours_corrections WHERE date = ?').bind(iso).all()).results || []).map((x) => x.user_id));
    const rows = (await db.prepare(`SELECT u.id, u.pseudo, u.role, p.chevaux, p.retenu, p.gains, p.detail, p.saisi${salle === 'tm' ? ', p.mise, p.jeux' : ''} FROM ${T} p JOIN users u ON u.id = p.user_id WHERE p.date = ?`).bind(iso).all()).results || [];
    out.tous = rows.map((r) => ({ pseudo: pseudoAffiche(r.pseudo), robot: r.role === 'robot', chevaux: JSON.parse(r.chevaux), saisi: r.role === 'robot' ? null : r.saisi, corrige: corr.has(r.id),
      retenu: calc && r.retenu ? JSON.parse(r.retenu) : null, gains: calc ? r.gains || 0 : null, net: calc ? Math.round(((r.gains || 0) - (r.mise != null ? r.mise : miseDu(iso))) * 100) / 100 : null, mise: r.mise != null ? r.mise : null, jeux: r.jeux ? JSON.parse(r.jeux) : null, detail: calc && r.detail ? JSON.parse(r.detail) : [] }))
      .sort((a, b) => calc ? (b.gains - a.gains || a.pseudo.localeCompare(b.pseudo)) : ((a.robot - b.robot) || String(a.saisi).localeCompare(String(b.saisi))));
    out.synthese = await syntheseCollective(db, iso, salle);
  }
  // l'analyse des grilles : ouverte à ceux qui ont validé leur pronostic du jour (ou du lendemain), et à l'administrateur
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  out.grilles = salle === 'pro' && (ouvert || (await synthesesOuvertes(db, u, auj)));
  out.participants = (await db.prepare(`SELECT COUNT(*) AS n FROM ${T} WHERE date = ?`).bind(iso).first()).n;
  // archives : les jours du concours, du plus récent au plus ancien (le jour en cours en tête)
  const courant = await jourConcours(db);
  out.jourCourant = courant;
  out.jours = ((await db.prepare(`SELECT DISTINCT date FROM ${T} WHERE date <= ? ORDER BY date DESC LIMIT 200`).bind(courant).all()).results || []).map((x) => x.date);
  if (!out.jours.includes(courant)) out.jours.unshift(courant);
  return json(out);
}
