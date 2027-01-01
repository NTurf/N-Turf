import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer, detailCourse, trouverReunion, norm } from '../../_pmu.js';
import { lireContenu } from '../../_auth.js';
import { fusionCoeurs } from '../../_coeurs.js';
import { basculerCpcDuJour, appliquerRegleCpc, REPERES_CAPTURES_28_12 } from '../../_cpc.js';
import { statsJeu, classements, poids, MIN_TYPE, MIN_TOUT, MIN_JOURS, SERIE } from '../../_jeu_stats.js';
import { cache } from '../../_pmu.js';
import { prepJeu, compte, prog, programme, courseBrute, parisCourse, controler, ecrire, nomJeu, regler, jourParis, syntheseJour, bilanJoueur, vuePari, budgetCourse, etatBudgetCourse, engagesCourse, TYPES, ORDRE, CREDIT, MISE_MIN, CLOTURE, razSiBesoin, RAZ_JOUR } from '../../_jeu.js';
import { synthesesOuvertes, limitation } from '../../_acces.js';
import { PAYS as PINT, syntheseInt } from '../../_annuaire_int.js';
import { statFr, bilanStatFr } from '../../_stat_fr.js';
import { coeurJoueurCourse } from '../../_monte.js';
import { slug } from '../../_annuaire.js';
import { appliquerCadeauNouvelAn } from '../../_cadeau_nouvel_an.js';

// Pastille de forme de l'entraîneur (29/12/2026, Bruno : « les émoticônes
// que donnent les entraîneurs, aujourd'hui on ne les affiche pas ») :
// même règle que la Gazette, verte en forme, orange moyenne, rouge froide,
// grise sans recul, d'après ses résultats des 90 derniers jours, à défaut
// l'historique 2024-2025. Rien d'inventé : sans donnée, pastille grise.
async function formeEntraineurs(db, jour, partants) {
  try {
    const ids = [...new Set((partants || []).map((x) => x.entr ? slug('entraineur', x.entr) : null).filter(Boolean))];
    if (!ids.length) return;
    const map = new Map();
    const depuis = new Date(Date.parse(jour + 'T12:00:00Z') - 90 * 86400000).toISOString().slice(0, 10);
    for (let i = 0; i < ids.length; i += 80) { const lot = ids.slice(i, i + 80);
      const rows = ((await db.prepare(`SELECT entr, COUNT(*) partants, SUM(CASE WHEN place=1 THEN 1 ELSE 0 END) victoires, SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) places FROM an_partants WHERE entr IN (${lot.map(() => '?').join(',')}) AND jour >= ? AND jour < ? AND place IS NOT NULL GROUP BY entr`).bind(...lot, depuis, jour).all()).results || []);
      for (const r of rows) map.set(r.entr, { ...r, periode: 'ces 90 derniers jours' }); }
    const manquants = ids.filter((id) => !map.has(id) || map.get(id).partants < 5);
    for (let i = 0; i < manquants.length; i += 80) { const lot = manquants.slice(i, i + 80); if (!lot.length) break;
      const rows = ((await db.prepare(`SELECT pro_id entr, SUM(partants) partants, SUM(victoires) victoires, SUM(places) places FROM an_agregats WHERE pro_id IN (${lot.map(() => '?').join(',')}) AND annee >= 2024 GROUP BY pro_id`).bind(...lot).all()).results || []);
      for (const r of rows) if (r.partants >= 5) map.set(r.entr, { ...r, periode: 'en 2024-2025' }); }
    for (const x of partants || []) {
      if (!x.entr) continue;
      const r = map.get(slug('entraineur', x.entr));
      if (!r || r.partants < 3) { x.formeEntr = { cls: 'grise', mot: 'pas assez de recul', txt: "Forme de l'entraîneur : pas assez de recul" }; continue; }
      const taux = r.places / r.partants;
      const [cls, mot] = taux >= 0.35 ? ['verte', 'en forme'] : taux >= 0.2 ? ['orange', 'forme moyenne'] : ['rouge', 'froid'];
      x.formeEntr = { cls, mot, txt: `Entraîneur ${mot} : ${r.victoires} victoire${r.victoires > 1 ? 's' : ''}, ${r.places} dans les 3, ${r.partants} partants ${r.periode}` };
    }
  } catch (e) { /* forme indisponible : aucune pastille inventée */ }
}

