// Racing Life — le moteur du jeu (armature posée le 18/12/2026, Bruno).
// Jeu GRATUIT en argent virtuel : aucun achat, aucun lot. Les montants sont gardés en euros virtuels entiers.
// Vrais chevaux (fiches ch_fiches) et vraies courses (an_partants + allocations officielles du programme PMU).
// Règles validées par Bruno : capital 50 000 € ; 10 parts par cheval ; pension selon l'entraîneur
// (gros 3 250 €, moyen 2 250 €, petit 1 500 € par mois, au pré 500 €) ; ~1 000 € de frais annexes par an ;
// part du propriétaire : trot 76 % de l'allocation ; galop 86 % moins 8,5 % reversés au jockey (77,5 %).
import { jourParis } from './_acces.js';
import { programmeJour, famille } from './_chevaux.js';
import { cache, get, BASE, groupesArrivee, rangDe, detailReunion } from './_pmu.js';
import { calendrier, resultats, resultatsGardes, rattraper, publierFiches } from './_qualifs.js';
import { ficheVerrouillee, synchroniserFiche, effacerFiche, validerFiche, refuserFiche, retrouverFiche } from './_fiche_unique.js';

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
export const CARRIERE_PART = 0.30;      // carrière de course : le propriétaire touche 30 % des allocations (70 % à l'entraîneur), sans aucun frais (21/12/2026, Bruno ; 20 % avant)
export const CREDIT_JOURS = 90;          // crédit de l'entraîneur : 3 mois
export const SUPPLEMENT_MOIS = 0.05;     // 5 fers par mois pour 100 fers de pension impayée
export const finCredit = (debut) => new Date(Date.parse(debut + 'T12:00:00Z') + CREDIT_JOURS * 86400000).toISOString().slice(0, 10);
export const PART_PROPRIO = { Trot: 0.76, Galop: 0.775 };
export const MAX_PRINCIPALE = 6;       // 25/12/2026 (Bruno) : 6 dans sa discipline principale
export const MAX_COTE = 2;             // + 2 à côté dans l'autre discipline (total 8), échelons ensuite
export const MAX_CHEVAUX = MAX_PRINCIPALE + MAX_COTE;
// 02/01/2027 (Bruno) : les échelons annoncés le 25/12 n'étaient pas appliqués, l'écurie restait
// bloquée à 6 + 2 quelle que soit la fortune. La discipline principale grandit de 2 chevaux à
// chaque palier de fortune globale, les 2 places à côté restent : 6+2, puis 8+2 dès 150 000 fers,
// 10+2 à 300 000, 12+2 à 500 000, 14+2 à 1 000 000.
export const PALIERS_CAPACITE = [
  { min: 0, principale: 6 },
  { min: 150000, principale: 8 },
  { min: 300000, principale: 10 },
  { min: 500000, principale: 12 },
  { min: 1000000, principale: 14 },
];
export function maxPrincipaleDe(fortune) {
  let m = MAX_PRINCIPALE;
  for (const p of PALIERS_CAPACITE) if ((+fortune || 0) >= p.min) m = p.principale;
  return m;
}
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
  // 20/12/2026 (Bruno) : écuries de groupe (syndication) et formule « carrière de course »
  for (const col of ['groupe INTEGER', 'carriere INTEGER NOT NULL DEFAULT 0']) { try { await db.prepare('ALTER TABLE ec_chevaux ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ } }
  try { await db.prepare('ALTER TABLE ec_gparts ADD COLUMN paye INTEGER NOT NULL DEFAULT 0').run(); } catch (e) { /* déjà là (ou table créée juste après) */ }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_groupes (id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER NOT NULL, nom TEXT NOT NULL UNIQUE COLLATE NOCASE, casaque TEXT,
      cree TEXT NOT NULL, nb_parts INTEGER NOT NULL DEFAULT 0, a_vendre INTEGER NOT NULL DEFAULT 0, prix_part INTEGER NOT NULL DEFAULT 0,
      pension_part INTEGER NOT NULL DEFAULT 0, conditions TEXT, ouvert INTEGER NOT NULL DEFAULT 0, depuis TEXT)`),
    db.prepare('CREATE TABLE IF NOT EXISTS ec_gparts (groupe INTEGER NOT NULL, uid INTEGER NOT NULL, nb INTEGER NOT NULL, paye INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (groupe, uid))'),
    // revente de parts d'écurie de groupe par un actionnaire, au prix qu'il choisit, à n'importe quel joueur (fondateur compris)
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_gannonces (id INTEGER PRIMARY KEY AUTOINCREMENT, groupe INTEGER NOT NULL, uid INTEGER NOT NULL, nb INTEGER NOT NULL,
      prix_part INTEGER NOT NULL, cree TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'ouverte')`),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ec_gannonces_ouv ON ec_gannonces (groupe, uid) WHERE etat = 'ouverte'"),
    // 20/12/2026 (Bruno) : le fil des écuries (achats, ventes, annonces, courses, récits…) et le bandeau de Racing Life
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_fil (id INTEGER PRIMARY KEY AUTOINCREMENT, quand TEXT NOT NULL, type TEXT NOT NULL, texte TEXT NOT NULL,
      detail TEXT, cheval TEXT, fam TEXT, cle TEXT UNIQUE)`),
  ]);
  // 21/12/2026 (Bruno) : la monnaie du jeu devient le « fer à cheval » (1 € = 1 fer). Trésorerie de concours à part,
  // avec 2 500 fers offerts à chaque joueur (anciens et nouveaux) ; comptes rendus payés après validation ;
  // droits d'éleveur (primes mises de côté jusqu'au seuil de fortune).
  try { await db.prepare('ALTER TABLE ec_joueurs ADD COLUMN tresor_c INTEGER NOT NULL DEFAULT ' + CADEAU_CONCOURS).run(); } catch (e) { /* déjà là */ }
  for (const col of ["statut TEXT NOT NULL DEFAULT 'attente'", 'paye INTEGER NOT NULL DEFAULT 0']) { try { await db.prepare('ALTER TABLE ec_recits ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ } }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_cmouv (id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER NOT NULL, jour TEXT NOT NULL, type TEXT NOT NULL,
      montant INTEGER NOT NULL, libelle TEXT, cle TEXT UNIQUE)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_cmouv_uid ON ec_cmouv (uid, id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_droits (id INTEGER PRIMARY KEY AUTOINCREMENT, fam TEXT NOT NULL, nom TEXT NOT NULL, uid INTEGER NOT NULL,
      prix INTEGER NOT NULL, valeur INTEGER NOT NULL, acquis TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'actif', annonce INTEGER)`),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ec_droits_actif ON ec_droits (fam, nom) WHERE etat = 'actif'"),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_eprimes (id INTEGER PRIMARY KEY AUTOINCREMENT, droit INTEGER NOT NULL, uid INTEGER NOT NULL, jour TEXT NOT NULL,
      libelle TEXT, montant INTEGER NOT NULL, paye INTEGER NOT NULL DEFAULT 0, cle TEXT UNIQUE)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_eprimes_uid ON ec_eprimes (uid, paye)'),
  ]);
  // 25/12/2026 (Bruno) : soins quotidiens, qualité BON/MOYEN/MAUVAIS et bien-être (phases 1 et 2 du cahier des charges).
  // Journal de soins : une tâche = un auteur par jour (clé UNIQUE) ; l'auteur est générique pour préparer le palefrenier (phase 3).
  try { await db.prepare('ALTER TABLE ec_joueurs ADD COLUMN soins_vu TEXT').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ec_joueurs ADD COLUMN specialite TEXT').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ec_soins ADD COLUMN contrat INTEGER').run(); } catch (e) { /* déjà là */ }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_soins (cheval INTEGER NOT NULL, jour TEXT NOT NULL, tache TEXT NOT NULL,
      auteur INTEGER NOT NULL, heure TEXT NOT NULL, credit REAL NOT NULL DEFAULT 1, PRIMARY KEY (cheval, jour, tache))`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_soins_jour ON ec_soins (jour, cheval)'),
    // 25/12/2026 (Bruno, phase 3) : métier de palefrenier. Profil public simple et contrats de délégation
    // par cheval ; un seul contrat actif par cheval pour éviter toute double intervention/facturation.
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_palefreniers (uid INTEGER PRIMARY KEY, presentation TEXT NOT NULL DEFAULT '',
      disponibilite TEXT NOT NULL DEFAULT '', actif INTEGER NOT NULL DEFAULT 1, cree TEXT NOT NULL, maj TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_contrats_soins (id INTEGER PRIMARY KEY AUTOINCREMENT, cheval INTEGER NOT NULL,
      proprietaire INTEGER NOT NULL, palefrenier INTEGER NOT NULL, matin INTEGER NOT NULL DEFAULT 0,
      soir INTEGER NOT NULL DEFAULT 0, nettoyage INTEGER NOT NULL DEFAULT 0, debut TEXT NOT NULL,
      fin TEXT, cree TEXT NOT NULL)`),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ec_contrats_soins_actif ON ec_contrats_soins (cheval) WHERE fin IS NULL"),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_contrats_soins_pf ON ec_contrats_soins (palefrenier, fin)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_contrats_soins_prop ON ec_contrats_soins (proprietaire, fin)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_contrats_soins_cheval ON ec_contrats_soins (cheval, debut)'),
    // 02/01/2027 (Bruno) : métier de garçon de voyage. Un voyage par jour et par joueur ;
    // sans clientèle, mission du jour payée par le jeu. Client écurie/entraîneur paiera la prestation réelle.
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_garcons_voyage (uid INTEGER PRIMARY KEY, presentation TEXT NOT NULL DEFAULT '',
      disponibilite TEXT NOT NULL DEFAULT '', actif INTEGER NOT NULL DEFAULT 1, cree TEXT NOT NULL, maj TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_voyages (id INTEGER PRIMARY KEY AUTOINCREMENT, garcon INTEGER NOT NULL,
      jour TEXT NOT NULL, client INTEGER, payeur TEXT NOT NULL DEFAULT 'jeu', chevaux TEXT NOT NULL DEFAULT '[]',
      taches TEXT NOT NULL DEFAULT '[]', montant INTEGER NOT NULL, statut TEXT NOT NULL DEFAULT 'termine',
      cree TEXT NOT NULL, UNIQUE (garcon, jour))`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_voyages_garcon ON ec_voyages (garcon, jour)'),
    // 02/01/2027 (Bruno) : module Entraîneur en ligne. Une structure active par joueur,
    // montant de suite débité une seule fois (clé de mouvement unique), charges mensuelles ensuite.
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_entraineurs (uid INTEGER PRIMARY KEY, config TEXT NOT NULL,
      boxes INTEGER NOT NULL, mensuel INTEGER NOT NULL, suite INTEGER NOT NULL, gain REAL NOT NULL DEFAULT 0,
      cree TEXT NOT NULL, depuis TEXT NOT NULL)`),
    // le lancement des soins = premier passage après la publication : aucune course d'avant n'est touchée
    db.prepare("INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES ('soins_lancement', ?)").bind(jourParis(0)),
  ]);
  _pret = true;
}

