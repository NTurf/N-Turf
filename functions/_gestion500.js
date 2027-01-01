// Gestion d'étude 500 € par jeu, année 2027 (Bruno, 01/01/2027).
// Cinq caisses de départ strictement séparées : aucun puisage entre jeux,
// aucune martingale, aucun argent réel. Deux caisses conditionnelles, le
// 2 sur 4 puis le CGP, ne peuvent ouvrir que lorsque la trésorerie totale
// atteint leur seuil ; leur capital de 75 € est alors prélevé uniquement
// sur les gains excédentaires des caisses au-dessus de leur départ, jamais
// sur une caisse repassée sous son capital de départ. La sélection du jour est reprise des
// sélections déjà figées avant le départ (cheval du Quinté, cheval du jour,
// cinq premiers chevaux du ticket) et gelée ici avec sa mise. Le règlement
// se fait aux rapports officiels, chaque gain revient dans sa propre caisse.
import { detailCourse } from './_pmu.js';
import { prog, courseBrute, jourParis, evaluer } from './_jeu.js';

export const GESTION500_DEBUT = '2027-01-01';
export const GESTION500_FIN = '2027-12-31';
export const GESTION500_JEUX = [
  { id: 'cheval-quinte', nom: 'Cheval du Quinté', allocation: 150, base: 4, ecartConnu: 38, plafond: 8,
    baseTexte: '2 € gagnant + 2 € placé', palier: 8, palierTexte: '4 € gagnant + 4 € placé' },
  { id: 'cheval-jour', nom: 'Cheval du jour', allocation: 100, base: 4, ecartConnu: 25, plafond: 8,
    baseTexte: '2 € gagnant + 2 € placé', palier: 8, palierTexte: '4 € gagnant + 4 € placé' },
  { id: 'tierce5', nom: 'Tiercé en 5 chevaux', allocation: 100, base: 5, ecartConnu: 20, plafond: 10,
    baseTexte: '5 € en Flexi 50 %', palier: 10, palierTexte: 'deux tickets de 5 € en Flexi 50 %' },
  { id: 'multi', nom: 'Multi', allocation: 75, base: 3, ecartConnu: 25, plafond: 6,
    baseTexte: 'Multi en 5 chevaux : 3 €', palier: 3.75, palierTexte: 'Multi en 4, 5 chevaux, Flexi 25 % : 3,75 €' },
  { id: 'quinte5', nom: 'Quinté en 5 chevaux', allocation: 75, base: 2, ecartConnu: 38, plafond: 4,
    baseTexte: 'un ticket de 2 €', palier: 4, palierTexte: 'deux tickets de 2 €' },
];
export const GESTION500_CONDITIONNELS = [
  { id: 'deux-sur-quatre', nom: '2 sur 4 en 3 chevaux', allocation: 75, base: 4.5, ecartConnu: 17, plafond: 9,
    baseTexte: '3 premiers chevaux du ticket : 4,50 € en Flexi 50 %', palier: 9,
    palierTexte: 'deux tickets de 4,50 € en Flexi 50 %', seuilOuverture: 650, conditionnelle: true },
  { id: 'cgp3', nom: 'CGP en 3 chevaux', allocation: 75, base: 6, ecartConnu: 13, plafond: 12,
    baseTexte: 'couplé gagnant + couplé placé, 3 chevaux : 6 € en Flexi 50 %', palier: 12,
    palierTexte: 'couplé gagnant + couplé placé en plein : 12 €', seuilOuverture: 800, conditionnelle: true },
];
const GESTION500_TOUS = [...GESTION500_JEUX, ...GESTION500_CONDITIONNELS];
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const jeuDe = (id) => GESTION500_TOUS.find((j) => j.id === id);

