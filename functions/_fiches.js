// Fiches éditoriales des membres (cahier des charges du 30/11/2026, partie 1)
// Chaque membre publie ses sélections dans sa propre fiche, avec un en-tête de journal à son nom.
// Une publication = une course : plusieurs sélections (cheval du jour, simples, couplés, trio, multi,
// Tiercé, Quarté+, Quinté+, sélection libre) et une analyse facultative.
// Indépendant du jeu virtuel et des Pronos des membres (tables à part : fm_pubs, fm_profil).
// Bilan : 1 € par pari aux vrais rapports définitifs PMU, pour les jeux qui ont un rapport simple
// (cheval du jour = 1 € gagnant + 1 € placé). Tiercé, Quarté+, Quinté+ et sélections libres : résultat indiqué, sans mise.
// Règle n° 3 du site : une combinaison gagnante sans rapport n'est jamais comptée perdante (reste « en attente »).
import { BASE, cache, get } from './_pmu.js';
import { isoVersPmu, coursePm } from './_pm.js';

export const TYPES_F = {
  CDJ: 'Cheval du jour', SGP: 'Simple gagnant et placé', SG: 'Simple gagnant', SP: 'Simple placé',
  CG: 'Couplé gagnant', CP: 'Couplé placé', TR: 'Trio', MU: 'Multi', TI: 'Tiercé', QU: 'Quarté+', QN: 'Quinté+', SEL: 'Sélection',
};
// nombre de chevaux : [minimum, maximum]
const NB = { CDJ: [1, 1], SGP: [1, 4], SG: [1, 4], SP: [1, 4], CG: [2, 4], CP: [2, 4], TR: [3, 5], MU: [4, 7], TI: [3, 8], QU: [4, 8], QN: [5, 8], SEL: [1, 8] };
// jeux qui n'existent pas au PMU sur les courses de 7 partants ou moins (seuls les jeux en ordre y sont proposés)
const PAS_PETITE = ['CG', 'CP', 'TR', 'MU', 'TI', 'QU', 'QN'];
// Spécialités qu'un pronostiqueur peut déclarer sur sa fiche (déclarées, à distinguer de ses statistiques réelles)
export const SPECIALITES = ['Trot attelé', 'Trot monté', 'Plat', 'Obstacles', 'Simple', 'Couplé', '2 sur 4', 'Trio', 'Multi', 'Tiercé', 'Quarté+', 'Quinté+'];
export const EN_EUROS = ['CDJ', 'SGP', 'SG', 'SP', 'CG', 'CP', 'TR', 'MU'];

let _pret = false;
export async function prepFiches(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fm_pubs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL,
      hippo TEXT, heure INTEGER, user_id INTEGER NOT NULL, sels TEXT NOT NULL, analyse TEXT,
      statut TEXT NOT NULL DEFAULT 'attente', mise REAL, gains REAL, detail TEXT, essai INTEGER,
      cree TEXT NOT NULL DEFAULT (datetime('now')), maj TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (jour, reunion, course, user_id))`),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_jour ON fm_pubs (jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_user ON fm_pubs (user_id, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_statut ON fm_pubs (statut, jour)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fm_profil (user_id INTEGER PRIMARY KEY, devise TEXT, maj TEXT)'),
  ]);
  // Vitrine des pronostiqueurs (04/12/2026) : spécialités déclarées par le pronostiqueur (la « devise » devient sa présentation)
  try { await db.prepare('ALTER TABLE fm_profil ADD COLUMN specialites TEXT').run(); } catch (e) { /* déjà là */ }
  _pret = true;
}

// Contrôle d'une liste de sélections envoyée par la page. Renvoie { sels } ou { erreur }
export function controler(brut, partants) {
  const L = Array.isArray(brut) ? brut : [];
  if (!L.length) return { erreur: 'Ajoute au moins une sélection.' };
  if (L.length > 12) return { erreur: '12 sélections au maximum par course.' };
  const ok = new Set(partants.filter((p) => !p.np).map((p) => p.n));
  const nb = ok.size, petite = nb > 0 && nb <= 7;
  const out = [];
  for (const s of L) {
    const t = s && s.t;
    if (!TYPES_F[t]) return { erreur: 'Type de jeu inconnu.' };
    const ch = [];
    for (const v of Array.isArray(s.ch) ? s.ch : []) { const n = +v; if (n && !ch.includes(n)) ch.push(n); }
    const [a, b] = NB[t];
    if (ch.length < a || ch.length > b) return { erreur: `${TYPES_F[t]} : ${a === b ? a + ' cheval' : 'de ' + a + ' à ' + b + ' chevaux'}.` };
    const faux = ch.filter((n) => !ok.has(n));
    if (faux.length) return { erreur: `Le ${faux.join(', ')} ${faux.length > 1 ? 'ne sont pas partants' : "n'est pas partant"} dans cette course.` };
    if (petite && PAS_PETITE.includes(t)) return { erreur: `${TYPES_F[t]} : ce jeu n'existe pas sur une course de ${nb} partants (7 ou moins : seuls les jeux en ordre existent au PMU).` };
    if (t === 'SP' && nb > 0 && nb < 4) return { erreur: 'Pas de simple placé sur une course de moins de 4 partants.' };
    out.push({ t, ch });
  }
  if (out.filter((s) => s.t === 'CDJ').length > 1) return { erreur: 'Un seul cheval du jour.' };
  return { sels: out };
}

