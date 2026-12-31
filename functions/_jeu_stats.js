// LA BALANÇOIRE — statistiques, classements et synthèse pondérée (cahier des charges, points 13 à 15 et 17)
// Tout se calcule tout seul à partir des paris réglés (rapports définitifs PMU) : rien à saisir, rien à lancer.
//
// « À masse égale » : chaque pari est ramené à 1 neurone par combinaison, quel que soit le montant réellement joué
// (un bon cheval vaut autant joué 0,50 que 20 neurones). Pour un pari : mise de référence = nombre de combinaisons,
// retour de référence = gains ÷ mise par combinaison. Le net à masse égale sert à juger la QUALITÉ des pronos.
// Le net réel (en neurones joués) et la valeur du compte servent à juger la GESTION DU CAPITAL.
import { TYPES, ORDRE, jourParis } from './_jeu.js';

export const MIN_TYPE = 10;   // paris minimum dans un jeu pour être classé dans ce jeu
export const MIN_TOUT = 20;   // paris minimum pour les classements généraux
export const MIN_JOURS = 5;   // jours joués minimum pour le classement de régularité
export const SERIE = 5;       // une « série de pertes » = 5 paris perdus de suite ou plus
// Familles de jeux pour les stats et les classements (le cahier des charges regroupe les couplés)
export const FAMILLES = { SG: 'Simple gagnant', SP: 'Simple placé', CO: 'Couplé', TR: 'Trio', DQ: '2 sur 4', MU: 'Multi', S4: 'Super 4', TI: 'Tiercé', QU: 'Quarté+', QN: 'Quinté+' };
export const ORDRE_F = ['SG', 'SP', 'CO', 'TR', 'DQ', 'MU', 'S4', 'TI', 'QU', 'QN'];
export const famille = (t) => ({ CG: 'CO', CP: 'CO', CO: 'CO', TO: 'TR' }[t] || t);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;

// Indicateurs d'une suite de paris (dans l'ordre chronologique)
function indicateurs(L) {
  let paris = 0, gagnes = 0, mise = 0, gains = 0, refM = 0, refG = 0;
  let cour = 0, pire = 0, series = 0, remontees = 0, cum = 0, debut = 0, attente = null;
  const jours = {};
  for (const p of L) {
    if (p.statut === 'rembourse') continue;
    paris++; mise += p.total; gains += p.gains || 0;
    const rm = p.nb, rg = p.mise > 0 ? (p.gains || 0) / p.mise : 0;
    if ((p.gains || 0) > 0) { gagnes++; cour = 0; }
    else { if (cour === 0) debut = cum; cour++; if (cour > pire) pire = cour; if (cour === SERIE) { series++; attente = debut; } }
    refM += rm; refG += rg; cum += rg - rm;
    // capacité à revenir : après une série de pertes, le cumul à masse égale retrouve son niveau d'avant la série
    if (attente !== null && cum >= attente) { remontees++; attente = null; }
    const j = jours[p.jour] || (jours[p.jour] = { m: 0, g: 0 }); j.m += rm; j.g += rg;
  }
  const J = Object.values(jours), jg = J.filter((j) => j.g > j.m).length;
  return {
    paris, gagnes, perdus: paris - gagnes, mise: r2(mise), gains: r2(gains), net: r2(gains - mise),
    refMise: r2(refM), refNet: r2(refG - refM), // à masse égale : 1 neurone par combinaison
    retour100: refM ? Math.round(refG / refM * 100) : 0, // retour pour 100 neurones joués à masse égale
    pireSerie: pire, series, remontees, jours: J.length, joursGagnants: jg,
  };
}