// Décision déterministe, écrite sur la page : chaque jour où une sélection
// est figée avant le départ, la caisse joue sa mise de base si elle peut la
// payer. Elle ne passe au palier supérieur que si elle a gagné et atteint
// 150 % de son capital de départ. L'écart en cours ne fait jamais doubler
// la mise : il est affiché à côté de l'écart connu qui a dimensionné la
// caisse. Si la caisse ne peut plus payer la mise de base, elle s'arrête.
export function decisionGestion500(jeu, capital) {
  const c = r2(capital), seuil = r2(jeu.allocation * 1.5);
  if (c < jeu.base) return { mise: 0, palier: false, arret: true, seuil,
    texte: 'Caisse arrêtée : il ne reste pas assez pour payer la mise de base. Aucun argent pris dans les autres caisses.' };
  if (c >= seuil) return { mise: Math.min(jeu.palier, jeu.plafond), palier: true, arret: false, seuil,
    texte: 'Palier gagné : la caisse a atteint 150 % de son capital de départ.' };
  return { mise: jeu.base, palier: false, arret: false, seuil,
    texte: 'Mise de base : la caisse n’a pas encore atteint le seuil du palier gagné.' };
}

let pret = false;
export async function initGestion500(db) {
  if (pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS td_gestion500 (
    date TEXT NOT NULL, jeu TEXT NOT NULL, r INTEGER, c INTEGER,
    hippodrome TEXT, course TEXT, heure INTEGER, selection TEXT, noms TEXT,
    capital_avant REAL, mise REAL NOT NULL DEFAULT 0, formule TEXT,
    statut TEXT NOT NULL DEFAULT 'attente', gain REAL, arrivee TEXT, detail TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT,
    PRIMARY KEY (date, jeu))`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS td_gestion500_ouvertures (
    jeu TEXT PRIMARY KEY, date TEXT NOT NULL, seuil REAL NOT NULL,
    capital_total REAL NOT NULL, montant REAL NOT NULL, sources TEXT NOT NULL,
    cree TEXT NOT NULL DEFAULT (datetime('now')))`).run();
  pret = true;
}

async function lignes(db) {
  return (await db.prepare('SELECT * FROM td_gestion500 ORDER BY date ASC, jeu ASC').all()).results || [];
}

async function ouvertures(db) {
  return (await db.prepare('SELECT * FROM td_gestion500_ouvertures ORDER BY date ASC, jeu ASC').all()).results || [];
}

// Capital d'une caisse avant un jour donné : allocation de départ plus les
// nets réglés des jours précédents. Un jour précédent encore en attente
// bloque le figement suivant : on ne décide jamais une mise sur un capital
// pas encore connu.
function etatCaisse(rows, jeu, avant, ouv = []) {
  const passees = rows.filter((x) => x.jeu === jeu.id && x.date < avant);
  const enAttente = passees.some((x) => x.statut === 'attente');
  const reglees = passees.filter((x) => x.statut !== 'attente' && x.statut !== 'arret');
  // Transferts d'ouverture des caisses conditionnelles : débités seulement
  // aux caisses donneuses, à partir du jour d'ouverture inclus.
  let transferts = 0;
  for (const o of ouv) {
    if (o.date > avant) continue;
    for (const s of JSON.parse(o.sources || '[]'))
      if (s.jeu === jeu.id) transferts = r2(transferts + (Number(s.montant) || 0));
  }
  const capital = r2(jeu.allocation - transferts
    + reglees.reduce((s, x) => s + (Number(x.gain) || 0) - (Number(x.mise) || 0), 0));
  let ecartEnCours = 0;
  for (let i = reglees.length - 1; i >= 0; i--) {
    if ((Number(reglees[i].gain) || 0) > 0) break;
    ecartEnCours++;
  }
  return { capital, ecartEnCours, enAttente, transferts };
}

