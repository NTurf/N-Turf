// LA BALANÇOIRE À L'ÉTRANGER (05/12/2026) : Suède et Finlande, courses du programme public d'ATG.
// Choix fait pour commencer (Bruno laisse juger, on corrigera si besoin) : une tirelire, une banque de Picsou, une dette et un
// classement PAR PAYS, séparés de La Balançoire française (tables bi_*, rien n'est mélangé avec bj_* ni avec la synthèse
// et les statistiques françaises). Mêmes règles que la France : 20 neurones par jour (le complément est un prêt de Picsou),
// mise minimum 0,25 neurone par combinaison, clôture 5 minutes avant le départ.
// Paris proposés = ceux qui existent vraiment chez ATG sur chaque course, avec leurs vrais rapports :
//   Vinnare = Simple gagnant · Plats = Simple placé · Tvilling = Couplé (2 premiers dans le désordre)
//   Komb = Couplé ordre (2 premiers dans l'ordre) · Trio = Trio ordre (3 premiers dans l'ordre, c'est la règle suédoise).
// Rapports d'ATG pour 1 couronne (mise comprise), appliqués tels quels aux neurones. Un cheval retiré (non-partant) :
// la combinaison qui le contient est remboursée. Course annulée ou jamais courue : tout est remboursé.
import { cache, get } from './_pmu.js';
import { PAYS } from './_annuaire_int.js';

export const CREDIT = 20, MISE_MIN = 0.25, CLOTURE = 5 * 60000;
const ATG = 'https://www.atg.se/services/racinginfo/v1/api';
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
export const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });

export const TYPES = {
  SG: { nom: 'Simple gagnant', local: { SE: 'Vinnare', FI: 'Voittaja', NO: 'Vinner', DK: 'Vinder' }, k: 1, pool: 'vinnare' },
  SP: { nom: 'Simple placé', local: { SE: 'Plats', FI: 'Sija', NO: 'Plass', DK: 'Plads' }, k: 1, pool: 'plats' },
  CG: { nom: 'Couplé (désordre)', local: { SE: 'Tvilling', FI: 'Kaksari', NO: 'Tvilling', DK: 'Tvilling' }, k: 2, pool: 'tvilling' },
  CO: { nom: 'Couplé ordre', local: { SE: 'Komb', FI: 'Kaksari järjestyksessä', NO: 'Komb', DK: 'Komb' }, k: 2, ordre: true, pool: 'komb' },
  TO: { nom: 'Trio ordre', local: { SE: 'Trio', FI: 'Troikka', NO: 'Trippel', DK: 'Trio' }, k: 3, ordre: true, pool: 'trio' },
};
export const ORDRE = ['SG', 'SP', 'CG', 'CO', 'TO'];

let _pret = false;
export async function prepJeuInt(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS bi_comptes (user_id INTEGER NOT NULL, pays TEXT NOT NULL, capital REAL NOT NULL DEFAULT 0, banque REAL NOT NULL DEFAULT 0,
      dette REAL NOT NULL DEFAULT 0, jour TEXT NOT NULL DEFAULT '', cree TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, pays))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS bi_paris (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, pays TEXT NOT NULL, jour TEXT NOT NULL,
      rid TEXT NOT NULL, hippo TEXT, course INTEGER, heure INTEGER, t TEXT NOT NULL, jeu TEXT NOT NULL, nb INTEGER NOT NULL, mise REAL NOT NULL,
      total REAL NOT NULL, statut TEXT NOT NULL DEFAULT 'attente', gains REAL, detail TEXT, essai INTEGER, cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS bip_user ON bi_paris (user_id, pays, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS bip_statut ON bi_paris (statut, rid)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS bi_mouv (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, pays TEXT NOT NULL, quand TEXT NOT NULL DEFAULT (datetime('now')),
      type TEXT NOT NULL, montant REAL NOT NULL, texte TEXT, pari_id INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS bim_user ON bi_mouv (user_id, pays, id)'),
  ]);
  _pret = true;
}

