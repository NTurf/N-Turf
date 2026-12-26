import { json, initDb, noDb } from '../../_auth.js';
import { initActeurs, nomComparable } from '../../_acteurs.js';

// Photos de photographes validées par Bruno pour la fiche d'un cheval (26/12/2026).
// Double impact : la photo reste sur la page du photographe à son nom, et paraît ici signée.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const q = new URL(request.url).searchParams;
  const nom = String(q.get('nom') || '').trim();
  const fam = q.get('fam') === 'Galop' || q.get('fam') === 'G' ? 'G' : (q.get('fam') ? 'T' : '');
  if (nom.length < 2) return json({ photos: [] });
  let photos = [];
  try {
    const r = await env.DB.prepare(`SELECT p.id, p.cheval, p.cheval_fam, p.fiche_id, f.data FROM acteurs_photos p
      JOIN acteurs_fiches f ON f.id = p.fiche_id
      WHERE p.cheval IS NOT NULL AND p.ordre < 850 AND f.visible = 1 AND f.masque = 0
      ORDER BY p.id DESC LIMIT 60`).all();
    const cible = nomComparable(nom);
    photos = (r.results || [])
      .filter((p) => nomComparable(p.cheval) === cible && (!fam || !p.cheval_fam || p.cheval_fam === fam))
      .map((p) => { let photographe = ''; try { photographe = JSON.parse(p.data).nom || ''; } catch (e) { /* */ }
        return { id: p.id, photographe, ficheId: p.fiche_id }; })
      .filter((p) => p.photographe);
  } catch (e) { /* colonnes pas encore là */ }
  return json({ photos });
}
