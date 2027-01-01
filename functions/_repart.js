// Simulation « répartition simple gagnant » du course par course (04/12/2026, demande de Bruno)
// 20 € par course sur les 3 premiers de la synthèse N-TURF, cotes définitives et rapports officiels du PMU, depuis le 24/11/2026
// (ouverture de n-turf.net). Chaque course est calculée UNE fois après son arrivée puis enregistrée (table rep_sim) :
// le bilan se lit ensuite dans la table, sans rien relire au PMU. Une réunion finie n'est plus jamais retouchée.
import { lireContenu } from './_auth.js';
import { BASE, norm, cache, get, trouverReunion, detailReunion } from './_pmu.js';
import NTREP from './_repart_calc.js';

export const DEBUT = '2026-11-24';
export const MISE = NTREP.MISE;
const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const frDate = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);

let _pret = false;
export async function prepRepart(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS rep_sim (jour TEXT NOT NULL, hippo TEXT NOT NULL, course INTEGER NOT NULL, chevaux TEXT,
      mise REAL, retour REAL, net REAL, etat TEXT NOT NULL, PRIMARY KEY (jour, hippo, course))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS rep_jours (jour TEXT NOT NULL, hippo TEXT NOT NULL, fini INTEGER NOT NULL DEFAULT 0, essais INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (jour, hippo))`),
  ]);
  // Trot / Galop (05/12/2026) : discipline de chaque course, pour des bilans séparés
  try { await db.prepare('ALTER TABLE rep_sim ADD COLUMN disc TEXT').run(); } catch (e) { /* colonne déjà là */ }
  _pret = true;
}
// « Trot » ou « Galop » d'après la discipline donnée par le PMU ou par le fichier (Plat, Haies, Steeple, Cross, Obstacles = galop)
export const famille = (d) => (/ATTELE|MONTE|trot/i.test(d || '') ? 'Trot' : /PLAT|HAIE|STEEPLE|CROSS|OBSTACLE|galop/i.test(d || '') ? 'Galop' : null);

// Le course par course publié d'un jour (celui du jour, ou celui gardé par date)
async function cpcDu(db, jour) {
  const d = await lireContenu(db, 'cpc-' + jour);
  if (d && Array.isArray(d.reunions)) return d;
  const c = await lireContenu(db, 'cpc');
  return c && c.date === frDate(jour) && Array.isArray(c.reunions) ? c : null;
}

// Une réunion : chaque course arrivée (rapports publiés) est calculée et enregistrée. Renvoie true si toute la réunion est faite.
async function traiterReunion(db, jour, re, reunions) {
  const pr = trouverReunion(reunions, norm(re.brut || re.hippodrome), re.nom);
  if (!pr) return false;
  const det = await detailReunion(db, pmuDate(jour), pr);
  let toutes = true; const q = [];
  for (const c of re.courses || []) {
    const num = parseInt(String(c.course).replace(/\D/g, ''), 10);
    const dc = det.find((x) => x.num === num);
    if (!dc || !(c.synthese || []).length) continue;
    if (!dc.arrivee.length || !dc.definitive) { toutes = false; continue; }
    const ex = (dc.exaequo || []).find((x) => x.rang === 1);
    const gagnants = ex ? ex.chevaux : [dc.arrivee[0]];
    const r = NTREP.calculer(c.synthese, dc.partants, gagnants, dc.rapports);
    if (r.etat === 'attente') { toutes = false; continue; }
    const pc = (pr.courses || []).find((x) => x.numOrdre === num);
    const disc = famille(pc && pc.discipline) || famille(re.discipline) || 'Trot';
    q.push(db.prepare(`INSERT INTO rep_sim (jour, hippo, course, chevaux, mise, retour, net, etat, disc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(jour, hippo, course) DO UPDATE SET chevaux = excluded.chevaux, mise = excluded.mise, retour = excluded.retour, net = excluded.net, etat = excluded.etat, disc = excluded.disc`)
      .bind(jour, re.hippodrome, num, JSON.stringify(r.chevaux || []), r.mise || 0, r.retour || 0, r.net || 0, r.etat, disc));
  }
  for (let i = 0; i < q.length; i += 40) await db.batch(q.slice(i, i + 40));
  return toutes;
}

// Avance le calcul : au plus toutes les 5 minutes, et au plus `max` réunions à chaque fois (aujourd'hui d'abord, puis le passé)
export async function avancerRepart(db, max = 2) {
  await prepRepart(db);
  const now = Date.now();
  const t = await db.prepare("SELECT expire FROM pmu_cache WHERE cle = 'rep-maj'").first();
  if (t && t.expire > now) return;
  await db.prepare("INSERT INTO pmu_cache (cle, data, expire) VALUES ('rep-maj', '1', ?) ON CONFLICT(cle) DO UPDATE SET expire = excluded.expire").bind(now + 5 * 60000).run();
  const auj = jourParis(0);
  // les réunions de chaque jour sont inscrites une fois (le jour même : à chaque passage, une réunion a pu être ajoutée)
  const connus = new Set(((await db.prepare('SELECT DISTINCT jour FROM rep_jours').all()).results || []).map((x) => x.jour));
  for (let j = DEBUT; j <= auj; j = new Date(Date.parse(j + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10)) {
    if (connus.has(j) && j !== auj) continue;
    const cpc = await cpcDu(db, j);
    const L = cpc ? cpc.reunions.map((re) => db.prepare('INSERT OR IGNORE INTO rep_jours (jour, hippo) VALUES (?, ?)').bind(j, re.hippodrome)) : [];
    if (!L.length && j < auj) L.push(db.prepare('INSERT OR IGNORE INTO rep_jours (jour, hippo, fini) VALUES (?, ?, 1)').bind(j, '-'));
    if (L.length) await db.batch(L);
  }
  const A = (await db.prepare("SELECT jour, hippo, essais FROM rep_jours WHERE fini = 0 ORDER BY CASE WHEN jour = ? THEN 0 ELSE 1 END, jour LIMIT ?").bind(auj, max).all()).results || [];
  const progs = {};
  for (const x of A) {
    let fini = false;
    try {
      const cpc = await cpcDu(db, x.jour);
      const re = cpc && cpc.reunions.find((r) => r.hippodrome === x.hippo);
      if (!re) fini = true;
      else {
        const d = pmuDate(x.jour);
        if (!progs[d]) progs[d] = await cache(db, 'prog-' + d, x.jour < auj ? 86400 : 60, () => get(`${BASE}/${d}`));
        fini = await traiterReunion(db, x.jour, re, (progs[d] && progs[d].programme && progs[d].programme.reunions) || []);
      }
    } catch (e) { fini = false; }
    // jour passé : 3 essais au plus (si le PMU n'a plus une course, on n'insiste pas indéfiniment)
    if (!fini && x.jour < auj && x.essais >= 2) fini = true;
    await db.prepare('UPDATE rep_jours SET fini = ?, essais = essais + 1 WHERE jour = ? AND hippo = ?').bind(fini ? 1 : 0, x.jour, x.hippo).run();
  }
}

// Totaux d'une liste de lignes
function totaux(L) {
  const t = { courses: L.length, jouees: 0, nonjouables: 0, gagnantes: 0, mise: 0, retour: 0, net: 0 };
  for (const x of L) {
    if (x.etat === 'joue') { t.jouees++; t.mise += x.mise; t.retour += x.retour; if (x.retour > 0) t.gagnantes++; }
    else t.nonjouables++;
  }
  t.mise = Math.round(t.mise * 100) / 100; t.retour = Math.round(t.retour * 100) / 100; t.net = Math.round((t.retour - t.mise) * 100) / 100;
  return t;
}

// Bilans : du jour, de la semaine (depuis lundi), du mois, depuis le début ; et jour par jour
// Courses déjà calculées avant le 05/12/2026 : leur discipline est retrouvée une fois dans le course par course publié
async function completerDisc(db) {
  const R = (await db.prepare('SELECT DISTINCT jour, hippo FROM rep_sim WHERE disc IS NULL LIMIT 60').all()).results || [];
  for (const x of R) {
    let d = 'Trot';
    try { const cpc = await cpcDu(db, x.jour), re = cpc && cpc.reunions.find((r) => r.hippodrome === x.hippo); d = famille(re && re.discipline) || 'Trot'; } catch (e) { /* trot par défaut */ }
    await db.prepare('UPDATE rep_sim SET disc = ? WHERE jour = ? AND hippo = ? AND disc IS NULL').bind(d, x.jour, x.hippo).run();
  }
}
export async function bilanRepart(db, disc) {
  await prepRepart(db);
  try { await completerDisc(db); } catch (e) { /* plus tard */ }
  const T = (await db.prepare("SELECT jour, hippo, course, mise, retour, net, etat, COALESCE(disc, 'Trot') AS disc FROM rep_sim WHERE etat != 'sanscote' ORDER BY jour").all()).results || [];
  const discs = ['Trot', 'Galop'].filter((k) => T.some((x) => x.disc === k));
  const L = disc ? T.filter((x) => x.disc === disc) : T;
  const auj = jourParis(0), dt = new Date(auj + 'T12:00:00Z'), lundi = new Date(dt.getTime() - ((dt.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
  const parJour = {};
  for (const x of L) (parJour[x.jour] = parJour[x.jour] || []).push(x);
  return {
    mise: MISE, debut: DEBUT, discs, disc: disc || null, annee: auj.slice(0, 4), anneePrecedente: String(+auj.slice(0, 4) - 1),
    jour: totaux(L.filter((x) => x.jour === auj)),
    semaine: totaux(L.filter((x) => x.jour >= [lundi, auj.slice(0, 8) + '01', auj.slice(0, 4) + '-01-01'].sort().pop() && x.jour.slice(0, 7) === auj.slice(0, 7))),
    mois: totaux(L.filter((x) => x.jour.slice(0, 7) === auj.slice(0, 7))), moisPrecedent: totaux(L.filter((x) => x.jour.slice(0, 7) === new Date(Date.UTC(+auj.slice(0,4), +auj.slice(5,7)-2, 1)).toISOString().slice(0,7))),
    bilanAnnee: totaux(L.filter((x) => x.jour.slice(0, 4) === auj.slice(0, 4))),
    bilanAnneePrecedente: totaux(L.filter((x) => x.jour.slice(0, 4) === String(+auj.slice(0, 4) - 1))),
    tout: totaux(L),
    jours: Object.keys(parJour).sort().reverse().map((j) => ({ jour: j, ...totaux(parJour[j]) })),
  };
}

// Détail d'un jour, course par course
export async function detailRepart(db, jour, disc) {
  await prepRepart(db);
  const L = ((await db.prepare("SELECT hippo, course, chevaux, mise, retour, net, etat, COALESCE(disc, 'Trot') AS disc FROM rep_sim WHERE jour = ? ORDER BY hippo, course").bind(jour).all()).results || [])
    .filter((x) => !disc || x.disc === disc);
  return L.map((x) => ({ ...x, chevaux: JSON.parse(x.chevaux || '[]') }));
}

// Pour le bandeau : les réunions terminées du jour ; s'il n'y en a pas encore, le bilan de la veille
export async function lignesBandeau(db) {
  await prepRepart(db);
  const auj = jourParis(0), hier = jourParis(-1), out = [], e = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') + ' €';
  const txt = (t) => `${t.jouees} course${t.jouees > 1 ? 's' : ''} jouée${t.jouees > 1 ? 's' : ''}${t.nonjouables ? ` (${t.nonjouables} non jouable${t.nonjouables > 1 ? 's' : ''})` : ''}, misé ${e(t.mise)}, rapporté ${e(t.retour)}, net ${t.net >= 0 ? '+' : '−'}${e(Math.abs(t.net))}`;
  const finies = ((await db.prepare("SELECT hippo FROM rep_jours WHERE jour = ? AND fini = 1 AND hippo != '-'").bind(auj).all()).results || []).map((x) => x.hippo);
  for (const h of finies) {
    const L = (await db.prepare("SELECT mise, retour, net, etat FROM rep_sim WHERE jour = ? AND hippo = ? AND etat != 'sanscote'").bind(auj, h).all()).results || [];
    const t = totaux(L); if (t.jouees) out.push(`Répartition simple gagnant (${MISE} € sur les 3 premiers de notre synthèse), ${h} : ${txt(t)}`);
  }
  if (!out.length) {
    const L = (await db.prepare("SELECT mise, retour, net, etat FROM rep_sim WHERE jour = ? AND etat != 'sanscote'").bind(hier).all()).results || [];
    const t = totaux(L); if (t.jouees) out.push(`Hier, répartition simple gagnant (${MISE} € sur les 3 premiers de notre synthèse, toutes réunions) : ${txt(t)}`);
  }
  return out;
}
