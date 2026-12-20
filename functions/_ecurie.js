// Turf Manager — le moteur du jeu (armature posée le 18/12/2026, Bruno).
// Jeu GRATUIT en argent virtuel : aucun achat, aucun lot. Les montants sont gardés en euros virtuels entiers.
// Vrais chevaux (fiches ch_fiches) et vraies courses (an_partants + allocations officielles du programme PMU).
// Règles validées par Bruno : capital 50 000 € ; 10 parts par cheval ; pension selon l'entraîneur
// (gros 3 250 €, moyen 2 250 €, petit 1 500 € par mois, au pré 500 €) ; ~1 000 € de frais annexes par an ;
// part du propriétaire : trot 76 % de l'allocation ; galop 86 % moins 8,5 % reversés au jockey (77,5 %).
import { jourParis } from './_acces.js';
import { programmeJour, famille } from './_chevaux.js';

export const CAPITAL = 50000;
export const PARTS = 10;
// 19/12/2026 (Bruno) : le joueur ne choisit pas l'entraîneur ; le cheval reste chez son vrai entraîneur et la pension
// dépend de sa catégorie (revue chaque mois). Anciennes clés gardées pour les chevaux achetés avant.
export const PENSIONS = { elite: 3000, national: 2250, province: 1500, jeune: 1800, gros: 3250, moyen: 2250, petit: 1500, pre: 500 };
export const CATEGORIES = { elite: 'Élite', national: 'Bon niveau national', province: 'Courses de province', jeune: 'Jeune / débutant' };
// Catégorie d'après les gains de l'année ; la carrière sert de repère en début d'année (gains de l'année encore faibles)
export function categorie(f) {
  const age = +f.age || 5, courses = +f.courses || 0, an = +f.gains_an || 0, tot = +f.gains || 0;
  if (age <= 2 || courses < 3) return 'jeune';
  if (an > 150000 || tot >= 600000) return 'elite';
  if (an >= 40000 || tot >= 150000) return 'national';
  return 'province';
}
export const FRAIS_AN = 1000;
export const CREDIT_JOURS = 90;          // crédit de l'entraîneur : 3 mois
export const SUPPLEMENT_MOIS = 0.05;     // 5 € par mois pour 100 € de pension impayée
export const finCredit = (debut) => new Date(Date.parse(debut + 'T12:00:00Z') + CREDIT_JOURS * 86400000).toISOString().slice(0, 10);
export const PART_PROPRIO = { Trot: 0.76, Galop: 0.775 };
export const MAX_CHEVAUX = 6;          // chevaux différents par écurie (même en parts)
export const NOM_MAX = 40;

