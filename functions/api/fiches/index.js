import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { prepPm, coursePm } from '../../_pm.js';
import { prepFiches, controler, verifierFiches, calculerCourse, bilans, statsPronostiqueur, classementVitrine, MINIMA, TYPES_F, EN_EUROS, SPECIALITES, coursePmInt, calculerCourseInt, programmeFiches, paysDeR, PAYS_CODE, JEUX_FR, JEUX_INT } from '../../_fiches.js';
import { avancerInt } from '../../_annuaire_int.js';
import { nettoyer } from '../../_fc.js';
import { prepVideosVitrine, videosPourFiche, soumettreVideo, soumettreMediaDirect, retirerVideo } from '../../_videos_vitrine.js';

// Vitrine des pronostiqueurs (ex-fiches des membres) : lecture ouverte à tous, publication réservée aux membres (04/12/2026)
// GET ?vitrine=AAAA-MM-JJ            : en-têtes des pronostiqueurs qui ont publié ce jour-là
// GET ?membres=1                     : tous les membres qui ont déjà publié (pour retrouver leurs fiches)
// GET ?fiche=pseudo&jour=AAAA-MM-JJ  : la fiche d'un membre ce jour-là + son historique (jours publiés)
// GET ?course=1&jour=…&r=…&c=…       : partants d'une course et ma publication sur cette course (formulaire)
// POST {jour, r, c, sels:[{t, ch:[…]}], analyse}  : publier / modifier (jusqu'au départ de la course)
// GET ?programme=1&pays=SE&jour=…    : programme d'un pays étranger (ATG) pour le formulaire (05/12/2026)
// Courses étrangères : r = pays × 1000 + numéro d'hippodrome ATG (Suède 1, Finlande 2, Norvège 3, Danemark 4)
// POST {action:'supprimer', id}  · {action:'devise', devise} · {action:'profil', presentation, specialites:[…]}
// POST {action:'video', lien, titre, description, categorie:'presentation'|'jour', jour} : vidéo extérieure, validation Bruno
// POST {action:'video_supprimer', id} : retirer sa propre vidéo
const isoOk = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '');
const jourFr = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });

