// Vidéos de la Vitrine des pronostiqueurs (28/12/2026, demande de Bruno).
// La vidéo reste hébergée chez TikTok, YouTube, Vimeo ou Dailymotion : le membre
// colle seulement le lien, N-TURF garde le lien propre, l'image de couverture
// automatique et le titre. Rien n'est hébergé ni chargé avant le clic du visiteur.
// Chaque vidéo part en attente et n'apparaît qu'après validation de Bruno
// (l'administrateur), sauf la sienne, validée tout de suite.

let _pret = false;
export async function prepVideosVitrine(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fm_videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      plateforme TEXT NOT NULL,
      video_id TEXT NOT NULL,
      url TEXT NOT NULL,
      embed_url TEXT NOT NULL,
      couverture TEXT,
      titre TEXT NOT NULL,
      description TEXT,
      categorie TEXT NOT NULL DEFAULT 'jour',
      jour TEXT,
      statut TEXT NOT NULL DEFAULT 'attente',
      cree TEXT NOT NULL DEFAULT (datetime('now')),
      maj TEXT NOT NULL DEFAULT (datetime('now')),
      valide_le TEXT,
      UNIQUE (user_id, plateforme, video_id))`),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_videos_user ON fm_videos (user_id, statut, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_videos_statut ON fm_videos (statut, cree)'),
  ]);
  _pret = true;
}

const PLATEFORMES = {
  tiktok: 'TikTok', youtube: 'YouTube', vimeo: 'Vimeo', dailymotion: 'Dailymotion',
};
export const nomPlateforme = (p) => PLATEFORMES[p] || p;

function propreTexte(x, max) {
  return String(x || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Image de couverture seulement depuis les serveurs d'images des plateformes
// acceptées : jamais une adresse d'image quelconque collée par un membre.
function couvertureSure(x) {
  try {
    const u = new URL(String(x || ''));
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    const ok = ['tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com', 'vimeocdn.com', 'ytimg.com', 'dmcdn.net']
      .some((d) => h === d || h.endsWith('.' + d));
    return ok ? u.href : null;
  } catch (e) { return null; }
}

// Reconnaît le lien collé et reconstruit des adresses propres, sans paramètres
// de suivi. Renvoie null si ce n'est pas une vidéo d'une plateforme acceptée.
export function analyserLienVideo(brut) {
  let u;
  try { u = new URL(String(brut || '').trim()); } catch (e) { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const h = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  const seg = u.pathname.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } });

  if (h === 'youtube.com' || h === 'youtube-nocookie.com' || h === 'youtu.be') {
    let id = '';
    if (h === 'youtu.be') id = seg[0] || '';
    else if (seg[0] === 'watch') id = u.searchParams.get('v') || '';
    else if (['shorts', 'live', 'embed', 'v'].includes(seg[0])) id = seg[1] || '';
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    return {
      plateforme: 'youtube', video_id: id,
      url: 'https://www.youtube.com/watch?v=' + id,
      embed_url: 'https://www.youtube-nocookie.com/embed/' + id + '?rel=0',
      couverture: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
      titrePlateforme: '',
    };
  }

  if (h === 'tiktok.com') {
    // https://www.tiktok.com/@pseudo/video/1234567890123456789
    const i = seg.indexOf('video');
    const id = i >= 0 ? (seg[i + 1] || '') : '';
    const auteur = seg.find((s) => s.startsWith('@')) || '';
    if (!/^\d{8,25}$/.test(id)) return null;
    return {
      plateforme: 'tiktok', video_id: id,
      url: 'https://www.tiktok.com/' + (auteur ? auteur + '/' : '') + 'video/' + id,
      embed_url: 'https://www.tiktok.com/embed/v2/' + id + '?lang=fr-FR',
      couverture: null,
      titrePlateforme: '',
    };
  }

  if (h === 'vimeo.com' || h === 'player.vimeo.com') {
    const id = seg.find((s) => /^\d{5,15}$/.test(s)) || '';
    if (!id) return null;
    return {
      plateforme: 'vimeo', video_id: id,
      url: 'https://vimeo.com/' + id,
      embed_url: 'https://player.vimeo.com/video/' + id + '?dnt=1',
      couverture: null,
      titrePlateforme: '',
    };
  }

  if (h === 'dailymotion.com' || h === 'dai.ly') {
    let id = '';
    if (h === 'dai.ly') id = seg[0] || '';
    else if (seg[0] === 'video') id = (seg[1] || '').split('_')[0];
    else if (seg[0] === 'embed' && seg[1] === 'video') id = seg[2] || '';
    if (!/^[A-Za-z0-9]{5,15}$/.test(id)) return null;
    return {
      plateforme: 'dailymotion', video_id: id,
      url: 'https://www.dailymotion.com/video/' + id,
      embed_url: 'https://www.dailymotion.com/embed/video/' + id,
      couverture: 'https://www.dailymotion.com/thumbnail/video/' + id,
      titrePlateforme: '',
    };
  }
  return null;
}

async function chercherJson(url) {
  const ctrl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined;
  const r = await fetch(url, { headers: { accept: 'application/json' }, signal: ctrl });
  if (!r.ok) throw new Error('oembed ' + r.status);
  return r.json();
}

// Lien court TikTok (vm.tiktok.com / vt.tiktok.com, celui du bouton Partager) :
// on suit la redirection une fois, puis on ne garde que l'adresse TikTok finale.
// Ensuite, image de couverture et titre automatiques quand la plateforme les donne.
export async function resoudreLienVideo(brut) {
  let v = analyserLienVideo(brut);
  if (!v) {
    let u = null;
    try { u = new URL(String(brut || '').trim()); } catch (e) { /* lien illisible */ }
    if (u && /^https?:$/.test(u.protocol) && ['vm.tiktok.com', 'vt.tiktok.com'].includes(u.hostname.toLowerCase())) {
      try {
        const ctrl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined;
        const r = await fetch(u.href, { redirect: 'follow', signal: ctrl });
        v = analyserLienVideo(r.url);
      } catch (e) { /* on dira simplement que le lien n'est pas reconnu */ }
    }
  }
  if (!v) return null;
  try {
    if (v.plateforme === 'tiktok') {
      const d = await chercherJson('https://www.tiktok.com/oembed?url=' + encodeURIComponent(v.url));
      v.couverture = couvertureSure(d.thumbnail_url) || v.couverture;
      v.titrePlateforme = propreTexte(d.title, 120);
    } else if (v.plateforme === 'vimeo') {
      const d = await chercherJson('https://vimeo.com/api/oembed.json?url=' + encodeURIComponent(v.url));
      v.couverture = couvertureSure(d.thumbnail_url) || v.couverture;
      v.titrePlateforme = propreTexte(d.title, 120);
    }
  } catch (e) { /* couverture absente : la carte affichera un fond propre avec le bouton lecture */ }
  return v;
}

const vue = (r) => ({
  id: r.id, plateforme: r.plateforme, plateformeNom: nomPlateforme(r.plateforme),
  url: r.url, embedUrl: r.embed_url, couverture: r.couverture || null,
  titre: r.titre, description: r.description || '', categorie: r.categorie,
  jour: r.jour || null, statut: r.statut, cree: r.cree,
});

// Vidéos visibles sur la fiche du jour demandé : la présentation toujours,
// la vidéo du jour seulement le jour choisi. Pour le propriétaire, on renvoie
// aussi toutes ses vidéos avec leur état, pour les gérer sans chercher.
export async function videosPourFiche(db, userId, jour, soi) {
  const rows = (await db.prepare(
    `SELECT * FROM fm_videos WHERE user_id = ? AND statut = 'valide'
       AND (categorie = 'presentation' OR jour = ?)
     ORDER BY CASE categorie WHEN 'presentation' THEN 0 ELSE 1 END, cree DESC LIMIT 6`
  ).bind(userId, jour).all()).results || [];
  const out = { videos: rows.map(vue), mesVideos: [] };
  if (soi) {
    const miennes = (await db.prepare(
      'SELECT * FROM fm_videos WHERE user_id = ? ORDER BY cree DESC LIMIT 30'
    ).bind(userId).all()).results || [];
    out.mesVideos = miennes.map(vue);
  }
  return out;
}

export async function soumettreVideo(db, u, b, joursAcceptes) {
  const categorie = b.categorie === 'presentation' ? 'presentation' : 'jour';
  const jour = categorie === 'jour' ? String(b.jour || '') : null;
  if (categorie === 'jour' && (!/^\d{4}-\d{2}-\d{2}$/.test(jour || '') || !joursAcceptes.includes(jour))) {
    return { erreur: 'Choisis aujourd’hui ou demain pour ta vidéo du jour.' };
  }
  const v = await resoudreLienVideo(b.lien);
  if (!v) {
    return { erreur: 'Lien non reconnu. Colle le lien de ta vidéo TikTok, YouTube, Vimeo ou Dailymotion, par exemple depuis le bouton Partager de TikTok.' };
  }
  const deja = await db.prepare('SELECT id, statut FROM fm_videos WHERE user_id = ? AND plateforme = ? AND video_id = ?')
    .bind(u.id, v.plateforme, v.video_id).first();
  if (!deja) {
    const attente = await db.prepare("SELECT COUNT(*) AS n FROM fm_videos WHERE user_id = ? AND statut = 'attente'").bind(u.id).first();
    if (attente && attente.n >= 3) {
      return { erreur: 'Tu as déjà trois vidéos en attente de validation. Attends leur validation, ou retire-en une.' };
    }
    const total = await db.prepare('SELECT COUNT(*) AS n FROM fm_videos WHERE user_id = ?').bind(u.id).first();
    if (total && total.n >= 30) {
      return { erreur: 'Ta vitrine garde trente vidéos au maximum. Retire une ancienne vidéo pour en ajouter une nouvelle.' };
    }
  }
  const titre = propreTexte(b.titre, 90) || v.titrePlateforme ||
    (categorie === 'presentation' ? 'Ma présentation en vidéo' : 'Ma vidéo du jour');
  const description = propreTexte(b.description, 240) || null;
  const statut = u.role === 'admin' ? 'valide' : 'attente';
  await db.prepare(`INSERT INTO fm_videos
      (user_id, plateforme, video_id, url, embed_url, couverture, titre, description, categorie, jour, statut, valide_le)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'valide' THEN datetime('now') ELSE NULL END)
    ON CONFLICT(user_id, plateforme, video_id) DO UPDATE SET
      url = excluded.url, embed_url = excluded.embed_url,
      couverture = COALESCE(excluded.couverture, fm_videos.couverture),
      titre = excluded.titre, description = excluded.description,
      categorie = excluded.categorie, jour = excluded.jour,
      statut = excluded.statut, valide_le = excluded.valide_le, maj = datetime('now')`)
    .bind(u.id, v.plateforme, v.video_id, v.url, v.embed_url, v.couverture, titre, description, categorie, jour, statut, statut)
    .run();
  return {
    ok: true, statut, plateformeNom: nomPlateforme(v.plateforme), titre,
    message: statut === 'valide'
      ? 'Ta vidéo est publiée dans ta vitrine.'
      : 'Ta vidéo est envoyée. Elle apparaîtra dans ta vitrine après validation par Bruno.',
  };
}

export async function retirerVideo(db, u, id) {
  const r = await db.prepare('SELECT id, user_id FROM fm_videos WHERE id = ?').bind(+id || 0).first();
  if (!r) return { erreur: 'Vidéo introuvable.' };
  if (r.user_id !== u.id && u.role !== 'admin') return { erreur: 'Ce n’est pas ta vidéo.' };
  await db.prepare('DELETE FROM fm_videos WHERE id = ?').bind(r.id).run();
  return { ok: true };
}
