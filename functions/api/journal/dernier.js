import { json, initDb, noDb } from '../../_auth.js';
import { prepJournal, billetsPublies, lienBillet, extrait } from '../../_journal.js';
import { assurerRecapJournal } from '../../_recap_journal.js';

// Le dernier billet publié, pour l'accueil (public) ; 21/12/2026 : le reportage de la semaine et les 3 derniers billets
export async function onRequestGet({ env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await prepJournal(env.DB);
  await assurerRecapJournal(env.DB); // note quotidienne automatique (27/12/2026, Bruno)
  const L = await billetsPublies(env.DB, 30);
  const b = L[0], rep = L.find((x) => x.type === 'reportage');
  const vue = (x, n) => ({ titre: x.titre, auteur: x.auteur, publie_le: x.publie_le, extrait: extrait(x.texte, n), lien: lienBillet(x), photo: x.photo ? '/api/ecurie/rphoto?id=' + x.photo : null });
  return json({ billet: b ? vue(b, 220) : null, reportage: rep ? vue(rep, 320) : null, derniers: L.filter((x) => x !== rep).slice(0, 3).map((x) => ({ titre: x.titre, lien: lienBillet(x), publie_le: x.publie_le })) });
}
