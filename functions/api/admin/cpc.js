import { json, initDb, currentUser, peutPublier, ecrireContenu, noDb } from '../../_auth.js';
import { BASE, norm, cache, get, preparer, trouverReunion } from '../../_pmu.js';
import { enrichirCpc } from '../../_cpc.js';
import { figerMarqueurs } from '../../_banc_marqueurs.js';
import { figerChevalJour } from '../../_cheval_jour.js';

// Nom d'hippodrome du PMU mis en forme : « BEAUMONT DE LOMAGNE » -> « Beaumont de Lomagne »
function joliNom(s) {
  return String(s || '').toLowerCase().replace(/(^|[\s-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Du|Des|La|Le|Les|Sur|En|Et|D'|L')\b/g, (m) => m.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
}

// Une faute de frappe dans un nom d'hippodrome du fichier (« Laumagne » pour « Lomagne ») est corrigée
// d'après le programme du PMU, pour que partants, cœurs, arrivées et rapports s'y rattachent partout.
async function corrigerNoms(db, d, introuvables = []) {
  const m = String(d.date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return [];
  await preparer(db);
  const dp = m[1] + m[2] + m[3];
  const prog = await cache(db, 'prog-' + dp, 60, () => get(`${BASE}/${dp}`));
  const reunions = (prog && prog.programme && prog.programme.reunions) || [];
  const faits = [];
  for (const r of d.reunions) {
    const nom = r.brut || r.hippodrome;
    const reu = trouverReunion(reunions, nom, r.nom); // « Réunion 5 » du fichier : dernier recours
    if (!reu || !reu.hippodrome) { if (reunions.length) introuvables.push(nom); continue; }
    const a = norm(reu.hippodrome.libelleCourt), b = norm(reu.hippodrome.libelleLong), h = norm(nom);
    if (h && ((a && (a.includes(h) || h.includes(a))) || (b && (b.includes(h) || h.includes(b))))) continue; // nom déjà bon
    const juste = joliNom(reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong);
    faits.push(nom + ' → ' + juste);
    r.hippodrome = juste; r.brut = juste;
  }
  return faits;
}

// Réception du course par course lu dans le fichier Excel (administrateur seulement)
export async function onRequestPost({ request, env }) {
  // ?attente=1 : journée du lendemain préparée à l'avance, publiée seulement quand Bruno bascule
  const attente = new URL(request.url).searchParams.get('attente') === '1';
  // ?prive=1 : fichier absorbé dès le dépôt (27/12/2026). La journée (aujourd'hui
  // comme demain, feuille Saisie Demain) est enregistrée en privé, sans rien
  // publier : la sélection affinée sort tout seule dans le course par course
  // historique privé (Quinté en 8 chevaux, autres courses en 5), sans geste
  // en plus pour Bruno.
  const prive = new URL(request.url).searchParams.get('prive') === '1';
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  let d;
  try { d = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  if (JSON.stringify(d).length > 300000) return json({ erreur: 'Données trop volumineuses.' }, 400);
  if (!d || !Array.isArray(d.reunions)) return json({ erreur: 'Aucune réunion.' }, 400);
  let corrections = []; const introuvables = [];
  try { corrections = await corrigerNoms(env.DB, d, introuvables); } catch (e) { corrections = []; } // le PMU ne répond pas : on publie tel quel
  // Enrichissement automatique (25/12/2026) : le site complète partants, cotes figées avant le départ,
  // drivers, entraîneurs… depuis les données déjà aspirées. Aucun geste en plus pour Bruno.
  let enrichissement = { enrichies: 0, cotes: 0 };
  try { enrichissement = await enrichirCpc(env.DB, d); } catch (e) { enrichissement = { enrichies: 0, cotes: 0 }; }
  // Banc d'essai : les marqueurs du suivi gelé se figent à la publication, avant le départ, sans geste en plus
  try { await figerMarqueurs(env.DB, d); } catch (e) { /* le banc les figera à son ouverture */ }
  if (prive) {
    const iso = /^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '') ? d.date.split('/').reverse().join('-') : '';
    if (!iso) return json({ erreur: 'Date du fichier illisible.' }, 400);
    await ecrireContenu(env.DB, 'cpc_prive-' + iso, d);
    // 28/12/2026 (Bruno : pronos insérés la veille, absents le lendemain) :
    // déposer le fichier suffit. Aujourd'hui se publie tout de suite, demain
    // se met en attente tout seul et basculera demain matin sans geste en plus.
    const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
    const dem = new Date(Date.now() + 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
    let publie = false, attenteAuto = false;
    if (iso === auj) {
      await ecrireContenu(env.DB, 'cpc', d);
      await ecrireContenu(env.DB, 'cpc-' + iso, d);
      try { await figerChevalJour(env.DB, iso); } catch (e) { /* la page Ticket le figera avant le départ */ }
      publie = true;
    } else if (iso === dem) {
      await ecrireContenu(env.DB, 'cpc_attente', d);
      attenteAuto = true;
    }
    return json({ ok: true, prive: true, publie, attenteAuto, date: d.date, corrections, introuvables, enrichissement });
  }
  if (attente) { await ecrireContenu(env.DB, 'cpc_attente', d); return json({ ok: true, attente: true, corrections, introuvables, enrichissement }); }
  await ecrireContenu(env.DB, 'cpc', d);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '')) {
    await ecrireContenu(env.DB, 'cpc-' + d.date.split('/').reverse().join('-'), d);
    // Cheval du jour N-TURF (repli course par course) : figé tout seul à la publication
    try { await figerChevalJour(env.DB, d.date.split('/').reverse().join('-')); } catch (e) { /* la page Ticket le figera avant le départ */ }
  }
  return json({ ok: true, corrections, introuvables, enrichissement });
}
