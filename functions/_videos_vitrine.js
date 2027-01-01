// Photos et vidéos extérieures (28/12/2026, demande de Bruno).
// Le membre envoie directement depuis son téléphone : le fichier part chez un
// hébergeur gratuit extérieur qui fabrique le lien (Qu.ax, ou Catbox si
// Qu.ax refuse), N-TURF ne garde que le lien, la couverture et le titre.
// Ancien chemin gardé : lien TikTok, YouTube, Vimeo ou Dailymotion collé.
// Contextes : vitrine des pronostiqueurs, Coulisses des Courses, Fanny.
// Publication directe (28/12/2026, choix de Bruno, comme sur TikTok) :
// Bruno n'a pas à visionner chaque vidéo. Modération après coup : tout membre
// connecté peut signaler, trois signalements distincts masquent l'envoi en
// attendant le contrôle de Bruno, qui peut le remettre ou le retirer dans
// l'Administration. L'auteur et Bruno peuvent retirer un envoi à tout moment.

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
    db.prepare(`CREATE TABLE IF NOT EXISTS fm_media_likes (
      media_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      cree TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (media_id, user_id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fm_media_commentaires (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      media_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      texte TEXT NOT NULL,
      cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_media_commentaires_media ON fm_media_commentaires (media_id, cree)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS fm_media_signalements (
      media_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      motif TEXT,
      cree TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (media_id, user_id))`),
    // Suivre un membre dans TA-GA-DADA (30/12/2026, Bruno, comme TikTok ou
    // Instagram) : choix gardé pour le membre connecté, onglet « Mes suivis ».
    db.prepare(`CREATE TABLE IF NOT EXISTS fm_media_suivis (
      suiveur_id INTEGER NOT NULL, suivi_id INTEGER NOT NULL,
      cree TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (suiveur_id, suivi_id))`),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_media_suivis_suiveur ON fm_media_suivis (suiveur_id, cree)'),
  ]);
  for (const col of ["type TEXT NOT NULL DEFAULT 'video'", "contexte TEXT NOT NULL DEFAULT 'vitrine'", 'fiche_id INTEGER', 'audio_url TEXT']) {
    try { await db.prepare('ALTER TABLE fm_videos ADD COLUMN ' + col).run(); } catch (e) { /* colonne déjà là */ }
  }
  await db.prepare('CREATE INDEX IF NOT EXISTS fm_videos_contexte ON fm_videos (contexte, fiche_id, statut, jour)').run();
  // Vidéo gestion de capital du 01/01/2027 : le montage initial coupait la
  // fin de chaque scène de voix (55,8 s au lieu de 61,4 s). Version corrigée,
  // voix entière, même publication dans le fil.
  await db.prepare(`UPDATE fm_videos SET video_id = 'lFFk8', url = 'https://qu.ax/lFFk8',
    embed_url = 'https://qu.ax/x/lFFk8.mp4'
    WHERE id = 37 AND url = 'https://qu.ax/v8FaD'`).run();
  // Vidéo animée « Comment tu as fait ? » du 01/01/2027, scénario validé
  // par Bruno : deux turfistes, outils N-TURF, Paddock, Racing Life et
  // Coulisses des Courses. Publication directe dans le fil Paddock.
  // Sans bandeau GRATUIT (01/01/2027, Bruno) : il est dit par la voix, et le
  // bandeau effaçait l'adresse N-TURF.net. Version d'origine, adresse visible,
  // même publication remplacée en place.
  await db.prepare(`UPDATE fm_videos SET video_id = 'vitrine:nZR9K', url = 'https://qu.ax/nZR9K',
    embed_url = 'https://qu.ax/x/nZR9K.mp4',
    titre = 'Comment tu as fait ? N-TURF, Paddock, Racing Life et les Coulisses',
    description = 'Deux turfistes, les outils N-TURF, le fil visuel Paddock, le jeu d’écurie Racing Life et surtout l’espace des professionnels. N-TURF.net, la passion du cheval, avant tout.'
    WHERE url = 'https://qu.ax/Qvwwx'`).run();
  await db.prepare(`INSERT OR IGNORE INTO fm_videos
      (user_id, plateforme, video_id, url, embed_url, couverture, titre, description,
       categorie, jour, statut, valide_le, type, contexte, fiche_id)
    SELECT id, 'quax', 'vitrine:nZR9K', 'https://qu.ax/nZR9K',
      'https://qu.ax/x/nZR9K.mp4', NULL,
      'Comment tu as fait ? N-TURF, Paddock, Racing Life et les Coulisses',
      'Deux turfistes, les outils N-TURF, le fil visuel Paddock, le jeu d’écurie Racing Life et surtout l’espace des professionnels. N-TURF.net, la passion du cheval, avant tout.',
      'jour', '2027-01-01', 'valide', datetime('now'), 'video', 'vitrine', NULL
    FROM users WHERE lower(pseudo) = 'brunoturfiste'`).run();
  _pret = true;
}

