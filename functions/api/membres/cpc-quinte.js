import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { preparer, trouverReunion, norm } from '../../_pmu.js';
import { prog } from '../../_jeu.js';

// 13/12/2026 : la synthèse du course par course (journaux) pour la course du Quinté+ du jour,
// affichée sur la page Pronos Quinté+ à côté de la synthèse N-TURF du Quinté+, pour comparer.
// GET ?jour=AAAA-MM-JJ  →  { jour, r, c, hippo, synthese:[…] } ou { synthese: null }
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Réservé aux membres.' }, 401);
  const jour = (new URL(request.url).searchParams.get('jour') || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return json({ erreur: 'jour ?' }, 400);
  try {
    const p = await prog(db, jour);
    const reus = (p && p.programme && p.programme.reunions) || [];
    let R = null, C = null, hippo = '';
    for (const r of reus) for (const c of r.courses || []) {
      if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) { R = r.numOfficiel; C = c.numOrdre; hippo = (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || ''; }
    }
    if (!R) return json({ jour, synthese: null });
    const fr = jour.slice(8, 10) + '/' + jour.slice(5, 7) + '/' + jour.slice(0, 4);
    let cpc = await lireContenu(db, 'cpc-' + jour);
    if (!(cpc && Array.isArray(cpc.reunions))) { const x = await lireContenu(db, 'cpc'); cpc = x && x.date === fr && Array.isArray(x.reunions) ? x : null; }
    if (!cpc) return json({ jour, r: R, c: C, hippo, synthese: null });
    for (const re of cpc.reunions) {
      const pr = trouverReunion(reus, norm(re.brut || re.hippodrome), re.nom);
      if (!pr || pr.numOfficiel !== R) continue;
      const c = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === C);
      if (c && Array.isArray(c.synthese) && c.synthese.length) return json({ jour, r: R, c: C, hippo, synthese: c.synthese.slice(0, 8).map(Number) });
    }
    return json({ jour, r: R, c: C, hippo, synthese: null });
  } catch (e) { return json({ erreur: 'indisponible' }, 502); }
}
