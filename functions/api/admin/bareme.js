import { peutBanc } from '../../_banc.js';
import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { preparer, BASE, cache, get, lireRapports, memeHippo } from '../../_pmu.js';
import { prepPm, coursePm, isoVersPmu } from '../../_pm.js';
import { prepTris, calculerTris, syntheseStats } from '../../_tris.js';
import { prepBareme, bareme, resultatListe, bilanBareme, ROLES, POIDS, SOURCES, MIN_MEMBRES } from '../../_bareme.js';
import { classerPerfs } from '../../_etudes_auto.js';
import { syntheseJour } from '../../_jeu.js';

// Banc d'essai · Barème de la course (17/12/2026). GET ?date=AAAA-MM-JJ
// Les papiers « Barème de la course » publiés par l'administrateur dans la Vitrine, croisés avec son fichier N-Turf
// (synthèse du course par course) et les stats du site ; résultats et bilans aux vrais rapports PMU.
// Au plus 2 calculs de stats par appel (limite de temps chez Cloudflare) : la page rappelle tant que « calcul » est vrai.
const frDate = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);

async function fichierDe(db, jour, r, c, hippo, memo) {
  const t = await db.prepare('SELECT syn FROM tj_courses WHERE jour = ? AND r = ? AND c = ?').bind(jour, r, c).first().catch(() => null);
  if (t && t.syn) { try { const s = JSON.parse(t.syn).map(Number).filter(Boolean); if (s.length) return s.slice(0, 8); } catch (e) { /* */ } }
  if (!memo.cpc) {
    let d = await lireContenu(db, 'cpc-' + jour);
    if (!(d && Array.isArray(d.reunions))) { const x = await lireContenu(db, 'cpc'); d = x && x.date === frDate(jour) ? x : null; }
    memo.cpc = d || { reunions: [] };
  }
  for (const re of memo.cpc.reunions || []) {
    if (!memeHippo(re.brut || re.hippodrome || '', hippo)) continue;
    const k = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === +c);
    if (k && Array.isArray(k.synthese) && k.synthese.length) return k.synthese.slice(0, 8).map(Number);
  }
  return [];
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepPm(db); await prepTris(db); await prepBareme(db);
  const u = await currentUser(db, request);
  if (!(await peutBanc(db, u))) return json({ erreur: 'Réservé.' }, 403);
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const q = new URL(request.url).searchParams.get('date');
  const jour = /^\d{4}-\d{2}-\d{2}$/.test(q || '') ? q : auj;
  const adm = await db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").first();
  if (!adm) return json({ jour, courses: [], bilanJour: bilanBareme([]), bilanTout: bilanBareme([]), roles: ROLES, poids: POIDS });
  const pubs = ((await db.prepare("SELECT reunion, course, hippo, sels FROM fm_pubs WHERE user_id = ? AND jour = ? AND sels LIKE '%\"BAR\"%' ORDER BY heure").bind(adm.id, jour).all()).results) || [];
  const faits = new Map((((await db.prepare('SELECT r, c, res FROM bar_res WHERE jour = ?').bind(jour).all()).results) || []).map((x) => [x.r + '|' + x.c, x]));
  const memo = {}, courses = [], d = isoVersPmu(jour);
  let SM = {}; try { SM = await syntheseJour(db, jour, null); } catch (e) { SM = {}; }
  let calculs = 0, calcul = false;
  // 17/12/2026 : toutes les courses du course par course du jour, avec ou sans papier (Bruno n'a pas toujours le temps
  // de faire son papier) ; une course avec papier mais hors course par course est gardée aussi
  const LISTE = new Map();
  for (const t of (((await db.prepare('SELECT r, c, hippo, heure, cotes FROM tj_courses WHERE jour = ? AND r IS NOT NULL').bind(jour).all().catch(() => ({ results: [] }))).results) || []))
    LISTE.set(t.r + '|' + t.c, { reunion: t.r, course: t.c, hippo: t.hippo, heure: t.heure, sels: '[]', cotes: t.cotes });
  for (const p of pubs) { const k = p.reunion + '|' + p.course, t = LISTE.get(k); LISTE.set(k, { ...p, cotes: t ? t.cotes : null }); }
  const aFaire = [...LISTE.values()].sort((a, b) => a.reunion - b.reunion || a.course - b.course);
  // 18/12/2026 : les alertes (bien coté mal classé, oublié ?) doivent être là au moins 15 minutes avant le départ.
  // Les stats manquantes se calculent d'abord pour les courses qui partent le plus tôt (pas dans l'ordre R1C1, R1C2…).
  const triFaits = new Set((((await db.prepare('SELECT r, c FROM tri_courses WHERE jour = ?').bind(jour).all().catch(() => ({ results: [] }))).results) || []).map((t) => t.r + '|' + t.c));
  const maint = Date.now();
  const PRIO = new Set(aFaire.filter((p) => !triFaits.has(p.reunion + '|' + p.course))
    .sort((a, b) => { const fa = a.heure && a.heure > maint ? a.heure : Infinity, fb = b.heure && b.heure > maint ? b.heure : Infinity; return fa - fb || a.reunion - b.reunion || a.course - b.course; })
    .slice(0, 2).map((p) => p.reunion + '|' + p.course));
  for (const p of aFaire) {
    let sels = []; try { sels = JSON.parse(p.sels || '[]'); } catch (e) { sels = []; }
    const s = sels.find((x) => x.t === 'BAR') || { ch: [] };
    const info = await coursePm(db, jour, p.reunion, p.course).catch(() => null);
    if (!info) continue;
    const partants = (info.partants || []).filter((h) => !h.np).map((h) => h.n);
    const np = (info.partants || []).filter((h) => h.np).map((h) => h.n);
    const papier = (s.ch || []).map(Number).filter((n) => partants.includes(n));
    const fichier = (await fichierDe(db, jour, p.reunion, p.course, info.hippo || p.hippo, memo)).filter((n) => partants.includes(n));
    // stats : la synthèse des 5 tris (gardée en base pour aujourd'hui et les jours passés)
    let stats = [];
    const tr = await db.prepare('SELECT tris FROM tri_courses WHERE jour = ? AND r = ? AND c = ?').bind(jour, p.reunion, p.course).first().catch(() => null);
    let tris = null; try { tris = tr && tr.tris ? JSON.parse(tr.tris) : null; } catch (e) { tris = null; }
    if (!tris && calculs < 2 && PRIO.has(p.reunion + '|' + p.course)) {
      calculs++;
      try { tris = await calculerTris(db, jour, p.reunion, p.course, np); } catch (e) { tris = null; }
      if (tris && jour <= auj) await db.prepare('INSERT OR REPLACE INTO tri_courses (jour, r, c, hippo, type, tris) VALUES (?, ?, ?, ?, ?, ?)').bind(jour, p.reunion, p.course, info.hippo || p.hippo, 'bareme', JSON.stringify(tris)).run();
    } else if (!tris) calcul = true;
    if (tris) stats = syntheseStats(tris).filter((n) => partants.includes(n));
    // Projet d'études · 5 dernières perfs (les 8 premiers) ; synthèse des membres (seulement à partir de 5 joueurs)
    const perfs = classerPerfs(info.partants || []).slice(0, 8).map((h) => h.n);
    const sm = SM[p.reunion + '-' + p.course], nbM = sm ? sm.joueurs : 0;
    const membres = sm && nbM >= MIN_MEMBRES ? sm.top.map((h) => h.n).filter((n) => partants.includes(n)) : [];
    // cote du moment (relevée par le Banc jusqu'au départ, puis figée) : du favori au plus gros outsider, 8 premiers
    let CT = {}; try { CT = JSON.parse(p.cotes || '{}') || {}; } catch (e) { CT = {}; }
    const cote = partants.filter((n) => CT[n] > 0).sort((a, b) => CT[a] - CT[b] || a - b).slice(0, 8);
    const LST = { papier, fichier, perfs, cote, stats, membres };
    const B = bareme(LST, partants);
    const x = { r: p.reunion, c: p.course, hippo: info.hippo || p.hippo, libelle: info.libelle, heure: info.heure,
      noms: Object.fromEntries((info.partants || []).map((h) => [h.n, h.nom])), partants, np, papier, fichier, perfs, cote, cotes: CT, stats, membres, nbMembres: nbM, bareme: B, arrivee: (info.arrivee || []).slice(0, 5), res: null };
    // résultat : une fois les rapports définitifs publiés, gardé en base
    const f = faits.get(p.reunion + '|' + p.course);
    if (f && f.res) { try { x.res = JSON.parse(f.res); } catch (e) { x.res = null; } }
    else if ((info.arrivee || []).length) {
      let raw = null; try { raw = await cache(db, `rapraw-${d}-R${p.reunion}C${p.course}`, 120, () => get(`${BASE}/${d}/R${p.reunion}/C${p.course}/rapports-definitifs`)); } catch (e) { raw = null; }
      if (Array.isArray(raw) && raw.length) {
        const raps = lireRapports(raw), nb = partants.length;
        x.res = { bareme: resultatListe(B.ordre, info.arrivee, raps, nb) };
        for (const k of SOURCES) x.res[k] = resultatListe(LST[k], info.arrivee, raps, nb);
        await db.prepare('INSERT OR REPLACE INTO bar_res (jour, r, c, hippo, listes, arrivee, res) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(jour, p.reunion, p.course, x.hippo, JSON.stringify({ ...LST, bareme: B.ordre }), JSON.stringify(info.arrivee.slice(0, 5)), JSON.stringify(x.res)).run();
      }
    }
    courses.push(x);
  }
  const lire = (rows) => rows.map((y) => { try { return JSON.parse(y.res || 'null'); } catch (e) { return null; } }).filter(Boolean);
  const tous = ((await db.prepare('SELECT jour, res FROM bar_res').all()).results) || [];
  return json({ jour, auj, courses, calcul,
    bilanJour: bilanBareme(lire(tous.filter((y) => y.jour === jour))), bilanTout: bilanBareme(lire(tous)), jours: [...new Set(tous.map((y) => y.jour))].length,
    roles: ROLES, poids: POIDS });
}