// Synthèse du site sur une course de La Balançoire (05/12/2026, Bruno) : celle du course par course publié ce jour-là
// (réunion retrouvée par son hippodrome, comme la simulation de répartition), et pour le Quinté+ la synthèse du Quinté+.
async function syntheseSite(db, jour, reunions, R, course, partants) {
  const fr = jour.slice(8, 10) + '/' + jour.slice(5, 7) + '/' + jour.slice(0, 4);
  if ((course.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) {
    // 29/12/2026 au soir (Bruno) : le Quinté de demain, gardé en attente,
    // affichait « La synthèse arrive » dans le course par course, parce
    // que l'attente n'était pas cherchée ici. On cherche la journée dans
    // toutes ses copies, à sa vraie date seulement.
    for (const cle of ['quinte-' + jour, 'quinte_attente', 'quinte']) {
      let q = null;
      try { q = await lireContenu(db, cle); } catch (e) { q = null; }
      if (q && q.date === fr && Array.isArray(q.synthese) && q.synthese.length) return { sel: q.synthese.slice(0, 8), nom: 'Synthèse N-TURF du Quinté+', choix: [], notes: [], reperes: [], hors: [] };
    }
  }
  // 29/12/2026 (Bruno, 13 h 45 : « les pronos ont de nouveau disparu »,
  // « C'est marqué la synthèse arrive » à Cagnes-sur-Mer) : on ne s'arrête
  // plus à la première copie de la journée. Si la réunion manque dans la
  // journée publiée, on cherche la même journée dans l'attente et dans
  // l'absorption privée du fichier de Bruno, et on recalcule la synthèse
  // depuis ses deux classements quand elle n'est pas encore écrite.
  // Synthèse seulement en public : aucune provenance, aucune méthode.
  const copies = [];
  for (const cle of ['cpc-' + jour, 'cpc', 'cpc_attente', 'cpc_prive-' + jour]) {
    let d = null;
    try { d = await lireContenu(db, cle); } catch (e) { d = null; }
    if (d && d.date === fr && Array.isArray(d.reunions)) { try { appliquerRegleCpc(d); } catch (e) { /* déjà écrite */ } copies.push(d); }
  }
  if (!copies.length) return null;
  const coeurs = (await lireContenu(db, 'coeurs-' + jour)) || (await lireContenu(db, 'coeurs'));
  for (let cpc of copies) {
  // coups de cœur saisis dans l'Administration (11/12/2026 : oubliés depuis le passage du course par course sur cette page)
  cpc = fusionCoeurs(cpc, coeurs);
  for (const re of cpc.reunions) {
    const pr = trouverReunion(reunions, norm(re.brut || re.hippodrome), re.nom);
    if (!pr || pr.numOfficiel !== R) continue;
    const c = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === course.numOrdre);
    if (c && Array.isArray(c.synthese) && c.synthese.length) {
      // les marques du course par course : ❤ coups de cœur et ★ notes de Bruno, ★ bleue des chevaux repérés (liste « Repérés »)
      const cleN = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const rep = new Set((cpc.reperes || []).map(cleN));
      const choix = (c.choix || []).map(Number), notes = (c.notes || []).map(Number), reperes = (partants || []).filter((p) => rep.has(cleN(p.nom))).map((p) => p.n);
      const sel = c.synthese.slice(0, 8).map(Number);
      // ⚡ alerte N-TURF (11/12/2026) : orphelin seul ou cheval cité 4e par les 2 journaux (calculé à la lecture du fichier)
      const alerte = (c.alerte || []).map((x) => ({ n: Number(x.n), t: x.t === 'o' ? 'o' : '4' })).filter((x) => x.n);
      let coeurJoueurs = [];
      try { const k = await coeurJoueurCourse(db, jour, R, course.numOrdre); if (k) coeurJoueurs = [k.num]; } catch (e) { /* pas de 💛 */ }
      const hors = [...new Set(choix.concat(notes, reperes, coeurJoueurs, alerte.map((x) => x.n)))].filter((n) => !sel.includes(n));
      return { sel, nom: 'Synthèse N-TURF', choix, notes, reperes, alerte, coeurJoueurs, hors };
    }
  }
  }
  return null;
}

