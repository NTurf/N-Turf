import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { prepEcurie, calculJour } from '../../_ecurie.js';
import { initConcours, calculerSiPret } from '../../_concours.js';
import { prepCdj, podiums, payerPodiums, reglerRetard, PODIUM, TITRES } from '../../_cdj.js';
import { jourParis } from '../../_acces.js';
import { prepMonte, classementsOr, classementsOrMois, payerPrimesOr, regler as reglerMontes, PRIMES_OR_MOIS, PRIMES_OR_ANNEE } from '../../_monte.js';

// Turf Manager — les podiums du mois (21/12/2026, Bruno) : un par concours, visibles de tous
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await preparer(db); await prepEcurie(db); await prepCdj(db); await initConcours(db); await prepMonte(db);
  // 01/01/2027 : régler décembre avant de payer ses podiums et primes, jamais l'inverse.
  try { await calculJour(db); } catch (e) {}
  try { const hier = new Date(Date.now() - 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }); await calculerSiPret(db, hier); } catch (e) {}
  try { await reglerRetard(db); } catch (e) {}
  try { await reglerMontes(db); } catch (e) {}
  try { await payerPodiums(db); } catch (e) {}
  try { await payerPrimesOr(db); } catch (e) {}
  const q = new URL(request.url).searchParams.get('mois');
  const mois = /^\d{4}-\d{2}$/.test(q || '') ? q : jourParis(0).slice(0, 7);
  const u = await currentUser(db, request);
  const P = await podiums(db, mois);
  const net = (L) => L.map((x) => { const y = { ...x, moi: !!(u && x.uid === u.id) }; delete y.uid; return y; });
  const t = new Date(mois + '-01T12:00:00Z'); t.setUTCDate(0); const prec = t.toISOString().slice(0, 7);
  let or = null;
  try {
    const O = await classementsOr(db, mois.slice(0, 4));
    const OM = await classementsOrMois(db, mois);
    or = { annee: O.annee, inconnues: O.inconnues, primesAnnee: PRIMES_OR_ANNEE, cravache: net(O.cravache), sulky: net(O.sulky), etrier: net(O.etrier),
      mois: { mois, primes: PRIMES_OR_MOIS, cravache: net(OM.cravache), sulky: net(OM.sulky), etrier: net(OM.etrier) } };
  } catch (e) {}
  return json({ mois, or, prec: prec >= '2026-12' ? prec : null, suiv: mois < jourParis(0).slice(0, 7) ? (() => { const s = new Date(mois + '-28T12:00:00Z'); s.setUTCDate(s.getUTCDate() + 7); return s.toISOString().slice(0, 7); })() : null,
    primes: PODIUM, titres: TITRES, quinte: net(P.quinte), jour: net(P.jour), course: net(P.course) });
}
