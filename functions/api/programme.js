import { json, initDb, noDb, currentUser } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { PAYS, programmeInt, avancerInt, completerMusique, syntheseInt, preparerSyntheses } from '../_annuaire_int.js';
import { syntheseMembresInt } from '../_bilan_int.js';
import { synthesesOuvertes } from '../_acces.js';

// Programme du jour d'un pays étranger (05/12/2026), public, sans inscription
// GET ?pays=SE|FI&jour=AAAA-MM-JJ (par défaut aujourd'hui ; demain est toujours proposé)
const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const q = new URL(request.url).searchParams;
  const pays = String(q.get('pays') || '').toUpperCase();
  if (!PAYS[pays]) return json({ erreur: 'Pays inconnu.' }, 400);
  const jour = /^\d{4}-\d{2}-\d{2}$/.test(q.get('jour') || '') ? q.get('jour') : jourParis(0);
  // synthèse N-TURF d'une course (05/12/2026) : ?synthese=<rid>, calculée à la demande quand on ouvre la course
  if (q.get('synthese')) return json((await syntheseInt(db, pays, String(q.get('synthese')))) || { erreur: 'Course inconnue.' });
  // quelques courses lues à chaque visite : le programme se complète tout seul (partants, puis arrivées)
  try { await avancerInt(db, pays, 4); } catch (e) { /* ATG indisponible : on montre ce qu'on a */ }
  try { await completerMusique(db, pays, 2, jour); } catch (e) { /* on complétera à la prochaine visite */ }
  try { await preparerSyntheses(db, pays, 1); } catch (e) { /* synthèses à venir : à la prochaine visite */ }
  const out = await programmeInt(db, pays, jour);
  // répartition simple gagnant 20 € sur les 3 premiers de la synthèse (05/12/2026, comme la France) : données du bilan
  try {
    const B = {}; for (const x of (await db.prepare("SELECT rid, sel, sg, cotes, np, arr FROM ai_bilan WHERE pays = ? AND jour = ? AND etat = 'fini'").bind(pays, jour).all()).results || []) B[x.rid] = { sel: JSON.parse(x.sel), sg: JSON.parse(x.sg), cotes: JSON.parse(x.cotes), np: JSON.parse(x.np), arr: JSON.parse(x.arr) };
    for (const r of out.reunions) for (const c of r.courses) if (B[c.rid]) c.rep = B[c.rid];
  } catch (e) { /* pas encore de bilan */ }
  // synthèse des membres (Balançoire à l'étranger) : participants du jour, administrateur et modérateurs (même règle que la France)
  try {
    const u = await currentUser(db, request);
    if (await synthesesOuvertes(db, u, jour)) {
      const rids = out.reunions.flatMap((r) => r.courses.map((c) => c.rid)).filter(Boolean);
      const M = await syntheseMembresInt(db, rids);
      for (const r of out.reunions) for (const c of r.courses) if (M[c.rid] && M[c.rid].sel.length) c.membres = M[c.rid];
    }
  } catch (e) { /* pas de synthèse des membres */ }
  return json(out);
}