let _pret = false;
export async function prepEcurie(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_joueurs (uid INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE COLLATE NOCASE, casaque TEXT,
      tresor INTEGER NOT NULL, cree TEXT NOT NULL, calc TEXT, bloque INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_chevaux (id INTEGER PRIMARY KEY AUTOINCREMENT, pays TEXT NOT NULL, fam TEXT NOT NULL, nom TEXT NOT NULL,
      prix INTEGER NOT NULL, entr TEXT NOT NULL DEFAULT 'moyen', achete TEXT NOT NULL, depuis TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'actif')`),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS ec_chevaux_actif ON ec_chevaux (pays, fam, nom) WHERE etat = \'actif\''),
    db.prepare('CREATE TABLE IF NOT EXISTS ec_parts (cheval INTEGER NOT NULL, uid INTEGER NOT NULL, nb INTEGER NOT NULL, PRIMARY KEY (cheval, uid))'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_parts_uid ON ec_parts (uid)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_mouv (id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER NOT NULL, jour TEXT NOT NULL, type TEXT NOT NULL,
      montant INTEGER NOT NULL, libelle TEXT, cheval INTEGER, cle TEXT UNIQUE)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_mouv_uid ON ec_mouv (uid, id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS ec_meta (cle TEXT PRIMARY KEY, valeur TEXT)'),
    // 20/12/2026 (Bruno) : vente entre joueurs par annonce, au prix choisi par le vendeur
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_annonces (id INTEGER PRIMARY KEY AUTOINCREMENT, cheval INTEGER NOT NULL, uid INTEGER NOT NULL, nb INTEGER NOT NULL,
      prix INTEGER NOT NULL, cree TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'ouverte')`),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ec_annonces_ouv ON ec_annonces (cheval, uid) WHERE etat = 'ouverte'"),
    // 20/12/2026 (Bruno) : le propriétaire peut raconter chaque course de son cheval
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_recits (id INTEGER PRIMARY KEY AUTOINCREMENT, cheval INTEGER NOT NULL, uid INTEGER NOT NULL, jour TEXT NOT NULL,
      reunion INTEGER NOT NULL, course INTEGER NOT NULL, texte TEXT NOT NULL, cree TEXT NOT NULL, UNIQUE (cheval, uid, jour, reunion, course))`),
  ]);
  // crédit de l'entraîneur : date du début du crédit et dernier jour où le supplément a été compté
  for (const col of ['credit TEXT', 'credit_int TEXT']) { try { await db.prepare('ALTER TABLE ec_joueurs ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ } }
  _pret = true;
}

export async function meta(db, cle, def = null) {
  const r = await db.prepare('SELECT valeur FROM ec_meta WHERE cle = ?').bind(cle).first();
  return r ? r.valeur : def;
}
export async function setMeta(db, cle, v) {
  await db.prepare('INSERT INTO ec_meta (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur').bind(cle, String(v)).run();
}

// Ouvert à tous, ou seulement aux testeurs (administrateur et accès au Banc d'essai) tant que Bruno ne l'a pas ouvert.
// 19/12/2026 : ouverture programmée (Bruno : dimanche 20/12/2026 à midi, en version d'essai). À l'heure dite, le jeu s'ouvre
// tout seul ; « Refermer » dans le tableau de bord annule aussi la date programmée.
export const OUVERTURE_PREVUE = Date.parse('2026-12-20T12:00:00+01:00');
export async function ouvertureDe(db) { const t = Number(await meta(db, 'ouverture', String(OUVERTURE_PREVUE))); return t > 0 ? t : 0; }
export async function estOuvert(db) {
  if ((await meta(db, 'ouvert', '0')) === '1') return true;
  const t = await ouvertureDe(db);
  if (t && Date.now() >= t) { await setMeta(db, 'ouvert', '1'); return true; }
  return false;
}
export async function accesJeu(db, u, testeur) {
  if (!u) return false;
  if (u.role === 'admin' || testeur) return true;
  return estOuvert(db);
}

// Prix d'un cheval (euros virtuels) : à partir de ses gains réels, de son âge et de sa forme de l'année.
// Jeunes (2-3 ans, peu de courses) : de 10 000 € à 50 000 € et plus selon la valeur des produits de leur père.
export function prixCheval(f, valeurPere = 0) {
  const age = +f.age || 5, gains = +f.gains || 0, an = +f.gains_an || 0, courses = +f.courses || 0;
  let p;
  if (age <= 3 && courses <= 3) p = 10000 + Math.min(40000, valeurPere * 0.25) + gains * 0.5;
  else p = 6000 + gains * 0.10 + an * 0.45;
  if (age >= 8) p *= 0.6; else if (age >= 6) p *= 0.85;
  return Math.max(5000, Math.min(400000, Math.round(p / 500) * 500));
}

export const pensionDe = (e) => PENSIONS[e] || PENSIONS.moyen;
// 20/12/2026 (Bruno) : un cheval qui ne court pas pendant 60 jours d'affilée est mis au pré (pension 500 € par mois),
// jusqu'à sa prochaine course. Le compte part de sa dernière course, ou de l'achat s'il n'a pas couru depuis.
export const PRE_JOURS = 60;
const jPlus = (j, n) => new Date(Date.parse(j + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export function reposDe(c, derniere) { return derniere && derniere > c.achete ? derniere : c.achete; }
export function auPreLe(c, derniere, jour) { return jPlus(reposDe(c, derniere), PRE_JOURS) <= jour; }

// Allocation officielle gagnée sur une course (programme PMU) : 1er à 5e, au trot 6e et 7e = 2 % et 1 % de l'allocation.
// Renvoie null si le programme est indisponible (la course sera reprise plus tard).
export async function allocation(db, x, fam) {
  try {
    const prog = await programmeJour(db, x.jour.slice(8, 10) + x.jour.slice(5, 7) + x.jour.slice(0, 4));
    const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === x.reunion);
    const k = reu && (reu.courses || []).find((z) => z.numOrdre === x.course);
    if (!k) return null;
    const p = +x.place;
    if (p >= 1 && p <= 5) return +k['montantOffert' + (p === 1 ? '1er' : p + 'eme')] || 0;
    if (fam === 'Trot' && (p === 6 || p === 7)) return Math.round((+k.montantTotalOffert || +k.montantPrix || 0) * (p === 6 ? 0.02 : 0.01));
    return 0;
  } catch (e) { return null; }
}

// 18/12/2026 (Bruno : « Naprius vient de gagner il y a 2 ou 3 jours ») : la fiche du PMU donne les gains d'AVANT la dernière
// course lue. On ajoute les allocations des courses courues depuis (comme la fiche du cheval sur le site).
export async function ficheAJour(db, f) {
  const rows = (await db.prepare('SELECT jour, reunion, course, disc, place FROM an_partants WHERE cheval = ? AND jour >= ? AND place IS NOT NULL')
    .bind(f.nom, f.jour || '').all()).results || [];
  if (!rows.length) return f;
  const g = { ...f };
  const an = jourParis(0).slice(0, 4);
  for (const x of rows) {
    if (famille(x.disc) !== f.fam) continue;
    const a = await allocation(db, x, f.fam);
    g.courses = (+g.courses || 0) + 1;
    if (a) { g.gains = (+g.gains || 0) + a; if (x.jour.slice(0, 4) === an) g.gains_an = (+g.gains_an || 0) + a; }
  }
  return g;
}
const fmt = (n) => Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');

// Écriture d'un mouvement (le cle UNIQUE empêche de payer ou créditer deux fois la même chose)
function mouv(db, uid, jour, type, montant, libelle, cheval = null, cle = null) {
  return [
    db.prepare('INSERT OR IGNORE INTO ec_mouv (uid, jour, type, montant, libelle, cheval, cle) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(uid, jour, type, Math.round(montant), libelle, cheval, cle),
    db.prepare('UPDATE ec_joueurs SET tresor = tresor + ? WHERE uid = ? AND changes() > 0').bind(Math.round(montant), uid),
  ];
}

// Calcul du jour pour TOUTES les écuries, une seule fois par jour (au premier passage) :
// 1) pensions + frais annexes de chaque jour écoulé, au prorata des parts ;
// 2) allocations gagnées par chaque cheval sur ses courses courues depuis son achat (une seule fois par course).
export async function calculJour(db) {
  const auj = jourParis(0);
  const dernier = await meta(db, 'calc', null);
  if (dernier === auj) return { deja: true };
  // verrou simple : le premier passage du jour prend la main
  const lock = await db.prepare("INSERT INTO ec_meta (cle, valeur) VALUES ('calc', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur WHERE ec_meta.valeur <> excluded.valeur").bind(auj).run();
  if (!lock.meta || !lock.meta.changes) return { deja: true };
  // révision mensuelle de la catégorie (et donc de la pension) de chaque cheval
  if ((await meta(db, 'mois', '')) !== auj.slice(0, 7)) {
    const tous = (await db.prepare("SELECT * FROM ec_chevaux WHERE etat = 'actif'").all()).results || [];
    for (const c of tous) {
      const f0 = await db.prepare('SELECT * FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(c.pays, c.fam, c.nom).first();
      if (f0) { const cat = categorie(await ficheAJour(db, f0)); if (cat !== c.entr) await db.prepare('UPDATE ec_chevaux SET entr = ? WHERE id = ?').bind(cat, c.id).run(); }
    }
    await setMeta(db, 'mois', auj.slice(0, 7));
  }
  const chevaux = (await db.prepare("SELECT * FROM ec_chevaux WHERE etat = 'actif'").all()).results || [];
  let ops = [], gainsTot = 0, fraisTot = 0;
  for (const c of chevaux) {
    const parts = (await db.prepare('SELECT uid, nb FROM ec_parts WHERE cheval = ?').bind(c.id).all()).results || [];
    if (!parts.length) continue;
    // 1) frais : un passage par jour écoulé depuis le dernier calcul (au plus 31 jours rattrapés)
    let j = c.depuis;
    const jours = [];
    while (j < auj && jours.length < 31) { jours.push(j); j = new Date(Date.parse(j + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10); }
    const coursesCh = ((await db.prepare('SELECT DISTINCT jour FROM an_partants WHERE cheval = ? AND jour <= ? ORDER BY jour').bind(c.nom, auj).all()).results || []).map((x) => x.jour);
    for (const jj of jours) {
      const der = coursesCh.filter((x) => x <= jj).pop() || null;
      const pre = auPreLe(c, der, jj);
      const parJour = (pre ? PENSIONS.pre : pensionDe(c.entr)) * 12 / 365 + FRAIS_AN / 365;
      for (const p of parts) {
        const m = -parJour * p.nb / PARTS; fraisTot += -m;
        ops.push(...mouv(db, p.uid, jj, 'pension', m, (pre ? 'Pension au pré et frais · ' : 'Pension et frais · ') + c.nom, c.id, `p-${c.id}-${p.uid}-${jj}`));
      }
    }
    ops.push(db.prepare('UPDATE ec_chevaux SET depuis = ? WHERE id = ?').bind(auj, c.id));
    // 20/12/2026 (Bruno) : rétroactif — quand le cheval passe au pré, la banque rend à chaque propriétaire la différence
    // payée en trop depuis sa dernière course (les 60 jours comptés à la pension normale), une seule fois par période.
    const derAuj = coursesCh.filter((x) => x <= auj).pop() || null;
    if (auPreLe(c, derAuj, auj)) {
      if (ops.length) { await db.batch(ops); ops = []; }
      const debut = reposDe(c, derAuj), finR = jPlus(debut, PRE_JOURS);
      const plein = pensionDe(c.entr) * 12 / 365 + FRAIS_AN / 365, pre = PENSIONS.pre * 12 / 365 + FRAIS_AN / 365;
      for (const p of parts) {
        const r = await db.prepare("SELECT COALESCE(SUM(-montant), 0) s, COUNT(*) n FROM ec_mouv WHERE uid = ? AND cheval = ? AND type = 'pension' AND jour >= ? AND jour < ? AND libelle NOT LIKE 'Pension au pré%'")
          .bind(p.uid, c.id, debut, finR).first();
        const rend = Math.round(((r && r.s) || 0) * (1 - pre / plein));
        if (rend > 0) ops.push(...mouv(db, p.uid, auj, 'pre', rend, `Remboursement de la banque : pension au pré depuis la dernière course (${r.n} jour${r.n > 1 ? 's' : ''}) · ${c.nom}`, c.id, `r-${c.id}-${p.uid}-${debut}`));
      }
    }
    // 2) gains : courses courues depuis l'achat, avec la place connue
    const rows = (await db.prepare('SELECT jour, reunion, course, disc, place, hippo FROM an_partants WHERE cheval = ? AND jour >= ? AND jour < ? AND place IS NOT NULL')
      .bind(c.nom, c.achete, auj).all()).results || [];
    for (const x of rows) {
      if (famille(x.disc) !== c.fam) continue;
      const g = await allocation(db, x, c.fam);
      if (g === null) continue; // programme indisponible : la course sera reprise au prochain calcul (pas de cle écrite)
      const net = g * (PART_PROPRIO[c.fam] || 0.76);
      for (const p of parts) {
        const m = net * p.nb / PARTS; gainsTot += m;
        const lib = (g ? `${pl(+x.place)} à ${x.hippo || 'la course'} · ` : `Couru à ${x.hippo || 'la course'} (${x.place ? pl(+x.place) : 'non placé'}) · `) + c.nom;
        ops.push(...mouv(db, p.uid, x.jour, g ? 'gain' : 'course', m, lib, c.id, `g-${c.id}-${p.uid}-${x.jour}-${x.reunion}-${x.course}`));
      }
    }
    if (ops.length > 80) { await db.batch(ops); ops = []; }
  }
  if (ops.length) await db.batch(ops);
  // 20/12/2026 (Bruno) : à découvert, l'entraîneur fait crédit 3 mois, avec un supplément de 5 € par mois pour 100 € dus.
  // Pendant ce temps le joueur peut vendre par annonce ou revendre à la banque (moitié du prix) ; plus d'achats possibles.
  // Au bout des 3 mois sans règlement, la banque rachète d'office le dernier cheval acheté, à moitié prix.
  let forcees = 0;
  await db.prepare('UPDATE ec_joueurs SET credit = NULL, credit_int = NULL WHERE tresor >= 0 AND credit IS NOT NULL').run();
  const decouvert = (await db.prepare('SELECT uid, tresor, credit, credit_int FROM ec_joueurs WHERE tresor < 0').all()).results || [];
  for (const j of decouvert) {
    if (!j.credit) { await db.prepare('UPDATE ec_joueurs SET credit = ?, credit_int = ? WHERE uid = ?').bind(auj, auj, j.uid).run(); continue; }
    const n = Math.round((Date.parse(auj) - Date.parse(j.credit_int || j.credit)) / 86400000);
    if (n > 0) {
      const sup = -j.tresor * SUPPLEMENT_MOIS * n / 30;
      await db.batch([...mouv(db, j.uid, auj, 'credit', -sup, `Supplément du crédit de l'entraîneur (${n} jour${n > 1 ? 's' : ''})`, null, `i-${j.uid}-${auj}`),
        db.prepare('UPDATE ec_joueurs SET credit_int = ? WHERE uid = ?').bind(auj, j.uid)]);
    }
    if (finCredit(j.credit) > auj) continue;
    for (let k = 0; k < 10; k++) {
      const t = await db.prepare('SELECT tresor FROM ec_joueurs WHERE uid = ?').bind(j.uid).first();
      if (!t || t.tresor >= 0) break;
      const der = await db.prepare("SELECT p.cheval FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.id DESC LIMIT 1").bind(j.uid).first();
      if (!der) break;
      await vendreBanque(db, j.uid, der.cheval, true); forcees++;
    }
  }
  await db.prepare("UPDATE ec_joueurs SET calc = ?").bind(auj).run();
  return { chevaux: chevaux.length, gains: Math.round(gainsTot), frais: Math.round(fraisTot), forcees };
}
const pl = (n) => (n === 1 ? '1er' : n + 'e');

