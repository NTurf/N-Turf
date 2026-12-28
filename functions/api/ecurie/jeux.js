import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { peutBanc } from '../../_banc.js';
import { preparer } from '../../_pmu.js';
import { prepEcurie, accesJeu } from '../../_ecurie.js';
import { joueurTM, initConcours } from '../../_concours.js';
import { jourParis } from '../../_acces.js';
import { prepCdj, jourParDefaut, reglerJour, reglerRetard, courses, choisir, retirer, etat, payerPodiums, MISE, MALUS, MISE_JOUR, MISE_COURSE, MIN_COURSES, COEF } from '../../_cdj.js';

// Turf Manager (20/12/2026) — ⭐ Le cheval du jour et 🎯 Un cheval par course, sur la réunion 1.
async function base(env, request) {
  if (!env.DB) return { r: noDb() };
  const db = env.DB;
  await initDb(db); await preparer(db); await prepEcurie(db); await prepCdj(db); await initConcours(db);
  const u = await currentUser(db, request);
  if (!u) return { r: json({ erreur: 'connexion', message: 'Connectez-vous à N-TURF pour jouer.' }, 401) };
  let testeur = false; try { testeur = await peutBanc(db, u); } catch (e) {}
  if (!(await accesJeu(db, u, testeur))) return { r: json({ erreur: 'Turf Manager n\'est pas encore ouvert.' }, 403) };
  return { db, u, tm: await joueurTM(db, u) };
}

export async function onRequestGet({ request, env }) {
  const b = await base(env, request); if (b.r) return b.r;
  const q = new URL(request.url).searchParams.get('jour');
  const jours = [jourParis(0), jourParis(1)];
  const iso = jours.includes(q) || (b.u.role === 'admin' && /^\d{4}-\d{2}-\d{2}$/.test(q || '')) ? q : await jourParDefaut(b.db);
  try { await reglerRetard(b.db); } catch (e) {}
  try { await payerPodiums(b.db); } catch (e) {}
  // 28/12/2026 (Bruno) : on règle toujours aujourd'hui, même quand la page ouvre sur demain
  // (une heure avant la dernière course, le jour proposé bascule) — sinon les résultats du jour
  // restaient « en attente » alors qu'ils étaient tombés.
  try { await reglerJour(b.db, jourParis(0)); } catch (e) {}
  if (iso < jourParis(0)) { try { await reglerJour(b.db, iso); } catch (e) {} }
  let C = { hippo: null, courses: [] }, erreurPmu = false;
  try { C = await courses(b.db, iso); } catch (e) { erreurPmu = true; }
  const E = await etat(b.db, b.u.id, iso, C);
  return json({ jour: iso, jours, tm: b.tm, mise: MISE, malus: MALUS, miseJour: MISE_JOUR, miseCourse: MISE_COURSE, minCourses: MIN_COURSES, coef: COEF, maintenant: Date.now(), erreurPmu, hippo: C.hippo, courses: C.courses, ...E });
}

export async function onRequestPost({ request, env }) {
  const b = await base(env, request); if (b.r) return b.r;
  if (!b.tm) return json({ erreur: 'Pour jouer, il faut posséder au moins un cheval ou une part dans Turf Manager.' }, 403);
  let d; try { d = await request.json(); } catch (e) { return json({ erreur: 'Demande illisible.' }, 400); }
  if (d.action === 'retirer') { const r = await retirer(b.db, b.u.id, d); return json(r, r.erreur ? 400 : 200); }
  if (![jourParis(0), jourParis(1)].includes(String(d.jour || ''))) return json({ erreur: 'On ne joue que la réunion 1 d\'aujourd\'hui ou de demain.' }, 400);
  let C; try { C = await courses(b.db, String(d.jour || '')); } catch (e) { return json({ erreur: 'Le programme du PMU ne répond pas, réessayez dans un instant.' }, 502); }
  const r = await choisir(b.db, b.u.id, d, C);
  return json(r, r.erreur ? 400 : 200);
}