const PLATEFORMES = {
  nturf: 'N-TURF',
  tiktok: 'TikTok', youtube: 'YouTube', vimeo: 'Vimeo', dailymotion: 'Dailymotion',
  catbox: 'Catbox', quax: 'Qu.ax', pixeldrain: 'Pixeldrain',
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

export const vueMedia = (r) => ({
  id: r.id, type: r.type || 'video', contexte: r.contexte || 'vitrine', ficheId: r.fiche_id || null,
  plateforme: r.plateforme, plateformeNom: nomPlateforme(r.plateforme),
  url: r.url, embedUrl: r.embed_url, couverture: r.couverture || null, audioUrl: r.audio_url || null,
  titre: r.titre, description: r.description || '', categorie: r.categorie,
  jour: r.jour || null, statut: r.statut, cree: r.cree,
});
const vue = vueMedia;

// Vidéos visibles sur la fiche du jour demandé : la présentation toujours,
// la vidéo du jour seulement le jour choisi. Pour le propriétaire, on renvoie
// aussi toutes ses vidéos avec leur état, pour les gérer sans chercher.
export async function videosPourFiche(db, userId, jour, soi) {
  const rows = (await db.prepare(
    `SELECT * FROM fm_videos WHERE user_id = ? AND contexte = 'vitrine' AND statut = 'valide'
       AND (categorie = 'presentation' OR jour = ?)
     ORDER BY CASE categorie WHEN 'presentation' THEN 0 ELSE 1 END, cree DESC LIMIT 6`
  ).bind(userId, jour).all()).results || [];
  const out = { videos: rows.map(vue), mesVideos: [] };
  if (soi) {
    const miennes = (await db.prepare(
      'SELECT * FROM fm_videos WHERE user_id = ? AND contexte = \'vitrine\' ORDER BY cree DESC LIMIT 30'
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
    const recents = await db.prepare("SELECT COUNT(*) AS n FROM fm_videos WHERE user_id = ? AND cree > datetime('now','-1 hour')").bind(u.id).first();
    if (recents && recents.n >= 10 && u.role !== 'admin' && String(u.pseudo || '').toLowerCase() !== 'brunoturfiste') {
      return { erreur: 'Tu as envoyé beaucoup de vidéos et de photos cette heure-ci. Reviens dans un moment.' };
    }
    const total = await db.prepare('SELECT COUNT(*) AS n FROM fm_videos WHERE user_id = ? AND contexte = \'vitrine\'').bind(u.id).first();
    if (total && total.n >= 30 && String(u.pseudo || '').toLowerCase() !== 'brunoturfiste') {
      return { erreur: 'Ton espace vidéo garde trente vidéos au maximum. Retire une ancienne vidéo pour en ajouter une nouvelle.' };
    }
  }
  const titre = propreTexte(b.titre, 90) || v.titrePlateforme ||
    (categorie === 'presentation' ? 'Ma présentation en vidéo' : 'Ma vidéo du jour');
  const description = propreTexte(b.description, 240) || null;
  const statut = 'valide'; // publication directe, modération après coup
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
    message: 'Ta vidéo est publiée tout de suite dans TA-GA-DADA. Si elle pose souci, elle pourra être signalée puis retirée après contrôle.',
  };
}

// --- Envoi direct depuis le téléphone (28/12/2026) -------------------------
// Le fichier est déjà chez l'hébergeur gratuit extérieur quand on arrive ici :
// on vérifie le lien fabriqué avant de l'enregistrer et de le publier tout de suite.
const EXT_VIDEO = ['mp4', 'webm', 'mov', 'm4v'];
const EXT_PHOTO = ['jpg', 'jpeg', 'png', 'webp', 'gif'];

async function verifierDirect(b) {
  const type = b.type === 'photo' ? 'photo' : 'video';
  const exts = type === 'photo' ? EXT_PHOTO : EXT_VIDEO;
  let u;
  try { u = new URL(String(b.url || '').trim()); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();

  if (h === 'files.catbox.moe') {
    const nom = u.pathname.split('/').filter(Boolean)[0] || '';
    const m = nom.match(/^([A-Za-z0-9]{4,20})\.([a-z0-9]{2,5})$/i);
    if (!m || !exts.includes(m[2].toLowerCase())) return null;
    // Le fichier doit vraiment exister chez l'hébergeur.
    try {
      const ctrl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
      const r = await fetch(u.href, { method: 'HEAD', signal: ctrl });
      if (!r.ok) return null;
      const taille = +(r.headers.get('content-length') || 0);
      if (taille && taille > (type === 'video' ? 220 : 25) * 1024 * 1024) return null;
    } catch (e) { return null; }
    return { plateforme: 'catbox', video_id: m[1], url: u.href, embed_url: u.href };
  }

  if (h === 'qu.ax') {
    const seg = u.pathname.split('/').filter(Boolean);
    const id = seg[0] === 'x' ? String(seg[1] || '').split('.')[0] : (seg[0] || '');
    const ext = String(b.ext || (seg[0] === 'x' ? String(seg[1] || '').split('.')[1] : '') || '').toLowerCase();
    if (!/^[A-Za-z0-9]{3,20}$/.test(id) || !exts.includes(ext)) return null;
    const direct = 'https://qu.ax/x/' + id + '.' + ext;
    // Le fichier doit vraiment exister chez l'hébergeur. Qu.ax ne sert le
    // fichier direct qu'avec un navigateur et une page d'origine.
    try {
      const ctrl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
      const r = await fetch(direct, {
        method: 'HEAD', signal: ctrl,
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; N-TURF; https://n-turf.net)', referer: 'https://n-turf.net/' },
      });
      if (!r.ok) return null;
      const mime = String(r.headers.get('content-type') || '');
      if (type === 'video' && !mime.startsWith('video/')) return null;
      if (type === 'photo' && !mime.startsWith('image/')) return null;
      const taille = +(r.headers.get('content-length') || 0);
      if (taille && taille > (type === 'video' ? 220 : 25) * 1024 * 1024) return null;
    } catch (e) { return null; }
    return { plateforme: 'quax', video_id: id, url: 'https://qu.ax/' + id, embed_url: direct };
  }

  if (h === 'pixeldrain.com') {
    const seg = u.pathname.split('/').filter(Boolean);
    const id = seg[0] === 'u' ? (seg[1] || '') : (seg[0] === 'api' && seg[1] === 'file' ? (seg[2] || '') : '');
    if (!/^[A-Za-z0-9]{6,20}$/.test(id)) return null;
    try {
      const info = await chercherJson('https://pixeldrain.com/api/file/' + id + '/info');
      const mime = String(info.mime_type || '');
      if (type === 'video' && !mime.startsWith('video/')) return null;
      if (type === 'photo' && !mime.startsWith('image/')) return null;
      if (+info.size > (type === 'video' ? 220 : 25) * 1024 * 1024) return null;
    } catch (e) { return null; }
    return {
      plateforme: 'pixeldrain', video_id: id,
      url: 'https://pixeldrain.com/u/' + id,
      embed_url: 'https://pixeldrain.com/api/file/' + id,
    };
  }
  return null;
}

function couvertureDirecte(x) {
  const s = String(x || '');
  if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 350000) return s;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return null;
    const h = u.hostname.toLowerCase();
    if (h === 'files.catbox.moe' && /\.(jpe?g|png|webp)$/i.test(u.pathname)) return u.href;
    if (h === 'pixeldrain.com' && /^\/api\/file\/[A-Za-z0-9]{6,20}$/.test(u.pathname)) return u.href;
    if (h === 'qu.ax' && /^\/x\/[A-Za-z0-9]{3,20}\.(jpe?g|png|webp)$/i.test(u.pathname)) return u.href;
  } catch (e) { /* pas de couverture */ }
  return null;
}

// opts : { contexte: 'vitrine'|'coulisses'|'fanny', ficheId, joursAcceptes,
//          categorieForcee } — publication directe, modération après coup.
export async function soumettreMediaDirect(db, u, b, opts) {
  const o = opts || {};
  const contexte = ['vitrine', 'coulisses', 'fanny'].includes(o.contexte) ? o.contexte : 'vitrine';
  const type = b.type === 'photo' ? 'photo' : 'video';
  const categorie = o.categorieForcee || (b.categorie === 'presentation' ? 'presentation' : 'jour');
  const jour = categorie === 'jour' ? String(b.jour || '') : null;
  if (categorie === 'jour' && (!/^\d{4}-\d{2}-\d{2}$/.test(jour || '') || !(o.joursAcceptes || []).includes(jour))) {
    return { erreur: 'Choisis aujourd’hui ou demain pour ton envoi du jour.' };
  }
  const v = await verifierDirect(b);
  if (!v) {
    return { erreur: type === 'photo'
      ? 'La photo n’a pas été reçue par l’hébergeur. Réessaie, en photo JPG, PNG ou WebP.'
      : 'La vidéo n’a pas été reçue par l’hébergeur. Réessaie, en vidéo MP4 de préférence (le format des téléphones récents).' };
  }
  const ficheId = contexte === 'coulisses' ? (+o.ficheId || null) : null;
  if (contexte === 'coulisses' && !ficheId) return { erreur: 'Fiche professionnelle introuvable.' };
  // Clé unique par contexte : le même fichier peut servir dans deux endroits.
  const cle = contexte + (ficheId ? ':' + ficheId : '') + ':' + v.video_id;
  const deja = await db.prepare('SELECT id FROM fm_videos WHERE user_id = ? AND plateforme = ? AND video_id = ?')
    .bind(u.id, v.plateforme, cle).first();
  if (!deja) {
    const recents = await db.prepare(
      "SELECT COUNT(*) AS n FROM fm_videos WHERE user_id = ? AND cree > datetime('now','-1 hour')")
      .bind(u.id).first();
    if (recents && recents.n >= 10 && u.role !== 'admin' && String(u.pseudo || '').toLowerCase() !== 'brunoturfiste') {
      return { erreur: 'Tu as envoyé beaucoup de vidéos et de photos cette heure-ci. Reviens dans un moment.' };
    }
    const total = await db.prepare('SELECT COUNT(*) AS n FROM fm_videos WHERE user_id = ? AND contexte = ?')
      .bind(u.id, contexte).first();
    if (total && total.n >= 30 && String(u.pseudo || '').toLowerCase() !== 'brunoturfiste') {
      return { erreur: 'Trente photos et vidéos au maximum ici. Retire un ancien envoi pour en ajouter un nouveau.' };
    }
  }
  const titre = propreTexte(b.titre, 90) ||
    (type === 'photo' ? 'Ma photo' : (categorie === 'presentation' ? 'Ma présentation en vidéo' : 'Ma vidéo du jour'));
  const description = propreTexte(b.description, 240) || null;
  const couverture = type === 'photo' ? v.embed_url : couvertureDirecte(b.couverture);
  const statut = 'valide'; // publication directe, modération après coup
  await db.prepare(`INSERT INTO fm_videos
      (user_id, plateforme, video_id, url, embed_url, couverture, titre, description, categorie, jour, statut, valide_le, type, contexte, fiche_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'valide' THEN datetime('now') ELSE NULL END, ?, ?, ?)
    ON CONFLICT(user_id, plateforme, video_id) DO UPDATE SET
      url = excluded.url, embed_url = excluded.embed_url,
      couverture = COALESCE(excluded.couverture, fm_videos.couverture),
      titre = excluded.titre, description = excluded.description,
      categorie = excluded.categorie, jour = excluded.jour,
      statut = excluded.statut, valide_le = excluded.valide_le,
      type = excluded.type, contexte = excluded.contexte, fiche_id = excluded.fiche_id,
      maj = datetime('now')`)
    .bind(u.id, v.plateforme, cle, v.url, v.embed_url, couverture, titre, description,
      categorie, jour, statut, statut, type, contexte, ficheId)
    .run();
  const ou = contexte === 'coulisses' ? 'sur ta fiche des Coulisses des Courses'
    : contexte === 'fanny' ? 'dans les Repérés de Fanny' : 'dans TA-GA-DADA';
  return {
    ok: true, statut, type, plateformeNom: nomPlateforme(v.plateforme), titre,
    message: 'C’est publié tout de suite ' + ou + '. Si ça pose souci, ça pourra être signalé puis retiré après contrôle.',
  };
}

// Photos et vidéos validées d'un contexte (Coulisses : par fiche ; Fanny : par jour).
export async function mediasContexte(db, contexte, ficheId, jour) {
  let rows;
  if (contexte === 'coulisses') {
    rows = (await db.prepare(
      `SELECT * FROM fm_videos WHERE contexte = 'coulisses' AND fiche_id = ? AND statut = 'valide'
       ORDER BY cree DESC LIMIT 12`).bind(+ficheId || 0).all()).results || [];
  } else {
    rows = (await db.prepare(
      `SELECT * FROM fm_videos WHERE contexte = ? AND statut = 'valide'
         AND (categorie = 'presentation' OR jour = ?)
       ORDER BY cree DESC LIMIT 12`).bind(contexte, jour).all()).results || [];
  }
  return rows.map(vueMedia);
}

// Les envois d'un membre dans un contexte, avec leur état (pour les gérer).
export async function mesMediasContexte(db, userId, contexte, ficheId) {
  const rows = contexte === 'coulisses'
    ? (await db.prepare(
        `SELECT * FROM fm_videos WHERE contexte = 'coulisses' AND fiche_id = ?
         ORDER BY cree DESC LIMIT 30`).bind(+ficheId || 0).all()).results || []
    : (await db.prepare(
        'SELECT * FROM fm_videos WHERE contexte = ? AND user_id = ? ORDER BY cree DESC LIMIT 30')
        .bind(contexte, userId).all()).results || [];
  return rows.map(vueMedia);
}

// TA-GA-DADA de N-TURF (28/12/2026, idée de Bruno) : le défilement de toutes les
// vidéos et photos publiées, des uns et des autres, les plus récentes en
// premier. Rien de masqué après signalements, rien de refusé, rien d'un membre banni.
export async function mediasTaGaDada(db, limite, userId, depuisId) {
  const n = Math.min(80, Math.max(1, +limite || 60));
  // Actualisation automatique du fil ouvert (30/12/2026, Bruno) : avec
  // depuisId, on ne renvoie que les publications plus récentes que la
  // dernière déjà affichée, du plus récent au plus ancien, pour garder les
  // vérifications légères et les coûts Cloudflare maîtrisés.
  const depuis = Math.max(0, +depuisId || 0);
  const rows = (await db.prepare(
    `SELECT v.*, u.pseudo, af.data AS fiche_data,
       (SELECT COUNT(*) FROM fm_media_likes l WHERE l.media_id = v.id) AS nb_likes,
       (SELECT COUNT(*) FROM fm_media_commentaires c WHERE c.media_id = v.id) AS nb_commentaires,
       EXISTS(SELECT 1 FROM fm_media_likes l2 WHERE l2.media_id = v.id AND l2.user_id = ?) AS aime,
       EXISTS(SELECT 1 FROM fm_media_suivis s WHERE s.suiveur_id = ? AND s.suivi_id = v.user_id) AS suivi
     FROM fm_videos v
     JOIN users u ON u.id = v.user_id
     LEFT JOIN acteurs_fiches af ON af.id = v.fiche_id
     WHERE v.statut = 'valide' AND u.banni = 0 AND (? = 0 OR v.id > ?)
     ORDER BY COALESCE(v.valide_le, v.cree) DESC, v.id DESC LIMIT ?`
  ).bind(+userId || 0, +userId || 0, depuis, depuis, n).all()).results || [];
  return rows.map((r) => {
    let ficheNom = null;
    try { ficheNom = JSON.parse(r.fiche_data || '{}').nom || null; } catch (e) { /* fiche illisible */ }
    return { ...vueMedia(r), pseudo: String(r.pseudo || '').toLowerCase() === 'brunoturfiste' ? 'Bruno Turfiste' : r.pseudo, userId: r.user_id, ficheNom, valideLe: r.valide_le || r.cree,
      likes: r.nb_likes || 0, commentaires: r.nb_commentaires || 0, aime: !!r.aime, suivi: !!r.suivi };
  });
}

// Suivre ou ne plus suivre un membre (30/12/2026, Bruno) : bouton Suivre sur
// chaque fiche du fil et sur le profil de l'auteur, choix gardé en base pour
// le membre connecté. Sans compte, le fil général reste comme aujourd'hui.
export async function basculerSuiviMedia(db, u, suiviId) {
  const id = +suiviId || 0;
  if (!id) return { erreur: 'Membre introuvable.' };
  if (id === u.id) return { erreur: 'Tu ne peux pas te suivre toi-même.' };
  const cible = await db.prepare('SELECT id, pseudo FROM users WHERE id = ? AND banni = 0').bind(id).first();
  if (!cible) return { erreur: 'Membre introuvable.' };
  const deja = await db.prepare('SELECT 1 AS ok FROM fm_media_suivis WHERE suiveur_id = ? AND suivi_id = ?')
    .bind(u.id, id).first();
  if (deja) {
    await db.prepare('DELETE FROM fm_media_suivis WHERE suiveur_id = ? AND suivi_id = ?').bind(u.id, id).run();
  } else {
    await db.prepare('INSERT OR IGNORE INTO fm_media_suivis (suiveur_id, suivi_id) VALUES (?, ?)').bind(u.id, id).run();
  }
  return { ok: true, suivi: !deja, userId: id,
    pseudo: String(cible.pseudo || '').toLowerCase() === 'brunoturfiste' ? 'Bruno Turfiste' : cible.pseudo };
}

// État du bouton Suivre sur le profil d'un auteur, par pseudo ou par numéro.
export async function auteurSuiviMedia(db, userId, pseudo, auteurId) {
  const cible = +auteurId
    ? await db.prepare('SELECT id, pseudo FROM users WHERE id = ? AND banni = 0').bind(+auteurId).first()
    : await db.prepare('SELECT id, pseudo FROM users WHERE pseudo = ? COLLATE NOCASE AND banni = 0')
        .bind(String(pseudo || '')).first();
  if (!cible) return null;
  const suivi = userId
    ? !!(await db.prepare('SELECT 1 AS ok FROM fm_media_suivis WHERE suiveur_id = ? AND suivi_id = ?')
        .bind(+userId, cible.id).first())
    : false;
  return { userId: cible.id,
    pseudo: String(cible.pseudo || '').toLowerCase() === 'brunoturfiste' ? 'Bruno Turfiste' : cible.pseudo,
    suivi };
}

export async function retirerVideo(db, u, id) {
  const r = await db.prepare('SELECT id, user_id FROM fm_videos WHERE id = ?').bind(+id || 0).first();
  if (!r) return { erreur: 'Vidéo ou photo introuvable.' };
  if (r.user_id !== u.id && u.role !== 'admin' && !u.moderateur) return { erreur: 'Ce n’est pas ton envoi.' };
  await db.batch([
    db.prepare('DELETE FROM fm_media_likes WHERE media_id = ?').bind(r.id),
    db.prepare('DELETE FROM fm_media_commentaires WHERE media_id = ?').bind(r.id),
    db.prepare('DELETE FROM fm_media_signalements WHERE media_id = ?').bind(r.id),
    db.prepare('DELETE FROM fm_videos WHERE id = ?').bind(r.id),
  ]);
  return { ok: true };
}

// Signaler (modération après coup, comme sur TikTok) : un signalement par
// membre et par envoi ; à trois membres distincts, l'envoi est masqué tout de
// suite (statut 'signale') en attendant le contrôle de Bruno dans
// l'Administration, qui peut le remettre en ligne ou le retirer.
export async function signalerMedia(db, u, mediaId, motif) {
  const r = await db.prepare(`SELECT v.id, v.user_id FROM fm_videos v JOIN users us ON us.id = v.user_id
    WHERE v.id = ? AND v.statut = 'valide' AND us.banni = 0`).bind(+mediaId || 0).first();
  if (!r) return { erreur: 'Vidéo ou photo introuvable.' };
  if (r.user_id === u.id) return { erreur: 'C’est ton envoi : tu peux le retirer toi-même.' };
  await db.prepare('INSERT OR IGNORE INTO fm_media_signalements (media_id, user_id, motif) VALUES (?, ?, ?)')
    .bind(r.id, u.id, propreTexte(motif, 120) || null).run();
  const n = await db.prepare('SELECT COUNT(*) AS n FROM fm_media_signalements WHERE media_id = ?').bind(r.id).first();
  const nb = n ? n.n : 0;
  let masque = false;
  if (nb >= 3) {
    await db.prepare("UPDATE fm_videos SET statut = 'signale', maj = datetime('now') WHERE id = ? AND statut = 'valide'").bind(r.id).run();
    masque = true;
  }
  return { ok: true, signalements: nb, masque,
    message: masque
      ? 'Merci, c’est signalé. Plusieurs membres l’ont signalé : c’est masqué en attendant le contrôle de Bruno.'
      : 'Merci, c’est signalé à Bruno. Il pourra le retirer après contrôle.' };
}

// --- TA-GA-DADA : j'aime et commentaires (28/12/2026, demande de Bruno) ---
async function mediaVisible(db, id) {
  return db.prepare(`SELECT v.id FROM fm_videos v JOIN users u ON u.id = v.user_id
    WHERE v.id = ? AND v.statut = 'valide' AND u.banni = 0`).bind(+id || 0).first();
}
export async function basculerLikeMedia(db, u, mediaId) {
  if (!(await mediaVisible(db, mediaId))) return { erreur: 'Vidéo ou photo introuvable.' };
  const deja = await db.prepare('SELECT 1 AS x FROM fm_media_likes WHERE media_id = ? AND user_id = ?')
    .bind(+mediaId, u.id).first();
  if (deja) await db.prepare('DELETE FROM fm_media_likes WHERE media_id = ? AND user_id = ?').bind(+mediaId, u.id).run();
  else await db.prepare('INSERT INTO fm_media_likes (media_id, user_id) VALUES (?, ?)').bind(+mediaId, u.id).run();
  const n = await db.prepare('SELECT COUNT(*) AS n FROM fm_media_likes WHERE media_id = ?').bind(+mediaId).first();
  return { ok: true, aime: !deja, likes: n ? n.n : 0 };
}
export async function commentairesMedia(db, mediaId) {
  if (!(await mediaVisible(db, mediaId))) return null;
  const rows = (await db.prepare(
    `SELECT c.id, c.texte, c.cree, c.user_id, u.pseudo FROM fm_media_commentaires c
     JOIN users u ON u.id = c.user_id
     WHERE c.media_id = ? AND u.banni = 0 ORDER BY c.cree ASC, c.id ASC LIMIT 200`
  ).bind(+mediaId).all()).results || [];
  return rows.map((r) => ({ id: r.id, texte: r.texte, cree: r.cree, pseudo: r.pseudo, userId: r.user_id }));
}
export async function ajouterCommentaireMedia(db, u, mediaId, texte) {
  if (!(await mediaVisible(db, mediaId))) return { erreur: 'Vidéo ou photo introuvable.' };
  const t = propreTexte(texte, 500);
  if (t.length < 1) return { erreur: 'Écris un petit mot avant d’envoyer.' };
  const recents = await db.prepare(
    "SELECT COUNT(*) AS n FROM fm_media_commentaires WHERE user_id = ? AND cree > datetime('now','-1 hour')")
    .bind(u.id).first();
  if (recents && recents.n >= 30) return { erreur: 'Tu as beaucoup commenté cette heure-ci. Reviens dans un moment.' };
  const r = await db.prepare('INSERT INTO fm_media_commentaires (media_id, user_id, texte) VALUES (?, ?, ?)')
    .bind(+mediaId, u.id, t).run();
  return { ok: true, commentaire: { id: r.meta ? r.meta.last_row_id : null, texte: t, pseudo: u.pseudo, userId: u.id } };
}
export async function retirerCommentaireMedia(db, u, commentaireId) {
  const r = await db.prepare('SELECT id, user_id FROM fm_media_commentaires WHERE id = ?').bind(+commentaireId || 0).first();
  if (!r) return { erreur: 'Commentaire introuvable.' };
  if (r.user_id !== u.id && u.role !== 'admin' && !u.moderateur) return { erreur: 'Ce n’est pas ton commentaire.' };
  await db.prepare('DELETE FROM fm_media_commentaires WHERE id = ?').bind(r.id).run();
  return { ok: true };
}
