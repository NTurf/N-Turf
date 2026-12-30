import { json, initDb, currentUser, peutPublier, noDb } from '../../_auth.js';
import { lireQuinteFichier } from '../../_quinte_fichier.js';

// Export du fichier Quinté (Administration seulement).
// 30/12/2026 au soir (Bruno) : le site ne réécrit plus jamais son fichier.
// L'ancien export « corrigé » figeait la date de Saisie B1 à la place de sa
// formule automatique, laissait un état ARCHIVE bloqué et remplaçait des
// formules par des valeurs : les tickets ne se fabriquaient plus dans le
// fichier rendu. Désormais l'export rend le fichier déposé à l'identique,
// octet pour octet, formules, feuilles et macros intactes. Le site lit le
// fichier et absorbe synthèse, Perso, tickets et arrivées côté site ;
// aucune cellule du fichier n'est figée, vidée ni réécrite.

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const fichier = await lireQuinteFichier(env.DB);
  if (!fichier) {
    return json({ erreur: 'Ton fichier n\'est pas encore conservé par le site : dépose-le ci-dessus, puis récupère-le ici à l\'identique.' }, 404);
  }
  return new Response(fichier.bytes, {
    headers: {
      'content-type': 'application/vnd.ms-excel.sheet.macroEnabled.12',
      'content-disposition': 'attachment; filename="' + fichier.nom.replace(/"/g, '') + '"',
      'cache-control': 'no-store',
    },
  });
}
