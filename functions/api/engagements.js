import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { prepChevaux } from '../_chevaux.js';
import { ficheAJour } from '../_ecurie.js';
import { prepCal, remplirCal, coursesPossibles, SEMAINES } from '../_engagements.js';

// Simulateur d'engagements (19/12/2026). Public.
//   GET ?suggest=début&d=Trot|Galop → noms de chevaux
//   GET ?nom=…&d=Trot|Galop → courses des 6 prochaines semaines (simulées d'après l'an dernier) dont il remplit les conditions
//   restants > 0 : le calendrier se construit encore (la page rappelle l'adresse jusqu'à 0)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepChevaux(db); await prepCal(db);
  const q = new URL(request.url).searchParams;
  const fam = q.get('d') === 'Galop' ? 'Galop' : 'Trot';
  if (q.has('suggest')) {
    const m = String(q.get('suggest') || '').trim().toUpperCase().replace(/[%_]/g, '').slice(0, 40);
    if (m.length < 2) return json({ chevaux: [] });
    const r = await db.prepare("SELECT nom FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom LIKE ? ORDER BY gains DESC LIMIT 15").bind(fam, m + '%').all();
    return json({ chevaux: (r.results || []).map((x) => x.nom) });
  }
  const nom = String(q.get('nom') || '').trim().toUpperCase().slice(0, 60);
  if (!nom) return json({ erreur: 'Indiquez le nom du cheval.' }, 400);
  const f0 = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(fam, nom).first();
  if (!f0) return json({ erreur: 'Cheval introuvable : il doit avoir couru en France récemment (' + fam.toLowerCase() + ').' }, 404);
  const f = await ficheAJour(db, f0);
  let restants = 0;
  try { restants = (await remplirCal(db, 2)).restants; } catch (e) { restants = 1; }
  const courses = await coursesPossibles(db, f);
  return json({ cheval: { nom: f.nom, fam: f.fam, age: f.age, sexe: f.sexe, gains: f.gains, victoires: f.victoires, entr: f.entr },
    semaines: SEMAINES, restants, courses });
}
