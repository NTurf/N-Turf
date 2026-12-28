// Alertes des joueurs (19/12/2026) — voir functions/_alertes.js
// GET ?n=1            : nombre d'alertes nouvelles (pastille 🔔) et nombre de suivis
// GET                 : mes suivis et mes alertes (les alertes affichées passent en « vues »)
// POST {action:'suivre', type, nom}  ·  POST {action:'retirer', id}
import { json, initDb, currentUser, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { initAlertes, avancer, hitsDuSuivi, alertesDe, nonVus, cleDe, jourParis, TYPES, MAX_SUIVIS } from '../_alertes.js';
import { alertesDiscussion, discussionVue } from '../_discussion_course.js';

async function suivisDe(db, uid) {
  return ((await db.prepare('SELECT id, type, nom FROM al_suivis WHERE user_id = ? ORDER BY type, nom').bind(uid).all()).results || []).map((s) => ({ ...s, typeNom: TYPES[s.type] }));
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await initAlertes(db);
  const u = await currentUser(db, request);
  if (!u) return json({ connecte: false });
  try { await avancer(db); } catch (e) { /* on avancera au prochain appel */ }
  const q = new URL(request.url).searchParams;
  // chevaux suivis (cloches 🔔 des listes de partants) : leurs clés de recherche
  if (q.get('chevaux')) {
    const L = (await db.prepare("SELECT cle FROM al_suivis WHERE user_id = ? AND type = 'cheval'").bind(u.id).all()).results || [];
    // chevaux qui courent aujourd'hui ou demain parmi mes alertes (cloche rouge) ; les autres suivis restent discrets
    const C = (await db.prepare(`SELECT DISTINCT p.cheval FROM al_hits h JOIN al_partants p ON p.jour = h.jour AND p.r = h.r AND p.c = h.c AND p.num = h.num
      WHERE h.user_id = ? AND h.jour >= ? AND p.np = 0 AND p.place IS NULL`).bind(u.id, jourParis(0)).all()).results || [];
    return json({ connecte: true, chevaux: L.map((x) => x.cle), courent: C.map((x) => cleDe('cheval', x.cheval)) });
  }
  if (q.get('n')) {
    const s = await db.prepare('SELECT COUNT(*) AS n FROM al_suivis WHERE user_id = ?').bind(u.id).first();
    // Bruno et les modérateurs : la cloche prévient aussi des nouveaux messages
    // des mini discussions de course, sans validation à faire.
    let disc = 0; try { disc = (await alertesDiscussion(db, u)).n; } catch (e) { /* discussion pas encore créée */ }
    return json({ connecte: true, n: (await nonVus(db, u.id)) + disc, discussions: disc, suivis: (s && s.n) || 0 });
  }
  const alertes = await alertesDe(db, u.id);
  await db.prepare('UPDATE al_hits SET vu = 1 WHERE user_id = ? AND vu = 0').bind(u.id).run();
  let discussions = [];
  try { discussions = (await alertesDiscussion(db, u)).messages; await discussionVue(db, u); } catch (e) { /* discussion pas encore créée */ }
  return json({ connecte: true, suivis: await suivisDe(db, u.id), alertes, discussions, types: TYPES });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await initAlertes(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connectez-vous pour créer vos alertes.' }, 401);
  let b = {}; try { b = await request.json(); } catch (e) { b = {}; }
  if (b.action === 'suivre') {
    const type = String(b.type || '');
    const nom = String(b.nom || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!TYPES[type]) return json({ erreur: 'Choisissez ce que vous suivez.' }, 400);
    const cle = cleDe(type, nom);
    if (cle.replace(/ /g, '').length < 3) return json({ erreur: 'Écrivez le nom (3 lettres au moins).' }, 400);
    const n = await db.prepare('SELECT COUNT(*) AS n FROM al_suivis WHERE user_id = ?').bind(u.id).first();
    if (n && n.n >= MAX_SUIVIS) return json({ erreur: 'Vous suivez déjà ' + MAX_SUIVIS + ' noms : retirez-en un avant d\'en ajouter.' }, 400);
    const deja = await db.prepare('SELECT id FROM al_suivis WHERE user_id = ? AND type = ? AND cle = ?').bind(u.id, type, cle).first();
    if (!deja) {
      await db.prepare('INSERT INTO al_suivis (user_id, type, nom, cle) VALUES (?, ?, ?, ?)').bind(u.id, type, nom, cle).run();
      await hitsDuSuivi(db, { user_id: u.id, type, nom, cle });
    }
    return json({ ok: true, deja: !!deja, suivis: await suivisDe(db, u.id) });
  }
  // cloche d'un cheval : suivi ↔ plus suivi (19/12/2026)
  if (b.action === 'basculer') {
    const nom = String(b.nom || '').replace(/\s+/g, ' ').trim().slice(0, 80), cle = cleDe('cheval', nom);
    if (cle.length < 2) return json({ erreur: 'Cheval inconnu.' }, 400);
    const deja = await db.prepare("SELECT id, nom FROM al_suivis WHERE user_id = ? AND type = 'cheval' AND cle = ?").bind(u.id, cle).first();
    if (deja) {
      await db.batch([db.prepare('DELETE FROM al_suivis WHERE id = ?').bind(deja.id),
        db.prepare("DELETE FROM al_hits WHERE user_id = ? AND type = 'cheval' AND nom = ? AND jour >= ?").bind(u.id, deja.nom, jourParis(0))]);
      return json({ ok: true, suivi: false });
    }
    const n = await db.prepare('SELECT COUNT(*) AS n FROM al_suivis WHERE user_id = ?').bind(u.id).first();
    if (n && n.n >= MAX_SUIVIS) return json({ erreur: 'Vous suivez déjà ' + MAX_SUIVIS + ' noms : retirez-en un dans « Mes alertes ».' }, 400);
    await db.prepare("INSERT INTO al_suivis (user_id, type, nom, cle) VALUES (?, 'cheval', ?, ?)").bind(u.id, nom, cle).run();
    await hitsDuSuivi(db, { user_id: u.id, type: 'cheval', nom, cle });
    return json({ ok: true, suivi: true });
  }
  if (b.action === 'retirer') {
    const s = await db.prepare('SELECT id, type, nom FROM al_suivis WHERE id = ? AND user_id = ?').bind(Number(b.id) || 0, u.id).first();
    if (s) {
      await db.batch([db.prepare('DELETE FROM al_suivis WHERE id = ?').bind(s.id),
        db.prepare('DELETE FROM al_hits WHERE user_id = ? AND type = ? AND nom = ? AND jour >= ?').bind(u.id, s.type, s.nom, jourParis(0))]);
    }
    return json({ ok: true, suivis: await suivisDe(db, u.id) });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
