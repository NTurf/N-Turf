import { json, initDb, currentUser, peutPublier, noDb } from '../../_auth.js';
import { initQuinte, recalculerQuinte } from '../../_quinte.js';
import { lireQuinteFichier, corrigerClasseur } from '../../_quinte_fichier.js';
import { listerQuinteTelephone } from '../../_quinte_calcul.js';

// Export du fichier Quinté corrigé (Administration seulement), 25/12/2026 :
// c'est SON fichier .xlsm, à l'identique — mêmes feuilles, même mise en page,
// même mise en forme, macros VBA conservées (jamais exécutées ici). Seules les
// valeurs corrigées changent, aux mêmes endroits. Sans fichier conservé, on ne
// fabrique rien : Bruno réimporte son fichier, publie, puis réexporte.

const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : '');

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const fichier = await lireQuinteFichier(env.DB);
  if (!fichier) {
    return json({ erreur: 'Ton fichier n\'est pas encore conservé par le site : réimporte-le ci-dessus, publie, puis réexporte. Tu récupéreras ton fichier à l\'identique, corrigé.' }, 404);
  }
  await initQuinte(env.DB);
  const priveRows = ((await env.DB.prepare('SELECT date, data FROM quinte_prive ORDER BY date').all()).results) || [];
  const priveParDate = new Map(priveRows.map((r) => [r.date, JSON.parse(r.data)]));
  const saisiesBrutes = new Map();
  try {
    const rows = ((await env.DB.prepare(
      "SELECT cle, data FROM contenu WHERE cle LIKE 'quinte-%' OR cle IN ('quinte','quinte_attente')").all()).results) || [];
    for (const r of rows) {
      try {
        const d = JSON.parse(r.data), iso = isoDe(d.date);
        if (iso && d.lignes && nums(d.lignes.A).length) saisiesBrutes.set(iso, d);
      } catch (e) { /* ligne illisible ignorée */ }
    }
  } catch (e) { /* contenu absent : on retombe sur le privé */ }
  for (const [iso, p] of priveParDate) if (!saisiesBrutes.has(iso) && p.saisie) saisiesBrutes.set(iso, p.saisie);
  // Courses saisies au téléphone : elles entrent dans le fichier maître,
  // sauf si le fichier contient déjà cette date (le maître gagne).
  try {
    for (const c of await listerQuinteTelephone(env.DB)) {
      const deja = saisiesBrutes.get(c.date);
      if (!deja || deja.source === 'telephone') saisiesBrutes.set(c.date, c.d);
    }
  } catch (e) { /* pas encore de course téléphone */ }
  const saisies = new Map();
  for (const [iso, d] of saisiesBrutes) {
    saisies.set(iso, {
      d, prive: priveParDate.get(iso) || null,
      marqueurs: recalculerQuinte(JSON.parse(JSON.stringify(d))),
    });
  }
  const dates = [...saisies.keys()].sort();
  const derniere = dates[dates.length - 1];
  let bytes = fichier.bytes;
  try {
    bytes = await corrigerClasseur(fichier.bytes, saisies, derniere);
  } catch (e) {
    bytes = fichier.bytes; // au pire, son fichier exact, jamais un fichier fabriqué
  }
  return new Response(bytes, {
    headers: {
      'content-type': 'application/vnd.ms-excel.sheet.macroEnabled.12',
      'content-disposition': 'attachment; filename="' + fichier.nom.replace(/"/g, '') + '"',
      'cache-control': 'no-store',
    },
  });
}
