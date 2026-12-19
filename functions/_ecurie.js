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
  ]);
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
    for (const jj of jours) {
      const parJour = pensionDe(c.entr) * 12 / 365 + FRAIS_AN / 365;
      for (const p of parts) {
        const m = -parJour * p.nb / PARTS; fraisTot += -m;
        ops.push(...mouv(db, p.uid, jj, 'pension', m, 'Pension et frais · ' + c.nom, c.id, `p-${c.id}-${p.uid}-${jj}`));
      }
    }
    ops.push(db.prepare('UPDATE ec_chevaux SET depuis = ? WHERE id = ?').bind(auj, c.id));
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
  // 19/12/2026 (Bruno) : faillite — une écurie à découvert revend d'office son dernier cheval acheté, au prix du jour, jusqu'à repasser au-dessus de zéro
  const decouvert = (await db.prepare('SELECT uid FROM ec_joueurs WHERE tresor < 0').all()).results || [];
  let forcees = 0;
  for (const j of decouvert) {
    for (let k = 0; k < 10; k++) {
      const t = await db.prepare('SELECT tresor FROM ec_joueurs WHERE uid = ?').bind(j.uid).first();
      if (!t || t.tresor >= 0) break;
      const der = await db.prepare("SELECT p.cheval FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.id DESC LIMIT 1").bind(j.uid).first();
      if (!der) break;
      await vendre(db, j.uid, der.cheval, true); forcees++;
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
  const r = await db.prepare(`SELECT c.id, c.nom, c.fam, c.prix, c.entr, (SELECT entr FROM ch_fiches f WHERE f.pays = c.pays AND f.fam = c.fam AND f.nom = c.nom) entraineur, (SELECT COALESCE(SUM(nb),0) FROM ec_parts p WHERE p.cheval = c.id) pris,
      (SELECT GROUP_CONCAT(j.nom, ', ') FROM ec_parts p JOIN ec_joueurs j ON j.uid = p.uid WHERE p.cheval = c.id) ecuries
    FROM ec_chevaux c WHERE c.etat = 'actif' AND NOT EXISTS (SELECT 1 FROM ec_parts p WHERE p.cheval = c.id AND p.uid = ?) ORDER BY c.id DESC LIMIT 40`).bind(uid).all();
  return (r.results || []).filter((x) => x.pris < PARTS).map((x) => ({ ...x, libres: PARTS - x.pris, pension: pensionDe(x.entr) }));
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
    const r = await db.prepare("SELECT COALESCE(SUM(montant), 0) s FROM ec_mouv WHERE uid = ? AND cheval = ? AND type IN ('gain','course')").bind(uid, c.id).first();
    c.gagne = (r && r.s) || 0;
    c.associes = ((await db.prepare('SELECT COUNT(*) n FROM ec_parts WHERE cheval = ?').bind(c.id).first()) || {}).n || 1;
  }
  const mouvs = (await db.prepare('SELECT jour, type, montant, libelle FROM ec_mouv WHERE uid = ? ORDER BY id DESC LIMIT 40').bind(uid).all()).results || [];
  const moisFrais = chevaux.reduce((s, c) => s + (pensionDe(c.entr) + FRAIS_AN / 12) * c.nb / PARTS, 0);
  return { nom: j.nom, casaque: j.casaque ? JSON.parse(j.casaque) : null, tresor: j.tresor, cree: j.cree, chevaux, mouvs, moisFrais: Math.round(moisFrais) };
}

// Achat : un cheval entier (10 parts) ou des parts. Le premier acheteur fixe l'entraîneur ; les suivants rejoignent le cheval.
export async function acheter(db, uid, { nom, fam, parts = PARTS }) {
  const auj = jourParis(0);
  parts = Math.max(1, Math.min(PARTS, parseInt(parts, 10) || PARTS));
  fam = fam === 'Galop' ? 'Galop' : 'Trot';
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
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

// Revente : au prix du jour (le cheval peut avoir pris ou perdu de la valeur)
export async function vendre(db, uid, idCheval, force = false) {
  const auj = jourParis(0);
  const p = await db.prepare('SELECT p.nb, c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ? AND c.etat = \'actif\'').bind(uid, idCheval).first();
  if (!p) return { erreur: 'Cheval introuvable dans votre écurie.' };
  const f = await db.prepare('SELECT * FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(p.pays, p.fam, p.nom).first();
  const prix = f ? prixCheval(await ficheAJour(db, f)) : p.prix;
  const recu = Math.round(prix * p.nb / PARTS);
  const ops = [db.prepare('DELETE FROM ec_parts WHERE cheval = ? AND uid = ?').bind(idCheval, uid), ...mouv(db, uid, auj, 'vente', recu, `${force ? 'Vente forcée (trésorerie à découvert)' : 'Vente'} de ${p.nb === PARTS ? 'tout le cheval' : p.nb + ' part' + (p.nb > 1 ? 's' : '')} · ${p.nom}`, idCheval, `v-${idCheval}-${uid}-${Date.now()}`)];
  const reste = ((await db.prepare('SELECT COUNT(*) n FROM ec_parts WHERE cheval = ? AND uid <> ?').bind(idCheval, uid).first()) || {}).n || 0;
  if (!reste) ops.push(db.prepare("UPDATE ec_chevaux SET etat = 'vendu' WHERE id = ?").bind(idCheval));
  await db.batch(ops);
  return { ok: true, recu };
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