// Chevaux à vendre : les partants français vus ces 30 derniers jours (fiches à jour), non déjà achetés.
export async function marche(db, { fam = 'Trot', q = '', age = '' } = {}) {
  const depuis = jourParis(-30);
  let sql = `SELECT f.* FROM ch_fiches f WHERE f.pays = 'FR' AND f.fam = ? AND f.jour >= ?
    AND NOT EXISTS (SELECT 1 FROM ec_chevaux e WHERE e.etat = 'actif' AND e.pays = f.pays AND e.fam = f.fam AND e.nom = f.nom)`;
  const b = [fam === 'Galop' ? 'Galop' : 'Trot', depuis];
  if (q) { sql += ' AND f.nom LIKE ?'; b.push(String(q).toUpperCase().slice(0, 30) + '%'); }
  if (age === 'jeunes') sql += ' AND f.age <= 3';
  else if (age === 'confirmes') sql += ' AND f.age >= 4';
  sql += ' ORDER BY f.gains_an DESC LIMIT 60';
  const rows0 = (await db.prepare(sql).bind(...b).all()).results || [];
  const rows = [];
  for (const r of rows0) rows.push(await ficheAJour(db, r));
  // valeur du père : gains moyens de ses produits connus (pour les jeunes)
  const peres = [...new Set(rows.filter((r) => (+r.age || 9) <= 3 && r.pere).map((r) => r.pere))];
  const vp = {};
  for (const p of peres.slice(0, 30)) {
    const r = await db.prepare("SELECT AVG(gains) g FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ?").bind(b[0], p).first();
    vp[p] = (r && r.g) || 0;
  }
  const out = rows.map((r) => ({ nom: r.nom, fam: r.fam, age: r.age, sexe: r.sexe, pere: r.pere, mere: r.mere, entr: r.entr, courses: r.courses, victoires: r.victoires,
    gains: r.gains, gains_an: r.gains_an, musique: r.musique, casaque: r.casaque, prix: prixCheval(r, vp[r.pere] || 0), cat: categorie(r), pension: pensionDe(categorie(r)) }));
  return out;
}

