// Outils communs pour lire les données publiques du PMU
export const BASE = 'https://online.turfinfo.api.pmu.fr/rest/client/1/programme';

export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/hippodrome( de| d'| du)?/g, '').replace(/[^a-z]/g, '');

// Retrouve une réunion du programme PMU d'après le nom d'hippodrome saisi (« Vincennes », « Beaumont de Lomagne »…).
// D'abord par nom contenu ; sinon on tolère une petite faute de frappe (ex. « Laumagne » pour « Lomagne »).
function ecart(a, b) {
  const m = a.length, n = b.length; if (Math.abs(m - n) > 3) return 99;
  let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const c = [i];
    for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[n];
}
// Deux noms d'hippodrome désignent-ils le même ? (contenu l'un dans l'autre, ou une petite faute de frappe)
export function memeHippo(x, y) {
  const a = norm(x), b = norm(y);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const h = a.length < b.length ? a : b;
  return h.length >= 5 && ecart(a, b) <= Math.max(1, Math.floor(h.length / 6));
}
// Sons proches ramenés à la même écriture (« Mauchenchy » / « Mauquenchy », « Kagnes » / « Cagnes »…)
const phon = (s) => s.replace(/sch|sh|ch/g, 's').replace(/qu|ck|q|c(?=[aou])|k/g, 'k').replace(/c(?=[eiy])/g, 's')
  .replace(/ph/g, 'f').replace(/y/g, 'i').replace(/h/g, '').replace(/(.)\1+/g, '$1');
// num : numéro de la réunion dans le fichier (« Réunion 5 »), utilisé en dernier recours
export function trouverReunion(reunions, nom, num) {
  const L = reunions || [];
  // 29/12/2026 (Bruno : « C'est marqué la synthèse arrive » à
  // Cagnes-sur-Mer) : une réunion remplie dans le fichier mais dont la
  // case hippodrome est restée vide n'est plus jetée. On la rattache par
  // son numéro de réunion, qui est écrit dans le fichier (« Réunion 3 »),
  // et le nom juste est ensuite remis d'après le programme du jour.
  const n0 = parseInt(String(num || '').replace(/\D/g, ''), 10);
  // abréviations courantes : « St Brieuc », « Ste-… »
  const h = norm(String(nom || '').replace(/\bste?\b\.?/gi, (m) => (/e/i.test(m.slice(2, 3)) ? 'sainte ' : 'saint ')));
  if (!h) return n0 > 0 ? (L.find((x) => x.numOfficiel === n0) || null) : null;
  const noms = (r) => [norm(r.hippodrome && r.hippodrome.libelleCourt), norm(r.hippodrome && r.hippodrome.libelleLong)].filter(Boolean);
  const exacte = L.find((r) => noms(r).some((a) => a.includes(h) || h.includes(a)));
  if (exacte) return exacte;
  // nom approchant : faute de frappe ou mot mal entendu à la dictée
  const d1 = (a, b) => Math.min(ecart(a, b), ecart(phon(a), phon(b)));
  // le nom complet, ou son début quand le PMU l'allonge (« Kagnes » / « CAGNES/MER »)
  const dist = (r) => Math.min(99, ...noms(r).map((a) => Math.min(d1(a, h), a.length > h.length ? d1(a.slice(0, h.length), h) + 1 : 99)));
  const T = L.map((r) => ({ r, d: dist(r) })).sort((a, b) => a.d - b.d);
  const best = T[0], second = T[1];
  if (best && h.length >= 5) {
    if (best.d <= Math.max(1, Math.floor(h.length / 6))) return best.r;
    // plus tolérant (2 lettres sur 8…), à condition qu'aucune autre réunion ne soit aussi proche
    if (best.d <= Math.max(2, Math.floor(h.length / 4)) && (!second || second.d > best.d)) return best.r;
  }
  // dernier recours : même numéro de réunion que dans le fichier, avec un nom qui ressemble encore un peu
  if (n0 > 0) { const r = L.find((x) => x.numOfficiel === n0); if (r && h.length >= 4 && dist(r) <= Math.ceil(h.length / 2)) return r; }
  return null;
}

// 16/12/2026 : petite mémoire de 30 s dans l'isolat — une fiche de la Vitrine relisait le programme complet du jour
// dans la base une fois par course publiée (5 à 8 s d'attente). On garde le texte (chaque appel reçoit sa propre copie).
const MEM = new Map(), MEM_MS = 30000;
function memLire(cle, now) { const m = MEM.get(cle); return m && m.t > now && m.expire > now ? m : null; }
function memPoser(cle, data, expire, now) { if (MEM.size > 60) MEM.clear(); MEM.set(cle, { data, expire, t: now + MEM_MS }); }
export async function cache(db, cle, ttlSec, fn) {
  const now = Date.now();
  const m = memLire(cle, now); if (m) return JSON.parse(m.data);
  const r = await db.prepare('SELECT data, expire FROM pmu_cache WHERE cle = ?').bind(cle).first();
  if (r && r.expire > now) memPoser(cle, r.data, r.expire, now);
  if (r && r.expire > now) return JSON.parse(r.data);
  let data;
  try { data = await fn(); } catch (e) { if (r) return JSON.parse(r.data); throw e; }
  if (data !== undefined && data !== null) {
    const txt = JSON.stringify(data);
    await db.prepare('INSERT INTO pmu_cache (cle, data, expire) VALUES (?, ?, ?) ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire')
      .bind(cle, txt, now + ttlSec * 1000).run();
    memPoser(cle, txt, now + ttlSec * 1000, now);
  }
  return data;
}

// Ménage du cache (05/12/2026) : le cache avait grossi jusqu'à ~370 Mo (programmes complets de chaque jour gardés
// pour toujours). Les données périmées depuis plus de 7 jours ne servent plus (elles ne sont relues qu'en secours si le
// PMU ne répond pas, pour un jour en cours) : on les efface par petits lots, au plus une fois toutes les 10 minutes par instance.
// Les marqueurs à très longue durée (réparations faites, recalculs…) ne sont pas touchés : leur date n'expire pas.
let _menage = 0, _idx = false;
export async function menageCache(db) {
  if (Date.now() - _menage < 10 * 60000) return 0;
  _menage = Date.now();
  if (!_idx) { await db.prepare('CREATE INDEX IF NOT EXISTS pmu_cache_exp ON pmu_cache (expire)').run(); _idx = true; }
  const r = await db.prepare('DELETE FROM pmu_cache WHERE cle IN (SELECT cle FROM pmu_cache INDEXED BY pmu_cache_exp WHERE expire < ? LIMIT 300)').bind(Date.now() - 7 * 86400000).run();
  return (r && r.meta && r.meta.changes) || 0;
}

export async function get(url) {
  // 8 secondes au plus : si le PMU ne répond pas, la page n'attend pas indéfiniment (on garde la donnée en cache)
  const r = await fetch(url, { headers: { 'accept': 'application/json', 'user-agent': 'Mozilla/5.0 (N-TURF)' }, signal: AbortSignal.timeout(8000) });
  if (r.status === 204 || r.status === 404) return null;
  if (!r.ok) throw new Error('PMU ' + r.status);
  return r.json();
}

// Courses étrangères (ex. Mons) : le PMU n'y propose que des « e-paris » (E_SIMPLE_GAGNANT, E_COUPLE_PLACE, E_TRIO…).
// On lit leur type sans le « E_ » : ce sont les mêmes rapports pour 1 €. Si un pari existe en version normale ET « e- », la version normale passe devant.
// « E_ » = pari du PMU sur internet ; « _INTERNATIONAL » = simples des courses étrangères (13/12/2026)
export const typeDe = (b) => String((b && b.typePari) || '').replace(/^E_/, '').replace(/_INTERNATIONAL$/, '');
export const prefere = (cur, b) => !cur || (cur.audience !== 'NATIONAL' && b.audience === 'NATIONAL') || (/^E_/.test(cur.typePari || '') && !/^E_/.test(b.typePari || '') && (cur.audience === b.audience || b.audience === 'NATIONAL'));
const LIB = {
  TIERCE: 'Tiercé', QUARTE_PLUS: 'Quarté+', QUINTE_PLUS: 'Quinté+',
  SIMPLE_GAGNANT: 'Gagnant', SIMPLE_PLACE: 'Placé', COUPLE_GAGNANT: 'Couplé gagnant', COUPLE_PLACE: 'Couplé placé',
  COUPLE_ORDRE: 'Couplé ordre', TRIO: 'Trio', TRIO_ORDRE: 'Trio ordre', DEUX_SUR_QUATRE: '2 sur 4', SUPER_QUATRE: 'Super 4',
};

const numsComb = (c) => String(c || '').split(/[^0-9]+/).filter(Boolean).map(Number).filter((n) => n > 0);
const COMB_UTILE = /^(SIMPLE_GAGNANT|COUPLE_GAGNANT|COUPLE_ORDRE|TRIO|TRIO_ORDRE|SUPER_QUATRE|.*MULTI)$/;

// ---------- Dead-heat (chevaux ex aequo, que la photo-finish n'a pas pu départager) ----------
// Le PMU donne l'arrivée place par place : [[10],[2],[15],[3,14]] = le 3 et le 14 sont 4es ensemble (Quinté du 02/12/2026).
// Autrefois on ne gardait que le 1er cheval de chaque place : le 14 disparaissait, l'arrivée n'avait que 4 chevaux
// et le concours, les tickets et les statistiques du jour ne se calculaient pas.
export const groupesArrivee = (c) => (Array.isArray(c && c.ordreArrivee) ? c.ordreArrivee : [])
  .map((x) => (Array.isArray(x) ? x : [x]).map(Number).filter((n) => n > 0)).filter((g) => g.length);
// Arrivée à plat, tous les chevaux (10-2-15-3-14)
export const arriveeDe = (c) => groupesArrivee(c).flat();
// Les ex aequo : [{ rang: 4, chevaux: [3, 14] }]
export function exAequo(G) {
  const out = []; let rang = 1;
  for (const g of G || []) { if (g.length > 1) out.push({ rang, chevaux: g.slice() }); rang += g.length; }
  return out;
}
// Rang officiel d'un cheval (ex aequo : même rang ; 0 s'il n'est pas classé)
export function rangDe(G, n) { let r = 1; for (const g of G || []) { if (g.includes(+n)) return r; r += g.length; } return 0; }
// Les ordres d'arrivée possibles jusqu'à la 5e place : une ligne par façon de ranger les ex aequo
// ([[10],[2],[15],[3,14]] → 10-2-15-3-14 et 10-2-15-14-3). Sans dead-heat : une seule ligne, l'arrivée.
export function variantesArrivee(G, places = 5) {
  const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms(a.slice(0, i).concat(a.slice(i + 1))).map((p) => [x].concat(p))));
  let out = [[]], pos = 0;
  for (const g of G || []) {
    const P = pos < places && g.length > 1 ? perms(g) : [g];
    out = out.flatMap((v) => P.map((p) => v.concat(p)));
    if (out.length > 24) out = out.slice(0, 24);
    pos += g.length;
  }
  return out.filter((v) => v.length);
}
// Les rapports qui valent pour un ordre d'arrivée donné (rapports avec combinaison, voir lireRapports)
// (à n'utiliser que s'il y a dead-heat : un rapport sans combinaison, ex. celui du fichier, est alors écarté
//  quand le PMU en publie un avec combinaison sous le même nom)
const cleNom = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function rapportsVariante(raps, v) {
  const A = (v || []).map(Number);
  const avecComb = new Set((raps || []).filter((r) => r && Array.isArray(r.comb) && r.comb.length).map((r) => cleNom(r.nom)));
  return (raps || []).filter((r) => {
    const cb = r && r.comb; if (!Array.isArray(cb) || !cb.length) return !avecComb.has(cleNom(r && r.nom));
    const nom = String(r.nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const top = A.slice(0, cb.length);
    if (top.length < cb.length) return false;
    if (/desordre/.test(nom)) return cb.every((n) => top.includes(n));
    if (/ordre|super 4/.test(nom) || nom === 'gagnant') return cb.every((n, i) => top[i] === n);
    if (/^(multi|mini multi|trio|couple gagnant)/.test(nom)) return cb.every((n) => top.includes(n));
    return true;
  });
}

export function lireRapports(blocs) {
  const out = [];
  if (!Array.isArray(blocs)) return out;
  const choisis = new Map();
  for (const b of blocs) {
    if (!b || b.rembourse) continue;
    const k = typeDe(b);
    if (!(k in LIB) && !/MULTI/.test(k)) continue;
    if (['TIERCE', 'QUARTE_PLUS', 'QUINTE_PLUS'].includes(k)) {
      if (b.audience && b.audience !== 'NATIONAL') continue;
      // le PMU écrit déjà le nom du pari dans le libellé (« Tiercé ordre », « Quarté+ désordre ») : on ne le répète pas,
      // sinon « Tiercé tiercé ordre » ne correspond à rien et le rapport reste « en attente »
      const libre = (r) => String(r.libelle || '').toLowerCase().replace(/^\s*(tierc[eé]|quart[eé]\s*\+?|quint[eé]\s*\+?)\s*/, '').trim();
      // la combinaison est gardée (sauf bonus) : en cas de dead-heat, le PMU publie un rapport par ordre d'arrivée possible
      out.push(...(b.rapports || []).filter((r) => Number(r.dividendePourUnEuro) > 0 && !String(r.combinaison || '').includes('NP')).map((r) => {
        const x = { nom: LIB[k] + ' ' + libre(r), euros: Number(r.dividendePourUnEuro) / 100 };
        const cb = numsComb(r.combinaison);
        if (cb.length && !/bonus/i.test(String(r.libelle || ''))) x.comb = cb;
        return x;
      }));
      // Tiercé avec un non-partant (règlement art. 79) : rapport « Tiercé 1 NP »
      if (k === 'TIERCE') { const np = (b.rapports || []).find((r) => Number(r.dividendePourUnEuro) > 0 && (String(r.combinaison || '').includes('NP') || /np|non/i.test(String(r.libelle || '')))); if (np) out.push({ nom: 'Tiercé 1 NP', euros: Number(np.dividendePourUnEuro) / 100 }); }
      continue;
    }
    const cur = choisis.get(k);
    if (prefere(cur, b)) choisis.set(k, b);
  }
  const multis = [...choisis.keys()].filter((k) => /MULTI/.test(k));
  const ordre = ['SIMPLE_GAGNANT', 'SIMPLE_PLACE', 'COUPLE_GAGNANT', 'COUPLE_PLACE', 'COUPLE_ORDRE', 'TRIO', 'TRIO_ORDRE', 'DEUX_SUR_QUATRE', ...multis, 'SUPER_QUATRE'];
  for (const k of ordre) {
    const b = choisis.get(k); if (!b) continue;
    for (const r of b.rapports || []) {
      const c = Number(r.dividendePourUnEuro);
      const comb = String(r.combinaison || '').trim();
      const estMulti = /MULTI/.test(k);
      if ((!comb && !estMulti) || comb.includes('NP') || !Number.isFinite(c) || c <= 0) continue;
      // Multi : le libellé PMU varie (« Multi en 6 », « Mini Multi en 6 », parfois « … chevaux ») :
      // on le ramène toujours à « (Mini) Multi en N » (N = 4 à 7), sinon le règlement ne retrouve pas le rapport
      const nomMulti = () => { const lib = String(r.libelle || ''); const m = lib.match(/multi\D*([4-7])\b/i) || lib.match(/\b([4-7])\s*chevaux/i);
        const mini = k === 'MINI_MULTI' || /mini/i.test(lib); return (mini ? 'Mini Multi' : 'Multi') + (m ? ' en ' + m[1] : ''); };
      const nom = estMulti ? nomMulti() : LIB[k];
      const avecComb = ['SIMPLE_PLACE', 'COUPLE_PLACE'].includes(k);
      const x = { nom: avecComb ? `${nom} ${comb}` : nom, euros: c / 100 };
      // dead-heat : plusieurs gagnants, couplés, trios, multis… on garde la combinaison pour payer la bonne
      if (COMB_UTILE.test(k) && numsComb(comb).length) x.comb = numsComb(comb);
      out.push(x);
    }
  }
  const vus = new Set();
  return out.filter((r) => { const k = r.nom + '|' + r.euros + '|' + (r.comb || []).join('-'); if (vus.has(k)) return false; vus.add(k); return true; });
}


// Les rapports simples sont-ils tous publiés ? (sinon, ne pas les garder longtemps en cache)
export function simplesComplets(blocs) {
  const r = lireRapports(blocs);
  return r.some((x) => String(x.nom || '') === 'Gagnant') && r.some((x) => /^Plac[ée]\s+\d+$/.test(String(x.nom || '')));
}

let _pret_preparer = false;
export async function preparer(db) {
  if (_pret_preparer) return; // une seule fois par instance (évite de relire la base à chaque requête)
  await db.prepare('CREATE TABLE IF NOT EXISTS pmu_cache (cle TEXT PRIMARY KEY, data TEXT NOT NULL, expire INTEGER NOT NULL)').run();
  _pret_preparer = true;
}

export function dateParam(u) {
  const m = String(u.searchParams.get('date') || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? m[1] + m[2] + m[3] : null;
}

// Mise en forme d'une course à partir des données brutes du PMU (participants, blocs de rapports)
function construire(c, parts, rapports) {
  const C = c.numOrdre;
  const FER = { DEFERRE_ANTERIEURS_POSTERIEURS: 'D4', DEFERRE_ANTERIEURS: 'DA', DEFERRE_POSTERIEURS: 'DP', PROTEGE_ANTERIEURS_POSTERIEURS: 'P4', PROTEGE_ANTERIEURS: 'PA', PROTEGE_POSTERIEURS: 'PP', PROTEGE_ANTERIEURS_DEFERRE_POSTERIEURS: 'PA DP', DEFERRE_ANTERIEURS_PROTEGE_POSTERIEURS: 'DA PP' };
  const OEIL = { OEILLERES_CLASSIQUE: 'Œillères', OEILLERES_AUSTRALIENNES: 'Œill. australiennes' };
  const dist = c.distance || 0;
  const partants = ((parts && parts.participants) || []).map((p) => ({
    n: p.numPmu, nom: p.nom, musique: p.musique || '', np: p.statut === 'NON_PARTANT', casaque: p.urlCasaque || '',
    age: p.age || null, sexe: p.sexe ? String(p.sexe).charAt(0) : '',
    monte: (p.driver || p.jockey || '').trim(), entr: (p.entraineur || '').trim(),
    fer: p.deferre ? (FER[p.deferre] || String(p.deferre).replace(/_/g, ' ').toLowerCase()) : '',
    recul: p.handicapDistance && dist && p.handicapDistance > dist ? p.handicapDistance - dist : 0,
    poids: p.handicapPoids ? p.handicapPoids / 10 : (p.poidsConditionMonte ? p.poidsConditionMonte / 10 : null),
    corde: p.placeCorde || null, oeil: OEIL[p.oeilleres] || '',
    cote: p.dernierRapportDirect && p.dernierRapportDirect.rapport ? p.dernierRapportDirect.rapport : (p.dernierRapportReference && p.dernierRapportReference.rapport ? p.dernierRapportReference.rapport : null),
    coteRef: p.dernierRapportReference && p.dernierRapportReference.rapport ? p.dernierRapportReference.rapport : null,
  })).sort((a, b) => a.n - b.n);
  const G = groupesArrivee(c), arrivee = G.flat(), ex = exAequo(G);
  return { num: C, exaequo: ex, variantes: ex.length ? variantesArrivee(G) : undefined, libelle: c.libelle || '', heure: c.heureDepart || null, discipline: c.discipline || '', distance: dist || null, specialite: c.specialite || '', allocation: c.montantPrix || null, conditions: c.conditions || '', corde: c.corde || '', categorie: c.categorieParticularite || '', partants, arrivee, definitive: rapports.length > 0, rapports };
}

const estQuinte = (c) => (c.paris || []).some((p) => p.codePari === 'QUINTE_PLUS');
// Rapports complets ? (pour une course Quinté+, le PMU publie le Quinté+ après les simples)
// 28/12/2026 (Bruno : Réunion 1 en attente alors que les résultats sont tombés) : on ne garde
// les rapports un jour entier que si les simples gagnant ET placé sont là. Sinon, une lecture
// trop tôt (rapports publiés par morceaux) restait en cache et bloquait les règlements Racing Life.
const complets = (c, rapports) => rapports.length > 0
  && rapports.some((x) => String(x.nom || '') === 'Gagnant')
  && rapports.some((x) => /^Plac[ée]\s+\d+$/.test(String(x.nom || '')))
  && (!estQuinte(c) || rapports.some((x) => /quint/i.test(String(x.nom || ''))));

// Détail d'une course : partants, arrivée, rapports
export async function detailCourse(db, d, R, c) {
  const C = c.numOrdre;
  const parts = await cache(db, `part-${d}-R${R}C${C}`, 1800, () => get(`${BASE}/${d}/R${R}/C${C}/participants`));
  let rapports = [];
  if (arriveeDe(c).length) {
    const cle = `rap3-${d}-R${R}C${C}`; // (nouvelle clé : l'ancienne a pu garder des rapports incomplets)
    try {
      let rap = await cache(db, cle, 60, () => get(`${BASE}/${d}/R${R}/C${C}/rapports-definitifs`));
      // courses étrangères : les paris « E_ » (couplés, trio… joués sur internet) ne sont publiés que dans les rapports « internet »
      const vus = new Set((Array.isArray(rap) ? rap : []).map(typeDe));
      const manque = (c.paris || []).some((x) => /^E_/.test(String(x.codePari || '')) && !vus.has(String(x.codePari).replace(/^E_/, '')));
      if (manque) {
        try { const web = await cache(db, `rapw-${d}-R${R}C${C}`, 60, () => get(`${BASE}/${d}/R${R}/C${C}/rapports-definitifs?specialisation=INTERNET`)); if (Array.isArray(web)) rap = (Array.isArray(rap) ? rap : []).concat(web.filter((b) => !vus.has(typeDe(b)))); } catch (e) { /* pas encore publiés */ }
      }
      rapports = lireRapports(rap);
    } catch (e) { rapports = []; } // rapports pas encore publiés : on garde l'arrivée
    if (complets(c, rapports)) await db.prepare('UPDATE pmu_cache SET expire = ? WHERE cle = ?').bind(Date.now() + 86400000, cle).run();
  }
  // Super Pick 5 (13/12/2026) : ses rapports (ordre, désordre, super désordre ; pour 1 €) s'ajoutent aux rapports officiels
  if (rapports.length && (c.paris || []).some((x) => /PICK/.test(String(x.codePari || '')))) {
    try { rapports.push(...rapportsPick5(await cache(db, `rap3-${d}-R${R}C${C}`, 60, () => get(`${BASE}/${d}/R${R}/C${C}/rapports-definitifs`))).map((r) => ({ nom: 'Super Pick 5 ' + r.type, euros: r.euros, comb: r.comb }))); } catch (e) { /* */ }
  }
  return construire(c, parts, rapports);
}

// Rapports Super Pick 5 des rapports définitifs du PMU, pour 1 € : [{ type: 'ordre' | 'désordre' | 'super désordre', euros, comb }]
// (la « tirelire » est écartée ; super désordre = deux chevaux inversés, un rapport par combinaison)
export function rapportsPick5(blocs) {
  const out = [];
  for (const b of Array.isArray(blocs) ? blocs : []) {
    if (!b || b.rembourse || !/PICK/.test(String(b.typePari || ''))) continue;
    for (const r of b.rapports || []) {
      // libellés PMU : « Super Pick5 Ordre », « Super Pick5 Désordre », « Super Pick5 Super Désordre », « … Tirelire », « … 1NP »
      const e = Number(r.dividendePourUnEuro), lib = String(r.libelle || '').toLowerCase().replace(/^\s*(super\s*)?pick\s*5\s*/, '');
      if (!(e > 0) || /tirelire/.test(lib)) continue;
      const type = /1\s*np|np/.test(lib) || String(r.combinaison || '').includes('NP') ? '1NP' : /super/.test(lib) && /d[ée]sordre/.test(lib) ? 'super désordre' : /d[ée]sordre/.test(lib) ? 'désordre' : /ordre/.test(lib) ? 'ordre' : 'désordre';
      out.push({ type, euros: e / 100, comb: numsComb(r.combinaison) });
    }
  }
  return out;
}

// Super Pick 5 joué en combiné sur les N premiers de la synthèse (2 € la ligne de 5 chevaux, rapports pour 1 €) :
// le plus petit N (5 à 8) qui contient les 5 premiers ; la ligne gagnante garde l'ordre de la synthèse, elle est payée
// en ordre ou en super désordre si sa combinaison est publiée telle quelle, sinon en désordre.
// raps : [{ type, euros, comb }] (rapportsPick5)
export function pick5Synthese(sel, arr, raps) {
  const A = (arr || []).slice(0, 5).map(Number), S = (sel || []).map(Number);
  if (A.length < 5) return null;
  const cnk = (n) => (n * (n - 1) * (n - 2) * (n - 3) * (n - 4)) / 120;
  for (let n = 5; n <= Math.min(8, S.length); n++) if (A.every((h) => S.slice(0, n).includes(h))) {
    const lignes = cnk(n), ligne = S.slice(0, n).filter((h) => A.includes(h)).join('-');
    const R = raps || [];
    const r = R.find((x) => x.type !== 'désordre' && (x.comb || []).join('-') === ligne) || R.find((x) => x.type === 'désordre');
    return { n, lignes, mise: lignes * 2, ligne, type: r ? r.type : null, euros: r ? r.euros : null, gain: r ? Math.round(r.euros * 2 * 100) / 100 : null };
  }
  return null;
}

// Toutes les courses d'une réunion en une fois.
// Le site gratuit de Cloudflare n'accepte que 50 requêtes à la base par appel : avec 8 ou 9 courses,
// l'ancienne méthode (course par course, 3 à 5 requêtes chacune) dépassait la limite dès que plusieurs
// courses étaient courues, et toute la réunion tombait en erreur (arrivées non affichées).
// Ici : 1 lecture groupée, les appels au PMU en parallèle, 1 écriture groupée.
export async function detailReunion(db, d, reu) {
  const R = reu.numOfficiel, L = reu.courses || [], now = Date.now();
  const cles = [];
  for (const c of L) { cles.push(`part-${d}-R${R}C${c.numOrdre}`); if (arriveeDe(c).length) cles.push(`rap3-${d}-R${R}C${c.numOrdre}`); }
  const vus = new Map();
  for (let i = 0; i < cles.length; i += 90) {
    const lot = cles.slice(i, i + 90);
    const r = await db.prepare(`SELECT cle, data, expire FROM pmu_cache WHERE cle IN (${lot.map(() => '?').join(',')})`).bind(...lot).all();
    for (const x of r.results || []) vus.set(x.cle, x);
  }
  const ecrire = [];
  // Donnée en cache si encore valable, sinon appel au PMU ; en cas d'échec du PMU, on garde l'ancienne donnée
  const lire = async (cle, url) => {
    const x = vus.get(cle);
    if (x && x.expire > now) return JSON.parse(x.data);
    try {
      const data = await get(url);
      if (data !== undefined && data !== null) ecrire.push({ cle, data });
      return data;
    } catch (e) { return x ? JSON.parse(x.data) : null; }
  };
  const courses = await Promise.all(L.map(async (c) => {
    const C = c.numOrdre;
    const parts = await lire(`part-${d}-R${R}C${C}`, `${BASE}/${d}/R${R}/C${C}/participants`);
    let rapports = [];
    if (arriveeDe(c).length) rapports = lireRapports(await lire(`rap3-${d}-R${R}C${C}`, `${BASE}/${d}/R${R}/C${C}/rapports-definitifs`));
    const det = construire(c, parts, rapports);
    for (const w of ecrire) if (w.cle === `part-${d}-R${R}C${C}`) w.expire = now + 1800000;
    for (const w of ecrire) if (w.cle === `rap3-${d}-R${R}C${C}`) w.expire = now + (complets(c, rapports) ? 86400000 : 60000);
    return det;
  }));
  // Une seule écriture pour tout ce qui a été rafraîchi (par lots de 30 : 3 valeurs par ligne, 100 au maximum)
  try {
    for (let i = 0; i < ecrire.length; i += 30) {
      const lot = ecrire.slice(i, i + 30);
      await db.prepare(`INSERT INTO pmu_cache (cle, data, expire) VALUES ${lot.map(() => '(?, ?, ?)').join(', ')} ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire`)
        .bind(...lot.flatMap((w) => [w.cle, JSON.stringify(w.data), w.expire || now + 60000])).run();
    }
  } catch (e) { /* le cache n'est qu'une économie : l'affichage passe quand même */ }
  return courses;
}

// Lecture groupée du cache : 1 lecture pour toutes les clés, les appels manquants au PMU en parallèle, 1 écriture.
// items : [{ cle, url, ttl: (data) => secondes ou 0 pour ne pas garder }] → Map cle → données (ou null)
export async function lotCache(db, items) {
  const now = Date.now(), vus = new Map(), out = new Map(), ecrire = [];
  const cles = [...new Set(items.map((x) => x.cle))];
  for (let i = 0; i < cles.length; i += 90) {
    const lot = cles.slice(i, i + 90);
    if (!lot.length) continue;
    const r = await db.prepare(`SELECT cle, data, expire FROM pmu_cache WHERE cle IN (${lot.map(() => '?').join(',')})`).bind(...lot).all();
    for (const x of r.results || []) vus.set(x.cle, x);
  }
  const faits = new Set();
  await Promise.all(items.map(async (it) => {
    if (faits.has(it.cle)) return; faits.add(it.cle);
    const x = vus.get(it.cle);
    if (x && x.expire > now) { out.set(it.cle, JSON.parse(x.data)); return; }
    try {
      const data = await get(it.url);
      out.set(it.cle, data);
      const ttl = data ? it.ttl(data) : 0;
      if (ttl > 0) ecrire.push([it.cle, JSON.stringify(data), now + ttl * 1000]);
    } catch (e) { out.set(it.cle, x ? JSON.parse(x.data) : null); }
  }));
  try {
    for (let i = 0; i < ecrire.length; i += 30) {
      const lot = ecrire.slice(i, i + 30);
      await db.prepare(`INSERT INTO pmu_cache (cle, data, expire) VALUES ${lot.map(() => '(?, ?, ?)').join(', ')} ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire`).bind(...lot.flat()).run();
    }
  } catch (e) {}
  return out;
}
