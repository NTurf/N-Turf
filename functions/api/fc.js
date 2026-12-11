import { json, initDb, currentUser, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { prepFc, infosCourse, nettoyer, espaces, STATUTS, MAX } from '../_fc.js';

// Fiches cheval (11/12/2026) — le modèle commun à toutes les fiches de pronostics du site
// GET ?qui=td:bruno|td:hippodrome|fanny  (ou ?pseudo=X pour la Vitrine) &jour=AAAA-MM-JJ &courses=R-C,R-C
//      → les fiches écrites ce jour-là + les infos PMU des courses demandées et de celles qui ont une fiche
// GET ?espaces=1                         → les rubriques où je peux écrire
// GET ?mes=1&qui=…&jour=…                → mes fiches du jour (formulaire)
// GET ?course=1&jour=…&r=…&c=…           → les partants d'une course (formulaire)
// POST {qui, jour, r, c, n, statut, com, pour, contre} · {action:'supprimer', qui, jour, r, c, n}
const isoOk = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '');
const jourFr = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const PRIVE = (qui) => qui === 'fanny' || qui === 'td:hippodrome'; // comme leurs pages : réservé aux membres connectés

async function base(env, request) {
  if (!env.DB) return { err: noDb() };
  const db = env.DB; await initDb(db); await preparer(db); await prepFc(db);
  return { db, u: await currentUser(db, request) };
}
const ligne = (x) => ({ qui: x.qui, r: x.r, c: x.c, n: x.n, nom: x.nom || '', statut: x.statut || '', com: x.com || '', pour: x.pour || '', contre: x.contre || '' });

async function infos(db, jour, cles) {
  const o = {};
  for (const k of [...new Set(cles)].slice(0, 30)) {
    const [r, c] = k.split('-').map(Number);
    try { const i = await infosCourse(db, jour, r, c); if (i) o[k] = i; } catch (e) { /* PMU indisponible : la fiche s'affiche sans ses infos */ }
  }
  return o;
}

export async function onRequestGet({ request, env }) {
  const { err, db, u } = await base(env, request); if (err) return err;
  const q = new URL(request.url).searchParams;
  const jour = isoOk(q.get('jour')) ? q.get('jour') : jourFr();

  if (q.get('espaces')) return json({ connecte: !!u, espaces: await espaces(db, u) });

  if (q.get('course')) {
    const R = +q.get('r'), C = +q.get('c');
    if (!u) return json({ erreur: 'Connecte-toi.' }, 401);
    const i = await infosCourse(db, jour, R, C).catch(() => null);
    return i ? json({ course: i }) : json({ erreur: 'Course introuvable au programme PMU.' }, 404);
  }

  if (q.get('mes')) {
    if (!u) return json({ erreur: 'Connecte-toi.' }, 401);
    const qui = q.get('qui') || '';
    if (!(await espaces(db, u)).some((e) => e.qui === qui)) return json({ erreur: 'Rubrique non autorisée.' }, 403);
    const L = ((await db.prepare('SELECT * FROM fc_fiches WHERE qui = ? AND jour = ? ORDER BY r, c, n').bind(qui, jour).all()).results || []).map(ligne);
    return json({ fiches: L });
  }

  let qui = q.get('qui') || '';
  if (q.get('pseudo')) {
    const m = await db.prepare('SELECT id FROM users WHERE pseudo = ? COLLATE NOCASE').bind(q.get('pseudo')).first();
    qui = m ? 'v:' + m.id : '';
  }
  if (!qui) return json({ fiches: [], infos: {} });
  if (PRIVE(qui) && !u) return json({ erreur: 'Réservé aux membres.' }, 401);
  const L = ((await db.prepare('SELECT * FROM fc_fiches WHERE qui = ? AND jour = ? ORDER BY r, c, n').bind(qui, jour).all()).results || []).map(ligne);
  const dem = String(q.get('courses') || '').split(',').filter((k) => /^\d+-\d+$/.test(k));
  return json({ jour, fiches: L, infos: await infos(db, jour, dem.concat(L.map((x) => x.r + '-' + x.c))) });
}

export async function onRequestPost({ request, env }) {
  const { err, db, u } = await base(env, request); if (err) return err;
  if (!u) return json({ erreur: 'Connecte-toi pour écrire tes fiches.' }, 401);
  let b; try { b = await request.json(); } catch (e) { return json({ erreur: 'Données illisibles.' }, 400); }
  const qui = String(b.qui || ''), jour = b.jour, R = +b.r, C = +b.c, N = +b.n;
  if (!(await espaces(db, u)).some((e) => e.qui === qui)) return json({ erreur: 'Rubrique non autorisée.' }, 403);
  if (!isoOk(jour) || !(R > 0) || !(C > 0) || !(N > 0 && N < 40)) return json({ erreur: 'Course ou cheval invalide.' }, 400);
  const adm = u.role === 'admin';
  // aujourd'hui ou demain (l'administrateur : tout jour), jusqu'au départ de la course
  if (!adm && ![jourFr(), jourFr(1)].includes(jour)) return json({ erreur: 'Seulement pour aujourd\'hui ou demain.' }, 400);
  const info = await infosCourse(db, jour, R, C).catch(() => null);
  if (!adm && info && info.heure && Date.now() > info.heure) return json({ erreur: 'La course est partie : la fiche ne peut plus être modifiée.' }, 400);

  if (b.action === 'supprimer') {
    await db.prepare('DELETE FROM fc_fiches WHERE qui = ? AND jour = ? AND r = ? AND c = ? AND n = ?').bind(qui, jour, R, C, N).run();
    return json({ ok: true });
  }
  const statut = STATUTS.includes(b.statut) ? b.statut : '';
  const com = nettoyer(b.com, MAX.com), pour = nettoyer(b.pour, MAX.pour), contre = nettoyer(b.contre, MAX.contre);
  if (com === null) return json({ erreur: 'Commentaire trop long (' + MAX.com + ' caractères au plus).' }, 400);
  if (pour === null || contre === null) return json({ erreur: '« Pour » ou « Contre » trop long (' + MAX.pour + ' caractères au plus).' }, 400);
  const nom = (info && info.partants && info.partants[N] && info.partants[N].nom) || String(b.nom || '').slice(0, 60);
  await db.prepare(`INSERT INTO fc_fiches (qui, jour, r, c, n, nom, statut, com, pour, contre, auteur_id, maj) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT (qui, jour, r, c, n) DO UPDATE SET nom = excluded.nom, statut = excluded.statut, com = excluded.com, pour = excluded.pour, contre = excluded.contre, auteur_id = excluded.auteur_id, maj = excluded.maj`)
    .bind(qui, jour, R, C, N, nom, statut, com, pour, contre, u.id).run();
  return json({ ok: true });
}