// Chevaux déjà achetés par d'autres écuries, avec des parts encore libres (association entre joueurs)
export async function associations(db, uid) {
  const r = await db.prepare(`SELECT c.id, c.nom, c.fam, c.prix, c.entr, c.achete, (SELECT entr FROM ch_fiches f WHERE f.pays = c.pays AND f.fam = c.fam AND f.nom = c.nom) entraineur, (SELECT COALESCE(SUM(nb),0) FROM ec_parts p WHERE p.cheval = c.id) pris,
      (SELECT GROUP_CONCAT(j.nom, ', ') FROM ec_parts p JOIN ec_joueurs j ON j.uid = p.uid WHERE p.cheval = c.id) ecuries
    FROM ec_chevaux c WHERE c.etat = 'actif' AND NOT EXISTS (SELECT 1 FROM ec_parts p WHERE p.cheval = c.id AND p.uid = ?) ORDER BY c.id DESC LIMIT 40`).bind(uid).all();
  const out = [];
  for (const x of (r.results || []).filter((y) => y.pris < PARTS)) {
    const dc = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ?').bind(x.nom).first();
    const pre = auPreLe(x, (dc && dc.j) || null, jourParis(0));
    out.push({ ...x, libres: PARTS - x.pris, pension: pre ? PENSIONS.pre : pensionDe(x.entr), auPre: pre });
  }
  return out;
}