// Compte du joueur dans un pays, renouvelé une fois par jour (le complément jusqu'à 20 est un prêt de Picsou)
export async function compteInt(db, uid, pays) {
  const auj = jourParis();
  await db.prepare('INSERT OR IGNORE INTO bi_comptes (user_id, pays) VALUES (?, ?)').bind(uid, pays).run();
  const avant = await db.prepare('SELECT * FROM bi_comptes WHERE user_id = ? AND pays = ?').bind(uid, pays).first();
  if (avant.jour !== auj) {
    const res = await db.prepare('UPDATE bi_comptes SET dette = ROUND(dette + MAX(0, ? - capital), 2), capital = MAX(capital, ?), jour = ? WHERE user_id = ? AND pays = ? AND jour != ?')
      .bind(CREDIT, CREDIT, auj, uid, pays, auj).run();
    const pret = r2(Math.max(0, CREDIT - avant.capital));
    if (res && res.meta && res.meta.changes && pret > 0) await db.prepare("INSERT INTO bi_mouv (user_id, pays, type, montant, texte) VALUES (?, ?, 'pret', ?, ?)")
      .bind(uid, pays, pret, `Crédit du jour : Picsou te prête ${pret.toFixed(2).replace('.', ',')} neurones pour revenir à ${CREDIT}`).run();
  }
  const c = await db.prepare('SELECT * FROM bi_comptes WHERE user_id = ? AND pays = ?').bind(uid, pays).first();
  const e = await db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS t FROM bi_paris WHERE user_id = ? AND pays = ? AND statut = 'attente'").bind(uid, pays).first();
  return { pays, capital: r2(c.capital), banque: r2(c.banque), dette: r2(c.dette), engages: r2(e.t), enAttente: e.n };
}

// ---------- Une course : partants, paris proposés, heure, résultats (jeu « vp » d'ATG, un seul appel) ----------
// Heure de départ en millisecondes. ATG donne l'heure avec ou sans fuseau ; sans fuseau, c'est l'heure de Suède.
export function msDepart(st) {
  if (!st) return null;
  if (/(Z|[+-]\d\d:?\d\d)$/.test(st)) { const t = Date.parse(st); return isNaN(t) ? null : t; }
  const t = Date.parse(st + 'Z'); if (isNaN(t)) return null;
  const loc = new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' }).replace(' ', 'T') + 'Z';
  return t - (Date.parse(loc) - t);
}
export async function courseInt(db, rid, ttl = 120) {
  const g = await cache(db, 'atg-vp-' + rid, ttl, () => get(`${ATG}/games/vp_${rid}`));
  const r = g && Array.isArray(g.races) ? g.races[0] : null;
  if (!r) return null;
  const P = r.pools || {};
  const paris = ORDRE.filter((t) => P[TYPES[t].pool] || (t === 'SG' || t === 'SP'));
  const starts = (r.starts || []).map((s) => ({ n: s.number, cheval: (s.horse && s.horse.name) || '', np: !!s.scratched,
    driver: s.driver ? [s.driver.firstName, s.driver.lastName].filter(Boolean).join(' ') : '',
    cote: s.pools && s.pools.vinnare && s.pools.vinnare.odds ? s.pools.vinnare.odds / 100 : null,
    place: s.result && s.result.place ? s.result.place : null }));
  const res = {};
  for (const t of ORDRE) { const x = P[TYPES[t].pool]; if (x && x.result) res[t] = x.result; }
  const fini = !!(res.SG && Array.isArray(res.SG.winners) && res.SG.winners.length);
  return { rid, hippo: (r.track && r.track.name) || '', num: r.number || null, nom: r.name || '', dist: r.distance || null, depart: r.startMethod || '',
    heure: msDepart(r.startTime), statut: r.status || '', annulee: /cancel/i.test(r.status || ''), paris, partants: starts, resultats: fini ? res : null };
}

// ---------- Les jeux ----------
const C = (n, k) => { if (k < 0 || n < k) return 0; let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); };
const A = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r *= (n - i); return n >= k ? r : 0; };
function combinaisons(L, k) { const out = []; const rec = (s, acc) => { if (acc.length === k) { out.push(acc.slice()); return; } for (let i = s; i < L.length; i++) rec(i + 1, [...acc, L[i]]); }; rec(0, []); return out; }
function arrangements(L, k) { const out = []; const rec = (acc, rest) => { if (acc.length === k) { out.push(acc.slice()); return; } rest.forEach((n, i) => rec([...acc, n], rest.filter((_, j) => j !== i))); }; rec([], L); return out; }
const uniq = (L) => { const o = []; for (const v of Array.isArray(L) ? L : []) { const n = +v; if (n > 0 && !o.includes(n)) o.push(n); } return o; };

