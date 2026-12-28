import { json, initDb, currentUser, noDb } from '../_auth.js';

// Envoi direct depuis le téléphone vers l'hébergeur gratuit extérieur
// (28/12/2026, demande de Bruno : « les gens puissent télécharger leurs
// vidéos depuis leur téléphone », sans lien à coller).
// Le membre choisit sa vidéo ou sa photo sur son téléphone ; le fichier
// traverse cette fonction en flux, sans être gardé par N-TURF, et part chez
// Qu.ax, hébergeur gratuit qui fabrique le lien (conservation « permanente »
// demandée, sans garantie de l'hébergeur). Si Qu.ax refuse l'envoi, on répond
// { fallback: true } et le téléphone réessaie chez Catbox, autre hébergeur
// gratuit, toujours à travers cette fonction. Essais réels du 28/12/2026 :
// Qu.ax accepte l'envoi anonyme, Pixeldrain demande désormais un compte.
// Membres connectés seulement. Rien n'est publié ici : l'enregistrement en
// attente de validation se fait ensuite, contexte par contexte.
const MAX_VIDEO = 200 * 1024 * 1024; // 200 Mo : sous la limite de 256 Mo de Qu.ax
const MAX_PHOTO = 20 * 1024 * 1024;

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connecte-toi d’abord à ton compte.' }, 401);
  if (u.banni) return json({ erreur: 'Compte suspendu.' }, 403);

  const q = new URL(request.url).searchParams;
  const type = q.get('type') === 'photo' ? 'photo' : 'video';
  const max = type === 'photo' ? MAX_PHOTO : MAX_VIDEO;
  const ct = request.headers.get('content-type') || '';
  if (!ct.startsWith('multipart/form-data')) return json({ erreur: 'Envoi invalide.' }, 400);
  const taille = +(request.headers.get('content-length') || 0);
  if (!taille) return json({ erreur: 'Envoi invalide.' }, 400);
  if (taille > max + 1024 * 1024) {
    return json({
      erreur: type === 'photo'
        ? 'Photo trop lourde : 20 Mo au maximum.'
        : 'Vidéo trop lourde : 200 Mo au maximum. Une vidéo courte de téléphone passe sans problème.',
    }, 413);
  }

  const cible = q.get('hebergeur') === 'catbox'
    ? 'https://catbox.moe/user/api.php'
    : 'https://qu.ax/upload.php';
  let r;
  try {
    r = await fetch(cible, {
      method: 'POST',
      headers: {
        'content-type': ct,
        'user-agent': 'Mozilla/5.0 (compatible; N-TURF; https://n-turf.net) envoi membre',
      },
      body: request.body,
      duplex: 'half',
    });
  } catch (e) {
    // Hébergeur injoignable : le téléphone essaiera l'autre hébergeur.
    return json({ fallback: true });
  }
  const texte = (await r.text().catch(() => '')).trim();
  if (cible.includes('catbox')) {
    if (r.ok && /^https:\/\/files\.catbox\.moe\/[A-Za-z0-9]+\.[a-z0-9]+$/i.test(texte)) {
      return json({ ok: true, plateforme: 'catbox', url: texte, embedUrl: texte });
    }
    return json({ fallback: false });
  }
  // Qu.ax répond en JSON : lien de la page du fichier, sans extension.
  // Le lien direct de lecture est /x/<identifiant>.<extension>.
  try {
    const d = JSON.parse(texte);
    const f = d && d.success && d.files && d.files[0];
    const m = f && String(f.url || '').match(/^https:\/\/qu\.ax\/([A-Za-z0-9]{3,20})$/);
    const ext = String(q.get('ext') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (r.ok && m && ext) {
      return json({
        ok: true, plateforme: 'quax', url: f.url,
        embedUrl: 'https://qu.ax/x/' + m[1] + '.' + ext,
      });
    }
  } catch (e) { /* réponse illisible : autre hébergeur */ }
  // Refus clair de l'hébergeur (rien n'a été gardé chez lui) : autre hébergeur.
  return json({ fallback: true });
}
