// Fiche unique Racing Life (01/01/2027, Bruno) : si un joueur a sélectionné le
// même cheval dans la même course comme propriétaire, en monte et/ou dans un
// concours, il ne remplit qu'UNE fiche. Le même texte est repris partout où ce
// cheval était sélectionné, et après validation il est payé pour chaque chose :
// compte rendu propriétaire 400 fers, compte rendu de monte 500 fers, puis
// 50 fers par commentaire lié (course du cheval, monte, Un cheval par course,
// concours Racing Life). Aucune prime n'est créée sans sélection réelle en base.
import { jourParis } from './_acces.js';

const PRIME_PROPRIO = 400;
const PRIME_MONTE = 500;
const PRIME_COMMENTAIRE = 50;
const haut = (s) => String(s || '').trim().toUpperCase();
const titre = (s) => haut(s).toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
const fr = (jour) => String(jour || '').split('-').reverse().join('/');

let _pret = false;
async function prep(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_recits (id INTEGER PRIMARY KEY AUTOINCREMENT, cheval INTEGER NOT NULL, uid INTEGER NOT NULL, jour TEXT NOT NULL,
      reunion INTEGER NOT NULL, course INTEGER NOT NULL, texte TEXT NOT NULL, cree TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'attente', paye INTEGER NOT NULL DEFAULT 0, UNIQUE (cheval, uid, jour, reunion, course))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_recits_monte (id INTEGER PRIMARY KEY AUTOINCREMENT, monte INTEGER NOT NULL UNIQUE,
      uid INTEGER NOT NULL, jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL, num INTEGER,
      cheval TEXT NOT NULL, fam TEXT, hippo TEXT, place INTEGER, disc TEXT, texte TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'attente', paye INTEGER NOT NULL DEFAULT 0, cree TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_commentaires (
      id INTEGER PRIMARY KEY AUTOINCREMENT, cible TEXT NOT NULL, libelle TEXT NOT NULL,
      uid INTEGER NOT NULL, auteur TEXT NOT NULL, ecurie TEXT, texte TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'attente', paye INTEGER NOT NULL DEFAULT 0,
      cree TEXT NOT NULL DEFAULT (datetime('now')), valide TEXT)`),
  ]);
  for (const col of ["statut TEXT NOT NULL DEFAULT 'attente'", 'paye INTEGER NOT NULL DEFAULT 0']) {
    try { await db.prepare('ALTER TABLE ec_recits ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ }
  }
  try { await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ec_commentaires_un ON ec_commentaires (uid, cible) WHERE statut <> 'refuse'").run(); } catch (e) {}
  _pret = true;
}

function mouv(db, uid, montant, libelle, cheval, cle) {
  return [
    db.prepare('INSERT OR IGNORE INTO ec_mouv (uid, jour, type, montant, libelle, cheval, cle) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uid, jourParis(0), 'recit', montant, libelle, cheval || null, cle),
    db.prepare('UPDATE ec_joueurs SET tresor = tresor + ? WHERE uid = ? AND changes() > 0').bind(montant, uid),
  ];
}

// Retrouve toutes les sélections réelles du joueur pour ce cheval et cette course.
export async function contexteFiche(db, uid, entree = {}) {
  await prep(db);
  const jour = String(entree.jour || '');
  let reunion = parseInt(entree.reunion, 10) || 0;
  let course = parseInt(entree.course, 10) || 0;
  let nom = haut(entree.nom || entree.cheval);
  let fam = entree.fam === 'Galop' ? 'Galop' : entree.fam === 'Trot' ? 'Trot' : '';
  let num = parseInt(entree.num || entree.numero, 10) || 0;
  if (!jour || !course) return null;

  // « Un cheval par course » se joue en réunion 1 : la cible ne porte pas la réunion.
  if (!reunion && entree.unParCourse) reunion = 1;
  if (!reunion) return null;

  let partant = null;
  try {
    partant = nom
      ? await db.prepare('SELECT num, cheval, hippo, place, disc FROM an_partants WHERE jour = ? AND reunion = ? AND course = ? AND UPPER(cheval) = ?')
          .bind(jour, reunion, course, nom).first()
      : num
        ? await db.prepare('SELECT num, cheval, hippo, place, disc FROM an_partants WHERE jour = ? AND reunion = ? AND course = ? AND num = ?')
            .bind(jour, reunion, course, num).first()
        : null;
  } catch (e) { /* partants pas encore lus */ }
  if (!partant && nom) {
    // Réunion ou numéro de course corrigé après coup : retrouver quand même
    // la course réelle du même cheval le même jour, sans inventer de sélection.
    try {
      partant = await db.prepare(`SELECT num, cheval, hippo, place, disc FROM an_partants
        WHERE jour = ? AND UPPER(cheval) = ? AND place IS NOT NULL
        ORDER BY (reunion = ? AND course = ?) DESC, reunion, course LIMIT 1`)
        .bind(jour, nom, reunion, course).first();
    } catch (e) { /* partants pas encore lus */ }
  }
  if (partant) {
    nom = haut(partant.cheval) || nom;
    num = num || partant.num || 0;
    if (!fam && partant.disc) fam = /plat/i.test(partant.disc) ? 'Galop' : 'Trot';
  }
  if (!nom) return null;

  let proprietaire = null;
  try {
    proprietaire = await db.prepare(`SELECT c.id, c.fam, c.nom, c.achete, r.id recit_id
      FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
      LEFT JOIN ec_recits r ON r.cheval = c.id AND r.uid = p.uid AND r.jour = ? AND r.reunion = ? AND r.course = ?
      WHERE p.uid = ? AND UPPER(c.nom) = ? ${fam ? 'AND c.fam = ?' : ''}
      ORDER BY (r.id IS NULL), c.id LIMIT 1`)
      .bind(jour, reunion, course, ...(fam ? [uid, nom, fam] : [uid, nom])).first();
    if (proprietaire) {
      fam = proprietaire.fam;
      const courue = proprietaire.recit_id ||
        (partant && partant.place != null && jour >= String(proprietaire.achete || '').slice(0, 10));
      if (!courue) proprietaire = null;
    }
  } catch (e) { proprietaire = null; }

  let monte = null;
  try {
    monte = await db.prepare(`SELECT * FROM ec_montes WHERE uid = ? AND jour = ? AND reunion = ? AND course = ?
      AND UPPER(cheval) = ? AND statut <> 'annule' ORDER BY id LIMIT 1`).bind(uid, jour, reunion, course, nom).first();
    if (!monte) {
      monte = await db.prepare(`SELECT * FROM ec_montes WHERE uid = ? AND jour = ?
        AND UPPER(cheval) = ? AND statut <> 'annule' ORDER BY id LIMIT 1`).bind(uid, jour, nom).first();
    }
    if (monte) {
      num = num || monte.num || 0;
      fam = fam || monte.fam || '';
      if (num && monte.num && +monte.num !== +num) monte = null;
    }
  } catch (e) { monte = null; }

  if (!proprietaire && monte && monte.statut === 'regle') {
    try {
      proprietaire = await db.prepare(`SELECT c.id, c.fam, c.nom, c.achete FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
        WHERE p.uid = ? AND UPPER(c.nom) = ? AND c.fam = ? AND substr(c.achete, 1, 10) <= ? ORDER BY c.id LIMIT 1`)
        .bind(uid, nom, fam || monte.fam || 'Trot', jour).first();
      if (proprietaire) fam = proprietaire.fam;
    } catch (e) { proprietaire = null; }
  }

  let unParCourse = null;
  if (reunion === 1 && num) {
    try {
      unParCourse = await db.prepare(`SELECT * FROM ec_cdj WHERE uid = ? AND jeu = 'course' AND jour = ? AND course = ? AND cheval = ? AND UPPER(nom) = ?`)
        .bind(uid, jour, course, num, nom).first();
    } catch (e) { unParCourse = null; }
  }

  let concours = null;
  try {
    const j = await db.prepare('SELECT reunion, course, hippodrome, partants FROM concours_jours WHERE date = ?').bind(jour).first();
    const p = j && +j.reunion === reunion && +j.course === course
      ? await db.prepare('SELECT chevaux FROM concours_pronos_tm WHERE user_id = ? AND date = ?').bind(uid, jour).first()
      : null;
    if (j && p) {
      let partants = [];
      try { partants = JSON.parse(j.partants || '[]'); } catch (e) {}
      const ligne = partants.find((x) => haut(x.nom) === nom);
      if (ligne && ligne.n) num = num || +ligne.n;
      const choisis = String(p.chevaux || '').split(/[^0-9]+/).filter(Boolean).map(Number);
      if (num && choisis.includes(+num)) concours = { hippodrome: j.hippodrome || '' };
    }
  } catch (e) { concours = null; }

  if (!fam) fam = 'Trot';
  const ctx = {
    uid, jour, reunion, course, nom, fam, num: num || null,
    hippo: (monte && monte.hippo) || (partant && partant.hippo) || (concours && concours.hippodrome) || '',
    place: monte && monte.place != null ? monte.place : partant ? partant.place : null,
    disc: (monte && monte.disc) || (partant && partant.disc) || null,
    proprietaire, monte, unParCourse: !!unParCourse, concours: !!concours,
  };
  ctx.contextes = [];
  if (proprietaire) ctx.contextes.push({ cle: 'proprietaire', libelle: 'Compte rendu propriétaire', prime: PRIME_PROPRIO });
  if (monte && monte.statut === 'regle') ctx.contextes.push({ cle: 'monte', libelle: 'Compte rendu de monte', prime: PRIME_MONTE });
  if (proprietaire) ctx.contextes.push({ cle: 'commentaire-course', libelle: 'Commentaire course du cheval', prime: PRIME_COMMENTAIRE,
    cible: `course-cheval:${fam}|${nom}|${jour}|${reunion}|${course}` });
  if (monte) ctx.contextes.push({ cle: 'commentaire-monte', libelle: 'Commentaire de monte', prime: PRIME_COMMENTAIRE,
    cible: `monte:${jour}|${reunion}|${course}` });
  if (unParCourse) ctx.contextes.push({ cle: 'commentaire-un-par-course', libelle: 'Commentaire Un cheval par course', prime: PRIME_COMMENTAIRE,
    cible: `un-par-course-cheval:${jour}|${course}|${num}|${nom}` });
  if (concours) ctx.contextes.push({ cle: 'commentaire-concours', libelle: 'Commentaire concours Racing Life', prime: PRIME_COMMENTAIRE,
    cible: `concours-tm:${jour}` });
  return ctx.contextes.length ? ctx : null;
}

// Fiche déjà écrite ailleurs pour le même cheval le même jour, même si la
// réunion ou le numéro de course a été corrigé, ou si elle vient d'« Un cheval
// par course » / du concours : elle doit remplir la fiche unique, pas rester
// invisible pendant que l'écran redemande un commentaire « à faire ».
async function sourcesSupplementaires(db, ctx) {
  const out = [];
  const ajouter = (table, rows) => {
    for (const r of rows || []) out.push({ cle: 'source-' + table, table, ...r });
  };
  try {
    ajouter('ec_recits', ((await db.prepare(`SELECT r.* FROM ec_recits r JOIN ec_chevaux c ON c.id = r.cheval
      WHERE r.uid = ? AND r.jour = ? AND UPPER(c.nom) = ? AND c.fam = ? ORDER BY r.id`)
      .bind(ctx.uid, ctx.jour, ctx.nom, ctx.fam).all()).results || []));
  } catch (e) {}
  try {
    ajouter('ec_recits_monte', ((await db.prepare(`SELECT * FROM ec_recits_monte
      WHERE uid = ? AND jour = ? AND UPPER(cheval) = ? ORDER BY id`)
      .bind(ctx.uid, ctx.jour, ctx.nom).all()).results || []));
  } catch (e) {}
  try {
    ajouter('ec_commentaires', ((await db.prepare(`SELECT * FROM ec_commentaires
      WHERE uid = ? AND (cible LIKE ? OR cible LIKE ?) ORDER BY id`)
      .bind(ctx.uid, `course-cheval:${ctx.fam}|${ctx.nom}|${ctx.jour}|%`,
        `un-par-course-cheval:${ctx.jour}|%|${ctx.nom}`).all()).results || []));
  } catch (e) {}
  try {
    ajouter('ec_commentaires', ((await db.prepare(`SELECT c.* FROM ec_commentaires c
      JOIN ec_montes m ON m.uid = c.uid AND c.cible = 'monte:' || m.jour || '|' || m.reunion || '|' || m.course
      WHERE c.uid = ? AND m.jour = ? AND UPPER(m.cheval) = ? ORDER BY c.id`)
      .bind(ctx.uid, ctx.jour, ctx.nom).all()).results || []));
  } catch (e) {}
  try {
    const j = await db.prepare('SELECT partants FROM concours_jours WHERE date = ?').bind(ctx.jour).first();
    const p = await db.prepare('SELECT chevaux FROM concours_pronos_tm WHERE user_id = ? AND date = ?').bind(ctx.uid, ctx.jour).first();
    if (j && p) {
      let partants = [];
      try { partants = JSON.parse(j.partants || '[]'); } catch (e) {}
      const ligne = partants.find((x) => haut(x.nom) === ctx.nom);
      const choisis = String(p.chevaux || '').split(/[^0-9]+/).filter(Boolean).map(Number);
      if (ligne && ligne.n && choisis.includes(+ligne.n)) {
        ajouter('ec_commentaires', ((await db.prepare('SELECT * FROM ec_commentaires WHERE uid = ? AND cible = ? ORDER BY id')
          .bind(ctx.uid, `concours-tm:${ctx.jour}`).all()).results || []));
      }
    }
  } catch (e) {}
  const vus = new Set();
  return out.filter((r) => {
    const k = r.table + ':' + r.id;
    if (vus.has(k)) return false;
    vus.add(k);
    return true;
  });
}

async function enregistrements(db, ctx) {
  const out = [];
  if (ctx.proprietaire) {
    let r = await db.prepare('SELECT * FROM ec_recits WHERE cheval = ? AND uid = ? AND jour = ? AND reunion = ? AND course = ?')
      .bind(ctx.proprietaire.id, ctx.uid, ctx.jour, ctx.reunion, ctx.course).first();
    if (!r) {
      // Reprise d'une fiche déjà écrite : même si le cheval existe en doublon,
      // retrouver le compte rendu par le nom, la discipline et la course exacte.
      r = await db.prepare(`SELECT r.* FROM ec_recits r JOIN ec_chevaux c ON c.id = r.cheval
        WHERE r.uid = ? AND r.jour = ? AND r.reunion = ? AND r.course = ?
          AND UPPER(c.nom) = ? AND c.fam = ? ORDER BY r.id DESC LIMIT 1`)
        .bind(ctx.uid, ctx.jour, ctx.reunion, ctx.course, ctx.nom, ctx.fam).first();
    }
    if (r) out.push({ cle: 'proprietaire', ...r });
  }
  if (ctx.monte) {
    const r = await db.prepare('SELECT * FROM ec_recits_monte WHERE monte = ? AND uid = ?').bind(ctx.monte.id, ctx.uid).first();
    if (r) out.push({ cle: 'monte', ...r });
  }
  const cibles = ctx.contextes.filter((c) => c.cible).map((c) => c.cible);
  if (cibles.length) {
    const r = await db.prepare(`SELECT * FROM ec_commentaires WHERE uid = ? AND cible IN (${cibles.map(() => '?').join(',')}) ORDER BY id`)
      .bind(ctx.uid, ...cibles).all();
    for (const x of r.results || []) {
      const c = ctx.contextes.find((y) => y.cible === x.cible);
      if (c) out.push({ cle: c.cle, ...x });
    }
  }
  out.push(...await sourcesSupplementaires(db, ctx));
  return out;
}

export async function ficheVerrouillee(db, uid, entree) {
  const ctx = await contexteFiche(db, uid, entree);
  if (!ctx) return false;
  const recs = await enregistrements(db, ctx);
  return recs.some((r) => r.statut === 'valide' || r.paye);
}

async function identite(db, uid) {
  let u = null, j = null;
  try { u = await db.prepare('SELECT pseudo FROM users WHERE id = ?').bind(uid).first(); } catch (e) {}
  try { j = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(uid).first(); } catch (e) {}
  return { auteur: (u && u.pseudo) || 'Joueur', ecurie: (j && j.nom) || null, joueur: !!j };
}

function libelleCommentaire(ctx, cle) {
  const cheval = titre(ctx.nom);
  if (cle === 'commentaire-course') return `Course de ${cheval} le ${fr(ctx.jour)}${ctx.hippo ? ' à ' + titre(ctx.hippo) : ''} (R${ctx.reunion}C${ctx.course})`;
  if (cle === 'commentaire-monte') return `Ma monte sur ${cheval} le ${fr(ctx.jour)}${ctx.hippo ? ' à ' + titre(ctx.hippo) : ''} R${ctx.reunion}C${ctx.course}`;
  if (cle === 'commentaire-un-par-course') return `C${ctx.course} · ${ctx.num} ${cheval} (${fr(ctx.jour)})`;
  return `Mes chevaux sélectionnés dans le concours Racing Life du ${fr(ctx.jour)}`;
}

// Reprend le même texte dans chaque contexte réel, sans jamais écraser un texte
// déjà validé ou payé.
export async function synchroniserFiche(db, uid, entree, texte, statut = 'attente') {
  const ctx = await contexteFiche(db, uid, entree);
  if (!ctx || !String(texte || '').trim()) return null;
  texte = String(texte).trim().slice(0, 600);
  const recs = await enregistrements(db, ctx);
  const id = await identite(db, uid);
  const ops = [];
  for (const c of ctx.contextes) {
    let deja = recs.filter((r) => r.cle === c.cle).sort((a, b) => (b.statut !== 'refuse') - (a.statut !== 'refuse') || b.id - a.id)[0];
    if (!deja) {
      // Ancienne fiche du même cheval le même jour, sous un doublon ou une
      // réunion/course corrigée : la consolider au lieu d'en créer une deuxième.
      const sources = recs.filter((r) => r.table && r.statut !== 'refuse');
      if (c.cle === 'proprietaire') deja = sources.filter((r) => r.table === 'ec_recits').sort((a, b) => b.id - a.id)[0];
      else if (c.cle === 'monte') deja = sources.filter((r) => r.table === 'ec_recits_monte').sort((a, b) => b.id - a.id)[0];
      else if (c.cible) {
        const prefixe = c.cible.split(':')[0] + ':';
        deja = sources.filter((r) => r.table === 'ec_commentaires' && String(r.cible || '').startsWith(prefixe))
          .sort((a, b) => b.id - a.id)[0];
      }
      if (deja && (deja.statut === 'valide' || deja.paye)) {
        if (c.cle === 'proprietaire' && deja.cheval !== ctx.proprietaire.id)
          ops.push(db.prepare('UPDATE ec_recits SET cheval = ?, reunion = ?, course = ? WHERE id = ?')
            .bind(ctx.proprietaire.id, ctx.reunion, ctx.course, deja.id));
        else if (c.cle === 'monte' && deja.monte !== ctx.monte.id)
          ops.push(db.prepare('UPDATE ec_recits_monte SET monte = ?, reunion = ?, course = ? WHERE id = ?')
            .bind(ctx.monte.id, ctx.reunion, ctx.course, deja.id));
        else if (c.cible && deja.cible !== c.cible)
          ops.push(db.prepare('UPDATE ec_commentaires SET cible = ? WHERE id = ?').bind(c.cible, deja.id));
        continue;
      }
    }
    if (deja && (deja.statut === 'valide' || deja.paye)) continue;
    if (c.cle === 'proprietaire' && deja && deja.cheval !== ctx.proprietaire.id) {
      ops.push(db.prepare('UPDATE ec_recits SET cheval = ?, reunion = ?, course = ?, texte = ?, cree = ?, statut = ? WHERE id = ?')
        .bind(ctx.proprietaire.id, ctx.reunion, ctx.course, texte, jourParis(0), statut, deja.id));
    } else if (c.cle === 'proprietaire') {
      ops.push(db.prepare(`INSERT INTO ec_recits (cheval, uid, jour, reunion, course, texte, cree, statut, paye)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(cheval, uid, jour, reunion, course) DO UPDATE SET texte = excluded.texte, cree = excluded.cree, statut = excluded.statut`)
        .bind(ctx.proprietaire.id, uid, ctx.jour, ctx.reunion, ctx.course, texte, jourParis(0), statut));
    } else if (c.cle === 'monte' && deja && deja.monte !== ctx.monte.id) {
      ops.push(db.prepare('UPDATE ec_recits_monte SET monte = ?, reunion = ?, course = ?, texte = ?, cree = ?, statut = ? WHERE id = ?')
        .bind(ctx.monte.id, ctx.reunion, ctx.course, texte, jourParis(0), statut, deja.id));
    } else if (c.cle === 'monte') {
      ops.push(db.prepare(`INSERT INTO ec_recits_monte (monte, uid, jour, reunion, course, num, cheval, fam, hippo, place, disc, texte, cree, statut, paye)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(monte) DO UPDATE SET texte = excluded.texte, cree = excluded.cree, statut = excluded.statut`)
        .bind(ctx.monte.id, uid, ctx.jour, ctx.reunion, ctx.course, ctx.num, ctx.nom, ctx.fam, ctx.hippo || null,
          ctx.place, ctx.disc, texte, jourParis(0), statut));
    } else if (deja && deja.statut !== 'refuse') {
      ops.push(db.prepare("UPDATE ec_commentaires SET cible = ?, texte = ?, libelle = ?, ecurie = ?, statut = ?, cree = datetime('now') WHERE id = ?")
        .bind(c.cible, texte.slice(0, 500), libelleCommentaire(ctx, c.cle), id.ecurie, statut, deja.id));
    } else {
      ops.push(db.prepare('INSERT INTO ec_commentaires (cible, libelle, uid, auteur, ecurie, texte, statut) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(c.cible, libelleCommentaire(ctx, c.cle), uid, id.auteur, id.ecurie, texte.slice(0, 500), statut));
    }
  }
  if (ops.length) await db.batch(ops);
  return { contexte: ctx, contextes: ctx.contextes, primeTotale: ctx.contextes.reduce((t, c) => t + c.prime, 0) };
}

export async function effacerFiche(db, uid, entree) {
  const ctx = await contexteFiche(db, uid, entree);
  if (!ctx) return null;
  const recs = await enregistrements(db, ctx);
  if (recs.some((r) => r.statut === 'valide' || r.paye)) return { verrouillee: true, contexte: ctx };
  const ops = [];
  if (ctx.proprietaire) ops.push(db.prepare('DELETE FROM ec_recits WHERE cheval = ? AND uid = ? AND jour = ? AND reunion = ? AND course = ?')
    .bind(ctx.proprietaire.id, uid, ctx.jour, ctx.reunion, ctx.course));
  if (ctx.monte) ops.push(db.prepare('DELETE FROM ec_recits_monte WHERE monte = ? AND uid = ?').bind(ctx.monte.id, uid));
  const cibles = ctx.contextes.filter((c) => c.cible).map((c) => c.cible);
  if (cibles.length) ops.push(db.prepare(`DELETE FROM ec_commentaires WHERE uid = ? AND cible IN (${cibles.map(() => '?').join(',')}) AND statut <> 'valide' AND paye = 0`)
    .bind(uid, ...cibles));
  for (const r of recs.filter((x) => x.table && x.statut !== 'valide' && !x.paye))
    ops.push(db.prepare(`DELETE FROM ${r.table} WHERE id = ? AND uid = ?`).bind(r.id, uid));
  if (ops.length) await db.batch(ops);
  return { ok: true, contexte: ctx };
}

export async function refuserFiche(db, uid, entree, texte) {
  const s = await synchroniserFiche(db, uid, entree, texte, 'refuse');
  if (!s) return null;
  const ctx = s.contexte;
  const recs = await enregistrements(db, ctx);
  const ops = [];
  if (ctx.proprietaire) ops.push(db.prepare("UPDATE ec_recits SET statut = 'refuse' WHERE cheval = ? AND uid = ? AND jour = ? AND reunion = ? AND course = ? AND statut <> 'valide' AND paye = 0")
    .bind(ctx.proprietaire.id, uid, ctx.jour, ctx.reunion, ctx.course));
  if (ctx.monte) ops.push(db.prepare("UPDATE ec_recits_monte SET statut = 'refuse' WHERE monte = ? AND uid = ? AND statut <> 'valide' AND paye = 0")
    .bind(ctx.monte.id, uid));
  const cibles = ctx.contextes.filter((c) => c.cible).map((c) => c.cible);
  if (cibles.length) ops.push(db.prepare(`UPDATE ec_commentaires SET statut = 'refuse' WHERE uid = ? AND cible IN (${cibles.map(() => '?').join(',')}) AND statut <> 'valide' AND paye = 0`)
    .bind(uid, ...cibles));
  for (const r of recs.filter((x) => x.table && x.statut !== 'valide' && !x.paye))
    ops.push(db.prepare(`UPDATE ${r.table} SET statut = 'refuse' WHERE id = ? AND uid = ?`).bind(r.id, uid));
  if (ops.length) await db.batch(ops);
  return { ok: true, contexte: ctx, contextes: ctx.contextes };
}

// Une seule validation par Bruno : toutes les choses liées sont validées et
// payées chacune, avec les clés uniques déjà utilisées pour empêcher les doubles.
export async function validerFiche(db, uid, entree, texte) {
  const s = await synchroniserFiche(db, uid, entree, texte, 'attente');
  if (!s) return null;
  const ctx = s.contexte;
  const recs = await enregistrements(db, ctx);
  const id = await identite(db, uid);
  const ops = [];
  const payes = [];
  let total = 0;

  for (const c of ctx.contextes) {
    const r = recs.filter((x) => x.cle === c.cle && x.statut !== 'refuse').sort((a, b) => b.id - a.id)[0];
    if (!r) continue;
    let prime = 0;
    if (c.cle === 'proprietaire') {
      const deja = await db.prepare(`SELECT 1 FROM ec_recits r JOIN ec_chevaux c ON c.id = r.cheval
        WHERE r.jour = ? AND UPPER(c.nom) = ? AND c.fam = ? AND r.paye = 1 LIMIT 1`)
        .bind(ctx.jour, ctx.nom, ctx.fam).first();
      const premier = await db.prepare('SELECT MIN(id) m FROM ec_recits WHERE cheval = ? AND jour = ? AND reunion = ? AND course = ?')
        .bind(ctx.proprietaire.id, ctx.jour, ctx.reunion, ctx.course).first();
      prime = !r.paye && !deja && premier && premier.m === r.id ? PRIME_PROPRIO : 0;
      ops.push(db.prepare("UPDATE ec_recits SET statut = 'valide', paye = ? WHERE id = ?").bind(r.paye || prime ? 1 : 0, r.id));
      if (prime) ops.push(...mouv(db, uid, prime, `Compte rendu validé · ${titre(ctx.nom)} (${fr(ctx.jour)})`,
        ctx.proprietaire.id, `rp-${ctx.proprietaire.id}-${ctx.jour}-${ctx.reunion}-${ctx.course}`));
    } else if (c.cle === 'monte') {
      prime = r.paye ? 0 : PRIME_MONTE;
      ops.push(db.prepare("UPDATE ec_recits_monte SET statut = 'valide', paye = 1 WHERE id = ?").bind(r.id));
      if (prime) ops.push(...mouv(db, uid, prime,
        `Compte rendu de monte validé · ${titre(ctx.nom)} (${fr(ctx.jour)}) : 400 fers + 100 de surplus`, null, `rpm-${r.id}`));
    } else {
      let dejaPaye = false;
      try {
        const motifs = {
          'commentaire-course': `com-${uid}-course-cheval:${ctx.fam}|${ctx.nom}|${ctx.jour}|%`,
          'commentaire-monte': `com-${uid}-monte:${ctx.jour}|%`,
          'commentaire-un-par-course': `com-${uid}-un-par-course-cheval:${ctx.jour}|%|${ctx.nom}`,
          'commentaire-concours': `com-${uid}-concours-tm:${ctx.jour}`,
        };
        dejaPaye = !!(motifs[c.cle] && await db.prepare('SELECT 1 FROM ec_mouv WHERE uid = ? AND cle LIKE ? LIMIT 1')
          .bind(uid, motifs[c.cle]).first());
      } catch (e) {}
      prime = !r.paye && !dejaPaye && id.joueur ? PRIME_COMMENTAIRE : 0;
      ops.push(db.prepare("UPDATE ec_commentaires SET statut = 'valide', paye = ?, valide = datetime('now') WHERE id = ?")
        .bind(r.paye || prime || dejaPaye ? 1 : 0, r.id));
      if (prime) ops.push(...mouv(db, uid, prime, `Commentaire validé · ${libelleCommentaire(ctx, c.cle)}`, null, `com-${uid}-${c.cible}`));
    }
    if (prime) { payes.push({ ...c, prime }); total += prime; }
  }
  if (ops.length) await db.batch(ops);
  return { ok: true, contexte: ctx, contextes: ctx.contextes, payes, total };
}

// Reprise des fiches déjà écrites avant cette règle : si un texte existe dans
// un contexte, il remplit les autres ; s'il est déjà validé, chaque chose liée
// est validée et payée sans que le joueur réécrive quoi que ce soit.
export async function retrouverFiche(db, uid, entree) {
  const ctx = await contexteFiche(db, uid, entree);
  if (!ctx) return null;
  const recs = await enregistrements(db, ctx);
  if (!recs.length) return { contexte: ctx, contextes: ctx.contextes, vide: true };
  const rang = (r) => r.statut === 'valide' ? 3 : r.statut === 'attente' ? 2 : 1;
  const source = recs.slice().sort((a, b) => rang(b) - rang(a) || String(b.cree || '').localeCompare(String(a.cree || '')) || b.id - a.id)[0];
  if (source.statut === 'valide') return validerFiche(db, uid, entree, source.texte);
  if (source.statut === 'refuse' && recs.every((r) => r.statut === 'refuse')) return refuserFiche(db, uid, entree, source.texte);
  return synchroniserFiche(db, uid, entree, source.texte, 'attente');
}

// Le commentaire du concours porte sur la sélection du jour : on le remplit
// depuis la fiche d'un cheval réellement sélectionné dans ce concours.
export async function retrouverFicheConcours(db, uid, jour) {
  await prep(db);
  let j = null, p = null;
  try {
    j = await db.prepare('SELECT reunion, course, partants FROM concours_jours WHERE date = ?').bind(jour).first();
    p = await db.prepare('SELECT chevaux FROM concours_pronos_tm WHERE user_id = ? AND date = ?').bind(uid, jour).first();
  } catch (e) { return null; }
  if (!j || !p) return null;
  let partants = [];
  try { partants = JSON.parse(j.partants || '[]'); } catch (e) {}
  const choisis = new Set(String(p.chevaux || '').split(/[^0-9]+/).filter(Boolean).map(Number));
  const candidats = partants.filter((x) => choisis.has(+x.n) && x.nom);
  let attente = null;
  for (const x of candidats) {
    const entree = { jour, reunion: j.reunion, course: j.course, nom: x.nom, num: x.n };
    const ctx = await contexteFiche(db, uid, entree);
    if (!ctx) continue;
    const recs = await enregistrements(db, ctx);
    if (recs.some((r) => r.statut === 'valide')) return retrouverFiche(db, uid, entree);
    if (!attente && recs.some((r) => r.statut === 'attente')) attente = entree;
  }
  return attente ? retrouverFiche(db, uid, attente) : null;
}