// Contrôle d'un jeu : chevaux choisis (combiné), mise par combinaison. Ordre : dans l'ordre choisi, ou « tout ordre ».
export function controlerInt(b, dispo, partants) {
  const T = TYPES[b && b.t];
  if (!T) return { erreur: 'Type de jeu inconnu.' };
  if (!dispo.includes(b.t)) return { erreur: `${T.nom} : ce jeu n'est pas proposé sur cette course.` };
  const ok = partants.filter((p) => !p.np).map((p) => p.n);
  const ch = uniq(b.chevaux);
  const faux = ch.filter((n) => !ok.includes(n));
  if (faux.length) return { erreur: `Le ${faux.join(', ')} ${faux.length > 1 ? 'ne sont pas partants' : "n'est pas partant"}.` };
  const mise = r2(b.mise);
  if (!(mise >= MISE_MIN)) return { erreur: 'Minimum : 0,25 neurone par combinaison.' };
  if (mise > 1000) return { erreur: 'Montant trop élevé.' };
  if (ch.length < T.k) return { erreur: `${T.nom} : choisis au moins ${T.k} cheva${T.k > 1 ? 'ux' : 'l'}.` };
  const toutOrdre = !!T.ordre && (!!b.toutOrdre || ch.length > T.k);
  const nb = T.k === 1 ? ch.length : T.ordre ? (toutOrdre ? A(ch.length, T.k) : 1) : C(ch.length, T.k);
  if (!nb) return { erreur: 'Aucune combinaison.' };
  if (nb > 2000) return { erreur: `Trop de combinaisons (${nb}). Réduis ta sélection.` };
  return { jeu: { t: b.t, chevaux: ch, toutOrdre, mise, nb, total: r2(nb * mise) } };
}
export function ecrireInt(j) { return j.chevaux.join(TYPES[j.t].ordre && !j.toutOrdre ? ' - ' : ' ') + (j.toutOrdre ? ' (tout ordre)' : ''); }
function combosDe(j) {
  const T = TYPES[j.t];
  if (T.k === 1) return j.chevaux.map((n) => [n]);
  if (!T.ordre) return combinaisons(j.chevaux, T.k);
  return j.toutOrdre ? arrangements(j.chevaux, T.k) : [j.chevaux.slice(0, T.k)];
}
// Rapport d'ATG (pour 1 couronne, en centièmes) d'une combinaison, ou 0 si elle n'est pas gagnante
function rapport(t, res, L) {
  const R = res[t]; if (!R) return undefined;
  const W = R.winners;
  if (t === 'SG') return ((W || []).find((w) => w.number === L[0]) || {}).odds || 0;
  if (t === 'SP') { const all = [].concat(W && W.first || [], W && W.second || [], W && W.third || []); return (all.find((w) => w.number === L[0]) || {}).odds || 0; }
  const same = (a, b) => (TYPES[t].ordre ? a.length === b.length && a.every((n, i) => n === b[i]) : a.length === b.length && a.every((n) => b.includes(n)));
  return ((W || []).find((w) => Array.isArray(w.combination) && same(w.combination, L)) || {}).odds || 0;
}
// Gains d'un jeu, ou null si le rapport n'est pas encore publié
export function evaluerInt(j, crs) {
  const np = crs.partants.filter((p) => p.np).map((p) => p.n);
  if (crs.resultats && crs.resultats[j.t] === undefined && TYPES[j.t].k > 1) {
    // pas de rapport pour ce jeu (pas assez de partants, jeu non organisé) : remboursé
    return { gains: j.total, detail: [`${TYPES[j.t].nom} : pas de rapport publié sur cette course, remboursé`] };
  }
  let g = 0; const detail = [];
  for (const L of combosDe(j)) {
    if (L.some((n) => np.includes(n))) { g += j.mise; detail.push(L.join('-') + ' : remboursé (non-partant)'); continue; }
    const o = rapport(j.t, crs.resultats, L);
    if (o === undefined) return null;
    if (o > 0) { const v = r2(o / 100 * j.mise); g += v; detail.push(`${TYPES[j.t].nom} ${L.join('-')} : ${v.toFixed(2).replace('.', ',')} neurones (rapport ${(o / 100).toFixed(2).replace('.', ',')})`); }
  }
  return { gains: r2(g), detail };
}

