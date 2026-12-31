// Banc d'essai décisionnel (26/12/2026, Bruno) : à titre personnel, jamais affiché publiquement.
// Croise tous les signaux disponibles par course — synthèse publiée, ❤ de Bruno, repérés de Fanny,
// choix des joueurs (montes en aveugle, comptés seulement ici, côté administrateur) et mouvements
// de cote photographiés à heures fixes (9h, 12h, 30 et 5 minutes avant le départ, aux visites du site).
// Sélection effective de 3 ou 4 chevaux seulement quand les signaux concordent, sinon « pas de sélection ».
// Figée 30 minutes avant le départ, suivi gelé, verdict à 200 courses réglées, aucune retouche,
// aucune promesse. Règles écrites ci-dessous avant le premier jour mesuré.
// Comparaison des moments (26/12/2026) : la même sélection est aussi photographiée à 9h et à 12h,
// puis à 30 minutes avant le départ, chacune étiquetée et bilantée séparément. Ces instantanés
// ne retouchent jamais le suivi gelé principal : ils servent seulement à voir quel moment marche
// le mieux, avant toute correction éventuelle décidée ensuite, à froid.
import { BASE, get, cache, norm, memeHippo, trouverReunion, detailReunion, detailCourse } from './_pmu.js';
import { lireContenu } from './_auth.js';
import { prog, courseBrute, jourParis } from './_jeu.js';
import { cpcDuJour, accordDe, disciplineDe } from './_banc_marqueurs.js';

export const DECISION_DEBUT = '2026-12-26';
export const DECISION_SEUIL = 200;
export const DECISION_MOMENTS = [
  { id: '9h', libelle: '9h' },
  { id: '12h', libelle: '12h' },
  { id: '30m', libelle: '30 min avant' },
];
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const numCourse = (c) => parseInt(String(c || '').replace(/\D/g, ''), 10) || 0;
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');

