// TICKET DU JOUR (cahier des charges, point 4) : le journal hippique quotidien de N-TURF.
// Plusieurs contributeurs autorisés publient leurs pronostics et leurs tickets course par course,
// sans validation préalable ; l'administrateur peut supprimer après coup (modération a posteriori).
// Tout est enregistré sous forme de données (pas d'images) pour les statistiques de chaque contributeur.
import { BASE, cache, get, preparer, lotCache, lireRapports, groupesArrivee, variantesArrivee, exAequo, rangDe } from './_pmu.js';
import NTT from './_ntt.js';
import { evaluer } from './_pm.js';
import { lireContenu, ecrireContenu } from './_auth.js';
import { nettoyer } from './_fc.js';

export const PARIS = Object.keys(NTT.PARIS).filter((p) => !NTT.PARIS[p].ancien); // Tiercé, Quarté+, Quinté+, Multi en 4 à 7, 2 sur 4, Trio, Super 4
// Codes PMU de chaque pari, pour ne proposer que ce qui existe sur la course
const CODES = { 'Tiercé': ['TIERCE'], 'Quarté+': ['QUARTE_PLUS'], 'Quinté+': ['QUINTE_PLUS'], 'Multi': ['MULTI', 'MINI_MULTI'], 'Multi en 4': ['MULTI', 'MINI_MULTI'], 'Multi en 5': ['MULTI', 'MINI_MULTI'], 'Multi en 6': ['MULTI', 'MINI_MULTI'], 'Multi en 7': ['MULTI', 'MINI_MULTI'], '2 sur 4': ['DEUX_SUR_QUATRE'], 'Trio': ['TRIO'], 'Super 4': ['SUPER_QUATRE'], 'Couplé gagnant': ['COUPLE_GAGNANT'], 'Couplé placé': ['COUPLE_PLACE'],
  'Couplé gagnant-placé': ['COUPLE_GAGNANT'], 'Simple gagnant': ['SIMPLE_GAGNANT', 'E_SIMPLE_GAGNANT'], 'Simple placé': ['SIMPLE_PLACE', 'E_SIMPLE_PLACE'], 'Simple gagnant-placé': ['SIMPLE_GAGNANT', 'E_SIMPLE_GAGNANT'] };
