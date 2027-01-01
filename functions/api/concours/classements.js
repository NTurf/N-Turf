import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { synthesesOuvertes, jourParis } from '../../_acces.js';
import { initConcours, calculerSiPret, parisJour, isoVersFr, bornesSemaine, bornesMois, bornesAnnee, classement, classementJour, dernierJourCalcule, joueurTM } from '../../_concours.js';

// Les trois podiums : du jour, de la semaine (lundi-dimanche), Globe de Cristal (mois). Visibles de tous.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await initConcours(db);
  const auj = parisJour();
  try { await calculerSiPret(db, auj); } catch (e) {}
  const u = await currentUser(db, request);
  // Niveaux d'accès (04/12/2026) : les classements sont réservés aux participants du jour.
  // Exception : les podiums de la page d'accueil (?accueil=1), vitrine du concours, restent visibles de tous.
  const sp = new URL(request.url).searchParams, accueil = sp.get('accueil') === '1';
  // 20/12/2026 : ?salle=tm → classements du concours de Turf Manager, visibles des joueurs de Turf Manager
  const salle = sp.get('salle') === 'tm' ? 'tm' : 'pro';
  if (salle === 'tm' ? !(await joueurTM(db, u)) : (!accueil && !(await synthesesOuvertes(db, u, jourParis(1))))) return json({ verrou: true, connecte: !!u });
  const dj = await dernierJourCalcule(db);
  const [a1, a2] = bornesAnnee(auj), [pa1, pa2] = bornesAnnee(String(+auj.slice(0, 4) - 1) + '-01-01');
  const [bs1, bs2] = bornesSemaine(auj), [m1, m2] = bornesMois(auj);
  const prec = new Date(Date.UTC(+auj.slice(0, 4), +auj.slice(5, 7) - 2, 15)).toISOString().slice(0, 10);
  const [pm1, pm2] = bornesMois(prec);
  // La semaine est coupée au mois et à l'année : chaque bilan repart à zéro.
  const debutPeriode = m1 > a1 ? m1 : a1;
  const s1 = bs1 < debutPeriode ? debutPeriode : bs1, s2 = bs2 > a2 ? a2 : bs2;
  const sem = await classement(db, s1, s2, false, salle);
  const mois = await classement(db, m1, m2, true, salle);
  const moisPrecedent = await classement(db, pm1, pm2, true, salle);
  const annee = await classement(db, a1, a2, true, salle, 10);
  const anneePrecedente = await classement(db, pa1, pa2, true, salle, 10);
  const jour = dj ? await classementJour(db, dj, salle) : [];
  const restants = Math.max(0, Math.round((Date.UTC(...m2.split('-').map((x, i) => i === 1 ? x - 1 : +x)) - Date.UTC(...auj.split('-').map((x, i) => i === 1 ? x - 1 : +x))) / 86400000) + 1);
  const moi = (L) => (u ? L.find((x) => x.id === u.id) || null : null);
  const sansId = (L) => L.map(({ id, ...r }) => r);
  return json({
    jour: { date: dj, dateFr: dj ? isoVersFr(dj) : null, liste: sansId(jour), moi: moi(jour) },
    semaine: { du: isoVersFr(s1), au: isoVersFr(s2), jours: sem.jours.length, liste: sansId(sem.liste), nonClasses: sansId(sem.nonClasses || []), min: sem.min, moi: moi(sem.liste) || moi(sem.nonClasses || []) },
    globe: { mois: m1.slice(0, 7), du: isoVersFr(m1), au: isoVersFr(m2), restants, jours: mois.jours.length, liste: sansId(mois.liste), nonClasses: sansId(mois.nonClasses || []), min: mois.min, moi: moi(mois.liste) || moi(mois.nonClasses || []) },
    moisPrecedent: { mois: pm1.slice(0, 7), du: isoVersFr(pm1), au: isoVersFr(pm2), jours: moisPrecedent.jours.length, liste: sansId(moisPrecedent.liste), nonClasses: sansId(moisPrecedent.nonClasses || []), min: moisPrecedent.min, moi: moi(moisPrecedent.liste) || moi(moisPrecedent.nonClasses || []) },
    annee: { annee: a1.slice(0, 4), du: isoVersFr(a1), au: isoVersFr(a2), jours: annee.jours.length, liste: sansId(annee.liste), nonClasses: sansId(annee.nonClasses || []), min: annee.min || 10, moi: moi(annee.liste) || moi(annee.nonClasses || []) },
    anneePrecedente: { annee: pa1.slice(0, 4), du: isoVersFr(pa1), au: isoVersFr(pa2), jours: anneePrecedente.jours.length, liste: sansId(anneePrecedente.liste), nonClasses: sansId(anneePrecedente.nonClasses || []), min: anneePrecedente.min || 10, moi: moi(anneePrecedente.liste) || moi(anneePrecedente.nonClasses || []) },
  });
}