// ===== Fers à cheval, grades, trésorerie de concours (21/12/2026, Bruno) =====
export const CADEAU_CONCOURS = 2500;
// 31/12/2026 (Bruno) : à partir du 01/01/2027 à 00 h 01 (Paris), le seuil commun
// des permis d'entraîner et d'élever et du versement des primes d'éleveur passe à 150 000 fers.
// Avant cette heure, rien ne change et rien n'est annoncé aux membres.
export function seuilPermis() {
  return Date.now() >= Date.parse('2027-01-01T00:01:00+01:00') ? 150000 : 1000000;
}
export const GRADES = [
  { cle: 'bronze', nom: 'Fer de bronze', min: 0, couleur: '#A0612A' },
  { cle: 'argent', nom: "Fer d'argent", min: 50000, couleur: '#6E7B87' },
  { cle: 'or', nom: "Fer d'or", min: 200000, couleur: '#B8860B' },
  { cle: 'platine', nom: 'Sabot de platine', min: 1000000, couleur: '#2E86AB' },
  { cle: 'diamant', nom: 'Sabot de diamant', min: 3000000, couleur: '#7B3FC4' },
];
export function gradeDe(fortune) { let g = GRADES[0]; for (const x of GRADES) if ((+fortune || 0) >= x.min) g = x; return g; }
// Mouvement de la trésorerie de concours (le cle UNIQUE empêche de payer deux fois)
export function cmouv(db, uid, jour, type, montant, libelle, cle) {
  return [
    db.prepare('INSERT OR IGNORE INTO ec_cmouv (uid, jour, type, montant, libelle, cle) VALUES (?, ?, ?, ?, ?, ?)').bind(uid, jour, type, Math.round(montant), libelle, cle),
    db.prepare('UPDATE ec_joueurs SET tresor_c = tresor_c + ? WHERE uid = ? AND changes() > 0').bind(Math.round(montant), uid),
  ];
}
// Mise d'un concours : prise sur la trésorerie de concours tant qu'il en reste, le reste sur le compte principal.
// Renvoie { erreur } ou { ops, c, t } (c = part concours, t = part compte principal) — les ops sont à exécuter par l'appelant.
export async function opsMise(db, uid, mise, jour, libelle, cle) {
  const j = await db.prepare('SELECT tresor, tresor_c, bloque FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie pour jouer les concours.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  mise = Math.round(mise);
  const c = Math.min(Math.max(0, j.tresor_c || 0), mise), t = mise - c;
  if (t > Math.max(0, j.tresor || 0)) return { erreur: `Pas assez de fers : la mise est de ${fmt(mise)} fers, il vous reste ${fmt(Math.max(0, j.tresor_c || 0))} fers de concours et ${fmt(Math.max(0, j.tresor || 0))} fers sur votre compte.` };
  const ops = [];
  if (c > 0) ops.push(...cmouv(db, uid, jour, 'mise', -c, libelle, cle + '-c'));
  if (t > 0) ops.push(...mouv(db, uid, jour, 'mise', -t, libelle + ' (trésorerie de concours vide)', null, cle + '-t'));
  return { ops, c, t };
}
export function opsRembourse(db, uid, jour, c, t, libelle, cle) {
  const ops = [];
  if (c > 0) ops.push(...cmouv(db, uid, jour, 'rembourse', c, libelle, cle + '-c'));
  if (t > 0) ops.push(...mouv(db, uid, jour, 'rembourse', t, libelle, null, cle + '-t'));
  return ops;
}
// 21/12/2026 (Bruno) : le joueur peut virer ses gains de concours vers son compte principal, sauf les 2 500 fers offerts au départ
export async function virerConcours(db, uid, montant) {
  const j = await db.prepare('SELECT tresor_c, bloque FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  const dispo = Math.max(0, (j.tresor_c || 0) - CADEAU_CONCOURS), m = Math.floor(+montant || 0);
  if (!(m > 0)) return { erreur: 'Indiquez le nombre de fers à virer.' };
  if (m > dispo) return { erreur: dispo ? `Vous pouvez virer au plus ${fmt(dispo)} fers : les ${fmt(CADEAU_CONCOURS)} fers offerts au départ restent dans la trésorerie de concours.` : `Rien à virer : les ${fmt(CADEAU_CONCOURS)} fers offerts au départ restent dans la trésorerie de concours. Seuls les gains au-delà peuvent être virés.` };
  const jour = jourParis(0), k = Date.now();
  const r = await db.prepare('UPDATE ec_joueurs SET tresor_c = tresor_c - ? WHERE uid = ? AND tresor_c - ? >= ?').bind(m, uid, m, CADEAU_CONCOURS).run();
  if (!r.meta || !r.meta.changes) return { erreur: 'Solde insuffisant, réessayez.' };
  await db.batch([
    db.prepare('INSERT INTO ec_cmouv (uid, jour, type, montant, libelle, cle) VALUES (?, ?, ?, ?, ?, ?)').bind(uid, jour, 'virement', -m, 'Virement vers mon compte principal', `vir-c-${uid}-${k}`),
    ...mouv(db, uid, jour, 'virement', m, 'Virement depuis ma trésorerie de concours', null, `vir-t-${uid}-${k}`),
  ]);
  return { ok: true, montant: m };
}
// Les anciens libellés gardés en base disent « € » : on affiche « fers »
export const enFers = (s) => String(s == null ? '' : s).replace(/(\d)\s?€/g, '$1 fers').replace(/€\s?(\d)/g, '$1').replace(/ euros?\b/g, ' fers');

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
// 20/12/2026 (Bruno : « ce sont ses origines qui fixent son prix ») : un jeune vaut d'abord par ses origines — le père
// (gains moyens de ses produits, ses cracks), la mère (ce qu'ont gagné ses autres produits), le père de la mère.
// Plus il court, plus ses propres résultats prennent le relais (à 8 courses, seules les courses comptent).
// o = origines(db, fam, f) ; sans o, prix sur les seules courses.
export const MOY_PERE = { Trot: 74000, Galop: 38000 };
export function prixOrigines(o, fam) {
  const M = MOY_PERE[fam] || MOY_PERE.Trot, P = (o && o.pere) || {}, F = (o && o.freres) || {}, Q = (o && o.pm) || {};
  const n = +P.n || 0, moy = n ? (n * (+P.moy || 0) + 5 * M) / (n + 5) : M * 0.7;
  let p = 8000 + moy * 0.35 + 10000 * Math.min(5, +P.cracks || 0);
  p += Math.min(150000, 0.15 * (+F.best || 0) + 0.05 * Math.max(0, (+F.tot || 0) - (+F.best || 0)));
  if ((+Q.n || 0) >= 10) p += 0.05 * (+Q.moy || 0);
  return p;
}
export function prixCheval(f, o = null) {
  const age = +f.age || 5, gains = +f.gains || 0, an = +f.gains_an || 0, courses = +f.courses || 0;
  let p = 6000 + gains * 0.10 + an * 0.45
    // 20/12/2026 (Bruno : « il faut que ce soit réaliste ») : les cracks valent bien plus que les autres. Majoration au-delà
    // de 100 000 € gagnés dans l'année et de 500 000 € de gains en carrière (2 à 3 ans de gains pour rembourser un crack).
    + Math.max(0, an - 100000) * 1.5 + Math.max(0, gains - 500000) * 0.2;
  if (age >= 8) p *= 0.6; else if (age >= 6) p *= 0.85;
  if (o && age <= 4 && courses < 8) {
    const w = 1 - courses / 8, orig = prixOrigines(o, f.fam) + gains * 0.5;
    p = Math.max(p, w * orig + (1 - w) * p);
  }
  return Math.max(5000, Math.min(3000000, Math.round(p / 500) * 500));
}
// Origines d'un cheval d'après les chevaux connus du site
export async function origines(db, fam, f) {
  // 26/12/2026 : les trois requêtes en parallèle (page Éleveur trop lente)
  const [pere, freres, pm] = await Promise.all([
    f.pere ? db.prepare("SELECT COUNT(*) n, AVG(gains) moy, SUM(gains >= 500000) cracks FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ? AND nom <> ?").bind(fam, f.pere, f.nom || '').first() : null,
    f.mere ? db.prepare("SELECT COUNT(*) n, MAX(gains) best, SUM(gains) tot FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND mere = ? AND nom <> ?").bind(fam, f.mere, f.nom || '').first() : null,
    f.pmere ? db.prepare("SELECT COUNT(*) n, AVG(gains) moy FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pmere = ?").bind(fam, f.pmere).first() : null,
  ]);
  const o = {}; if (pere) o.pere = pere; if (freres) o.freres = freres; if (pm) o.pm = pm;
  return o;
}
const jeune = (f) => (+f.age || 9) <= 4 && (+f.courses || 0) < 8;
export async function prixDe(db, f) { return prixCheval(f, jeune(f) ? await origines(db, f.fam, f) : null); }

// 20/12/2026 (Bruno : « les poulains qui viennent de se qualifier sont mis en vente tout de suite ») : qualifiés au trot
// (LeTrot) qui n'ont pas encore couru. 25/12/2026 (Bruno) : quasiment depuis le début de l'année, pas seulement
// 90 jours — les résultats anciens sont rattrapés progressivement. Fiche « comme ch_fiches », sans course ni gain.
export async function qualifiesRecents(db) {
  return cache(db, 'ec:qualifies:v4', 600, async () => {
    let cal = [];
    try { cal = await calendrier(db); } catch (e) {}
    const debutAnnee = jourParis(0).slice(0, 4) + '-01-01';
    const depuis = debutAnnee < jourParis(-90) ? debutAnnee : jourParis(-90);
    const S = cal.filter((x) => x.termine && !x.annule && x.jour >= depuis);
    const G = await resultatsGardes(db);
    try { await rattraper(db, S, G, 36); } catch (e) {}
    // Leurs fiches Coulisses des Courses sont mises en ligne automatiquement (25/12/2026) ; borné comme le rattrapage.
    try { await publierFiches(db, S, G, 24); } catch (e) {}
    const par = {};
    for (const x of S) for (const c of ((G[x.id] && G[x.id].chevaux) || [])) {
      const nom = String(c.nom || '').toUpperCase().trim();
      if (!nom || par[nom]) continue;
      par[nom] = { pays: 'FR', fam: 'Trot', nom, sexe: ({ M: 'Mâle', F: 'Femelle', H: 'Hongre' })[c.sexe] || c.sexe || '', age: +c.age || 2, pere: String(c.pere || '').toUpperCase(), mere: String(c.mere || '').toUpperCase(),
        pmere: String(c.pm || '').toUpperCase(), entr: c.entr || '', courses: 0, victoires: 0, gains: 0, gains_an: 0, musique: '', qjour: x.jour, qhippo: x.hippo, qred: c.red };
    }
    const noms = Object.keys(par), deja = new Set();
    for (let i = 0; i < noms.length; i += 80) {
      const L = noms.slice(i, i + 80), ph = L.map(() => '?').join(',');
      // 25/12/2026 : la fiche Coulisses des Courses du qualifié est créée automatiquement — elle ne doit pas le retirer
      // des droits d'éleveur. On n'exclut que s'il a déjà couru (partant placé, ou carrière commencée),
      // ou si sa fiche vient des courses sans qualification connue (ancien comportement).
      const R = (await db.prepare(`SELECT nom, courses, qjour FROM ch_fiches WHERE pays = 'FR' AND fam = 'Trot' AND nom IN (${ph})`).bind(...L).all()).results || [];
      R.forEach((x) => { if (!x.qjour || (+x.courses || 0) > 0) deja.add(x.nom); });
      try {
        const A = (await db.prepare(`SELECT DISTINCT cheval AS nom FROM an_partants WHERE cheval IN (${ph})`).bind(...L).all()).results || [];
        A.forEach((x) => deja.add(x.nom));
      } catch (e) { /* partants pas encore là */ }
    }
    return noms.filter((n) => !deja.has(n)).map((n) => par[n]).sort((a, b) => (a.qjour < b.qjour ? 1 : -1));
  });
}
// 20/12/2026 (Bruno : « que ce soit vraiment professionnel jusqu'au bout ») : la fiche Coulisses des Courses de l'entraîneur du cheval.
// D'abord l'entraîneur de sa dernière course, sinon celui qui porte ce nom dans l'annuaire.
export async function idEntraineur(db, cheval, nom) {
  try {
    const r = await db.prepare("SELECT entr FROM an_partants WHERE cheval = ? AND entr IS NOT NULL AND entr <> '' ORDER BY jour DESC LIMIT 1").bind(cheval).first();
    if (r && r.entr) return r.entr;
  } catch (e) {}
  try {
    if (nom) { const p = await db.prepare("SELECT id FROM an_pros WHERE type = 'entraineur' AND nom = ? COLLATE NOCASE ORDER BY partants DESC LIMIT 1").bind(nom).first(); if (p) return p.id; }
  } catch (e) {}
  return null;
}
// 20/12/2026 (Bruno) : deux classements bien distincts — la trésorerie, et le patrimoine (trésorerie + valeur du jour
// des chevaux et des parts + parts d'écuries de groupe au prix payé), pour ne pas pénaliser celui qui investit.
// Calcul assez lourd (valeur du jour de chaque cheval) : gardé 15 minutes.
export async function classements(db) {
  return cache(db, 'ec:classements:v2', 900, async () => {
    const J = (await db.prepare('SELECT uid, nom, casaque, tresor, tresor_c FROM ec_joueurs WHERE bloque = 0').all()).results || [];
    const P = (await db.prepare("SELECT p.uid, p.nb, c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE c.etat = 'actif'").all()).results || [];
    const V = new Map();
    for (const x of P) { if (!V.has(x.id)) V.set(x.id, await valeurDuJour(db, x)); }
    let G = []; try { G = (await db.prepare('SELECT uid, SUM(paye) v FROM ec_gparts GROUP BY uid').all()).results || []; } catch (e) {}
    const out = J.map((j) => {
      const mes = P.filter((x) => x.uid === j.uid);
      const chevaux = mes.reduce((t, x) => t + Math.round((V.get(x.id) || 0) * x.nb / PARTS), 0);
      const g = ((G.find((x) => x.uid === j.uid) || {}).v) || 0;
      const pat = j.tresor + (j.tresor_c || 0) + chevaux + g;
      return { uid: j.uid, nom: j.nom, casaque: j.casaque ? JSON.parse(j.casaque) : null, tresor: j.tresor, tresor_c: j.tresor_c || 0, chevaux: mes.length, valeur: chevaux + g, patrimoine: pat, grade: gradeDe(pat).cle };
    });
    // 21/12/2026 : le grade de chaque joueur (couleur de son nom d'écurie et de son pseudo dans Racing Life)
    const pseudos = (await db.prepare('SELECT u.id, u.pseudo FROM users u JOIN ec_joueurs e ON e.uid = u.id').all()).results || [];
    const grades = {}, fortunes = {};
    out.forEach((x) => { grades[x.nom] = x.grade; fortunes[x.uid] = x.patrimoine; const p = pseudos.find((y) => y.id === x.uid); if (p && p.pseudo) grades[p.pseudo] = x.grade; });
    const sansUid = (L) => L.map((x) => { const y = { ...x }; delete y.uid; return y; });
    return {
      grades, fortunes,
      patrimoine: sansUid(out.slice().sort((a, b) => b.patrimoine - a.patrimoine || a.nom.localeCompare(b.nom)).slice(0, 50)),
      tresorerie: sansUid(out.slice().sort((a, b) => b.tresor - a.tresor || a.nom.localeCompare(b.nom)).slice(0, 50)),
    };
  });
}
export async function qualifieDe(db, nom) {
  try { return (await qualifiesRecents(db)).find((x) => x.nom === nom) || null; } catch (e) { return null; }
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
    // 20/12/2026 (Bruno) : au galop, la plupart des courses paient 5 places, certaines (grands handicaps…) en paient 7.
    // Le PMU ne publie que les 5 premiers montants : ce qui reste de l'allocation totale revient, à parts égales, au 6e et au 7e.
    if (fam === 'Galop' && (p === 6 || p === 7)) {
      const tot = +k.montantTotalOffert || 0, cinq = ['1er', '2eme', '3eme', '4eme', '5eme'].reduce((s2, x) => s2 + (+k['montantOffert' + x] || 0), 0);
      const reste = tot - cinq;
      return reste > tot * 0.005 ? Math.round(reste / 2) : 0;
    }
    return 0;
  } catch (e) { return null; }
}

// 18/12/2026 (Bruno : « Naprius vient de gagner il y a 2 ou 3 jours ») : la fiche du PMU donne les gains d'AVANT la dernière
// course lue. On ajoute les allocations des courses courues depuis (comme la fiche du cheval sur le site).
export async function ficheAJour(db, f) {
  const g = { ...f };
  // âge : un an de plus chaque 1er janvier depuis la dernière lecture de la fiche
  if (g.age && g.jour) g.age = +g.age + Math.max(0, +jourParis(0).slice(0, 4) - +String(g.jour).slice(0, 4));
  const rows = (await db.prepare('SELECT jour, reunion, course, disc, place FROM an_partants WHERE cheval = ? AND jour >= ? AND place IS NOT NULL')
    .bind(f.nom, f.jour || '').all()).results || [];
  const an = jourParis(0).slice(0, 4);
  // 01/01/2027 (Bruno) : les gains de l'année repartent à zéro, les gains de carrière sont gardés.
  if (String(g.jour || '').slice(0, 4) < an) g.gains_an = 0;
  for (const x of rows) {
    if (famille(x.disc) !== f.fam) continue;
    const a = await allocation(db, x, f.fam);
    g.courses = (+g.courses || 0) + 1;
    if (+x.place === 1) g.victoires = (+g.victoires || 0) + 1;
    else if (f.fam === 'Trot' && x.place >= 2 && x.place <= 7) g.places = (+g.places || 0) + 1;
    if (a) { g.gains = (+g.gains || 0) + a; if (x.jour.slice(0, 4) === an) g.gains_an = (+g.gains_an || 0) + a; }
  }
  return g;
}
const fmt = (n) => Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
// Nom de cheval lisible : « NAPRIUS DU BOIS » → « Naprius du Bois »
const capN = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Du|De|Des|La|Le|Les|D')\b(?=\s|[A-ZÀ-Ý])/g, (m) => m.toLowerCase());
// Le fil des écuries : une ligne par événement ; jamais bloquant (une erreur d'écriture n'empêche pas l'action)
export function filOp(db, type, texte, { detail = null, cheval = null, fam = null, cle = null } = {}) {
  return db.prepare("INSERT OR IGNORE INTO ec_fil (quand, type, texte, detail, cheval, fam, cle) VALUES (datetime('now'), ?, ?, ?, ?, ?, ?)").bind(type, texte, detail, cheval, fam, cle);
}
export async function fil(db, type, texte, o) { try { await filOp(db, type, texte, o).run(); } catch (e) { /* le fil n'est jamais bloquant */ } }
export async function filLire(db, n = 80, avant = 0) {
  try {
    const q = avant ? 'SELECT * FROM ec_fil WHERE id < ? ORDER BY id DESC LIMIT ?' : 'SELECT * FROM ec_fil ORDER BY id DESC LIMIT ?';
    return ((await (avant ? db.prepare(q).bind(avant, n) : db.prepare(q).bind(n)).all()).results || [])
      .map((x) => ({ id: x.id, quand: x.quand, type: x.type, texte: enFers(x.texte), detail: x.detail, cheval: x.cheval, fam: x.fam }));
  } catch (e) { return []; }
}
const nomEcurie = async (db, uid) => ((await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(uid).first()) || {}).nom || 'Une écurie';

// Écriture d'un mouvement (le cle UNIQUE empêche de payer ou créditer deux fois la même chose)
export function mouv(db, uid, jour, type, montant, libelle, cheval = null, cle = null) {
  return [
    db.prepare('INSERT OR IGNORE INTO ec_mouv (uid, jour, type, montant, libelle, cheval, cle) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(uid, jour, type, Math.round(montant), libelle, cheval, cle),
    db.prepare('UPDATE ec_joueurs SET tresor = tresor + ? WHERE uid = ? AND changes() > 0').bind(Math.round(montant), uid),
  ];
}

// ===== Soins quotidiens, qualité et bien-être (25/12/2026, Bruno — phases 1 et 2) =====
// Deux tournées simples par jour, jamais une corvée : matin 6h–12h, soir 16h–23h (heure de Paris).
// Tournée dans sa tranche = plein crédit (1) ; faite hors tranche mais dans la journée = crédit partiel (0,5) ;
// non faite = 0. Nettoyage complet du box une fois par semaine (fenêtre glissante de 7 jours).
// Qualité sur les 7 jours précédant la course (jour de course exclu, fenêtre close) : 15 points possibles
// (14 tournées + 1 nettoyage). BON ≥ 80 % (12 points), MAUVAIS < 40 % (moins de 6 points), MOYEN entre les deux.
// Coefficients sur les allocations virtuelles : BON +30 %, MOYEN +10 %, MAUVAIS −30 % ; neutre (0 %) avant le
// lancement, avant la première connexion du responsable (alerte), pendant les 7 premiers jours du cheval chez
// le joueur et pour la course de reprise après le pré. Grâce de 14 jours après l'alerte : plancher MOYEN.
// Carrière 70/30 : l'entraîneur assure les soins, qualité BON d'office. Au pré : une tournée par jour suffit.
export const SOINS = {
  graceJours: 14, fenetre: 7, bon: 0.8, mauvais: 0.4,
  coef: { BON: 0.30, MOYEN: 0.10, MAUVAIS: -0.30 },
  taches: {
    matin: [['box', 'Box et rempaillage'], ['foin_m', 'Foin'], ['ration_m', 'Ration'], ['brossage', 'Brossage'], ['pieds', 'Pieds et zones sensibles']],
    soir: [['foin_s', 'Foin'], ['ration_s', 'Ration'], ['attention', 'Attention et bien-être']],
  },
};
export const TACHES_SOINS = {};
for (const [tournee, L] of Object.entries(SOINS.taches)) for (const [cle, nom] of L) TACHES_SOINS[cle] = { nom, tournee };
TACHES_SOINS.nettoyage = { nom: 'Nettoyage complet du box (hebdomadaire)', tournee: 'semaine' };
TACHES_SOINS.carotte = { nom: 'Carotte', tournee: 'carotte' };
// Tarifs officiels du palefrenier au lancement (phase 3) : faciles à ajuster ici, affichés partout.
export const PALEFRENIER = { tournee: 15, nettoyage: 20, maxChevaux: 12 };
const heureParis = () => +new Date().toLocaleString('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }).slice(0, 2) % 24;
const creditSoin = (tournee, h = heureParis()) =>
  tournee === 'matin' ? (h >= 6 && h < 12 ? 1 : 0.5)
  : tournee === 'soir' ? (h >= 16 && h < 23 ? 1 : 0.5)
  : (h >= 6 && h < 23 ? 1 : 0.5); // nettoyage et carotte : dans la journée éveillée
const diffJours = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
export async function lancementSoins(db) { return meta(db, 'soins_lancement', jourParis(0)); }
// Responsable des soins d'un cheval : le fondateur pour un cheval d'écurie de groupe, sinon le plus gros
// détenteur de parts (le propriétaire entier le plus souvent). Les autres voient l'état, sans pouvoir cocher.
export async function responsableSoins(db, c, parts = null) {
  if (c.groupe) { const g = await db.prepare('SELECT uid FROM ec_groupes WHERE id = ?').bind(c.groupe).first(); if (g) return g.uid; }
  const P = parts || (await db.prepare('SELECT uid, nb FROM ec_parts WHERE cheval = ?').bind(c.id).all()).results || [];
  return P.slice().sort((a, b) => b.nb - a.nb || a.uid - b.uid)[0]?.uid || null;
}
export async function contratSoinsActif(db, cheval) {
  try {
    return await db.prepare(`SELECT k.*, j.nom palefrenierNom, p.nom proprietaireNom
      FROM ec_contrats_soins k JOIN ec_joueurs j ON j.uid = k.palefrenier
      JOIN ec_joueurs p ON p.uid = k.proprietaire
      WHERE k.cheval = ? AND k.fin IS NULL`).bind(cheval).first();
  } catch (e) { return null; }
}
const couvertureContrat = (k, tournee) => !!k && (tournee === 'matin' ? !!k.matin : tournee === 'soir' ? !!k.soir : tournee === 'semaine' ? !!k.nettoyage : false);
// Points de soins d'un cheval sur [debut, fin] inclus : tournées (moyenne des tâches de la tournée) + nettoyage.
// auPre : une seule tournée attendue par jour (la meilleure des deux) et pas de nettoyage exigé.
async function pointsSoins(db, cheval, debut, fin, { auPre = false, nettoyage = true, exclure = null } = {}) {
  const rows = (await db.prepare("SELECT jour, tache, credit FROM ec_soins WHERE cheval = ? AND jour >= ? AND jour <= ? AND tache <> 'carotte'")
    .bind(cheval, debut, fin).all()).results || [];
  const par = {};
  for (const r of rows) { const t = TACHES_SOINS[r.tache]; if (!t) continue; (par[r.jour] = par[r.jour] || {})[r.tache] = r.credit; }
  const jours = diffJours(debut, fin) + 1;
  let pts = 0, joursSoignes = 0, max = 0;
  for (let i = 0; i < jours; i++) {
    const j = jPlus(debut, i), d = par[j] || {};
    const tournee = (nom) => { const L = SOINS.taches[nom]; const f = L.filter(([cle]) => d[cle] != null); return f.length ? f.reduce((s, [cle]) => s + d[cle], 0) / L.length : 0; };
    // tournée déléguée manquée par le palefrenier : neutralisée, ni point ni pénalité pour le cheval
    const vals = ['matin', 'soir'].filter((n) => !(exclure && exclure.has(j + '|' + n))).map(tournee);
    const p = auPre ? Math.max(0, ...vals) : vals.reduce((a, b) => a + b, 0);
    max += auPre ? (vals.length ? 1 : 0) : vals.length;
    pts += p; if (p > 0) joursSoignes++;
  }
  let nettoye = false;
  if (nettoyage && !auPre) {
    nettoye = rows.some((r) => r.tache === 'nettoyage');
    if (nettoye) { pts += 1; max += 1; }
    else if (!(exclure && exclure.has('nettoyage'))) max += 1;
  }
  return { pts: Math.round(pts * 100) / 100, max, score: max ? pts / max : 0, joursSoignes, nettoye };
}
// 27/12/2026 (Bruno, question d'un joueur) : palefrenier absent deux jours. Tournées couvertes par un
// contrat et non terminées (par personne) : listées pour le propriétaire, jamais payées (règlement
// seulement à tournée terminée) et neutralisées dans qualité/bien-être — le cheval n'est pas pénalisé
// pour l'absence de son palefrenier, sans pour autant gagner de points. Jour de résiliation exclu :
// le propriétaire a repris la main. Aujourd'hui, seule une tranche déjà passée compte comme manquée.
async function manquesDelegues(db, cheval, debut, fin) {
  const vide = { liste: [], exclure: new Set(), nettoyageDelegue: false };
  let contrats = [];
  try {
    contrats = (await db.prepare(`SELECT k.*, j.nom palefrenierNom FROM ec_contrats_soins k
      JOIN ec_joueurs j ON j.uid = k.palefrenier
      WHERE k.cheval = ? AND k.debut <= ? AND (k.fin IS NULL OR k.fin > ?) ORDER BY k.debut`)
      .bind(cheval, fin, debut).all()).results || [];
  } catch (e) { return vide; }
  if (!contrats.length) return vide;
  const rows = (await db.prepare("SELECT jour, tache FROM ec_soins WHERE cheval = ? AND jour >= ? AND jour <= ? AND tache <> 'carotte'")
    .bind(cheval, debut, fin).all()).results || [];
  const faites = new Set(rows.map((r) => r.jour + '|' + r.tache));
  const auj = jourParis(0), h = heureParis(), liste = [], exclure = new Set();
  let nettoyageDelegue = false;
  for (let i = 0, jours = diffJours(debut, fin) + 1; i < jours; i++) {
    const jour = jPlus(debut, i);
    const actifs = contrats.filter((k) => k.debut <= jour && (!k.fin || jour < k.fin));
    if (actifs.some((k) => k.nettoyage)) nettoyageDelegue = true;
    for (const nom of ['matin', 'soir']) {
      const k = actifs.find((x) => x[nom]);
      if (!k) continue;
      if (jour === auj && (nom === 'matin' ? h < 12 : h < 23)) continue; // tranche pas encore passée
      const L = SOINS.taches[nom], nb = L.filter(([cle]) => faites.has(jour + '|' + cle)).length;
      if (nb < L.length) {
        liste.push({ jour, tournee: nom, nb, total: L.length, palefrenierNom: k.palefrenierNom });
        exclure.add(jour + '|' + nom);
      }
    }
  }
  if (nettoyageDelegue && !rows.some((r) => r.tache === 'nettoyage')) exclure.add('nettoyage');
  return { liste, exclure, nettoyageDelegue };
}
// Qualité applicable à une course courue le jour « jourCourse » : { qualite: 'BON'|'MOYEN'|'MAUVAIS'|null, coef, raison, score }
// null = neutre, aucun coefficient. Jamais de rétroactivité.
export async function qualiteSoins(db, c, jourCourse, parts = null) {
  const neutre = (raison) => ({ qualite: null, coef: 0, raison, score: null });
  const lancement = await lancementSoins(db);
  if (jourCourse < lancement) return neutre('avant le lancement des soins');
  if (diffJours(c.achete, jourCourse) < 7) return neutre('première semaine du cheval chez son propriétaire');
  if (c.carriere) return { qualite: 'BON', coef: SOINS.coef.BON, raison: 'soins assurés par l\'entraîneur (carrière 70/30)', score: 1 };
  const resp = await responsableSoins(db, c, parts);
  const j = resp ? await db.prepare('SELECT soins_vu FROM ec_joueurs WHERE uid = ?').bind(resp).first() : null;
  if (!j || !j.soins_vu || jourCourse < j.soins_vu) return neutre('responsable pas encore averti');
  // course de reprise après le pré (60 jours sans courir) : neutre, la fenêtre repart de la reprise
  const prec = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ? AND jour < ?').bind(c.nom, jourCourse).first();
  const ref = prec && prec.j && prec.j > c.achete ? prec.j : c.achete;
  if (diffJours(ref, jourCourse) >= PRE_JOURS) return neutre('course de reprise après le pré');
  const debut = jPlus(jourCourse, -SOINS.fenetre), fin = jPlus(jourCourse, -1);
  const manques = await manquesDelegues(db, c.id, debut, fin);
  const p = await pointsSoins(db, c.id, debut, fin, { exclure: manques.exclure });
  if (!p.max) return neutre('soins délégués manqués par le palefrenier : cheval non pénalisé');
  let q = p.score >= SOINS.bon ? 'BON' : p.score < SOINS.mauvais ? 'MAUVAIS' : 'MOYEN';
  let raison = `soins ${q} sur les 7 jours avant la course (${Math.round(p.score * 100)} %)` +
    (manques.liste.length ? ` · ${manques.liste.length} tournée(s) déléguée(s) manquée(s) neutralisée(s), cheval non pénalisé` : '');
  if (q === 'MAUVAIS' && diffJours(j.soins_vu, jourCourse) < SOINS.graceJours) { q = 'MOYEN'; raison = 'période de grâce après l\'alerte : plancher MOYEN'; }
  return { qualite: q, coef: SOINS.coef[q], raison, score: p.score, pts: p.pts, max: p.max };
}
const coefTxt = (q) => q && q.qualite ? ` · Soins ${q.qualite} : ${q.coef > 0 ? '+' : ''}${Math.round(q.coef * 100)} %` : '';
// État des soins d'un cheval pour l'écran du joueur (aujourd'hui, qualité de la semaine, bien-être 14 jours)
export async function etatSoins(db, c, uid, parts = null) {
  const auj = jourParis(0);
  const resp = await responsableSoins(db, c, parts);
  const rows = (await db.prepare(`SELECT s.jour, s.tache, s.credit, s.auteur, s.heure, s.contrat, j.nom auteurNom
    FROM ec_soins s LEFT JOIN ec_joueurs j ON j.uid = s.auteur WHERE s.cheval = ? AND s.jour >= ? ORDER BY s.jour DESC, s.heure DESC`)
    .bind(c.id, jPlus(auj, -14)).all()).results || [];
  const contrat = await contratSoinsActif(db, c.id);
  const respNom = resp ? ((await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(resp).first()) || {}).nom || null : null;
  const duJour = {}; rows.filter((r) => r.jour === auj).forEach((r) => { duJour[r.tache] = r; });
  const etatTournee = (nom) => {
    const L = SOINS.taches[nom], f = L.filter(([cle]) => duJour[cle]);
    const auteurs = [...new Set(f.map(([cle]) => duJour[cle].auteurNom).filter(Boolean))];
    return { fait: f.length === L.length, nb: f.length, total: L.length, auteurs,
      delegue: couvertureContrat(contrat, nom),
      taches: L.map(([cle, n]) => ({ cle, nom: n, fait: !!duJour[cle], credit: duJour[cle] ? duJour[cle].credit : null,
        auteur: duJour[cle] ? duJour[cle].auteurNom : null, heure: duJour[cle] ? duJour[cle].heure : null })) };
  };
  const derNet = rows.filter((r) => r.tache === 'nettoyage').map((r) => r.jour).sort().pop() || null;
  const q = await qualiteSoins(db, c, auj, parts); // qualité si le cheval courait aujourd'hui (fenêtre close hier)
  // bien-être : régularité des tournées sur 14 jours (ou depuis l'achat / l'alerte si plus récent)
  const j = resp ? await db.prepare('SELECT soins_vu FROM ec_joueurs WHERE uid = ?').bind(resp).first() : null;
  let debutBE = jPlus(auj, -13);
  if (c.achete > debutBE) debutBE = c.achete;
  if (j && j.soins_vu && j.soins_vu > debutBE) debutBE = j.soins_vu;
  const auPre = !c.carriere && auPreLe(c, c.derniere || null, auj);
  const manquesBE = c.carriere ? { exclure: new Set() } : await manquesDelegues(db, c.id, debutBE, auj);
  const be = c.carriere ? { score: 1 } : await pointsSoins(db, c.id, debutBE, auj, { auPre, nettoyage: false, exclure: manquesBE.exclure });
  // alerte propriétaire : tournées déléguées manquées des 3 derniers jours (tranche passée pour aujourd'hui)
  const manques = c.carriere ? [] : (await manquesDelegues(db, c.id, jPlus(auj, -2), auj)).liste;
  const journal = [];
  const vus = new Set();
  for (const r of rows) {
    const t = TACHES_SOINS[r.tache]; if (!t) continue;
    const cle = r.jour + '|' + t.tournee + '|' + r.auteur;
    if (vus.has(cle)) continue; vus.add(cle);
    journal.push({ jour: r.jour, tournee: t.tournee, auteur: r.auteurNom || 'Une écurie', heure: r.heure,
      delegue: !!r.contrat, moi: r.auteur === uid });
    if (journal.length >= 12) break;
  }
  return {
    responsable: resp === uid, responsableUid: resp, responsableNom: respNom,
    responsableType: c.carriere ? 'entraineur' : contrat ? 'palefrenier' : 'proprietaire',
    carriere: !!c.carriere, auPre,
    contrat: contrat ? { id: contrat.id, palefrenier: contrat.palefrenier, palefrenierNom: contrat.palefrenierNom,
      proprietaire: contrat.proprietaire, proprietaireNom: contrat.proprietaireNom, matin: !!contrat.matin,
      soir: !!contrat.soir, nettoyage: !!contrat.nettoyage, debut: contrat.debut, mien: contrat.palefrenier === uid } : null,
    matin: etatTournee('matin'), soir: etatTournee('soir'),
    nettoyage: { fait: !!derNet && diffJours(derNet, auj) < 7, dernier: derNet,
      auteur: (rows.find((r) => r.tache === 'nettoyage' && r.jour === derNet) || {}).auteurNom || null,
      delegue: couvertureContrat(contrat, 'semaine') },
    carotte: !!duJour.carotte,
    qualite: q.qualite, coef: q.coef, qualiteRaison: q.raison, scoreSemaine: q.score,
    bienEtre: Math.round((be.score || 0) * 100), journal,
    manques, joursManques: new Set(manques.map((m) => m.jour)).size,
  };
}
// Règlement d'une prestation déléguée terminée. Le paiement est unique par cheval/jour/tournée :
// tarif officiel complet si le palefrenier a fait toute la tournée, au prorata de ses tâches si le
// propriétaire en avait déjà fait une partie. Une tournée incomplète n'est pas payée.
async function reglerPrestationSoins(db, c, jour, tournee) {
  const taches = tournee === 'semaine' ? ['nettoyage'] : (SOINS.taches[tournee] || []).map(([cle]) => cle);
  if (!taches.length) return null;
  const rows = (await db.prepare(`SELECT s.tache, s.auteur, s.contrat, k.proprietaire, k.palefrenier,
      j.nom palefrenierNom, p.nom proprietaireNom
    FROM ec_soins s LEFT JOIN ec_contrats_soins k ON k.id = s.contrat
    LEFT JOIN ec_joueurs j ON j.uid = k.palefrenier LEFT JOIN ec_joueurs p ON p.uid = k.proprietaire
    WHERE s.cheval = ? AND s.jour = ? AND s.tache IN (${taches.map(() => '?').join(',')})`)
    .bind(c.id, jour, ...taches).all()).results || [];
  if (rows.length < taches.length) return null;
  const deleguees = rows.filter((r) => r.contrat && r.palefrenier && r.proprietaire && r.auteur === r.palefrenier);
  if (!deleguees.length) return null;
  const k = deleguees[0];
  if (k.proprietaire === k.palefrenier) return null;
  const tarif = tournee === 'semaine' ? PALEFRENIER.nettoyage : PALEFRENIER.tournee;
  const montant = Math.max(1, Math.round(tarif * deleguees.length / taches.length));
  const quoi = tournee === 'matin' ? 'tournée du matin' : tournee === 'soir' ? 'tournée du soir' : 'nettoyage du box';
  const cle = `pf-${c.id}-${jour}-${tournee}`;
  const deja = await db.prepare('SELECT 1 FROM ec_mouv WHERE cle = ?').bind(cle + '-gain').first();
  if (deja) return null;
  const prop = await db.prepare('SELECT tresor FROM ec_joueurs WHERE uid = ?').bind(k.proprietaire).first();
  await db.batch([
    ...mouv(db, k.proprietaire, jour, 'palefrenier', -montant,
      `Palefrenier ${k.palefrenierNom || ''} : ${quoi} · ${c.nom}`, c.id, cle + '-paie'),
    ...mouv(db, k.palefrenier, jour, 'palefrenier', montant,
      `Soins de ${c.nom} pour ${k.proprietaireNom || 'un propriétaire'} : ${quoi}`, c.id, cle + '-gain'),
  ]);
  return { cheval: c.nom, tournee, montant, proprietaire: k.proprietaire, palefrenier: k.palefrenier,
    decouvert: !!prop && prop.tresor - montant < 0 };
}

// Faire des soins : tournée entière, tâche seule, nettoyage, carotte — toute son écurie ou tous les
// chevaux dont on est le palefrenier, en un geste. Le responsable et le palefrenier sous contrat peuvent
// intervenir sur les tournées couvertes ; la clé primaire du journal verrouille chaque tâche déjà faite.
export async function faireSoins(db, uid, { cheval = null, tournee = null, tache = null, ecurie = false, charge = false } = {}) {
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  const auj = jourParis(0), h = heureParis(), quand = new Date().toISOString();
  let cibles;
  if (ecurie || charge) {
    if (charge) {
      cibles = (await db.prepare(`SELECT c.* FROM ec_contrats_soins k JOIN ec_chevaux c ON c.id = k.cheval
        WHERE k.palefrenier = ? AND k.fin IS NULL AND c.etat = 'actif' AND c.carriere = 0`).bind(uid).all()).results || [];
      if (!cibles.length) return { erreur: 'Aucun cheval ne vous est confié comme palefrenier.' };
    } else {
      const tous = (await db.prepare("SELECT c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif'").bind(uid).all()).results || [];
      // 01/01/2027 (Bruno) : « tout faire » couvre TOUS les chevaux de l'écurie, matin, soir et box,
      // y compris un cheval en parts dont le responsable des soins est un autre détenteur (Iron Man oublié).
      cibles = [...new Map(tous.map((c) => [c.id, c])).values()];
      if (!cibles.length) return { erreur: 'Aucun cheval dans votre écurie.' };
    }
  } else {
    const c = await db.prepare("SELECT * FROM ec_chevaux WHERE id = ? AND etat = 'actif'").bind(cheval).first();
    if (!c) return { erreur: 'Cheval introuvable.' };
    cibles = [c];
  }
  // 28/12/2026 (Bruno) : « tout » = tout ce qui est à faire maintenant pour toute l'écurie en un clic :
  // tournée du matin, carotte et nettoyage du box s'il est dû, plus la tournée du soir à partir de 16h
  // (on ne fait pas la tournée du soir le matin). Les soins déjà faits ne sont jamais refaits.
  const taches = tache ? [tache]
    : tournee === 'tout' ? [...SOINS.taches.matin.map(([cle]) => cle), ...(h >= 16 ? SOINS.taches.soir.map(([cle]) => cle) : []), 'nettoyage', 'carotte']
    : (SOINS.taches[tournee] || []).map(([cle]) => cle);
  if (!taches.length || taches.some((t) => !TACHES_SOINS[t])) return { erreur: 'Soin inconnu.' };
  const ops = [], touchees = [], dejaFaits = [];
  for (const c of cibles) {
    if (c.carriere && !taches.includes('carotte')) {
      if (!ecurie && !charge) return { erreur: 'En carrière 70/30, c\'est l\'entraîneur qui assure les soins : qualité BON d\'office.' };
      continue;
    }
    const resp = await responsableSoins(db, c);
    const contrat = await contratSoinsActif(db, c.id);
    const estResp = resp === uid;
    const estPalefrenier = !!contrat && contrat.palefrenier === uid;
    const associe = taches.every((t) => t === 'carotte') &&
      (!!(await db.prepare('SELECT 1 FROM ec_parts WHERE cheval = ? AND uid = ?').bind(c.id, uid).first()) ||
       !!(c.groupe && await db.prepare('SELECT 1 FROM ec_gparts WHERE groupe = ? AND uid = ?').bind(c.groupe, uid).first()));
    const autorise = (t) => c.carriere ? t === 'carotte' && (estResp || associe || estPalefrenier || ecurie)
      : estResp || associe || ecurie || (estPalefrenier &&
      (t === 'carotte' || couvertureContrat(contrat, TACHES_SOINS[t].tournee)));
    // En un clic « tout », on ne fait que les soins autorisés pour ce cheval (un palefrenier ne fait
    // que les tournées couvertes par son contrat) ; un soin demandé seul et non autorisé reste refusé.
    const tachesCheval = taches.filter(autorise);
    if (!tachesCheval.length) {
      if (ecurie || charge) continue;
      return { erreur: estPalefrenier
        ? 'Ce soin n\'est pas couvert par votre contrat de palefrenier pour ce cheval.'
        : 'Ce n\'est pas vous qui assurez les soins de ce cheval. Le responsable peut les déléguer à un palefrenier depuis l\'onglet Palefrenier.' };
    }
    const existantes = (await db.prepare(`SELECT s.tache, j.nom auteurNom FROM ec_soins s
      LEFT JOIN ec_joueurs j ON j.uid = s.auteur WHERE s.cheval = ? AND s.jour = ? AND s.tache IN (${tachesCheval.map(() => '?').join(',')})`)
      .bind(c.id, auj, ...tachesCheval).all()).results || [];
    const faites = new Map(existantes.map((r) => [r.tache, r.auteurNom]));
    if (tachesCheval.includes('nettoyage') && !faites.has('nettoyage')) {
      const recent = await db.prepare(`SELECT s.jour, j.nom auteurNom FROM ec_soins s
        LEFT JOIN ec_joueurs j ON j.uid = s.auteur
        WHERE s.cheval = ? AND s.tache = 'nettoyage' AND s.jour >= ? ORDER BY s.jour DESC LIMIT 1`)
        .bind(c.id, jPlus(auj, -6)).first();
      if (recent) faites.set('nettoyage', recent.auteurNom || 'Une écurie');
    }
    let nouvelles = 0;
    for (const t of tachesCheval) {
      if (faites.has(t)) {
        dejaFaits.push({ cheval: c.nom, tache: TACHES_SOINS[t].nom, auteur: faites.get(t) || 'Une écurie' });
        continue;
      }
      nouvelles++;
      ops.push(db.prepare('INSERT OR IGNORE INTO ec_soins (cheval, jour, tache, auteur, heure, credit, contrat) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(c.id, auj, t, uid, quand, creditSoin(TACHES_SOINS[t].tournee, h),
          estPalefrenier && t !== 'carotte' && couvertureContrat(contrat, TACHES_SOINS[t].tournee) ? contrat.id : null));
    }
    if (nouvelles || existantes.length) touchees.push(c);
  }
  if (!touchees.length) return { erreur: 'Aucun soin à faire sur cette sélection.' };
  if (ops.length) await db.batch(ops);
  // Paiement seulement quand la prestation déléguée est terminée ; jamais deux fois (clés uniques).
  const paiements = [];
  const tournees = [...new Set(taches.map((t) => TACHES_SOINS[t].tournee).filter((t) => t !== 'carotte'))];
  for (const c of touchees) for (const t of tournees) {
    const p = await reglerPrestationSoins(db, c, auj, t);
    if (p) paiements.push(p);
  }
  // l'alerte du responsable est réputée vue dès son premier soin ; un palefrenier ne déclenche pas la grâce du propriétaire
  if (!j.soins_vu && touchees.some((c) => c)) {
    const mien = [];
    for (const c of touchees) if ((await responsableSoins(db, c)) === uid) mien.push(c);
    if (mien.length) await db.prepare('UPDATE ec_joueurs SET soins_vu = ? WHERE uid = ? AND soins_vu IS NULL').bind(auj, uid).run();
  }
  return { ok: true, chevaux: touchees.length, paiements, dejaFaits };
}
export async function alerteSoinsVue(db, uid) {
  const j = await db.prepare('SELECT soins_vu FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (!j.soins_vu) await db.prepare('UPDATE ec_joueurs SET soins_vu = ? WHERE uid = ?').bind(jourParis(0), uid).run();
  return { ok: true };
}

// ===== Métier de palefrenier (25/12/2026, Bruno — phase 3) =====
// Tout joueur peut s'inscrire. Le responsable d'un cheval choisit un palefrenier et les tournées
// couvertes ; contrat résiliable à tout moment par les deux parties, effet immédiat sur la suite.
const texteCourt = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
export async function inscrirePalefrenier(db, uid, d = {}) {
  const j = await db.prepare('SELECT bloque FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie pour exercer le métier de palefrenier.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  const auj = jourParis(0);
  await db.prepare(`INSERT INTO ec_palefreniers (uid, presentation, disponibilite, actif, cree, maj)
    VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(uid) DO UPDATE SET presentation = excluded.presentation,
    disponibilite = excluded.disponibilite, actif = 1, maj = excluded.maj`)
    .bind(uid, texteCourt(d.presentation, 240), texteCourt(d.disponibilite, 120), auj, auj).run();
  return { ok: true };
}
export async function retirerPalefrenier(db, uid) {
  const auj = jourParis(0);
  await db.batch([
    db.prepare('UPDATE ec_palefreniers SET actif = 0, maj = ? WHERE uid = ?').bind(auj, uid),
    db.prepare('UPDATE ec_contrats_soins SET fin = ? WHERE palefrenier = ? AND fin IS NULL').bind(auj, uid),
  ]);
  return { ok: true };
}
export async function creerContratSoins(db, uid, d = {}) {
  const cheval = parseInt(d.cheval, 10) || 0, pf = parseInt(d.palefrenier, 10) || 0;
  const matin = d.matin ? 1 : 0, soir = d.soir ? 1 : 0, nettoyage = d.nettoyage ? 1 : 0;
  if (!matin && !soir && !nettoyage) return { erreur: 'Choisissez au moins une tournée à déléguer.' };
  if (pf === uid) return { erreur: 'Vous ne pouvez pas être votre propre palefrenier rémunéré.' };
  const c = await db.prepare("SELECT * FROM ec_chevaux WHERE id = ? AND etat = 'actif'").bind(cheval).first();
  if (!c) return { erreur: 'Cheval introuvable.' };
  if (c.carriere) return { erreur: 'En carrière 70/30, l\'entraîneur assure déjà les soins : pas de palefrenier à payer.' };
  if ((await responsableSoins(db, c)) !== uid) return { erreur: 'Seul le responsable des soins de ce cheval peut les déléguer.' };
  const profil = await db.prepare(`SELECT p.*, j.bloque FROM ec_palefreniers p JOIN ec_joueurs j ON j.uid = p.uid
    WHERE p.uid = ? AND p.actif = 1`).bind(pf).first();
  if (!profil || profil.bloque) return { erreur: 'Ce palefrenier n\'est plus disponible.' };
  if (await contratSoinsActif(db, cheval)) return { erreur: 'Ce cheval a déjà un palefrenier. Résiliez d\'abord le contrat actuel.' };
  const enCharge = ((await db.prepare(`SELECT COUNT(DISTINCT k.cheval) n FROM ec_contrats_soins k
    JOIN ec_chevaux c ON c.id = k.cheval WHERE k.palefrenier = ? AND k.fin IS NULL AND c.etat = 'actif' AND c.carriere = 0`)
    .bind(pf).first()) || {}).n || 0;
  if (enCharge >= PALEFRENIER.maxChevaux) return { erreur: `Ce palefrenier suit déjà ${PALEFRENIER.maxChevaux} chevaux : c'est le maximum pour garder la qualité.` };
  const auj = jourParis(0);
  let r;
  try {
    r = await db.prepare(`INSERT INTO ec_contrats_soins
      (cheval, proprietaire, palefrenier, matin, soir, nettoyage, debut, cree) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(cheval, uid, pf, matin, soir, nettoyage, auj, auj).run();
  } catch (e) { return { erreur: "Ce cheval vient d'être confié à un palefrenier." }; }
  return { ok: true, id: r.meta && r.meta.last_row_id };
}
export async function terminerContratSoins(db, uid, id) {
  const k = await db.prepare('SELECT * FROM ec_contrats_soins WHERE id = ? AND fin IS NULL').bind(parseInt(id, 10) || 0).first();
  if (!k) return { erreur: 'Contrat introuvable ou déjà terminé.' };
  const c = await db.prepare('SELECT * FROM ec_chevaux WHERE id = ?').bind(k.cheval).first();
  if (k.proprietaire !== uid && k.palefrenier !== uid && (!c || (await responsableSoins(db, c)) !== uid))
    return { erreur: 'Ce contrat ne vous concerne pas.' };
  await db.prepare('UPDATE ec_contrats_soins SET fin = ? WHERE id = ? AND fin IS NULL').bind(jourParis(0), k.id).run();
  return { ok: true };
}
// Changer de palefrenier en un geste (27/12/2026) : ancien contrat terminé, nouveau commencé le même
// jour avec la même couverture. Les tournées manquées de l'ancien ne sont pas payées et restent neutralisées.
export async function changerContratSoins(db, uid, d = {}) {
  const k = await db.prepare('SELECT * FROM ec_contrats_soins WHERE id = ? AND fin IS NULL').bind(parseInt(d.id, 10) || 0).first();
  if (!k) return { erreur: 'Contrat introuvable ou déjà terminé.' };
  const c = await db.prepare('SELECT * FROM ec_chevaux WHERE id = ?').bind(k.cheval).first();
  if (!c || (k.proprietaire !== uid && (await responsableSoins(db, c)) !== uid))
    return { erreur: 'Seul le propriétaire peut changer de palefrenier.' };
  const pf = parseInt(d.palefrenier, 10) || 0;
  if (pf === uid) return { erreur: 'Vous ne pouvez pas être votre propre palefrenier rémunéré.' };
  if (pf === k.palefrenier) return { erreur: 'C\'est déjà votre palefrenier pour ce cheval.' };
  const profil = await db.prepare(`SELECT p.*, j.bloque FROM ec_palefreniers p JOIN ec_joueurs j ON j.uid = p.uid
    WHERE p.uid = ? AND p.actif = 1`).bind(pf).first();
  if (!profil || profil.bloque) return { erreur: 'Ce palefrenier n\'est plus disponible.' };
  const enCharge = ((await db.prepare(`SELECT COUNT(DISTINCT k2.cheval) n FROM ec_contrats_soins k2
    JOIN ec_chevaux c2 ON c2.id = k2.cheval WHERE k2.palefrenier = ? AND k2.fin IS NULL AND c2.etat = 'actif' AND c2.carriere = 0`)
    .bind(pf).first()) || {}).n || 0;
  if (enCharge >= PALEFRENIER.maxChevaux) return { erreur: `Ce palefrenier suit déjà ${PALEFRENIER.maxChevaux} chevaux : c'est le maximum pour garder la qualité.` };
  const auj = jourParis(0);
  await db.batch([
    db.prepare('UPDATE ec_contrats_soins SET fin = ? WHERE id = ? AND fin IS NULL').bind(auj, k.id),
    db.prepare(`INSERT INTO ec_contrats_soins
      (cheval, proprietaire, palefrenier, matin, soir, nettoyage, debut, cree) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(k.cheval, uid, pf, k.matin, k.soir, k.nettoyage, auj, auj),
  ]);
  return { ok: true };
}
async function chevalAvecSoins(db, c, uid, extra = {}) {
  let soins = null;
  try {
    const dc = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ?').bind(c.nom).first();
    c.derniere = (dc && dc.j) || null;
    soins = await etatSoins(db, c, uid);
  } catch (e) { soins = null; }
  return { id: c.id, nom: c.nom, fam: c.fam, carriere: !!c.carriere, groupe: c.groupe || null, soins, ...extra };
}
// Tout ce qu'affiche la page dédiée Palefrenier : métier, délégation, chevaux en charge, gains et journal.
export async function etatPalefrenier(db, uid) {
  const joueur = await db.prepare('SELECT uid, nom, tresor, soins_vu FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  const auj = jourParis(0), mois = auj.slice(0, 7);
  const profils = (await db.prepare(`SELECT p.uid, p.presentation, p.disponibilite, p.actif, j.nom,
      COUNT(DISTINCT CASE WHEN k.fin IS NULL AND c.etat = 'actif' AND c.carriere = 0 THEN k.cheval END) chevaux
    FROM ec_palefreniers p JOIN ec_joueurs j ON j.uid = p.uid
    LEFT JOIN ec_contrats_soins k ON k.palefrenier = p.uid
    LEFT JOIN ec_chevaux c ON c.id = k.cheval
    WHERE p.actif = 1 AND j.bloque = 0 GROUP BY p.uid ORDER BY chevaux ASC, j.nom COLLATE NOCASE`).all()).results || [];
  for (const p of profils) {
    const suivis = (await db.prepare(`SELECT c.* FROM ec_contrats_soins k JOIN ec_chevaux c ON c.id = k.cheval
      WHERE k.palefrenier = ? AND k.fin IS NULL AND c.etat = 'actif' AND c.carriere = 0`).bind(p.uid).all()).results || [];
    const scores = [];
    for (const c of suivis) { try { scores.push((await etatSoins(db, c, uid)).bienEtre); } catch (e) {} }
    p.bienEtreMoyen = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    p.moi = p.uid === uid;
    p.complet = p.chevaux >= PALEFRENIER.maxChevaux;
  }
  const monProfil = profils.find((p) => p.uid === uid) || null;
  let mesChevaux = [], enCharge = [], paiements = [], gains = { total: 0, mois: 0 }, depenses = { total: 0, mois: 0 };
  if (joueur) {
    const miens = (await db.prepare(`SELECT DISTINCT c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
      WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.id`).bind(uid).all()).results || [];
    // chevaux d'écurie de groupe dont je suis fondateur, même sans part directe
    const groupe = (await db.prepare(`SELECT c.* FROM ec_groupes g JOIN ec_chevaux c ON c.groupe = g.id
      WHERE g.uid = ? AND c.etat = 'actif'`).bind(uid).all()).results || [];
    const parId = new Map([...miens, ...groupe].map((c) => [c.id, c]));
    for (const c of parId.values()) {
      if ((await responsableSoins(db, c)) === uid) mesChevaux.push(await chevalAvecSoins(db, c, uid));
    }
    const contrats = (await db.prepare(`SELECT k.*, c.nom chevalNom, c.fam, j.nom proprietaireNom
      FROM ec_contrats_soins k JOIN ec_chevaux c ON c.id = k.cheval JOIN ec_joueurs j ON j.uid = k.proprietaire
      WHERE k.palefrenier = ? AND k.fin IS NULL AND c.etat = 'actif' ORDER BY c.nom`).bind(uid).all()).results || [];
    for (const k of contrats) {
      const c = await db.prepare('SELECT * FROM ec_chevaux WHERE id = ?').bind(k.cheval).first();
      enCharge.push(await chevalAvecSoins(db, c, uid, { contratId: k.id, proprietaireNom: k.proprietaireNom,
        couverture: { matin: !!k.matin, soir: !!k.soir, nettoyage: !!k.nettoyage }, debut: k.debut }));
    }
    paiements = (await db.prepare(`SELECT jour, montant, libelle, cheval FROM ec_mouv
      WHERE uid = ? AND type = 'palefrenier' ORDER BY id DESC LIMIT 30`).bind(uid).all()).results || [];
    const somme = async (signe, depuis) => ((await db.prepare(`SELECT COALESCE(SUM(montant),0) s FROM ec_mouv
      WHERE uid = ? AND type = 'palefrenier' AND montant ${signe} 0 ${depuis ? 'AND jour >= ?' : ''}`)
      .bind(...(depuis ? [uid, depuis] : [uid])).first()) || {}).s || 0;
    gains = { total: await somme('>', null), mois: await somme('>', mois + '-01') };
    depenses = { total: -await somme('<', null), mois: -await somme('<', mois + '-01') };
  }
  return { tarifs: PALEFRENIER, joueur: joueur ? { nom: joueur.nom, tresor: joueur.tresor,
      soinsAlerte: !joueur.soins_vu, soinsGraceFin: joueur.soins_vu && diffJours(joueur.soins_vu, auj) < SOINS.graceJours
        ? jPlus(joueur.soins_vu, SOINS.graceJours - 1) : null } : null,
    monProfil, palefreniers: profils, mesChevaux, enCharge, paiements, gains, depenses };
}


// ===== Métier de garçon de voyage (02/01/2027, Bruno) =====
// Transport d'un cheval jusqu'à l'hippodrome, 2 chevaux maximum par voyage.
// Base 1 000 fers ; 1 500 fers si toutes les tâches sont faites.
// Si le cheval appartient à une écurie ou à un entraîneur client, c'est ce client qui paie la prestation.
// Aujourd'hui, sans clientèle dans le jeu, chaque garçon de voyage a droit, s'il le souhaite,
// à une mission du jour payée par le jeu : un seul voyage par jour, jamais deux.
export const GARCON_VOYAGE = {
  base: 1000, toutFait: 1500, maxChevaux: 2, voyagesParJour: 1,
  taches: [
    ['camion', 'Camion propre et prêt'],
    ['charger', 'Charger le cheval calmement'],
    ['nourrir', 'Nourrir le cheval'],
    ['eau', 'Lui donner à boire'],
    ['rassurer', 'Le rassurer pendant le transport'],
    ['decharger', 'Le décharger à l’arrivée'],
    ['marcher', 'Le marcher et vérifier qu’il est calme avant la course'],
    ['ramener', 'Le ramener à l’écurie après la course'],
  ],
};
export async function inscrireGarconVoyage(db, uid, d = {}) {
  const j = await db.prepare('SELECT bloque FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie pour exercer le métier de garçon de voyage.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  const auj = jourParis(0);
  await db.prepare(`INSERT INTO ec_garcons_voyage (uid, presentation, disponibilite, actif, cree, maj)
    VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(uid) DO UPDATE SET presentation = excluded.presentation,
    disponibilite = excluded.disponibilite, actif = 1, maj = excluded.maj`)
    .bind(uid, texteCourt(d.presentation, 240), texteCourt(d.disponibilite, 120), auj, auj).run();
  return { ok: true };
}
export async function retirerGarconVoyage(db, uid) {
  await db.prepare('UPDATE ec_garcons_voyage SET actif = 0, maj = ? WHERE uid = ?').bind(jourParis(0), uid).run();
  return { ok: true };
}

const normNomGV = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const pmuDateGV = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
// 02/01/2027 (Bruno) : le garçon de voyage choisit parmi les vrais partants
// d'aujourd'hui et de demain, pas seulement les chevaux de sa propre écurie.
// Si le cheval appartient à une autre écurie du jeu, cette écurie cliente paie
// sa part de la prestation ; sinon, mission du jour payée par le jeu.
export async function partantsVoyage(db, uid) {
  const jours = [jourParis(0), jourParis(1)];
  const possedes = ((await db.prepare(`SELECT c.id, c.nom, c.fam, p.uid, p.nb, j.nom ecurie
    FROM ec_chevaux c JOIN ec_parts p ON p.cheval = c.id JOIN ec_joueurs j ON j.uid = p.uid
    WHERE c.etat = 'actif' AND j.bloque = 0 ORDER BY p.nb DESC`).all()).results || []);
  const parNom = new Map();
  for (const x of possedes) { const k = normNomGV(x.nom) + '|' + x.fam; if (!parNom.has(k)) parNom.set(k, x); }
  const out = [];
  for (const jour of jours) {
    let prog = null;
    try { prog = await cache(db, 'prog-' + pmuDateGV(jour), 120, () => get(`${BASE}/${pmuDateGV(jour)}`)); } catch (e) { prog = null; }
    const reus = (((prog && prog.programme && prog.programme.reunions) || [])
      .filter((r) => r.pays && r.pays.code === 'FRA')).sort((a, b) => a.numOfficiel - b.numOfficiel);
    const details = await Promise.all(reus.map(async (r) => {
      try { return [r, await detailReunion(db, pmuDateGV(jour), r)]; } catch (e) { return [r, []]; }
    }));
    for (const [r, courses] of details) {
      const hippo = capN((r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || ('R' + r.numOfficiel));
      for (const c of courses || []) {
        if (jour === jours[0] && c.heure && c.heure < Date.now() - 60000) continue;
        if ((c.arrivee || []).length) continue;
        const fam = famille(c.discipline);
        for (const x of c.partants || []) {
          if (x.np) continue;
          const proprio = parNom.get(normNomGV(x.nom) + '|' + fam) || null;
          const client = proprio && proprio.uid !== uid ? proprio : null;
          out.push({ cle: `${jour}|${r.numOfficiel}|${c.num}|${x.n}`, jour, reunion: r.numOfficiel, course: c.num,
            n: x.n, nom: capN(x.nom), hippo, heure: c.heure || null, libelle: c.libelle || '', fam,
            entraineur: x.entr ? capN(x.entr) : '', monte: x.monte ? capN(x.monte) : '',
            mien: !!(proprio && proprio.uid === uid),
            client: client ? { uid: client.uid, ecurie: client.ecurie, chevalId: client.id } : null,
            payeur: client ? 'client' : 'jeu' });
        }
      }
    }
  }
  return out;
}

export async function etatGarconVoyage(db, uid) {
  const auj = jourParis(0), mois = auj.slice(0, 7);
  const joueur = await db.prepare('SELECT uid, nom, tresor FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  const profils = (await db.prepare(`SELECT g.uid, g.presentation, g.disponibilite, j.nom,
      COUNT(v.id) voyages, COALESCE(SUM(v.montant),0) gains
    FROM ec_garcons_voyage g JOIN ec_joueurs j ON j.uid = g.uid
    LEFT JOIN ec_voyages v ON v.garcon = g.uid AND v.statut = 'termine'
    WHERE g.actif = 1 AND j.bloque = 0 GROUP BY g.uid ORDER BY voyages DESC, j.nom COLLATE NOCASE`).all()).results || [];
  for (const p of profils) p.moi = p.uid === uid;
  let mesChevaux = [], voyageJour = null, historique = [], gains = { total: 0, mois: 0 }, partants = [];
  if (joueur) {
    mesChevaux = ((await db.prepare(`SELECT DISTINCT c.id, c.nom, c.fam FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
      WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.nom`).bind(uid).all()).results || []);
    voyageJour = await db.prepare('SELECT * FROM ec_voyages WHERE garcon = ? AND jour = ?').bind(uid, auj).first();
    if (voyageJour) {
      try { voyageJour.chevaux = JSON.parse(voyageJour.chevaux || '[]'); } catch (e) { voyageJour.chevaux = []; }
      try { voyageJour.taches = JSON.parse(voyageJour.taches || '[]'); } catch (e) { voyageJour.taches = []; }
    }
    historique = (await db.prepare(`SELECT jour, montant, libelle FROM ec_mouv
      WHERE uid = ? AND type = 'garcon_voyage' ORDER BY id DESC LIMIT 30`).bind(uid).all()).results || [];
    const somme = async (depuis) => ((await db.prepare(`SELECT COALESCE(SUM(montant),0) s FROM ec_mouv
      WHERE uid = ? AND type = 'garcon_voyage' AND montant > 0 ${depuis ? 'AND jour >= ?' : ''}`)
      .bind(...(depuis ? [uid, depuis] : [uid])).first()) || {}).s || 0;
    gains = { total: await somme(null), mois: await somme(mois + '-01') };
    try { partants = await partantsVoyage(db, uid); } catch (e) { partants = []; }
  }
  return { tarifs: GARCON_VOYAGE, partants, jour: auj,
    joueur: joueur ? { nom: joueur.nom, tresor: joueur.tresor } : null,
    monProfil: profils.find((p) => p.uid === uid) || null,
    garcons: profils, mesChevaux, voyageJour, historique, gains };
}
export async function faireVoyageJour(db, uid, d = {}) {
  const j = await db.prepare('SELECT bloque FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  const profil = await db.prepare('SELECT uid FROM ec_garcons_voyage WHERE uid = ? AND actif = 1').bind(uid).first();
  if (!profil) return { erreur: 'Inscrivez-vous d\'abord comme garçon de voyage.' };
  const auj = jourParis(0);
  if (await db.prepare('SELECT id FROM ec_voyages WHERE garcon = ? AND jour = ?').bind(uid, auj).first())
    return { erreur: 'Votre voyage du jour est déjà fait : un seul voyage par jour.' };
  const valides = new Set(GARCON_VOYAGE.taches.map((t) => t[0]));
  const taches = [...new Set((Array.isArray(d.taches) ? d.taches : []).filter((t) => valides.has(t)))];
  if (!taches.length) return { erreur: 'Cochez au moins une tâche réellement faite.' };
  const cles = [...new Set((Array.isArray(d.chevaux) ? d.chevaux : []).map((x) => String(x || '')).filter(Boolean))];
  if (!cles.length) return { erreur: 'Choisissez au moins un cheval partant aujourd’hui ou demain.' };
  if (cles.length > GARCON_VOYAGE.maxChevaux) return { erreur: 'Deux chevaux maximum par voyage.' };
  const dispos = await partantsVoyage(db, uid);
  const parCle = new Map(dispos.map((x) => [x.cle, x]));
  const chevaux = cles.map((k) => parCle.get(k)).filter(Boolean);
  if (chevaux.length !== cles.length) return { erreur: 'Un des chevaux choisis n’est plus partant : rechargez la page et rechoisissez.' };
  const toutFait = taches.length === GARCON_VOYAGE.taches.length;
  const montant = toutFait ? GARCON_VOYAGE.toutFait : GARCON_VOYAGE.base;
  const clients = chevaux.filter((c) => c.client);
  const payeur = clients.length === chevaux.length ? 'client' : clients.length ? 'mixte' : 'jeu';
  const noms = chevaux.map((c) => c.nom).join(', ');
  const libelle = clients.length
    ? `Garçon de voyage · ${noms} · prestation payée par ${[...new Set(clients.map((c) => 'l’écurie ' + c.client.ecurie))].join(' et ')}${payeur === 'mixte' ? ' et le jeu' : ''}${toutFait ? ', tout est fait' : ''}`
    : toutFait ? `Garçon de voyage · mission du jour payée par le jeu · ${noms}, tout est fait`
      : `Garçon de voyage · mission du jour payée par le jeu · ${noms}`;
  const ops = [
    db.prepare(`INSERT INTO ec_voyages (garcon, jour, client, payeur, chevaux, taches, montant, statut, cree)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'termine', ?)`)
      .bind(uid, auj, clients.length ? clients[0].client.uid : null, payeur, JSON.stringify(chevaux), JSON.stringify(taches), montant, auj),
    ...mouv(db, uid, auj, 'garcon_voyage', montant, libelle, null, `gv-${uid}-${auj}`),
  ];
  // part de chaque cheval client : l'écurie propriétaire paie, le jeu paie le reste
  const part = Math.round(montant / chevaux.length);
  chevaux.forEach((c, i) => {
    if (!c.client) return;
    const du = i === chevaux.length - 1 ? montant - part * (chevaux.length - 1) : part;
    ops.push(...mouv(db, c.client.uid, auj, 'garcon_voyage_client', -du,
      `Garçon de voyage · transport de ${c.nom} (${c.hippo} R${c.reunion}C${c.course})`, c.client.chevalId, `gv-client-${uid}-${auj}-${i}`));
  });
  try { await db.batch(ops); }
  catch (e) { return { erreur: 'Votre voyage du jour est déjà fait : un seul voyage par jour.' }; }
  return { ok: true, montant, toutFait, chevaux, payeur };
}

// Suivi pour l'Administration (carte Racing Life) : alerte vue, soins du jour
export async function suiviSoins(db) {
  const auj = jourParis(0);
  const q = async (s, ...a) => (await db.prepare(s).bind(...a).first()) || {};
  return {
    lancement: await lancementSoins(db),
    avertis: (await q('SELECT COUNT(*) n FROM ec_joueurs WHERE soins_vu IS NOT NULL')).n || 0,
    joueurs: (await q('SELECT COUNT(*) n FROM ec_joueurs')).n || 0,
    soinsAujourdhui: (await q("SELECT COUNT(DISTINCT cheval) n FROM ec_soins WHERE jour = ? AND tache <> 'carotte'", auj)).n || 0,
    carottesAujourdhui: (await q("SELECT COUNT(*) n FROM ec_soins WHERE jour = ? AND tache = 'carotte'", auj)).n || 0,
    palefreniers: (await q('SELECT COUNT(*) n FROM ec_palefreniers WHERE actif = 1')).n || 0,
    contratsActifs: (await q('SELECT COUNT(*) n FROM ec_contrats_soins WHERE fin IS NULL')).n || 0,
    versePalefreniers: (await q("SELECT COALESCE(SUM(montant),0) s FROM ec_mouv WHERE type = 'palefrenier' AND montant > 0")).s || 0,
  };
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
    for (const jj of (c.carriere ? [] : jours)) { // carrière de course : aucun frais pour le propriétaire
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
    if (!c.carriere && auPreLe(c, derAuj, auj)) {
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
      const q = await qualiteSoins(db, c, x.jour, parts); // soins : coefficient sur l'allocation virtuelle, sans rétroactivité
      const net = g * (c.carriere ? CARRIERE_PART : (PART_PROPRIO[c.fam] || 0.76)) * (1 + q.coef);
      if (g > 0) {
        const ecs = (((await db.prepare('SELECT j.nom FROM ec_parts p JOIN ec_joueurs j ON j.uid = p.uid WHERE p.cheval = ? ORDER BY p.nb DESC').bind(c.id).all()).results) || []).map((z) => z.nom);
        ops.push(filOp(db, 'course', `🏆 ${capN(c.nom)} ${pl(+x.place)} à ${capN(x.hippo || 'la course')} : ${fmt(net)} fers pour ${ecs.length > 1 ? 'ses propriétaires (' + ecs.slice(0, 3).join(', ') + (ecs.length > 3 ? '…' : '') + ')' : (ecs[0] || 'son propriétaire')}`,
          { cheval: c.nom, fam: c.fam, cle: `co-${c.id}-${x.jour}-${x.reunion}-${x.course}` }));
      }
      for (const p of await beneficiaires(db, c, parts)) {
        const m = net * p.nb / p.sur; gainsTot += m;
        const lib = (g ? `${pl(+x.place)} à ${x.hippo || 'la course'} · ` : `Couru à ${x.hippo || 'la course'} (${x.place ? pl(+x.place) : 'non placé'}) · `) + c.nom + (g ? coefTxt(q) : '');
        ops.push(...mouv(db, p.uid, x.jour, g ? 'gain' : 'course', m, lib, c.id, `g-${c.id}-${p.uid}-${x.jour}-${x.reunion}-${x.course}`));
      }
    }
    if (ops.length > 80) { await db.batch(ops); ops = []; }
  }
  if (ops.length) await db.batch(ops);
  // Écuries de groupe : chaque actionnaire verse au fondateur la pension mensuelle fixée pour ses parts
  const grs = (await db.prepare('SELECT * FROM ec_groupes WHERE pension_part > 0').all()).results || [];
  for (const gr of grs) {
    const n = gr.depuis ? Math.min(31, Math.round((Date.parse(auj) - Date.parse(gr.depuis)) / 86400000)) : 0;
    if (n > 0) {
      const act = (await db.prepare('SELECT uid, nb FROM ec_gparts WHERE groupe = ?').bind(gr.id).all()).results || [];
      const o = [];
      for (const x of act) {
        const m = gr.pension_part * x.nb * 12 / 365 * n;
        o.push(...mouv(db, x.uid, auj, 'gpension', -m, `Pension de vos ${x.nb} part${x.nb > 1 ? 's' : ''} (${n} jour${n > 1 ? 's' : ''}) · ${gr.nom}`, null, `gp-${gr.id}-${x.uid}-${auj}`));
        o.push(...mouv(db, gr.uid, auj, 'gpension', m, `Pensions versées par vos actionnaires · ${gr.nom}`, null, `gf-${gr.id}-${x.uid}-${auj}`));
      }
      if (o.length) await db.batch(o);
    }
    if (gr.depuis !== auj) await db.prepare('UPDATE ec_groupes SET depuis = ? WHERE id = ?').bind(auj, gr.id).run();
  }
  // 02/01/2027 (Bruno) : charges mensuelles de la structure d'entraîneur, au prorata des jours.
  // Le premier mois de location/salariés est déjà dans le montant de suite : on ne commence
  // à prélever qu'après 30 jours, puis chaque jour écoulé, une seule fois (clé unique).
  // Prestataires (correction Bruno 02/01/2027) : chaque entraîneur locataire paie
  // sa location normale EN ENTIER (piste 500/mois, marcheur 300/mois), jamais divisée
  // entre propriétaires. Chaque propriétaire touche le loyer entier par locataire,
  // avec une base virtuelle d'une location dès le jour de l'achat : l'équipement
  // travaille tout de suite, même sans locataire réel. Voir reglerRevenusPrestataires.
  try {
    const structs = (await db.prepare('SELECT * FROM ec_entraineurs').all()).results || [];
    const proprios = {};
    for (const cle of Object.keys(PRESTATAIRE_LOYERS)) proprios[cle] = structs.filter((st) => equipementStructure(configStructure(st), cle) === 'acheter');
    for (const st of structs) {
      const cfg = configStructure(st);
      const debut = new Date(Date.parse(st.cree + 'T12:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
      // Composantes mensuelles : la structure initiale et chaque ajout ont leur
      // premier mois payé de suite, leurs charges démarrent 30 jours après leur
      // validation, sans repayer ni retarder les charges déjà en cours.
      const composantes = Array.isArray(cfg.composantes) && cfg.composantes.length
        ? cfg.composantes : [{ mensuel: st.mensuel || 0, debut, depuis: st.depuis || st.cree }];
      let totalDue = 0, joursMax = 0, configChange = false;
      for (const comp of composantes) {
        let j = (comp.depuis || comp.debut) < comp.debut ? comp.debut : (comp.depuis || comp.debut);
        let n = 0;
        while (j < auj && n < 31) { n++; j = new Date(Date.parse(j + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10); }
        if (n > 0) { totalDue += (comp.mensuel || 0) * 12 / 365 * n; joursMax = Math.max(joursMax, n); comp.depuis = auj; configChange = true; }
      }
      if (joursMax > 0 && Math.round(totalDue) !== 0) {
        const ops = [];
        let loyersPrestataires = 0;
        for (const cle of Object.keys(PRESTATAIRE_LOYERS)) {
          if (!locatairePrestataire(st, cle)) continue;
          loyersPrestataires += PRESTATAIRE_LOYERS[cle];
        }
        const mLoyers = totalDue > 0 ? Math.min(totalDue, loyersPrestataires * 12 / 365 * joursMax) : 0;
        const mAutres = totalDue - mLoyers;
        if (Math.round(mAutres) !== 0) ops.push(...mouv(db, st.uid, auj, 'entraineur', -mAutres,
          `Structure d'entraîneur : charges mensuelles hors piste/marcheur (${joursMax} jour${joursMax > 1 ? 's' : ''})`, null, `ent-${st.uid}-${auj}`));
        if (mLoyers > 0) ops.push(...mouv(db, st.uid, auj, 'entraineur', -mLoyers,
          `Location piste/marcheur, part normale entière (${joursMax} jour${joursMax > 1 ? 's' : ''})`, null, `ent-loyers-${st.uid}-${auj}`));
        cfg.composantes = composantes;
        ops.push(db.prepare('UPDATE ec_entraineurs SET depuis = ?, config = ? WHERE uid = ?').bind(auj, JSON.stringify(cfg), st.uid));
        await db.batch(ops);
      } else if (configChange) {
        cfg.composantes = composantes;
        await db.prepare('UPDATE ec_entraineurs SET depuis = ?, config = ? WHERE uid = ?').bind(auj, JSON.stringify(cfg), st.uid).run();
      } else if (st.depuis < auj && auj <= debut) {
        await db.prepare('UPDATE ec_entraineurs SET depuis = ? WHERE uid = ?').bind(auj < debut ? auj : debut, st.uid).run();
      }
    }
  } catch (e) { /* table pas encore créée : repris demain */ }
  try { await reglerRevenusPrestataires(db, auj); } catch (e) { /* repris à la prochaine visite */ }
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
      const der = await db.prepare("SELECT p.cheval FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif' AND NOT (c.groupe IS NOT NULL AND EXISTS (SELECT 1 FROM ec_gparts g WHERE g.groupe = c.groupe)) ORDER BY c.id DESC LIMIT 1").bind(j.uid).first();
      if (!der) break;
      await vendreBanque(db, j.uid, der.cheval, true); forcees++;
    }
  }
  // 21/12/2026 : primes d'éleveur (mises de côté, versées au seuil de fortune)
  try { await primesEleveur(db); } catch (e) { /* reprises demain */ }
  await db.prepare("UPDATE ec_joueurs SET calc = ?").bind(auj).run();
  return { chevaux: chevaux.length, gains: Math.round(gainsTot), frais: Math.round(fraisTot), forcees };
}
const pl = (n) => (n === 1 ? '1er' : n + 'e');

// Chevaux à vendre : les partants français vus ces 30 derniers jours (fiches à jour), non déjà achetés.
export async function marche(db, { fam = 'Trot', q = '', age = '', tri = '', pmin = 0, pmax = 0 } = {}) {
  const depuis = jourParis(-90); // 20/12/2026 (Bruno) : chevaux vus en course ces 90 derniers jours (30 auparavant)
  // 26/12/2026 (Bruno) : recherche par nom = pas de limite des 90 jours. Un cheval engagé à venir
  // après une longue absence (ex. Marooned, dernière course en mai, engagée après-demain) doit se trouver.
  let sql = `SELECT f.* FROM ch_fiches f WHERE f.pays = 'FR' AND f.fam = ?` + (q ? '' : ' AND f.jour >= ?') + `
    AND NOT EXISTS (SELECT 1 FROM ec_chevaux e WHERE e.etat = 'actif' AND e.pays = f.pays AND e.fam = f.fam AND e.nom = f.nom)`;
  // 25/12/2026 (Bruno) : étape 1, le plat d'abord. Le marché Galop ne propose que des galopeurs
  // vus en course de plat (l'obstacle viendra ensuite, distingué du plat).
  if (fam === 'Galop') sql += ` AND EXISTS (SELECT 1 FROM an_partants ap WHERE ap.cheval = f.nom AND ap.disc = 'Plat'` + (q ? '' : ' AND ap.jour >= ?') + ')';
  const b = q ? [fam === 'Galop' ? 'Galop' : 'Trot'] : (fam === 'Galop' ? ['Galop', depuis, depuis] : ['Trot', depuis]);
  if (q) { sql += ' AND f.nom LIKE ?'; b.push('%' + String(q).toUpperCase().replace(/[%_]/g, '').slice(0, 30) + '%'); }
  if (age === 'jeunes') sql += ' AND f.age <= 3';
  else if (age === 'confirmes') sql += ' AND f.age >= 4';
  // 20/12/2026 (joueurs) : filtre par âge exact (2 à 6 ans) ou 7 ans et plus
  else if (/^[2-6]$/.test(age)) { sql += ' AND f.age = ?'; b.push(+age); }
  else if (age === '7p') sql += ' AND f.age >= 7';
  // 20/12/2026 (joueurs) : tri par prix — les moins chers ou les plus chers (ordre approché par les gains, puis tri exact sur le prix)
  const gan = "(CASE WHEN substr(COALESCE(f.jour, ''), 1, 4) >= strftime('%Y', 'now') THEN COALESCE(f.gains_an, 0) ELSE 0 END)";
  const px = '(COALESCE(f.gains, 0) * 0.10 + ' + gan + ' * 0.45 + MAX(0, ' + gan + ' - 100000) * 1.5)';
  const lim = (pmin || pmax) ? 400 : (tri ? 80 : 60);
  sql += tri === 'bas' ? ` ORDER BY ${px} ASC LIMIT ${lim}` : tri === 'haut' ? ` ORDER BY ${px} DESC LIMIT ${lim}` : ` ORDER BY ${gan} DESC LIMIT ${lim}`;
  const rows0 = (await db.prepare(sql).bind(...b).all()).results || [];
  const rows = await Promise.all(rows0.map((r) => ficheAJour(db, r)));
  // poulains qualifiés qui n'ont pas encore couru (trot), en tête quand on regarde les jeunes
  if (b[0] === 'Trot' && ['', 'jeunes', '2', '3'].includes(age)) {
    let Q = [];
    try { Q = await qualifiesRecents(db); } catch (e) {}
    const pris = new Set(((await db.prepare("SELECT nom FROM ec_chevaux WHERE etat = 'actif' AND fam = 'Trot'").all()).results || []).map((x) => x.nom));
    const dejaMarche = new Set(rows.map((r) => r.nom)); Q = Q.filter((x) => !dejaMarche.has(x.nom) && !pris.has(x.nom) && (!q || x.nom.startsWith(String(q).toUpperCase().slice(0, 30))) && (!/^[23]$/.test(age) || +x.age === +age));
    if (tri) rows.push(...Q.slice(0, 40)); else if (age === 'jeunes') rows.unshift(...Q.slice(0, 40)); else rows.push(...Q.slice(0, 15));
  }
  // 02/01/2027 (Bruno) : un cheval déjà vu en course ne doit plus être présenté « pas encore couru »,
  // même si sa fiche garde son ancienne qualification et un compteur en retard (ex. Mon Prestige Nemo).
  const dejaCouru = new Set();
  try {
    const qn = [...new Set(rows.filter((r) => r.qjour).map((r) => r.nom))];
    for (let i = 0; i < qn.length; i += 80) {
      const L = qn.slice(i, i + 80), ph = L.map(() => '?').join(',');
      const A = (await db.prepare(`SELECT DISTINCT cheval AS nom FROM an_partants WHERE cheval IN (${ph})`).bind(...L).all()).results || [];
      A.forEach((x) => dejaCouru.add(x.nom));
    }
  } catch (e) { /* partants pas encore là */ }
  const out = await Promise.all(rows.map(async (r) => {
    const [o, entrId] = await Promise.all([jeune(r) ? origines(db, b[0], r) : null, idEntraineur(db, r.nom, r.entr)]);
    return { nom: r.nom, fam: r.fam, age: r.age, sexe: r.sexe, pere: r.pere, mere: r.mere, entr: r.entr, courses: r.courses, victoires: r.victoires,
      gains: r.gains, gains_an: r.gains_an, musique: r.musique, casaque: r.casaque, prix: prixCheval(r, o), cat: categorie(r), pension: pensionDe(categorie(r)),
      qualif: (r.qjour && !dejaCouru.has(r.nom) && !(+r.courses > 0) && !(+r.gains > 0) && !r.musique) ? { jour: r.qjour, hippo: r.qhippo, red: r.qred } : null, entrId };
  }));
  if (tri === 'bas') out.sort((a, b2) => a.prix - b2.prix);
  else if (tri === 'haut') out.sort((a, b2) => b2.prix - a.prix);
  else if (tri === 'qualif') { const sec = (c) => { const m = String((c.qualif && c.qualif.red) || '').match(/(\d+)'([0-9]{2})(?:\"(\d))?/); return m ? (+m[1]) * 60 + (+m[2]) + (+(m[3] || 0)) / 10 : Infinity; }; out.sort((a, b2) => sec(a) - sec(b2)); }
  // 26/12/2026 (Bruno) : « je recherche un cheval de 10 000 à 30 000 fers »
  const filtres = out.filter((c) => (!pmin || c.prix >= pmin) && (!pmax || c.prix <= pmax));
  return (tri || pmin || pmax) ? filtres.slice(0, 60) : filtres;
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
    out.push({ ...x, libres: PARTS - x.pris, pension: pre ? PENSIONS.pre : pensionDe(x.entr), auPre: pre, entrId: await idEntraineur(db, x.nom, x.entraineur) });
  }
  return out;
}


// 25/12/2026 (Bruno) : capacité 6 + 2, puis les échelons normaux. Spécialité choisie, sinon déduite
// de la majorité (Bruno : 6 trotteurs, il peut prendre 2 galopeurs à côté). Écuries actuelles intactes.
// 02/01/2027 : échelons appliqués selon la fortune globale (la même que les classements et les
// paliers d'éleveur), voir PALIERS_CAPACITE. Un achat ne change pas la fortune (trésorerie devenue
// cheval), le classement gardé 15 minutes suffit donc pour décider.
export async function capaciteDe(db, uid, fortuneConnue) {
  const j = await db.prepare('SELECT specialite, tresor, tresor_c FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  const rows = ((await db.prepare(`SELECT c.fam, COUNT(*) n FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
    WHERE p.uid = ? AND c.etat = 'actif' GROUP BY c.fam`).bind(uid).all()).results || []);
  const nb = { Trot: 0, Galop: 0 }; for (const r of rows) if (r.fam in nb) nb[r.fam] = r.n;
  const specialite = (j && (j.specialite === 'Galop' || j.specialite === 'Trot')) ? j.specialite : (nb.Galop > nb.Trot ? 'Galop' : 'Trot');
  const cote = specialite === 'Trot' ? 'Galop' : 'Trot';
  let fortune = fortuneConnue;
  if (fortune == null) {
    try { const C = await classements(db); fortune = C.fortunes ? C.fortunes[uid] : null; } catch (e) {}
  }
  if (fortune == null) fortune = j ? (j.tresor || 0) + (j.tresor_c || 0) : 0;
  const maxPrincipale = maxPrincipaleDe(fortune);
  const prochain = PALIERS_CAPACITE.find((p) => fortune < p.min) || null;
  return { specialite, cote, nb, principale: nb[specialite], aCote: nb[cote],
    placesPrincipale: Math.max(0, maxPrincipale - nb[specialite]), placesCote: Math.max(0, MAX_COTE - nb[cote]),
    total: nb.Trot + nb.Galop, maxPrincipale, maxCote: MAX_COTE, maxTotal: maxPrincipale + MAX_COTE,
    fortune, prochainPalier: prochain ? { min: prochain.min, principale: prochain.principale } : null };
}
export async function erreurCapacite(db, uid, fam) {
  const c = await capaciteDe(db, uid);
  if (fam === c.specialite) return c.placesPrincipale > 0 ? null :
    `Votre discipline principale est pleine : ${c.maxPrincipale} ${fam === 'Trot' ? 'trotteurs' : 'galopeurs'}. Il vous reste ${c.placesCote} place(s) à côté en ${c.cote === 'Trot' ? 'trot' : 'galop'}.` +
    (c.prochainPalier ? ` À ${fmt(c.prochainPalier.min)} fers de fortune globale, vous pourrez passer à ${c.prochainPalier.principale} ${fam === 'Trot' ? 'trotteurs' : 'galopeurs'}.` : '');
  return c.placesCote > 0 ? null :
    `Vos ${MAX_COTE} places à côté en ${fam === 'Trot' ? 'trot' : 'galop'} sont pleines (${c.maxPrincipale} + ${MAX_COTE}). Il vous reste ${c.placesPrincipale} place(s) dans votre discipline principale.`;
}
export async function choisirSpecialite(db, uid, fam) {
  fam = fam === 'Galop' ? 'Galop' : 'Trot';
  const c = await capaciteDe(db, uid), autre = fam === 'Trot' ? 'Galop' : 'Trot';
  if (c.nb[autre] > MAX_COTE) return { erreur: `Impossible pour l'instant : vous avez ${c.nb[autre]} chevaux en ${autre === 'Trot' ? 'trot' : 'galop'}, plus que les ${MAX_COTE} places à côté.` };
  await db.prepare('UPDATE ec_joueurs SET specialite = ? WHERE uid = ?').bind(fam, uid).run();
  return { ok: true, capacite: await capaciteDe(db, uid) };
}

export async function etatJoueur(db, uid) {
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return null;
  const chevaux = (await db.prepare(`SELECT c.*, p.nb FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.id`).bind(uid).all()).results || [];
  // 02/01/2027 (Bruno : Mon écurie lente) : les chevaux sont préparés en
  // parallèle, au lieu d'attendre toutes les lectures d'un cheval puis du suivant.
  await Promise.all(chevaux.map(async (c) => {
    c.pension = pensionDe(c.entr);
    const fe = await db.prepare('SELECT entr FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(c.pays, c.fam, c.nom).first();
    c.entraineur = (fe && fe.entr) || '';
    if (!fe && c.fam === 'Trot') { const q = await qualifieDe(db, c.nom); if (q) { c.entraineur = q.entr; c.qualif = { jour: q.qjour, hippo: q.qhippo, red: q.qred }; } }
    c.entrId = await idEntraineur(db, c.nom, c.entraineur);
    // 19/12/2026 : un cheval qui ne court plus (retraite, étranger) coûte sans rien rapporter : on le signale au propriétaire
    const dc = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ?').bind(c.nom).first();
    c.derniere = (dc && dc.j) || null;
    const ref = c.derniere && c.derniere > c.achete ? c.derniere : c.achete;
    c.inactif = ref < jourParis(-90);
    // au pré : plus de 60 jours sans courir
    c.pensionCat = pensionDe(c.entr);
    c.auPre = auPreLe(c, c.derniere, jourParis(0));
    if (c.auPre) { c.pension = PENSIONS.pre; c.preDepuis = jPlus(reposDe(c, c.derniere), PRE_JOURS); }
    if (c.carriere) { c.auPre = false; c.pension = 0; }
    const r = await db.prepare("SELECT COALESCE(SUM(montant), 0) s FROM ec_mouv WHERE uid = ? AND cheval = ? AND type IN ('gain','course')").bind(uid, c.id).first();
    c.gagne = (r && r.s) || 0;
    c.associes = ((await db.prepare('SELECT COUNT(*) n FROM ec_parts WHERE cheval = ?').bind(c.id).first()) || {}).n || 1;
    c.valeur = await valeurDuJour(db, c);
    c.banque = Math.round(c.valeur * c.nb / PARTS / 2);
    c.annonce = await db.prepare("SELECT id, prix, cree FROM ec_annonces WHERE cheval = ? AND uid = ? AND etat = 'ouverte'").bind(c.id, uid).first();
    // ses courses depuis l'achat, avec les récits des propriétaires
    const cs = (await db.prepare('SELECT jour, reunion, course, hippo, place FROM an_partants WHERE cheval = ? AND jour >= substr(?, 1, 10) AND place IS NOT NULL ORDER BY jour DESC, reunion, course LIMIT 6').bind(c.nom, c.achete).all()).results || [];
    for (const x of cs) {
      // Fiche unique : un texte déjà écrit en monte ou en concours remplit aussi
      // le compte rendu propriétaire, sans le réécrire.
      try { await retrouverFiche(db, uid, { jour: x.jour, reunion: x.reunion, course: x.course, nom: c.nom, fam: c.fam }); } catch (e) {}
      // Même cheval en doublon ou réunion/course corrigée : le compte rendu déjà
      // écrit doit rester visible au-dessus du commentaire, sinon l'écran
      // redemande une fiche pourtant remplie.
      const recitsBruts = ((await db.prepare(`SELECT r.uid, r.texte, r.statut, r.paye, j.nom ecurie
        FROM ec_recits r JOIN ec_chevaux ch ON ch.id = r.cheval JOIN ec_joueurs j ON j.uid = r.uid
        WHERE UPPER(ch.nom) = UPPER(?) AND ch.fam = ? AND r.jour = ?
        ORDER BY (r.cheval = ? AND r.reunion = ? AND r.course = ?) DESC, r.id`)
        .bind(c.nom, c.fam, x.jour, c.id, x.reunion, x.course).all()).results || []);
      const vusRecits = new Set();
      x.recits = recitsBruts.filter((y) => {
        const k = y.uid + '|' + y.texte;
        if (vusRecits.has(k)) return false;
        vusRecits.add(k);
        return true;
      }).map((y) => ({ ecurie: y.ecurie, texte: y.texte, moi: y.uid === uid, statut: y.statut, paye: y.paye }));
    }
    c.courses = cs;
    // 20/12/2026 : sa prochaine course déjà au programme (aujourd'hui ou demain), d'après les partants lus pour les alertes
    try {
      const pr = await db.prepare("SELECT jour, r, c, hippo, heure, prix FROM al_partants WHERE UPPER(cheval) = UPPER(?) AND jour >= ? AND np = 0 AND place IS NULL ORDER BY jour, heure LIMIT 1").bind(c.nom, jourParis(0)).first();
      c.prochaine = pr ? { jour: pr.jour, reunion: pr.r, course: pr.c, hippo: pr.hippo, heure: pr.heure, prix: pr.prix } : null;
    } catch (e) { c.prochaine = null; }
    try { c.soins = await etatSoins(db, c, uid); } catch (e) { c.soins = null; }
  }));
  const [mouvsBruts, cmouvs, fortuneClassement, reserveBrute] = await Promise.all([
    db.prepare('SELECT jour, type, montant, libelle FROM ec_mouv WHERE uid = ? ORDER BY id DESC LIMIT 40').bind(uid).all(),
    db.prepare('SELECT jour, type, montant, libelle FROM ec_cmouv WHERE uid = ? ORDER BY id DESC LIMIT 30').bind(uid).all(),
    classements(db).then((C) => C.fortunes ? C.fortunes[uid] : null).catch(() => null),
    db.prepare('SELECT COALESCE(SUM(montant), 0) s FROM ec_eprimes WHERE uid = ? AND paye = 0').bind(uid).first(),
  ]);
  const mouvs = ((mouvsBruts && mouvsBruts.results) || []).map((m) => ({ ...m, libelle: enFers(m.libelle) }));
  const cmouvsListe = (cmouvs && cmouvs.results) || [];
  let fortune = fortuneClassement;
  if (fortune == null) fortune = j.tresor + (j.tresor_c || 0) + chevaux.reduce((t, c) => t + Math.round((c.valeur || 0) * c.nb / PARTS), 0);
  const reserve = (reserveBrute || {}).s || 0;
  const moisFrais = chevaux.reduce((s, c) => s + (c.carriere ? 0 : (c.pension + FRAIS_AN / 12) * c.nb / PARTS), 0);
  const credit = j.tresor < 0 && j.credit ? { debut: j.credit, fin: finCredit(j.credit), dette: -j.tresor, supMois: Math.round(-j.tresor * SUPPLEMENT_MOIS) } : (j.tresor < 0 ? { debut: null, fin: null, dette: -j.tresor, supMois: Math.round(-j.tresor * SUPPLEMENT_MOIS) } : null);
  const gr = gradeDe(fortune);
  return { nom: j.nom, casaque: j.casaque ? JSON.parse(j.casaque) : null, tresor: j.tresor, tresorC: j.tresor_c || 0, cree: j.cree, chevaux, mouvs, cmouvs: cmouvsListe, moisFrais: Math.round(moisFrais), credit,
    fortune, grade: { cle: gr.cle, nom: gr.nom, couleur: gr.couleur }, primesReserve: reserve, seuilPermis: seuilPermis(),
    // soins : alerte à la première connexion après le lancement, grâce de 14 jours à partir de cette alerte
    soinsAlerte: !j.soins_vu, soinsVu: j.soins_vu || null,
    soinsGraceFin: j.soins_vu && diffJours(j.soins_vu, jourParis(0)) < SOINS.graceJours ? jPlus(j.soins_vu, SOINS.graceJours - 1) : null };
}

// 01/01/2027 (Bruno) : page Entraîneur légère, fortune et chevaux seuls, en parallèle,
// sans les gros calculs de Mon écurie qui bloquaient le chargement.
// 02/01/2027 (Bruno) : prestataires Racing Life, modèle corrigé le jour même.
// Qui achète une piste ou un marcheur devient propriétaire prestataire.
// - Chaque entraîneur locataire paie sa location NORMALE EN ENTIER :
//   piste 500 fers/mois, marcheur 300 fers/mois. Jamais divisée entre propriétaires.
// - Un entraîneur qui prend des boxes SANS acheter de piste est locataire de la
//   piste du prestataire : il paie la location normale, le propriétaire la touche en entier.
// - Chaque propriétaire touche le loyer ENTIER par locataire réel, même s'il y a
//   plusieurs propriétaires (chacun a sa clientèle, la prestation n'est pas partagée).
// - Dès le jour de l'achat, l'équipement est déjà loué virtuellement et travaille :
//   base virtuelle d'UNE location normale minimum, créditée chaque jour dès aujourd'hui,
//   même sans locataire réel. Avec des locataires réels, c'est le nombre de locataires
//   qui compte s'il dépasse cette base.
export const PRESTATAIRE_LOYERS = { piste: 500, marcheur: 300 };
export const PRESTATAIRE_BASE_VIRTUELLE = 1; // une location normale minimum dès l'achat
export function configStructure(st) { try { return JSON.parse((st && st.config) || '{}'); } catch (e) { return {}; } }
export function equipementStructure(cfg, cle) {
  if (cle === 'piste') return cfg.piste || 'sans';
  const x = (cfg.specs || []).find((y) => y.cle === cle);
  return x ? x.mode : 'sans';
}
// Locataire prestataire : piste louée, OU boxes pris sans piste achetée (location
// automatique de la piste du prestataire) ; marcheur loué.
export function locatairePrestataire(st, cle) {
  const mode = equipementStructure(configStructure(st), cle);
  if (mode === 'louer') return true;
  if (cle === 'piste' && mode !== 'acheter' && (st.boxes || 0) > 0) return true;
  return false;
}
export function revenuPrestataireMensuel(cle, nbLocatairesReels) {
  return PRESTATAIRE_LOYERS[cle] * Math.max(PRESTATAIRE_BASE_VIRTUELLE, nbLocatairesReels || 0);
}
// Crédite le revenu du jour à chaque propriétaire, une seule fois par jour et par
// équipement (clé unique). Appelé à la validation de l'achat, à l'ouverture de la
// page Entraîneur et dans le calcul du jour : le revenu du jour d'achat est versé
// aujourd'hui même, sans rétroactivité sur les jours passés.
export async function reglerRevenusPrestataires(db, auj = jourParis(0)) {
  let structs = [];
  try { structs = (await db.prepare('SELECT uid, config, boxes, cree FROM ec_entraineurs').all()).results || []; } catch (e) { return 0; }
  const ops = [];
  for (const cle of Object.keys(PRESTATAIRE_LOYERS)) {
    const owners = structs.filter((st) => equipementStructure(configStructure(st), cle) === 'acheter' && (!st.cree || st.cree <= auj));
    if (!owners.length) continue;
    const locataires = structs.filter((st) => locatairePrestataire(st, cle));
    const nomEq = cle === 'piste' ? 'piste de 1 500 m' : 'marcheur';
    for (const o of owners) {
      const nb = locataires.filter((st) => st.uid !== o.uid).length;
      const mensuel = revenuPrestataireMensuel(cle, nb);
      const jour = mensuel * 12 / 365;
      const detail = nb > PRESTATAIRE_BASE_VIRTUELLE
        ? `${nb} entraîneurs locataires, loyer entier chacun`
        : 'déjà louée virtuellement, elle travaille dès aujourd’hui';
      ops.push(...mouv(db, o.uid, auj, 'entraineur', jour,
        `Location de ta ${nomEq} touchée en entier (${detail}) : ${fmt(mensuel)} fers / mois`, null, `ent-presta-${cle}-${o.uid}-${auj}`));
    }
  }
  // Entraîneurs avec boxes sans piste achetée : ils paient chaque jour leur part
  // normale entière de location de piste (500 fers/mois), à partir d'aujourd'hui,
  // sans rétroactivité. Ceux qui ont coché « Louer la piste » paient via leurs
  // charges mensuelles, premier mois déjà dans le montant de suite.
  for (const st of structs) {
    if ((st.boxes || 0) > 0 && equipementStructure(configStructure(st), 'piste') === 'sans' && (!st.cree || st.cree <= auj)) {
      ops.push(...mouv(db, st.uid, auj, 'entraineur', -PRESTATAIRE_LOYERS.piste * 12 / 365,
        'Location de la piste du prestataire, part normale entière : 500 fers / mois', null, `ent-locataire-piste-${st.uid}-${auj}`));
    }
  }
  if (ops.length) await db.batch(ops);
  return ops.length;
}
export async function marchePrestataires(db, uid) {
  const out = {};
  let structs = [];
  try { structs = (await db.prepare('SELECT uid, config, boxes, cree FROM ec_entraineurs').all()).results || []; } catch (e) {}
  for (const cle of Object.keys(PRESTATAIRE_LOYERS)) {
    const loyer = PRESTATAIRE_LOYERS[cle];
    const proprietaires = structs.filter((st) => equipementStructure(configStructure(st), cle) === 'acheter');
    const locataires = structs.filter((st) => locatairePrestataire(st, cle) && st.uid !== uid);
    const deja = proprietaires.some((st) => st.uid === uid);
    const mensuelEstime = revenuPrestataireMensuel(cle, locataires.length);
    out[cle] = { loyer, proprietaires: proprietaires.length, locataires: locataires.length, dejaProprietaire: deja,
      baseVirtuelle: PRESTATAIRE_BASE_VIRTUELLE,
      mensuelEstime, quotidienEstime: Math.round(mensuelEstime * 12 / 365 * 10) / 10,
      parLocataireMensuel: loyer };
  }
  return out;
}
export async function etatEntraineur(db, uid) {
  try { await reglerRevenusPrestataires(db); } catch (e) {} // revenu prestataire du jour, dès l'achat
  const j = await db.prepare('SELECT nom, tresor, tresor_c FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return null;
  const chevaux = (await db.prepare(`SELECT c.id, c.nom, c.fam, c.pays, c.entr, c.carriere, c.prix, p.nb FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.id`).bind(uid).all()).results || [];
  let gparts = 0; try { gparts = ((await db.prepare('SELECT COALESCE(SUM(paye),0) v FROM ec_gparts WHERE uid = ?').bind(uid).first()) || {}).v || 0; } catch (e) {}
  const valeurs = await Promise.all(chevaux.map(async (c) => {
    c.pension = c.carriere ? 0 : pensionDe(c.entr);
    try { const fe = await db.prepare('SELECT entr FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(c.pays, c.fam, c.nom).first(); c.entraineur = (fe && fe.entr) || ''; } catch (e) { c.entraineur = ''; }
    try { const pr = await db.prepare("SELECT jour, hippo FROM al_partants WHERE UPPER(cheval) = UPPER(?) AND jour >= ? AND np = 0 AND place IS NULL ORDER BY jour, heure LIMIT 1").bind(c.nom, jourParis(0)).first(); c.prochaine = pr ? { jour: pr.jour, hippo: pr.hippo } : null; } catch (e) { c.prochaine = null; }
    try { return Math.round((await valeurDuJour(db, c)) * c.nb / PARTS); } catch (e) { return Math.round((c.prix || 0) * c.nb / PARTS); }
  }));
  const fortune = j.tresor + (j.tresor_c || 0) + valeurs.reduce((t, v) => t + v, 0) + gparts;
  let structure = null;
  try { const st = await db.prepare('SELECT config, boxes, mensuel, suite, gain, cree FROM ec_entraineurs WHERE uid = ?').bind(uid).first();
    if (st) structure = { ...st, config: JSON.parse(st.config) }; } catch (e) {}
  return { nom: j.nom, tresor: j.tresor, fortune, seuilPermis: seuilPermis(), structure, prestataires: await marchePrestataires(db, uid), chevaux: chevaux.map((c) => ({ nom: c.nom, fam: c.fam, entraineur: c.entraineur, carriere: c.carriere, pension: c.pension, prochaine: c.prochaine })) };
}


// ===== Module Entraîneur en ligne (02/01/2027, Bruno) =====
// Étape 1 fonctionnelle : boxes, matériel de base, piste et matériel spécifique,
// chaque chose à louer ou à acheter séparément. Prix recalculés côté serveur,
// permis dès le seuil en vigueur, solde vérifié avant débit, une seule structure
// active par joueur et un seul débit du montant de suite (clé de mouvement unique).
export const ENTRAINEUR_SPECS = {
  'terrain-et-paddocks': { nom: 'Terrain et paddocks', gain: 13.5, location: 400, prix: 40000 },
  'entretien-des-installations': { nom: 'Entretien des installations', gain: 4.5, location: 500, prix: 45000 },
  'securite-renforcee': { nom: 'Sécurité renforcée', gain: 4.5, location: 200, prix: 12000 },
  'marcheur': { nom: 'Marcheur', gain: 13.5, location: 300, prix: 18000 },
  'rond-de-longe': { nom: 'Rond de longe', gain: 9, location: 200, prix: 12000 },
  'pack-performance': { nom: 'Pack performance', gain: 18, location: 700, prix: 60000 },
  'sulky-de-course': { nom: 'Sulky de course', gain: 4.5, location: 150, prix: 6000 },
  'materiel-galop-complet': { nom: 'Matériel galop complet', gain: 4.5, location: 150, prix: 6000 },
  'van-de-transport': { nom: 'Van de transport', gain: 4.5, location: 600, prix: 45000 },
  'douche-chaude-et-aire-de-pansage': { nom: 'Douche chaude et aire de pansage', gain: 4.5, location: 100, prix: 8000 },
  'sellerie-complete': { nom: 'Sellerie complète', gain: 4.5, location: 250, prix: 15000 },
  'bureau-et-suivi-des-chevaux': { nom: 'Bureau et suivi des chevaux', gain: 4.5, location: 150, prix: 8000 },
};
export function prixStructureEntraineur(d = {}) {
  const boxesBrut = parseInt(d.boxes, 10);
  const boxes = Math.max(0, Math.min(12, Number.isNaN(boxesBrut) ? 0 : boxesBrut));
  const modeBox = boxes === 0 ? 'sans' : (d.modeBox === 'achat' ? 'achat' : d.modeBox === 'location' ? 'location' : 'sans');
  const materiel = ['louer', 'acheter'].includes(d.materiel) ? d.materiel : 'sans';
  const piste = ['louer', 'acheter'].includes(d.piste) ? d.piste : 'sans';
  const specs = [];
  const vues = new Set();
  for (const x of (Array.isArray(d.specs) ? d.specs : [])) {
    const cle = String((x && x.cle) || ''), mode = x && x.mode;
    if (!ENTRAINEUR_SPECS[cle] || vues.has(cle) || !['louer', 'acheter'].includes(mode)) continue;
    vues.add(cle); specs.push({ cle, mode });
  }
  const matLoc = materiel === 'louer' ? 330 + 100 * boxes : 0;
  const matAch = materiel === 'acheter' ? 11600 + 3500 * boxes : 0;
  // Boxes sans piste achetée : location automatique de la piste du prestataire,
  // part normale entière de 500 fers/mois débitée chaque jour (reglerRevenusPrestataires),
  // touchée en entier par le propriétaire. Pas de premier mois dans le montant de suite.
  const pisteLoc = piste === 'louer' ? 500 : 0;
  const pisteAch = piste === 'acheter' ? 50000 : 0;
  let specLoc = 0, specAch = 0, gain = 0;
  for (const x of specs) { const c = ENTRAINEUR_SPECS[x.cle]; gain += c.gain; if (x.mode === 'louer') specLoc += c.location; else specAch += c.prix; }
  gain = Math.min(90, gain);
  const salaries = boxes <= 10 ? 0 : Math.ceil((boxes - 10) / 5);
  const coutSalaries = salaries * 3500;
  const mensuel = (modeBox === 'location' ? 750 * boxes : 0) + matLoc + pisteLoc + specLoc + coutSalaries;
  const suite = (modeBox === 'location' ? 3000 * boxes : modeBox === 'achat' ? 15000 * boxes : 0) + matLoc + matAch + pisteLoc + pisteAch + specLoc + specAch + coutSalaries;
  const revenuPiste = 0; // revenu prestataire calculé par marchePrestataires (base virtuelle + locataires)
  const marcheur = specs.find((x) => x.cle === 'marcheur');
  const loyersPotentiels = { piste: piste === 'acheter' ? PRESTATAIRE_LOYERS.piste : 0, marcheur: marcheur && marcheur.mode === 'acheter' ? PRESTATAIRE_LOYERS.marcheur : 0 };
  return { boxes, modeBox, materiel, piste, specs, salaries, mensuel, suite, gain, revenuPiste, loyersPotentiels, netMensuel: mensuel };
}

// 02/01/2027 (Bruno) : ajout à une structure déjà active. Exemple : piste déjà
// achetée seule, puis simulation de boxes : la piste est reconnue, jamais repayée,
// aucun loyer de piste à payer, revenus prestataire conservés. Seuls les nouveaux
// boxes, le nouveau matériel et les nouveaux équipements sont débités, une fois.
export function prixAjoutStructureEntraineur(existante, d = {}) {
  const cfg = configStructure(existante);
  const boxesExist = existante.boxes || 0;
  const brut = parseInt(d.boxes, 10);
  const boxesAjout = Math.max(0, Math.min(12 - boxesExist, Number.isNaN(brut) ? 0 : brut));
  const boxes = boxesExist + boxesAjout;
  const modeBoxAjout = boxesAjout === 0 ? 'sans' : (d.modeBox === 'achat' ? 'achat' : d.modeBox === 'location' ? 'location' : 'sans');
  const materielExist = cfg.materiel || 'sans';
  const materielChoisi = ['louer', 'acheter'].includes(d.materiel) ? d.materiel : 'sans';
  const pisteExist = cfg.piste || 'sans';
  const pisteChoisie = ['louer', 'acheter'].includes(d.piste) ? d.piste : 'sans';
  const specsExist = Array.isArray(cfg.specs) ? cfg.specs : [];
  const specsMap = new Map(specsExist.map((x) => [x.cle, x.mode]));
  const specsChoisis = [];
  const vues = new Set();
  for (const x of (Array.isArray(d.specs) ? d.specs : [])) {
    const cle = String((x && x.cle) || ''), mode = x && x.mode;
    if (!ENTRAINEUR_SPECS[cle] || vues.has(cle) || !['louer', 'acheter'].includes(mode)) continue;
    vues.add(cle); specsChoisis.push({ cle, mode });
  }
  let suite = 0, mensuelPositif = 0, mensuelReduction = 0;
  // Boxes ajoutés
  if (modeBoxAjout === 'location') { suite += 3000 * boxesAjout; mensuelPositif += 750 * boxesAjout; }
  if (modeBoxAjout === 'achat') suite += 15000 * boxesAjout;
  // Matériel de base : déjà là = jamais repayé, seul l'équipement des nouveaux
  // boxes s'ajoute ; nouveau matériel = prix selon le total de boxes ;
  // passage location -> achat = achat complet, location arrêtée ensuite.
  let materiel = materielExist;
  if (materielExist === 'louer' && materielChoisi === 'acheter') {
    suite += 11600 + 3500 * boxes; mensuelReduction += 330 + 100 * boxesExist; materiel = 'acheter';
  } else if (materielExist === 'louer') {
    suite += 100 * boxesAjout; mensuelPositif += 100 * boxesAjout;
  } else if (materielExist === 'acheter') {
    suite += 3500 * boxesAjout;
  } else if (materielChoisi === 'louer') {
    const m = 330 + 100 * boxes; suite += m; mensuelPositif += m; materiel = 'louer';
  } else if (materielChoisi === 'acheter') {
    suite += 11600 + 3500 * boxes; materiel = 'acheter';
  }
  // Piste : déjà achetée = conservée, 0 à repayer, 0 loyer, revenus prestataire
  // inchangés. Louée -> achetée = 50 000 et location arrêtée. Nouvelle = prix normal.
  let piste = pisteExist;
  if (pisteExist === 'acheter') piste = 'acheter';
  else if (pisteExist === 'louer' && pisteChoisie === 'acheter') { suite += 50000; mensuelReduction += 500; piste = 'acheter'; }
  else if (pisteExist === 'sans' && pisteChoisie === 'acheter') { suite += 50000; piste = 'acheter'; }
  else if (pisteExist === 'sans' && pisteChoisie === 'louer') { suite += 500; mensuelPositif += 500; piste = 'louer'; }
  // Matériel spécifique : déjà là = jamais repayé ni gain compté deux fois ;
  // location -> achat = prix d'achat et location arrêtée ; nouveau = prix normal.
  const specs = specsExist.map((x) => ({ cle: x.cle, mode: x.mode }));
  for (const x of specsChoisis) {
    const c = ENTRAINEUR_SPECS[x.cle], deja = specsMap.get(x.cle);
    if (deja === 'acheter') continue;
    if (deja === 'louer' && x.mode === 'acheter') {
      suite += c.prix; mensuelReduction += c.location;
      specs.find((y) => y.cle === x.cle).mode = 'acheter';
    } else if (!deja) {
      if (x.mode === 'louer') { suite += c.location; mensuelPositif += c.location; } else suite += c.prix;
      specs.push({ cle: x.cle, mode: x.mode });
    }
  }
  const gain = Math.min(90, specs.reduce((t, x) => t + (ENTRAINEUR_SPECS[x.cle] ? ENTRAINEUR_SPECS[x.cle].gain : 0), 0));
  const salariesExist = boxesExist <= 10 ? 0 : Math.ceil((boxesExist - 10) / 5);
  const salaries = boxes <= 10 ? 0 : Math.ceil((boxes - 10) / 5);
  const salariesAjout = Math.max(0, salaries - salariesExist);
  suite += salariesAjout * 3500; mensuelPositif += salariesAjout * 3500;
  const mensuelDelta = mensuelPositif - mensuelReduction;
  const mensuel = Math.max(0, (existante.mensuel || 0) + mensuelDelta);
  const marcheur = specs.find((x) => x.cle === 'marcheur');
  const loyersPotentiels = { piste: piste === 'acheter' ? PRESTATAIRE_LOYERS.piste : 0,
    marcheur: marcheur && marcheur.mode === 'acheter' ? PRESTATAIRE_LOYERS.marcheur : 0 };
  const modeBox = boxesAjout === 0 ? (cfg.modeBox || 'sans')
    : (boxesExist === 0 || cfg.modeBox === modeBoxAjout ? modeBoxAjout : 'mixte');
  return { boxes, boxesAjout, modeBox, modeBoxAjout, materiel, piste, specs, salaries,
    mensuel, mensuelDelta, mensuelPositif, mensuelReduction, suite, gain, loyersPotentiels };
}

export async function validerStructureEntraineur(db, uid, d = {}) {
  const j = await db.prepare('SELECT nom, tresor, bloque FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d’abord votre écurie pour devenir entraîneur.' };
  if (j.bloque) return { erreur: 'Compte bloqué.' };
  let existante = null;
  try { existante = await db.prepare('SELECT config, boxes, mensuel, suite, gain, cree, depuis FROM ec_entraineurs WHERE uid = ?').bind(uid).first(); } catch (e) {}
  if (existante) {
    // Ajout à la structure active : ce qui est déjà là (piste achetée comprise)
    // n'est jamais repayé, seuls les nouveaux éléments sont débités, une fois.
    const cfgExist = configStructure(existante);
    const cleAjout = String(d.cleAjout || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 60);
    if (cleAjout) {
      const deja = await db.prepare('SELECT id FROM ec_mouv WHERE cle = ?').bind(`ent-ajout-${uid}-${cleAjout}`).first();
      if (deja) return { erreur: 'Cet ajout est déjà validé : il ne sera pas débité une deuxième fois.',
        structure: { ...existante, config: cfgExist }, tresor: j.tresor };
    }
    const p = prixAjoutStructureEntraineur(existante, d);
    if (p.boxesAjout > 0 && p.modeBoxAjout === 'sans') return { erreur: 'Choisis Louer les boxes ou Acheter l’écurie pour les boxes à ajouter, ou mets 0 box à ajouter.',
      structure: { ...existante, config: cfgExist }, tresor: j.tresor };
    if (p.suite <= 0) return { erreur: cfgExist.piste === 'acheter'
        ? 'Ta piste déjà achetée est bien reconnue et conservée, sans rien à repayer. Coche des boxes ou du matériel à ajouter pour valider un ajout.'
        : 'Coche des boxes ou du matériel à ajouter à ta structure : ce qui est déjà là ne sera pas repayé.',
      structure: { ...existante, config: cfgExist }, tresor: j.tresor };
    if (j.tresor < p.suite) return { erreur: `Solde insuffisant : cet ajout coûte ${fmt(p.suite)} fers de suite, il te reste ${fmt(j.tresor)} fers. Ta structure actuelle, piste comprise, reste inchangée.`,
      structure: { ...existante, config: cfgExist }, tresor: j.tresor };
    const auj = jourParis(0);
    const debutInitial = new Date(Date.parse(existante.cree + 'T12:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
    const composantes = Array.isArray(cfgExist.composantes) && cfgExist.composantes.length
      ? cfgExist.composantes.map((c) => ({ ...c }))
      : [{ mensuel: existante.mensuel || 0, debut: debutInitial, depuis: existante.depuis || existante.cree }];
    if (p.mensuelPositif > 0) {
      const debut = new Date(Date.parse(auj + 'T12:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
      composantes.push({ mensuel: p.mensuelPositif, debut, depuis: debut });
    }
    if (p.mensuelReduction > 0) {
      const debut = auj > debutInitial ? auj : debutInitial;
      composantes.push({ mensuel: -p.mensuelReduction, debut, depuis: debut });
    }
    const config = { ...cfgExist, modeBox: p.modeBox, materiel: p.materiel, piste: p.piste, specs: p.specs,
      salaries: p.salaries, loyersPotentiels: p.loyersPotentiels, composantes,
      ajouts: [...(Array.isArray(cfgExist.ajouts) ? cfgExist.ajouts : []),
        { cle: cleAjout || auj, jour: auj, boxesAjout: p.boxesAjout, suite: p.suite, mensuelDelta: p.mensuelDelta }] };
    const suiteTotale = (existante.suite || 0) + p.suite;
    const cleMouv = cleAjout ? `ent-ajout-${uid}-${cleAjout}` : `ent-ajout-${uid}-${auj}-${suiteTotale}`;
    // Mise à jour conditionnelle + débit dans le même lot : un double clic ou un
    // renvoi ne peut ni ajouter deux fois ni débiter deux fois.
    await db.batch([
      db.prepare('UPDATE ec_entraineurs SET config = ?, boxes = ?, mensuel = ?, suite = ?, gain = ? WHERE uid = ? AND config = ? AND boxes = ?')
        .bind(JSON.stringify(config), p.boxes, p.mensuel, suiteTotale, p.gain, uid, existante.config, existante.boxes),
      db.prepare(`INSERT OR IGNORE INTO ec_mouv (uid, jour, type, montant, libelle, cheval, cle)
        SELECT ?, ?, 'entraineur', ?, ?, NULL, ? WHERE changes() > 0`)
        .bind(uid, auj, -p.suite,
          `Ajout à la structure d’entraîneur : ${p.boxesAjout} box${p.boxesAjout > 1 ? 'es' : ''} ajouté${p.boxesAjout > 1 ? 's' : ''}${cfgExist.piste === 'acheter' ? ', piste déjà achetée conservée sans rien repayer, revenus prestataire inchangés' : ''}, ${fmt(p.mensuel)} fers / mois de charges ensuite`,
          cleMouv),
      db.prepare('UPDATE ec_joueurs SET tresor = tresor + ? WHERE uid = ? AND changes() > 0').bind(-p.suite, uid),
    ]);
    const stApres = await db.prepare('SELECT config, boxes, mensuel, suite, gain, cree FROM ec_entraineurs WHERE uid = ?').bind(uid).first();
    const mouvApres = await db.prepare('SELECT id FROM ec_mouv WHERE cle = ?').bind(cleMouv).first();
    if (!mouvApres) return { erreur: 'Cet ajout est déjà validé : il ne sera pas débité une deuxième fois.',
      structure: stApres ? { ...stApres, config: JSON.parse(stApres.config) } : { ...existante, config: cfgExist }, tresor: j.tresor };
    try { await reglerRevenusPrestataires(db, auj); } catch (e) {}
    const apres = await db.prepare('SELECT tresor FROM ec_joueurs WHERE uid = ?').bind(uid).first();
    try { await fil(db, 'ecurie', `🏠 ${j.nom} agrandit sa structure d’entraîneur : ${p.boxes} box${p.boxes > 1 ? 'es' : ''}${p.piste === 'acheter' ? ' et sa piste de 1 500 m' : ''}`); } catch (e) {}
    return { ok: true, ajout: true, ajoutSuite: p.suite, tresor: apres ? apres.tresor : j.tresor - p.suite,
      structure: { config, boxes: p.boxes, mensuel: p.mensuel, suite: suiteTotale, gain: p.gain, cree: existante.cree } };
  }
  const etat = await etatEntraineur(db, uid);
  const seuil = seuilPermis();
  if (!etat || etat.fortune < seuil) return { erreur: `Permis d’entraîner : il faut ${fmt(seuil)} fers de fortune globale. Ta fortune actuelle : ${fmt(etat ? etat.fortune : 0)} fers.` };
  const p = prixStructureEntraineur(d);
  if (p.boxes > 0 && p.modeBox === 'sans') return { erreur: 'Choisis Louer les boxes ou Acheter l’écurie, ou mets 0 box pour prendre seulement la piste ou le matériel.' };
  if (p.suite <= 0) return { erreur: 'Choisis au moins une chose : par exemple 0 box, sans matériel, et Acheter la piste seule.' };
  if (j.tresor < p.suite) return { erreur: `Solde insuffisant : ce choix coûte ${fmt(p.suite)} fers de suite, il te reste ${fmt(j.tresor)} fers. Réduis les boxes ou le matériel.` };
  const auj = jourParis(0);
  const debutCharges = new Date(Date.parse(auj + 'T12:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
  const config = { modeBox: p.modeBox, materiel: p.materiel, piste: p.piste, specs: p.specs, salaries: p.salaries, loyersPotentiels: p.loyersPotentiels,
    composantes: [{ mensuel: p.mensuel, debut: debutCharges, depuis: debutCharges }], ajouts: [] };
  try {
    await db.prepare('INSERT INTO ec_entraineurs (uid, config, boxes, mensuel, suite, gain, cree, depuis) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(uid, JSON.stringify(config), p.boxes, p.mensuel, p.suite, p.gain, auj, auj).run();
  } catch (e) {
    const st = await db.prepare('SELECT config, boxes, mensuel, suite, gain, cree FROM ec_entraineurs WHERE uid = ?').bind(uid).first();
    return { erreur: 'Ta structure d’entraîneur est déjà active : elle ne sera pas débitée une deuxième fois.',
      structure: st ? { ...st, config: JSON.parse(st.config) } : null, tresor: j.tresor };
  }
  await db.batch(mouv(db, uid, auj, 'entraineur', -p.suite,
    `Structure d’entraîneur validée : ${p.boxes} box${p.boxes > 1 ? 'es' : ''}${p.piste === 'acheter' ? ', piste achetée (prestataire : loyers payés par les entraîneurs locataires)' : ''}, ${fmt(p.mensuel)} fers / mois de charges ensuite`, null, 'ent-structure-' + uid));
  // Dès aujourd'hui, l'équipement acheté travaille : revenu prestataire du jour
  // crédité tout de suite (base virtuelle d'une location normale, loyer entier
  // par locataire réel, jamais divisé entre propriétaires).
  try { await reglerRevenusPrestataires(db, auj); } catch (e) {}
  const apres = await db.prepare('SELECT tresor FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  try { await fil(db, 'ecurie', `🏠 ${j.nom} ouvre sa structure d’entraîneur : ${p.boxes} box${p.boxes > 1 ? 'es' : ''}${p.boxes === 0 && p.piste === 'acheter' ? ' et une piste de 1 500 m' : ''}`); } catch (e) {}
  return { ok: true, ajoutSuite: p.suite, tresor: apres ? apres.tresor : j.tresor - p.suite,
    structure: { config, boxes: p.boxes, mensuel: p.mensuel, suite: p.suite, gain: p.gain, cree: auj } };
}

// 25/12/2026 (Bruno) : la fiche publique d'une écurie. L'économie du jeu est visible pour tout un chacun :
// solde, dette, fortune, chevaux, parts, prix d'achat, gains virtuels, comme un classement vivant.
// Seules les données personnelles hors jeu (e-mail, mot de passe, messagerie) restent privées :
// elles ne sont jamais lues ici. Recherche par nom d'écurie ou par pseudo du joueur.
export async function ficheEcurie(db, q) {
  const nom = String(q || '').trim().slice(0, 60);
  if (!nom) return null;
  const j = await db.prepare(`SELECT e.*, u.pseudo FROM ec_joueurs e LEFT JOIN users u ON u.id = e.uid
    WHERE e.bloque = 0 AND (e.nom = ? COLLATE NOCASE OR u.pseudo = ? COLLATE NOCASE)
    ORDER BY (e.nom = ? COLLATE NOCASE) DESC LIMIT 1`).bind(nom, nom, nom).first();
  if (!j) return null;
  const uid = j.uid;
  const chevaux = (await db.prepare(`SELECT c.*, p.nb FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
    WHERE p.uid = ? AND c.etat = 'actif' ORDER BY c.id`).bind(uid).all()).results || [];
  const out = [];
  for (const c of chevaux) {
    const fe = await db.prepare('SELECT entr FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(c.pays, c.fam, c.nom).first();
    let entraineur = (fe && fe.entr) || '';
    if (!fe && c.fam === 'Trot') { const qq = await qualifieDe(db, c.nom); if (qq) entraineur = qq.entr; }
    const dc = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ?').bind(c.nom).first();
    const derniere = (dc && dc.j) || null;
    const auPre = !c.carriere && auPreLe(c, derniere, jourParis(0));
    const r = await db.prepare("SELECT COALESCE(SUM(montant), 0) s FROM ec_mouv WHERE uid = ? AND cheval = ? AND type IN ('gain','course')").bind(uid, c.id).first();
    const ach = await db.prepare("SELECT MIN(jour) j, COALESCE(SUM(-montant), 0) s FROM ec_mouv WHERE uid = ? AND cheval = ? AND type = 'achat'").bind(uid, c.id).first();
    const valeur = await valeurDuJour(db, c);
    const associes = ((await db.prepare('SELECT COUNT(*) n FROM ec_parts WHERE cheval = ?').bind(c.id).first()) || {}).n || 1;
    const annonce = await db.prepare("SELECT prix, cree FROM ec_annonces WHERE cheval = ? AND uid = ? AND etat = 'ouverte'").bind(c.id, uid).first();
    let prochaine = null;
    try {
      const pr = await db.prepare("SELECT jour, r, c, hippo, heure, prix FROM al_partants WHERE UPPER(cheval) = UPPER(?) AND jour >= ? AND np = 0 AND place IS NULL ORDER BY jour, heure LIMIT 1").bind(c.nom, jourParis(0)).first();
      if (pr) prochaine = { jour: pr.jour, reunion: pr.r, course: pr.c, hippo: pr.hippo, heure: pr.heure, prix: pr.prix };
    } catch (e) { /* partants pas encore lus */ }
    out.push({ id: c.id, nom: c.nom, fam: c.fam, pays: c.pays, nb: c.nb, parts: PARTS,
      prix: c.prix, paye: (ach && ach.s) || Math.round(c.prix * c.nb / PARTS),
      depuis: (ach && ach.j) || c.achete, valeur, valeurPart: Math.round(valeur * c.nb / PARTS),
      gagne: (r && r.s) || 0, entraineur, entrId: await idEntraineur(db, c.nom, entraineur),
      pension: c.carriere ? 0 : (auPre ? PENSIONS.pre : pensionDe(c.entr)),
      auPre: !!auPre, carriere: !!c.carriere, derniere, prochaine, associes,
      annonce: annonce ? { prix: annonce.prix, cree: annonce.cree } : null });
  }
  // écuries de groupe : fondée par ce joueur, et parts détenues dans celles des autres
  let groupe = null, gparts = [];
  try {
    groupe = await db.prepare('SELECT id, nom, casaque, cree, nb_parts, a_vendre, prix_part, pension_part, ouvert FROM ec_groupes WHERE uid = ?').bind(uid).first();
    if (groupe) groupe = { ...groupe, casaque: groupe.casaque ? JSON.parse(groupe.casaque) : null };
    gparts = ((await db.prepare(`SELECT g.nom, p.nb, p.paye, g.nb_parts, j.nom fondateur FROM ec_gparts p
      JOIN ec_groupes g ON g.id = p.groupe JOIN ec_joueurs j ON j.uid = g.uid WHERE p.uid = ? ORDER BY g.id`).bind(uid).all()).results || []);
  } catch (e) { /* groupes pas encore ouverts */ }
  // droits d'éleveur détenus
  let droits = [];
  try {
    droits = ((await db.prepare("SELECT fam, nom, prix, acquis, annonce FROM ec_droits WHERE uid = ? AND etat = 'actif' ORDER BY id").bind(uid).all()).results || []);
  } catch (e) { /* */ }
  // comptes rendus validés (publics, comme sur la fiche du cheval)
  const recits = ((await db.prepare(`SELECT r.jour, r.reunion, r.course, r.texte, c.nom cheval, c.fam FROM ec_recits r
    JOIN ec_chevaux c ON c.id = r.cheval WHERE r.uid = ? AND r.statut = 'valide' ORDER BY r.jour DESC, r.id DESC LIMIT 20`).bind(uid).all()).results || []);
  // fortune et rang, comme le classement patrimoine
  let fortune = null, rang = null, nbJoueurs = null;
  try {
    const C = await classements(db);
    fortune = C.fortunes ? C.fortunes[uid] : null;
    const i = (C.patrimoine || []).findIndex((x) => x.nom === j.nom);
    if (i >= 0) rang = i + 1;
  } catch (e) { /* */ }
  if (fortune == null) fortune = j.tresor + (j.tresor_c || 0) + out.reduce((t, c) => t + c.valeurPart, 0) + gparts.reduce((t, g) => t + (g.paye || 0), 0);
  try { nbJoueurs = ((await db.prepare('SELECT COUNT(*) n FROM ec_joueurs WHERE bloque = 0').first()) || {}).n || null; } catch (e) { /* */ }
  const gr = gradeDe(fortune);
  const gains = out.reduce((t, c) => t + c.gagne, 0);
  return { nom: j.nom, pseudo: j.pseudo || null, casaque: j.casaque ? JSON.parse(j.casaque) : null, cree: j.cree,
    tresor: j.tresor, tresorC: j.tresor_c || 0, dette: j.tresor < 0 ? -j.tresor : 0,
    creditFin: j.tresor < 0 && j.credit ? finCredit(j.credit) : null,
    fortune, rang, nbJoueurs, grade: { cle: gr.cle, nom: gr.nom, couleur: gr.couleur },
    chevaux: out, gains, groupe, gparts, droits, recits, capacite: await capaciteDe(db, uid, fortune) };
}

// Achat : un cheval entier (10 parts) ou des parts. Le premier acheteur fixe l'entraîneur ; les suivants rejoignent le cheval.
// 20/12/2026 (Bruno) : on n'achète pas un cheval qui a déjà couru aujourd'hui (on connaîtrait son résultat) : achat possible
// dès le lendemain. Les achats faits le jour de l'ouverture avant cette règle restent payés (erreur de début de jeu).
const MSG_COURU = (n) => `${capN(n)} a déjà couru aujourd'hui : il pourra être acheté demain (on n'achète pas un cheval dont on connaît déjà le résultat).`;
export async function aCouruAujourdhui(db, noms) {
  const L = [...new Set((noms || []).map((x) => String(x || '').toUpperCase().trim()).filter(Boolean))];
  if (!L.length) return null;
  const auj = jourParis(0), q = L.map(() => '?').join(',');
  try { const r = await db.prepare(`SELECT cheval FROM al_partants WHERE jour = ? AND np = 0 AND heure IS NOT NULL AND heure < ? AND UPPER(cheval) IN (${q}) LIMIT 1`).bind(auj, Date.now(), ...L).first(); if (r) return r.cheval; } catch (e) { /* table absente */ }
  try { const r = await db.prepare(`SELECT cheval FROM an_partants WHERE jour = ? AND UPPER(cheval) IN (${q}) LIMIT 1`).bind(auj, ...L).first(); if (r) return r.cheval; } catch (e) { /* */ }
  return null;
}

export async function acheter(db, uid, { nom, fam, parts = PARTS }) {
  const auj = jourParis(0);
  parts = Math.max(1, Math.min(PARTS, parseInt(parts, 10) || PARTS));
  fam = fam === 'Galop' ? 'Galop' : 'Trot';
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués tant que le crédit de l\'entraîneur n\'est pas réglé.' };
  const nomU = String(nom || '').toUpperCase().trim();
  const f0 = await db.prepare("SELECT * FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND nom = ?").bind(fam, nomU).first();
  const fq = !f0 && fam === 'Trot' ? await qualifieDe(db, nomU) : null;   // poulain qualifié qui n'a pas encore couru
  if (!f0 && !fq) return { erreur: 'Cheval introuvable.' };
  const f = f0 ? await ficheAJour(db, f0) : fq;
  if (await aCouruAujourdhui(db, [f.nom])) return { erreur: MSG_COURU(f.nom) };
  let c = await db.prepare("SELECT * FROM ec_chevaux WHERE etat = 'actif' AND pays = 'FR' AND fam = ? AND nom = ?").bind(fam, f.nom).first();
  let prix;
  if (c) {
    const dejaMoi = await db.prepare('SELECT nb FROM ec_parts WHERE cheval = ? AND uid = ?').bind(c.id, uid).first();
    const pris = ((await db.prepare('SELECT COALESCE(SUM(nb),0) n FROM ec_parts WHERE cheval = ?').bind(c.id).first()) || {}).n || 0;
    if (parts > PARTS - pris) return { erreur: `Il ne reste que ${PARTS - pris} part(s) sur ce cheval.` };
    if (!dejaMoi) { const ec = await erreurCapacite(db, uid, fam); if (ec) return { erreur: ec }; }
    prix = c.prix;
  } else {
    const ec = await erreurCapacite(db, uid, fam); if (ec) return { erreur: ec };
    prix = await prixDe(db, f);
  }
  const entr = c ? c.entr : categorie(f);
  const cout = Math.round(prix * parts / PARTS);
  if (cout > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(cout)} fers, vous avez ${fmt(j.tresor)} fers.` };
  // on garde au moins 3 mois de frais d'avance, comme un vrai propriétaire prudent
  if (!c) {
    const r = await db.prepare("INSERT INTO ec_chevaux (pays, fam, nom, prix, entr, achete, depuis) VALUES ('FR', ?, ?, ?, ?, ?, ?)").bind(fam, f.nom, prix, entr, auj, auj).run();
    c = { id: r.meta.last_row_id, nom: f.nom };
  }
  await db.batch([
    db.prepare('INSERT INTO ec_parts (cheval, uid, nb) VALUES (?, ?, ?) ON CONFLICT(cheval, uid) DO UPDATE SET nb = nb + excluded.nb').bind(c.id, uid, parts),
    ...mouv(db, uid, auj, 'achat', -cout, `Achat de ${parts === PARTS ? 'tout le cheval' : parts + ' part' + (parts > 1 ? 's' : '') + ' sur 10'} · ${f.nom}`, c.id, `a-${c.id}-${uid}-${Date.now()}`),
  ]);
  await fil(db, 'achat', `🛒 ${j.nom} achète ${parts === PARTS ? capN(f.nom) + ' (cheval entier)' : parts + ' part' + (parts > 1 ? 's' : '') + ' de ' + capN(f.nom)} pour ${fmt(cout)} fers`, { cheval: f.nom, fam });
  return { ok: true, cout, prix };
}

// Valeur du jour d'un cheval entier (il peut avoir pris ou perdu de la valeur depuis l'achat)
export async function valeurDuJour(db, c) {
  const f = await db.prepare('SELECT * FROM ch_fiches WHERE pays = ? AND fam = ? AND nom = ?').bind(c.pays, c.fam, c.nom).first();
  if (f) return prixDe(db, await ficheAJour(db, f));
  const q = c.fam === 'Trot' ? await qualifieDe(db, c.nom) : null;   // qualifié qui n'a pas encore couru
  return q ? prixDe(db, q) : c.prix;
}
const partsTxt = (nb) => (nb === PARTS ? 'tout le cheval' : nb + ' part' + (nb > 1 ? 's' : ''));
const soldeOk = (db, uid) => db.prepare('UPDATE ec_joueurs SET credit = NULL, credit_int = NULL WHERE uid = ? AND tresor >= 0').bind(uid);

// 20/12/2026 (Bruno) : revente immédiate à la banque, à la moitié de la valeur du jour. Le cheval revient au marché à son vrai prix.
// force = rachat d'office au bout des 3 mois de crédit.
export async function vendreBanque(db, uid, idCheval, force = false) {
  const auj = jourParis(0);
  const p = await db.prepare('SELECT p.nb, c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ? AND c.etat = \'actif\'').bind(uid, idCheval).first();
  if (!p) return { erreur: 'Cheval introuvable dans votre écurie.' };
  if (await aActionnaires(db, p.groupe)) return { erreur: 'Ce cheval appartient à votre écurie de groupe, qui a des actionnaires : il ne peut pas être vendu.' };
  const recu = Math.round((await valeurDuJour(db, p)) * p.nb / PARTS / 2);
  const ops = [db.prepare('DELETE FROM ec_parts WHERE cheval = ? AND uid = ?').bind(idCheval, uid),
    db.prepare("UPDATE ec_annonces SET etat = 'retiree' WHERE cheval = ? AND uid = ? AND etat = 'ouverte'").bind(idCheval, uid),
    ...mouv(db, uid, auj, 'vente', recu, `${force ? 'Rachat d\'office par la banque (crédit de 3 mois dépassé)' : 'Revente à la banque'}, moitié du prix · ${partsTxt(p.nb)} · ${p.nom}`, idCheval, `v-${idCheval}-${uid}-${Date.now()}`),
    soldeOk(db, uid)];
  const reste = ((await db.prepare('SELECT COUNT(*) n FROM ec_parts WHERE cheval = ? AND uid <> ?').bind(idCheval, uid).first()) || {}).n || 0;
  if (!reste) ops.push(db.prepare("UPDATE ec_chevaux SET etat = 'vendu' WHERE id = ?").bind(idCheval));
  await db.batch(ops);
  await fil(db, 'banque', `🏦 ${await nomEcurie(db, uid)} ${force ? 'perd' : 'revend à la banque'} ${p.nb === PARTS ? capN(p.nom) : p.nb + ' part' + (p.nb > 1 ? 's' : '') + ' de ' + capN(p.nom)}${force ? ' : rachat d\'office par la banque' : ''} (${fmt(recu)} fers)`, { cheval: p.nom, fam: p.fam });
  return { ok: true, recu };
}
// ancien nom gardé (la revente passe désormais par la banque, à moitié prix)
export const vendre = vendreBanque;

// Annonce : le vendeur met toutes ses parts en vente au prix qu'il choisit ; il garde le cheval (et paie la pension) jusqu'à la vente
export async function annoncer(db, uid, idCheval, prix) {
  const p = await db.prepare('SELECT p.nb, c.nom, c.groupe FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ? AND c.etat = \'actif\'').bind(uid, idCheval).first();
  if (!p) return { erreur: 'Cheval introuvable dans votre écurie.' };
  if (p.groupe) return { erreur: 'Ce cheval est dans votre écurie de groupe : retirez-le d\'abord de l\'écurie de groupe pour le vendre.' };
  prix = Math.round(+prix || 0);
  if (!(prix >= 100) || prix > 5000000) return { erreur: 'Indiquez un prix entre 100 fers et 5 000 000 fers.' };
  await db.prepare(`INSERT INTO ec_annonces (cheval, uid, nb, prix, cree) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(cheval, uid) WHERE etat = 'ouverte' DO UPDATE SET prix = excluded.prix, nb = excluded.nb`).bind(idCheval, uid, p.nb, prix, jourParis(0)).run();
  await fil(db, 'annonce', `📢 ${await nomEcurie(db, uid)} met en vente ${p.nb === PARTS ? capN(p.nom) + ' (cheval entier)' : p.nb + ' part' + (p.nb > 1 ? 's' : '') + ' de ' + capN(p.nom)} à ${fmt(prix)} fers`, { cheval: p.nom });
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
    out.push({ ...x, pension: pre ? PENSIONS.pre : pensionDe(x.entr), auPre: pre, entrId: await idEntraineur(db, x.nom, x.entraineur) });
  }
  return out;
}
export async function acheterAnnonce(db, uid, idAnnonce) {
  const auj = jourParis(0);
  const a = await db.prepare(`SELECT a.*, c.nom, c.fam, c.etat cetat FROM ec_annonces a JOIN ec_chevaux c ON c.id = a.cheval WHERE a.id = ? AND a.etat = 'ouverte'`).bind(idAnnonce).first();
  if (!a || a.cetat !== 'actif') return { erreur: 'Cette annonce n\'est plus disponible.' };
  if (a.uid === uid) return { erreur: 'C\'est votre propre annonce.' };
  if (await aCouruAujourdhui(db, [a.nom])) return { erreur: MSG_COURU(a.nom) };
  const vend = await db.prepare('SELECT nb FROM ec_parts WHERE cheval = ? AND uid = ?').bind(a.cheval, a.uid).first();
  if (!vend || vend.nb !== a.nb) return { erreur: 'Cette annonce n\'est plus disponible.' };
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués tant que le crédit de l\'entraîneur n\'est pas réglé.' };
  if (a.prix > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(a.prix)} fers, vous avez ${fmt(j.tresor)} fers.` };
  const dejaMoi = await db.prepare('SELECT 1 FROM ec_parts WHERE cheval = ? AND uid = ?').bind(a.cheval, uid).first();
  if (!dejaMoi) { const ec = await erreurCapacite(db, uid, a.fam); if (ec) return { erreur: ec }; }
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
  await fil(db, 'vente', `🤝 ${j.nom} rachète ${a.nb === PARTS ? capN(a.nom) + ' (cheval entier)' : a.nb + ' part' + (a.nb > 1 ? 's' : '') + ' de ' + capN(a.nom)} à ${await nomEcurie(db, a.uid)} pour ${fmt(a.prix)} fers`, { cheval: a.nom });
  return { ok: true, cout: a.prix, nom: a.nom };
}

// Récits de course (20/12/2026) : un par propriétaire et par course courue depuis l'achat
export const RECIT_MAX = 600;
export async function ecrireRecit(db, uid, { cheval, jour, reunion, course, texte }) {
  const c = await db.prepare('SELECT c.* FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ?').bind(uid, parseInt(cheval, 10) || 0).first();
  if (!c) return { erreur: 'Cheval introuvable dans votre écurie.' };
  jour = String(jour || ''); reunion = parseInt(reunion, 10) || 0; course = parseInt(course, 10) || 0;
  let x = await db.prepare('SELECT 1 FROM an_partants WHERE cheval = ? AND jour = ? AND reunion = ? AND course = ? AND place IS NOT NULL AND jour >= substr(?, 1, 10)').bind(c.nom, jour, reunion, course, c.achete).first();
  if (!x) x = await db.prepare('SELECT 1 FROM an_partants WHERE UPPER(cheval) = ? AND jour = ? AND place IS NOT NULL AND jour >= substr(?, 1, 10)').bind(String(c.nom || '').toUpperCase(), jour, c.achete).first();
  if (!x) return { erreur: 'Course introuvable (seules les courses courues depuis votre achat peuvent être racontées).' };
  texte = String(texte || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, RECIT_MAX);
  if (texte && mots(texte) < RECIT_MOTS) return { erreur: `Votre compte rendu doit faire au moins ${RECIT_MOTS} mots (il en fait ${mots(texte)}).` };
  const entreeFiche = { jour, reunion, course, nom: c.nom, fam: c.fam };
  if (await ficheVerrouillee(db, uid, entreeFiche)) return { erreur: 'Cette fiche unique a déjà été validée : elle ne peut plus être modifiée.' };
  if (!texte) { await effacerFiche(db, uid, entreeFiche); return { ok: true, efface: true }; }
  await db.prepare(`INSERT INTO ec_recits (cheval, uid, jour, reunion, course, texte, cree) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cheval, uid, jour, reunion, course) DO UPDATE SET texte = excluded.texte, cree = excluded.cree, statut = 'attente'`).bind(c.id, uid, jour, reunion, course, texte, jourParis(0)).run();
  // un seul message par récit dans le fil (une correction met à jour le texte)
  const info = await db.prepare('SELECT hippo, place FROM an_partants WHERE cheval = ? AND jour = ? AND reunion = ? AND course = ?').bind(c.nom, jour, reunion, course).first();
  const tete = `✍️ ${await nomEcurie(db, uid)} raconte la course de ${capN(c.nom)}${info && info.hippo ? ' à ' + capN(info.hippo) : ''} le ${jour.split('-').reverse().slice(0, 2).join('/')}`;
  try {
    await db.prepare("INSERT INTO ec_fil (quand, type, texte, detail, cheval, fam, cle) VALUES (datetime('now'), 'recit', ?, ?, ?, ?, ?) ON CONFLICT(cle) DO UPDATE SET detail = excluded.detail")
      .bind(tete, texte, c.nom, c.fam, `rc-${c.id}-${uid}-${jour}-${reunion}-${course}`).run();
  } catch (e) {}
  const fiche = await synchroniserFiche(db, uid, entreeFiche, texte, 'attente');
  return { ok: true, fiche: fiche ? { contextes: fiche.contextes, primeTotale: fiche.primeTotale } : null };
}
export const RECIT_MOTS = 5, RECIT_PRIME = 400; // 31/12/2026 (Bruno) : 5 mots minimum partout, un cheval disqualifié se raconte en quelques mots
export const mots = (t) => String(t || '').replace(/<[^>]+>/g, ' ').split(/\s+/).filter((w) => /[A-Za-zÀ-ÿ0-9]/.test(w)).length;
// 21/12/2026 (Bruno) : 400 fers par compte rendu, après sa validation. UN SEUL compte rendu payé par cheval et par course :
// le premier écrit (si plusieurs propriétaires racontent la même course, les suivants sont publiés mais pas payés).
export async function recitsAValider(db) {
  // 01/01/2027 (Bruno : « je ne vois rien à valider ») : aucun compte rendu en attente ne doit
  // disparaître de l'Administration. Jointures externes (un cheval revendu ou une écurie absente
  // ne cache plus le récit) et tout statut qui n'est ni validé ni refusé compte comme en attente.
  return ((await db.prepare(`SELECT r.id, r.jour, r.reunion, r.course, r.texte, r.statut, r.paye, r.cree,
      COALESCE(j.nom, 'Écurie introuvable') ecurie, COALESCE(c.nom, 'Cheval introuvable') cheval,
      (SELECT COUNT(*) FROM ec_recits r2 WHERE r2.cheval = r.cheval AND r2.jour = r.jour AND r2.reunion = r.reunion AND r2.course = r.course AND r2.paye = 1) dejaPaye,
      (SELECT MIN(r3.id) FROM ec_recits r3 WHERE r3.cheval = r.cheval AND r3.jour = r.jour AND r3.reunion = r.reunion AND r3.course = r.course) premier
    FROM ec_recits r LEFT JOIN ec_joueurs j ON j.uid = r.uid LEFT JOIN ec_chevaux c ON c.id = r.cheval
    WHERE r.statut IS NULL OR r.statut NOT IN ('valide', 'refuse') ORDER BY r.id LIMIT 60`).all()).results || [])
    .map((x) => ({ ...x, payable: !x.dejaPaye && x.premier === x.id }));
}
// 01/01/2027 (Bruno) : l'historique des comptes rendus déjà traités, pour retrouver en un coup
// d'œil ce qui a été validé (et payé 400 fers ou non) ou refusé, au lieu d'un simple « aucun ».
export async function recitsTraites(db) {
  return ((await db.prepare(`SELECT r.id, r.jour, r.reunion, r.course, r.texte, r.statut, r.paye, r.cree,
      COALESCE(j.nom, 'Écurie introuvable') ecurie, COALESCE(c.nom, 'Cheval introuvable') cheval
    FROM ec_recits r LEFT JOIN ec_joueurs j ON j.uid = r.uid LEFT JOIN ec_chevaux c ON c.id = r.cheval
    WHERE r.statut IN ('valide', 'refuse') ORDER BY r.id DESC LIMIT 30`).all()).results || []);
}
export async function validerRecit(db, id, ok) {
  const r = await db.prepare("SELECT r.*, COALESCE(c.nom, 'Cheval introuvable') cheval_nom FROM ec_recits r LEFT JOIN ec_chevaux c ON c.id = r.cheval WHERE r.id = ?").bind(id).first();
  if (!r) return { erreur: 'Compte rendu introuvable.' };
  const entreeFiche = { jour: r.jour, reunion: r.reunion, course: r.course, nom: r.cheval_nom };
  if (!ok) { await refuserFiche(db, r.uid, entreeFiche, r.texte); return { ok: true }; }
  const fiche = await validerFiche(db, r.uid, entreeFiche, r.texte);
  const paye = !!(fiche && fiche.payes.some((x) => x.cle === 'proprietaire'));
  return { ok: true, paye, fiche: fiche ? { contextes: fiche.contextes, payes: fiche.payes, total: fiche.total } : null };
}
// Comptes rendus publics d'un cheval (25/12/2026, Bruno : ils se glissent dans la fiche du cheval,
// c'est pour cela qu'ils doivent être rédigés proprement). UNIQUEMENT les comptes rendus validés par
// l'administrateur : jamais ceux en attente ni les refusés. Rétroactif, toutes ses périodes au jeu,
// les plus récents d'abord. Les reportages, eux, vivent dans le Journal (billets), pas ici : pas de doublon.
export async function recitsCheval(db, nom, fam) {
  const r = await db.prepare(`SELECT r.id, r.jour, r.reunion, r.course, r.texte, j.nom ecurie, j.casaque, u.pseudo,
      (SELECT a.hippo FROM an_partants a WHERE a.cheval = c.nom AND a.jour = r.jour AND a.reunion = r.reunion AND a.course = r.course LIMIT 1) hippo,
      (SELECT a.prix FROM an_partants a WHERE a.cheval = c.nom AND a.jour = r.jour AND a.reunion = r.reunion AND a.course = r.course LIMIT 1) prix,
      (SELECT a.place FROM an_partants a WHERE a.cheval = c.nom AND a.jour = r.jour AND a.reunion = r.reunion AND a.course = r.course LIMIT 1) place
    FROM ec_recits r JOIN ec_chevaux c ON c.id = r.cheval JOIN ec_joueurs j ON j.uid = r.uid
      LEFT JOIN users u ON u.id = r.uid
    WHERE c.nom = ? AND c.fam = ? AND j.bloque = 0 AND r.statut = 'valide' ORDER BY r.jour DESC, r.id DESC LIMIT 30`).bind(String(nom || '').toUpperCase(), fam === 'Galop' ? 'Galop' : 'Trot').all();
  return (r.results || []).map((x) => ({ ...x, casaque: x.casaque ? JSON.parse(x.casaque) : null }));
}

// ===== Écuries de groupe (syndication) et carrière de course — règles de Bruno, 20/12/2026 =====
// Le fondateur achète d'abord lui-même ses chevaux (entiers), les met dans son écurie de groupe, puis fixe sa campagne :
// nombre de parts, nombre mis en vente, prix, pension mensuelle par part, conditions. L'argent des parts va au fondateur,
// qui paie toutes les charges ; chaque actionnaire lui verse la pension fixée et touche exactement sa part des gains.
export const GROUPE_MAX_PARTS = 1000;
// Bénéficiaires des gains d'un cheval : ses propriétaires (parts sur 10), ou pour un cheval d'écurie de groupe,
// les actionnaires selon leurs parts et le fondateur pour le reste
// 20/12/2026 (Bruno : « ça leur casse les pieds d'attendre le lendemain ») : les allocations sont versées le jour même,
// une demi-heure après le départ de la course (arrivée officielle). Mêmes clés que le calcul du lendemain : jamais payé deux fois.
export function allocK(k, p, fam) {
  if (p >= 1 && p <= 5) return +k['montantOffert' + (p === 1 ? '1er' : p + 'eme')] || 0;
  if (fam === 'Trot' && (p === 6 || p === 7)) return Math.round((+k.montantTotalOffert || +k.montantPrix || 0) * (p === 6 ? 0.02 : 0.01));
  if (fam === 'Galop' && (p === 6 || p === 7)) {
    const tot = +k.montantTotalOffert || 0, cinq = ['1er', '2eme', '3eme', '4eme', '5eme'].reduce((s2, x) => s2 + (+k['montantOffert' + x] || 0), 0);
    const reste = tot - cinq; return reste > tot * 0.005 ? Math.round(reste / 2) : 0;
  }
  return 0;
}
export const DELAI_GAINS = 30 * 60000;
let _gj = 0;
export async function gainsDuJour(db, force = false) {
  if (!force && Date.now() - _gj < 60000) return 0;
  _gj = Date.now();
  const auj = jourParis(0), now = Date.now();
  const chevaux = (await db.prepare("SELECT * FROM ec_chevaux WHERE etat = 'actif'").all()).results || [];
  if (!chevaux.length) return 0;
  const parNom = new Map(chevaux.map((c) => [String(c.nom).toUpperCase(), c]));
  const noms = [...parNom.keys()];
  let L = [];
  try {
    for (let i = 0; i < noms.length; i += 80) {
      const lot = noms.slice(i, i + 80);
      L = L.concat((await db.prepare(`SELECT r, c, num, cheval, hippo, heure FROM al_partants WHERE jour = ? AND np = 0 AND heure IS NOT NULL AND heure < ? AND UPPER(cheval) IN (${lot.map(() => '?').join(',')})`)
        .bind(auj, now - DELAI_GAINS, ...lot).all()).results || []);
    }
  } catch (e) { return 0; } // partants du jour pas encore lus
  if (!L.length) return 0;
  const d = auj.slice(8, 10) + auj.slice(5, 7) + auj.slice(0, 4);
  const prog = await cache(db, 'prog-' + d, 120, () => get(`${BASE}/${d}`));
  const R = (prog && prog.programme && prog.programme.reunions) || [];
  let ops = [], n = 0;
  for (const x of L) {
    const c = parNom.get(String(x.cheval).toUpperCase()); if (!c || c.achete > auj) continue;
    if (await db.prepare('SELECT 1 FROM ec_mouv WHERE cheval = ? AND jour = ? AND cle LIKE ? LIMIT 1').bind(c.id, auj, `g-${c.id}-%-${auj}-${x.r}-${x.c}`).first()) continue;
    const reu = R.find((r) => r.numOfficiel === x.r), k = reu && (reu.courses || []).find((z) => z.numOrdre === x.c);
    if (!k) continue;
    const G = groupesArrivee(k); if (!G.length) continue;   // arrivée pas encore publiée
    if (famille(k.discipline) !== c.fam) continue;
    const parts = (await db.prepare('SELECT uid, nb FROM ec_parts WHERE cheval = ?').bind(c.id).all()).results || [];
    if (!parts.length) continue;
    const place = rangDe(G, x.num), g = place ? allocK(k, place, c.fam) : 0;
    const q = await qualiteSoins(db, c, auj, parts); // soins : même coefficient que le calcul du lendemain
    const net = g * (c.carriere ? CARRIERE_PART : (PART_PROPRIO[c.fam] || 0.76)) * (1 + q.coef);
    const hippo = capN((reu.hippodrome && (reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong)) || x.hippo || 'la course');
    if (g > 0) {
      const ecs = (((await db.prepare('SELECT j.nom FROM ec_parts p JOIN ec_joueurs j ON j.uid = p.uid WHERE p.cheval = ? ORDER BY p.nb DESC').bind(c.id).all()).results) || []).map((z) => z.nom);
      ops.push(filOp(db, 'course', `🏆 ${capN(c.nom)} ${pl(place)} à ${hippo} : ${fmt(net)} fers pour ${ecs.length > 1 ? 'ses propriétaires (' + ecs.slice(0, 3).join(', ') + (ecs.length > 3 ? '…' : '') + ')' : (ecs[0] || 'son propriétaire')}`,
        { cheval: c.nom, fam: c.fam, cle: `co-${c.id}-${auj}-${x.r}-${x.c}` }));
    }
    for (const p of await beneficiaires(db, c, parts)) {
      const m = net * p.nb / p.sur;
      const lib = (g ? `${pl(place)} à ${hippo} · ` : `Couru à ${hippo} (${place ? pl(place) : 'non placé'}) · `) + c.nom + (g ? coefTxt(q) : '');
      ops.push(...mouv(db, p.uid, auj, g ? 'gain' : 'course', m, lib, c.id, `g-${c.id}-${p.uid}-${auj}-${x.r}-${x.c}`));
    }
    n++;
    if (ops.length > 80) { await db.batch(ops); ops = []; }
  }
  if (ops.length) await db.batch(ops);
  return n;
}

export async function beneficiaires(db, c, parts) {
  if (!c.groupe) return parts.map((p) => ({ uid: p.uid, nb: p.nb, sur: PARTS }));
  const gr = await db.prepare('SELECT * FROM ec_groupes WHERE id = ?').bind(c.groupe).first();
  if (!gr || !gr.nb_parts) return parts.map((p) => ({ uid: p.uid, nb: p.nb, sur: PARTS }));
  const act = (await db.prepare('SELECT uid, nb FROM ec_gparts WHERE groupe = ?').bind(gr.id).all()).results || [];
  const vendues = act.reduce((t, x) => t + x.nb, 0);
  const out = act.map((x) => ({ uid: x.uid, nb: x.nb, sur: gr.nb_parts }));
  out.push({ uid: gr.uid, nb: gr.nb_parts - vendues, sur: gr.nb_parts });
  return out;
}
const aActionnaires = async (db, gid) => !!gid && !!(await db.prepare('SELECT 1 FROM ec_gparts WHERE groupe = ? LIMIT 1').bind(gid).first());
export async function creerGroupe(db, uid, { nom, casaque }) {
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (await db.prepare('SELECT 1 FROM ec_groupes WHERE uid = ?').bind(uid).first()) return { erreur: 'Vous avez déjà fondé une écurie de groupe.' };
  nom = nomValide(nom); const cas = casaqueValide(casaque);
  if (!nom) return { erreur: 'Nom de l\'écurie de groupe : 3 à 40 caractères.' };
  if (!cas) return { erreur: 'Choisissez les deux couleurs de sa casaque.' };
  if (await db.prepare('SELECT 1 FROM ec_groupes WHERE nom = ?').bind(nom).first() || await db.prepare('SELECT 1 FROM ec_joueurs WHERE nom = ? AND uid <> ?').bind(nom, uid).first()) return { erreur: 'Ce nom est déjà pris.' };
  await db.prepare('INSERT INTO ec_groupes (uid, nom, casaque, cree, depuis) VALUES (?, ?, ?, ?, ?)').bind(uid, nom, JSON.stringify(cas), jourParis(0), jourParis(0)).run();
  return { ok: true };
}
// Mettre un de ses chevaux (entier) dans son écurie de groupe, ou l'en retirer tant qu'il n'y a pas d'actionnaire
export async function chevalGroupe(db, uid, idCheval, dedans) {
  const gr = await db.prepare('SELECT * FROM ec_groupes WHERE uid = ?').bind(uid).first();
  if (!gr) return { erreur: 'Fondez d\'abord votre écurie de groupe.' };
  const c = await db.prepare("SELECT c.*, p.nb FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ? AND c.etat = 'actif'").bind(uid, idCheval).first();
  if (!c) return { erreur: 'Cheval introuvable dans votre écurie.' };
  if (dedans) {
    if (c.nb !== PARTS) return { erreur: 'Seul un cheval que vous possédez entièrement (10 parts sur 10) peut entrer dans votre écurie de groupe.' };
    if (await db.prepare("SELECT 1 FROM ec_annonces WHERE cheval = ? AND etat = 'ouverte'").bind(idCheval).first()) return { erreur: 'Retirez d\'abord l\'annonce de vente de ce cheval.' };
    await db.prepare('UPDATE ec_chevaux SET groupe = ? WHERE id = ?').bind(gr.id, idCheval).run();
  } else {
    if (c.groupe !== gr.id) return { erreur: 'Ce cheval n\'est pas dans votre écurie de groupe.' };
    if (await aActionnaires(db, gr.id)) return { erreur: 'Impossible : votre écurie de groupe a déjà des actionnaires.' };
    await db.prepare('UPDATE ec_chevaux SET groupe = NULL WHERE id = ?').bind(idCheval).run();
  }
  return { ok: true };
}
// Campagne de vente : le fondateur fixe tout. Nombre de parts et pension ne changent plus une fois des parts vendues.
export async function campagneGroupe(db, uid, d) {
  const gr = await db.prepare('SELECT * FROM ec_groupes WHERE uid = ?').bind(uid).first();
  if (!gr) return { erreur: 'Fondez d\'abord votre écurie de groupe.' };
  if (!(await db.prepare("SELECT 1 FROM ec_chevaux WHERE groupe = ? AND etat = 'actif'").bind(gr.id).first())) return { erreur: 'Achetez d\'abord un cheval et mettez-le dans votre écurie de groupe.' };
  const vendues = ((await db.prepare('SELECT COALESCE(SUM(nb),0) n FROM ec_gparts WHERE groupe = ?').bind(gr.id).first()) || {}).n || 0;
  const n = (x) => Math.round(+x || 0);
  let nb = n(d.nb_parts), av = n(d.a_vendre), prix = n(d.prix_part), pen = n(d.pension_part);
  const cond = String(d.conditions || '').replace(/\r/g, '').trim().slice(0, 600);
  if (vendues) { nb = gr.nb_parts; pen = gr.pension_part; }
  if (nb < 2 || nb > GROUPE_MAX_PARTS) return { erreur: `Nombre de parts : de 2 à ${GROUPE_MAX_PARTS}.` };
  if (av < Math.max(1, vendues) || av > nb) return { erreur: `Parts mises en vente : de ${Math.max(1, vendues)} à ${nb}.` };
  if (prix < 1 || prix > 1000000) return { erreur: 'Prix de la part : de 1 fers à 1 000 000 fers.' };
  if (pen < 0 || pen > 100000) return { erreur: 'Pension par part : de 0 fers à 100 000 fers par mois.' };
  await db.prepare('UPDATE ec_groupes SET nb_parts = ?, a_vendre = ?, prix_part = ?, pension_part = ?, conditions = ?, ouvert = ? WHERE id = ?')
    .bind(nb, av, prix, pen, cond, d.ouvert === false ? 0 : 1, gr.id).run();
  if (d.ouvert !== false) await fil(db, 'groupe', `🤝 L'écurie de groupe ${gr.nom} vend ${av - vendues} part${av - vendues > 1 ? 's' : ''} à ${fmt(prix)} fers la part (pension ${fmt(pen)} fers par mois)`, { cle: `gc-${gr.id}-${nb}-${av}-${prix}-${pen}` });
  return { ok: true };
}
// Acheter des parts d'une écurie de groupe : l'argent va au fondateur
export async function acheterPartsGroupe(db, uid, gid, nbv) {
  const gr = await db.prepare('SELECT * FROM ec_groupes WHERE id = ?').bind(gid).first();
  if (!gr || !gr.ouvert || !gr.nb_parts) return { erreur: 'Cette écurie de groupe ne vend pas de parts en ce moment.' };
  if (gr.uid === uid) return { erreur: 'C\'est votre propre écurie de groupe.' };
  { const ng = ((await db.prepare("SELECT nom FROM ec_chevaux WHERE groupe = ? AND etat = 'actif'").bind(gid).all()).results || []).map((x) => x.nom);
    const cr = await aCouruAujourdhui(db, ng); if (cr) return { erreur: MSG_COURU(cr).replace('il pourra être acheté demain', 'les parts de cette écurie de groupe pourront être achetées demain') }; }
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués tant que le crédit de l\'entraîneur n\'est pas réglé.' };
  const vendues = ((await db.prepare('SELECT COALESCE(SUM(nb),0) n FROM ec_gparts WHERE groupe = ?').bind(gid).first()) || {}).n || 0;
  const reste = gr.a_vendre - vendues;
  nbv = Math.round(+nbv || 0);
  if (nbv < 1) return { erreur: 'Indiquez un nombre de parts.' };
  if (nbv > reste) return { erreur: `Il ne reste que ${Math.max(0, reste)} part(s) en vente.` };
  const cout = nbv * gr.prix_part;
  if (cout > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(cout)} fers, vous avez ${fmt(j.tresor)} fers.` };
  const t = Date.now(), auj = jourParis(0);
  await db.batch([
    db.prepare('INSERT INTO ec_gparts (groupe, uid, nb, paye) VALUES (?, ?, ?, ?) ON CONFLICT(groupe, uid) DO UPDATE SET nb = nb + excluded.nb, paye = paye + excluded.paye').bind(gid, uid, nbv, cout),
    ...mouv(db, uid, auj, 'gpart', -cout, `Achat de ${nbv} part${nbv > 1 ? 's' : ''} · ${gr.nom}`, null, `ga-${gid}-${uid}-${t}`),
    ...mouv(db, gr.uid, auj, 'gpart', cout, `Vente de ${nbv} part${nbv > 1 ? 's' : ''} de votre écurie de groupe · ${gr.nom}`, null, `gv-${gid}-${uid}-${t}`),
  ]);
  // contrôle après coup : si deux achats se sont croisés au-delà des parts en vente, on annule celui-ci
  const v2 = ((await db.prepare('SELECT COALESCE(SUM(nb),0) n FROM ec_gparts WHERE groupe = ?').bind(gid).first()) || {}).n || 0;
  if (v2 > gr.a_vendre) {
    await db.batch([db.prepare('UPDATE ec_gparts SET nb = nb - ?, paye = paye - ? WHERE groupe = ? AND uid = ?').bind(nbv, cout, gid, uid), db.prepare('DELETE FROM ec_gparts WHERE nb <= 0'),
      ...mouv(db, uid, auj, 'gpart', cout, `Achat annulé (parts épuisées) · ${gr.nom}`, null, `gx-${gid}-${uid}-${t}`),
      ...mouv(db, gr.uid, auj, 'gpart', -cout, `Vente annulée (parts épuisées) · ${gr.nom}`, null, `gy-${gid}-${uid}-${t}`)]);
    return { erreur: 'Les dernières parts viennent d\'être prises par une autre écurie.' };
  }
  await fil(db, 'groupe', `🤝 ${j.nom} prend ${nbv} part${nbv > 1 ? 's' : ''} de l'écurie de groupe ${gr.nom} (${fmt(cout)} fers)`);
  return { ok: true, cout };
}
// Écuries de groupe : celles qui vendent des parts, et celles du joueur (fondée / actionnaire)
async function ficheGroupe(db, gr, uid) {
  const chevaux = (await db.prepare("SELECT id, nom, fam, entr, prix, carriere, achete, groupe FROM ec_chevaux WHERE groupe = ? AND etat = 'actif' ORDER BY id").bind(gr.id).all()).results || [];
  // soins : le fondateur est responsable, les actionnaires voient l'état et la qualité
  for (const c of chevaux) { try { const dc = await db.prepare('SELECT MAX(jour) j FROM an_partants WHERE cheval = ?').bind(c.nom).first(); c.derniere = (dc && dc.j) || null;
    const s = await etatSoins(db, c, uid); c.soins = { qualite: s.qualite, coef: s.coef, bienEtre: s.bienEtre, matin: s.matin.fait, soir: s.soir.fait, carotte: s.carotte, contrat: s.contrat, responsableNom: s.responsableNom }; } catch (e) { c.soins = null; } }
  const act = (await db.prepare('SELECT g.uid, g.nb, j.nom FROM ec_gparts g LEFT JOIN ec_joueurs j ON j.uid = g.uid WHERE g.groupe = ? ORDER BY g.nb DESC').bind(gr.id).all()).results || [];
  const vendues = act.reduce((t, x) => t + x.nb, 0);
  const fond = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(gr.uid).first();
  const moi = act.find((x) => x.uid === uid);
  const gains = moi ? (((await db.prepare("SELECT COALESCE(SUM(m.montant),0) s FROM ec_mouv m JOIN ec_chevaux c ON c.id = m.cheval WHERE m.uid = ? AND c.groupe = ? AND m.type IN ('gain','course')").bind(uid, gr.id).first()) || {}).s || 0) : 0;
  const rupture = gr.uid === uid && act.length ? await coutRupture(db, gr) : null;
  const monAnnonce = moi ? await db.prepare("SELECT id, nb, prix_part FROM ec_gannonces WHERE groupe = ? AND uid = ? AND etat = 'ouverte'").bind(gr.id, uid).first() : null;
  return { monAnnonce, rupture, id: gr.id, nom: gr.nom, casaque: gr.casaque ? JSON.parse(gr.casaque) : null, fondateur: (fond && fond.nom) || '', estFondateur: gr.uid === uid,
    nb_parts: gr.nb_parts, a_vendre: gr.a_vendre, vendues, restantes: Math.max(0, gr.a_vendre - vendues), prix_part: gr.prix_part, pension_part: gr.pension_part,
    conditions: gr.conditions || '', ouvert: !!gr.ouvert, chevaux: chevaux.map((c) => ({ ...c, pension: pensionDe(c.entr) })),
    actionnaires: gr.uid === uid ? act.map((x) => ({ nom: x.nom, nb: x.nb })) : act.length, mesParts: moi ? moi.nb : 0, mesGains: Math.round(gains) };
}
export async function groupes(db, uid) {
  const mien = await db.prepare('SELECT * FROM ec_groupes WHERE uid = ?').bind(uid).first();
  const parts = (await db.prepare('SELECT g.* FROM ec_groupes g JOIN ec_gparts p ON p.groupe = g.id WHERE p.uid = ?').bind(uid).all()).results || [];
  const enVente = (await db.prepare('SELECT * FROM ec_groupes WHERE ouvert = 1 AND nb_parts > 0 AND uid <> ? ORDER BY id DESC LIMIT 40').bind(uid).all()).results || [];
  const out = { fonde: mien ? await ficheGroupe(db, mien, uid) : null, actionnaire: [], enVente: [], reventes: await annoncesParts(db, uid) };
  for (const g of parts) out.actionnaire.push(await ficheGroupe(db, g, uid));
  for (const g of enVente) { const f = await ficheGroupe(db, g, uid); if (f.restantes > 0 && f.chevaux.length) out.enVente.push(f); }
  return out;
}
// Revente de parts par un actionnaire (20/12/2026, Bruno : « oui il peut ») : annonce au prix choisi, achetée par n'importe quel joueur
export async function annoncerParts(db, uid, gid, nb, prix) {
  const x = await db.prepare('SELECT nb FROM ec_gparts WHERE groupe = ? AND uid = ?').bind(gid, uid).first();
  if (!x) return { erreur: 'Vous n\'avez pas de parts dans cette écurie de groupe.' };
  nb = Math.round(+nb || 0); prix = Math.round(+prix || 0);
  if (nb < 1 || nb > x.nb) return { erreur: `Vous pouvez mettre en vente de 1 à ${x.nb} part(s).` };
  if (prix < 1 || prix > 1000000) return { erreur: 'Prix de la part : de 1 fers à 1 000 000 fers.' };
  await db.prepare(`INSERT INTO ec_gannonces (groupe, uid, nb, prix_part, cree) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(groupe, uid) WHERE etat = 'ouverte' DO UPDATE SET nb = excluded.nb, prix_part = excluded.prix_part`).bind(gid, uid, nb, prix, jourParis(0)).run();
  return { ok: true };
}
export async function retirerAnnonceParts(db, uid, gid) {
  await db.prepare("UPDATE ec_gannonces SET etat = 'retiree' WHERE groupe = ? AND uid = ? AND etat = 'ouverte'").bind(gid, uid).run();
  return { ok: true };
}
export async function acheterAnnonceParts(db, uid, aid) {
  const a = await db.prepare("SELECT a.*, g.nom, g.uid fondateur FROM ec_gannonces a JOIN ec_groupes g ON g.id = a.groupe WHERE a.id = ? AND a.etat = 'ouverte'").bind(aid).first();
  if (!a) return { erreur: 'Cette annonce n\'est plus disponible.' };
  if (a.uid === uid) return { erreur: 'C\'est votre propre annonce.' };
  { const ng = ((await db.prepare("SELECT nom FROM ec_chevaux WHERE groupe = ? AND etat = 'actif'").bind(a.groupe).all()).results || []).map((x) => x.nom);
    const cr = await aCouruAujourdhui(db, ng); if (cr) return { erreur: MSG_COURU(cr).replace('il pourra être acheté demain', 'les parts de cette écurie de groupe pourront être achetées demain') }; }
  const v = await db.prepare('SELECT nb FROM ec_gparts WHERE groupe = ? AND uid = ?').bind(a.groupe, a.uid).first();
  if (!v || v.nb < a.nb) return { erreur: 'Cette annonce n\'est plus disponible.' };
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués tant que le crédit de l\'entraîneur n\'est pas réglé.' };
  const cout = a.nb * a.prix_part;
  if (cout > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(cout)} fers, vous avez ${fmt(j.tresor)} fers.` };
  const ok = await db.prepare("UPDATE ec_gannonces SET etat = 'vendue' WHERE id = ? AND etat = 'ouverte'").bind(a.id).run();
  if (!ok.meta || !ok.meta.changes) return { erreur: 'Cette annonce vient d\'être prise par une autre écurie.' };
  const t = Date.now(), auj = jourParis(0), txt = `${a.nb} part${a.nb > 1 ? 's' : ''} · ${a.nom}`;
  const ops = [db.prepare('UPDATE ec_gparts SET paye = CAST(paye * (nb - ?) / nb AS INTEGER), nb = nb - ? WHERE groupe = ? AND uid = ?').bind(a.nb, a.nb, a.groupe, a.uid), db.prepare('DELETE FROM ec_gparts WHERE nb <= 0')];
  // le fondateur qui rachète : les parts lui reviennent (elles redeviennent des parts qu'il peut remettre en vente)
  if (uid !== a.fondateur) ops.push(db.prepare('INSERT INTO ec_gparts (groupe, uid, nb, paye) VALUES (?, ?, ?, ?) ON CONFLICT(groupe, uid) DO UPDATE SET nb = nb + excluded.nb, paye = paye + excluded.paye').bind(a.groupe, uid, a.nb, cout));
  ops.push(...mouv(db, uid, auj, 'gpart', -cout, `Achat de ${txt} (revente d'un actionnaire)`, null, `gra-${a.id}-${uid}-${t}`),
    ...mouv(db, a.uid, auj, 'gpart', cout, `Revente de ${txt}`, null, `grv-${a.id}-${a.uid}-${t}`), soldeOk(db, a.uid));
  await db.batch(ops);
  await fil(db, 'groupe', `🤝 ${j.nom} rachète ${a.nb} part${a.nb > 1 ? 's' : ''} de l'écurie de groupe ${a.nom} (${fmt(cout)} fers)`);
  return { ok: true, cout };
}
export async function annoncesParts(db, uid) {
  const r = await db.prepare(`SELECT a.id, a.groupe, a.nb, a.prix_part, g.nom, g.nb_parts, g.pension_part, j.nom vendeur FROM ec_gannonces a JOIN ec_groupes g ON g.id = a.groupe
    LEFT JOIN ec_joueurs j ON j.uid = a.uid JOIN ec_gparts p ON p.groupe = a.groupe AND p.uid = a.uid AND p.nb >= a.nb
    WHERE a.etat = 'ouverte' AND a.uid <> ? ORDER BY a.id DESC LIMIT 40`).bind(uid).all();
  return r.results || [];
}

// Casser l'association (20/12/2026, Bruno : « il doit en payer le prix fort ») : pour vendre un cheval qui a des actionnaires,
// le fondateur rachète toutes les parts en rendant à chacun le prix payé + 50 % + toutes les pensions versées, comptant.
export const RUPTURE_BONUS = 0.5;
export async function coutRupture(db, gr) {
  const act = (await db.prepare('SELECT g.uid, g.nb, g.paye, j.nom FROM ec_gparts g LEFT JOIN ec_joueurs j ON j.uid = g.uid WHERE g.groupe = ?').bind(gr.id).all()).results || [];
  const out = [];
  for (const x of act) {
    const pen = ((await db.prepare("SELECT COALESCE(SUM(-montant),0) s FROM ec_mouv WHERE uid = ? AND type = 'gpension' AND cle LIKE ?").bind(x.uid, `gp-${gr.id}-${x.uid}-%`).first()) || {}).s || 0;
    out.push({ uid: x.uid, nom: x.nom, nb: x.nb, paye: x.paye, bonus: Math.round(x.paye * RUPTURE_BONUS), pensions: Math.round(pen), total: Math.round(x.paye * (1 + RUPTURE_BONUS) + pen) });
  }
  return { detail: out, total: out.reduce((t, x) => t + x.total, 0) };
}
export async function casserGroupe(db, uid) {
  const gr = await db.prepare('SELECT * FROM ec_groupes WHERE uid = ?').bind(uid).first();
  if (!gr) return { erreur: 'Vous n\'avez pas d\'écurie de groupe.' };
  const c = await coutRupture(db, gr);
  if (!c.detail.length) return { erreur: 'Votre écurie de groupe n\'a pas d\'actionnaire.' };
  const j = await db.prepare('SELECT tresor FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j || j.tresor < c.total) return { erreur: `Il faut ${fmt(c.total)} fers comptant pour racheter toutes les parts ; vous avez ${fmt(j ? j.tresor : 0)} fers.` };
  const t = Date.now(), auj = jourParis(0), ops = [];
  for (const x of c.detail) {
    ops.push(...mouv(db, x.uid, auj, 'gpart', x.total, `Rachat de vos ${x.nb} part${x.nb > 1 ? 's' : ''} (association rompue : prix payé + 50 % + pensions rendues) · ${gr.nom}`, null, `gk-${gr.id}-${x.uid}-${t}`),
      ...mouv(db, uid, auj, 'gpart', -x.total, `Rupture de l'association : rachat des parts de ${x.nom || 'un actionnaire'} · ${gr.nom}`, null, `gq-${gr.id}-${x.uid}-${t}`), soldeOk(db, x.uid));
  }
  ops.push(db.prepare('DELETE FROM ec_gparts WHERE groupe = ?').bind(gr.id), db.prepare("UPDATE ec_gannonces SET etat = 'retiree' WHERE groupe = ? AND etat = 'ouverte'").bind(gr.id),
    db.prepare('UPDATE ec_groupes SET ouvert = 0 WHERE id = ?').bind(gr.id));
  await db.batch(ops);
  return { ok: true, total: c.total };
}

// Formule « carrière de course » : choisie par le propriétaire d'un cheval entier ; aucun frais, 30 % des allocations (21/12/2026 ; 20 % avant)
export async function formuleCarriere(db, uid, idCheval, on) {
  const c = await db.prepare("SELECT c.*, p.nb FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND p.cheval = ? AND c.etat = 'actif'").bind(uid, idCheval).first();
  if (!c) return { erreur: 'Cheval introuvable dans votre écurie.' };
  if (c.nb !== PARTS) return { erreur: 'Seul le propriétaire du cheval entier (10 parts sur 10) peut changer de formule.' };
  await db.batch([
    db.prepare('UPDATE ec_chevaux SET carriere = ? WHERE id = ?').bind(on ? 1 : 0, idCheval),
    ...(on ? [db.prepare('UPDATE ec_contrats_soins SET fin = ? WHERE cheval = ? AND fin IS NULL').bind(jourParis(0), idCheval)] : []),
  ]);
  return { ok: true };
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

// ===== Droits d'éleveur (21/12/2026, Bruno — compte rendu « Les permis professionnels ») =====
// Ouverts à TOUT joueur, sans plafond de gains pour les acheter. Trot : poulains qualifiés depuis moins de 3 mois qui n'ont pas encore couru.
// Galop : 2 et 3 ans qui n'ont jamais couru. Un seul détenteur par cheval (le premier qui achète). Prix : 15 % de la valeur
// estimée du cheval selon ses origines. Prime : 12 % des allocations au trot, 15 % au galop, toute sa carrière, en plus de
// l'allocation du propriétaire. Les primes sont mises de côté et versées D'UN COUP quand la fortune globale du joueur
// atteint le seuil des permis. Revente des droits par annonce, au prix choisi.
export const MAX_DROITS = 5, PART_DROIT = 0.15, TAUX_ELEVEUR = { Trot: 0.12, Galop: 0.15 };
// 31/12/2026 (Bruno) : paliers éleveur selon la fortune globale, en vigueur à partir du
// 01/01/2027 à 00 h 01 (Paris), en même temps que le seuil de 150 000 fers et le bonus du nouvel an.
// Avant cette heure, la limite reste de 5 chevaux pour tous et rien n'est annoncé.
export const PALIERS_DROITS = [
  { min: 0, max: 5 },
  { min: 150000, max: 8 },
  { min: 300000, max: 12 },
  { min: 500000, max: 16 },
  { min: 1000000, max: 20 },
];
export function paliersDroitsActifs() {
  return Date.now() >= Date.parse('2027-01-01T00:01:00+01:00');
}
export function maxDroits(fortune) {
  if (!paliersDroitsActifs()) return MAX_DROITS;
  let m = MAX_DROITS;
  for (const p of PALIERS_DROITS) if ((+fortune || 0) >= p.min) m = p.max;
  return m;
}
// Fortune globale du joueur (trésoreries + valeur des chevaux et des parts + parts de groupe),
// la même que celle des classements, des permis et du versement des primes d'éleveur.
export async function limiteDroits(db, uid, joueur) {
  let fortune = null;
  try { const C = await classements(db); fortune = C.fortunes ? C.fortunes[uid] : null; } catch (e) {}
  if (fortune == null) {
    const j = joueur || await db.prepare('SELECT tresor, tresor_c FROM ec_joueurs WHERE uid = ?').bind(uid).first();
    fortune = j ? (j.tresor || 0) + (j.tresor_c || 0) : 0;
  }
  const actifs = paliersDroitsActifs();
  const max = maxDroits(fortune);
  const prochain = actifs ? (PALIERS_DROITS.find((p) => fortune < p.min) || null) : null;
  return { max, fortune, paliers: actifs ? PALIERS_DROITS : null, prochain };
}
function erreurLimiteDroits(lim) {
  if (lim.prochain) return `Limite atteinte : ${lim.max} chevaux en droits d'éleveur à votre palier actuel. À ${fmt(lim.prochain.min)} fers de fortune globale, vous pourrez passer à ${lim.prochain.max} chevaux.`;
  return `Maximum ${lim.max} chevaux en droits d'éleveur.`;
}
async function galopsSansCourse(db) {
  // 26/12/2026 (Bruno) : galop, les 3 ans sans course — gardé 10 min (requête lourde, page Éleveur en timeout)
  return cache(db, 'ec:galops3ans:v1', 600, async () =>
    ((await db.prepare(`SELECT f.* FROM ch_fiches f WHERE f.pays = 'FR' AND f.fam = 'Galop' AND f.age = 3 AND COALESCE(f.courses, 0) = 0
    AND NOT EXISTS (SELECT 1 FROM an_partants a WHERE a.cheval = f.nom AND a.place IS NOT NULL) ORDER BY f.jour DESC LIMIT 2000`).all()).results || []));
}
// 26/12/2026 : origines d'une liste entière en 3 requêtes groupées (avant : 3 requêtes par cheval,
// 300 chevaux = 900 requêtes, la liste Éleveur tombait en timeout « ne répond pas »)
async function originesLot(db, fam, liste) {
  const par = async (col, vals, sel) => {
    const out = {}, uniq = [...new Set(vals.filter(Boolean))];
    for (let i = 0; i < uniq.length; i += 80) {
      const L = uniq.slice(i, i + 80), ph = L.map(() => '?').join(',');
      const R = ((await db.prepare(`SELECT ${col} k, ${sel} FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND ${col} IN (${ph}) GROUP BY ${col}`).bind(fam, ...L).all()).results || []);
      R.forEach((x) => { out[x.k] = x; });
    }
    return out;
  };
  const [peres, meres, pmeres] = await Promise.all([
    par('pere', liste.map((f) => f.pere), 'COUNT(*) n, SUM(gains) tot, SUM(gains >= 500000) cracks'),
    par('mere', liste.map((f) => f.mere), 'COUNT(*) n, MAX(gains) best, SUM(gains) tot'),
    par('pmere', liste.map((f) => f.pmere), 'COUNT(*) n, AVG(gains) moy'),
  ]);
  const map = {};
  for (const f of liste) {
    const o = {}, g = +f.gains || 0;
    const P = f.pere && peres[f.pere];
    if (P) { const n = Math.max(0, P.n - 1); o.pere = { n, moy: n ? ((+P.tot || 0) - g) / n : 0, cracks: Math.max(0, (+P.cracks || 0) - (g >= 500000 ? 1 : 0)) }; }
    const F = f.mere && meres[f.mere];
    if (F) o.freres = { n: Math.max(0, F.n - 1), best: +F.best || 0, tot: Math.max(0, (+F.tot || 0) - g) };
    const Q = f.pmere && pmeres[f.pmere];
    if (Q) o.pm = { n: Q.n, moy: Q.moy };
    map[f.nom] = o;
  }
  return map;
}
// 26/12/2026 (Bruno) : compteurs en gros sur les boutons, actualisés à chaque qualification
export async function compteursEleveur(db) {
  const [trot, galop, prisT, prisG] = await Promise.all([
    qualifiesRecents(db).catch(() => []), galopsSansCourse(db).catch(() => []),
    db.prepare("SELECT nom FROM ec_droits WHERE etat = 'actif' AND fam = 'Trot'").all().then((r) => new Set((r.results || []).map((x) => x.nom))).catch(() => new Set()),
    db.prepare("SELECT nom FROM ec_droits WHERE etat = 'actif' AND fam = 'Galop'").all().then((r) => new Set((r.results || []).map((x) => x.nom))).catch(() => new Set()),
  ]);
  return { trot: trot.filter((x) => !prisT.has(x.nom)).length, galop: galop.filter((x) => !prisG.has(x.nom)).length };
}
export async function eligiblesEleveur(db, fam, q = '') {
  fam = fam === 'Galop' ? 'Galop' : 'Trot';
  const qq0 = String(q || '').toUpperCase().trim();
  const L = await cache(db, `ec-elig4-${fam}-${jourParis(0)}-${qq0}`, 600, async () => {
    const src = fam === 'Trot' ? await qualifiesRecents(db) : await galopsSansCourse(db);
    // 26/12/2026 (Bruno : trop peu de qualifiés) : recherche avant le calcul des prix, 300 affichés au lieu de 120
    const liste = src.filter((x) => !qq0 || x.nom.includes(qq0) || String(x.pere || '').includes(qq0)).slice(0, 300);
    const orig = await originesLot(db, fam, liste.filter((f) => jeune(f))).catch(() => ({}));
    return liste.map((f) => {
      const valeur = prixCheval(f, jeune(f) ? (orig[f.nom] || null) : null);
      return { nom: f.nom, fam, age: f.age, sexe: f.sexe || '', pere: f.pere || '', mere: f.mere || '', entr: f.entr || '', qjour: f.qjour || null, qhippo: f.qhippo || '', qred: f.qred || null, valeur, prix: Math.round(valeur * PART_DROIT / 10) * 10 };
    });
  });
  const pris = new Set(((await db.prepare("SELECT nom FROM ec_droits WHERE etat = 'actif' AND fam = ?").bind(fam).all()).results || []).map((x) => x.nom));
  return (L || []).filter((x) => !pris.has(x.nom));
}
export async function acheterDroit(db, uid, { nom, fam }) {
  fam = fam === 'Galop' ? 'Galop' : 'Trot'; nom = String(nom || '').toUpperCase().trim();
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contactez N-TURF.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués tant que le crédit de l\'entraîneur n\'est pas réglé.' };
  const n = ((await db.prepare("SELECT COUNT(*) n FROM ec_droits WHERE uid = ? AND etat = 'actif'").bind(uid).first()) || {}).n || 0;
  const lim = await limiteDroits(db, uid, j);
  if (n >= lim.max) return { erreur: erreurLimiteDroits(lim) };
  const x = (await eligiblesEleveur(db, fam, nom)).find((y) => y.nom === nom);
  if (!x) return { erreur: 'Ce cheval n\'est pas (ou plus) disponible en droits d\'éleveur : il a déjà couru, ou un autre joueur a déjà ses droits.' };
  if (x.prix > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(x.prix)} fers, vous avez ${fmt(j.tresor)} fers.` };
  const auj = jourParis(0);
  let id;
  try { id = (await db.prepare('INSERT INTO ec_droits (fam, nom, uid, prix, valeur, acquis) VALUES (?, ?, ?, ?, ?, ?)').bind(fam, nom, uid, x.prix, x.valeur, auj).run()).meta.last_row_id; }
  catch (e) { return { erreur: 'Trop tard : un autre joueur vient d\'acheter les droits d\'éleveur de ce cheval.' }; }
  await db.batch(mouv(db, uid, auj, 'droit', -x.prix, `Droits d'éleveur · ${nom}`, null, `de-${id}-${uid}`));
  await fil(db, 'eleveur', `🐣 ${j.nom} prend les droits d'éleveur de ${capN(nom)} (${fam === 'Trot' ? 'trot' : 'galop'}) pour ${fmt(x.prix)} fers`, { cheval: nom, fam });
  return { ok: true, prix: x.prix };
}
export async function annoncerDroit(db, uid, id, prix) {
  prix = Math.round(+prix || 0);
  const d = await db.prepare("SELECT * FROM ec_droits WHERE id = ? AND uid = ? AND etat = 'actif'").bind(id, uid).first();
  if (!d) return { erreur: 'Droits introuvables.' };
  if (prix && (prix < 10 || prix > 5000000)) return { erreur: 'Indiquez un prix entre 10 et 5 000 000 fers.' };
  await db.prepare('UPDATE ec_droits SET annonce = ? WHERE id = ?').bind(prix || null, id).run();
  if (prix) await fil(db, 'annonce', `📢 ${await nomEcurie(db, uid)} met en vente les droits d'éleveur de ${capN(d.nom)} à ${fmt(prix)} fers`, { cheval: d.nom, fam: d.fam });
  return { ok: true };
}
export async function acheterAnnonceDroit(db, uid, id) {
  const d = await db.prepare("SELECT * FROM ec_droits WHERE id = ? AND etat = 'actif' AND annonce IS NOT NULL").bind(id).first();
  if (!d) return { erreur: 'Annonce introuvable ou déjà vendue.' };
  if (d.uid === uid) return { erreur: 'Ce sont déjà vos droits.' };
  const j = await db.prepare('SELECT * FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  if (!j) return { erreur: 'Créez d\'abord votre écurie.' };
  if (j.tresor < 0) return { erreur: 'Trésorerie à découvert : achats bloqués.' };
  if (d.annonce > j.tresor) return { erreur: `Trésorerie insuffisante : il faut ${fmt(d.annonce)} fers, vous avez ${fmt(j.tresor)} fers.` };
  const n = ((await db.prepare("SELECT COUNT(*) n FROM ec_droits WHERE uid = ? AND etat = 'actif'").bind(uid).first()) || {}).n || 0;
  const lim = await limiteDroits(db, uid, j);
  if (n >= lim.max) return { erreur: erreurLimiteDroits(lim) };
  const r = await db.prepare('UPDATE ec_droits SET uid = ?, annonce = NULL WHERE id = ? AND uid = ? AND annonce = ?').bind(uid, d.id, d.uid, d.annonce).run();
  if (!r.meta || !r.meta.changes) return { erreur: 'Trop tard : ces droits viennent d\'être vendus.' };
  const auj = jourParis(0), k = Date.now();
  await db.batch([...mouv(db, uid, auj, 'droit', -d.annonce, `Achat des droits d'éleveur · ${d.nom}`, null, `da-${d.id}-${uid}-${k}`),
    ...mouv(db, d.uid, auj, 'droit', d.annonce, `Vente des droits d'éleveur · ${d.nom}`, null, `dv-${d.id}-${d.uid}-${k}`)]);
  await fil(db, 'vente', `🤝 ${j.nom} rachète les droits d'éleveur de ${capN(d.nom)} pour ${fmt(d.annonce)} fers`, { cheval: d.nom, fam: d.fam });
  return { ok: true };
}
export async function droitsJoueur(db, uid) {
  const L = (await db.prepare("SELECT d.*, (SELECT COALESCE(SUM(montant),0) FROM ec_eprimes e WHERE e.droit = d.id AND e.uid = ?) primes FROM ec_droits d WHERE d.uid = ? AND d.etat = 'actif' ORDER BY d.id").bind(uid, uid).all()).results || [];
  const reserve = ((await db.prepare('SELECT COALESCE(SUM(montant), 0) s FROM ec_eprimes WHERE uid = ? AND paye = 0').bind(uid).first()) || {}).s || 0;
  const verse = ((await db.prepare('SELECT COALESCE(SUM(montant), 0) s FROM ec_eprimes WHERE uid = ? AND paye = 1').bind(uid).first()) || {}).s || 0;
  const detail = (await db.prepare('SELECT jour, libelle, montant, paye FROM ec_eprimes WHERE uid = ? ORDER BY id DESC LIMIT 30').bind(uid).all()).results || [];
  return { droits: L, reserve, verse, detail };
}
export async function annoncesDroits(db, uid) {
  return ((await db.prepare("SELECT d.id, d.nom, d.fam, d.annonce, d.valeur, j.nom ecurie FROM ec_droits d JOIN ec_joueurs j ON j.uid = d.uid WHERE d.etat = 'actif' AND d.annonce IS NOT NULL AND d.uid <> ? ORDER BY d.id DESC LIMIT 40").bind(uid).all()).results || []);
}
// Calcul des primes d'éleveur (une fois par jour, avec le calcul du jour), puis versement au seuil de fortune
export async function primesEleveur(db) {
  const auj = jourParis(0);
  const D = (await db.prepare("SELECT * FROM ec_droits WHERE etat = 'actif'").all()).results || [];
  let ops = [];
  for (const d of D) {
    const rows = (await db.prepare('SELECT jour, reunion, course, disc, place, hippo FROM an_partants WHERE cheval = ? AND jour >= ? AND jour < ? AND place IS NOT NULL').bind(d.nom, d.acquis, auj).all()).results || [];
    for (const x of rows) {
      if (famille(x.disc) !== d.fam) continue;
      const cle = `ep-${d.id}-${x.jour}-${x.reunion}-${x.course}`;
      if (await db.prepare('SELECT 1 FROM ec_eprimes WHERE cle = ?').bind(cle).first()) continue;
      const g = await allocation(db, x, d.fam);
      if (g === null) continue;
      const m = Math.round(g * (TAUX_ELEVEUR[d.fam] || 0.12));
      if (m > 0) ops.push(db.prepare('INSERT OR IGNORE INTO ec_eprimes (droit, uid, jour, libelle, montant, cle) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(d.id, d.uid, x.jour, `Prime d'éleveur · ${d.nom} ${pl(+x.place)} à ${x.hippo || 'la course'}`, m, cle));
      else ops.push(db.prepare('INSERT OR IGNORE INTO ec_eprimes (droit, uid, jour, libelle, montant, paye, cle) VALUES (?, ?, ?, ?, 0, 1, ?)').bind(d.id, d.uid, x.jour, `Couru · ${d.nom}`, cle));
    }
    if (ops.length > 60) { await db.batch(ops); ops = []; }
  }
  if (ops.length) await db.batch(ops);
  // versement d'un coup quand la fortune globale atteint le seuil
  const R = (await db.prepare('SELECT uid, SUM(montant) s FROM ec_eprimes WHERE paye = 0 GROUP BY uid HAVING s > 0').all()).results || [];
  if (!R.length) return;
  let F = {}; try { F = (await classements(db)).fortunes || {}; } catch (e) {}
  for (const r of R) {
    const seuil = seuilPermis();
    if ((F[r.uid] || 0) < seuil) continue;
    const max = ((await db.prepare('SELECT MAX(id) m FROM ec_eprimes WHERE uid = ? AND paye = 0').bind(r.uid).first()) || {}).m || 0;
    await db.batch([db.prepare('UPDATE ec_eprimes SET paye = 1 WHERE uid = ? AND paye = 0 AND id <= ?').bind(r.uid, max),
      ...mouv(db, r.uid, auj, 'eleveur', r.s, `Primes d'éleveur versées : vous avez atteint ${fmt(seuil)} fers de fortune`, null, `epv-${r.uid}-${max}`)]);
    await fil(db, 'eleveur', `🐣 ${await nomEcurie(db, r.uid)} touche ${fmt(r.s)} fers de primes d'éleveur mises de côté`);
  }
}
