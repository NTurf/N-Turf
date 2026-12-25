// Banc d'essai refait (25/12/2026, étape 1) : page privée « Aujourd'hui » + suivi gelé des marqueurs.
// Remplace l'ancien banc (jeux conseillés, Quinté en 8, Pick 5, tris bruts, synthèses croisées) :
// audit du 25/12/2026, il ne croisait jamais la synthèse avec les filtres et aucun verdict n'était possible.
// Deux marqueurs validés sur 1 134 courses d'archive : accord fort/faible des deux classements internes
// (jamais nommés, même ici en affichage) et discipline trot/autre. Les marqueurs « cheval » (cote du 1er,
// driver/entraîneur déjà gagnant avec le cheval, ferrure, corde intérieure au trot) sont mesurés en direct
// en suivi gelé : figés avant le départ depuis la synthèse publiée et son enrichissement automatique,
// réglés automatiquement après la course, verdict à 200 puis 500 courses réglées, aucune retouche.
import { lireContenu } from './_auth.js';
import { norm, detailCourse } from './_pmu.js';
import { prog, courseBrute, jourParis } from './_jeu.js';
import { slug, cleCheval } from './_annuaire.js';

export const MARQUEURS_DEBUT = '2026-12-26'; // premier jour mesuré : le lendemain de la refonte, rien de rétroactif
export const MARQUEURS_SEUILS = [200, 500];

const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const numCourse = (c) => parseInt(String(c || '').replace(/\D/g, ''), 10) || 0;

// Accord des deux classements internes : fort si au moins 2 chevaux communs dans leurs 3 premiers
// (définition du test sur archive : 947 courses, gagnant dans nos 3 = 57,9 %, stable dans les deux moitiés).
export function accordDe(c) {
  const j = (c && (c.sources || c.journaux)) || {};
  const A = nums(j.a || j.parisTurf).slice(0, 3), B = nums(j.b || j.zeturf).slice(0, 3);
  if (!A.length || !B.length) return null;
  return A.filter((n) => B.includes(n)).length >= 2 ? 'fort' : 'faible';
}

export function disciplineDe(c) {
  const e = c && c.enrichissement && c.enrichissement.course;
  const s = String((e && e.discipline) || '');
  if (/ATTELE|MONTE|trot/i.test(s)) return 'Trot';
  if (/HAIE|STEEPLE|CROSS/i.test(s)) return 'Haies';
  if (/PLAT/i.test(s)) return 'Plat';
  return 'Autre';
}

const trancheCote = (cote) => (!cote || cote <= 0 ? null : cote <= 3 ? '≤ 3' : cote <= 5 ? '3 à 5' : cote <= 8 ? '5 à 8' : '> 8');
const ferGroupe = (fer) => {
  const f = String(fer || '').trim().toUpperCase();
  if (!f) return 'Ferré';
  if (f === 'D4') return 'Déferré des 4 (D4)';
  if (f === 'DA' || f === 'DP') return 'Déferré ant. ou post. (DA/DP)';
  return 'Autre ferrure (' + f + ')';
};

// Une course de la synthèse publiée, mise en forme pour la page et pour le suivi gelé.
function courseVue(re, c) {
  const e = c.enrichissement || {};
  const parNum = new Map((e.chevaux || []).map((x) => [x.n, x]));
  const top3 = nums(c.synthese).slice(0, 3).map((n) => {
    const x = parNum.get(n) || {};
    return { n, nom: x.nom || '', cote: x.cote || null, monte: x.monte || '', entr: x.entr || '', fer: x.fer || '', corde: x.corde || null };
  });
  const disc = disciplineDe(c);
  return {
    hippo: re.hippodrome || re.brut || '', reuNom: re.nom || '', course: numCourse(c.course),
    reunion: (e.course && e.course.reunion) || null,
    heure: (e.course && e.course.heure) || null,
    libelle: (e.course && e.course.libelle) || '',
    discipline: disc, trot: disc === 'Trot',
    accord: accordDe(c), top3,
    cote1: top3.length ? top3[0].cote : null,
    arrivee: nums((c.resultat && c.resultat.arrivee) || c.arrivee).slice(0, 4),
  };
}

