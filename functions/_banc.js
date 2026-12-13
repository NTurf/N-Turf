import { lireContenu } from './_auth.js';
// Banc d'essai (13/12/2026) : l'administrateur, plus les membres à qui il a ouvert l'accès (lecture seule), contenu « banc_acces »
export async function peutBanc(db, u) {
  if (!u) return false;
  if (u.role === 'admin') return true;
  const a = await lireContenu(db, 'banc_acces');
  return !!(a && Array.isArray(a.ids) && a.ids.includes(u.id));
}