export async function etatJoueur(db, uid) {
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return null;
  const chevaux = (await db.prepare(`SELECT c.*, p.nb FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.id`).bind(uid).all()).results || [];
  for (const c of chevaux) {
    c.pension = pensionDe(c.entr);
    const fe = await db.prepare('SELECT entr FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(c.pays, c.fam, c.nom).first();
    c.entraineur = (fe && fe.entr) || '';
    // 19/12/2026 : un cheval qui ne court plus (retraite, étranger) coûte sans rien rapporter : on le signale au propriétaire
    const dc = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ?').bind(c.nom).first();
    c.derniere = (dc && dc.j) || null;
    const ref = c.derniere && c.derniere > c.achete ? c.derniere : c.achete;
    c.inactif = ref < jourParis(-90);
    // au pré : plus de 60 jours sans courir
    c.pensionCat = pensionDe(c.entr);
    c.auPre = auPreLe(c, c.derniere, jourParis(0));
    if (c.auPre) { c.pension = PENSIONS.pre; c.preDepuis = jPlus(reposDe(c, c.derniere), PRE_JOURS); }
    const r = await db.prepare("SELECT COALESCE(SUM(montant), 0) s FROM ec_mouv WHERE uid = ? AND cheval = ? AND type IN ('gain','course')").bind(uid, c.id).first();
    c.gagne = (r && r.s) || 0;
    c.associes = ((await db.prepare('SELECT COUNT(*) n FROM ec_parts WHERE cheval = ?').bind(c.id).first()) || {}).n || 1;
    c.valeur = await valeurDuJour(db, c);
    c.banque = Math.round(c.valeur * c.nb / PARTS / 2);
    c.annonce = await db.prepare("SELECT id, prix, cree FROM ec_annonces WHERE cheval = ? AND uid = ? AND etat = 'ouverte'").bind(c.id, uid).first();
    // ses courses depuis l'achat, avec les récits des propriétaires
    const cs = (await db.prepare('SELECT jour, reunion, course, hippo, place FROM an_partants WHERE cheval = ? AND jour >= ? AND place IS NOT NULL ORDER BY jour DESC, reunion, course LIMIT 6').bind(c.nom, c.achete).all()).results || [];
    for (const x of cs) {
      x.recits = ((await db.prepare('SELECT r.uid, r.texte, j.nom ecurie FROM ec_recits r JOIN ec_joueurs j ON j.uid = r.uid WHERE r.cheval = ? AND r.jour = ? AND r.reunion = ? AND r.course = ? ORDER BY r.id')
        .bind(c.id, x.jour, x.reunion, x.course).all()).results || []).map((y) => ({ ecurie: y.ecurie, texte: y.texte, moi: y.uid === uid }));
    }
    c.courses = cs;
  }
  const mouvs = (await db.prepare('SELECT jour, type, montant, libelle FROM ec_mouv WHERE uid = ? ORDER BY id DESC LIMIT 40').bind(uid).all()).results || [];
  const moisFrais = chevaux.reduce((s, c) => s + (c.pension + FRAIS_AN / 12) * c.nb / PARTS, 0);
  const credit = j.tresor < 0 && j.credit ? { debut: j.credit, fin: finCredit(j.credit), dette: -j.tresor, supMois: Math.round(-j.tresor * SUPPLEMENT_MOIS) } : (j.tresor < 0 ? { debut: null, fin: null, dette: -j.tresor, supMois: Math.round(-j.tresor * SUPPLEMENT_MOIS) } : null);
  return { nom: j.nom, casaque: j.casaque ? JSON.parse(j.casaque) : null, tresor: j.tresor, cree: j.cree, chevaux, mouvs, moisFrais: Math.round(moisFrais), credit };
}

// Achat : un cheval entier (10 parts) ou des parts. Le premier acheteur fixe l'entraîneur ; les suivants rejoignent le cheval.
export async function acheter(db, uid, { nom, fam, parts = PARTS }) {
  const auj = jourParis(0);
  parts = Math.max(1, Math.min(PARTS, parseInt(parts, 10) || PARTS));
  fam = fam === 'Galop' ? 'Galop' : 'Trot';
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués tant que le crédit de l\'entraîneur n\'est pas réglé.' };
  const f0 = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(fam, String(nom || '').toUpperCase().trim()).first();
  if (!f0) return { erreur: 'Cheval introuvable.' };
  const f = await ficheAJour(db, f0);
  let c = await db.prepare("SELECT * FROM ec_chevaux WHERE etat = 'actif' AND pays = 'FR' AND fam = ? AND nom = ?").bind(fam, f.nom).first();
  const nbCh = ((await db.prepare("SELECT COUNT(*) n FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif'").bind(uid).first()) || {}).n || 0;
  let prix;
  if (c) {
    const dejaMoi = await db.prepare('SELECT nb FROM ec_parts WHERE cheval = ? AND uid = ?').bind(c.id, uid).first();
    const pris = ((await db.prepare('SELECT COALESCE(SUM(nb),0) n FROM ec_parts WHERE cheval = ?').bind(c.id).first()) || {}).n || 0;
    if (parts > PARTS - pris) return { erreur: `Il ne reste que ${PARTS - pris} part(s) sur ce cheval.` };
    if (!dejaMoi && nbCh >= MAX_CHEVAUX) return { erreur: `Maximum ${MAX_CHEVAUX} chevaux par écurie.` };
    prix = c.prix;
  } else {
    if (nbCh >= MAX_CHEVAUX) return { erreur: `Maximum ${MAX_CHEVAUX} chevaux par écurie.` };
    let vp = 0;
    if ((+f.age || 9) <= 3 && f.pere) { const r = await db.prepare("SELECT AVG(gains) g FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ?").bind(fam, f.pere).first(); vp = (r && r.g) || 0; }
    prix = prixCheval(f, vp);
  }
  const entr = c ? c.entr : categorie(f);
  const cout = Math.round(prix * parts / PARTS);
  if (cout > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(cout)} €, vous avez ${fmt(j.tresor)} €.` };
  // on garde au moins 3 mois de frais d'avance, comme un vrai propriétaire prudent
  if (!c) {
    const r = await db.prepare("INSERT INTO ec_chevaux (pays, fam, nom, prix, entr, achete, depuis) VALUES ('FR', ?, ?, ?, ?, ?, ?)").bind(fam, f.nom, prix, entr, auj, auj).run();
    c = { id: r.meta.last_row_id, nom: f.nom };
  }
  await db.batch([
    db.prepare('INSERT INTO ec_parts (cheval, uid, nb) VALUES (?, ?, ?) ON CONFLICT(cheval, uid) DO UPDATE SET nb = nb + excluded.nb').bind(c.id, uid, parts),
    ...mouv(db, uid, auj, 'achat', -cout, `Achat de ${parts === PARTS ? 'tout le cheval' : parts + ' part' + (parts > 1 ? 's' : '') + ' sur 10'} · ${f.nom}`, c.id, `a-${c.id}-${uid}-${Date.now()}`),
  ]);
  return { ok: true, cout, prix };
}

// Valeur du jour d'un cheval entier (il peut avoir pris ou perdu de la valeur depuis l'achat)
export async function valeurDuJour(db, c) {
  const f = await db.prepare('SELECT * FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(c.pays, c.fam, c.nom).first();
  return f ? prixCheval(await ficheAJour(db, f)) : c.prix;
}
const partsTxt = (nb) => (nb === PARTS ? 'tout le cheval' : nb + ' part' + (nb > 1 ? 's' : ''));
const soldeOk = (db, uid) => db.prepare('UPDATE ec_joueurs SET credit = NULL, credit_int = NULL WHERE uid = ? AND tresor >= 0').bind(uid);

// 20/12/2026 (Bruno) : revente immédiate à la banque, à la moitié de la valeur du jour. Le cheval revient au marché à son vrai prix.
// force = rachat d'office au bout des 3 mois de crédit.
export async function vendreBanque(db, uid, idCheval, force = false) {
  const auj = jourParis(0);
  const p = await db.prepare('SELECT p.nb, c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ? AND c.etat = \'actif\'').bind(uid, idCheval).first();
  if (!p) return { erreur: 'Cheval introuvable dans votre écurie.' };
  const recu = Math.round((await valeurDuJour(db, p)) * p.nb / PARTS / 2);
  const ops = [db.prepare('DELETE FROM ec_parts WHERE cheval = ? AND uid = ?').bind(idCheval, uid),
    db.prepare("UPDATE ec_annonces SET etat = 'retiree' WHERE cheval = ? AND uid = ? AND etat = 'ouverte'").bind(idCheval, uid),
    ...mouv(db, uid, auj, 'vente', recu, `${force ? 'Rachat d\'office par la banque (crédit de 3 mois dépassé)' : 'Revente à la banque'}, moitié du prix · ${partsTxt(p.nb)} · ${p.nom}`, idCheval, `v-${idCheval}-${uid}-${Date.now()}`),
    soldeOk(db, uid)];
  const reste = ((await db.prepare('SELECT COUNT(*) n FROM ec_parts WHERE cheval = ? AND uid <> ?').bind(idCheval, uid).first()) || {}).n || 0;
  if (!reste) ops.push(db.prepare("UPDATE ec_chevaux SET etat = 'vendu' WHERE id = ?").bind(idCheval));
  await db.batch(ops);
  return { ok: true, recu };
}
// ancien nom gardé (la revente passe désormais par la banque, à moitié prix)
export const vendre = vendreBanque;

// Annonce : le vendeur met toutes ses parts en vente au prix qu'il choisit ; il garde le cheval (et paie la pension) jusqu'à la vente
export async function annoncer(db, uid, idCheval, prix) {
  const p = await db.prepare('SELECT p.nb, c.nom FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ? AND c.etat = \'actif\'').bind(uid, idCheval).first();
  if (!p) return { erreur: 'Cheval introuvable dans votre écurie.' };
  prix = Math.round(+prix || 0);
  if (!(prix >= 100) || prix > 5000000) return { erreur: 'Indiquez un prix entre 100 € et 5 000 000 €.' };
  await db.prepare(`INSERT INTO ec_annonces (cheval, uid, nb, prix, cree) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(cheval, uid) WHERE etat = 'ouverte' DO UPDATE SET prix = excluded.prix, nb = excluded.nb`).bind(idCheval, uid, p.nb, prix, jourParis(0)).run();
  return { ok: true };
}
export async function retirerAnnonce(db, uid, idCheval) {
  await db.prepare("UPDATE ec_annonces SET etat = 'retiree' WHERE cheval = ? AND uid = ? AND etat = 'ouverte'").bind(idCheval, uid).run();
  return { ok: true };
}
// Annonces ouvertes des autres joueurs
export async function annonces(db, uid) {
  const r = await db.prepare(`SELECT a.id, a.nb, a.prix, a.cree, c.id cheval, c.nom, c.fam, c.entr, c.achete, j.nom vendeur,
      (SELECT entr FROM ch_fiches f WHERE f.pays = c.pays AND f.fam = c.fam AND f.nom = c.nom) entraineur
    FROM ec_annonces a JOIN ec_chevaux c ON c.id = a.cheval JOIN ec_joueurs j ON j.uid = a.uid
    JOIN ec_parts p ON p.cheval = a.cheval AND p.uid = a.uid AND p.nb = a.nb
    WHERE a.etat = 'ouverte' AND c.etat = 'actif' AND a.uid <> ? ORDER BY a.id DESC LIMIT 60`).bind(uid).all();
  const out = [];
  for (const x of (r.results || [])) {
    const dc = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ?').bind(x.nom).first();
    const pre = auPreLe(x, (dc && dc.j) || null, jourParis(0));
    out.push({ ...x, pension: pre ? PENSIONS.pre : pensionDe(x.entr), auPre: pre });
  }
  return out;
}
export async function acheterAnnonce(db, uid, idAnnonce) {
  const auj = jourParis(0);
  const a = await db.prepare(`SELECT a.*, c.nom, c.etat cetat FROM ec_annonces a JOIN ec_chevaux c ON c.id = a.cheval WHERE a.id = ? AND a.etat = 'ouverte'`).bind(idAnnonce).first();
  if (!a || a.cetat !== 'actif') return { erreur: 'Cette annonce n\'est plus disponible.' };
  if (a.uid === uid) return { erreur: 'C\'est votre propre annonce.' };
  const vend = await db.prepare('SELECT nb FROM ec_parts WHERE cheval = ? AND uid = ?').bind(a.cheval, a.uid).first();
  if (!vend || vend.nb !== a.nb) return { erreur: 'Cette annonce n\'est plus disponible.' };
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués tant que le crédit de l\'entraîneur n\'est pas réglé.' };
  if (a.prix > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(a.prix)} €, vous avez ${fmt(j.tresor)} €.` };
  const dejaMoi = await db.prepare('SELECT 1 FROM ec_parts WHERE cheval = ? AND uid = ?').bind(a.cheval, uid).first();
  const nbCh = ((await db.prepare("SELECT COUNT(*) n FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif'").bind(uid).first()) || {}).n || 0;
  if (!dejaMoi && nbCh >= MAX_CHEVAUX) return { erreur: `Maximum ${MAX_CHEVAUX} chevaux par écurie.` };
  // on prend l'annonce en premier : si deux joueurs achètent en même temps, un seul passe
  const prise = await db.prepare("UPDATE ec_annonces SET etat = 'vendue' WHERE id = ? AND etat = 'ouverte'").bind(a.id).run();
  if (!prise.meta || !prise.meta.changes) return { erreur: 'Cette annonce vient d\'être prise par une autre écurie.' };
  const t = Date.now();
  await db.batch([
    db.prepare('DELETE FROM ec_parts WHERE cheval = ? AND uid = ?').bind(a.cheval, a.uid),
    db.prepare('INSERT INTO ec_parts (cheval, uid, nb) VALUES (?, ?, ?) ON CONFLICT(cheval, uid) DO UPDATE SET nb = nb + excluded.nb').bind(a.cheval, uid, a.nb),
    ...mouv(db, uid, auj, 'achat', -a.prix, `Achat sur annonce de ${partsTxt(a.nb)} · ${a.nom}`, a.cheval, `aa-${a.id}-${uid}-${t}`),
    ...mouv(db, a.uid, auj, 'vente', a.prix, `Vente sur annonce de ${partsTxt(a.nb)} · ${a.nom}`, a.cheval, `va-${a.id}-${a.uid}-${t}`),
    soldeOk(db, a.uid),
  ]);
  return { ok: true, cout: a.prix, nom: a.nom };
}

