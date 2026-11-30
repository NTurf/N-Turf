import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { BASE, lotCache } from '../../_pmu.js';
import { initTd, contributeur, programme, resoudre, auj, demain, CHARTE, PARIS, extrasResultats, bilanExtrasBruno } from '../../_td.js';

// Le Ticket du jour d'une date : programme (réunions, courses), publications de chaque contributeur, résultats
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await initTd(db);
  const u = await currentUser(db, request);
  // visiteur non connecté : il voit le Ticket du jour de Bruno (choix du 30/11/2026), les autres restent réservés aux membres
  const visiteur = !u;
  const q = new URL(request.url).searchParams.get('date');
  const today = auj();
  // tickets N-TURF publiés pour une journée à venir (fichier du lendemain déjà publié) : la page s'ouvre sur cette journée
  const tPub = await lireContenu(db, 'tickets');
  const isoPub = tPub && /^\d{2}\/\d{2}\/\d{4}$/.test(tPub.date || '') ? tPub.date.split('/').reverse().join('-') : null;
  const defaut = isoPub && isoPub > today && tPub.tickets && tPub.tickets.length ? isoPub : today;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(q || '') ? q : defaut;
  let P = [], erreurPmu = false;
  try { P = await programme(db, iso); } catch (e) { erreurPmu = true; }
  try { await resoudre(db, iso, P); } catch (e) {}
  const admin = !!u && u.role === 'admin';
  const pubs = ((await db.prepare(`SELECT id, r, c, hippodrome, course, auteur_id, signature, type, chevaux, ticket, cout, joue, commentaire, cree, supprime, motif, resultat
    FROM td_pubs WHERE date = ? ${admin ? '' : 'AND supprime = 0'} ORDER BY r, c, id`).bind(iso).all()).results || []).filter((p) => !visiteur || /bruno/i.test(p.signature || ''));
  const avecPubs = new Set(pubs.map((p) => p.r));
  // le nom des chevaux de chaque course où il y a une publication (affiché à côté des numéros)
  const noms = {};
  try {
    const d = iso.split('-').reverse().join(''), cles = [...new Set(pubs.map((p) => `${p.r}-${p.c}`))];
    const L = await lotCache(db, cles.map((k) => { const [r, c] = k.split('-'); return { cle: `tdpart-${d}-R${r}C${c}`, url: `${BASE}/${d}/R${r}/C${c}/participants`, ttl: () => 3600 }; }));
    for (const k of cles) { const [r, c] = k.split('-'), x = L.get(`tdpart-${d}-R${r}C${c}`), o = {}; for (const h of (x && x.participants) || []) o[h.numPmu] = h.nom; noms[k] = o; }
  } catch (e) {}
  const jours = ((await db.prepare('SELECT DISTINCT date FROM td_pubs WHERE supprime = 0 ORDER BY date DESC LIMIT 120').all()).results || []).map((x) => x.date);
  // les journées qui ont des tickets N-TURF du Quinté+ apparaissent aussi dans la liste des dates
  const jt = ((await db.prepare("SELECT cle FROM contenu WHERE cle >= 'tickets-2000' AND cle < 'tickets-3000' ORDER BY cle DESC LIMIT 120").all()).results || []).map((x) => x.cle.slice(8));
  for (const j of jt) if (!jours.includes(j)) jours.push(j);
  if (!jours.includes(today)) jours.push(today);
  if (!jours.includes(iso)) jours.push(iso);
  if (!jours.includes(demain())) jours.push(demain()); // pour préparer la journée de demain
  jours.sort().reverse();
  const anciens = (await lireContenu(db, 'tickets-' + iso)) || null; // tickets N-TURF du Quinté+ (fichier)
  // cheval du jour, reports et texte publiés avec les tickets (Administration > Tickets du jour)
  let extras = null; try { extras = anciens ? await extrasResultats(db, iso, anciens.extras) : null; } catch (e) { extras = null; }
  const c = u ? await contributeur(db, u) : null;
  let bilanBruno = null; try { bilanBruno = await bilanExtrasBruno(db); } catch (e) { bilanBruno = null; }
  return json({
    date: iso, aujourdhui: today, publiable: [today, demain()], maintenant: Date.now(), erreurPmu, jours, charte: CHARTE, parisTous: PARIS,
    visiteur, moi: { id: u ? u.id : 0, admin, contributeur: c ? { signature: c.signature, droits: c.droits, accepte: !!c.accepte } : null },
    reunions: P.filter((r) => r.france || avecPubs.has(r.r)),
    pubs: pubs.map((p) => ({ ...p, noms: noms[`${p.r}-${p.c}`] || {}, chevaux: p.chevaux ? JSON.parse(p.chevaux) : null, ticket: p.ticket ? JSON.parse(p.ticket) : null, resultat: p.resultat ? JSON.parse(p.resultat) : null, moi: !!u && p.auteur_id === u.id })),
    anciens: anciens && anciens.tickets && anciens.tickets.length ? anciens : null,
    extras, bilanBruno,
  });
}
