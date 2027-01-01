import { json, initDb, currentUser, noDb, pseudoAffiche } from '../../_auth.js';
import { initConcours, parisJour, bornesMois, bornesAnnee, classement, miseDu } from '../../_concours.js';
import { initMail, mailPret } from '../../_mail.js';

// Mon compte : pseudo, e-mail, date d'inscription, bilan au concours
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await initConcours(db); await initMail(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connecte-toi d\'abord.' }, 401);
  const r = await db.prepare('SELECT pseudo, email, created_at, email_verifie, info_ok FROM users WHERE id = ?').bind(u.id).first();
  const auj = parisJour();
  const [m1, m2] = bornesMois(auj);
  const prec = new Date(Date.UTC(+auj.slice(0,4), +auj.slice(5,7)-2, 15)).toISOString().slice(0,10);
  const [pm1, pm2] = bornesMois(prec), [a1, a2] = bornesAnnee(auj), [pa1, pa2] = bornesAnnee(String(+auj.slice(0,4)-1) + '-06-15');
  const periode = async (d1, d2) => { const C = await classement(db, d1, d2, true); const i = C.liste.findIndex((x) => x.id === u.id); const j = (C.nonClasses || []).findIndex((x) => x.id === u.id); const x = i >= 0 ? C.liste[i] : j >= 0 ? C.nonClasses[j] : null; return x ? { rang: i >= 0 ? i + 1 : null, sur: C.liste.length, joues: x.joues, jours: x.jours, mises: x.mises, gains: x.gains, net: x.net, min: C.min } : { rang: null, sur: C.liste.length, joues: 0, jours: C.jours.length, mises: 0, gains: 0, net: 0, min: C.min }; };
  const mois = await periode(m1, m2), moisPrecedent = await periode(pm1, pm2), annee = await periode(a1, a2), anneePrecedente = await periode(pa1, pa2);
  const jj = (await db.prepare(`SELECT p.date, p.gains FROM concours_pronos p JOIN concours_jours j ON j.date = p.date AND j.statut = 'calcule' WHERE p.user_id = ?`).bind(u.id).all()).results || [];
  const tot = { n: jj.length, g: jj.reduce((s, x) => s + (x.gains || 0), 0), m: jj.reduce((s, x) => s + miseDu(x.date), 0) };
  return json({
    pseudo: pseudoAffiche(r.pseudo), email: r.email, inscrit: r.created_at, emailVerifie: !!r.email_verifie, infoOk: !!r.info_ok, mailPret: mailPret(env),
    mois, moisPrecedent, annee, anneePrecedente, moisNom: m1.slice(0,7), moisPrecedentNom: pm1.slice(0,7), anneeNom: a1.slice(0,4), anneePrecedenteNom: pa1.slice(0,4),
    total: { joues: tot.n, gains: Math.round(tot.g * 100) / 100, misesJouees: Math.round(tot.m * 100) / 100 },
  });
}