// Récits de course (20/12/2026) : un par propriétaire et par course courue depuis l'achat
export const RECIT_MAX = 600;
export async function ecrireRecit(db, uid, { cheval, jour, reunion, course, texte }) {
  const c = await db.prepare('SELECT c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ?').bind(uid, parseInt(cheval, 10) || 0).first();
  if (!c) return { erreur: 'Cheval introuvable dans votre écurie.' };
  jour = String(jour || ''); reunion = parseInt(reunion, 10) || 0; course = parseInt(course, 10) || 0;
  const x = await db.prepare('SELECT 1 FROM an_partants WHERE cheval = ? AND jour = ? AND reunion = ? AND course = ? AND place IS NOT NULL AND jour >= ?').bind(c.nom, jour, reunion, course, c.achete).first();
  if (!x) return { erreur: 'Course introuvable (seules les courses courues depuis votre achat peuvent être racontées).' };
  texte = String(texte || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, RECIT_MAX);
  if (!texte) { await db.prepare('DELETE FROM ec_recits WHERE cheval = ? AND uid = ? AND jour = ? AND reunion = ? AND course = ?').bind(c.id, uid, jour, reunion, course).run(); return { ok: true, efface: true }; }
  await db.prepare(`INSERT INTO ec_recits (cheval, uid, jour, reunion, course, texte, cree) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cheval, uid, jour, reunion, course) DO UPDATE SET texte = excluded.texte, cree = excluded.cree`).bind(c.id, uid, jour, reunion, course, texte, jourParis(0)).run();
  return { ok: true };
}
// Récits publics d'un cheval (toutes ses périodes au jeu), les plus récents d'abord
export async function recitsCheval(db, nom, fam) {
  const r = await db.prepare(`SELECT r.id, r.jour, r.reunion, r.course, r.texte, j.nom ecurie, j.casaque,
      (SELECT a.hippo FROM an_partants a WHERE a.cheval = c.nom AND a.jour = r.jour AND a.reunion = r.reunion AND a.course = r.course LIMIT 1) hippo,
      (SELECT a.place FROM an_partants a WHERE a.cheval = c.nom AND a.jour = r.jour AND a.reunion = r.reunion AND a.course = r.course LIMIT 1) place
    FROM ec_recits r JOIN ec_chevaux c ON c.id = r.cheval JOIN ec_joueurs j ON j.uid = r.uid
    WHERE c.nom = ? AND c.fam = ? AND j.bloque = 0 ORDER BY r.jour DESC, r.id DESC LIMIT 30`).bind(String(nom || '').toUpperCase(), fam === 'Galop' ? 'Galop' : 'Trot').all();
  return (r.results || []).map((x) => ({ ...x, casaque: x.casaque ? JSON.parse(x.casaque) : null }));
}

export function nomValide(n) {
  n = String(n || '').replace(/\s+/g, ' ').trim();
  if (n.length < 3 || n.length > NOM_MAX) return null;
  if (!/^[\p{L}0-9 '’\-.&]+$/u.test(n)) return null;
  return n;
}
// Casaque créée par le joueur : 2 couleurs + un motif (jamais une vraie casaque)
const MOTIFS = ['uni', 'bandes', 'croix', 'etoile', 'losange', 'chevrons', 'pois'];
export function casaqueValide(c) {
  c = c || {};
  const col = (x) => (/^#[0-9a-fA-F]{6}$/.test(x || '') ? x : null);
  const a = col(c.a), b = col(c.b);
  if (!a || !b) return null;
  return { a, b, m: MOTIFS.includes(c.m) ? c.m : 'uni' };
}
