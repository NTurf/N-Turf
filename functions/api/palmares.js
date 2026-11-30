import { json, initDb, lireContenu, noDb } from '../_auth.js';
import { BASE, cache, get, preparer, detailCourse } from '../_pmu.js';
import { touchesClassements, touchesTicket, rapportsQuinte } from '../_touches_quinte.js';
import { fabriquerTickets } from '../_tickets_tableau.js';
import NTT from '../_ntt.js';

// PALMARÈS N-TURF (public) : les meilleurs résultats du site depuis sa création, calculés tout seuls dans la base.
//  - Quinté+ de chaque jour : Classement pondéré, Synthèse, Pronos Perso, Étude tickets (rapport pour 1 €)
//    et les tickets publiés (Ticket du jour de Bruno, d'Hippodrome…) : gain réel pour la mise du ticket.
//  - Course par course (archive) : 1er de la synthèse gagnant (simple gagnant), 2 premiers de la synthèse = couplé gagnant,
//    3 premiers = trio, 4 premiers de l'arrivée dans nos 8 = Multi en 4.
// Un jour déjà complet (arrivée + rapports) est gardé 30 jours en mémoire : on ne recalcule que les jours nouveaux.
const r2 = (v) => Math.round(v * 100) / 100;
const fr = (iso) => iso.split('-').reverse().join('/');
const num = (v) => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) && x > 0 ? x : 0; };

async function jourQuinte(db, dq) {
  return cache(db, 'palm2-' + dq, 600, async () => {
    const Q = await lireContenu(db, 'quinte-' + dq);
    const T = await lireContenu(db, 'tickets-' + dq);
    let arr = (Q && Q.arrivee) || [];
    const { raps, np, arrPmu, nbp } = await (async () => {
      const x = await rapportsQuinte(db, dq, Q, { cache, get, BASE, detailCourse });
      return { raps: x.raps, np: x.np, arrPmu: x.arrivee || [], nbp: x.partants || 0 };
    })();
    if (arr.length < 3 && arrPmu.length) arr = arrPmu;
    const out = { jour: dq, arrivee: arr.slice(0, 5), items: [], complet: false };
    if (arr.length < 3) return out;
    for (const t of touchesClassements(Q || {}, arr, raps)) for (const x of t.touches) out.items.push({ jeu: x.jeu, ordre: x.ordre, qui: t.titre, pour1: x.euros });
    if (Q && Q.lignes && Array.isArray(Q.lignes.A) && Q.lignes.A.length) {
      for (const tk of fabriquerTickets(Q, np)) for (const x of touchesTicket(tk.chevaux, arr, raps)) {
        if (x.multi) out.items.push({ jeu: 'Multi', qui: 'Étude tickets T' + tk.t, detail: x.jeu, pour1: x.euros });
        else out.items.push({ jeu: x.jeu, ordre: x.ordre, qui: 'Étude tickets T' + tk.t, pour1: x.euros });
      }
    }
    const partants = (Q && Q.partants) || nbp || 0;
    for (const t of (T && T.tickets) || []) {
      let g = 0;
      if (t.gainManuel !== undefined && t.gainManuel !== null && t.gainManuel !== '') g = num(t.gainManuel);
      else { const r = NTT.gains(t, arr, raps, partants, np); g = r ? r.gagne : 0; }
      if (g > 0) out.items.push({ jeu: t.pari, qui: 'Ticket ' + (t.auteur ? 'de ' + t.auteur : 'du jour'), gain: r2(g), mise: r2(NTT.cout(t, partants)) });
    }
    out.complet = arr.length >= 5 && raps.length > 0;
    return out;
  }).then(async (o) => {
    // jour complet : gardé 30 jours
    if (o && o.complet) await db.prepare('UPDATE pmu_cache SET expire = ? WHERE cle = ?').bind(Date.now() + 30 * 86400000, 'palm2-' + dq).run();
    return o;
  });
}

