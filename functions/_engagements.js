// Simulateur d'engagements (Coulisses des Courses + Turf Manager, 19/12/2026, Bruno : « notre propre simulateur, comme les entraîneurs »).
// Les courses reviennent presque à l'identique chaque année (même prix, même hippodrome, même période, mêmes conditions).
// On reconstruit donc le calendrier des semaines à venir à partir des courses françaises de l'an dernier, même jour de la semaine
// (date - 364 jours), lues dans le programme du PMU, et on garde leurs conditions (âge, sexe, gains) pour dire à quelles courses
// un cheval pourrait être engagé. C'est une SIMULATION : les conditions réelles sont à vérifier sur le programme officiel.
import { programmeJour } from './_chevaux.js';
import { jourParis } from './_acces.js';

export const SEMAINES = 6;
let _pret = false;
export async function prepCal(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cal_courses (ref TEXT NOT NULL, d TEXT NOT NULL, hippo TEXT NOT NULL, prix TEXT NOT NULL, fam TEXT, spec TEXT, dist INTEGER,
      alloc INTEGER, sexe TEXT, amin INTEGER, amax INTEGER, gmin INTEGER, gmax INTEGER, verif INTEGER NOT NULL DEFAULT 0, jg INTEGER NOT NULL DEFAULT 0, cond TEXT, PRIMARY KEY (ref, hippo, prix))`),
    db.prepare('CREATE INDEX IF NOT EXISTS cal_courses_d ON cal_courses (d, fam)'),
    db.prepare('CREATE TABLE IF NOT EXISTS cal_jours (ref TEXT PRIMARY KEY, n INTEGER)'),
  ]);
  _pret = true;
}

const ajoute = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const pmuD = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const somme = (s) => parseInt(String(s).replace(/\./g, ''), 10) || null;

// Lecture des conditions écrites (texte officiel repris par le PMU)
export function lireConditions(txt) {
  const t = String(txt || '').toLowerCase().replace(/\s+/g, ' ');
  const pour = t.slice(Math.max(0, t.indexOf(' pour ')));
  let amin = null, amax = null, m;
  if ((m = pour.match(/(?:de|pour) (\d{1,2}) (?:à|et) (\d{1,2}) ans/))) { amin = +m[1]; amax = +m[2]; }
  else if ((m = pour.match(/(?:de|pour) (\d{1,2}) ans et au-dessus/))) { amin = +m[1]; amax = 99; }
  else if ((m = pour.match(/(?:de|pour) (\d{1,2}) ans/))) { amin = amax = +m[1]; }
  let gmax = null, gmin = null, verif = 0;
  if (/pas gagné (?:une|deux|trois|de) (?:course|prix|épreuve)/.test(pour) || /handicap|réclamer|valeur/.test(t)) verif = 1;
  if ((m = pour.match(/n'ayant pas gagné (?:la somme de )?([\d.]{3,})/))) { gmax = somme(m[1]); if (/depuis/.test(pour.slice(m.index, m.index + 80))) verif = 1; }
  if ((m = pour.match(/ayant gagné au moins (?:la somme de )?([\d.]{3,})/))) { gmin = somme(m[1]); if (/depuis/.test(pour.slice(m.index, m.index + 80))) verif = 1; }
  const jg = /n'ayant jamais gagné/.test(pour) ? 1 : 0;
  if (amin === null) verif = 1;
  return { amin, amax, gmin, gmax, verif, jg };
}

// Remplit le calendrier simulé, au plus `max` journées de l'an dernier par appel (chaque journée = un programme PMU)
export async function remplirCal(db, max = 2) {
  const auj = jourParis(0);
  let faits = 0, restants = 0;
  for (let i = 0; i < SEMAINES * 7; i++) {
    const d = ajoute(auj, i), ref = ajoute(d, -364);
    if (await db.prepare('SELECT 1 FROM cal_jours WHERE ref = ?').bind(ref).first()) continue;
    if (faits >= max) { restants++; continue; }
    let prog = null;
    try { prog = await programmeJour(db, pmuD(ref)); } catch (e) { prog = null; }
    // journée sans programme lisible (pas de courses ce jour-là l'an dernier, ou PMU muet) : notée vide pour ne pas bloquer la suite
    if (!prog || !prog.programme) { await db.prepare('INSERT OR REPLACE INTO cal_jours (ref, n) VALUES (?, -1)').bind(ref).run(); faits++; continue; }
    const ops = [];
    for (const r of prog.programme.reunions || []) {
      if (r.pays && r.pays.code && r.pays.code !== 'FRA') continue;
      for (const k of r.courses || []) {
        const disc = String(k.discipline || '');
        const fam = /ATTELE|MONTE/.test(disc) ? 'Trot' : (/PLAT|HAIE|STEEPLE|CROSS/.test(disc) ? 'Galop' : null);
        if (!fam) continue;
        const c = lireConditions(k.conditions);
        const sx = /FEMELLE/.test(k.conditionSexe || '') ? 'F' : (/MALE|HONGRE/.test(k.conditionSexe || '') ? 'M' : '');
        const hippo = (k.hippodrome && k.hippodrome.libelleCourt) || (r.hippodrome && r.hippodrome.libelleCourt) || '';
        ops.push(db.prepare(`INSERT OR REPLACE INTO cal_courses (ref, d, hippo, prix, fam, spec, dist, alloc, sexe, amin, amax, gmin, gmax, verif, jg, cond)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(ref, d, hippo, k.libelle || '', fam, disc, +k.distance || 0, +k.montantPrix || 0, sx,
          c.amin, c.amax, c.gmin, c.gmax, c.verif, c.jg, String(k.conditions || '').slice(0, 600)));
      }
    }
    ops.push(db.prepare('INSERT OR REPLACE INTO cal_jours (ref, n) VALUES (?, ?)').bind(ref, ops.length));
    await db.batch(ops);
    faits++;
  }
  return { restants };
}

// Courses du calendrier simulé où le cheval remplit les conditions lues
export async function coursesPossibles(db, f) {
  const auj = jourParis(0), an = +auj.slice(0, 4);
  const rows = (await db.prepare('SELECT * FROM cal_courses WHERE fam = ? AND d >= ? ORDER BY d, hippo').bind(f.fam, auj).all()).results || [];
  const sx = /femelle|jument/i.test(f.sexe || '') ? 'F' : 'M';
  const gains = +f.gains || 0;
  const out = [];
  for (const c of rows) {
    const age = (+f.age || 0) + (+c.d.slice(0, 4) - an); // les chevaux prennent un an au 1er janvier
    if (c.sexe && c.sexe !== sx) continue;
    if (c.amin !== null && (age < c.amin || age > c.amax)) continue;
    if (c.gmax !== null && gains > c.gmax) continue;
    if (c.gmin !== null && gains < c.gmin) continue;
    if (c.jg && (+f.victoires || 0) > 0) continue;
    out.push({ d: c.d, ref: c.ref, hippo: c.hippo, prix: c.prix, spec: c.spec, dist: c.dist, alloc: c.alloc, verif: !!c.verif, cond: c.cond });
  }
  return out;
}
