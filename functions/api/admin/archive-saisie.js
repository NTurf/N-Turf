import { json, initDb, currentUser, peutPublier, lireContenu, ecrireContenu, noDb } from '../../_auth.js';
import { stockerArchiveQuinte } from '../../_quinte.js';

// Archive du fichier Quinté : chaque jour est recalculé depuis les lignes A-D,
// stocké corrigé en privé sans doublon, et le jour public est corrigé sans rien perdre.
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  let b; try { b = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  const L = (Array.isArray(b.jours) ? b.jours : []).filter((d) => d && /^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '') && Array.isArray(d.lignes && d.lignes.A));
  if (JSON.stringify(L).length > 900000) return json({ erreur: 'Trop de données en une fois.' }, 400);
  let ajoutes = 0, corriges = 0, ecarts = 0;
  for (const d of L) {
    const r = await stockerArchiveQuinte(env.DB, d);
    if (!r.ok) continue;
    if (r.nouveau) ajoutes++; else corriges++;
    ecarts += r.ecarts || 0;
    const cle = 'quinte-' + d.date.split('/').reverse().join('-');
    const old = await lireContenu(env.DB, cle);
    // 30/12/2026 au soir (Bruno) : le fichier déposé gagne toujours.
    // Synthèse, Perso, pondéré et approches du fichier ne sont jamais
    // remplacés par l'ancienne copie du site ; l'ancienne copie ne sert
    // qu'à compléter ce que le fichier ne contient pas.
    const fusion = old ? { ...old, ...d, lignes: d.lignes, citations: d.citations, communs: d.communs,
      synthese: (d.synthese && d.synthese.length) ? d.synthese : old.synthese,
      perso: (d.perso && d.perso.length) ? d.perso : old.perso,
      pondere: (d.pondere && d.pondere.length) ? d.pondere : old.pondere,
      approches: (d.approches && Object.keys(d.approches).length) ? d.approches : old.approches,
      discipline: d.discipline || old.discipline,
      partants: d.partants || old.partants,
      cotes: (d.cotes && d.cotes.length) ? d.cotes : old.cotes,
      source: old.source || d.source,
      arrivee: (d.arrivee && d.arrivee.length) ? d.arrivee : old.arrivee,
      rapports: Object.keys(d.rapports || {}).length ? d.rapports : old.rapports } : d;
    delete fusion.maj;
    await ecrireContenu(env.DB, cle, fusion);
  }
  return json({ ok: true, ajoutes, corriges, ecarts, courses: L.length, sansDate: b.sansDate || 0 });
}
