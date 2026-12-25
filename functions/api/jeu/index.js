import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer, detailCourse, trouverReunion, norm } from '../../_pmu.js';
import { lireContenu } from '../../_auth.js';
import { fusionCoeurs } from '../../_coeurs.js';
import { statsJeu, classements, poids, MIN_TYPE, MIN_TOUT, MIN_JOURS, SERIE } from '../../_jeu_stats.js';
import { cache } from '../../_pmu.js';
import { prepJeu, compte, prog, programme, courseBrute, parisCourse, controler, ecrire, nomJeu, regler, jourParis, syntheseJour, budgetCourse, engagesCourse, TYPES, ORDRE, CREDIT, MISE_MIN, CLOTURE, razSiBesoin, RAZ_JOUR } from '../../_jeu.js';
import { synthesesOuvertes, limitation } from '../../_acces.js';
import { PAYS as PINT, syntheseInt } from '../../_annuaire_int.js';
import { statFr, bilanStatFr } from '../../_stat_fr.js';

// Synthèse du site sur une course de La Balançoire (05/12/2026, Bruno) : celle du course par course publié ce jour-là
// (réunion retrouvée par son hippodrome, comme la simulation de répartition), et pour le Quinté+ la synthèse du Quinté+.
async function syntheseSite(db, jour, reunions, R, course, partants) {
  const fr = jour.slice(8, 10) + '/' + jour.slice(5, 7) + '/' + jour.slice(0, 4);
  if ((course.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) {
    const q = (await lireContenu(db, 'quinte-' + jour)) || (await lireContenu(db, 'quinte'));
    if (q && q.date === fr && Array.isArray(q.synthese) && q.synthese.length) return { sel: q.synthese.slice(0, 8), nom: 'Synthèse N-TURF du Quinté+', choix: [], notes: [], reperes: [], hors: [] };
  }
  let cpc = await lireContenu(db, 'cpc-' + jour);
  if (!(cpc && Array.isArray(cpc.reunions))) { const c = await lireContenu(db, 'cpc'); cpc = c && c.date === fr && Array.isArray(c.reunions) ? c : null; }
  if (!cpc) return null;
  // coups de cœur saisis dans l'Administration (11/12/2026 : oubliés depuis le passage du course par course sur cette page)
  cpc = fusionCoeurs(cpc, (await lireContenu(db, 'coeurs-' + jour)) || (await lireContenu(db, 'coeurs')));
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
      const hors = [...new Set(choix.concat(notes, reperes, alerte.map((x) => x.n)))].filter((n) => !sel.includes(n));
      return { sel, nom: 'Synthèse N-TURF', choix, notes, reperes, alerte, hors };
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
  const u = await currentUser(db, request);
  if (!u && !visiteurOk) return { err: json({ erreur: 'Connecte-toi pour jouer à La Balançoire.' }, 401) };
  return { db, u };
}
function vuePari(x) {
  let j = {}; try { j = JSON.parse(x.jeu); } catch (e) { j = {}; }
  let detail = []; try { detail = x.detail ? JSON.parse(x.detail) : []; } catch (e) { detail = []; }
  detail = detail.map((d) => String(d).replace(/ €/g, ' neurones'));
  return { id: x.id, jour: x.jour, r: x.reunion, c: x.course, hippo: x.hippo, heure: x.heure, t: x.t, nom: nomJeu(j) || x.t, formule: x.formule,
    ecrit: ecrire(j), nb: x.nb, mise: x.mise, total: x.total, statut: x.statut, gains: x.gains, detail, cree: x.cree,
    annulable: x.statut === 'attente' && !!x.heure && Date.now() < x.heure - CLOTURE };
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  // Course par course (05/12/2026) : le programme et la course se consultent sans inscription (visiteur : 3 premiers de la synthèse, pas de jeu)
  const { err, db, u } = await base(env, request, !!(q.get('programme') || q.get('course') || q.get('statfr'))); if (err) return err;
  try { await regler(db); } catch (e) { /* on réessaiera */ }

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
    const hippo = (b.reu.hippodrome && (b.reu.hippodrome.libelleCourt || b.reu.hippodrome.libelleLong)) || 'R' + R;
    const mes = u ? (await db.prepare("SELECT * FROM bj_paris WHERE user_id = ? AND jour = ? AND reunion = ? AND course = ? AND statut != 'annule' ORDER BY id DESC").bind(u.id, jour, R, Cn).all()).results || [] : [];
    let site = null; try { site = await syntheseSite(db, jour, (p && p.programme && p.programme.reunions) || [], R, b.c, det.partants || []); } catch (e) { site = null; }
    // réunion étrangère du PMU (Belgique, Allemagne, Pays-Bas) : la synthèse N-TURF par les chiffres, la même qu'au Programme international
    const pc = b.reu.pays && b.reu.pays.code, cle = Object.keys(PINT).find((k) => PINT[k].pmu && PINT[k].pmu === pc);
    // course française sans synthèse publiée, ou réunion étrangère du PMU hors de nos pays (Argentine…) : le pronostic établi par les statistiques (4 chevaux au plus)
    if (!site && (pc === 'FRA' || !cle)) { try { const y = await statFr(db, jour, b.reu, b.c); if (y && y.sel && y.sel.length) site = { sel: y.sel, nom: 'Pronostic N-TURF établi par les statistiques', stat: true, provisoire: !y.cotes, choix: [], notes: [], reperes: [], hors: [] }; } catch (e) { /* plus tard */ } }
    if (!site && cle) { try { const y = await syntheseInt(db, cle, `${jour}_${900 + R}_${Cn}`); if (y && y.sel && y.sel.length) site = { sel: y.sel.slice(0, 4), stat: true, nom: 'Pronostic N-TURF établi par les statistiques', choix: [], notes: [], reperes: [], hors: [] }; } catch (e) { /* pas encore de synthèse */ } }
    // visiteur : les 3 premiers seulement, sans les marques de Bruno (règle des trois niveaux d'accès, _acces.js)
    // 15/12/2026 : membre qui n'a pas encore joué ce jour-là : 3 premiers aussi (une course jouée ici ouvre tout)
    const lim = site ? await limitation(db, u, jour) : false;
    if (site && lim) site = { nom: site.nom, stat: site.stat, provisoire: site.provisoire, sel: site.sel.slice(0, 3), masques: Math.max(0, site.sel.length - 3), choix: [], notes: [], reperes: [], hors: [] };
    return json({ visiteur: !u, jouer: lim === 'jouer', site, paysR: (b.reu.pays && b.reu.pays.code) || 'FRA',
      jour, r: R, c: Cn, hippo, course: { ...det, rapports: undefined }, rapports: det.rapports,
      paris: parisCourse(b.c), types: TYPES, ordre: ORDRE,
      ouvert: !!det.heure && Date.now() < det.heure - CLOTURE && !(det.arrivee || []).length, cloture: det.heure ? det.heure - CLOTURE : null,
      autres: (b.reu.courses || []).map((x) => ({ c: x.numOrdre, heure: x.heureDepart || null })),
      mesParis: mes.map(vuePari), compte: u ? await compte(db, u.id) : null,
    });
  }

  if (q.get('paris')) {
    const jour = isoOk(q.get('jour')) ? q.get('jour') : null;
    const rows = (jour
      ? await db.prepare("SELECT * FROM bj_paris WHERE user_id = ? AND jour = ? AND statut != 'annule' ORDER BY heure, id").bind(u.id, jour).all()
      : await db.prepare("SELECT * FROM bj_paris WHERE user_id = ? AND statut != 'annule' ORDER BY jour DESC, heure DESC, id DESC LIMIT 150").bind(u.id).all()).results || [];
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
    const S = await cache(db, 'jeu-stats', 300, () => statsJeu(db));
    const moi = S.find((x) => x.id === u.id) || null;
    const a = await synthesesOuvertes(db, u); // participants du jour seulement
    const regles = { minType: MIN_TYPE, minTout: MIN_TOUT, minJours: MIN_JOURS, serie: SERIE };
    if (!a) return json({ verrou: true, moi, regles });
    const sans = (i) => { const o = { ...i }; delete o.mise; delete o.gains; delete o.net; return o; };
    const membres = S.map((x) => ({ pseudo: x.pseudo, moi: x.id === u.id, tout: x.id === u.id ? x.tout : sans(x.tout), familles: x.familles.map((f) => (x.id === u.id ? f : sans(f))), valeur: x.valeur }))
      .sort((a, b) => b.tout.paris - a.tout.paris);
    return json({ moi, membres, classements: classements(S), regles });
  }


  // Bilan comptable du joueur (25/12/2026, Bruno) : tout vient de bj_mouv et bj_paris, aucun chiffre inventé.
  // GET ?bilan=jour|mois|tout
  // Comptabilité par paris de la période : mises des paris du jour/du mois, gains et régularisations
  // réellement perçus sur ces paris (correction comprise). Les régularisations sans pari sont comptées
  // à leur date, sur leur propre ligne, pour que le total des stats retombe sur les totaux du bilan.
  if (q.get('bilan')) {
    const per = ['jour', 'mois', 'tout'].includes(q.get('bilan')) ? q.get('bilan') : 'tout';
    const auj = jourParis();
    const debut = per === 'jour' ? auj : per === 'mois' ? auj.slice(0, 8) + '01' : '0000-01-01';
    const fin = per === 'jour' ? jourParis(1)
      : per === 'mois' ? (auj.slice(5, 7) === '12' ? (+auj.slice(0, 4) + 1) + '-01-01' : auj.slice(0, 5) + String(+auj.slice(5, 7) + 1).padStart(2, '0') + '-01')
      : '9999-12-31';
    const mouv = (await db.prepare(`SELECT m.id, m.quand, m.type, m.montant, m.texte, m.pari_id,
        p.jour AS pjour, p.reunion, p.course, p.hippo, p.t, p.statut, p.total AS pmise, p.gains AS pgains, p.jeu
      FROM bj_mouv m LEFT JOIN bj_paris p ON p.id = m.pari_id
      WHERE m.user_id = ? AND substr(m.quand, 1, 10) >= ? AND substr(m.quand, 1, 10) < ? ORDER BY m.id DESC LIMIT 500`).bind(u.id, debut, fin).all()).results || [];
    // Tous les paris de la période (sans limite) pour les totaux et les stats par type de jeu.
    const tousParis = (await db.prepare(`SELECT p.t, p.formule, p.jeu, p.statut, p.total,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type = 'gain'), 0) AS crediteGain,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('ajustement', 'correction')), 0) AS crediteRegul
      FROM bj_paris p WHERE p.user_id = ? AND p.jour >= ? AND p.jour < ? AND p.statut != 'annule'`).bind(u.id, debut, fin).all()).results || [];
    const sansPari = await db.prepare(`SELECT COALESCE(SUM(CASE WHEN type IN ('ajustement', 'correction') AND pari_id IS NULL THEN montant ELSE 0 END), 0) AS regul,
        COALESCE(SUM(CASE WHEN type = 'pret' THEN montant ELSE 0 END), 0) AS prets,
        COALESCE(SUM(CASE WHEN type = 'remboursement' THEN -montant ELSE 0 END), 0) AS remboursePicsou,
        COALESCE(SUM(CASE WHEN type IN ('banque', 'retrait') THEN -montant ELSE 0 END), 0) AS banqueNet
      FROM bj_mouv WHERE user_id = ? AND substr(quand, 1, 10) >= ? AND substr(quand, 1, 10) < ?
        AND (type IN ('pret', 'remboursement', 'banque', 'retrait')
          OR (type IN ('ajustement', 'correction') AND pari_id IS NULL))`).bind(u.id, debut, fin).first();
    const T = { mise: 0, gains: 0, rembourse: 0, prets: r2(sansPari && sansPari.prets),
      remboursePicsou: r2(sansPari && sansPari.remboursePicsou), regularisations: r2(sansPari && sansPari.regul),
      banqueNet: r2(sansPari && sansPari.banqueNet), annulations: 0 };
    const parType = {};
    const ligneType = (cle, nom) => parType[cle] || (parType[cle] = { cle, nom, paris: 0, gagnants: 0, regles: 0, mise: 0, percu: 0 });
    for (const x of tousParis) {
      let j = {}; try { j = JSON.parse(x.jeu); } catch (e) { j = {}; }
      let cle = x.t, nom = (TYPES[x.t] || {}).nom || x.t;
      if (x.t === 'MU') { // Multi détaillé en 4/5/6/7, toutes formules confondues
        const en = [4, 5, 6, 7].includes(+j.en) ? +j.en : (x.formule === 'unitaire' && (j.chevaux || []).length >= 4 && (j.chevaux || []).length <= 7 ? j.chevaux.length : 4);
        cle = 'MU' + en; nom = 'Multi en ' + en;
      }
      const L = ligneType(cle, nom);
      const mise = r2(x.total), percu = r2(r2(x.crediteGain) + r2(x.crediteRegul));
      L.paris++; L.mise = r2(L.mise + mise); L.percu = r2(L.percu + percu);
      if (x.statut === 'gagne') L.gagnants++;
      if (x.statut === 'gagne' || x.statut === 'perdu') L.regles++;
      T.mise = r2(T.mise + mise);
      if (x.statut === 'rembourse') T.rembourse = r2(T.rembourse + r2(x.crediteGain));
      else T.gains = r2(T.gains + r2(x.crediteGain));
      T.regularisations = r2(T.regularisations + r2(x.crediteRegul));
    }
    if (r2(sansPari && sansPari.regul) !== 0) {
      const L = ligneType('REGUL', 'Régularisations sans pari');
      L.percu = r2(sansPari.regul);
    }
    const finirLigne = (L) => ({ ...L, net: r2(L.percu - L.mise),
      reussite: L.regles ? r2(L.gagnants / L.regles * 100) : null,
      rendement: L.mise ? r2(L.percu / L.mise * 100) : null });
    const statsTypes = Object.values(parType).map(finirLigne)
      .sort((a, b) => (b.mise - a.mise) || a.nom.localeCompare(b.nom, 'fr'));
    T.resultatNet = r2(T.gains + T.rembourse + T.regularisations - T.mise);
    const totauxStats = finirLigne({ cle: 'TOTAL', nom: 'TOTAL',
      paris: statsTypes.reduce((s, x) => s + x.paris, 0),
      gagnants: statsTypes.reduce((s, x) => s + x.gagnants, 0),
      regles: statsTypes.reduce((s, x) => s + x.regles, 0),
      mise: T.mise, percu: r2(T.gains + T.rembourse + T.regularisations) });
    const paris = (await db.prepare(`SELECT p.*, COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('gain', 'ajustement', 'correction')), 0) AS credite
      FROM bj_paris p WHERE p.user_id = ? AND p.jour >= ? AND p.jour < ? AND p.statut != 'annule' ORDER BY p.jour DESC, p.id DESC LIMIT 300`).bind(u.id, debut, fin).all()).results || [];
    const cpt = await compte(db, u.id);
    return json({ periode: per, debut, fin, compte: cpt,
      solde: { capital: cpt.capital, banque: cpt.banque, dette: cpt.dette, engages: cpt.engages,
        net: r2(cpt.capital + cpt.banque + cpt.engages - cpt.dette) },
      totaux: T, statsTypes, totauxStats, nbMouvements: mouv.length, tronque: mouv.length >= 500,
      parisTronque: paris.length >= 300,
      mouvements: mouv.map((m) => { let nom = null; try { nom = m.jeu ? nomJeu(JSON.parse(m.jeu)) : null; } catch (e) { nom = m.t; }
        return { id: m.id, quand: m.quand, type: m.type, montant: r2(m.montant), texte: m.texte,
          pari: m.pari_id ? { id: m.pari_id, jour: m.pjour, r: m.reunion, c: m.course, hippo: m.hippo, nom: nom || m.t, statut: m.statut, mise: r2(m.pmise), gains: m.pgains == null ? null : r2(m.pgains) } : null }; }),
      paris: paris.map((x) => ({ ...vuePari(x), credite: r2(x.credite) })) });
  }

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
    const pret = await budgetCourse(db, u.id, jour, R, Cn);
    const dispoCapital = r2(cpt.capital + pret);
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
      await db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ?').bind(total, u.id).run();
      return json({ erreur: 'La sélection n\'a pas pu être enregistrée. Tes neurones sont rendus.' }, 500);
    }
    return json({ ok: true, total, compte: await compte(db, u.id) });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
