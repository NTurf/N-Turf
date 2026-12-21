import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { prepEcurie } from '../../_ecurie.js';
import { prepJournal, lienBillet, REPORTAGE_MOTS, REPORTAGE_PRIME, REPORTAGE_PHOTOS } from '../../_journal.js';

// Turf Manager — les reportages des joueurs (21/12/2026, Bruno) : texte et photos personnels, 500 mots au moins,
// un par semaine au plus. Validé par l'administrateur dans le Journal ; publié, il rapporte 10 000 fers à son auteur.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mots = (t) => String(t || '').split(/\s+/).filter((w) => /[A-Za-zÀ-ÿ0-9]/.test(w)).length;
// lundi de la semaine (heure de Paris)
function lundi() { const t = new Date(new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }) + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); }

async function base(env, request) {
  if (!env.DB) return { r: noDb() };
  await initDb(env.DB); await preparer(env.DB); await prepEcurie(env.DB); await prepJournal(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return { r: json({ erreur: 'connexion' }, 401) };
  const e = await env.DB.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(u.id).first();
  return { db: env.DB, u, e };
}

export async function onRequestGet({ request, env }) {
  const b = await base(env, request); if (b.r) return b.r;
  const L = ((await b.db.prepare("SELECT id, titre, statut, cree, publie_le, paye FROM billets WHERE auteur_id = ? AND type = 'reportage' ORDER BY id DESC LIMIT 30").bind(b.u.id).all()).results || [])
    .map((x) => ({ ...x, lien: lienBillet(x) }));
  const semaine = await b.db.prepare("SELECT 1 FROM billets WHERE auteur_id = ? AND type = 'reportage' AND statut <> 'refuse' AND date(cree) >= ? LIMIT 1").bind(b.u.id, lundi()).first();
  return json({ ecurie: b.e ? b.e.nom : null, reportages: L, semaineFaite: !!semaine, mots: REPORTAGE_MOTS, prime: REPORTAGE_PRIME, photos: REPORTAGE_PHOTOS });
}

export async function onRequestPost({ request, env }) {
  const b = await base(env, request); if (b.r) return b.r;
  if (!b.e) return json({ erreur: 'Créez d\'abord votre écurie dans Turf Manager.' }, 400);
  let d; try { d = await request.json(); } catch (e) { return json({ erreur: 'Demande illisible (photos trop lourdes ?).' }, 400); }
  const titre = String(d.titre || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const texte = String(d.texte || '').replace(/\r/g, '').trim().slice(0, 30000);
  if (titre.length < 5) return json({ erreur: 'Donnez un titre à votre reportage.' }, 400);
  const n = mots(texte);
  if (n < REPORTAGE_MOTS) return json({ erreur: `Votre reportage fait ${n} mots : il en faut au moins ${REPORTAGE_MOTS}, rédigés comme un article.` }, 400);
  if (d.perso !== true) return json({ erreur: 'Cochez la case : le texte et les photos sont les vôtres.' }, 400);
  const P = (Array.isArray(d.photos) ? d.photos : []).filter((x) => /^data:image\/jpeg;base64,/.test(String(x || ''))).slice(0, REPORTAGE_PHOTOS);
  if (P.some((x) => x.length > 700000)) return json({ erreur: 'Une photo est trop lourde.' }, 400);
  if (await b.db.prepare("SELECT 1 FROM billets WHERE auteur_id = ? AND type = 'reportage' AND statut <> 'refuse' AND date(cree) >= ? LIMIT 1").bind(b.u.id, lundi()).first())
    return json({ erreur: 'Un reportage par semaine au plus : le prochain pourra être envoyé lundi.' }, 400);
  // photos d'abord, puis le billet qui les montre
  const ids = [];
  for (const x of P) ids.push((await b.db.prepare('INSERT INTO billet_photos (uid, data) VALUES (?, ?)').bind(b.u.id, x.replace(/^data:[^,]*,/, '')).run()).meta.last_row_id);
  const para = texte.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  let html = `<p><i>Reportage de ${esc(b.e.nom)}, joueur de Turf Manager.</i></p>`;
  para.forEach((x, i) => {
    html += `<p>${esc(x).replace(/\n/g, '<br>')}</p>`;
    // une photo après le 1er paragraphe, puis réparties dans le texte
    const k = Math.floor((i + 1) * ids.length / para.length);
    const j = Math.floor(i * ids.length / para.length);
    for (let z = j; z < k; z++) html += `<p><img src="/api/ecurie/rphoto?id=${ids[z]}" alt="" style="max-width:100%;border-radius:10px"></p>`;
  });
  const r = await b.db.prepare("INSERT INTO billets (titre, texte, auteur_id, statut, type, photo) VALUES (?, ?, ?, 'attente', 'reportage', ?)").bind(titre, html, b.u.id, ids[0] || null).run();
  const id = r.meta.last_row_id;
  if (ids.length) await b.db.prepare(`UPDATE billet_photos SET billet = ? WHERE id IN (${ids.map(() => '?').join(',')})`).bind(id, ...ids).run();
  return json({ ok: true, id });
}
