// Gestion d'étude 500 € par jeu, année 2027 (Bruno, 01/01/2027).
// Cinq caisses strictement séparées : aucun puisage entre jeux, aucune
// martingale, aucun argent réel. La sélection du jour est reprise des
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
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const jeuDe = (id) => GESTION500_JEUX.find((j) => j.id === id);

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
  pret = true;
}

async function lignes(db) {
  return (await db.prepare('SELECT * FROM td_gestion500 ORDER BY date ASC, jeu ASC').all()).results || [];
}

// Capital d'une caisse avant un jour donné : allocation de départ plus les
// nets réglés des jours précédents. Un jour précédent encore en attente
// bloque le figement suivant : on ne décide jamais une mise sur un capital
// pas encore connu.
function etatCaisse(rows, jeu, avant) {
  const passees = rows.filter((x) => x.jeu === jeu.id && x.date < avant);
  const enAttente = passees.some((x) => x.statut === 'attente');
  const reglees = passees.filter((x) => x.statut !== 'attente' && x.statut !== 'arret');
  const capital = r2(jeu.allocation + reglees.reduce((s, x) => s + (Number(x.gain) || 0) - (Number(x.mise) || 0), 0));
  let ecartEnCours = 0;
  for (let i = reglees.length - 1; i >= 0; i--) {
    if ((Number(reglees[i].gain) || 0) > 0) break;
    ecartEnCours++;
  }
  return { capital, ecartEnCours, enAttente };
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
    }
  } catch (e) { /* idem */ }
  return out;
}

// Fige les cinq lignes d'un jour, chacune dans sa caisse, seulement avant le
// départ de sa course. Rien de rétroactif, rien après le départ.
async function figer(db, iso) {
  if (iso < GESTION500_DEBUT || iso > GESTION500_FIN) return;
  const src = await sources(db, iso);
  const rows = await lignes(db);
  for (const jeu of GESTION500_JEUX) {
    const s = src[jeu.id];
    if (!s || !s.heure || Date.now() > s.heure - 5 * 60000) continue;
    if (rows.some((x) => x.date === iso && x.jeu === jeu.id)) continue;
    const etat = etatCaisse(rows, jeu, iso);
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
  return null;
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
        ? gainSimple(x, det) : evaluer(jeuReglement(x), det);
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
  for (const j of [auj, demain]) { try { await figer(db, j); } catch (e) { /* sélection pas encore figée */ } }
  const rows = await lignes(db);
  const mois = auj.slice(0, 7);
  const moisPrec = new Date(Date.UTC(+auj.slice(0, 4), +auj.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const caisses = GESTION500_JEUX.map((jeu) => {
    const etat = etatCaisse(rows, jeu, '9999-12-31');
    const enCours = rows.filter((x) => x.jeu === jeu.id && x.statut === 'attente');
    const engage = r2(enCours.reduce((s, x) => s + (Number(x.mise) || 0), 0));
    const capital = etat.capital;
    const d = decisionGestion500(jeu, etat.capital);
    return { ...jeu, seuilPalier: r2(jeu.allocation * 1.5), capitalRegle: etat.capital,
      engage, capital, disponible: r2(capital - engage), ecartEnCours: etat.ecartEnCours, arret: d.arret, palierAtteint: d.palier,
      mois: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 7) === mois),
      annee: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 4) === auj.slice(0, 4)),
      moisPrecedent: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 7) === moisPrec),
      anneePrecedente: bilan(rows, (x) => x.jeu === jeu.id && x.date.slice(0, 4) === String(+auj.slice(0, 4) - 1)) };
  });
  const total = (f) => bilan(rows, f);
  return {
    debut: GESTION500_DEBUT, fin: GESTION500_FIN, capitalDepart: 500,
    jour: rows.filter((x) => x.date === iso).map(vue),
    prochain: rows.filter((x) => x.date === demain).map(vue),
    caisses,
    capitalRestant: r2(caisses.reduce((s, c) => s + c.capital, 0)),
    engage: r2(caisses.reduce((s, c) => s + c.engage, 0)),
    mois: total((x) => x.date.slice(0, 7) === mois),
    annee: total((x) => x.date.slice(0, 4) === auj.slice(0, 4)),
    moisPrecedent: total((x) => x.date.slice(0, 7) === moisPrec),
    anneePrecedente: total((x) => x.date.slice(0, 4) === String(+auj.slice(0, 4) - 1)),
    historique: rows.slice().reverse().map(vue),
  };
}
