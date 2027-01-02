import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { peutBanc } from '../../_banc.js';
import { preparer, cache } from '../../_pmu.js';
import { prepChevaux } from '../../_chevaux.js';
import { prepEcurie, accesJeu, estOuvert, ouvertureDe, calculJour, marche, associations, etatJoueur, etatEntraineur, acheter, vendreBanque, annoncer, retirerAnnonce, annonces, acheterAnnonce, ecrireRecit, recitsCheval, creerGroupe, chevalGroupe, campagneGroupe, acheterPartsGroupe, groupes, formuleCarriere, annoncerParts, retirerAnnonceParts, acheterAnnonceParts, casserGroupe, nomValide, casaqueValide, meta, setMeta, fil, filLire, classements, ficheEcurie, recitsAValider, recitsTraites, validerRecit, eligiblesEleveur, compteursEleveur, acheterDroit, annoncerDroit, acheterAnnonceDroit, droitsJoueur, annoncesDroits, virerConcours, MAX_DROITS, PART_DROIT, TAUX_ELEVEUR, seuilPermis, limiteDroits,
  CAPITAL, PARTS, PENSIONS, FRAIS_AN, MAX_CHEVAUX, MAX_PRINCIPALE, MAX_COTE, choisirSpecialite, CREDIT_JOURS, SUPPLEMENT_MOIS } from '../../_ecurie.js';
import { jourParis } from '../../_acces.js';
import { regler as reglerMontes, recitsMonteAValider, validerRecitMonte, recitsMonteCheval } from '../../_monte.js';
import { gainsDuJour, faireSoins, alerteSoinsVue, suiviSoins, etatPalefrenier, inscrirePalefrenier, retirerPalefrenier, creerContratSoins, terminerContratSoins, changerContratSoins, etatGarconVoyage, inscrireGarconVoyage, retirerGarconVoyage, faireVoyageJour, validerStructureEntraineur } from '../../_ecurie.js';
import { avancer as avancerPartants } from '../../_alertes.js';
import { avancerAnnuaire } from '../../_annuaire.js';
import { commentairesAValider, validerCommentaireTM, commentairesCheval } from '../../_commentaires_tm.js';
import { initConcours, calculerSiPret, parisJour, grosScoreJour } from '../../_concours.js';
import { appliquerCadeauNouvelAn } from '../../_cadeau_nouvel_an.js';

// Racing Life (18/12/2026) — API du jeu. Tant que Bruno ne l'a pas ouvert, seuls l'administrateur et les testeurs du Banc d'essai jouent.
async function base(env, request) {
  if (!env.DB) return { r: noDb() };
  await initDb(env.DB);
  // 02/01/2027 (Bruno : pages Racing Life longues à afficher) : une fois les tables
  // prêtes, un marqueur évite de rejouer toutes les créations/colonnes à chaque visite.
  // À augmenter si prepEcurie/prepChevaux ajoutent un jour une table ou une colonne.
  let dejaPret = false;
  try { dejaPret = !!(await env.DB.prepare("SELECT 1 FROM ec_meta WHERE cle = 'prep_racing_life_v2'").first()); } catch (e) {}
  if (!dejaPret) {
    await Promise.all([preparer(env.DB), prepChevaux(env.DB), prepEcurie(env.DB)]);
    try { await env.DB.prepare("INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES ('prep_racing_life_v2', '1')").run(); } catch (e) {}
  }
  const [, u] = await Promise.all([
    appliquerCadeauNouvelAn(env.DB).catch(() => {}),
    currentUser(env.DB, request),
  ]);
  const [testeur, ouvert, grOuv] = await Promise.all([
    peutBanc(env.DB, u).catch(() => false),
    estOuvert(env.DB),
    meta(env.DB, 'groupes_ouvert', '0').then((v) => v === '1'),
  ]);
  const [acces, ouverture] = await Promise.all([
    accesJeu(env.DB, u, testeur),
    ouvert ? Promise.resolve(0) : ouvertureDe(env.DB),
  ]);
  return { db: env.DB, u, testeur, acces, ouvert, ouverture,
    groupes: grOuv || !!(u && (u.role === 'admin' || testeur)), grOuv };
}
const regles = { capital: CAPITAL, parts: PARTS, pensions: PENSIONS, frais_an: FRAIS_AN, max_chevaux: MAX_CHEVAUX, max_principale: MAX_PRINCIPALE, max_cote: MAX_COTE, credit_jours: CREDIT_JOURS, supplement_mois: SUPPLEMENT_MOIS };