export async function onRequestGet({ env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await preparer(db);
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const r = await db.prepare("SELECT cle FROM contenu WHERE cle LIKE 'quinte-____-__-__' ORDER BY cle").all();
  const jours = (r.results || []).map((x) => x.cle.slice(7)).filter((d) => d <= auj);
  const Q = [];
  let calcules = 0;
  for (const dq of jours) {
    // au plus 4 jours nouveaux par appel (limite d'appels du site gratuit) : les suivants viennent à l'appel d'après
    const deja = await db.prepare('SELECT expire FROM pmu_cache WHERE cle = ?').bind('palm2-' + dq).first();
    if (!(deja && deja.expire > Date.now())) { if (calcules >= 4) continue; calcules++; }
    try { Q.push(await jourQuinte(db, dq)); } catch (e) {}
  }
  const cat = {};
  const ajout = (k, x) => { (cat[k] = cat[k] || []).push(x); };
  for (const j of Q) for (const x of j.items) {
    const val = x.gain || x.pour1 || 0;
    if (!val) continue;
    const k = /Quinté/.test(x.jeu) ? 'Quinté+' : /Quarté/.test(x.jeu) ? 'Quarté+' : /Tierc/.test(x.jeu) ? 'Tiercé' : /Multi/.test(x.jeu) ? 'Multi' : /Coupl/.test(x.jeu) ? 'Couplé gagnant' : /Simple|Gagnant/.test(x.jeu) ? 'Simple gagnant' : 'Autres';
    ajout(k, { date: fr(j.jour), course: 'Quinté+', arrivee: j.arrivee, ...x, val });
  }
  // Course par course (archive du fichier)
  const arch = await lireContenu(db, 'cpc_archive');
  for (const c of (arch && arch.courses) || []) {
    const s = (c.s || []).map(Number), a = (c.a || []).map(Number);
    if (a.length < 2 || !s.length) continue;
    const base = { date: c.d, course: [c.h, c.c].filter(Boolean).join(' '), arrivee: a.slice(0, 4), qui: 'Synthèse course par course' };
    if (s[0] === a[0] && num(c.g)) ajout('Simple gagnant', { ...base, jeu: 'Simple gagnant', detail: 'le ' + a[0] + ', 1er de notre synthèse', pour1: num(c.g), val: num(c.g) });
    if (s.length >= 2 && a.length >= 2 && s.slice(0, 2).includes(a[0]) && s.slice(0, 2).includes(a[1]) && num(c.cg)) ajout('Couplé gagnant', { ...base, jeu: 'Couplé gagnant', detail: a[0] + '-' + a[1] + ', nos 2 premiers', pour1: num(c.cg), val: num(c.cg) });
    if (a.length >= 3 && a.slice(0, 3).every((n) => s.slice(0, 3).includes(n)) && num(c.t)) ajout('Trio', { ...base, jeu: 'Trio', detail: a.slice(0, 3).join('-') + ', nos 3 premiers', pour1: num(c.t), val: num(c.t) });
    if (a.length >= 4 && a.slice(0, 4).every((n) => s.includes(n)) && num(c.m4)) ajout('Multi', { ...base, jeu: 'Multi en 4', detail: 'les 4 premiers dans nos 8', pour1: num(c.m4), val: num(c.m4) });
  }
  const ORDRE = ['Quinté+', 'Quarté+', 'Tiercé', 'Couplé gagnant', 'Simple gagnant', 'Trio', 'Multi', 'Autres'];
  const categories = ORDRE.filter((k) => cat[k] && cat[k].length).map((k) => {
    const L = cat[k].sort((a, b) => b.val - a.val);
    // un même résultat donné par plusieurs classements le même jour : une seule ligne, avec tous les noms
    const vus = new Map(), top = [];
    for (const x of L) {
      const cle = x.date + '|' + x.course + '|' + x.jeu + '|' + (x.ordre ? 1 : 0) + '|' + x.val + '|' + (x.gain ? 'ticket' + x.qui : 'pour1');
      if (vus.has(cle)) { const y = vus.get(cle); if (!y.qui.includes(x.qui)) y.qui += ', ' + x.qui; continue; }
      const y = { ...x }; vus.set(cle, y); top.push(y);
    }
    const nbOrdre = L.filter((x) => x.ordre).length;
    return { titre: k, nb: top.length, nbOrdre, top: top.slice(0, 6) };
  });
  return json({ maj: new Date().toISOString(), jours: jours.length, enCours: jours.length - Q.length, categories });
}
