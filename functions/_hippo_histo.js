// Historique des hippodromes 2014-2025 (27/12/2026) : agrégats par hippodrome, année et discipline,
// constitués jour par jour depuis les programmes PMU des réunions françaises. On ne garde que des totaux
// (courses, réunions, partants déclarés, allocations), jamais le détail ancien : stockage minuscule,
// lecture rapide, aucun recalcul lourd à chaque visite une fois le rattrapage terminé.
// Même périmètre que l'historique des professionnels : course comptée seulement si l'arrivée officielle
// est publiée ; trot, plat et obstacle distingués course par course.
import { BASE, get } from './_pmu.js';

const DEBUT = '2014-01-01', FIN = '2025-12-31', TOTAL_JOURS = 4383;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const jourMoins1 = (iso) => new Date(Date.parse(iso + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
const discDe = (d) => (/ATTELE|MONTE/.test(d || '') ? 'Trot' : /HAIE|STEEPLE|CROSS/.test(d || '') ? 'Obstacle' : /PLAT/.test(d || '') ? 'Plat' : '');

let _pret = false, _enCours = false;
async function prep(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS an_hippo_agregats (hippo TEXT NOT NULL, annee INTEGER NOT NULL, disc TEXT NOT NULL,
      courses INTEGER NOT NULL DEFAULT 0, reunions INTEGER NOT NULL DEFAULT 0, partants INTEGER NOT NULL DEFAULT 0,
      allocations INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (hippo, annee, disc))`),
    db.prepare('CREATE INDEX IF NOT EXISTS an_hippo_agg_disc_annee ON an_hippo_agregats (disc, annee)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS an_hippo_jours (jour TEXT PRIMARY KEY, etat INTEGER NOT NULL DEFAULT 0,
      courses INTEGER NOT NULL DEFAULT 0, maj INTEGER, token TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS an_hippo_jours_etat ON an_hippo_jours (etat, maj)'),
    db.prepare('CREATE TABLE IF NOT EXISTS an_meta (cle TEXT PRIMARY KEY, valeur TEXT)'),
    db.prepare("INSERT OR IGNORE INTO an_meta (cle, valeur) VALUES ('hippo_curseur', ?), ('hippo_faites', '0'), ('hippo_courses', '0'), ('hippo_dernier', '0')").bind(FIN),
  ]);
  _pret = true;
}

async function meta(db) {
  const rows = (await db.prepare("SELECT cle, valeur FROM an_meta WHERE cle IN ('hippo_curseur','hippo_faites','hippo_courses','hippo_dernier')").all()).results || [];
  const m = {}; for (const r of rows) m[r.cle] = r.valeur;
  return m;
}

export async function etatHistoriqueHippodromes(db) {
  await prep(db);
  const m = await meta(db);
  const curseur = m.hippo_curseur || FIN;
  const faites = +m.hippo_faites || 0, courses = +m.hippo_courses || 0;
  const attente = ((await db.prepare('SELECT COUNT(*) AS n FROM an_hippo_jours WHERE etat = 0').first()) || {}).n || 0;
  return { curseur, faites, courses, attente, totalJours: TOTAL_JOURS, debut: DEBUT, fin: FIN,
    termine: curseur < DEBUT && attente === 0 && faites >= TOTAL_JOURS };
}

// Agrège un programme PMU d'un jour. Fonction pure, testable sans base.
export function agregerProgrammeHippodromes(prog, jour) {
  const annee = +String(jour || '').slice(0, 4);
  const reunions = ((prog && prog.programme && prog.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
  const agg = new Map(); let courses = 0;
  for (const r of reunions) {
    const hippo = String((r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '').trim();
    const parDisc = new Map();
    for (const c of r.courses || []) {
      const disc = discDe(c.discipline);
      if (!disc) continue;
      const ordre = Array.isArray(c.ordreArrivee) ? c.ordreArrivee : [];
      if (!ordre.length) continue; // course annulée ou sans arrivée officielle : rien à compter
      courses++;
      if (!hippo) continue;
      const a = parDisc.get(disc) || { hippo, annee, disc, courses: 0, reunions: 1, partants: 0, allocations: 0 };
      a.courses++;
      a.partants += +c.nombreDeclaresPartants || 0;
      a.allocations += +c.montantTotalOffert || +c.montantPrix || 0;
      parDisc.set(disc, a);
    }
    for (const a of parDisc.values()) {
      const cle = a.hippo + '|' + a.annee + '|' + a.disc;
      const x = agg.get(cle);
      if (x) { x.courses += a.courses; x.reunions += a.reunions; x.partants += a.partants; x.allocations += a.allocations; }
      else agg.set(cle, a);
    }
  }
  return { jour, courses, agregats: [...agg.values()] };
}

async function reclamer(db, max) {
  const token = Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  // D'abord les jours réclamés puis abandonnés (panne, PMU indisponible) : reprise après deux minutes.
  const avant = Date.now() - 120000;
  const vieux = (await db.prepare('SELECT jour FROM an_hippo_jours WHERE etat = 0 AND (maj IS NULL OR maj < ?) ORDER BY jour DESC LIMIT ?').bind(avant, max).all()).results || [];
  if (vieux.length) {
    const jours = vieux.map((x) => x.jour);
    await db.prepare(`UPDATE an_hippo_jours SET token = ?, maj = ? WHERE etat = 0 AND (maj IS NULL OR maj < ?) AND jour IN (${jours.map(() => '?').join(',')})`)
      .bind(token, Date.now(), avant, ...jours).run();
    const pris = (await db.prepare('SELECT jour FROM an_hippo_jours WHERE etat = 0 AND token = ? ORDER BY jour DESC').bind(token).all()).results || [];
    if (pris.length) return pris.map((x) => x.jour);
  }
  const m = await meta(db);
  const curseur = m.hippo_curseur || FIN;
  if (curseur < DEBUT) return [];
  const jours = []; let j = curseur;
  while (jours.length < max && j >= DEBUT) { jours.push(j); j = jourMoins1(j); }
  // Réclamation atomique du lot : le curseur n'avance que pour le lot gagnant, les jours sont marqués
  // dans le même lot d'écritures. Un lot perdant ne laisse aucune trace.
  const res = await db.batch([
    db.prepare("UPDATE an_meta SET valeur = ? WHERE cle = 'hippo_curseur' AND valeur = ?").bind(j, curseur),
    ...jours.map((jour) => db.prepare('INSERT OR IGNORE INTO an_hippo_jours (jour, etat, courses, maj, token) VALUES (?, 0, 0, ?, ?)').bind(jour, Date.now(), token)),
  ]);
  if (!res || !res[0] || !res[0].meta || !res[0].meta.changes) {
    try { await db.prepare('DELETE FROM an_hippo_jours WHERE etat = 0 AND token = ?').bind(token).run(); } catch (e) { /* reprise par l'ancienneté */ }
    return [];
  }
  return jours;
}

export async function avancerHistoriqueHippodromes(db, max = 31, delaiMs = 0) {
  await prep(db);
  let etat = await etatHistoriqueHippodromes(db);
  if (etat.termine || _enCours) return etat;
  if (delaiMs) {
    const m = await meta(db);
    if (Date.now() - (+m.hippo_dernier || 0) < delaiMs) return etat;
  }
  _enCours = true;
  try {
    const jours = await reclamer(db, Math.max(1, max));
    if (!jours.length) return await etatHistoriqueHippodromes(db);
    await db.prepare("UPDATE an_meta SET valeur = ? WHERE cle = 'hippo_dernier'").bind(String(Date.now())).run();
    const reussis = [], echoues = [];
    for (let i = 0; i < jours.length; i += 8) {
      const lot = jours.slice(i, i + 8);
      const resultats = await Promise.allSettled(lot.map(async (jour) => {
        const prog = await get(`${BASE}/${pmuDate(jour)}`); // pas de cache : les programmes anciens ne doivent pas gonfler pmu_cache
        return agregerProgrammeHippodromes(prog, jour);
      }));
      resultats.forEach((r, k) => { if (r.status === 'fulfilled') reussis.push(r.value); else echoues.push(lot[k]); });
    }
    if (reussis.length) {
      const agg = new Map(); let courses = 0;
      for (const r of reussis) {
        courses += r.courses;
        for (const a of r.agregats) {
          const cle = a.hippo + '|' + a.annee + '|' + a.disc;
          const x = agg.get(cle);
          if (x) { x.courses += a.courses; x.reunions += a.reunions; x.partants += a.partants; x.allocations += a.allocations; }
          else agg.set(cle, { ...a });
        }
      }
      const q = [];
      for (const a of agg.values()) q.push(db.prepare(`INSERT INTO an_hippo_agregats (hippo, annee, disc, courses, reunions, partants, allocations)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(hippo, annee, disc) DO UPDATE SET courses = courses + excluded.courses,
        reunions = reunions + excluded.reunions, partants = partants + excluded.partants, allocations = allocations + excluded.allocations`)
        .bind(a.hippo, a.annee, a.disc, a.courses, a.reunions, a.partants, a.allocations));
      for (const r of reussis) q.push(db.prepare('UPDATE an_hippo_jours SET etat = 1, courses = ?, maj = ?, token = NULL WHERE jour = ? AND etat = 0').bind(r.courses, Date.now(), r.jour));
      q.push(db.prepare("UPDATE an_meta SET valeur = CAST(valeur AS INTEGER) + ? WHERE cle = 'hippo_faites'").bind(reussis.length));
      q.push(db.prepare("UPDATE an_meta SET valeur = CAST(valeur AS INTEGER) + ? WHERE cle = 'hippo_courses'").bind(courses));
      await db.batch(q); // un seul lot : agrégats et marquage ensemble, jamais de double compte en cas de reprise
    }
    if (echoues.length) {
      await db.batch(echoues.map((jour) => db.prepare('UPDATE an_hippo_jours SET maj = ?, token = NULL WHERE jour = ? AND etat = 0').bind(Date.now(), jour)));
    }
    etat = await etatHistoriqueHippodromes(db);
    return { ...etat, traites: reussis.length, echoues: echoues.length };
  } finally { _enCours = false; }
}
