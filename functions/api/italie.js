// Chevaux d'Italie (19/12/2026) — banque de données officielle du ministère italien (MASAF / SIAN, données publiques).
// GET /api/italie?q=NOM  : recherche (trot et galop)      GET /api/italie?id=246678 : fiche (identité, origines, carrière)
import { cache } from '../_pmu.js';

const API = 'https://www.sian.it/ippicaanagraficapubb-ms/anag';
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600' } });
const get = async (u) => { const r = await fetch(API + u, { headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; N-TURF; +https://n-turf.net)' } }); if (!r.ok) throw new Error('SIAN ' + r.status); return r.json(); };
const AREA = { Trotto: 'Trot', Galoppo: 'Galop' };

export async function onRequestGet({ request, env }) {
  const p = new URL(request.url).searchParams, db = env.DB;
  try {
    const id = Number(p.get('id') || 0);
    if (id) {
      const f = await cache(db, 'it:fiche:' + id, 7 * 86400, async () => {
        const [s, g, c] = await Promise.all([get('/scheda/' + id), get('/genealogia/' + id).catch(() => null), get('/prestazioni/riepilogoPrestazioni/' + id).catch(() => [])]);
        const car = (c || []).find((x) => x.periodo === 'CARRIERA') || {}, an = (c || []).find((x) => x.periodo === 'ULTIMI 12 MESI') || {};
        return { id, nom: s.nome, sexe: s.sesso, robe: s.mantello, an: s.natoNel, ne: s.natoIn, race: s.razza, eleveur: s.allevatore,
          pere: g && g.nomeStallone, pereId: g && g.idStallone, mere: g && g.nomeFattrice, mereId: g && g.idFattrice, pm: g && g.padreFattrice, pp: g && g.padreStallone,
          courses: car.corse || 0, victoires: car.vittorie || 0, gains: car.vincite || 0, record: car.tempoPerKm && car.tempoPerKm !== 'N/A' ? car.tempoPerKm : '',
          an12: { courses: an.corse || 0, victoires: an.vittorie || 0, gains: an.vincite || 0 }, source: 'https://www.sian.it/ippicaanagpubb/scheda-cavallo/' + id };
      });
      return json({ fiche: f });
    }
    const q = String(p.get('q') || '').trim().toUpperCase().slice(0, 40);
    if (q.length < 2) return json({ chevaux: [] });
    const L = await cache(db, 'it:q:' + q, 86400, async () => {
      const r = await get('/anagrafica/searchCavallo?nome=' + encodeURIComponent(q) + '&page=1&size=30');
      return (r.content || []).filter((x) => AREA[x.area]).map((x) => ({ id: x.idCavallo, nom: x.nome, disc: AREA[x.area], sexe: x.sesso, an: x.natoNel, pere: x.stallone, mere: x.fattrice }));
    });
    return json({ chevaux: L });
  } catch (e) { return json({ erreur: "La base italienne ne répond pas pour le moment. Réessayez dans un instant." }, 200); }
}