// La Balançoire — jeu virtuel en neurones (réservé aux membres connectés)
// GET ?compte=1                         : mon compte (capital, banque, dette, engagés) — budget de 20 neurones par course
// GET ?programme=AAAA-MM-JJ             : réunions et courses du jour
// GET ?course=1&jour=…&r=…&c=…          : la course (partants, paris proposés, clôture) et mes paris dessus
// GET ?paris=1[&jour=…]                 : mes paris (les 150 derniers, ou ceux d'un jour)
// GET ?mouvements=1                     : mes 60 derniers mouvements de neurones
// POST {action:'parier', jour, r, c, jeux:[{t, formule, chevaux, bases, associes, toutOrdre, mise}]}
// POST {action:'annuler', id}           : annuler un pari (jusqu'à la clôture, 5 min avant le départ)
// POST {action:'banque'|'retrait'|'rembourser', montant}
const isoOk = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '');
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const nf = (x) => r2(x).toFixed(2).replace('.', ',');

async function base(env, request, visiteurOk) {
  if (!env.DB) return { err: noDb() };
  const db = env.DB; await initDb(db); await preparer(db); await prepJeu(db); await razSiBesoin(db);
  try { await appliquerCadeauNouvelAn(db); } catch (e) { /* repris à la prochaine visite */ }
  const u = await currentUser(db, request);
  if (!u && !visiteurOk) return { err: json({ erreur: 'Connecte-toi pour jouer à La Balançoire.' }, 401) };
  return { db, u };
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  // Course par course (05/12/2026) : le programme et la course se consultent sans inscription (visiteur : 3 premiers de la synthèse, pas de jeu)
  const { err, db, u } = await base(env, request, !!(q.get('programme') || q.get('course') || q.get('statfr'))); if (err) return err;
  try { await regler(db); } catch (e) { /* on réessaiera */ }
  try { await basculerCpcDuJour(db); } catch (e) { /* bascule au prochain passage */ }

  if (q.get('compte')) return json({ pseudo: u.pseudo, compte: await compte(db, u.id), regles: { credit: CREDIT, miseMin: MISE_MIN, cloture: CLOTURE / 60000 } });

  // bilan du pronostic établi par les statistiques (public)
  if (q.get('statfr')) return json(await bilanStatFr(db, ['Trot', 'Galop'].includes(q.get('disc')) ? q.get('disc') : null));

  if (q.get('programme')) {
    const jour = isoOk(q.get('programme')) ? q.get('programme') : jourParis();
    let p = null; try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme PMU indisponible pour le moment.' }, 502); }
    const reunions = programme(p);
    const mes = u ? (await db.prepare("SELECT reunion, course, COUNT(*) AS n FROM bj_paris WHERE user_id = ? AND jour = ? AND statut != 'annule' GROUP BY reunion, course").bind(u.id, jour).all()).results || [] : [];
    return json({ visiteur: !u, jour, reunions, mesParis: mes.map((x) => ({ r: x.reunion, c: x.course, n: x.n })) });
  }

  if (q.get('course')) {
    const jour = q.get('jour'), R = +q.get('r'), Cn = +q.get('c');
    if (!isoOk(jour) || !R || !Cn) return json({ erreur: 'Course invalide.' }, 400);
    let p = null; try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme PMU indisponible pour le moment.' }, 502); }
    const b = courseBrute(p, R, Cn);
    if (!b) return json({ erreur: 'Course introuvable au programme PMU.' }, 404);
    const det = await detailCourse(db, jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4), R, b.c);
    await formeEntraineurs(db, jour, det.partants || []);
    const hippo = (b.reu.hippodrome && (b.reu.hippodrome.libelleCourt || b.reu.hippodrome.libelleLong)) || 'R' + R;
    const mes = u ? (await db.prepare("SELECT * FROM bj_paris WHERE user_id = ? AND jour = ? AND reunion = ? AND course = ? AND statut != 'annule' ORDER BY id DESC").bind(u.id, jour, R, Cn).all()).results || [] : [];
    let site = null; try { site = await syntheseSite(db, jour, (p && p.programme && p.programme.reunions) || [], R, b.c, det.partants || []); } catch (e) { site = null; }
    // réunion étrangère du PMU (Belgique, Allemagne, Pays-Bas) : la synthèse N-TURF par les chiffres, la même qu'au Programme international
    const pc = b.reu.pays && b.reu.pays.code, cle = Object.keys(PINT).find((k) => PINT[k].pmu && PINT[k].pmu === pc);
    // 30/12/2026 au soir (Bruno, très fatigué, pronos de demain peut-être
    // pas faits) : si sa synthèse manque sur une course française, la
    // synthèse N-TURF de secours prend le relais, de quatre à huit chevaux
    // selon les partants, jamais seulement quatre sur un gros champ. Dès
    // que Bruno pose ses pronos, ils passent devant : le secours ne remplit
    // que ce qui manque. Même secours pour une réunion étrangère du PMU
    // hors de nos pays (Argentine…).
    if (!site && !cle) { try { const y = await statFr(db, jour, b.reu, b.c); if (y && y.sel && y.sel.length) site = { sel: y.sel, nom: 'Synthèse N-TURF', stat: true, provisoire: !y.cotes, choix: [], notes: [], reperes: [], hors: [] }; } catch (e) { /* plus tard */ } }
    if (!site && cle) { try { const y = await syntheseInt(db, cle, `${jour}_${900 + R}_${Cn}`); if (y && y.sel && y.sel.length) site = { sel: y.sel.slice(0, 4), stat: true, nom: 'La sélection N-TURF du jour', choix: [], notes: [], reperes: [], hors: [] }; } catch (e) { /* pas encore de synthèse */ } }
    // Chevaux repérés par Bruno (captures du 28/12/2026 au soir, étoile bleue sur la
    // liste des partants) : affichés quelle que soit la synthèse de la course, y compris
    // la course du Quinté+ et les réunions sans synthèse du fichier ce jour-là.
    if ((jour === '2026-12-29' || jour === '2026-12-30')) {
      if (!site) site = { sel: [], nom: 'Synthèse N-TURF', choix: [], notes: [], reperes: [], hors: [] };
      const cleN = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const rep = new Set(REPERES_CAPTURES_28_12.map(cleN));
      const nums = (det.partants || []).filter((p) => rep.has(cleN(p.nom))).map((p) => p.n);
      site.reperes = [...new Set((site.reperes || []).concat(nums))];
      site.hors = [...new Set((site.hors || []).concat(site.reperes.filter((n) => !(site.sel || []).includes(n))))];
    }
    // Alerte ⚡ de Bruno du 30/12/2026 : le n°5 Fève dans le Quinté+ de
    // Deauville (R1C1). Marque seule, sans explication publique.
    if (jour === '2026-12-30' && R === 1 && Cn === 1) {
      if (!site) site = { sel: [], nom: 'Synthèse N-TURF', choix: [], notes: [], reperes: [], hors: [] };
      const avant = Array.isArray(site.alerte) ? site.alerte : [];
      if (!avant.some((x) => Number(x && x.n) === 5)) site.alerte = avant.concat([{ n: 5, t: 'b' }]);
      site.hors = [...new Set((site.hors || []).concat(site.alerte.map((x) => x.n).filter((n) => !(site.sel || []).includes(n))))];
    }
    // visiteur : les 3 premiers seulement, sans les marques de Bruno (règle des trois niveaux d'accès, _acces.js)
    // 15/12/2026 : membre qui n'a pas encore joué ce jour-là : 3 premiers aussi (une course jouée ici ouvre tout)
    const lim = site ? await limitation(db, u, jour) : false;
    if (site && lim) site = { nom: site.nom, stat: site.stat, provisoire: site.provisoire, sel: site.sel.slice(0, 3), masques: Math.max(0, site.sel.length - 3), choix: [], notes: [], reperes: [], coeurJoueurs: site.coeurJoueurs || [], hors: (site.coeurJoueurs || []).filter((n) => !site.sel.slice(0, 3).includes(n)) };
    return json({ visiteur: !u, jouer: lim === 'jouer', site, paysR: (b.reu.pays && b.reu.pays.code) || 'FRA',
      jour, r: R, c: Cn, hippo, course: { ...det, rapports: undefined }, rapports: det.rapports,
      paris: parisCourse(b.c), types: TYPES, ordre: ORDRE,
      ouvert: !!det.heure && Date.now() < det.heure - CLOTURE && !(det.arrivee || []).length, cloture: det.heure ? det.heure - CLOTURE : null,
      autres: (b.reu.courses || []).map((x) => ({ c: x.numOrdre, heure: x.heureDepart || null })),
      mesParis: mes.map(vuePari), compte: u ? await compte(db, u.id) : null,
      budget: u ? await etatBudgetCourse(db, u.id, jour, R, Cn) : null,
    });
  }

  if (q.get('paris')) {
    const jour = isoOk(q.get('jour')) ? q.get('jour') : null;
    const sel = `SELECT p.*,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type = 'gain'), 0) AS crediteGain,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('ajustement', 'correction')), 0) AS crediteRegul,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('gain', 'ajustement', 'correction')), 0) AS credite
      FROM bj_paris p WHERE p.user_id = ?`;
    const rows = (jour
      ? await db.prepare(sel + " AND p.jour = ? AND p.statut != 'annule' ORDER BY p.heure, p.id").bind(u.id, jour).all()
      : await db.prepare(sel + " AND p.statut != 'annule' ORDER BY p.jour DESC, p.heure DESC, p.id DESC LIMIT 150").bind(u.id).all()).results || [];
    return json({ paris: rows.map(vuePari), compte: await compte(db, u.id) });
  }

  // Synthèse des membres d'un jour : réservée aux participants du jour (concours Quinté+ ou une course à La Balançoire),
  // à l'administrateur et aux modérateurs (niveaux d'accès du 04/12/2026)
  if (q.get('synthese')) {
    const jour = isoOk(q.get('synthese')) ? q.get('synthese') : jourParis();
    if (!(await synthesesOuvertes(db, u, jour))) return json({ jour, verrou: true });
    const W = await cache(db, 'jeu-poids-' + jour, 600, () => poids(db, jour));
    return json({ jour, syntheses: await syntheseJour(db, jour, W) });
  }

  // Statistiques (cahier des charges, points 13 à 15) : chacun voit toujours les siennes ; celles des autres et les classements
  // sont réservés à ceux qui ont déjà joué. Les mises réelles des autres ne sont jamais montrées (seulement à masse égale).
  if (q.get('stats')) {
    const annee = jourParis().slice(0, 4);
    const S = await cache(db, 'jeu-stats-' + annee, 300, () => statsJeu(db, null, annee + '-01-01'));
    const SH = await cache(db, 'jeu-stats-historique', 300, () => statsJeu(db));
    // 31/12/2026 (Bruno) : bilan personnel final de l'année passée, gardé en détail pour chaque membre.
    const anneePrecedente = String(+annee - 1);
    const SP = await cache(db, 'jeu-stats-' + anneePrecedente, 300, () => statsJeu(db, anneePrecedente + '-12-31', anneePrecedente + '-01-01'));
    const mois = jourParis().slice(0, 7), moisPrec = new Date(Date.UTC(+mois.slice(0,4), +mois.slice(5,7)-2, 1)).toISOString().slice(0,7);
    const finMois = mois + '-31', finPrec = moisPrec + '-31';
    const SM = await cache(db, 'jeu-stats-' + mois, 300, () => statsJeu(db, finMois, mois + '-01'));
    const SMP = await cache(db, 'jeu-stats-' + moisPrec, 300, () => statsJeu(db, finPrec, moisPrec + '-01'));
    const moi = S.find((x) => x.id === u.id) || null;
    const moiMois = SM.find((x) => x.id === u.id) || null;
    const moiMoisPrecedent = SMP.find((x) => x.id === u.id) || null;
    const moiAnneePrecedente = SP.find((x) => x.id === u.id) || null;
    const moiHistorique = SH.find((x) => x.id === u.id) || null;
    const a = await synthesesOuvertes(db, u); // participants du jour seulement
    const regles = { minType: MIN_TYPE, minTout: MIN_TOUT, minJours: MIN_JOURS, serie: SERIE };
    if (!a) return json({ verrou: true, annee, anneePrecedente, mois, moisPrec, moi, moiMois, moiMoisPrecedent, moiAnneePrecedente, moiHistorique, regles });
    const sans = (i) => { const o = { ...i }; delete o.mise; delete o.gains; delete o.net; return o; };
    const membres = S.map((x) => ({ pseudo: x.pseudo, moi: x.id === u.id, tout: x.id === u.id ? x.tout : sans(x.tout), familles: x.familles.map((f) => (x.id === u.id ? f : sans(f))), valeur: x.valeur }))
      .sort((a, b) => b.tout.paris - a.tout.paris);
    return json({ annee, anneePrecedente, mois, moisPrec, moi, moiMois, moiMoisPrecedent, moiAnneePrecedente, moiHistorique, membres, classements: classements(S), classementsMois: classements(SM), classementsMoisPrecedent: classements(SMP), regles });
  }


  // Bilan comptable du joueur (25/12/2026, Bruno) : calcul partagé avec la vue administrateur
  // d'un joueur (bilanJoueur dans _jeu.js), mêmes chiffres des deux côtés.
  // GET ?bilan=jour|mois|annee|anneePrecedente|tout
  if (q.get('bilan')) return json(await bilanJoueur(db, u.id, q.get('bilan')));

  if (q.get('mouvements')) {
    const rows = (await db.prepare('SELECT quand, type, montant, texte FROM bj_mouv WHERE user_id = ? ORDER BY id DESC LIMIT 60').bind(u.id).all()).results || [];
    return json({ mouvements: rows, compte: await compte(db, u.id) });
  }
  return json({ erreur: 'Demande inconnue.' }, 400);
}

