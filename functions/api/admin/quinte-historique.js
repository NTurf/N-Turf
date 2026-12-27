import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { BASE, get } from '../../_pmu.js';
import { prepQuinteHisto, avancerQuinteHisto, aspirerJour, aspirerDetail,
  etatQuinteHisto, analysesQuinteHisto, jourParis } from '../../_quinte_histo.js';
import { selectionQuinteAffine } from '../../_quinte_affine.js';

// Interface privée Quinté / historique complet (27/12/2026) : administrateur
// seul. Toutes les courses depuis 2014, détail Quinté+ d'office, détail des
// autres courses au clic. Aucune donnée ne sort vers le public.
async function admin(request, env) {
  if (!env.DB) return null;
  await initDb(env.DB); await prepQuinteHisto(env.DB);
  const u = await currentUser(env.DB, request);
  return u && u.role === 'admin' ? u : null;
}
const refus = () => json({ erreur: 'Réservé à l’administrateur.' }, 403);

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  if (!(await admin(request, env))) return refus();
  const db = env.DB, u = new URL(request.url), vue = u.searchParams.get('vue') || 'etat';
  if (vue === 'etat') return json({ ok: true, etat: await etatQuinteHisto(db) });
  if (vue === 'selection') {
    // Sélection Quinté affinée en 8 chevaux (27/12/2026) : données Quinté
    // du site seulement, jamais le fichier course par course. Bruno n'a
    // rien à redéposer si sa course du jour demandé est déjà saisie ou
    // publiée sur le site.
    const jour = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('jour') || '')
      ? u.searchParams.get('jour') : jourParis(1);
    if (jour < jourParis(0)) return json({ erreur: 'La sélection Quinté affinée se calcule pour aujourd’hui ou demain.' }, 400);
    return json(await selectionQuinteAffine(db, jour));
  }
  if (vue === 'analyses') {
    const disc = ['Trot', 'Plat', 'Obstacle'].includes(u.searchParams.get('disc')) ? u.searchParams.get('disc') : '';
    return json({ ok: true, analyses: await analysesQuinteHisto(db, disc) });
  }
  if (vue === 'courses') {
    const annee = /^\d{4}$/.test(u.searchParams.get('annee') || '') ? u.searchParams.get('annee') : '';
    const disc = ['Trot', 'Plat', 'Obstacle'].includes(u.searchParams.get('disc')) ? u.searchParams.get('disc') : '';
    const quinte = u.searchParams.get('quinte') === '1';
    const q = String(u.searchParams.get('q') || '').slice(0, 60);
    const page = Math.max(0, Math.min(500, +u.searchParams.get('page') || 0));
    const ou = [], args = [];
    if (annee) { ou.push('substr(jour,1,4) = ?'); args.push(annee); }
    if (disc) { ou.push('disc = ?'); args.push(disc); }
    if (quinte) ou.push('quinte = 1');
    if (q) { ou.push('(hippo LIKE ? OR prix LIKE ? OR jour = ?)'); args.push('%' + q + '%', '%' + q + '%', q); }
    const where = ou.length ? 'WHERE ' + ou.join(' AND ') : '';
    const total = (await db.prepare(`SELECT COUNT(*) AS n FROM qh_courses ${where}`).bind(...args).first()).n;
    const courses = ((await db.prepare(
      `SELECT jour, reunion, course, hippo, prix, disc, spec, dist, piste, terrain, quinte, arrivee, detail, partants_nb
       FROM qh_courses ${where} ORDER BY jour DESC, reunion, course LIMIT 50 OFFSET ?`)
      .bind(...args, page * 50).all()).results) || [];
    return json({ ok: true, total, page, courses: courses.map((c) => ({ ...c, arrivee: JSON.parse(c.arrivee || '[]') })) });
  }
  if (vue === 'course') {
    const jour = u.searchParams.get('jour') || '', reunion = +u.searchParams.get('reunion'), course = +u.searchParams.get('course');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || !reunion || !course) return json({ erreur: 'Course invalide.' }, 400);
    let c = await db.prepare('SELECT * FROM qh_courses WHERE jour = ? AND reunion = ? AND course = ?')
      .bind(jour, reunion, course).first();
    if (!c) return json({ erreur: 'Course pas encore enregistrée.' }, 404);
    if (!c.detail) {
      // détail à la demande : on relit le programme du jour puis les partants/rapports
      const d = jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4);
      const prog = await get(`${BASE}/${d}`);
      const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === reunion);
      const brute = reu && (reu.courses || []).find((k) => k.numOrdre === course);
      if (brute) await aspirerDetail(db, jour, reunion, course, brute);
      c = await db.prepare('SELECT * FROM qh_courses WHERE jour = ? AND reunion = ? AND course = ?')
        .bind(jour, reunion, course).first();
    }
    const partants = ((await db.prepare(
      'SELECT * FROM qh_partants WHERE jour = ? AND reunion = ? AND course = ? ORDER BY num')
      .bind(jour, reunion, course).all()).results) || [];
    return json({ ok: true, course: { ...c, arrivee: JSON.parse(c.arrivee || '[]'),
      groupes: JSON.parse(c.groupes || '[]'), rapports: JSON.parse(c.rapports || '[]') }, partants });
  }
  if (vue === 'export') {
    // CSV privé des partants Quinté+ détaillés (pour travailler hors site)
    const L = ((await db.prepare(
      `SELECT p.jour, c.hippo, c.prix, c.disc, c.spec, c.dist, c.piste, c.terrain, c.terrain_val, c.corde AS sens_corde, p.num, p.nom, p.place, p.np, p.age, p.sexe,
              p.musique, p.monte, p.entr, p.ecurie, p.elev, p.fer, p.oeil, p.corde, p.recul, p.poids,
              p.cote, p.cote_ref, p.gains, p.nb_courses, p.nb_victoires, p.nb_places, c.arrivee
       FROM qh_partants p JOIN qh_courses c
         ON c.jour = p.jour AND c.reunion = p.reunion AND c.course = p.course
       WHERE c.quinte = 1 ORDER BY p.jour, p.num LIMIT 200000`).all()).results) || [];
    const esc = (x) => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"';
    const cols = L.length ? Object.keys(L[0]) : ['jour'];
    const csv = [cols.join(';')].concat(L.map((r) => cols.map((k) => esc(r[k])).join(';'))).join('\n');
    return new Response('﻿' + csv, { headers: { 'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="quinte-historique-prive.csv"', 'cache-control': 'no-store' } });
  }
  return json({ erreur: 'Vue inconnue.' }, 400);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  if (!(await admin(request, env))) return refus();
  const db = env.DB;
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  if (b.action === 'avancer') {
    const r = await avancerQuinteHisto(db, 8);
    return json({ ok: true, ...r, etat: await etatQuinteHisto(db) });
  }
  if (b.action === 'jour') {
    const jour = String(b.jour || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || jour < '2014-01-01' || jour > jourParis(0)) {
      return json({ erreur: 'Date invalide (depuis le 01/01/2014).' }, 400);
    }
    const r = await aspirerJour(db, jour);
    return json({ ok: true, ...r, etat: await etatQuinteHisto(db) });
  }
  if (b.action === 'recent') {
    // les 14 derniers jours finis, pour que l'outil reste à jour sans geste
    let courses = 0, quintes = 0;
    for (let i = 1; i <= 14; i++) {
      const jour = new Date(Date.now() - i * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
      try { const r = await aspirerJour(db, jour); courses += r.courses; quintes += r.quintes; } catch (e) { break; }
    }
    return json({ ok: true, courses, quintes, etat: await etatQuinteHisto(db) });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