// ---------- Calcul des résultats ----------
function blocs(raw, re) {
  const L = (Array.isArray(raw) ? raw : []).filter((b) => b && re.test(String(b.typePari || '').replace(/^E_/, '')) && !b.rembourse);
  return L.find((b) => b.audience === 'NATIONAL') || L[0] || null;
}
const memes = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
function rapport(bloc, combo) {
  if (!bloc) return 0;
  for (const r of bloc.rapports || []) {
    const c = String(r.combinaison || '').split(/[-\s]+/).map(Number).filter(Boolean);
    if (c.length && memes(c, combo)) return (Number(r.dividendePourUnEuro) || 0) / 100;
  }
  return 0;
}
function combis(nums, k) {
  const out = [];
  const rec = (deb, cur) => { if (cur.length === k) { out.push(cur.slice()); return; } for (let i = deb; i < nums.length; i++) { cur.push(nums[i]); rec(i + 1, cur); cur.pop(); } };
  rec(0, []);
  return out;
}
// paris à 1 € d'une sélection (jeux à rapport simple)
function parisDe(s) {
  const P = [];
  if (s.t === 'CDJ' || s.t === 'SGP') s.ch.forEach((n) => { P.push({ t: 'SG', c: [n] }); P.push({ t: 'SP', c: [n] }); });
  if (s.t === 'SG' || s.t === 'SP') s.ch.forEach((n) => P.push({ t: s.t, c: [n] }));
  if (s.t === 'CG' || s.t === 'CP') combis(s.ch, 2).forEach((c) => P.push({ t: s.t, c }));
  if (s.t === 'TR') combis(s.ch, 3).forEach((c) => P.push({ t: 'TR', c }));
  if (s.t === 'MU') P.push({ t: 'MU', c: s.ch.slice() });
  return P;
}
// le pari est-il gagnant d'après l'arrivée (pour ne jamais compter perdant un pari gagnant dont le rapport manque)
function gagneArrivee(p, a, nb) {
  const places = nb >= 8 ? 3 : 2;
  if (p.t === 'SG') return a[0] === p.c[0];
  if (p.t === 'SP') return a.slice(0, places).includes(p.c[0]);
  if (p.t === 'CG') return a.length >= 2 && memes(p.c, a.slice(0, 2));
  if (p.t === 'CP') return a.length >= 3 && p.c.every((n) => a.slice(0, 3).includes(n));
  if (p.t === 'TR') return a.length >= 3 && memes(p.c, a.slice(0, 3));
  if (p.t === 'MU') return a.length >= 4 && a.slice(0, 4).every((n) => p.c.includes(n));
  return false;
}
// Tiercé / Quarté+ / Quinté+ / sélection : le résultat en clair, sans mise
function texteResultat(s, a) {
  const k = { TI: 3, QU: 4, QN: 5 }[s.t];
  if (k) {
    const top = a.slice(0, k);
    if (top.length < k) return { ok: false, txt: '' };
    const dans = top.filter((n) => s.ch.includes(n)).length;
    if (dans < k) return { ok: false, txt: `${dans} des ${k} premiers dans ta sélection` };
    const idx = top.map((n) => s.ch.indexOf(n));
    const ordre = idx.every((v, i) => !i || v > idx[i - 1]);
    return { ok: true, txt: `${TYPES_F[s.t]} dans la sélection, ${ordre ? 'dans l\'ordre' : 'dans le désordre'}` };
  }
  const n4 = a.slice(0, 4).filter((n) => s.ch.includes(n)).length;
  return { ok: n4 > 0, txt: `${n4} cheva${n4 > 1 ? 'ux' : 'l'} dans les 4 premiers` };
}