// Règle les paris en attente dont la course est passée (quelques courses par appel)
export async function reglerInt(db, max = 3) {
  await prepJeuInt(db);
  const auj = jourParis(), now = Date.now();
  const L = (await db.prepare(`SELECT rid, jour, MIN(COALESCE(essai, 0)) AS e FROM bi_paris WHERE statut = 'attente' AND (heure IS NULL OR heure < ?)
    GROUP BY rid HAVING e < ? ORDER BY e LIMIT ?`).bind(now - 60000, now - 90000, max).all()).results || [];
  for (const x of L) {
    await db.prepare("UPDATE bi_paris SET essai = ? WHERE rid = ? AND statut = 'attente'").bind(now, x.rid).run();
    try {
      const crs = await courseInt(db, x.rid, 60);
      const paris = (await db.prepare("SELECT * FROM bi_paris WHERE rid = ? AND statut = 'attente'").bind(x.rid).all()).results || [];
      const q = [];
      if (!crs || crs.annulee || (!crs.resultats && x.jour < auj)) {
        for (const p of paris) q.push(...creditInt(db, p, p.total, 'rembourse', `Course annulée ou reportée : ${p.hippo || ''} C${p.course} remboursée`, ['Course annulée ou reportée : remboursé']));
      } else if (crs.resultats) {
        for (const p of paris) {
          const j = JSON.parse(p.jeu), e = evaluerInt(j, crs);
          if (!e) continue;
          const st = e.gains > 0 ? (e.gains === p.total && e.detail.every((d) => /rembours/i.test(d)) ? 'rembourse' : 'gagne') : 'perdu';
          q.push(...creditInt(db, p, e.gains, st, e.gains > 0 ? `${TYPES[p.t].nom} ${p.hippo || ''} C${p.course} : ${st === 'rembourse' ? 'remboursé' : 'gagné'}` : '', e.detail));
        }
      }
      if (q.length) await db.batch(q);
    } catch (e) { /* on réessaiera */ }
  }
}
function creditInt(db, x, gains, statut, texte, detail) {
  const g = r2(gains), L = [];
  if (g > 0) {
    L.push(db.prepare("INSERT INTO bi_mouv (user_id, pays, type, montant, texte, pari_id) SELECT ?, ?, 'gain', ?, ?, ? WHERE EXISTS (SELECT 1 FROM bi_paris WHERE id = ? AND statut = 'attente')").bind(x.user_id, x.pays, g, texte, x.id, x.id));
    L.push(db.prepare("UPDATE bi_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ? AND pays = ? AND EXISTS (SELECT 1 FROM bi_paris WHERE id = ? AND statut = 'attente')").bind(g, x.user_id, x.pays, x.id));
  }
  L.push(db.prepare("UPDATE bi_paris SET statut = ?, gains = ?, detail = ?, regle = datetime('now') WHERE id = ? AND statut = 'attente'").bind(statut, g, JSON.stringify(detail || []), x.id));
  return L;
}

// Classement du mois d'un pays : neurones misés et net (gains − mises) sur les paris réglés, au moins 5 paris
export async function classementInt(db, pays) {
  await prepJeuInt(db);
  const mois = jourParis().slice(0, 7);
  const L = (await db.prepare(`SELECT u.pseudo, COUNT(*) AS paris, ROUND(SUM(p.total), 2) AS mise, ROUND(SUM(COALESCE(p.gains, 0)), 2) AS gains
    FROM bi_paris p JOIN users u ON u.id = p.user_id WHERE p.pays = ? AND p.jour LIKE ? AND p.statut IN ('gagne', 'perdu', 'rembourse')
    GROUP BY p.user_id HAVING COUNT(*) >= 5 ORDER BY (SUM(COALESCE(p.gains, 0)) - SUM(p.total)) DESC LIMIT 30`).bind(pays, mois + '%').all()).results || [];
  return L.map((x) => ({ pseudo: x.pseudo, paris: x.paris, mise: x.mise, net: r2(x.gains - x.mise) }));
}
export { PAYS };
