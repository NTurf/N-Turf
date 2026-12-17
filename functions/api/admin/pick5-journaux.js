import { peutBanc } from '../../_banc.js';
import { json, initDb, currentUser, noDb, lireContenu, ecrireContenu } from '../../_auth.js';
import { preparer, memeHippo, cache, get, BASE, rapportsPick5 } from '../../_pmu.js';
import { prog } from '../../_jeu.js';
import { CPC_HISTO } from '../../_cpc_histo.js';

// Suivi PRIVÉ (Bruno) du 13/12/2026 : la synthèse des journaux (course par course) sur la course Super Pick 5 de chaque jour.
// Pour chaque jour : combien des 5 premiers sont dans les 5, 6, 7, 8 premiers chevaux de la synthèse,
// et les rapports Super Pick 5 publiés par le PMU (affichés tels quels).
// Les jours passés sont lus une fois au PMU puis gardés (contenu « pick5-jours ») : au plus 4 nouveaux jours par appel.
const DEBUT = '2026-11-01';
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

async function lireJour(db, jour) {
  const p = await prog(db, jour);
  for (const r of (p && p.programme && p.programme.reunions) || []) for (const c of r.courses || []) {
    if (!(c.paris || []).some((x) => /PICK/.test(String(x.codePari || '')))) continue;
    const arr = (Array.isArray(c.ordreArrivee) ? c.ordreArrivee : []).flatMap((x) => (Array.isArray(x) ? x : [x])).map(Number).slice(0, 5);
    const o = { r: r.numOfficiel, c: c.numOrdre, hippo: (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '', arr, raps: [] };
    if (arr.length >= 5) {
      try {
        const blocs = await cache(db, `pick5-${pmuDate(jour)}-R${o.r}C${o.c}`, jour === new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }) ? 120 : 86400, () => get(`${BASE}/${pmuDate(jour)}/R${o.r}/C${o.c}/rapports-definitifs`));
        o.p5 = rapportsPick5(blocs);
        for (const b of blocs || []) {
          if (!/PICK/.test(String(b.typePari || ''))) continue;
          for (const x of b.rapports || []) { const e = Number(x.dividendePourUnEuro); if (e > 0) o.raps.push({ lib: String(x.libelle || b.typePari), comb: String(x.combinaison || ''), euros: e / 100 }); }
        }
      } catch (e) { /* rapports pas encore publiés */ }
    }
    return o;
  }
  return { aucune: true };
}

