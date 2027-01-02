import { json, initDb, currentUser, peutPublier, peutHippo, lireContenu, ecrireContenu, noDb } from '../../_auth.js';
import { enrichirCpc } from '../../_cpc.js';
import { figerMarqueurs } from '../../_banc_marqueurs.js';
import { enrichirQuinte } from '../../_quinte.js';
import { figerChevalJour } from '../../_cheval_jour.js';

// Journée préparée à l'avance : voir ce qui attend (GET) et basculer quand Bruno le décide (POST)
const LISTE = ['quinte', 'cpc', 'tickets', 'tickets_brouillon', 'coeurs', 'fanny', 'hippo_quinte', 'hippo_pick5', 'hippo_etquinte', 'hippo_etquinte-en', 'hippo_etr1', 'hippo_etout', 'hippo_ettrot'];
const NOMS = { quinte: 'Quinté+', cpc: 'Course par course', tickets: 'Tickets', coeurs: 'Coups de cœur', fanny: 'Repérés de Fanny', hippo_quinte: 'Hippodrome Quinté+', hippo_pick5: 'Hippodrome Super Pick 5', hippo_etquinte: 'Études Quinté+', 'hippo_etquinte-en': 'Études Quinté+ (anglais)', hippo_etr1: 'Études Réunion 1', hippo_etout: 'Études outsiders', hippo_ettrot: 'Études trotteurs' };
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : null);

async function droit(env, request) {
  if (!env.DB) return false;
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  return peutPublier(u) ? u : (peutHippo(u) ? u : false);
}
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const uGet = await droit(env, request);
  if (!uGet) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const out = [];
  for (const k of (peutPublier(uGet) ? LISTE : ['hippo_quinte', 'hippo_pick5', 'hippo_etquinte', 'hippo_etquinte-en'])) {
    if (k === 'tickets_brouillon') continue;
    const d = await lireContenu(env.DB, k + '_attente');
    if (!d) continue;
    let detail = d.date || '';
    if (k === 'cpc' && d.reunions) detail += ' (' + d.reunions.map((r) => r.hippodrome).join(', ') + ')';
    if (k === 'tickets' && d.tickets) detail += ' · ' + d.tickets.length + ' ticket' + (d.tickets.length > 1 ? 's' : '');
    if ((k === 'coeurs' || k === 'fanny') && d.lignes) detail += ' · ' + d.lignes.length + ' course' + (d.lignes.length > 1 ? 's' : '');
    if (k.startsWith('hippo_')) detail = (d.titre || '') + ' · ' + (d.type === 'journal' ? (d.chevaux || []).filter((x) => x.texte).length + ' cheval(aux) commenté(s)' : (d.n || 0) + ' image' + (d.n > 1 ? 's' : ''));
    out.push({ cle: k, nom: NOMS[k], detail: detail.trim() });
  }
  // compatibilité avec l'écran existant
  const q = out.find((x) => x.cle === 'quinte'), c = out.find((x) => x.cle === 'cpc');
  return json({ elements: out, quinte: q ? q.detail : null, cpc: c ? c.detail : null, cpcReunions: [] });
}
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const uBasc = await droit(env, request);
  if (!uBasc) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const db = env.DB, fait = [];
  // { cle } : ne publier que cette rubrique (ce qu'on avait mis en attente), le reste ne bouge pas
  let b = {}; try { b = await request.json(); } catch (e) { b = {}; }
  const seule = b && LISTE.includes(b.cle) ? (b.cle === 'tickets' ? ['tickets', 'tickets_brouillon'] : [b.cle]) : null;
  if (!peutPublier(uBasc) && !(seule && seule.length === 1 && ['hippo_quinte', 'hippo_pick5', 'hippo_etquinte', 'hippo_etquinte-en'].includes(seule[0]))) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const qa = await lireContenu(db, 'quinte_attente');
  for (const k of (seule || LISTE)) {
    const d = await lireContenu(db, k + '_attente');
    if (!d) continue;
    // 28/12/2026 : une journée course par course en attente déjà passée ne
    // bascule jamais par-dessus la journée en cours ; elle est retirée de
    // l'attente, l'archive datée reste.
    if (k === 'cpc') {
      const isoAtt = isoDe(d.date);
      const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
      if (isoAtt && isoAtt < auj) {
        await ecrireContenu(db, 'cpc-' + isoAtt, d);
        await db.prepare('DELETE FROM contenu WHERE cle = ?').bind(k + '_attente').run();
        continue;
      }
    }
    if (k.startsWith('hippo_')) {
      // les images préparées remplacent celles du jour
      const g = k.slice(6);
      for (let i = 0; i < (d.n || 0); i++) {
        const img = await lireContenu(db, `hippo-img-att-${g}-${i}`);
        if (img) await ecrireContenu(db, `hippo-img-${g}-${i}`, img);
      }
      await db.prepare("DELETE FROM contenu WHERE cle LIKE ?").bind(`hippo-img-att-${g}-%`).run();
    }
    if (/^hippo_et/.test(k) && !d.date && qa && qa.date) d.date = qa.date;
    // Course par course : cotes et partants rafraîchis à la bascule, toujours avant le départ
    if (k === 'quinte') { try { await enrichirQuinte(db, d); } catch (e) { /* on bascule tel quel */ } }
    if (k === 'cpc') { try { await enrichirCpc(db, d); } catch (e) { /* on bascule tel quel */ } try { await figerMarqueurs(db, d); } catch (e) { /* le banc les figera à son ouverture */ } }
    await ecrireContenu(db, k, d);
    const iso = isoDe(d.date);
    // Cheval du jour N-TURF : figé à la bascule (ou remplacé par le choix manuel de Bruno)
    if (iso && ['quinte', 'cpc', 'tickets'].includes(k)) { try { await figerChevalJour(db, iso); } catch (e) { /* la page Ticket le figera avant le départ */ } }
    if (iso && ['quinte', 'cpc', 'tickets', 'coeurs', 'fanny'].includes(k)) await ecrireContenu(db, k + '-' + iso, d);
    await db.prepare('DELETE FROM contenu WHERE cle = ?').bind(k + '_attente').run();
    fait.push(k);
  }
  if (!fait.length) return json({ erreur: seule ? 'Rien en attente ici : choisis tes pages puis « Publier ».' : 'Aucune journée en attente.' }, 400);
  return json({ ok: true, fait });
}