export async function onRequestGet({ request, env, waitUntil }) {
  const b = await base(env, request); if (b.r) return b.r;
  const url = new URL(request.url);
  // tableau de bord de l'administrateur
  if (url.searchParams.has('admin')) {
    if (!b.u || b.u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    const q = async (s) => (await b.db.prepare(s).first()) || {};
    return json({ ouvert: b.ouvert, ouverture: b.ouverture, calc: await meta(b.db, 'calc', null),
      joueurs: (await q('SELECT COUNT(*) n, COALESCE(SUM(tresor),0) t FROM ec_joueurs')),
      chevaux: (await q("SELECT COUNT(*) n FROM ec_chevaux WHERE etat = 'actif'")),
      gains: (await q("SELECT COALESCE(SUM(montant),0) s FROM ec_mouv WHERE type = 'gain'")),
      frais: (await q("SELECT COALESCE(SUM(montant),0) s FROM ec_mouv WHERE type = 'pension'")),
      top: ((await b.db.prepare('SELECT nom, tresor FROM ec_joueurs ORDER BY tresor DESC LIMIT 10').all()).results || []),
      // 21/12/2026 : comptes rendus à valider (400 fers) et reportages en attente (10 000 fers, validés dans le Journal)
      recits: await recitsAValider(b.db),
      recitsTraites: await recitsTraites(b.db),
      recitsMonte: await recitsMonteAValider(b.db),
      commentaires: await commentairesAValider(b.db),
      soins: await suiviSoins(b.db),
      reportages: await (async () => { try { return ((await b.db.prepare("SELECT b.id, b.titre, b.cree, u.pseudo FROM billets b JOIN users u ON u.id = b.auteur_id WHERE b.type = 'reportage' AND b.statut = 'attente' ORDER BY b.id").all()).results || []); } catch (e) { return []; } })() });
  }
  // récits des propriétaires d'un cheval : publics (fiche du cheval)
  if (url.searchParams.has('recits')) return json({ recits: await recitsCheval(b.db, url.searchParams.get('recits'), url.searchParams.get('fam')),
    recitsMonte: await recitsMonteCheval(b.db, url.searchParams.get('recits'), url.searchParams.get('fam')),
    commentaires: await commentairesCheval(b.db, url.searchParams.get('recits'), url.searchParams.get('fam')) });
  // 25/12/2026 (Bruno) : fiche publique d'une écurie — l'économie du jeu est visible pour tout un chacun
  if (url.searchParams.has('fiche')) { const f = await ficheEcurie(b.db, url.searchParams.get('fiche')); return f ? json({ fiche: f }) : json({ erreur: 'Écurie introuvable.' }, 404); }
  // 20/12/2026 (Bruno) : allocations versées le jour même, une demi-heure après la course (le bandeau appelle souvent cette adresse)
  // 02/01/2027 (Bruno) : les règlements de fond ne bloquent plus l'affichage des pages
  // Racing Life. Ils tournent en arrière-plan à chaque visite, comme déjà pour Éleveur.
  const fondGeneral = (async () => {
    // 02/01/2027 (Bruno : toujours lent) : un seul passage de fond toutes les
    // 3 minutes pour tout le site. Avant, chaque page relançait les cinq
    // règlements en arrière-plan et ils se gênaient dans la même base.
    let lancer = false;
    try {
      const maintenant = Date.now();
      const r = await b.db.prepare("INSERT INTO ec_meta (cle, valeur) VALUES ('fond_racing_life', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur WHERE CAST(ec_meta.valeur AS INTEGER) < ?")
        .bind(String(maintenant), maintenant - 180000).run();
      lancer = !!(r && r.meta && r.meta.changes > 0);
    } catch (e) {}
    if (!lancer) return;
    try { await avancerPartants(b.db, 4); } catch (e) {}
    try { await gainsDuJour(b.db); } catch (e) {}
    try { await calculJour(b.db); } catch (e) {}
    try { await reglerMontes(b.db); } catch (e) {}
    try { await avancerAnnuaire(b.db, 3); } catch (e) {}
  })();
  if (waitUntil) waitUntil(fondGeneral);
  // 20/12/2026 : le fil des écuries (public) et le bandeau de Racing Life (?fil=1&n=…&avant=id)
  if (url.searchParams.has('fil')) {
    const n = Math.max(1, Math.min(100, parseInt(url.searchParams.get('n') || '60', 10) || 60));
    const avant = parseInt(url.searchParams.get('avant') || '0', 10) || 0;
    // Bandeau demandé à chaque page : réponse gardée 60 secondes, le fil reste frais à la minute.
    const reponseFil = await cache(b.db, 'ec-fil-bandeau-' + n + '-' + avant, 60, async () => {
      let tete = null, teteT = null;
      try { const C = await classements(b.db); tete = C.patrimoine[0] || null; teteT = C.tresorerie[0] || null; } catch (e) {}
      let grosScore = null;
      try { await initConcours(b.db); await calculerSiPret(b.db, parisJour()); grosScore = await grosScoreJour(b.db, 'tm'); } catch (e) {}
      let ecuries = []; try { ecuries = ((await b.db.prepare('SELECT nom FROM ec_joueurs WHERE bloque = 0 ORDER BY LENGTH(nom) DESC LIMIT 200').all()).results || []).map((x) => x.nom); } catch (e) {}
      return { ecuries, fil: await filLire(b.db, n, avant), grosScore,
        tete: tete ? { nom: tete.nom, patrimoine: tete.patrimoine } : null, teteT: teteT ? { nom: teteT.nom, tresor: teteT.tresor } : null };
    });
    return json(reponseFil);
  }
  if (!b.acces) return json({ acces: false, ouvert: b.ouvert, ouverture: b.ouverture, connecte: !!b.u, regles });
  // 26/12/2026 (Bruno : page Éleveur très lente) : servie avant les gros calculs, en parallèle,
  // les calculs de fond partent en arrière-plan sans bloquer l'affichage.
  if (url.searchParams.has('eleveur')) {
    if (!b.u) return json({ erreur: 'connexion' }, 401);
    const fam = url.searchParams.get('fam') === 'Galop' ? 'Galop' : 'Trot', q = (url.searchParams.get('q') || '').slice(0, 30);
    let dispo = [], err = false, compteurs = { trot: 0, galop: 0 };
    const [dj, ann, joueur] = await Promise.all([
      droitsJoueur(b.db, b.u.id), annoncesDroits(b.db, b.u.id),
      b.db.prepare('SELECT nom, tresor, tresor_c FROM ec_joueurs WHERE uid = ?').bind(b.u.id).first(),
      eligiblesEleveur(b.db, fam, q).then((x) => { dispo = x; }).catch(() => { err = true; }),
      compteursEleveur(b.db).then((x) => { compteurs = x; }).catch(() => {}),
    ]);
    const lim = joueur ? await limiteDroits(b.db, b.u.id, joueur).catch(() => null) : null;
    return json({ fam, dispo: dispo.slice(0, 300), compteurs, erreurListe: err, ...dj, annonces: ann,
      regles: { max: lim ? lim.max : MAX_DROITS, fortune: lim ? lim.fortune : null, paliers: lim ? lim.paliers : null, prochain: lim ? lim.prochain : null, part: PART_DROIT, taux: TAUX_ELEVEUR, seuil: seuilPermis() }, joueur });
  }
  if (url.searchParams.has('entraineur')) {
    if (!b.u) return json({ erreur: 'connexion' }, 401);
    return json({ acces: true, ouvert: b.ouvert, joueur: await etatEntraineur(b.db, b.u.id) });
  }
  if (url.searchParams.has('palefrenier')) {
    if (!b.u) return json({ erreur: 'connexion' }, 401);
    return json({ acces: true, ouvert: b.ouvert, ...(await etatPalefrenier(b.db, b.u.id)) });
  }
  if (url.searchParams.has('garcon-voyage')) {
    if (!b.u) return json({ erreur: 'connexion' }, 401);
    return json({ acces: true, ouvert: b.ouvert, ...(await etatGarconVoyage(b.db, b.u.id)) });
  }
  if (url.searchParams.has('marche')) {
    // le marché sans recherche est gardé 15 minutes (calcul des prix assez lourd : fiches + allocations des dernières courses)
    const fam = url.searchParams.get('fam') === 'Galop' ? 'Galop' : 'Trot', age = ['jeunes', 'confirmes', '2', '3', '4', '5', '6', '7p'].includes(url.searchParams.get('age')) ? url.searchParams.get('age') : '', q = (url.searchParams.get('q') || '').slice(0, 30);
    const tri = ['bas', 'haut'].includes(url.searchParams.get('tri')) ? url.searchParams.get('tri') : '';
    let pmin = Math.max(0, parseInt(url.searchParams.get('pmin') || '0', 10) || 0), pmax = Math.max(0, parseInt(url.searchParams.get('pmax') || '0', 10) || 0);
    if (pmin && pmax && pmin > pmax) { const t = pmin; pmin = pmax; pmax = t; }
    const liste = (q || pmin || pmax) ? await marche(b.db, { fam, q, age, tri, pmin, pmax }) : await cache(b.db, `ec-marche-plat-${fam}-${age}-${tri}-${jourParis(0)}`, 900, () => marche(b.db, { fam, age, tri }));
    const pris = new Set(((await b.db.prepare("SELECT nom FROM ec_chevaux WHERE etat = 'actif' AND fam = ?").bind(fam).all()).results || []).map((x) => x.nom));
    return json({ chevaux: (liste || []).filter((c) => !pris.has(c.nom)), assoc: await associations(b.db, b.u.id), annonces: await annonces(b.db, b.u.id) });
  }
  if (url.searchParams.has('classement')) {
    const C = await classements(b.db);
    return json({ classement: C.tresorerie, patrimoine: C.patrimoine, tresorerie: C.tresorerie });
  }
  if (url.searchParams.has('groupes')) {
    if (!b.groupes) return json({ groupes: false });
    return json({ groupes: true, grOuv: b.grOuv, admin: b.u.role === 'admin', ...(await groupes(b.db, b.u.id)) });
  }
  return json({ acces: true, ouvert: b.ouvert, ouverture: b.ouverture, regles, groupes: b.groupes, joueur: await etatJoueur(b.db, b.u.id) });
}

export async function onRequestPost({ request, env }) {
  const b = await base(env, request); if (b.r) return b.r;
  if (!b.u) return json({ erreur: 'Connectez-vous pour jouer.' }, 401);
  let d = {}; try { d = await request.json(); } catch (e) { return json({ erreur: 'Demande illisible.' }, 400); }
  if (d.action === 'ouvrir' || d.action === 'fermer') {
    if (b.u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    await setMeta(b.db, 'ouvert', d.action === 'ouvrir' ? '1' : '0');
    if (d.action === 'fermer') await setMeta(b.db, 'ouverture', '0'); // refermer annule aussi l'ouverture programmée
    return json({ ok: true, ouvert: d.action === 'ouvrir' });
  }
  if (!b.acces) return json({ erreur: 'Le jeu ouvre bientôt.' }, 403);
  // soins quotidiens (25/12/2026) : hors anti-rafale, ce sont des gestes groupés et sans enjeu financier direct
  if (d.action === 'soins' || d.action === 'soins_vu') {
    const r = d.action === 'soins'
      ? await faireSoins(b.db, b.u.id, { cheval: parseInt(d.cheval, 10) || null, tournee: d.tournee || null, tache: d.tache || null, ecurie: !!d.ecurie, charge: !!d.charge })
      : await alerteSoinsVue(b.db, b.u.id);
    return json(r.erreur ? r : { ...r, joueur: await etatJoueur(b.db, b.u.id) }, r.erreur ? 400 : 200);
  }
  // anti-rafale : une action toutes les 2 secondes par joueur
  const k = 'ec-act-' + b.u.id, last = +(await meta(b.db, k, '0'));
  if (Date.now() - last < 2000) return json({ erreur: 'Doucement : une action toutes les 2 secondes.' }, 429);
  await setMeta(b.db, k, Date.now());
  // 20/12/2026 (Bruno) : changer le nom de son écurie (unique, comme à la création)
  if (d.action === 'renommer') {
    const nom = nomValide(d.nom);
    if (!nom) return json({ erreur: 'Nom d\'écurie : 3 à 40 caractères (lettres, chiffres, espaces).' }, 400);
    const j = await b.db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(b.u.id).first();
    if (!j) return json({ erreur: 'Créez d\'abord votre écurie.' }, 400);
    if (j.nom === nom) return json({ ok: true });
    if (await b.db.prepare('SELECT 1 FROM ec_joueurs WHERE nom = ? AND uid <> ?').bind(nom, b.u.id).first()) return json({ erreur: 'Ce nom d\'écurie est déjà pris.' }, 400);
    try { if (await b.db.prepare('SELECT 1 FROM ec_groupes WHERE nom = ? AND uid <> ?').bind(nom, b.u.id).first()) return json({ erreur: 'Ce nom est déjà pris par une écurie de groupe.' }, 400); } catch (e) {}
    try { await b.db.prepare('UPDATE ec_joueurs SET nom = ? WHERE uid = ?').bind(nom, b.u.id).run(); }
    catch (e) { return json({ erreur: 'Ce nom d\'écurie est déjà pris.' }, 400); }
    return json({ ok: true, nom });
  }
  if (d.action === 'creer') {
    const nom = nomValide(d.nom), cas = casaqueValide(d.casaque);
    if (!nom) return json({ erreur: 'Nom d\'écurie : 3 à 40 caractères (lettres, chiffres, espaces).' }, 400);
    if (!cas) return json({ erreur: 'Choisissez les deux couleurs de votre casaque.' }, 400);
    if (d.majeur !== true) return json({ erreur: 'Cochez la case « Je certifie avoir 18 ans ou plus » : Racing Life est réservé aux personnes majeures.' }, 400);
    if (await b.db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(b.u.id).first()) return json({ erreur: 'Vous avez déjà une écurie.' }, 400);
    if (await b.db.prepare('SELECT 1 FROM ec_joueurs WHERE nom = ?').bind(nom).first()) return json({ erreur: 'Ce nom d\'écurie est déjà pris.' }, 400);
    const auj = jourParis(0);
    await b.db.batch([
      b.db.prepare('INSERT INTO ec_joueurs (uid, nom, casaque, tresor, cree, calc, specialite) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(b.u.id, nom, JSON.stringify(cas), CAPITAL, auj, auj, d.fam === 'Galop' ? 'Galop' : 'Trot'),
      b.db.prepare("INSERT INTO ec_mouv (uid, jour, type, montant, libelle, cle) VALUES (?, ?, 'capital', ?, 'Capital de départ', ?)").bind(b.u.id, auj, CAPITAL, 'cap-' + b.u.id),
    ]);
    await fil(b.db, 'ecurie', `🆕 Nouvelle écurie : ${nom}`);
    return json({ ok: true, joueur: await etatJoueur(b.db, b.u.id) });
  }
  if (['palefrenier_inscrire', 'palefrenier_retirer', 'contrat_soins_creer', 'contrat_soins_terminer', 'contrat_soins_changer'].includes(d.action)) {
    const r = d.action === 'palefrenier_inscrire' ? await inscrirePalefrenier(b.db, b.u.id, d)
      : d.action === 'palefrenier_retirer' ? await retirerPalefrenier(b.db, b.u.id)
      : d.action === 'contrat_soins_creer' ? await creerContratSoins(b.db, b.u.id, d)
      : d.action === 'contrat_soins_changer' ? await changerContratSoins(b.db, b.u.id, d)
      : await terminerContratSoins(b.db, b.u.id, d.id);
    return json(r.erreur ? r : { ...r, palefrenier: await etatPalefrenier(b.db, b.u.id) }, r.erreur ? 400 : 200);
  }
  if (['garcon_voyage_inscrire', 'garcon_voyage_retirer', 'garcon_voyage_mission'].includes(d.action)) {
    const r = d.action === 'garcon_voyage_inscrire' ? await inscrireGarconVoyage(b.db, b.u.id, d)
      : d.action === 'garcon_voyage_retirer' ? await retirerGarconVoyage(b.db, b.u.id)
      : await faireVoyageJour(b.db, b.u.id, d);
    return json(r.erreur ? r : { ...r, garconVoyage: await etatGarconVoyage(b.db, b.u.id) }, r.erreur ? 400 : 200);
  }
  if (d.action === 'entraineur_structure') {
    const r = await validerStructureEntraineur(b.db, b.u.id, d);
    return json(r, r.erreur ? 400 : 200);
  }
  const rep0 = async (r) => json(r.erreur ? r : { ...r, joueur: await etatJoueur(b.db, b.u.id) }, r.erreur ? 400 : 200);
  if (d.action === 'specialite') return rep0(await choisirSpecialite(b.db, b.u.id, d.fam));
  if (d.action === 'acheter') { const r = await acheter(b.db, b.u.id, d); return json(r.erreur ? r : { ...r, joueur: await etatJoueur(b.db, b.u.id) }, r.erreur ? 400 : 200); }
  const rep = async (r) => json(r.erreur ? r : { ...r, joueur: await etatJoueur(b.db, b.u.id) }, r.erreur ? 400 : 200);
  // 20/12/2026 : « vendre » = revente immédiate à la banque, à moitié prix ; sinon annonce au prix choisi
  if (d.action === 'vendre' || d.action === 'banque') return rep(await vendreBanque(b.db, b.u.id, parseInt(d.cheval, 10)));
  if (d.action === 'annoncer') return rep(await annoncer(b.db, b.u.id, parseInt(d.cheval, 10), d.prix));
  if (d.action === 'retirer_annonce') return rep(await retirerAnnonce(b.db, b.u.id, parseInt(d.cheval, 10)));
  if (d.action === 'acheter_annonce') return rep(await acheterAnnonce(b.db, b.u.id, parseInt(d.annonce, 10)));
  if (d.action === 'recit') return rep(await ecrireRecit(b.db, b.u.id, d));
  if (d.action === 'groupes_ouvrir') {
    if (b.u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    await setMeta(b.db, 'groupes_ouvert', d.ouvrir ? '1' : '0');
    return json({ ok: true });
  }
  if (['groupe_creer', 'groupe_cheval', 'groupe_campagne', 'groupe_acheter', 'carriere', 'parts_annoncer', 'parts_retirer', 'parts_acheter', 'groupe_casser'].includes(d.action) && !b.groupes)
    return json({ erreur: 'Les écuries de groupe et la carrière de course arrivent bientôt.' }, 403);
  if (d.action === 'groupe_creer') return rep(await creerGroupe(b.db, b.u.id, d));
  if (d.action === 'groupe_cheval') return rep(await chevalGroupe(b.db, b.u.id, parseInt(d.cheval, 10), !!d.dedans));
  if (d.action === 'groupe_campagne') return rep(await campagneGroupe(b.db, b.u.id, d));
  if (d.action === 'groupe_acheter') return rep(await acheterPartsGroupe(b.db, b.u.id, parseInt(d.groupe, 10), d.nb));
  if (d.action === 'parts_annoncer') return rep(await annoncerParts(b.db, b.u.id, parseInt(d.groupe, 10), d.nb, d.prix));
  if (d.action === 'parts_retirer') return rep(await retirerAnnonceParts(b.db, b.u.id, parseInt(d.groupe, 10)));
  if (d.action === 'parts_acheter') return rep(await acheterAnnonceParts(b.db, b.u.id, parseInt(d.annonce, 10)));
  if (d.action === 'groupe_casser') return rep(await casserGroupe(b.db, b.u.id));
  if (d.action === 'carriere') return rep(await formuleCarriere(b.db, b.u.id, parseInt(d.cheval, 10), !!d.on));
  if (d.action === 'recit_valider') {
    if (b.u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    const r = await validerRecit(b.db, parseInt(d.id, 10) || 0, d.ok !== false);
    return json(r, r.erreur ? 400 : 200);
  }
  if (d.action === 'recit_monte_valider') {
    if (b.u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    const r = await validerRecitMonte(b.db, parseInt(d.id, 10) || 0, d.ok !== false);
    return json(r, r.erreur ? 400 : 200);
  }
  if (d.action === 'commentaire_valider') {
    if (b.u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    const r = await validerCommentaireTM(b.db, parseInt(d.id, 10) || 0, d.ok !== false);
    return json(r, r.erreur ? 400 : 200);
  }
  if (d.action === 'virer_concours') return rep(await virerConcours(b.db, b.u.id, d.montant));
  if (d.action === 'droit_acheter') { const r = await acheterDroit(b.db, b.u.id, d); return json(r, r.erreur ? 400 : 200); }
  if (d.action === 'droit_annoncer') { const r = await annoncerDroit(b.db, b.u.id, parseInt(d.id, 10) || 0, d.prix); return json(r, r.erreur ? 400 : 200); }
  if (d.action === 'droit_acheter_annonce') { const r = await acheterAnnonceDroit(b.db, b.u.id, parseInt(d.id, 10) || 0); return json(r, r.erreur ? 400 : 200); }
  if (d.action === 'supprimer_recit') {
    if (b.u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    await b.db.prepare('DELETE FROM ec_recits WHERE id = ?').bind(parseInt(d.id, 10) || 0).run();
    return json({ ok: true });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
