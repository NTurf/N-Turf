import { json, initDb, currentUser, peutPublier, lireContenu, ecrireContenu, noDb } from '../../_auth.js';
import { BASE, norm, memeHippo, cache, get, preparer, trouverReunion } from '../../_pmu.js';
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
    faits.push((nom || r.nom || 'Réunion sans nom') + ' → ' + juste);
    r.hippodrome = juste; r.brut = juste;
  }
  return faits;
}

// 29/12/2026 (Bruno, 13 h 33 puis 13 h 45 : pronostics réduits, puis
// « les pronos ont de nouveau disparu », « la synthèse arrive » à
// Cagnes-sur-Mer) : un dépôt partiel ne remplace plus toute la journée.
// La journée déposée se fusionne avec celle déjà rangée à la même date :
// la course déposée gagne, les autres réunions déjà là restent en place.
const numDe = (v) => parseInt(String(v || '').replace(/\D/g, ''), 10) || 0;
const courseUtile = (c) => !!c && ((Array.isArray(c.synthese) && c.synthese.length)
  || (c.sources && ((c.sources.a || []).length || (c.sources.b || []).length))
  || (c.choix || []).length || (c.notes || []).length || (c.arrivee || []).length);
function fusionMemeJournee(deja, entrant) {
  if (!deja || deja.date !== entrant.date || !Array.isArray(deja.reunions) || !Array.isArray(entrant.reunions)) return entrant;
  for (const re of deja.reunions) {
    const nom = re.hippodrome || re.brut;
    // Rattachement par le nom, ou par le numéro de réunion quand le nom
    // d'hippodrome est resté vide dans le fichier (Cagnes-sur-Mer,
    // 29/12/2026 : la réunion remplie disparaissait en silence).
    const ici = entrant.reunions.find((x) => (nom && memeHippo(x.hippodrome || x.brut, nom))
      || (numDe(re.nom) && numDe(x.nom) === numDe(re.nom)));
    if (!ici) { entrant.reunions.push(re); continue; }
    if (!ici.hippodrome && nom) { ici.hippodrome = nom; ici.brut = ici.brut || re.brut || nom; }
    if (!Array.isArray(ici.courses)) ici.courses = [];
    for (const c of re.courses || []) {
      const n = numDe(c.course);
      const idx = ici.courses.findIndex((x) => numDe(x.course) === n);
      if (idx < 0) { ici.courses.push(c); continue; }
      const entrante = ici.courses[idx];
      // Une course entrante vide ne remplace jamais une course déjà
      // rangée avec une synthèse utile ; une arrivée ou des rapports
      // déjà connus ne sont pas perdus non plus.
      if (!courseUtile(entrante) && courseUtile(c)) {
        ici.courses[idx] = { ...c,
          arrivee: (entrante.arrivee || []).length ? entrante.arrivee : c.arrivee,
          rapports: entrante.rapports && Object.keys(entrante.rapports).length ? entrante.rapports : c.rapports };
      } else {
        if (!(entrante.arrivee || []).length && (c.arrivee || []).length) entrante.arrivee = c.arrivee;
        if ((!entrante.rapports || !Object.keys(entrante.rapports).length) && c.rapports) entrante.rapports = c.rapports;
        if (!entrante.enrichissement && c.enrichissement) entrante.enrichissement = c.enrichissement;
      }
    }
    ici.courses.sort((x, y) => numDe(x.course) - numDe(y.course));
  }
  const rep = [...new Set([...(entrant.reperes || []), ...(deja.reperes || [])])];
  if (rep.length) entrant.reperes = rep;
  return entrant;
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
  // Fusion dès la réception, avant enrichissement et avant tout
  // enregistrement : un dépôt partiel ne peut plus écraser la copie
  // privée, l'attente ou la journée publiée de la même date.
  const isoRecu = /^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '') ? d.date.split('/').reverse().join('-') : '';
  if (isoRecu) {
    for (const cle of ['cpc-' + isoRecu, 'cpc', 'cpc_attente', 'cpc_prive-' + isoRecu]) {
      try { fusionMemeJournee(await lireContenu(env.DB, cle), d); } catch (e) { /* copie illisible : on garde le dépôt */ }
    }
  }
  // Enrichissement automatique (25/12/2026) : le site complète partants, cotes figées avant le départ,
  // drivers, entraîneurs… depuis les données déjà aspirées. Aucun geste en plus pour Bruno.
  let enrichissement = { enrichies: 0, cotes: 0 };
  try { enrichissement = await enrichirCpc(env.DB, d); } catch (e) { enrichissement = { enrichies: 0, cotes: 0 }; }
  // Banc d'essai : les marqueurs du suivi gelé se figent à la publication, avant le départ, sans geste en plus
  try { await figerMarqueurs(env.DB, d); } catch (e) { /* le banc les figera à son ouverture */ }
  // 28/12/2026 au soir (Bruno : « il y a encore la journée d'hier dedans, les
  // pronos de demain sont dans demain, j'avais inséré les pronos pour demain
  // et il n'y a plus rien ») : hier, aujourd'hui et demain ne se mélangent
  // plus jamais. Une journée passée ne publie rien et n'écrase ni la journée
  // en cours ni celle en attente ; une journée en attente plus récente n'est
  // jamais remplacée par une plus ancienne ; demain seulement part en
  // attente, après-demain reste en privé jusqu'à la veille.
  const isoDate = /^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '') ? d.date.split('/').reverse().join('-') : '';
  if (!isoDate) return json({ erreur: 'Date du fichier illisible : rien n\'a été publié ni mis en attente.' }, 400);
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const dem = new Date(Date.now() + 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  if (prive) {
    const iso = isoDate;
    await ecrireContenu(env.DB, 'cpc_prive-' + iso, d);
    // Déposer le fichier suffit : aujourd'hui se publie tout de suite, demain
    // se met en attente tout seul et basculera demain matin sans geste en plus.
    let publie = false, attenteAuto = false, passe = false, futur = false, attenteGardee = false;
    if (iso < auj) {
      passe = true; // journée d'hier encore dans le fichier : archive privée seulement
      await ecrireContenu(env.DB, 'cpc-' + iso, d);
    } else if (iso === auj) {
      fusionMemeJournee(await lireContenu(env.DB, 'cpc-' + iso), d);
      fusionMemeJournee(await lireContenu(env.DB, 'cpc'), d);
      await ecrireContenu(env.DB, 'cpc', d);
      await ecrireContenu(env.DB, 'cpc-' + iso, d);
      try { await figerChevalJour(env.DB, iso); } catch (e) { /* la page Ticket le figera avant le départ */ }
      publie = true;
    } else if (iso === dem) {
      const deja = await lireContenu(env.DB, 'cpc_attente');
      const dejaIso = deja && /^\d{2}\/\d{2}\/\d{4}$/.test(deja.date || '') ? deja.date.split('/').reverse().join('-') : '';
      if (dejaIso && dejaIso > iso) attenteGardee = true; // on ne recule jamais
      else { fusionMemeJournee(deja, d); await ecrireContenu(env.DB, 'cpc_attente', d); attenteAuto = true; }
    } else futur = true;
    return json({ ok: true, prive: true, publie, attenteAuto, passe, futur, attenteGardee, date: d.date, corrections, introuvables, enrichissement });
  }
  if (attente) {
    if (isoDate <= auj) return json({ erreur: 'Cette journée du ' + d.date + ' n\'est pas demain : elle ne peut pas partir en attente, sinon le site basculerait sur une journée déjà passée. Rien n\'a été modifié.' }, 400);
    const deja = await lireContenu(env.DB, 'cpc_attente');
    const dejaIso = deja && /^\d{2}\/\d{2}\/\d{4}$/.test(deja.date || '') ? deja.date.split('/').reverse().join('-') : '';
    if (dejaIso && dejaIso > isoDate) return json({ erreur: 'Une journée plus récente (' + deja.date + ') attend déjà : elle est gardée, rien n\'a été écrasé.' }, 400);
    fusionMemeJournee(deja, d);
    await ecrireContenu(env.DB, 'cpc_attente', d);
    return json({ ok: true, attente: true, corrections, introuvables, enrichissement });
  }
  if (isoDate < auj) return json({ erreur: 'Cette journée du ' + d.date + ' est déjà passée : elle ne sera pas republiée par-dessus la journée en cours. Rien n\'a été modifié.' }, 400);
  if (isoDate > auj) return json({ erreur: 'Cette journée du ' + d.date + ' est à venir : mets-la en attente, elle basculera le matin même. Rien n\'a été publié tout de suite.' }, 400);
  fusionMemeJournee(await lireContenu(env.DB, 'cpc-' + isoDate), d);
  fusionMemeJournee(await lireContenu(env.DB, 'cpc'), d);
  await ecrireContenu(env.DB, 'cpc', d);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '')) {
    await ecrireContenu(env.DB, 'cpc-' + d.date.split('/').reverse().join('-'), d);
    // Cheval du jour N-TURF (repli course par course) : figé tout seul à la publication
    try { await figerChevalJour(env.DB, d.date.split('/').reverse().join('-')); } catch (e) { /* la page Ticket le figera avant le départ */ }
  }
  return json({ ok: true, corrections, introuvables, enrichissement });
}