// Évalue toutes les sélections d'une publication. Renvoie null tant qu'un rapport manque pour un pari gagnant.
export function evaluerPub(sels, raw, np, arrivee, nb) {
  const B = {
    SG: blocs(raw, /^SIMPLE_GAGNANT$/), SP: blocs(raw, /^SIMPLE_PLACE$/), CG: blocs(raw, /^COUPLE_GAGNANT$/),
    CP: blocs(raw, /^COUPLE_PLACE$/), TR: blocs(raw, /^TRIO$/), MU: blocs(raw, /^MULTI$|^E_MULTI$/),
  };
  let mise = 0, gains = 0, attente = false;
  const detail = sels.map((s) => {
    if (!EN_EUROS.includes(s.t)) return { t: s.t, ...texteResultat(s, arrivee) };
    let m = 0, g = 0;
    const P = parisDe(s).map((p) => {
      if (p.c.some((n) => np.includes(n))) return { t: p.t, c: p.c, r: 0, np: 1 };
      let r;
      if (p.t === 'MU') {
        const lib = new RegExp('en\\s*' + p.c.length + '$', 'i');
        const bloc = B.MU && (B.MU.rapports || []).find((x) => lib.test(String(x.libelle || '').trim()));
        r = gagneArrivee(p, arrivee, nb) && bloc ? (Number(bloc.dividendePourUnEuro) || 0) / 100 : 0;
      } else r = rapport(B[p.t], p.c);
      if (!r && gagneArrivee(p, arrivee, nb)) attente = true;
      m += 1; g += r;
      return { t: p.t, c: p.c, r: Math.round(r * 100) / 100 };
    });
    mise += m; gains += g;
    return { t: s.t, mise: m, gains: Math.round(g * 100) / 100, paris: P };
  });
  if (attente) return null;
  return { mise, gains: Math.round(gains * 100) / 100, detail };
}

// Calcule les publications en attente dont la course est courue (quelques courses à chaque appel)
export async function verifierFiches(db, max = 5) {
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }), now = Date.now();
  const r = await db.prepare(`SELECT jour, reunion, course, MIN(COALESCE(essai, 0)) AS e FROM fm_pubs WHERE statut = 'attente' AND jour <= ?
    AND (heure IS NULL OR heure < ?) GROUP BY jour, reunion, course HAVING e < ? ORDER BY e, jour LIMIT ?`).bind(auj, now, now - 120000, max).all();
  for (const x of r.results || []) {
    await db.prepare("UPDATE fm_pubs SET essai = ? WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(now, x.jour, x.reunion, x.course).run();
    try { await calculerCourse(db, x.jour, x.reunion, x.course); } catch (e) { /* on réessaiera */ }
  }
}
export async function calculerCourse(db, jour, R, C) {
  const info = await coursePm(db, jour, R, C);
  if (!info || !(info.arrivee || []).length) return info;
  const d = isoVersPmu(jour);
  let raw = null;
  try { raw = await cache(db, `rapraw-${d}-R${R}C${C}`, 120, () => get(`${BASE}/${d}/R${R}/C${C}/rapports-definitifs`)); } catch (e) { raw = null; }
  if (!Array.isArray(raw) || !raw.length) return info;
  const np = info.partants.filter((p) => p.np).map((p) => p.n), nb = info.partants.length - np.length;
  const L = (await db.prepare("SELECT id, sels FROM fm_pubs WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(jour, R, C).all()).results || [];
  const q = [];
  for (const p of L) {
    let sels = []; try { sels = JSON.parse(p.sels || '[]'); } catch (e) { sels = []; }
    const e = evaluerPub(sels, raw, np, info.arrivee, nb);
    if (e) q.push(db.prepare("UPDATE fm_pubs SET statut = 'calcule', mise = ?, gains = ?, detail = ? WHERE id = ?").bind(e.mise, e.gains, JSON.stringify(e.detail), p.id));
  }
  if (q.length) await db.batch(q);
  return info;
}

// Bilan en euros d'un ou plusieurs membres sur une période (null = depuis le début, 'AAAA-MM' = un mois)
export async function bilans(db, ids, mois) {
  if (!ids.length) return {};
  const ph = ids.map(() => '?').join(',');
  const f = mois ? 'AND substr(jour, 1, 7) = ?' : '';
  const r = await db.prepare(`SELECT user_id, COUNT(*) AS n, SUM(mise) AS mise, SUM(gains) AS gains FROM fm_pubs WHERE statut = 'calcule' AND user_id IN (${ph}) ${f} GROUP BY user_id`).bind(...ids, ...(mois ? [mois] : [])).all();
  const out = {};
  for (const x of r.results || []) { const m = Math.round((x.mise || 0) * 100) / 100, g = Math.round((x.gains || 0) * 100) / 100; out[x.user_id] = { pubs: x.n, mise: m, gains: g, net: Math.round((g - m) * 100) / 100 }; }
  return out;
}