// Ouverture des caisses conditionnelles, dans l'ordre 2 sur 4 puis CGP.
// Jamais pendant qu'une ligne est en attente : le capital total doit être
// entièrement réglé et connu. Le transfert de 75 € est prélevé sur les
// seuls excédents au-dessus du capital de départ, plus gros excédent
// d'abord ; aucune caisse donneuse ne repasse sous son départ. La clé
// primaire sur le jeu empêche toute double ouverture.
async function ouvrirConditionnelles(db) {
  const auj = jourParis();
  if (auj < GESTION500_DEBUT || auj > GESTION500_FIN) return;
  const rows = await lignes(db);
  if (rows.some((x) => x.statut === 'attente')) return;
  let ouv = await ouvertures(db);
  for (const jeu of GESTION500_CONDITIONNELS) {
    if (ouv.some((o) => o.jeu === jeu.id)) continue;
    const actives = [...GESTION500_JEUX,
      ...GESTION500_CONDITIONNELS.filter((j) => ouv.some((o) => o.jeu === j.id))];
    const etats = actives.map((j) => ({ jeu: j, capital: etatCaisse(rows, j, '9999-12-31', ouv).capital }));
    const total = r2(etats.reduce((s, e) => s + e.capital, 0));
    if (total < jeu.seuilOuverture) break; // ordre imposé : 2 sur 4 avant CGP
    let reste = jeu.allocation;
    const sources = [];
    for (const e of etats.filter((e) => e.capital > e.jeu.allocation)
      .sort((a, b) => (b.capital - b.jeu.allocation) - (a.capital - a.jeu.allocation))) {
      if (reste <= 0) break;
      const montant = r2(Math.min(reste, e.capital - e.jeu.allocation));
      if (montant > 0) { sources.push({ jeu: e.jeu.id, nom: e.jeu.nom, montant }); reste = r2(reste - montant); }
    }
    if (reste > 0) break; // excédents insuffisants : on n'ouvre pas
    await db.prepare(`INSERT OR IGNORE INTO td_gestion500_ouvertures
      (jeu, date, seuil, capital_total, montant, sources) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(jeu.id, auj, jeu.seuilOuverture, total, jeu.allocation, JSON.stringify(sources)).run();
    ouv = await ouvertures(db);
  }
}

async function sources(db, iso) {
  const out = {};
  try {
    const q = await db.prepare('SELECT * FROM td_cheval_jour WHERE date = ?').bind(iso).first();
    if (q && q.n) out['cheval-quinte'] = { r: q.r, c: q.c, hippodrome: q.hippodrome, course: q.course,
      heure: q.heure, selection: [q.n], noms: q.nom ? { [q.n]: q.nom } : {} };
  } catch (e) { /* table pas encore créée : rien à figer */ }
  try {
    const v = await db.prepare('SELECT * FROM td_vrai_cheval_jour WHERE date = ?').bind(iso).first();
    if (v && v.n) out['cheval-jour'] = { r: v.r, c: v.c, hippodrome: v.hippodrome, course: v.course,
      heure: v.heure, selection: [v.n], noms: v.nom ? { [v.n]: v.nom } : {} };
  } catch (e) { /* idem */ }
  try {
    const t = await db.prepare('SELECT * FROM td_ticket_test WHERE date = ?').bind(iso).first();
    const chevaux = t ? JSON.parse(t.chevaux || '[]').map(Number).filter((n) => n > 0) : [];
    if (t && chevaux.length >= 5) {
      const cinq = [...new Set(chevaux)].slice(0, 5);
      const nomsTous = JSON.parse(t.noms || '{}');
      const noms = {}; cinq.forEach((n) => { if (nomsTous[n]) noms[n] = nomsTous[n]; });
      for (const id of ['tierce5', 'multi', 'quinte5'])
        out[id] = { r: t.r, c: t.c, hippodrome: t.hippodrome, course: t.course, heure: t.heure, selection: cinq, noms };
      const trois = cinq.slice(0, 3);
      const nomsTrois = {}; trois.forEach((n) => { if (nomsTous[n]) nomsTrois[n] = nomsTous[n]; });
      for (const id of ['deux-sur-quatre', 'cgp3'])
        out[id] = { r: t.r, c: t.c, hippodrome: t.hippodrome, course: t.course, heure: t.heure, selection: trois, noms: nomsTrois };
    }
  } catch (e) { /* idem */ }
  return out;
}

// Fige les lignes d'un jour, chacune dans sa caisse, seulement avant le
// départ de sa course. Les caisses conditionnelles ne figent qu'à partir
// de leur jour d'ouverture. Rien de rétroactif, rien après le départ.
async function figer(db, iso) {
  if (iso < GESTION500_DEBUT || iso > GESTION500_FIN) return;
  const src = await sources(db, iso);
  const rows = await lignes(db);
  const ouv = await ouvertures(db);
  const jeux = [...GESTION500_JEUX,
    ...GESTION500_CONDITIONNELS.filter((j) => ouv.some((o) => o.jeu === j.id && o.date <= iso))];
  for (const jeu of jeux) {
    const s = src[jeu.id];
    if (!s || !s.heure || Date.now() > s.heure - 5 * 60000) continue;
    if (rows.some((x) => x.date === iso && x.jeu === jeu.id)) continue;
    const etat = etatCaisse(rows, jeu, iso, ouv);
    if (etat.enAttente) continue; // capital pas encore connu : on attend le règlement
    const d = decisionGestion500(jeu, etat.capital);
    const formule = d.arret ? 'non joué par la gestion' : (d.palier ? jeu.palierTexte : jeu.baseTexte);
    await db.prepare(`INSERT OR IGNORE INTO td_gestion500
      (date, jeu, r, c, hippodrome, course, heure, selection, noms, capital_avant, mise, formule, statut, detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(iso, jeu.id, s.r, s.c, s.hippodrome || '', s.course || '', s.heure,
        JSON.stringify(s.selection), JSON.stringify(s.noms || {}), etat.capital, d.mise, formule,
        d.arret ? 'arret' : 'attente', JSON.stringify([d.texte])).run();
  }
}

function jeuReglement(x) {
  const chevaux = JSON.parse(x.selection || '[]');
  const palier = Number(x.mise) > jeuDe(x.jeu).base;
  if (x.jeu === 'tierce5') return { t: 'TI', formule: 'unitaire', chevaux, mise: palier ? 1 : 0.5 };
  if (x.jeu === 'quinte5') return { t: 'QN', formule: 'unitaire', chevaux, mise: palier ? 4 : 2 };
  if (x.jeu === 'multi') return palier
    ? { t: 'MU', en: 4, formule: 'combine', chevaux, mise: 0.75 }
    : { t: 'MU', en: 5, formule: 'unitaire', chevaux, mise: 3 };
  // 2 sur 4 en 3 chevaux : 3 combinaisons, Flexi 50 % à 1,50 € la
  // combinaison en mise de base (4,50 €), plein au palier (9 €).
  if (x.jeu === 'deux-sur-quatre') return { t: 'DQ', formule: 'unitaire', chevaux, mise: palier ? 3 : 1.5 };
  return null;
}

// CGP en 3 chevaux : couplé gagnant et couplé placé, 3 combinaisons
// chacun. Mise de base Flexi 50 % : 1 € par combinaison, 6 € au total.
// Palier en plein : 2 € par combinaison, 12 € au total.
function gainCgp(x, det) {
  const chevaux = JSON.parse(x.selection || '[]');
  const miseComb = Number(x.mise) > jeuDe(x.jeu).base ? 2 : 1;
  const g = evaluer({ t: 'CG', formule: 'unitaire', chevaux, mise: miseComb }, det);
  const p = evaluer({ t: 'CP', formule: 'unitaire', chevaux, mise: miseComb }, det);
  if (!g || !p) return null; // rapport en attente d'un des deux couplés
  return { gains: r2(g.gains + p.gains), detail: [...(g.detail || []), ...(p.detail || [])] };
}

function gainSimple(x, det) {
  const n = JSON.parse(x.selection || '[]')[0];
  const partant = (det.partants || []).find((p) => p.n === n);
  if (partant && partant.np) return { gains: Number(x.mise), detail: ['Non-partant : remboursé.'] };
  const rang = (det.arrivee || []).indexOf(n) + 1;
  let g = 0, pl = 0;
  for (const rap of det.rapports || []) {
    if (rap.nom === 'Gagnant' && rang === 1 && (!rap.comb || rap.comb[0] === n)) g = Number(rap.euros) || 0;
    const m = String(rap.nom).match(/^Placé\s+(\d+)$/);
    if (m && +m[1] === n) pl = Number(rap.euros) || 0;
  }
  if ((rang === 1 && !g) || (rang >= 2 && rang <= 3 && !pl)) return null; // rapport en attente
  const demi = Number(x.mise) / 2;
  const gains = r2(demi * g + demi * pl);
  const detail = [];
  if (g) detail.push(`Gagnant : ${r2(demi * g).toFixed(2).replace('.', ',')} €`);
  if (pl) detail.push(`Placé : ${r2(demi * pl).toFixed(2).replace('.', ',')} €`);
  if (!detail.length) detail.push(rang ? `${rang}e : aucun retour.` : 'Non placé : aucun retour.');
  return { gains, detail, rang: rang || null };
}

// Règle les lignes en attente aux rapports officiels. Anti-double : la mise
// à jour ne touche que les lignes encore « attente ».
async function regler(db) {
  const auj = jourParis();
  const L = (await db.prepare("SELECT * FROM td_gestion500 WHERE statut = 'attente' AND date <= ? ORDER BY date, heure LIMIT 20")
    .bind(auj).all()).results || [];
  const details = new Map();
  for (const x of L) {
    try {
      const cle = `${x.date}|${x.r}|${x.c}`;
      if (!details.has(cle)) {
        const p = await prog(db, x.date);
        const b = courseBrute(p, x.r, x.c);
        const arrivee = b && Array.isArray(b.c.ordreArrivee) ? b.c.ordreArrivee.flat() : [];
        details.set(cle, !b || !arrivee.length ? null : await detailCourse(db, pmuDate(x.date), x.r, b.c));
      }
      const det = details.get(cle);
      if (!det) {
        if (x.date < auj)
          await db.prepare(`UPDATE td_gestion500 SET statut = 'rembourse', gain = mise, detail = ?, regle = datetime('now')
            WHERE date = ? AND jeu = ? AND statut = 'attente'`)
            .bind(JSON.stringify(['Course annulée ou reportée : remboursé.']), x.date, x.jeu).run();
        continue;
      }
      if ((!det.rapports || !det.rapports.length) && x.date >= auj) continue;
      det.rapports = det.rapports || [];
      let e = x.jeu === 'cheval-quinte' || x.jeu === 'cheval-jour'
        ? gainSimple(x, det)
        : x.jeu === 'cgp3' ? gainCgp(x, det) : evaluer(jeuReglement(x), det);
      if (!e && x.date < auj) e = { gains: Number(x.mise), detail: ['Rapport jamais publié par le PMU : remboursé.'] };
      if (!e) continue; // combinaison gagnante, rapport en attente : on réessaiera
      const gain = r2(e.gains);
      const statut = gain > 0
        ? (gain === Number(x.mise) && (e.detail || []).every((d) => /rembours/i.test(d)) ? 'rembourse' : 'gagne')
        : 'perdu';
      const detail = (e.detail || []).map((d) => String(d).replace(/ neurones/g, ' €'));
      await db.prepare(`UPDATE td_gestion500 SET statut = ?, gain = ?, arrivee = ?, detail = ?, regle = datetime('now')
        WHERE date = ? AND jeu = ? AND statut = 'attente'`)
        .bind(statut, gain, JSON.stringify((det.arrivee || []).slice(0, 5)), JSON.stringify(detail), x.date, x.jeu).run();
    } catch (e) { /* on réessaiera au prochain passage */ }
  }
}

const vue = (x) => ({
  date: x.date, jeu: x.jeu, r: x.r, c: x.c, hippodrome: x.hippodrome, course: x.course, heure: x.heure,
  selection: JSON.parse(x.selection || '[]'), noms: JSON.parse(x.noms || '{}'),
  capitalAvant: x.capital_avant, mise: x.mise, formule: x.formule, statut: x.statut,
  gain: x.gain, arrivee: x.arrivee ? JSON.parse(x.arrivee) : [],
  detail: x.detail ? JSON.parse(x.detail) : [],
});

function bilan(rows, filtre) {
  const L = rows.filter((x) => x.statut !== 'attente' && x.statut !== 'arret' && filtre(x));
  const mise = r2(L.reduce((s, x) => s + (Number(x.mise) || 0), 0));
  const percu = r2(L.reduce((s, x) => s + (Number(x.gain) || 0), 0));
  return { joues: L.length, touches: L.filter((x) => x.statut === 'gagne').length,
    mise, percu, net: r2(percu - mise),
    rendement: mise > 0 ? Math.round(percu / mise * 100) / 100 : null };
}

// Vue complète pour la page Ticket Bruno : jour demandé, caisses, bilan du
// mois et de l'année en cours en vue directe, archives repliées côté page.
export async function gestion500(db, iso) {
  await initGestion500(db);
  const auj = jourParis(), demain = jourParis(1);
  try { await regler(db); } catch (e) { /* rapports pas encore là */ }
  try { await ouvrirConditionnelles(db); } catch (e) { /* seuil pas atteint ou ligne en attente */ }
  for (const j of [auj, demain]) { try { await figer(db, j); } catch (e) { /* sélection pas encore figée */ } }
  const rows = await lignes(db);
  const ouv = await ouvertures(db);
  const mois = auj.slice(0, 7);
  const moisPrec = new Date(Date.UTC(+auj.slice(0, 4), +auj.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const jeuxActifs = [...GESTION500_JEUX,
    ...GESTION500_CONDITIONNELS.filter((j) => ouv.some((o) => o.jeu === j.id))];
  const caisses = jeuxActifs.map((jeu) => {
    const etat = etatCaisse(rows, jeu, '9999-12-31', ouv);
    const o = ouv.find((x) => x.jeu === jeu.id);
    const enCours = rows.filter((x) => x.jeu === jeu.id && x.statut === 'attente');
    const engage = r2(enCours.reduce((s, x) => s + (Number(x.mise) || 0), 0));
    const capital = etat.capital;
    const d = decisionGestion500(jeu, etat.capital);
    return { ...jeu, seuilPalier: r2(jeu.allocation * 1.5), capitalRegle: etat.capital,
      ouverte: true, dateOuverture: o ? o.date : null,
      sourcesOuverture: o ? JSON.parse(o.sources || '[]') : [],
      transferts: etat.transferts,
      engage, capital, disponible: r2(capital - engage), ecartEnCours: etat.ecartEnCours, arret: d.arret, palierAtteint: d.palier,
      mois: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 7) === mois),
      annee: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 4) === auj.slice(0, 4)),
      moisPrecedent: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 7) === moisPrec),
      anneePrecedente: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 4) === String(+auj.slice(0, 4) - 1)) };
  });
  const total = (f) => bilan(rows, f);
  const capitalRestant = r2(caisses.reduce((s, c) => s + c.capital, 0));
  const conditionnelles = GESTION500_CONDITIONNELS.map((jeu) => {
    const o = ouv.find((x) => x.jeu === jeu.id);
    const c = caisses.find((x) => x.id === jeu.id);
    return { ...jeu, seuilPalier: r2(jeu.allocation * 1.5), ouverte: !!o,
      dateOuverture: o ? o.date : null, capitalTotalOuverture: o ? o.capital_total : null,
      sourcesOuverture: o ? JSON.parse(o.sources || '[]') : [],
      capital: c ? c.capital : 0, capitalTotal: capitalRestant,
      manque: o ? 0 : r2(Math.max(0, jeu.seuilOuverture - capitalRestant)),
      etat: o ? 'ouverte' : 'en attente de trésorerie' };
  });
  return {
    debut: GESTION500_DEBUT, fin: GESTION500_FIN, capitalDepart: 500,
    jour: rows.filter((x) => x.date === iso).map(vue),
    prochain: rows.filter((x) => x.date === demain).map(vue),
    caisses, conditionnelles,
    capitalRestant,
    engage: r2(caisses.reduce((s, c) => s + c.engage, 0)),
    mois: total((x) => x.date.slice(0, 7) === mois),
    annee: total((x) => x.date.slice(0, 4) === auj.slice(0, 4)),
    moisPrecedent: total((x) => x.date.slice(0, 7) === moisPrec),
    anneePrecedente: total((x) => x.date.slice(0, 4) === String(+auj.slice(0, 4) - 1)),
    historique: rows.slice().reverse().map(vue),
  };
}