// Tous les joueurs : stats générales et par famille de jeu. Paris réglés seulement, jusqu'à « au » inclus.
export async function statsJeu(db, au, debut = '0000-01-01') {
  const rows = (await db.prepare(`SELECT p.user_id, u.pseudo, p.jour, p.t, p.nb, p.mise, p.total, p.statut, p.gains FROM bj_paris p JOIN users u ON u.id = p.user_id
    WHERE p.statut IN ('gagne', 'perdu', 'rembourse') AND u.banni = 0 AND p.jour >= ? AND p.jour <= ? ORDER BY p.jour, COALESCE(p.heure, 0), p.id`).bind(debut, au || jourParis(1)).all()).results || [];
  const J = new Map();
  for (const r of rows) {
    let x = J.get(r.user_id); if (!x) { x = { id: r.user_id, pseudo: r.pseudo, tout: [], f: {} }; J.set(r.user_id, x); }
    x.tout.push(r); const k = famille(r.t); (x.f[k] = x.f[k] || []).push(r);
  }
  const comptes = (await db.prepare('SELECT user_id, capital, banque, dette FROM bj_comptes').all()).results || [];
  const C = new Map(comptes.map((c) => [c.user_id, c]));
  const eng = (await db.prepare("SELECT user_id, SUM(total) AS t FROM bj_paris WHERE statut = 'attente' GROUP BY user_id").all()).results || [];
  const E = new Map(eng.map((e) => [e.user_id, e.t || 0]));
  // jours de jeu depuis l'arrivée (jours avec au moins une sélection), affichés à côté de la dette envers Picsou
  const jj = (await db.prepare('SELECT user_id, COUNT(DISTINCT jour) AS n FROM bj_paris GROUP BY user_id').all()).results || [];
  const JJ = new Map(jj.map((j) => [j.user_id, j.n || 0]));
  return [...J.values()].map((x) => {
    const c = C.get(x.id) || { capital: 0, banque: 0, dette: 0 };
    return { id: x.id, pseudo: x.pseudo, tout: indicateurs(x.tout),
      familles: ORDRE_F.filter((k) => x.f[k]).map((k) => ({ k, nom: FAMILLES[k], ...indicateurs(x.f[k]) })),
      // gestion du capital : ce que vaut le compte (disponible + banque + engagé − 2 × dette).
      // La dette compte double : celui qui rembourse Picsou monte au classement, celui qui garde sa dette est pénalisé.
      valeur: r2(c.capital + c.banque + (E.get(x.id) || 0) - 2 * c.dette), dette: r2(c.dette), joursJeu: (JJ.get(x.id) || 0) };
  });
}

// Classements : par jeu (net à masse égale), meilleur gestionnaire (valeur du compte), régularité (jours gagnants)
export function classements(S) {
  const out = { familles: {}, general: [], gestion: [], regularite: [] };
  for (const k of ORDRE_F) {
    out.familles[k] = S.map((x) => { const f = x.familles.find((y) => y.k === k); return f && f.paris >= MIN_TYPE ? { pseudo: x.pseudo, paris: f.paris, gagnes: f.gagnes, refNet: f.refNet, retour100: f.retour100 } : null; })
      .filter(Boolean).sort((a, b) => b.refNet - a.refNet || b.gagnes - a.gagnes).slice(0, 10);
  }
  const ok = S.filter((x) => x.tout.paris >= MIN_TOUT);
  out.general = ok.map((x) => ({ pseudo: x.pseudo, paris: x.tout.paris, gagnes: x.tout.gagnes, refNet: x.tout.refNet, retour100: x.tout.retour100 })).sort((a, b) => b.refNet - a.refNet).slice(0, 10);
  out.gestion = ok.map((x) => ({ pseudo: x.pseudo, paris: x.tout.paris, valeur: x.valeur, dette: x.dette, joursJeu: x.joursJeu })).sort((a, b) => b.valeur - a.valeur).slice(0, 10);
  out.regularite = S.filter((x) => x.tout.jours >= MIN_JOURS).map((x) => ({ pseudo: x.pseudo, jours: x.tout.jours, joursGagnants: x.tout.joursGagnants, pireSerie: x.tout.pireSerie }))
    .sort((a, b) => (b.joursGagnants / b.jours) - (a.joursGagnants / a.jours) || b.jours - a.jours || a.pireSerie - b.pireSerie).slice(0, 10);
  return out;
}

// Poids de chaque joueur pour la synthèse pondérée, par famille de jeu, d'après ses paris réglés AVANT le jour donné.
// poids = 1 + (retour à masse égale − 1) × n ÷ (n + 30), borné entre 0,5 et 2,5 :
// un joueur qui a peu joué garde un poids proche de 1 (pas de jugement sur quelques paris), un joueur régulièrement
// rentable dans un jeu pèse plus dans ce jeu, un joueur régulièrement perdant pèse moins.
export async function poids(db, avant) {
  const rows = (await db.prepare(`SELECT user_id, t, nb, mise, gains FROM bj_paris WHERE statut IN ('gagne', 'perdu') AND jour < ?`).bind(avant).all()).results || [];
  const A = {};
  for (const r of rows) { const k = r.user_id + '|' + famille(r.t), a = A[k] || (A[k] = { m: 0, g: 0, n: 0 }); a.m += r.nb; a.g += r.mise > 0 ? (r.gains || 0) / r.mise : 0; a.n++; }
  const W = {};
  for (const k in A) { const a = A[k], R = a.m ? a.g / a.m : 1; W[k] = Math.max(0.5, Math.min(2.5, 1 + (R - 1) * a.n / (a.n + 30))); }
  return W;
}
