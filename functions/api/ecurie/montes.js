import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { peutBanc } from '../../_banc.js';
import { preparer } from '../../_pmu.js';
import { prepEcurie, accesJeu } from '../../_ecurie.js';
import { jourParis } from '../../_acces.js';
import { prepMonte, programme, postuler, retirer, regler, etat, payerPrimesOr, figerCoeursJoueurs, faireForme, ecrireRecitMonte, MAX_JOUR, PART } from '../../_monte.js';

// Racing Life (20/12/2026) — 🏇 le métier de jockey / driver
async function base(env, request) {
  if (!env.DB) return { r: noDb() };
  const db = env.DB;
  await initDb(db);
  let dejaPret = false;
  try { dejaPret = !!(await db.prepare("SELECT 1 FROM ec_meta WHERE cle = 'prep_montes_v1'").first()); } catch (e) {}
  if (!dejaPret) {
    await Promise.all([preparer(db), prepEcurie(db), prepMonte(db)]);
    try { await db.prepare("INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES ('prep_montes_v1', '1')").run(); } catch (e) {}
  }
  const u = await currentUser(db, request);
  if (!u) return { r: json({ erreur: 'connexion' }, 401) };
  let testeur = false; try { testeur = await peutBanc(db, u); } catch (e) {}
  if (!(await accesJeu(db, u, testeur))) return { r: json({ erreur: 'Racing Life n\'est pas encore ouvert.' }, 403) };
  const ecurie = !!(await db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(u.id).first());
  return { db, u, ecurie };
}

export async function onRequestGet({ request, env, waitUntil }) {
  const b = await base(env, request); if (b.r) return b.r;
  const sp = new URL(request.url).searchParams;
  // hier aussi (28/12/2026, Bruno) : revoir après coup les montes des autres joueurs
  const jours = [jourParis(-1), jourParis(0), jourParis(1)];
  const iso = jours.includes(sp.get('jour')) ? sp.get('jour') : jours[1];
  // 02/01/2027 (Bruno) : règlements en arrière-plan, la page des montes s'affiche d'abord.
  const fond = (async () => {
    try { await regler(b.db); } catch (e) {}
    try { await figerCoeursJoueurs(b.db); } catch (e) {}
    try { await payerPrimesOr(b.db); } catch (e) {}
  })();
  if (waitUntil) waitUntil(fond);
  let P = { reunions: [], reunion: null, courses: [] }, erreurPmu = false;
  try { P = await programme(b.db, iso, parseInt(sp.get('r') || '0', 10)); } catch (e) { erreurPmu = true; }
  const E = await etat(b.db, b.u.id, iso, P.reunion);
  return json({ jour: iso, jours, ecurie: b.ecurie, part: PART, maintenant: Date.now(), erreurPmu, ...P, ...E, max: MAX_JOUR });
}

export async function onRequestPost({ request, env }) {
  const b = await base(env, request); if (b.r) return b.r;
  let d; try { d = await request.json(); } catch (e) { return json({ erreur: 'Demande illisible.' }, 400); }
  const r = d.action === 'rendre' ? await retirer(b.db, b.u.id, d) : d.action === 'recit_monte' ? await ecrireRecitMonte(b.db, b.u.id, d) : (d.action === 'forme' || d.action === 'forme-alerte' || d.action === 'rappel-tm-vu') ? await faireForme(b.db, b.u.id, d) : await postuler(b.db, b.u.id, d);
  return json(r, r.erreur ? 400 : 200);
}