export const CHARTE = "La rubrique Ticket du jour fonctionne sur le principe de la publication libre par les contributeurs autorisés, avec modération a posteriori. L'administrateur conserve le droit de supprimer toute publication qu'il estime inadaptée ou ne correspondant pas à l'esprit de la rubrique.";
export const auj = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
// le lendemain (les contributeurs peuvent préparer la journée de demain)
export const demain = () => new Date(Date.now() + 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.split('-').reverse().join('');
const r2 = (x) => Math.round(x * 100) / 100;

let pret = false;
export async function initTd(db) {
  if (pret) return;
  await preparer(db);
  await db.batch([
    // droits : { pronos: bool, paris: [liste des paris permis] } — modifiables à tout moment par l'administrateur
    db.prepare(`CREATE TABLE IF NOT EXISTS td_contributeurs (user_id INTEGER PRIMARY KEY, signature TEXT NOT NULL, droits TEXT NOT NULL,
      actif INTEGER NOT NULL DEFAULT 1, accepte TEXT, cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS td_pubs (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL,
      hippodrome TEXT, course TEXT, auteur_id INTEGER NOT NULL, signature TEXT NOT NULL, type TEXT NOT NULL, chevaux TEXT, ticket TEXT,
      cout REAL, joue INTEGER NOT NULL DEFAULT 0, commentaire TEXT, cree TEXT NOT NULL DEFAULT (datetime('now')),
      supprime INTEGER NOT NULL DEFAULT 0, supprime_par INTEGER, supprime_quand TEXT, motif TEXT, resultat TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS td_pubs_date ON td_pubs (date, r, c)'),
  ]);
  pret = true;
}

// 13/12/2026 : le droit « Multi » d'avant vaut pour Multi en 4, 5, 6 et 7
export function lireDroits(s) {
  const dr = JSON.parse(s || '{}');
  if (Array.isArray(dr.paris) && dr.paris.includes('Multi')) dr.paris = [...new Set(dr.paris.filter((p) => p !== 'Multi').concat(['Multi en 4', 'Multi en 5', 'Multi en 6', 'Multi en 7']))];
  return dr;
}
// Le contributeur (ou null). L'administrateur est toujours contributeur : « Choix de Bruno », tous les droits.
export async function contributeur(db, u) {
  if (!u) return null;
  await initTd(db);
  let c = await db.prepare('SELECT * FROM td_contributeurs WHERE user_id = ?').bind(u.id).first();
  if (!c && u.role === 'admin') {
    await db.prepare('INSERT OR IGNORE INTO td_contributeurs (user_id, signature, droits) VALUES (?, ?, ?)').bind(u.id, 'Choix de Bruno', JSON.stringify({ pronos: true, paris: PARIS })).run();
    c = await db.prepare('SELECT * FROM td_contributeurs WHERE user_id = ?').bind(u.id).first();
  }
  if (!c || !c.actif) return null;
  return { ...c, droits: lireDroits(c.droits) };
}

// Programme d'un jour : réunions, courses (numéro, nom, heure, paris proposés, partants, arrivée)
export async function programme(db, iso) {
  const d = pmuDate(iso);
  const prog = await cache(db, 'prog-' + d, 60, () => get(`${BASE}/${d}`));
  return ((prog && prog.programme && prog.programme.reunions) || []).map((r) => ({
    r: r.numOfficiel, h: (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || ('R' + r.numOfficiel),
    france: !r.pays || !r.pays.code || r.pays.code === 'FRA',
    courses: (r.courses || []).map((c) => {
      const codes = (c.paris || []).map((p) => p.codePari);
      return { c: c.numOrdre, libelle: c.libelle || '', heure: Number(c.heureDepart) || 0, partants: c.nombreDeclaresPartants || 0,
        discipline: c.discipline || '', distance: c.distance || null,
        quinte: codes.includes('QUINTE_PLUS'), pick5: codes.some((x) => /PICK/.test(x)),
        paris: PARIS.filter((p) => (CODES[p] || []).some((k) => codes.includes(k))),
        // dead-heat : tous les chevaux ex aequo, leurs rangs et les ordres d'arrivée possibles
        ...(() => { const G = groupesArrivee(c), ex = exAequo(G); return { arrivee: G.flat(), groupes: G, exaequo: ex, variantes: ex.length ? variantesArrivee(G) : undefined }; })() };
    }),
  }));
}
export const trouver = (P, r, c) => { const R = P.find((x) => x.r === r); return R && R.courses.find((x) => x.c === c); };

// Résultat d'un pronostic (liste de chevaux dans l'ordre) face à l'arrivée officielle
export function resultatProno(L, arr, G) {
  const t3 = arr.slice(0, 3), t4 = arr.slice(0, 4), t5 = arr.slice(0, 5);
  const dans = (T) => T.length && T.every((h) => L.includes(h));
  const rg = G && G.length ? rangDe(G, L[0]) : arr.indexOf(L[0]) + 1; // dead-heat : rang officiel
  return { gagnant: rg === 1, place: rg >= 1 && rg <= 3, dans3: t3.filter((h) => L.includes(h)).length,
    trio: t3.length === 3 && dans(t3), multi: t4.length === 4 && dans(t4), quinte: t5.length === 5 && dans(t5), gagnantCite: L.includes(arr[0]) };
}

// Calcule les publications dont la course est courue et les rapports définitifs publiés (une fois pour toutes)
export async function resoudre(db, iso, P) {
  const att = (await db.prepare('SELECT * FROM td_pubs WHERE date = ? AND supprime = 0 AND resultat IS NULL').bind(iso).all()).results || [];
  if (!att.length) return;
  const now = Date.now(), d = pmuDate(iso), cles = new Map();
  for (const p of att) { const c = trouver(P, p.r, p.c); if (c && c.heure < now && c.arrivee.length >= 3) cles.set(`${p.r}-${p.c}`, c); }
  if (!cles.size) return;
  const items = [];
  for (const k of cles.keys()) {
    const [r, c] = k.split('-');
    items.push({ cle: `tdrap-${d}-R${r}C${c}`, url: `${BASE}/${d}/R${r}/C${c}/rapports-definitifs`, ttl: (x) => (Array.isArray(x) && x.some((b) => /^(E_)?SIMPLE_PLACE$/.test(b.typePari || '')) ? 86400 : 0) });
    items.push({ cle: `tdpart-${d}-R${r}C${c}`, url: `${BASE}/${d}/R${r}/C${c}/participants`, ttl: () => 3600 });
  }
  const L = await lotCache(db, items), faits = [];
  for (const p of att) {
    const k = `${p.r}-${p.c}`, c = cles.get(k); if (!c) continue;
    const [r, cc] = k.split('-');
    const blocs = L.get(`tdrap-${d}-R${r}C${cc}`);
    if (!Array.isArray(blocs) || !blocs.some((b) => /^(E_)?SIMPLE_PLACE$/.test(b.typePari || ''))) continue;
    const parts = L.get(`tdpart-${d}-R${r}C${cc}`);
    const partants = ((parts && parts.participants) || []).filter((x) => x.statut !== 'NON_PARTANT').length || c.partants;
    const raps = lireRapports(blocs), arr = c.arrivee;
    let res;
    if (p.type === 'coeur') {
      // 1 € gagnant + 1 € placé sur le coup de cœur, aux rapports officiels
      const n = JSON.parse(p.chevaux || '[]')[0], rang = rangDe(c.groupes, n);
      let g = 0, pl = 0;
      for (const x of raps) { if (x.nom === 'Gagnant' && rang === 1 && (!x.comb || x.comb[0] === n)) g = x.euros; const m = String(x.nom).match(/^Placé\s+(\d+)$/); if (m && +m[1] === n) pl = x.euros; }
      res = { arrivee: arr.slice(0, 5), rang: rang || null, gagne: r2(g), place: r2(pl), mise: 2 };
    } else if (p.type === 'jeu') {
      const t = JSON.parse(p.ticket || '{}'), np = ((parts && parts.participants) || []).filter((x) => x.statut === 'NON_PARTANT').map((x) => x.numPmu);
      const ev = evaluer(t.paris || [], blocs, np, arr, c.variantes), m = t.mise || 1;
      const NOM = { SG: 'Gagnant', SP: 'Placé', CG: 'Couplé gagnant', CP: 'Couplé placé', CO: 'Couplé ordre' };
      res = { arrivee: arr.slice(0, 5), mise: r2(ev.mise * m), gagne: r2(ev.gains * m), detail: ev.detail.filter((x) => x.r > 0 || x.np).map((x) => `${NOM[x.t] || x.t} ${x.c.join('-')} : ${x.np ? 'remboursé' : (x.r * m).toFixed(2).replace('.', ',') + ' €'}`) };
    }
    else if (p.type === 'prono') res = { arrivee: arr.slice(0, 5), ...resultatProno(JSON.parse(p.chevaux || '[]'), arr, c.groupes) };
    else {
      const t = JSON.parse(p.ticket || '{}');
      const g = NTT.gains(t, arr, raps, partants, ((parts && parts.participants) || []).filter((x) => x.statut === 'NON_PARTANT').map((x) => x.numPmu), c.variantes);
      if (g && g.attente) continue; // un rapport manque encore : on réessaiera
      const mise = r2(NTT.cout(t, partants));
      res = { arrivee: arr.slice(0, 5), mise, gagne: r2(g ? g.gagne : 0), detail: g ? g.detail : [] };
    }
    faits.push([JSON.stringify(res), p.id]);
  }
  for (let i = 0; i < faits.length; i += 20) {
    const lot = faits.slice(i, i + 20);
    await db.prepare(`UPDATE td_pubs SET resultat = CASE id ${lot.map(() => 'WHEN ? THEN ?').join(' ')} END WHERE id IN (${lot.map(() => '?').join(',')})`)
      .bind(...lot.flatMap((x) => [x[1], x[0]]), ...lot.map((x) => x[1])).run();
  }
}

// Les tickets du Quinté+ publiés par le fichier N-Turf (Choix Bruno…), gardés jour par jour (« tickets-AAAA-MM-JJ ») :
// calculés une fois pour toutes avec l'arrivée et les rapports définitifs du PMU, pour les statistiques du Ticket du jour.
export async function ticketsQuinte(db) {
  const L = (await db.prepare("SELECT cle FROM contenu WHERE cle LIKE 'tickets-____-__-__' ORDER BY cle").all()).results || [];
  const out = [];
  let appelsPmu = 0;
  for (const { cle } of L) {
    const iso = cle.slice(8);
    let r = await lireContenu(db, 'tdq-' + iso);
    // v2 (28/11) : 2 sur 4 / Trio / Multi / couplés saisis par place = chevaux en combiné → on recalcule ces jours-là
    if (!r || !r.final || (iso >= '2026-11-28' && r.v !== 2)) {
      if (iso > auj() || appelsPmu >= 4) continue; // pas encore couru, ou assez d'appels pour cette fois
      const T = await lireContenu(db, cle);
      if (!T || !Array.isArray(T.tickets) || !T.tickets.length) continue;
      appelsPmu++;
      try {
        const P = await programme(db, iso), now = Date.now();
        let R = null, C = null;
        for (const re of P) for (const c of re.courses) if (c.quinte) { R = re; C = c; }
        if (!C || C.heure > now || C.arrivee.length < 5) continue;
        const d = pmuDate(iso);
        const blocs = await cache(db, `tdqrap-${d}`, 600, () => get(`${BASE}/${d}/R${R.r}/C${C.c}/rapports-definitifs`));
        if (!Array.isArray(blocs) || !blocs.some((b) => /^(E_)?SIMPLE_PLACE$/.test(b.typePari || ''))) continue;
        const parts = await cache(db, `tdqpart-${d}`, 3600, () => get(`${BASE}/${d}/R${R.r}/C${C.c}/participants`));
        const partants = ((parts && parts.participants) || []).filter((x) => x.statut !== 'NON_PARTANT').length || C.partants;
        const raps = lireRapports(blocs), arr = C.arrivee;
        const np = ((parts && parts.participants) || []).filter((x) => x.statut === 'NON_PARTANT').map((x) => x.numPmu);
        let attente = false;
        const tk = T.tickets.map((t) => {
          const g = NTT.gains(t, arr, raps, partants, np, C.variantes); if (g && g.attente) attente = true;
          const manuel = t.gainManuel !== undefined && t.gainManuel !== null && t.gainManuel !== '';
          return { auteur: t.auteur || 'N-TURF', pari: t.pari, mise: r2(NTT.cout(t, partants)), gagne: r2(manuel ? parseFloat(t.gainManuel) || 0 : (g ? g.gagne : 0)), detail: g ? g.detail : [] };
        });
        r = { v: 2, final: !attente, date: iso, arrivee: arr.slice(0, 5), exaequo: C.exaequo && C.exaequo.length ? C.exaequo : undefined, tickets: tk,
          // pour le contre-contrôle : les rapports lus et les combinaisons gagnantes sans rapport
          manque: tk.flatMap((x) => (x.detail || []).filter((l) => /en attente/.test(l)).map((l) => x.pari + ' : ' + l)),
          lus: raps.filter((x) => /Tiercé|Quarté|Quinté/.test(x.nom)).map((x) => x.nom + ' ' + String(x.euros).replace('.', ',') + ' €'),
          bruts: blocs.filter((b) => ['TIERCE', 'QUARTE_PLUS', 'QUINTE_PLUS'].includes(String(b.typePari || '').replace(/^E_/, ''))).flatMap((b) => (b.rapports || []).map((x) => b.typePari + ' « ' + (x.libelle || '') + ' » ' + (x.combinaison || '') + ' : ' + (Number(x.dividendePourUnEuro) / 100) + ' €')) };
        if (r.final) await ecrireContenu(db, 'tdq-' + iso, r);
      } catch (e) { continue; }
    }
    out.push(r);
  }
  return out;
}

// Statistiques de chaque contributeur : seulement les publications non supprimées, faites avant la course, et calculées
export async function statsContributeurs(db) {
  const rows = (await db.prepare(`SELECT signature, auteur_id, type, joue, resultat FROM td_pubs WHERE supprime = 0 AND resultat IS NOT NULL`).all()).results || [];
  const S = new Map();
  for (const p of rows) {
    const k = p.auteur_id;
    const x = S.get(k) || { signature: p.signature, pronos: 0, gagnant: 0, place: 0, gagnantCite: 0, trio: 0, multi: 0, quinte: 0,
      coeurs: { n: 0, gagnants: 0, places: 0, mises: 0, gains: 0 }, tickets: { reel: { n: 0, gagnants: 0, mises: 0, gains: 0 }, theorique: { n: 0, gagnants: 0, mises: 0, gains: 0 } } };
    x.signature = p.signature;
    const r = JSON.parse(p.resultat);
    if (p.type === 'coeur') {
      const k2 = x.coeurs; k2.n++; if (r.rang === 1) k2.gagnants++; if (r.place > 0) k2.places++; k2.mises = r2(k2.mises + 2); k2.gains = r2(k2.gains + (r.gagne || 0) + (r.place || 0));
    } else if (p.type === 'prono') {
      x.pronos++; if (r.gagnant) x.gagnant++; if (r.place) x.place++; if (r.gagnantCite) x.gagnantCite++;
      if (r.trio) x.trio++; if (r.multi) x.multi++; if (r.quinte) x.quinte++;
    } else {
      const t = x.tickets[p.joue ? 'reel' : 'theorique'];
      t.n++; t.mises = r2(t.mises + (r.mise || 0)); t.gains = r2(t.gains + (r.gagne || 0)); if (r.gagne > 0) t.gagnants++;
    }
    S.set(k, x);
  }
  // + les tickets du Quinté+ du fichier N-Turf : ceux signés « Choix Bruno » comptent pour Choix de Bruno (l'administrateur)
  const adm = await db.prepare("SELECT c.user_id, c.signature FROM td_contributeurs c JOIN users u ON u.id = c.user_id WHERE u.role = 'admin' LIMIT 1").first();
  const vide = (sig) => ({ signature: sig, pronos: 0, gagnant: 0, place: 0, gagnantCite: 0, trio: 0, multi: 0, quinte: 0,
    coeurs: { n: 0, gagnants: 0, places: 0, mises: 0, gains: 0 }, tickets: { reel: { n: 0, gagnants: 0, mises: 0, gains: 0 }, theorique: { n: 0, gagnants: 0, mises: 0, gains: 0 } } });
  let TQ = []; try { TQ = await ticketsQuinte(db); } catch (e) { TQ = []; }
  for (const jour of TQ) for (const t of jour.tickets) {
    const k = /bruno/i.test(t.auteur) && adm ? adm.user_id : 'f-' + t.auteur;
    const x = S.get(k) || vide(/bruno/i.test(t.auteur) && adm ? adm.signature : t.auteur);
    const q = x.ticketsQuinte || (x.ticketsQuinte = { n: 0, gagnants: 0, mises: 0, gains: 0, jours: new Set() });
    if (!jour.final) q.incomplet = true;
    q.n++; q.mises = r2(q.mises + t.mise); q.gains = r2(q.gains + t.gagne); if (t.gagne > 0) q.gagnants++; q.jours.add(jour.date);
    S.set(k, x);
  }
  for (const x of S.values()) if (x.ticketsQuinte) x.ticketsQuinte.jours = x.ticketsQuinte.jours.size;
  const nb = (a) => a.pronos + a.coeurs.n + a.tickets.reel.n + a.tickets.theorique.n + (a.ticketsQuinte ? a.ticketsQuinte.n : 0);
  return [...S.values()].sort((a, b) => nb(b) - nb(a));
}

export { NTT };

// ---------- Les « à côté » du Ticket du jour, publiés avec les tickets du Quinté+ (page Administration > Tickets du jour) ----------
// X = { cheval: { r, c, n, commentaire }, reports: [{ r, c1, n1, c2, n2, pari: 'G'|'P', mise }], titre, texte }
// On complète avec le nom des chevaux, l'heure, l'arrivée, et le résultat calculé aux rapports définitifs du PMU.
// Cheval du jour : 1 € gagnant + 1 € placé. Report : la mise sur le 1er cheval, tout ce qu'il rapporte est rejoué sur le 2e.
export function aDesExtras(X) {
  return !!(X && (X.cheval || (X.reports && X.reports.length) || (X.autres && X.autres.length) || (X.texte && String(X.texte).trim()) || (X.quinte && String(X.quinte).trim())));
}
export async function extrasResultats(db, iso, X) {
  if (!aDesExtras(X)) return null;
  const N = (v) => { const n = parseInt(v, 10); return n > 0 && n < 100 ? n : 0; };
  const txt = (v, max) => { v = String(v || ''); if (!/<[a-z][^>]*>/i.test(v)) return v.slice(0, max); return nettoyer(v, max) || ''; };
  const out = { cheval: X.cheval && N(X.cheval.n) ? { r: N(X.cheval.r), c: N(X.cheval.c), n: N(X.cheval.n), pari: ['G', 'P'].includes(X.cheval.pari) ? X.cheval.pari : 'GP', commentaire: String(X.cheval.commentaire || '').slice(0, 200), texte: txt(X.cheval.texte, 3000) } : null,
    reports: (X.reports || []).filter((p) => N(p.n1) && N(p.n2)).map((p) => ({ r: N(p.r), c1: N(p.c1), n1: N(p.n1), c2: N(p.c2), n2: N(p.n2), pari: ['P', 'GP', 'PsG', 'GsP'].includes(p.pari) ? p.pari : 'G', mise: Math.round((Number(p.mise) || 1) * 100) / 100, commentaire: String(p.commentaire || '').slice(0, 200), texte: txt(p.texte, 3000) })),
    // textes de l'éditeur (gras, italique, souligné, listes) — nettoyés comme les fiches ; un ancien texte brut reste du texte
    titre: String(X.titre || '').slice(0, 80), texte: txt(X.texte, 5000), texteR: N(X.texteR),
    quinte: txt(X.quinte, 3000), // son mot sur le Quinté+ (12/12/2026)
    // tickets sur d'autres courses (couplé, trio, tiercé… en combiné, champ réduit ou champ total)
    autres: (X.autres || []).filter((t) => t && NTT.PARIS[t.pari] && NTT.FORMULES[t.formule] && N(t.r) && N(t.c)).map((t) => {
      const L = (a) => [...new Set((Array.isArray(a) ? a : []).map(N).filter(Boolean))];
      // champ total / réduit : le X garde sa place ; champ libre : une liste de chevaux par place
      const spec = Array.isArray(t.spec) ? t.spec.map((v) => (v === 'X' ? 'X' : N(v))).filter(Boolean).slice(0, 8) : undefined;
      const places = Array.isArray(t.places) ? t.places.map((p) => (p === 'X' ? 'X' : L(p))).filter((p) => p === 'X' || p.length).slice(0, 8) : undefined;
      return { r: N(t.r), c: N(t.c), pari: t.pari, formule: t.formule, chevaux: L(t.chevaux), bases: L(t.bases), associes: L(t.associes), spec, places,
        mise: Math.round((Number(t.mise) || NTT.PARIS[t.pari].mise) * 100) / 100, commentaire: String(t.commentaire || '').slice(0, 200), texte: txt(t.texte, 3000) };
    }) };
  const besoins = new Set();
  if (out.cheval) besoins.add(`${out.cheval.r}-${out.cheval.c}`);
  for (const p of out.reports) { besoins.add(`${p.r}-${p.c1}`); besoins.add(`${p.r}-${p.c2}`); }
  for (const t of out.autres) besoins.add(`${t.r}-${t.c}`);
  if (!besoins.size || !/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return out;
  let P = []; try { P = await programme(db, iso); } catch (e) { return out; }
  const d = pmuDate(iso), now = Date.now(), items = [];
  for (const k of besoins) {
    const [r, c] = k.split('-'), co = trouver(P, +r, +c);
    items.push({ cle: `tdpart-${d}-R${r}C${c}`, url: `${BASE}/${d}/R${r}/C${c}/participants`, ttl: () => 3600 });
    if (co && co.heure < now && co.arrivee.length >= 3) items.push({ cle: `tdrap-${d}-R${r}C${c}`, url: `${BASE}/${d}/R${r}/C${c}/rapports-definitifs`, ttl: (x) => (Array.isArray(x) && x.some((b) => /^(E_)?SIMPLE_PLACE$/.test(b.typePari || '')) ? 86400 : 0) });
  }
  let L = new Map(); try { L = await lotCache(db, items); } catch (e) {}
  // ce qu'on sait d'un cheval : nom, non-partant, course (heure, hippodrome), arrivée, rapports gagnant/placé pour 1 €
  const info = (r, c, n) => {
    const R = P.find((x) => x.r === +r), co = trouver(P, +r, +c) || {};
    const parts = L.get(`tdpart-${d}-R${r}C${c}`), h = ((parts && parts.participants) || []).find((x) => x.numPmu === +n);
    const blocs = L.get(`tdrap-${d}-R${r}C${c}`), fini = Array.isArray(blocs) && blocs.some((b) => /^(E_)?SIMPLE_PLACE$/.test(b.typePari || ''));
    const arr = co.arrivee || [], rang = rangDe(co.groupes, n);
    let g = 0, pl = 0;
    if (fini) for (const x of lireRapports(blocs)) { if (x.nom === 'Gagnant' && rang === 1 && (!x.comb || x.comb[0] === +n)) g = x.euros; const m = String(x.nom).match(/^Placé\s+(\d+)$/); if (m && +m[1] === +n) pl = x.euros; }
    const tous = (parts && parts.participants) || [];
    return { nb: tous.filter((x) => x.statut !== 'NON_PARTANT').length || co.partants || 0, nps: tous.filter((x) => x.statut === 'NON_PARTANT').map((x) => x.numPmu), raps: fini ? lireRapports(blocs) : null,
      nom: h ? h.nom : '', np: !!(h && h.statut === 'NON_PARTANT'), heure: co.heure || 0, hippodrome: R ? R.h : '', libelle: co.libelle || '',
      arrivee: arr.slice(0, 5), variantes: co.variantes, fini, rang: rang || null, g: r2(g), p: r2(pl) };
  };
  if (out.cheval) {
    const k = out.cheval, i = info(k.r, k.c, k.n);
    Object.assign(k, { nom: i.nom, np: i.np, heure: i.heure, hippodrome: i.hippodrome, libelle: i.libelle, arrivee: i.arrivee });
    // 14/12/2026 : gagnant-placé (2 €), gagnant seul ou placé seul (1 €)
    const mk = k.pari === 'GP' ? 2 : 1;
    if (i.np) k.resultat = { np: true, mise: mk, gagne: mk };
    else if (i.fini) k.resultat = { rang: i.rang, gagne: k.pari === 'P' ? 0 : i.g, place: k.pari === 'G' ? 0 : i.p, mise: mk };
  }
  for (const p of out.reports) {
    const a = info(p.r, p.c1, p.n1), b = info(p.r, p.c2, p.n2), m1 = Number(p.mise) || 1, cle = p.pari === 'P' || p.pari === 'PsG' ? 'p' : 'g';
    // 14/12/2026 : placé sur gagnant (PsG) et gagnant sur placé (GsP) : le jeu de la 2e course peut différer de la 1re
    const cle2 = p.pari === 'P' || p.pari === 'GsP' ? 'p' : 'g';
    // GP sur GP (12/12/2026, règle PMU confirmée par Bruno) : 4 combinaisons — gagnant→gagnant, gagnant→placé, placé→gagnant,
    // placé→placé — chacune à la mise indiquée : 4 € pour 1 €
    const mise = p.pari === 'GP' ? 4 * m1 : m1;
    Object.assign(p, { nom1: a.nom, nom2: b.nom, np1: a.np, np2: b.np, heure1: a.heure, heure2: b.heure, hippodrome: a.hippodrome || b.hippodrome, arrivee1: a.arrivee, arrivee2: b.arrivee, rang1: a.rang, rang2: b.rang });
    if (a.np || b.np) { p.resultat = { np: true, mise, attente: !(a.fini || a.np) || !(b.fini || b.np) }; continue; } // non-partant : on n'invente pas de calcul
    if (!a.fini) continue;
    const cles = p.pari === 'GP' ? ['g', 'p'] : [cle], mult = p.pari === 'GP' ? 2 : 1; // en GP, chaque rapport du 1er cheval part sur 2 jeux
    const g1 = r2(mult * cles.reduce((s, k) => s + m1 * a[k], 0));
    if (!g1) { p.resultat = { mise, reporte: 0, gagne: 0 }; continue; }
    if (!b.fini) { p.resultat = { mise, reporte: g1, attente: true }; continue; }
    p.resultat = { mise, reporte: g1, gagne: r2(p.pari === 'GP' ? m1 * (a.g + a.p) * (b.g + b.p) : m1 * a[cle] * b[cle2]) };
  }
  for (const t of out.autres) {
    const i = info(t.r, t.c, 0);
    // champ réduit : le nom des chevaux de base
    if (['reduit', 'positions', 'combine', 'libre', 'champ', 'ligne'].includes(t.formule)) { const parts = L.get(`tdpart-${d}-R${t.r}C${t.c}`), noms = {}, siens = [...(t.bases || []), ...(t.chevaux || []), ...(t.spec || []).filter((v) => v !== 'X'), ...(t.places || []).flatMap((p) => (p === 'X' ? [] : p))]; for (const h of (parts && parts.participants) || []) if (siens.includes(h.numPmu)) noms[h.numPmu] = h.nom; t.noms = noms; }
    Object.assign(t, { heure: i.heure, hippodrome: i.hippodrome, libelle: i.libelle, arrivee: i.arrivee, nb: NTT.combinaisons(t, i.nb), cout: r2(NTT.cout(t, i.nb)) });
    if (!i.fini) continue;
    const g = NTT.gains(t, i.arrivee, i.raps, i.nb, i.nps, i.variantes);
    // une combinaison gagnante dont le rapport manque n'est jamais comptée perdante
    t.resultat = g && g.attente ? { attente: true, mise: t.cout } : { mise: t.cout, gagne: r2(g ? g.gagne : 0), detail: g ? g.detail : [] };
  }
  return out;
}

// ---------- Bilan du Ticket du jour de Bruno (cheval du jour, reports, tickets sur d'autres courses) ----------
// Même principe que la fiche du jour des membres : cheval du jour à 1 € gagnant + 1 € placé, bilan du mois et depuis le début.
// Chaque journée est calculée une fois (avec les rapports officiels) puis gardée : au plus 2 journées nouvelles par appel.
export async function bilanExtrasBruno(db) {
  const rows = (await db.prepare("SELECT cle, data FROM contenu WHERE cle >= 'tickets-2000' AND cle < 'tickets-3000' ORDER BY cle").all()).results || [];
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }), mois = auj.slice(0, 7);
  const precDate = new Date(Date.UTC(+auj.slice(0, 4), +auj.slice(5, 7) - 2, 1));
  const moisPrecedent = precDate.toISOString().slice(0, 7), annee = auj.slice(0, 4), anneePrecedente = String(+annee - 1);
  const B = () => ({ n: 0, gagnants: 0, places: 0, mises: 0, gains: 0 });
  const P = () => ({ tout: B(), mois: B(), moisPrecedent: B(), annee: B(), anneePrecedente: B() });
  const out = { cheval: P(), reports: P(), autres: P(), enCours: 0, depuis: null, mois, moisPrecedent, annee, anneePrecedente };
  let nouveaux = 0;
  for (const row of rows) {
    const iso = row.cle.slice(8); if (iso > auj) continue;
    let X = null; try { X = JSON.parse(row.data).extras; } catch (e) { X = null; }
    if (!aDesExtras(X)) continue;
    const cle = 'tdxb2-' + iso, c = await db.prepare('SELECT data, expire FROM pmu_cache WHERE cle = ?').bind(cle).first();
    let J = c && c.expire > Date.now() ? JSON.parse(c.data) : null;
    if (!J) {
      if (nouveaux >= 2) { out.enCours++; continue; }
      nouveaux++;
      let R = null; try { R = await extrasResultats(db, iso, X); } catch (e) { R = null; }
      J = { cheval: null, reports: [], autres: [] }; let fini = !!R;
      if (R && R.cheval) { const r = R.cheval.resultat; if (r && !r.np) J.cheval = { mise: r.mise || 2, gains: r2((r.gagne || 0) + (r.place || 0)), g: r.rang === 1, p: (r.place || 0) > 0 }; else if (!r) fini = false; }
      for (const p of (R && R.reports) || []) { const r = p.resultat; if (r && !r.np && !r.attente) J.reports.push({ mise: r.mise, gains: r.gagne || 0 }); else if (!r || r.attente) fini = false; }
      for (const t of (R && R.autres) || []) { const r = t.resultat; if (r && !r.attente) J.autres.push({ mise: r.mise, gains: r.gagne || 0 }); else fini = false; }
      await db.prepare('INSERT INTO pmu_cache (cle, data, expire) VALUES (?, ?, ?) ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire')
        .bind(cle, JSON.stringify(J), Date.now() + (fini ? 60 * 86400000 : 600000)).run();
    }
    if (!out.depuis) out.depuis = iso;
    const ajout = (k, x) => { const cles = ['tout', ...(iso.slice(0, 7) === mois ? ['mois'] : []), ...(iso.slice(0, 7) === moisPrecedent ? ['moisPrecedent'] : []), ...(iso.slice(0, 4) === annee ? ['annee'] : []), ...(iso.slice(0, 4) === anneePrecedente ? ['anneePrecedente'] : [])]; for (const cle of cles) { const b = out[k][cle]; b.n++; b.mises = r2(b.mises + x.mise); b.gains = r2(b.gains + x.gains); if (x.g || (x.g === undefined && x.gains > 0)) b.gagnants++; if (x.p) b.places++; } };
    if (J.cheval) ajout('cheval', J.cheval);
    for (const x of J.reports) ajout('reports', x);
    for (const x of J.autres) ajout('autres', x);
  }
  return out;
}