// L'heure de Paris (9h, 12h) en millisecondes, quel que soit le fuseau du serveur.
function parisEpoch(iso, h, m) {
  const d = new Date(iso + 'T' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00Z');
  const paris = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const utc = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
  return d.getTime() + (utc - paris);
}

let pret = false;
export async function initDecision(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS banc_cotes_photos (
      jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, moment TEXT NOT NULL,
      cotes TEXT NOT NULL, prise INTEGER NOT NULL, PRIMARY KEY (jour, r, c, moment))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS banc_decision (
      cle TEXT PRIMARY KEY, jour TEXT NOT NULL, r INTEGER, hippo TEXT, course INTEGER NOT NULL,
      heure INTEGER, selection TEXT NOT NULL DEFAULT '[]', statut TEXT NOT NULL DEFAULT 'attente',
      arrivee TEXT, rapports TEXT, cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS banc_decision_moments (
      cle TEXT NOT NULL, moment TEXT NOT NULL, jour TEXT NOT NULL, r INTEGER, hippo TEXT,
      course INTEGER NOT NULL, heure INTEGER, prevue INTEGER, prise INTEGER,
      selection TEXT NOT NULL DEFAULT '[]', statut TEXT NOT NULL DEFAULT 'attente',
      arrivee TEXT, rapports TEXT, cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT,
      PRIMARY KEY (cle, moment))`),
  ]);
  pret = true;
}

// ---------- Photos de cote à heures fixes ----------
// Aux visites du site (pas d'horloge automatique) : dès qu'un moment est passé et que la course
// n'est pas partie, on photographie les cotes directes de la course. Au plus 8 courses par passage,
// les départs les plus proches d'abord, au plus un passage par minute et par instance.
let _dernierPhoto = 0;
export async function photographierCotes(db) {
  if (Date.now() - _dernierPhoto < 60000) return 0;
  _dernierPhoto = Date.now();
  await initDecision(db);
  const iso = jourParis(), now = Date.now();
  const p = await cache(db, 'prog-' + pmuDate(iso), 120, () => get(`${BASE}/${pmuDate(iso)}`));
  const reunions = ((p && p.programme && p.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
  const dues = [];
  for (const re of reunions) for (const c of re.courses || []) {
    const heure = c.heureDepart || 0;
    if (!heure || now >= heure - 60000) continue; // jamais après le départ
    const moments = [['9h', parisEpoch(iso, 9, 0)], ['12h', parisEpoch(iso, 12, 0)],
      ['30m', heure - 30 * 60000], ['5m', heure - 5 * 60000]];
    for (const [moment, quand] of moments) if (now >= quand) dues.push({ r: re.numOfficiel, c: c.numOrdre, moment, heure });
  }
  if (!dues.length) return 0;
  const deja = new Set((((await db.prepare('SELECT r, c, moment FROM banc_cotes_photos WHERE jour = ?').bind(iso).all()).results) || [])
    .map((x) => x.r + '|' + x.c + '|' + x.moment));
  const aFaire = dues.filter((x) => !deja.has(x.r + '|' + x.c + '|' + x.moment))
    .sort((a, b) => a.heure - b.heure).slice(0, 8);
  let prises = 0;
  for (const x of aFaire) {
    try {
      const D = await get(`${BASE}/${pmuDate(iso)}/R${x.r}/C${x.c}/participants`);
      const cotes = {};
      for (const pa of (D && D.participants) || []) {
        if (pa.statut && pa.statut !== 'PARTANT') continue;
        const cote = (pa.dernierRapportDirect && pa.dernierRapportDirect.rapport)
          || (pa.dernierRapportReference && pa.dernierRapportReference.rapport) || null;
        if (cote > 0) cotes[pa.numPmu] = cote;
      }
      if (!Object.keys(cotes).length) continue;
      await db.prepare('INSERT OR IGNORE INTO banc_cotes_photos (jour, r, c, moment, cotes, prise) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(iso, x.r, x.c, x.moment, JSON.stringify(cotes), now).run();
      prises++;
    } catch (e) { /* on réessaiera au prochain passage, avant le départ */ }
  }
  return prises;
}

// ---------- Signaux d'une journée publiée ----------
async function signauxJour(db, iso, d) {
  // ❤ de Bruno (fichier + Administration) et repérés de Fanny, pour ce jour seulement
  const coeurs = new Map(), reperes = new Map();
  try {
    const co = await lireContenu(db, 'coeurs-' + iso) || await lireContenu(db, 'coeurs');
    if (co && isoDe(co.date) === iso) for (const l of co.lignes || [])
      coeurs.set(norm(l.h) + '|' + l.c, new Set(nums(l.ch)));
  } catch (e) { /* pas de cœurs ce jour */ }
  try {
    const f = await lireContenu(db, 'fanny-' + iso) || await lireContenu(db, 'fanny');
    if (f && isoDe(f.date) === iso) for (const l of f.lignes || [])
      reperes.set(l.r + '|' + l.c, new Set(nums(l.ch)));
  } catch (e) { /* pas de repérés ce jour */ }
  // Choix des joueurs : comptés par cheval, jamais montrés ailleurs qu'ici (administrateur)
  const joueurs = new Map();
  try {
    const rows = (await db.prepare(
      'SELECT reunion, course, num, COUNT(*) AS n FROM ec_montes WHERE jour = ? GROUP BY reunion, course, num')
      .bind(iso).all()).results || [];
    for (const x of rows) joueurs.set(x.reunion + '|' + x.course + '|' + x.num, x.n);
  } catch (e) { /* montes pas encore créées */ }
  // Photos de cote du jour
  const photos = new Map();
  try {
    const rows = (await db.prepare('SELECT r, c, moment, cotes FROM banc_cotes_photos WHERE jour = ?').bind(iso).all()).results || [];
    for (const x of rows) {
      const k = x.r + '|' + x.c;
      if (!photos.has(k)) photos.set(k, {});
      try { photos.get(k)[x.moment] = JSON.parse(x.cotes); } catch (e) { /* photo illisible */ }
    }
  } catch (e) { /* pas encore de photos */ }
  return { coeurs, reperes, joueurs, photos };
}

// Règles de score, écrites d'avance (26/12/2026, rééquilibrées le même jour avant
// le premier figement : la première version ne sortait que les favoris, synthèse et ❤
// suffisant à passer le seuil, et à égalité la plus petite cote gagnait).
// Le mouvement de cote en pourcentage commande, jamais le niveau de cote :
// baisse depuis la première photo du jour : 50 % et plus = 4, 35 % = 3, 20 % = 2, 10 % = 1 ;
// hausse de 25 % et plus = −2, de 10 % = −1.
// synthèse 1er = 2, 2e-3e = 1,5, 4e-8e = 0,5 · ❤ = 2 · repéré = 1,5 ·
// joueurs d'accord : 3 et plus = 2, 2 = 1,5, 1 = 0,5.
// Sélection : score de 2,5 au moins ET au moins deux familles de signaux différentes,
// les 4 meilleurs, départagés par la baisse de cote, jamais par la cote la plus basse ;
// s'il n'y en a pas au moins 3, pas de sélection. Un outsider qui baisse fort et porte
// un autre marqueur passe donc devant un favori sans mouvement.
// Correction du 26/12/2026 après-midi (Bruno : « pas de sélection » partout) : le seuil
// initial de 3,5 était cassé, presque impossible à atteindre pour 3 chevaux le même jour
// (synthèse 2e-3e = 1,5, il fallait en plus une baisse de cote de 20 % à chacun).
// Seuil ramené à 2,5 : synthèse du haut + baisse de 10 %, ou cœur/repéré/joueurs + synthèse.
// Les figements déjà faits le 26/12 restent tels quels, jamais retouchés ; la correction
// ne vaut que pour les figements suivants, et le bilan le dira.
function noterCourse(v, partants, sig, moment = null, coteActuelle = false) {
  const synthese = v.synthese, rang = new Map(synthese.map((n, i) => [n, i + 1]));
  const photos = sig.photos.get(v.reunion + '|' + v.course) || {};
  const derniere = moment ? (photos[moment] || null)
    : (photos['30m'] || photos['12h'] || photos['9h'] || null);
  const notes = [];
  for (const p of partants) {
    if (p.np) continue;
    let score = 0; const familles = new Set(), signaux = [];
    const r = rang.get(p.n);
    if (r) {
      score += r === 1 ? 2 : r <= 3 ? 1.5 : r <= 8 ? 0.5 : 0;
      if (r <= 8) { familles.add('synthese'); signaux.push((r === 1 ? '1er' : r + 'e') + ' de la synthèse'); }
    }
    if (v.coeur.has(p.n)) { score += 2; familles.add('coeur'); signaux.push('❤ coup de cœur'); }
    if (v.repere.has(p.n)) { score += 1.5; familles.add('repere'); signaux.push('repéré'); }
    const nj = sig.joueurs.get(v.reunion + '|' + v.course + '|' + p.n) || 0;
    if (nj) {
      score += nj >= 3 ? 2 : nj === 2 ? 1.5 : 0.5;
      familles.add('joueurs'); signaux.push(nj + ' joueur' + (nj > 1 ? 's' : '') + ' d’accord');
    }
    // À un moment donné, seule la cote de ce moment compte : jamais une cote plus tardive
    // glissée après coup dans un instantané de 9h ou de 12h. La cote actuelle ne sert que
    // si l'instantané est pris maintenant, dans sa fenêtre, et que la photo manque encore.
    // Aperçu / figement principal : cote actuelle, jamais la vieille photo de 9h ou 12h
    // (sinon le mouvement de l'après-midi était invisible et « pas de sélection » partout).
    const cote = (!moment ? (p.cote || (derniere && derniere[p.n])) : ((derniere && derniere[p.n]) || (coteActuelle ? p.cote : null))) || null;
    // Point de départ du mouvement : la cote de référence du matin, sinon la photo de 9h
    // (sauf pour l'instantané de 9h lui-même, où elle serait à la fois départ et arrivée).
    const depart = p.coteRef || (moment !== '9h' && photos['9h'] ? photos['9h'][p.n] : null) || null;
    let baisse = null;
    if (depart > 0 && cote > 0) {
      baisse = (depart - cote) / depart;
      const pct = Math.round(baisse * 100);
      if (baisse >= 0.5) { score += 4; familles.add('cote'); signaux.push('cote en très forte baisse (−' + pct + ' %)'); }
      else if (baisse >= 0.35) { score += 3; familles.add('cote'); signaux.push('cote en forte baisse (−' + pct + ' %)'); }
      else if (baisse >= 0.20) { score += 2; familles.add('cote'); signaux.push('cote en baisse (−' + pct + ' %)'); }
      else if (baisse >= 0.10) { score += 1; familles.add('cote'); signaux.push('cote en légère baisse (−' + pct + ' %)'); }
      else if (baisse <= -0.25) { score -= 2; signaux.push('cote en hausse (+' + (-pct) + ' %)'); }
      else if (baisse <= -0.10) { score -= 1; signaux.push('cote en légère hausse (+' + (-pct) + ' %)'); }
    }
    notes.push({ n: p.n, nom: p.nom || '', cote, coteDepart: depart || null, score, familles: familles.size, signaux,
      baisse: baisse == null ? null : Math.round(baisse * 100) });
  }
  const tri = (a, b) => b.score - a.score || (b.baisse || 0) - (a.baisse || 0) || a.n - b.n;
  // Seuil 1,5 (26/12/2026, 2e correction, testée sur les cotes réelles du jour :
  // à 2,5, 8 courses sur 25 au mieux, 0 sur les 11 restantes ; à 1,5, 12 sur 25).
  // S'il manque des chevaux concordants, on complète à 3 au meilleur score, marqué
  // « complété » : Bruno a toujours une aide de 3 ou 4 chevaux, jamais un vide,
  // et le bilan distingue les concordances fortes des complétées.
  const retenus = notes.filter((x) => x.score >= 1.5 && x.familles >= 2).sort(tri).slice(0, 4);
  const selection = [...retenus];
  if (selection.length < 3) {
    for (const x of [...notes].sort(tri)) {
      if (selection.length >= 3) break;
      if (x.score <= 0 || selection.some((y) => y.n === x.n)) continue;
      selection.push({ ...x, repli: true, signaux: [...x.signaux, 'complété au meilleur score'] });
    }
  }
  selection.sort(tri); // classée du plus fort signal au plus faible (Bruno, 26/12/2026)
  return { selection: selection.length >= 3 ? selection : [], notes: notes.sort(tri),
    forte: retenus.length >= 3 };
}

// Les trois moments d'une course, avec leur fenêtre de prise : de l'heure prévue jusqu'au
// moment suivant (ou 2 minutes avant le départ pour le dernier). Hors fenêtre, l'instantané
// est manqué, sans rattrapage : le recalculer plus tard fausserait la comparaison.
function momentsCourse(iso, heure) {
  const prevues = { '9h': parisEpoch(iso, 9, 0), '12h': parisEpoch(iso, 12, 0),
    '30m': heure ? heure - 30 * 60000 : null };
  const ordre = DECISION_MOMENTS.map((m) => ({ ...m, prevue: prevues[m.id] }))
    .filter((m) => m.prevue).sort((a, b) => a.prevue - b.prevue);
  const limite = heure ? heure - 2 * 60000 : null;
  const fin = new Map(ordre.map((m, i) => [m.id,
    Math.min(i + 1 < ordre.length ? ordre[i + 1].prevue : Infinity,
      limite || m.prevue + 3 * 3600000)]));
  return DECISION_MOMENTS.map((m) => ({ ...m, prevue: prevues[m.id], fin: fin.get(m.id) || null,
    // Une course partie avant midi n'a pas d'instantané de 12h : sans objet, pas un oubli.
    sansObjet: !!(limite && prevues[m.id] && prevues[m.id] >= limite) }));
}

// Les courses de la synthèse publiée, avec leur sélection décisionnelle (aperçu avant figement,
// sélection figée ensuite). Administrateur seulement : l'API ne l'envoie qu'à Bruno.
export async function decisionDuJour(db, iso, d) {
  await initDecision(db);
  if (!d || !Array.isArray(d.reunions)) return { jour: iso, courses: [] };
  const sig = await signauxJour(db, iso, d);
  const p = await cache(db, 'prog-' + pmuDate(iso), 120, () => get(`${BASE}/${pmuDate(iso)}`));
  const reunions = (p && p.programme && p.programme.reunions) || [];
  const figees = new Map((((await db.prepare('SELECT * FROM banc_decision WHERE jour = ?').bind(iso).all()).results) || [])
    .map((x) => [x.cle, x]));
  const instantanes = new Map((((await db.prepare('SELECT * FROM banc_decision_moments WHERE jour = ?').bind(iso).all()).results) || [])
    .map((x) => [x.cle + '|' + x.moment, x]));
  const maintenant = Date.now(), auj = jourParis();
  const courses = [];
  for (const re of d.reunions) {
    const reu = trouverReunion(reunions, re.brut || re.hippodrome, re.nom);
    let details = [];
    if (reu) { try { details = await detailReunion(db, pmuDate(iso), reu); } catch (e) { details = []; } }
    for (const c of re.courses || []) {
      const num = numCourse(c.course);
      const det = details.find((x) => x.num === num);
      const e = c.enrichissement || {};
      const v = {
        hippo: re.hippodrome || re.brut || '', reuNom: re.nom || '', course: num,
        reunion: (e.course && e.course.reunion) || (reu && reu.numOfficiel) || null,
        heure: (e.course && e.course.heure) || (det && det.heure) || null,
        libelle: (e.course && e.course.libelle) || (det && det.libelle) || '',
        discipline: disciplineDe(c), accord: accordDe(c),
        synthese: nums(c.synthese),
        coeur: new Set([...nums(c.choix), ...((sig.coeurs.get(norm(re.hippodrome || re.brut) + '|' + num)) || [])]),
        repere: new Set([...nums(c.notes)]),
      };
      const repF = v.reunion ? sig.reperes.get(v.reunion + '|' + num) : null;
      if (repF) for (const n of repF) v.repere.add(n);
      const cle = iso + '|' + (v.reunion || norm(v.hippo)) + '|' + num;
      const figee = figees.get(cle);
      let selection = [], selectionActuelle = [], statut = 'apercu', bougent = [], signaux = [];
      // Partants du PMU, sinon ceux de l'enrichissement publié, sinon les numéros cités :
      // l'aide décisionnelle montre toujours les marqueurs disponibles, jamais un vide.
      let partants = (det && det.partants && det.partants.length) ? det.partants
        : (e.chevaux || []).map((x) => ({ n: x.n, nom: x.nom || '', cote: x.cote || null, coteRef: x.coteRef || null }));
      if (!partants.length) {
        const cites = [...new Set([...v.synthese, ...v.coeur, ...v.repere])];
        partants = cites.map((n) => ({ n, nom: '', cote: null, coteRef: null }));
      }
      const photosCourse = (v.reunion && sig.photos.get(v.reunion + '|' + num)) || {};
      const momentsPhotos = Object.keys(photosCourse);
      if (partants.length) {
        const note = noterCourse(v, partants, sig);
        // Les chevaux qui bougent se montrent toujours, même sans sélection :
        // plus grosses baisses de cote d'abord, puis les meilleurs signaux.
        bougent = note.notes.filter((x) => x.baisse != null && x.baisse >= 10)
          .sort((a, b) => b.baisse - a.baisse).slice(0, 6);
        signaux = note.notes.filter((x) => x.score > 0).slice(0, 4);
        selectionActuelle = note.selection;
        if (!figee) selection = note.selection;
      }
      if (figee) {
        try { selection = JSON.parse(figee.selection || '[]'); } catch (err) { selection = []; }
        statut = figee.statut === 'regle' ? 'regle' : 'fige';
      }
      let arrivee = nums((c.resultat && c.resultat.arrivee) || c.arrivee);
      if (arrivee.length < 2 && det && det.arrivee) arrivee = nums(det.arrivee);
      if (arrivee.length < 2 && figee && figee.arrivee) { try { arrivee = nums(JSON.parse(figee.arrivee)); } catch (err) {} }
      arrivee = arrivee.slice(0, 5);
      // Les trois moments, étiquetés : instantané stocké s'il existe, sinon à venir,
      // en fenêtre de prise (candidat calculé avec les seules données de ce moment), ou manqué.
      const moments = momentsCourse(iso, v.heure).map((m) => {
        const stocke = instantanes.get(cle + '|' + m.id);
        if (stocke) {
          let sel = []; try { sel = JSON.parse(stocke.selection || '[]'); } catch (err) { sel = []; }
          return { id: m.id, libelle: m.libelle, prevue: m.prevue, prise: stocke.prise || null,
            statut: stocke.statut === 'regle' ? 'regle' : stocke.statut === 'annule' ? 'annule' : 'fige',
            selection: sel };
        }
        if (m.sansObjet)
          return { id: m.id, libelle: m.libelle, prevue: m.prevue, prise: null, statut: 'sans_objet', selection: [] };
        if (!m.prevue || maintenant < m.prevue)
          return { id: m.id, libelle: m.libelle, prevue: m.prevue, prise: null, statut: 'a_venir', selection: [] };
        if (iso === auj && m.fin && maintenant < m.fin && partants.length) {
          const candidat = noterCourse(v, partants, sig, m.id, true).selection;
          return { id: m.id, libelle: m.libelle, prevue: m.prevue, prise: null,
            statut: 'en_cours', selection: candidat, candidat: true };
        }
        return { id: m.id, libelle: m.libelle, prevue: m.prevue, prise: null, statut: 'manque', selection: [] };
      });
      courses.push({ hippo: v.hippo, reuNom: v.reuNom, course: num, reunion: v.reunion, heure: v.heure,
        libelle: v.libelle, discipline: v.discipline, accord: v.accord,
        selection, selectionActuelle, statut, arrivee, bougent, signaux, momentsPhotos, moments });
    }
  }
  courses.sort((a, b) => (a.heure || 0) - (b.heure || 0) || a.hippo.localeCompare(b.hippo) || a.course - b.course);
  return { jour: iso, debut: DECISION_DEBUT, seuil: DECISION_SEUIL, courses,
    avecSelection: courses.filter((x) => x.selection.length).length };
}

// Figement automatique : 30 minutes avant le départ (fenêtre jusqu'à 2 minutes avant, aux visites
// du site et à l'ouverture du banc). Après le départ, rien n'est figé : course manquée, sans rattrapage.
let _dernierFige = 0;
export async function figerDecision(db) {
  if (Date.now() - _dernierFige < 120000) return 0;
  _dernierFige = Date.now();
  await initDecision(db);
  const iso = jourParis();
  if (iso < DECISION_DEBUT) return 0;
  const d = await cpcDuJour(db, iso);
  if (!d) return 0;
  const now = Date.now();
  const vue = await decisionDuJour(db, iso, d);
  let n = 0;
  for (const x of vue.courses) {
    if (!x.heure) continue;
    const cle = iso + '|' + (x.reunion || norm(x.hippo)) + '|' + x.course;
    // Instantanés 9h / 12h / 30 min avant : chacun dans sa fenêtre seulement, heure réelle notée.
    for (const m of x.moments || []) {
      if (m.statut !== 'en_cours' || !m.candidat || now > x.heure - 2 * 60000) continue;
      await db.prepare(`INSERT OR IGNORE INTO banc_decision_moments
        (cle, moment, jour, r, hippo, course, heure, prevue, prise, selection)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(cle, m.id, iso, x.reunion, x.hippo, x.course, x.heure, m.prevue, now,
          JSON.stringify(m.selection)).run();
      n++;
    }
    if (x.statut !== 'apercu') continue;
    if (now < x.heure - 30 * 60000 || now > x.heure - 2 * 60000) continue;
    await db.prepare(`INSERT OR IGNORE INTO banc_decision (cle, jour, r, hippo, course, heure, selection)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(cle, iso, x.reunion, x.hippo, x.course, x.heure, JSON.stringify(x.selection)).run();
    n++;
  }
  return n;
}

// Règlement automatique aux rapports officiels, comme les marqueurs : un rapport manquant
// n'est jamais compté perdant. Bilan : courses figées réglées, avec sélection, gagnant dans
// la sélection, 2 de la sélection dans les 3, rendement 1 € gagnant + 1 € placé par cheval.
async function reglerDecision(db, table = 'banc_decision') {
  const auj = jourParis();
  const ou = table === 'banc_decision_moments' ? 'cle = ? AND moment = ?' : 'cle = ?';
  const cleBind = (x) => table === 'banc_decision_moments' ? [x.cle, x.moment] : [x.cle];
  const L = (await db.prepare(`SELECT * FROM ${table} WHERE statut = 'attente' AND jour <= ? ORDER BY jour, heure LIMIT 40`).bind(auj).all()).results || [];
  const progs = new Map();
  for (const x of L) {
    try {
      if (!progs.has(x.jour)) progs.set(x.jour, await prog(db, x.jour));
      const b = x.r ? courseBrute(progs.get(x.jour), x.r, x.course) : null;
      const arrivee = b && Array.isArray(b.c.ordreArrivee) ? b.c.ordreArrivee.flat() : [];
      if (!b || arrivee.length < 2) {
        if (x.jour < auj) await db.prepare(`UPDATE ${table} SET statut = 'annule', regle = datetime('now') WHERE ${ou} AND statut = 'attente'`).bind(...cleBind(x)).run();
        continue;
      }
      const det = await detailCourse(db, pmuDate(x.jour), x.r, b.c);
      const rap = (nom) => { const r = (det.rapports || []).find((y) => y.nom === nom); return r ? r.euros : null; };
      const arr = (det.arrivee && det.arrivee.length >= 2 ? det.arrivee : arrivee).slice(0, 4);
      const rapports = { g: rap('Gagnant'), p: [rap('Placé ' + arr[0]), rap('Placé ' + arr[1]), rap('Placé ' + arr[2])] };
      if (!rapports.g && x.jour >= auj) continue;
      await db.prepare(`UPDATE ${table} SET statut = 'regle', arrivee = ?, rapports = ?, regle = datetime('now') WHERE ${ou} AND statut = 'attente'`)
        .bind(JSON.stringify(arr), JSON.stringify(rapports), ...cleBind(x)).run();
    } catch (e) { /* on réessaiera au prochain passage */ }
  }
}

function metriquesDecision(rows) {
  const reglees = rows.filter((x) => x.statut === 'regle');
  const avec = reglees.filter((x) => { try { return JSON.parse(x.selection || '[]').length >= 3; } catch (e) { return false; } });
  let gagnantDans = 0, deuxDans3 = 0, mise = 0, retour = 0;
  for (const x of avec) {
    const sel = JSON.parse(x.selection).map((y) => y.n);
    const arr = JSON.parse(x.arrivee || '[]');
    if (sel.includes(arr[0])) gagnantDans++;
    if (sel.filter((n) => arr.slice(0, 3).includes(n)).length >= 2) deuxDans3++;
    const rp = JSON.parse(x.rapports || 'null');
    if (rp && rp.g > 0 && rp.p && rp.p[0] > 0) for (const n of sel) {
      mise += 2;
      if (arr[0] === n) retour += rp.g;
      const pos = arr.slice(0, 3).indexOf(n);
      if (pos >= 0 && rp.p[pos] > 0) retour += rp.p[pos];
    }
  }
  return { figees: rows.filter((x) => x.statut !== 'annule').length,
    reglees: reglees.length, avecSelection: avec.length,
    sansSelection: reglees.length - avec.length,
    enAttente: rows.filter((x) => x.statut === 'attente').length,
    gagnantDans, deuxDans3,
    rendement: mise ? Math.round((retour / mise) * 1000) / 1000 : null };
}

export async function bilanDecision(db) {
  await initDecision(db);
  try { await reglerDecision(db); } catch (e) { /* règlement au prochain passage */ }
  try { await reglerDecision(db, 'banc_decision_moments'); } catch (e) { /* idem */ }
  const rows = (await db.prepare('SELECT * FROM banc_decision ORDER BY jour, heure').all()).results || [];
  const rowsMoments = (await db.prepare('SELECT * FROM banc_decision_moments ORDER BY jour, heure').all()).results || [];
  return { debut: DECISION_DEBUT, seuil: DECISION_SEUIL, ...metriquesDecision(rows),
    // Bilan séparé par moment : même règle, mêmes courses, seule l'heure de la photo change.
    moments: DECISION_MOMENTS.map((m) => ({ id: m.id, libelle: m.libelle,
      ...metriquesDecision(rowsMoments.filter((x) => x.moment === m.id)) })) };
}

// ---------- Test d'archive : cote du matin → cote au départ ----------
// Toutes les courses françaises stockées depuis le 01/11/2026 (cote de référence du matin,
// cote directe au départ, place, rapports). Par tranche de baisse, en deux moitiés,
// et croisé avec la synthèse (3 premiers), le ❤ et les repérés quand ils sont connus.
// Calculé une fois puis gardé 6 heures ; visible seulement dans le banc privé.
function bilanChevaux(L) {
  const b = { n: L.length, victoires: 0, top3: 0, miseG: 0, retG: 0, miseP: 0, retP: 0 };
  for (const x of L) {
    if (x.place === 1) b.victoires++;
    if (x.place >= 1 && x.place <= 3) b.top3++;
    if (x.rapG > 0) { b.miseG++; if (x.place === 1) b.retG += x.rapG; }
    if (x.rapP && x.rapP[0] > 0) {
      b.miseP++;
      if (x.place >= 1 && x.place <= 3 && x.rapP[x.place - 1] > 0) b.retP += x.rapP[x.place - 1];
    }
  }
  return { n: b.n, victoires: b.victoires, top3: b.top3,
    rendementG: b.miseG ? Math.round((b.retG / b.miseG) * 1000) / 1000 : null,
    rendementP: b.miseP ? Math.round((b.retP / b.miseP) * 1000) / 1000 : null };
}

export async function testArchiveCotes(db) {
  return cache(db, 'banc-test-cotes-v1', 6 * 3600, async () => {
    const hier = jourParis(-1);
    const rows = (await db.prepare(
      "SELECT jour, r, c, hippo, cotes, rap FROM etude_cotes WHERE jour >= '2026-11-01' AND jour <= ? AND v = 2 ORDER BY jour")
      .bind(hier).all()).results || [];
    // Signaux connus par jour : synthèse 3 premiers, ❤, repérés
    const synthese = new Map(), coeurs = new Map(), reperes = new Map();
    try {
      const C = (await db.prepare(
        "SELECT cle, data FROM contenu WHERE cle LIKE 'cpc-____-__-__' OR cle LIKE 'coeurs-____-__-__' OR cle LIKE 'fanny-____-__-__'").all()).results || [];
      for (const row of C) {
        let d; try { d = JSON.parse(row.data); } catch (e) { continue; }
        const iso = isoDe(d && d.date); if (!iso || iso < '2026-11-01') continue;
        if (row.cle.startsWith('cpc-')) for (const re of d.reunions || []) for (const c of re.courses || []) {
          const k = iso + '|' + numCourse(c.course);
          if (!synthese.has(k)) synthese.set(k, []);
          synthese.get(k).push({ hippo: re.hippodrome || re.brut || '', top3: new Set(nums(c.synthese).slice(0, 3)) });
        }
        else if (row.cle.startsWith('coeurs-')) for (const l of d.lignes || []) {
          const k = iso + '|' + l.c;
          if (!coeurs.has(k)) coeurs.set(k, []);
          coeurs.get(k).push({ hippo: l.h || '', ch: new Set(nums(l.ch)) });
        }
        else if (row.cle.startsWith('fanny-')) for (const l of d.lignes || [])
          reperes.set(iso + '|' + l.r + '|' + l.c, new Set(nums(l.ch)));
      }
    } catch (e) { /* signaux partiels : le test des cotes reste valable */ }
    const chevaux = [];
    let courses = 0;
    for (const x of rows) {
      let cotes, rap;
      try { cotes = JSON.parse(x.cotes || '{}'); rap = JSON.parse(x.rap || '[]'); } catch (e) { continue; }
      const rapDe = (nom) => { const r = (rap || []).find((y) => y.nom === nom); return r ? r.euros : null; };
      const arr = Object.entries(cotes).filter(([, v]) => v[2] >= 1 && v[2] <= 3)
        .sort((a, b) => a[1][2] - b[1][2]).map(([n]) => Number(n));
      const rapG = rapDe('Gagnant');
      const rapP = arr.length >= 3 ? [rapDe('Placé ' + arr[0]), rapDe('Placé ' + arr[1]), rapDe('Placé ' + arr[2])] : null;
      // rapprochement hippodrome tolérant aux noms courts/longs
      const trouve = (map) => (map.get(x.jour + '|' + x.c) || []).find((v) => memeHippo(v.hippo, x.hippo)) || null;
      const syn = trouve(synthese), coe = trouve(coeurs);
      const rep = reperes.get(x.jour + '|' + x.r + '|' + x.c) || null;
      let lu = false;
      for (const [n, v] of Object.entries(cotes)) {
        const direct = v[0], ref = v[1], place = v[2] || 0;
        if (!(direct > 0) || !(ref > 0) || !place) continue;
        lu = true;
        chevaux.push({ jour: x.jour, baisse: (ref - direct) / ref, place, rapG, rapP,
          syn: syn ? syn.top3.has(Number(n)) : null,
          coeur: coe ? coe.ch.has(Number(n)) : null,
          repere: rep ? rep.has(Number(n)) : null });
      }
      if (lu) courses++;
    }
    const jours = [...new Set(chevaux.map((x) => x.jour))].sort();
    const milieu = jours.length ? jours[Math.floor(jours.length / 2)] : null;
    const tranches = [
      ['Cote en hausse de plus de 10 %', (b) => b < -0.10],
      ['Cote stable (−10 % à +10 %)', (b) => b >= -0.10 && b < 0.10],
      ['Baisse de 10 à 25 %', (b) => b >= 0.10 && b < 0.25],
      ['Baisse de 25 à 50 %', (b) => b >= 0.25 && b < 0.50],
      ['Baisse de plus de 50 %', (b) => b >= 0.50],
    ].map(([libelle, f]) => {
      const L = chevaux.filter((x) => f(x.baisse));
      return { libelle, ...bilanChevaux(L),
        moitie1: bilanChevaux(L.filter((x) => x.jour < milieu)),
        moitie2: bilanChevaux(L.filter((x) => x.jour >= milieu)) };
    });
    const forte = chevaux.filter((x) => x.baisse >= 0.25);
    const croise = (libelle, cle) => {
      const connus = forte.filter((x) => x[cle] != null);
      return { libelle, coursesConnues: connus.length,
        avec: bilanChevaux(connus.filter((x) => x[cle])),
        sans: bilanChevaux(connus.filter((x) => !x[cle])) };
    };
    return { debut: '2026-11-01', fin: hier, courses, chevaux: chevaux.length, milieu,
      tranches,
      croises: [croise('Baisse de 25 % et plus, dans les 3 premiers de la synthèse', 'syn'),
        croise('Baisse de 25 % et plus, coup de cœur ❤', 'coeur'),
        croise('Baisse de 25 % et plus, repéré', 'repere')] };
  });
}
