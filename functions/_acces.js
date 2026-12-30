// Les trois niveaux d'accès du site (cahier des charges de Bruno, 04/12/2026)
//  1. Visiteur sans inscription : tous les tickets, le course par course et le Quinté+ limités aux 3 premiers
//     de la synthèse, les résultats, et les archives limitées (bilans, arrivées, rapports, 3 premiers).
//  2. Membre inscrit : tout, sauf les synthèses collectives.
//     15/12/2026 (Bruno) : un membre qui n'a pas joué ce jour-là ne voit, comme un visiteur, que les 3 premiers
//     de chaque synthèse ; tout s'ouvre dès qu'il a joué le concours Quinté+ ou une course à La Balançoire.
//  3. Participant du jour : a joué ce jour-là le concours Quinté+ OU au moins une course à La Balançoire.
//     Il voit en plus les synthèses du concours et de La Balançoire, les classements, l'analyse des grilles
//     et les statistiques de La Balançoire. Contrôle automatique, qui repart à zéro chaque jour.
// L'administrateur et les modérateurs voient toujours tout.

export const jourParis = (decal = 0) => {
  const d = new Date(Date.now() + decal * 86400000);
  return d.toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
};

async function a(db, sql, ...args) {
  try { return !!(await db.prepare(sql).bind(...args).first()); } catch (e) { return false; } // table pas encore créée
}

// Ce que le membre a joué un jour donné
export async function participations(db, uid, jour) {
  const concours = await a(db, 'SELECT 1 AS o FROM concours_pronos WHERE user_id = ? AND date = ? LIMIT 1', uid, jour);
  let balancoire = 0;
  try {
    const r = await db.prepare("SELECT COUNT(DISTINCT reunion || '-' || course) AS n FROM bj_paris WHERE user_id = ? AND jour = ? AND statut != 'annule'").bind(uid, jour).first();
    balancoire = (r && r.n) || 0;
  } catch (e) { balancoire = 0; }
  // La Balançoire à l'étranger compte aussi (05/12/2026 : même règle pour tout le monde)
  try {
    const r = await db.prepare("SELECT COUNT(DISTINCT rid) AS n FROM bi_paris WHERE user_id = ? AND jour = ? AND statut != 'annule'").bind(uid, jour).first();
    balancoire += (r && r.n) || 0;
  } catch (e) { /* table pas encore créée */ }
  return { concours, balancoire, participe: concours || balancoire > 0 };
}

// Synthèses ouvertes ? Participation aujourd'hui, ou le jour consulté (ex. la journée de demain préparée le soir).
export async function synthesesOuvertes(db, u, jourVise) {
  if (!u) return false;
  if (u.role === 'admin' || u.moderateur) return true;
  const jours = [...new Set([jourParis(), jourVise].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '')))];
  for (const j of jours) if ((await participations(db, u.id, j)).participe) return true;
  return false;
}

// 15/12/2026 : sélections limitées aux 3 premiers ? visiteur, ou membre qui n'a pas joué ce jour-là (aujourd'hui ou le jour consulté)
// renvoie false (tout voir), 'visiteur' ou 'jouer'
export async function limitation(db, u, jourVise) {
  if (!u) return 'visiteur';
  return (await synthesesOuvertes(db, u, jourVise)) ? false : 'jouer';
}
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
export const jourDe = isoDe;

// Statut du jour affiché au membre
export async function statutDuJour(db, u) {
  if (!u) return null;
  const auj = jourParis(), p = await participations(db, u.id, auj);
  const equipe = u.role === 'admin' || !!u.moderateur;
  return { jour: auj, concours: p.concours, balancoire: p.balancoire, ouvert: equipe || p.participe };
}

// ---------- Ce que voit un visiteur non inscrit ----------
// Quinté+ : date, course, arrivée, rapports, cotes, et les 3 premiers de la synthèse seulement
export function quinteVisiteur(q, jouer) {
  if (!q) return q;
  const syn = Array.isArray(q.synthese) ? q.synthese : [];
  const out = { limite: true, jouer: !!jouer, synthese: syn.slice(0, 3), masques: Math.max(0, syn.length - 3), lignes: {}, approches: {} };
  for (const k of ['date', 'partants', 'arrivee', 'rapports', 'cotes', 'hippodrome', 'libelle', 'heure', 'reunion', 'course', 'maj']) if (q[k] !== undefined) out[k] = q[k];
  return out;
}
// Course par course : les 3 premiers de chaque synthèse, sans coups de cœur, notes ni repérés
export function cpcVisiteur(d, jouer) {
  if (!d || !Array.isArray(d.reunions)) return d;
  return {
    date: d.date, limite: true, jouer: !!jouer, reperes: [], bilanCoeurJoueurs: d.bilanCoeurJoueurs || null,
    reunions: d.reunions.map((re) => ({
      nom: re.nom, hippodrome: re.hippodrome, brut: re.brut, discipline: re.discipline,
      courses: (re.courses || []).map((c) => ({
        course: c.course, synthese: (c.synthese || []).slice(0, 3), masques: Math.max(0, (c.synthese || []).length - 3),
        choix: [], notes: [], coeurJoueurs: c.coeurJoueurs || [], coeurJoueursNb: c.coeurJoueursNb || 0, arrivee: c.arrivee || [], rapports: c.rapports || {},
      })),
    })),
  };
}
// Course par course public : jamais le détail des sources ni leur nom (demande de Bruno, 25/12/2026).
// Seule la synthèse N-TURF est servie ; le détail reste dans les données internes.
export function cpcPublic(d) {
  if (!d || !Array.isArray(d.reunions)) return d;
  const out = { ...d };
  delete out.regle;
  out.reunions = d.reunions.map((re) => ({
    ...re,
    courses: (re.courses || []).map((c) => { const x = { ...c }; delete x.journaux; delete x.sources; delete x.syntheseExcel; delete x.enrichissement; delete x.secours; delete x.partantsSecours; return x; }),
  }));
  return out;
}
// Archive course par course : 3 premiers de la synthèse
export const coursesVisiteur = (L) => (L || []).map((c) => ({ ...c, s: (c.s || []).slice(0, 3) }));

// Statistiques publiques : la synthèse n'est montrée que pour ses 3 premiers et pour les chevaux arrivés dans les 5 premiers
// (leur rang dans la synthèse est un résultat, pas une sélection) ; les autres places sont remplacées par 0.
// Les statistiques calculées sur la page restent donc exactes pour un visiteur.
export const coursesStatsVisiteur = (L) => (L || []).map((c) => {
  const top = (c.a || []).slice(0, 5);
  return { ...c, s: (c.s || []).map((n, k) => (k < 3 || top.includes(n) ? n : 0)) };
});