export async function onRequestPost({ request, env }) {
  const { err, db, u } = await base(env, request); if (err) return err;
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  const cpt = await compte(db, u.id);
  const mouv = (type, montant, texte, pid) => db.prepare('INSERT INTO bj_mouv (user_id, type, montant, texte, pari_id) VALUES (?, ?, ?, ?, ?)').bind(u.id, type, r2(montant), texte, pid || null);

  // ---- Banque de Picsou ----
  if (['banque', 'retrait', 'rembourser'].includes(b.action)) {
    const m = r2(b.montant);
    if (!(m > 0)) return json({ erreur: 'Indique un montant.' }, 400);
    let res;
    if (b.action === 'banque') {
      res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital - ?, 2), banque = ROUND(banque + ?, 2) WHERE user_id = ? AND capital >= ? - 0.001').bind(m, m, u.id, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
      await mouv('banque', -m, `Placé à la banque de Picsou : ${nf(m)} neurones`).run();
    } else if (b.action === 'retrait') {
      res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2), banque = ROUND(banque - ?, 2) WHERE user_id = ? AND banque >= ? - 0.001').bind(m, m, u.id, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Ta réserve à la banque n'est que de ${nf(cpt.banque)} neurones.` }, 400);
      await mouv('retrait', m, `Retiré de la banque de Picsou : ${nf(m)} neurones`).run();
    } else {
      if (m > cpt.dette + 0.001) return json({ erreur: `Tu ne dois que ${nf(cpt.dette)} neurones à Picsou.` }, 400);
      res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital - ?, 2), dette = ROUND(MAX(0, dette - ?), 2) WHERE user_id = ? AND capital >= ? - 0.001 AND dette >= ? - 0.001').bind(m, m, u.id, m, m).run();
      if (!res.meta || !res.meta.changes) return json({ erreur: `Tu n'as que ${nf(cpt.capital)} neurones disponibles.` }, 400);
      await mouv('remboursement', -m, `Remboursé à Picsou : ${nf(m)} neurones`).run();
    }
    return json({ ok: true, compte: await compte(db, u.id) });
  }

  // ---- Annuler un pari (jusqu'à la clôture) ----
  if (b.action === 'annuler') {
    const x = await db.prepare("SELECT * FROM bj_paris WHERE id = ? AND user_id = ? AND statut = 'attente'").bind(+b.id, u.id).first();
    if (!x) return json({ erreur: 'Sélection introuvable.' }, 404);
    if (!x.heure || Date.now() >= x.heure - CLOTURE) return json({ erreur: 'Trop tard : les sélections sont closes 5 minutes avant le départ.' }, 403);
    await db.batch([
      db.prepare("INSERT INTO bj_mouv (user_id, type, montant, texte, pari_id) SELECT ?, 'annulation', ?, ?, ? WHERE EXISTS (SELECT 1 FROM bj_paris WHERE id = ? AND statut = 'attente')").bind(u.id, x.total, `Sélection annulée : ${nomJeu(JSON.parse(x.jeu))} ${x.hippo || ''} C${x.course}`, x.id, x.id),
      db.prepare("UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ? AND EXISTS (SELECT 1 FROM bj_paris WHERE id = ? AND statut = 'attente')").bind(x.total, u.id, x.id),
      db.prepare("UPDATE bj_paris SET statut = 'annule', regle = datetime('now') WHERE id = ? AND statut = 'attente'").bind(x.id),
    ]);
    return json({ ok: true, compte: await compte(db, u.id) });
  }

  // ---- Parier (un ou plusieurs jeux sur une course) ----
  if (b.action === 'parier') {
    const jour = b.jour, R = +b.r, Cn = +b.c;
    if (!isoOk(jour) || !R || !Cn) return json({ erreur: 'Choisis une course.' }, 400);
    // Règle n° 1 du site : aujourd'hui et demain
    if (jour !== jourParis(0) && jour !== jourParis(1)) return json({ erreur: 'On joue sur les courses d\'aujourd\'hui ou de demain.' }, 400);
    if (jour >= RAZ_JOUR && jourParis() < RAZ_JOUR) return json({ erreur: 'La Balançoire repart à zéro cette nuit à minuit, aux tarifs réels du PMU : les sélections de demain ouvrent à minuit.' }, 403);
    let p = null; try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme PMU indisponible pour le moment.' }, 502); }
    const br = courseBrute(p, R, Cn);
    if (!br) return json({ erreur: 'Course introuvable au programme PMU.' }, 404);
    const heure = br.c.heureDepart || null;
    if (!heure || Date.now() >= heure - CLOTURE) return json({ erreur: 'Sélections closes : on ne joue plus 5 minutes avant le départ.' }, 403);
    const det = await detailCourse(db, jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4), R, br.c);
    const dispo = parisCourse(br.c);
    const L = Array.isArray(b.jeux) ? b.jeux.slice(0, 40) : [];
    if (!L.length) return json({ erreur: 'Ton ticket est vide.' }, 400);
    const jeux = [];
    for (const x of L) { const c = controler(x, dispo, det.partants); if (c.erreur) return json({ erreur: c.erreur }, 400); jeux.push(c.jeu); }
    const total = r2(jeux.reduce((s, j) => s + j.total, 0));
    // Budget par course (Bruno, 25/12/2026) : Picsou prête au plus le complément jusqu'à 20 neurones par course ;
    // au-delà, aucun plafond dur : un gros ticket (ex. gros Multi combiné) est permis s'il est payé avec le
    // capital accumulé du joueur. L'engagement est donc borné par le capital disponible après ce prêt éventuel.
    // On vérifie d'abord que le ticket est payable, prêt prévu compris : un ticket refusé
    // ne doit ni ouvrir le budget de la course ni déclencher le prêt de Picsou.
    const etat = await etatBudgetCourse(db, u.id, jour, R, Cn);
    const dispoCapital = r2(cpt.capital + etat.pretPrevu);
    if (total > dispoCapital + 0.001) return json({ erreur: `Sélection de ${nf(total)} neurones : tu n'as que ${nf(dispoCapital)} neurones disponibles sur cette course (capital ${nf(cpt.capital)}${etat.pretPrevu > 0 ? ` + prêt Picsou de ${nf(etat.pretPrevu)} pour revenir à ${CREDIT}` : ''}). Picsou prête au plus jusqu'à ${CREDIT} neurones par course, le reste doit venir de ton capital. Réduis ta sélection ou passe en Flexi.` }, 400);
    const pret = await budgetCourse(db, u.id, jour, R, Cn);
    const res = await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital - ?, 2) WHERE user_id = ? AND capital >= ? - 0.001').bind(total, u.id, total).run();
    if (!res.meta || !res.meta.changes) return json({ erreur: `Sélection de ${nf(total)} neurones : tu n'as que ${nf(dispoCapital)} neurones disponibles (Picsou prête au plus jusqu'à ${CREDIT} neurones par course, le reste doit venir de ton capital). Réduis ta sélection ou passe en Flexi.` }, 400);
    const hippo = (br.reu.hippodrome && (br.reu.hippodrome.libelleCourt || br.reu.hippodrome.libelleLong)) || 'R' + R;
    const q = [];
    for (const j of jeux) {
      q.push(db.prepare('INSERT INTO bj_paris (user_id, jour, reunion, course, hippo, heure, t, formule, jeu, nb, mise, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(u.id, jour, R, Cn, hippo, heure, j.t, j.formule, JSON.stringify(j), j.nb, j.mise, j.total));
      q.push(mouv('mise', -j.total, `${nomJeu(j)} ${hippo} C${Cn} : ${ecrire(j)} (${j.nb} × ${nf(j.mise)}${j.flexi ? ', Flexi ' + j.flexi * 100 + ' %' : ''})`));
    }
    try { await db.batch(q); } catch (e) {
      // Remboursement du ticket et, si le budget venait de s'ouvrir, annulation du prêt :
      // un pari non enregistré ne doit ni consommer le budget ni laisser une dette.
      const ann = [db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ?').bind(total, u.id)];
      if (!etat.ouvert) {
        ann.push(db.prepare('DELETE FROM bj_budgets WHERE user_id = ? AND jour = ? AND reunion = ? AND course = ?').bind(u.id, jour, R, Cn));
        if (pret > 0) {
          ann.push(db.prepare('UPDATE bj_comptes SET capital = ROUND(capital - ?, 2), dette = ROUND(MAX(0, dette - ?), 2) WHERE user_id = ?').bind(pret, pret, u.id));
          ann.push(db.prepare("DELETE FROM bj_mouv WHERE id = (SELECT MAX(id) FROM bj_mouv WHERE user_id = ? AND type = 'pret')").bind(u.id));
        }
      }
      await db.batch(ann);
      return json({ erreur: 'La sélection n\'a pas pu être enregistrée. Tes neurones sont rendus.' }, 500);
    }
    return json({ ok: true, total, pret, budget: await etatBudgetCourse(db, u.id, jour, R, Cn), compte: await compte(db, u.id) });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