export function coursesDe(d) {
  const out = [];
  for (const re of (d && d.reunions) || []) for (const c of re.courses || []) {
    const v = courseVue(re, c);
    if (v.top3.length) out.push(v);
  }
  return out.sort((a, b) => (a.heure || 0) - (b.heure || 0) || a.hippo.localeCompare(b.hippo) || a.course - b.course);
}

// La synthèse publiée d'un jour : snapshot daté, sinon journée en cours ou en attente si la date colle.
export async function cpcDuJour(db, iso) {
  for (const cle of ['cpc-' + iso, 'cpc', 'cpc_attente']) {
    try {
      const d = await lireContenu(db, cle);
      if (d && isoDe(d.date) === iso && Array.isArray(d.reunions)) return d;
    } catch (e) { /* clé absente */ }
  }
  return null;
}

let pret = false;
export async function initMarqueurs(db) {
  if (pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS banc_marqueurs (
    cle TEXT PRIMARY KEY, date TEXT NOT NULL, hippo TEXT, reunion INTEGER, course INTEGER NOT NULL,
    heure INTEGER, top3 TEXT NOT NULL, accord TEXT, discipline TEXT, cote1 REAL, tranche TEXT,
    driver_gagnant INTEGER, entr_gagnant INTEGER, fer TEXT, corde INTEGER,
    statut TEXT NOT NULL DEFAULT 'attente', arrivee TEXT, rapports TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`).run();
  pret = true;
}

// Le driver (ou l'entraîneur) du 1er de la synthèse a-t-il déjà gagné avec ce cheval ?
// Annuaire du site, courses d'avant le jour seulement. null = pas d'historique connu, jamais inventé.
async function dejaGagnant(db, iso, nomCheval, nomPro, type) {
  if (!nomCheval || !nomPro) return null;
  const col = type === 'jockey' ? 'monte' : 'entr';
  try {
    const r = await db.prepare(
      `SELECT COUNT(*) AS courses, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS victoires
       FROM an_partants WHERE cheval IN (?, ?) AND jour < ? AND ${col} = ?`)
      .bind(nomCheval, cleCheval(nomCheval), iso, slug(type, nomPro)).first();
    if (!r || !r.courses) return null;
    return r.victoires > 0 ? 1 : 0;
  } catch (e) { return null; } // annuaire pas encore créé
}

// Fige les marqueurs d'une journée publiée, avant le départ de chaque course (jamais après).
// Une republication avant le départ met à jour la ligne (la dernière synthèse publiée fait foi) ;
// après le départ, la ligne ne bouge plus. Aucun geste pour Bruno : appelé à la publication,
// à la bascule et à l'ouverture du banc.
export async function figerMarqueurs(db, d) {
  const iso = isoDe(d && d.date);
  if (!iso || iso < MARQUEURS_DEBUT || !Array.isArray(d.reunions)) return 0;
  await initMarqueurs(db);
  const maintenant = Date.now();
  let figes = 0;
  for (const v of coursesDe(d)) {
    if (!v.heure || maintenant > v.heure - 5 * 60000) continue; // jamais figé après le départ
    if (v.top3.length < 3) continue;
    const cle = iso + '|' + norm(v.hippo) + '|' + v.course;
    const top3 = JSON.stringify(v.top3.map((x) => ({ n: x.n, nom: x.nom })));
    const fer = v.trot ? ferGroupe(v.top3[0].fer) : null;
    const corde = v.trot ? (v.top3[0].corde || null) : null;
    const deja = await db.prepare('SELECT top3, accord, discipline, fer, corde FROM banc_marqueurs WHERE cle = ?').bind(cle).first();
    if (deja && deja.top3 === top3 && deja.accord === v.accord && deja.discipline === v.discipline && deja.fer === fer && deja.corde === corde) {
      // synthèse inchangée : seule la cote du 1er se rafraîchit, toujours avant le départ
      await db.prepare("UPDATE banc_marqueurs SET cote1 = ?, tranche = ?, heure = ?, reunion = ? WHERE cle = ? AND statut = 'attente'")
        .bind(v.cote1, trancheCote(v.cote1), v.heure, v.reunion, cle).run();
      continue;
    }
    const driver = await dejaGagnant(db, iso, v.top3[0].nom, v.top3[0].monte, 'jockey');
    const entr = await dejaGagnant(db, iso, v.top3[0].nom, v.top3[0].entr, 'entraineur');
    await db.prepare(`INSERT INTO banc_marqueurs (cle, date, hippo, reunion, course, heure, top3, accord, discipline,
        cote1, tranche, driver_gagnant, entr_gagnant, fer, corde, statut)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'attente')
      ON CONFLICT(cle) DO UPDATE SET hippo = excluded.hippo, reunion = excluded.reunion, heure = excluded.heure,
        top3 = excluded.top3, accord = excluded.accord, discipline = excluded.discipline, cote1 = excluded.cote1,
        tranche = excluded.tranche, driver_gagnant = excluded.driver_gagnant, entr_gagnant = excluded.entr_gagnant,
        fer = excluded.fer, corde = excluded.corde
      WHERE banc_marqueurs.statut = 'attente'`)
      .bind(cle, iso, v.hippo, v.reunion, v.course, v.heure, top3, v.accord, v.discipline,
        v.cote1, trancheCote(v.cote1), driver, entr, fer, corde).run();
    figes++;
  }
  return figes;
}

// Règle les courses figées dont l'arrivée est connue, aux rapports officiels (1 € gagnant + 1 € placé
// sur chacun des 3 premiers, comme le bilan d'archive). Anti-double : seules les lignes « attente »
// sont touchées. Un rapport manquant n'est jamais compté perdant : le rendement l'ignore.
async function reglerMarqueurs(db) {
  const auj = jourParis();
  const L = (await db.prepare("SELECT * FROM banc_marqueurs WHERE statut = 'attente' AND date <= ? ORDER BY date, heure LIMIT 40").bind(auj).all()).results || [];
  const progs = new Map();
  for (const x of L) {
    try {
      if (!progs.has(x.date)) progs.set(x.date, await prog(db, x.date));
      const b = x.reunion ? courseBrute(progs.get(x.date), x.reunion, x.course) : null;
      const arrivee = b && Array.isArray(b.c.ordreArrivee) ? b.c.ordreArrivee.flat() : [];
      if (!b || arrivee.length < 2) {
        if (x.date < auj) await db.prepare("UPDATE banc_marqueurs SET statut = 'annule', regle = datetime('now') WHERE cle = ? AND statut = 'attente'").bind(x.cle).run();
        continue;
      }
      const det = await detailCourse(db, pmuDate(x.date), x.reunion, b.c);
      const rap = (nom) => { const r = (det.rapports || []).find((y) => y.nom === nom); return r ? r.euros : null; };
      const arr = (det.arrivee && det.arrivee.length >= 2 ? det.arrivee : arrivee).slice(0, 4);
      const rapports = { g: rap('Gagnant'), p: [rap('Placé ' + arr[0]), rap('Placé ' + arr[1]), rap('Placé ' + arr[2])] };
      if (!rapports.g && x.date >= auj) continue; // rapports pas encore publiés : on réessaiera
      await db.prepare("UPDATE banc_marqueurs SET statut = 'regle', arrivee = ?, rapports = ?, regle = datetime('now') WHERE cle = ? AND statut = 'attente'")
        .bind(JSON.stringify(arr), JSON.stringify(rapports), x.cle).run();
    } catch (e) { /* on réessaiera au prochain passage */ }
  }
}

function bilanListe(L) {
  const b = { courses: L.length, gagnantDans3: 0, deuxDans3: 0, mise: 0, retour: 0 };
  for (const x of L) {
    const top3 = JSON.parse(x.top3 || '[]').map((y) => y.n);
    const arr = JSON.parse(x.arrivee || '[]');
    if (top3.includes(arr[0])) b.gagnantDans3++;
    if (top3.filter((n) => arr.slice(0, 3).includes(n)).length >= 2) b.deuxDans3++;
    const rp = JSON.parse(x.rapports || 'null');
    if (rp && rp.g > 0 && rp.p && rp.p[0] > 0) {
      for (const n of top3) {
        b.mise += 2;
        if (arr[0] === n) b.retour += rp.g;
        const pos = arr.slice(0, 3).indexOf(n);
        if (pos >= 0 && rp.p[pos] > 0) b.retour += rp.p[pos];
      }
    }
  }
  b.rendement = b.mise ? Math.round((b.retour / b.mise) * 1000) / 1000 : null;
  delete b.mise; delete b.retour;
  return b;
}

// Le bilan du suivi gelé, marqueur par marqueur, sans retouche : verdict à 200 puis 500 courses réglées.
export async function bilanMarqueurs(db) {
  await initMarqueurs(db);
  try { await reglerMarqueurs(db); } catch (e) { /* règlement au prochain passage */ }
  const rows = (await db.prepare('SELECT * FROM banc_marqueurs ORDER BY date, heure').all()).results || [];
  const reglees = rows.filter((x) => x.statut === 'regle');
  const groupe = (titre, note, clefs) => ({
    titre, note,
    lignes: clefs.map(([lib, test]) => ({ libelle: lib, ...bilanListe(reglees.filter(test)) })),
  });
  return {
    debut: MARQUEURS_DEBUT, seuils: MARQUEURS_SEUILS,
    figees: rows.filter((x) => x.statut !== 'annule').length,
    reglees: reglees.length,
    enAttente: rows.filter((x) => x.statut === 'attente').length,
    annulees: rows.filter((x) => x.statut === 'annule').length,
    premierJour: rows.length ? rows[0].date : null,
    dernierJour: rows.length ? rows[rows.length - 1].date : null,
    total: bilanListe(reglees),
    marqueurs: [
      groupe('Accord des classements', 'Validé sur l’archive : fort 57,9 % de gagnant dans les 3, faible 49,7 %.', [
        ['Accord fort', (x) => x.accord === 'fort'],
        ['Accord faible', (x) => x.accord === 'faible'],
      ]),
      groupe('Discipline', 'Validé sur l’archive : trot 61,2 %, hors trot 50,3 %.', [
        ['Trot', (x) => x.discipline === 'Trot'],
        ['Autre discipline', (x) => x.discipline !== 'Trot'],
      ]),
      groupe('Cote du 1er de la synthèse', 'Cote figée avant le départ, intestable sur l’archive (20 courses).', [
        ['≤ 3', (x) => x.tranche === '≤ 3'],
        ['3 à 5', (x) => x.tranche === '3 à 5'],
        ['5 à 8', (x) => x.tranche === '5 à 8'],
        ['> 8', (x) => x.tranche === '> 8'],
      ]),
      groupe('Driver du 1er déjà gagnant avec le cheval', 'Historique connu du site, courses d’avant le jour. Inconnu = hors bilan.', [
        ['Déjà gagnant ensemble', (x) => x.driver_gagnant === 1],
        ['Jamais gagnant ensemble', (x) => x.driver_gagnant === 0],
      ]),
      groupe('Entraîneur du 1er déjà gagnant avec le cheval', 'Historique connu du site, courses d’avant le jour. Inconnu = hors bilan.', [
        ['Déjà gagnant ensemble', (x) => x.entr_gagnant === 1],
        ['Jamais gagnant ensemble', (x) => x.entr_gagnant === 0],
      ]),
      groupe('Ferrure du 1er (trot seulement)', 'Ferrure du 1er de la synthèse, figée avant le départ.', [
        ['Déferré des 4 (D4)', (x) => x.fer === 'Déferré des 4 (D4)'],
        ['Déferré ant. ou post. (DA/DP)', (x) => x.fer === 'Déferré ant. ou post. (DA/DP)'],
        ['Ferré', (x) => x.fer === 'Ferré'],
        ['Autre ferrure', (x) => x.fer && !['Déferré des 4 (D4)', 'Déferré ant. ou post. (DA/DP)', 'Ferré'].includes(x.fer)],
      ]),
      groupe('Corde du 1er (trot seulement)', 'Place de corde du 1er de la synthèse, figée avant le départ.', [
        ['Corde intérieure (1 à 3)', (x) => x.corde >= 1 && x.corde <= 3],
        ['Corde 4 et plus', (x) => x.corde >= 4],
      ]),
    ],
  };
}