async function base(env, request) {
  if (!env.DB) return { err: noDb() };
  const db = env.DB; await initDb(db); await preparer(db); await prepPm(db); await prepFiches(db); await prepVideosVitrine(db);
  const u = await currentUser(db, request);
  return { db, u };
}
// thème de la fiche (12/12/2026) : couleur, encadrement, fond — choisis dans une liste (fiches toujours lisibles)
const THEMES = ['bleu', 'vert', 'bordeaux', 'noir', 'violet', 'turquoise', 'brique', 'ardoise'], CADRES = ['simple', 'arrondi', 'dore'], FONDS = ['blanc', 'teinte'];
const lireTheme = (s) => { let t = {}; try { t = JSON.parse(s || '{}') || {}; } catch (e) { t = {}; } return { c: THEMES.includes(t.c) ? t.c : 'bleu', e: CADRES.includes(t.e) ? t.e : 'simple', f: FONDS.includes(t.f) ? t.f : 'blanc' }; };
// texte enrichi (gras, italique, souligné, listes) ou texte simple
const texteRiche = (x, max) => { const t = String(x || ''); if (!t.replace(/<[^>]*>|&nbsp;|\s/g, '')) return ''; return /<[a-z]/i.test(t) ? nettoyer(t, max) : t.replace(/\r/g, '').replace(/[<>]/g, '').trim().slice(0, max); };
const lireSpe = (s) => { try { const L = JSON.parse(s || '[]'); return Array.isArray(L) ? L.filter((x) => SPECIALITES.includes(x)) : []; } catch (e) { return []; } };
// présentation (ancienne « devise ») et spécialités déclarées
async function profils(db, ids) {
  if (!ids.length) return {};
  const r = await db.prepare(`SELECT user_id, devise, specialites, theme FROM fm_profil WHERE user_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
  const o = {}; (r.results || []).forEach((x) => { o[x.user_id] = { devise: x.devise || '', specialites: lireSpe(x.specialites), theme: lireTheme(x.theme) }; }); return o;
}
// en-têtes (pseudo, devise, bilan du mois et depuis le début) d'une liste de membres
async function entetes(db, rows, mois) {
  const ids = rows.map((x) => x.user_id);
  const [pf, bm, bt] = await Promise.all([profils(db, ids), bilans(db, ids, mois), bilans(db, ids, null)]);
  return rows.map((x) => ({ pseudo: x.pseudo, devise: (pf[x.user_id] || {}).devise || '', specialites: (pf[x.user_id] || {}).specialites || [], theme: (pf[x.user_id] || {}).theme || lireTheme(''), n: x.n, dernier: x.dernier || null, mois: bm[x.user_id] || null, tout: bt[x.user_id] || null }));
}

export async function onRequestGet({ request, env }) {
  const { err, db, u } = await base(env, request); if (err) return err;
  const q = new URL(request.url).searchParams;
  try { await verifierFiches(db); } catch (e) { /* on réessaiera */ }

  if (q.get('vitrine')) {
    const jour = isoOk(q.get('vitrine')) ? q.get('vitrine') : jourFr();
    const rows = (await db.prepare(`SELECT p.user_id, u.pseudo, COUNT(*) AS n, MAX(p.maj) AS dernier FROM fm_pubs p JOIN users u ON u.id = p.user_id
      WHERE p.jour = ? AND u.banni = 0 GROUP BY p.user_id ORDER BY dernier DESC`).bind(jour).all()).results || [];
    return json({ connecte: !!u, jour, nb: rows.length, moiPseudo: u ? u.pseudo : null, membres: await entetes(db, rows, jour.slice(0, 7)) });
  }

  if (q.get('membres')) {
    const rows = (await db.prepare(`SELECT p.user_id, u.pseudo, COUNT(*) AS n, MAX(p.jour) AS dernier FROM fm_pubs p JOIN users u ON u.id = p.user_id
      WHERE u.banni = 0 GROUP BY p.user_id ORDER BY dernier DESC, n DESC`).all()).results || [];
    return json({ connecte: !!u, moiPseudo: u ? u.pseudo : null, membres: await entetes(db, rows, jourFr().slice(0, 7)) });
  }

  // 14/12/2026 : nouveaux pronostics depuis la dernière visite de la vitrine (pastille du menu) ; depuis = 'AAAA-MM-JJ HH:MM:SS' (UTC)
  if (q.get('nouveaux') !== null) {
    const d = String(q.get('nouveaux') || '');
    const depuis = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(d) ? d : new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const r = await db.prepare('SELECT (SELECT COUNT(*) FROM fm_pubs WHERE cree > ?1 AND user_id <> ?2) + (SELECT COUNT(*) FROM fm_mots WHERE maj > ?1 AND user_id <> ?2) n').bind(depuis, u ? u.id : 0).first();
    return json({ n: (r && r.n) || 0 });
  }

  // classement des pronostiqueurs (public) : jour, semaine, mois
  if (q.get('classement')) return json({ ...(await classementVitrine(db, jourFr())), minima: MINIMA });

  if (q.get('programme')) {
    const pays = String(q.get('pays') || '').toUpperCase(), jour = isoOk(q.get('jour')) ? q.get('jour') : jourFr();
    if (!PAYS_CODE[pays]) return json({ erreur: 'Pays inconnu.' }, 400);
    try { await avancerInt(db, pays, 1); } catch (e) { /* programme ATG indisponible */ }
    return json({ pays, jour, reunions: await programmeFiches(db, pays, jour) });
  }

  if (q.get('course')) {
    if (!u) return json({ erreur: 'Connecte-toi pour publier.' }, 401);
    const jour = q.get('jour'), R = +q.get('r'), C = +q.get('c');
    if (!isoOk(jour) || !R || !C) return json({ erreur: 'Course invalide.' }, 400);
    const etr = R >= 1000;
    const info = await (etr ? coursePmInt(db, jour, R, C) : coursePm(db, jour, R, C)).catch(() => null);
    if (!info) return json({ erreur: etr ? 'Course introuvable au programme ATG.' : 'Course introuvable au programme PMU.' }, 404);
    if (etr) delete info._crs;
    const mien = await db.prepare('SELECT id, sels, analyse FROM fm_pubs WHERE jour = ? AND reunion = ? AND course = ? AND user_id = ?').bind(jour, R, C, u.id).first();
    return json({ course: info, ouvert: !!(info.heure && Date.now() < info.heure && !(info.arrivee || []).length), mien: mien ? { id: mien.id, sels: JSON.parse(mien.sels || '[]'), analyse: mien.analyse || '' } : null, types: TYPES_F,
      jeux: etr ? JEUX_INT.filter((t) => !['CG', 'CO', 'TO'].includes(t) || (info.paris || []).includes(t)) : JEUX_FR });
  }

  if (q.get('fiche')) {
    const m = await db.prepare('SELECT id, pseudo, role, moderateur, created_at FROM users WHERE pseudo = ? COLLATE NOCASE AND banni = 0').bind(q.get('fiche')).first();
    if (!m) return json({ erreur: 'Membre introuvable.' }, 404);
    const soi = !!u && m.id === u.id;
    // historique : les jours où il a publié (les 90 derniers), avec le bilan de chaque jour
    const hist = (await db.prepare(`SELECT jour, COUNT(*) AS n, SUM(CASE WHEN statut = 'calcule' THEN mise ELSE 0 END) AS mise, SUM(CASE WHEN statut = 'calcule' THEN gains ELSE 0 END) AS gains,
      SUM(CASE WHEN statut = 'attente' THEN 1 ELSE 0 END) AS att FROM fm_pubs WHERE user_id = ? GROUP BY jour ORDER BY jour DESC LIMIT 90`).bind(m.id).all()).results || [];
    let jour = isoOk(q.get('jour')) ? q.get('jour') : null;
    // 28/12/2026 (Bruno) : la fiche s'ouvre sur les nouvelles parutions, jamais sur un ancien jour.
    // Aujourd'hui en premier ; demain seulement si rien aujourd'hui mais déjà des pronos pour demain.
    // Les anciennes parutions restent dans l'historique replié, à ouvrir au choix.
    if (!jour) {
      const joursPublies = new Set(hist.map((h) => h.jour));
      jour = !joursPublies.has(jourFr()) && joursPublies.has(jourFr(1)) ? jourFr(1) : jourFr();
    }
    const sel = () => db.prepare('SELECT * FROM fm_pubs WHERE user_id = ? AND jour = ? ORDER BY heure, reunion, course').bind(m.id, jour).all();
    let rows = (await sel()).results || [];
    // une course courue dont le résultat n'est pas encore calculé : on le calcule tout de suite
    const aCalc = rows.filter((p) => p.statut === 'attente' && (!p.heure || p.heure < Date.now()));
    if (aCalc.length) { for (const p of aCalc) { try { if (p.reunion >= 1000) await calculerCourseInt(db, jour, p.reunion, p.course); else await calculerCourse(db, jour, p.reunion, p.course); } catch (e) {} } rows = (await sel()).results || []; }
    const pubs = await Promise.all(rows.map(async (p) => {
      const c = await (p.reunion >= 1000 ? coursePmInt(db, jour, p.reunion, p.course) : coursePm(db, jour, p.reunion, p.course)).catch(() => null) || {};
      const ouvert = !!(c.heure && Date.now() < c.heure && !(c.arrivee || []).length);
      const noms = {}; (c.partants || []).forEach((h) => { noms[h.n] = h.nom; });
      const sels = JSON.parse(p.sels || '[]');
      // report : la 2e course (nom du cheval, heure, arrivée)
      for (const s of sels) {
        if (s.t !== 'RGP' || !s.c2) continue;
        const c2 = await coursePm(db, jour, p.reunion, s.c2).catch(() => null) || {};
        const h2 = (c2.partants || []).find((h) => h.n === s.n2);
        Object.assign(s, { nom2: h2 ? h2.nom : '', np2: !!(h2 && h2.np), heure2: c2.heure || null, libelle2: c2.libelle || '', arrivee2: (c2.arrivee || []).slice(0, 4) });
      }
      let detail = null; try { detail = p.detail ? JSON.parse(p.detail) : null; } catch (e) { detail = null; }
      return {
        id: p.id, r: p.reunion, c: p.course, pays: p.reunion >= 1000 ? paysDeR(p.reunion) : 'FR', hippo: c.hippo || p.hippo || ('R' + p.reunion), libelle: c.libelle || '', heure: c.heure || p.heure || null,
        discipline: c.discipline || '', distance: c.distance || null, partants: (c.partants || []).filter((h) => !h.np).length,
        np: (c.partants || []).filter((h) => h.np).map((h) => h.n),
        sels, noms, analyse: p.analyse || '', publie: p.cree, maj: p.maj,
        arrivee: (c.arrivee || []).slice(0, 5), ouvert, statut: p.statut, mise: p.mise, gains: p.gains, detail,
      };
    }));
    const [pf, bm, bt] = await Promise.all([profils(db, [m.id]), bilans(db, [m.id], jour.slice(0, 7)), bilans(db, [m.id], null)]);
    const prof = pf[m.id] || { devise: '', specialites: [], theme: lireTheme('') };
    const mt = await db.prepare('SELECT reunion, hippo, titre, texte FROM fm_mots WHERE user_id = ? AND jour = ?').bind(m.id, jour).first();
    const stats = await statsPronostiqueur(db, m.id);
    const vid = await videosPourFiche(db, m.id, jour, soi);
    const R2 = (x) => Math.round((x || 0) * 100) / 100;
    return json({
      pseudo: m.pseudo, moi: soi, modo: !!u && (u.role === 'admin' || !!u.moderateur), devise: prof.devise, specialites: prof.specialites, listeSpe: SPECIALITES, theme: prof.theme || lireTheme(''), themes: { couleurs: THEMES, cadres: CADRES, fonds: FONDS },
      mot: mt && mt.texte ? { reunion: mt.reunion || null, hippo: mt.hippo || '', titre: mt.titre || '', texte: mt.texte } : null, inscrit: m.created_at, jour, connecte: !!u,
      mois: bm[m.id] || null, tout: bt[m.id] || null, stats, pubs, types: TYPES_F, enEuros: EN_EUROS,
      videos: vid.videos, mesVideos: vid.mesVideos,
      historique: hist.map((h) => ({ jour: h.jour, n: h.n, mise: R2(h.mise), net: R2((h.gains || 0) - (h.mise || 0)), attente: h.att })),
      moiPseudo: u ? u.pseudo : null,
    });
  }
  return json({ erreur: 'Demande inconnue.' }, 400);
}

export async function onRequestPost({ request, env }) {
  const { err, db, u } = await base(env, request); if (err) return err;
  if (!u) return json({ erreur: 'Connectez-vous pour publier.' }, 401);
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  const admin = u.role === 'admin';

  // Vidéo extérieure dans sa vitrine (28/12/2026) : lien TikTok, YouTube, Vimeo
  // ou Dailymotion, couverture automatique, publication directe et modération après coup.
  if (b.action === 'video') {
    const r = await soumettreVideo(db, u, b, admin ? [b.jour] : [jourFr(0), jourFr(1)]);
    return r.erreur ? json(r, 400) : json(r);
  }
  // Envoi direct depuis le téléphone (28/12/2026) : le fichier est déjà chez
  // l'hébergeur gratuit extérieur, qui a fabriqué le lien ; validation Bruno.
  if (b.action === 'media_direct') {
    const r = await soumettreMediaDirect(db, u, b,
      { contexte: 'vitrine', joursAcceptes: admin ? [b.jour] : [jourFr(0), jourFr(1)] });
    return r.erreur ? json(r, 400) : json(r);
  }
  if (b.action === 'video_supprimer') {
    const r = await retirerVideo(db, u, b.id);
    return r.erreur ? json(r, 404) : json(r);
  }

  // présentation courte (200 caractères) et spécialités déclarées
  if (b.action === 'profil') {
    const d = String(b.presentation || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const sp = (Array.isArray(b.specialites) ? b.specialites : []).filter((x, i, t) => SPECIALITES.includes(x) && t.indexOf(x) === i);
    await db.prepare("INSERT INTO fm_profil (user_id, devise, specialites, maj) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(user_id) DO UPDATE SET devise = excluded.devise, specialites = excluded.specialites, maj = excluded.maj")
      .bind(u.id, d, JSON.stringify(sp)).run();
    return json({ ok: true, devise: d, specialites: sp });
  }
  if (b.action === 'theme') {
    const t = lireTheme(JSON.stringify({ c: b.c, e: b.e, f: b.f }));
    await db.prepare("INSERT INTO fm_profil (user_id, theme, maj) VALUES (?, ?, datetime('now')) ON CONFLICT(user_id) DO UPDATE SET theme = excluded.theme, maj = excluded.maj").bind(u.id, JSON.stringify(t)).run();
    return json({ ok: true, theme: t });
  }
  // mot du jour (12/12/2026) : un par jour, sur une réunion ou toute la journée ; texte vide = retiré
  if (b.action === 'mot') {
    const jour = b.jour;
    if (!isoOk(jour)) return json({ erreur: 'Jour invalide.' }, 400);
    if (!admin && jour !== jourFr(0) && jour !== jourFr(1)) return json({ erreur: 'On publie pour aujourd\'hui ou demain.' }, 400);
    const texte = texteRiche(b.texte, 5000);
    if (!texte) { await db.prepare('DELETE FROM fm_mots WHERE user_id = ? AND jour = ?').bind(u.id, jour).run(); return json({ ok: true, retire: true }); }
    const R = +b.reunion || null, hip = R ? String(b.hippo || '').slice(0, 60) : null, titre = String(b.titre || '').replace(/[<>]/g, '').trim().slice(0, 80);
    await db.prepare(`INSERT INTO fm_mots (user_id, jour, reunion, hippo, titre, texte, maj) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, jour) DO UPDATE SET reunion = excluded.reunion, hippo = excluded.hippo, titre = excluded.titre, texte = excluded.texte, maj = excluded.maj`).bind(u.id, jour, R, hip, titre || null, texte).run();
    return json({ ok: true });
  }
  if (b.action === 'devise') {
    const d = String(b.devise || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    await db.prepare("INSERT INTO fm_profil (user_id, devise, maj) VALUES (?, ?, datetime('now')) ON CONFLICT(user_id) DO UPDATE SET devise = excluded.devise, maj = excluded.maj").bind(u.id, d).run();
    return json({ ok: true, devise: d });
  }

  if (b.action === 'supprimer') {
    const p = await db.prepare('SELECT id, user_id, heure FROM fm_pubs WHERE id = ?').bind(+b.id).first();
    if (!p) return json({ erreur: 'Publication introuvable.' }, 404);
    const modo = admin || !!u.moderateur;
    if (p.user_id !== u.id && !modo) return json({ erreur: 'Ce n\'est pas ta publication.' }, 403);
    // l'historique est conservé : après le départ, seul un modérateur peut retirer une publication
    if (!modo && (!p.heure || Date.now() >= p.heure)) return json({ erreur: 'La course est partie : la publication reste dans ton historique.' }, 403);
    await db.prepare('DELETE FROM fm_pubs WHERE id = ?').bind(p.id).run();
    return json({ ok: true });
  }

  const jour = b.jour, R = +b.r, C = +b.c;
  if (!isoOk(jour) || !R || !C) return json({ erreur: 'Choisis une réunion et une course.' }, 400);
  // Règle n° 1 du site : aujourd'hui et demain (l'administrateur : tout jour)
  if (!admin && jour !== jourFr(0) && jour !== jourFr(1)) return json({ erreur: 'On publie pour aujourd\'hui ou demain.' }, 400);
  const etr = R >= 1000;
  if (etr && !paysDeR(R)) return json({ erreur: 'Pays inconnu.' }, 400);
  const info = await (etr ? coursePmInt(db, jour, R, C, 60) : coursePm(db, jour, R, C)).catch(() => null);
  if (!info) return json({ erreur: etr ? 'Course introuvable au programme ATG.' : 'Course introuvable au programme PMU.' }, 404);
  if (!admin && (!info.heure || Date.now() >= info.heure || (info.arrivee || []).length)) return json({ erreur: 'Trop tard : la course est partie.' }, 403);
  const c = controler(b.sels, info.partants || [], etr ? (info.paris || []) : false);
  if (c.erreur) return json({ erreur: c.erreur }, 400);
  // report GP sur GP : la 2e course est une course suivante de la même réunion, pas encore partie, et le cheval y est partant
  for (const s of c.sels.filter((x) => x.t === 'RGP')) {
    if (etr) return json({ erreur: 'Le report se joue sur les courses françaises.' }, 400);
    const i2 = await coursePm(db, jour, R, s.c2).catch(() => null);
    if (!i2) return json({ erreur: `Report : la course C${s.c2} est introuvable dans cette réunion.` }, 400);
    if (s.c2 === C || !(i2.heure > (info.heure || 0))) return json({ erreur: 'Report : la 2e course doit partir après la 1re.' }, 400);
    const h2 = (i2.partants || []).find((h) => h.n === s.n2);
    if (!h2 || h2.np) return json({ erreur: `Report : le ${s.n2} n'est pas partant dans la C${s.c2}.` }, 400);
  }
  // un seul cheval du jour par jour, toutes courses confondues
  if (c.sels.some((s) => s.t === 'CDJ')) {
    const autres = (await db.prepare('SELECT reunion, course, sels FROM fm_pubs WHERE user_id = ? AND jour = ?').bind(u.id, jour).all()).results || [];
    const deja = autres.find((x) => !(x.reunion === R && x.course === C) && /"t":"CDJ"/.test(x.sels || ''));
    if (deja) return json({ erreur: `Tu as déjà un cheval du jour (R${deja.reunion} C${deja.course}). Retire-le d'abord de cette course-là.` }, 400);
  }
  const analyse = texteRiche(b.analyse, 3000);
  await db.prepare(`INSERT INTO fm_pubs (jour, reunion, course, hippo, heure, user_id, sels, analyse) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(jour, reunion, course, user_id) DO UPDATE SET sels = excluded.sels, analyse = excluded.analyse, hippo = excluded.hippo, heure = excluded.heure,
    statut = 'attente', mise = NULL, gains = NULL, detail = NULL, essai = NULL, maj = datetime('now')`)
    .bind(jour, R, C, info.hippo || null, info.heure || null, u.id, JSON.stringify(c.sels), analyse || null).run();
  return json({ ok: true });
}
