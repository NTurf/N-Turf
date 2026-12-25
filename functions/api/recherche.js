import { initDb, noDb } from '../_auth.js';
import { prepAnnuaire } from '../_annuaire.js';

// Moteur de recherche du site (07/12/2026, Bruno : « il manque un moteur de recherche pour rechercher tel ou tel cheval »).
// La page reçoit une seule fois la liste des noms (chevaux français vus au départ + pros de l'annuaire), et cherche
// elle-même dedans pendant qu'on tape : aucune requête à la base par lettre tapée.
// La liste est gardée 12 heures dans le cache de Cloudflare : la base n'est relue que deux fois par jour au plus.
const jourParis = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const famille = (d) => (/trot|ATTELE|MONTE/i.test(d || '') ? 'T' : 'G');

export async function onRequestGet({ request, env, waitUntil }) {
  // une adresse par demi-journée : la liste se renouvelle d'elle-même
  const cle = new Request(new URL('/api/recherche?l=' + jourParis() + '-' + Math.floor(new Date().getUTCHours() / 2), request.url).toString());
  try { const r = await caches.default.match(cle); if (r) return r; } catch (e) { /* pas de cache */ }
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await prepAnnuaire(db);
  const [ch, pr, fi] = await db.batch([
    db.prepare('SELECT cheval, MAX(disc) AS disc FROM an_partants WHERE cheval IS NOT NULL GROUP BY cheval'),
    db.prepare("SELECT id, type, nom FROM an_pros WHERE masque = 0 ORDER BY victoires DESC"),
    db.prepare("SELECT nom, fam FROM ch_fiches WHERE pays = 'FR'"),
  ]);
  const T = { entraineur: 'e', jockey: 'j', eleveur: 'l', ecurie: 'c' };
  const vus = new Set((ch.results || []).map((x) => String(x.cheval).trim() + '|' + famille(x.disc)));
  const data = {
    c: (ch.results || []).map((x) => [String(x.cheval).trim(), famille(x.disc)])
      .concat((fi.results || []).filter((x) => !vus.has(String(x.nom).trim() + '|' + (x.fam === 'Trot' ? 'T' : 'G')))
        .map((x) => [String(x.nom).trim(), x.fam === 'Trot' ? 'T' : 'G'])),
    p: (pr.results || []).filter((x) => T[x.type]).map((x) => [x.id, x.nom, T[x.type]]),
  };
  const rep = new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  try { const p = caches.default.put(cle, rep.clone()); if (waitUntil) waitUntil(p); } catch (e) { /* tant pis */ }
  return rep;
}