function synthese(cpc, histo, P) {
  if (cpc && Array.isArray(cpc.reunions)) for (const re of cpc.reunions) {
    if (!memeHippo(re.brut || re.hippodrome || '', P.hippo)) continue;
    const c = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === +P.c);
    if (c && Array.isArray(c.synthese) && c.synthese.length) return c.synthese.slice(0, 8).map(Number);
  }
  for (const x of histo || []) if (+x.c === +P.c && memeHippo(x.h, P.hippo)) return x.s.slice(0, 8).map(Number);
  return null;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const u = await currentUser(db, request);
  if (!(await peutBanc(db, u))) return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const garde = (await lireContenu(db, 'pick5-jours')) || {};
  const J = garde.jours || {};
  // jours passés encore inconnus (ou sans rapports) : au plus 4 par appel
  let faits = 0;
  for (let d = new Date(DEBUT + 'T12:00:00Z'); faits < 4; d.setUTCDate(d.getUTCDate() + 1)) {
    const j = d.toISOString().slice(0, 10);
    if (j >= auj) break;
    if (J[j] && (J[j].aucune || J[j].raps.length || J[j].essais >= 2)) continue;
    try { const o = await lireJour(db, j); o.essais = ((J[j] && J[j].essais) || 0) + 1; J[j] = o; faits++; } catch (e) { break; }
  }
  if (faits) await ecrireContenu(db, 'pick5-jours', { jours: J });
  let reste = 0;
  for (let d = new Date(DEBUT + 'T12:00:00Z'); ; d.setUTCDate(d.getUTCDate() + 1)) { const j = d.toISOString().slice(0, 10); if (j >= auj) break; if (!J[j]) reste++; }
  // aujourd'hui : la course d'après le programme, avant l'arrivée
  // aujourd'hui et demain (la veille au soir, le course par course de demain est déjà publié)
  const demain = new Date(Date.parse(auj + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
  for (const j of [auj, demain]) { try { const o = await lireJour(db, j); if (!o.aucune) J[j] = o; } catch (e) { /* */ } }

  // tous les course par course publiés, en une seule lecture (limite de requêtes par appel)
  const CPC = {};
  for (const x of ((await db.prepare("SELECT cle, data FROM contenu WHERE cle LIKE 'cpc-2026-%'").all()).results || [])) { try { CPC[x.cle.slice(4)] = JSON.parse(x.data); } catch (e) { /* */ } }
  const jours = [], B = { courses: 0, c5: { 5: 0, 6: 0, 7: 0, 8: 0 }, c4: { 5: 0, 6: 0, 7: 0, 8: 0 }, mise8: 0, gain8: 0, attente: 0, miseB: 0, gainB: 0 };
  for (const j of Object.keys(J).sort().reverse()) {
    const P = J[j]; if (P.aucune) continue;
    const sel = synthese(CPC[j], CPC_HISTO[j], P);
    if (!sel) continue;
    const o = { jour: j, hippo: P.hippo, r: P.r, c: P.c, sel, arr: P.arr, raps: P.raps };
    if (P.arr.length >= 5) {
      o.dans = {}; for (const n of [5, 6, 7, 8]) o.dans[n] = P.arr.filter((h) => sel.slice(0, n).includes(h)).length;
      B.courses++; for (const n of [5, 6, 7, 8]) { if (o.dans[n] === 5) B.c5[n]++; if (o.dans[n] >= 4) B.c4[n]++; }
      // ticket : la synthèse en 8 chevaux jouée en combiné (56 lignes à 2 € = 112 €), rapport Pick 5 pour 1 € × 2
      if (sel.length >= 8) {
        B.mise8 += 112; B.miseB += 80;
        if (o.dans[8] === 5) {
          // rapports lus à nouveau si le jour a été gardé sans le détail (ordre / désordre / super désordre)
          const R = P.p5 || (P.raps || []).map((x) => { const l = String(x.lib || '').toLowerCase().replace(/^\s*(super\s*)?pick\s*5\s*/, '');
            return { type: /tirelire|np/.test(l) || String(x.comb).includes('NP') ? 'x' : /super/.test(l) ? 'super désordre' : /ordre/.test(l) && !/d[ée]sordre/.test(l) ? 'ordre' : 'désordre', euros: x.euros, comb: String(x.comb).split(/[^0-9]+/).filter(Boolean).map(Number) }; }).filter((x) => x.type !== 'x');
          const r8 = R.find((x) => x.type !== 'désordre' && (x.comb || []).join('-') === sel.slice(0, 8).filter((h) => P.arr.includes(h)).join('-')) || R.find((x) => x.type === 'désordre');
          if (r8) { o.gain8 = Math.round(r8.euros * 2 * 100) / 100; o.type8 = r8.type; o.rap8 = r8.euros; B.gain8 += o.gain8; } else { o.attente = true; B.attente++; }
          // ticket « 2 des 3 premiers en base » : les lignes des 8 qui portent au moins 2 des 3 premiers (40 lignes = 80 €)
          if (sel.slice(0, 3).filter((h) => P.arr.includes(h)).length >= 2) { o.gainB = r8 ? o.gain8 : 0; B.gainB += o.gainB; } else o.gainB = 0;
                  }
        else { o.gain8 = 0; o.gainB = 0; }
      }
    }
    jours.push(o);
  }
  return json({ jours, bilan: B, reste });
}
