import { json, initDb, currentUser, peutPublier, noDb } from '../../_auth.js';
import { initQuinte, recalculerQuinte } from '../../_quinte.js';
import { lireQuinteFichier, corrigerClasseur } from '../../_quinte_fichier.js';
import { listerQuinteTelephone, completerCalculQuinte } from '../../_quinte_calcul.js';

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
  // Arrivées et rapports des journées déjà courues, quand le site les connaît
  // (suivi privé, historique aspiré) : Bruno peut revenir après une semaine
  // ou un mois, chaque journée revient calculée ET réglée dans l'Archive,
  // sans recliquer CALCULER jour par jour.
  const resultats = new Map();
  try {
    const rows = ((await env.DB.prepare(
      "SELECT date, arrivee, rapports FROM quinte_suivi WHERE arrivee IS NOT NULL").all()).results) || [];
    for (const r of rows) {
      try {
        const arrivee = nums(JSON.parse(r.arrivee || '[]'));
        const rap = JSON.parse(r.rapports || 'null');
        const rapports = {};
        if (rap && rap.g > 0) rapports['Simple gagnant'] = rap.g;
        (rap && rap.p || []).forEach((v, i) => { if (v > 0) rapports['Simple placé ' + ['1er', '2e', '3e'][i]] = v; });
        if (arrivee.length) resultats.set(r.date, { arrivee, rapports });
      } catch (e) { /* ligne illisible ignorée */ }
    }
  } catch (e) { /* suivi absent */ }
  try {
    const rows = ((await env.DB.prepare(
      "SELECT jour, arrivee, rapports FROM qh_courses WHERE quinte = 1 AND arrivee IS NOT NULL").all()).results) || [];
    for (const r of rows) {
      try {
        const arrivee = nums(JSON.parse(r.arrivee || '[]'));
        if (!arrivee.length) continue;
        const rapports = {};
        for (const x of JSON.parse(r.rapports || '[]')) {
          if (!(x.euros > 0)) continue;
          const type = String(x.type || '').replace(/^E_/, '');
          const lib = String(x.libelle || '').toLowerCase();
          const comb = nums(String(x.combinaison || '').split(/[^0-9]+/));
          const meme = (a) => comb.length === a.length && comb.every((n, i) => n === a[i]);
          const set = (nom) => { if (rapports[nom] === undefined) rapports[nom] = x.euros; };
          if (type === 'SIMPLE_GAGNANT') set('Simple gagnant');
          else if (type === 'SIMPLE_PLACE') {
            const i = arrivee.slice(0, 3).indexOf(comb[0]);
            if (i >= 0) set('Simple placé ' + ['1er', '2e', '3e'][i]);
          } else if (type === 'COUPLE_GAGNANT' && meme(arrivee.slice(0, 2))) set('Couplé gagnant');
          else if (type === 'COUPLE_PLACE') {
            if (meme(arrivee.slice(0, 2))) set('Couplé placé 1-2');
            else if (meme([arrivee[0], arrivee[2]])) set('Couplé placé 1-3');
            else if (meme(arrivee.slice(1, 3))) set('Couplé placé 2-3');
          } else if (type === 'TIERCE') set(/d[ée]sordre/.test(lib) ? 'Tiercé désordre' : 'Tiercé ordre');
          else if (type === 'QUARTE_PLUS') {
            if (/bonus/.test(lib)) set('Quarté bonus 3');
            else set(/d[ée]sordre/.test(lib) ? 'Quarté désordre' : 'Quarté ordre');
          } else if (type === 'QUINTE_PLUS') {
            if (/bonus\s*4/.test(lib)) set('Quinté bonus 4');
            else if (/bonus/.test(lib)) set('Quinté bonus 3');
            else set(/d[ée]sordre/.test(lib) ? 'Quinté désordre' : 'Quinté ordre');
          } else if (type === 'DEUX_SUR_QUATRE') set('2 sur 4');
          else if (/MULTI/.test(type) && /multi\D*4\b|4\s*chevaux/.test(lib)) set('Multi');
        }
        const deja = resultats.get(r.jour);
        resultats.set(r.jour, { arrivee, rapports: { ...(deja && deja.rapports), ...rapports } });
      } catch (e) { /* ligne illisible ignorée */ }
    }
  } catch (e) { /* historique absent */ }
  const saisies = new Map();
  for (const [iso, d] of saisiesBrutes) {
    completerCalculQuinte(d);
    const prive = priveParDate.get(iso) || null;
    const res = resultats.get(iso) || null;
    const arrivee = nums(d.arrivee).length ? nums(d.arrivee)
      : nums(prive && prive.arrivee).length ? nums(prive.arrivee)
      : (res && res.arrivee) || [];
    const rapports = { ...(res && res.rapports), ...(prive && prive.rapports), ...(d.rapports || {}) };
    saisies.set(iso, {
      d, prive, arrivee, rapports,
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
