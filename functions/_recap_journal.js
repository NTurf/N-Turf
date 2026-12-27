// RÉCAPITULATIF QUOTIDIEN DU JOURNAL (27/12/2026, Bruno) : une note automatique chaque jour
// dans le Journal N-TURF — résultats de la veille, courses du jour, Quinté+, ticket test et
// cheval du jour. Aucune méthode, aucune source, aucune promesse : seulement ce qui est déjà
// public sur le site (arrivées officielles, 3 premiers de la synthèse, sélection du ticket).
// Créée à la première visite du jour (Journal ou accueil), rafraîchie au plus toutes les
// 30 minutes pendant la journée (le Quinté ou le cheval du jour publiés après coup y entrent),
// un seul billet par jour (colonne recap_jour), jamais de doublon.
import { lireContenu } from './_auth.js';
import { prepJournal, indexerEnAttente } from './_journal.js';
import { jourParis } from './_acces.js';
import { prog, programme } from './_jeu.js';
import { detailCourse } from './_pmu.js';
import { ticketTest } from './_ticket_test.js';
import { chevalJourAuto } from './_cheval_jour.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (x) => (Math.round((Number(x) || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' €';
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const dateLongue = (iso) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
  .format(new Date(iso + 'T12:00:00Z'));
const heure = (ms) => ms ? new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(ms)).replace(':', 'h') : '';
const arriveeDe = (c) => Array.isArray(c.ordreArrivee) ? c.ordreArrivee.flatMap((x) => (Array.isArray(x) ? x : [x])) : [];

// La course Quinté+ d'un programme brut, ou null
function quinteBrut(p) {
  for (const re of (p && p.programme && p.programme.reunions) || [])
    for (const c of re.courses || [])
      if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) return { re, c };
  return null;
}
const hippoDe = (re) => (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelleLong)) || ('R' + re.numOfficiel);

// Numéros + noms d'une arrivée ou d'une sélection, d'après les partants officiels
async function nomsCourse(db, iso, cible, numeros) {
  const noms = {};
  try {
    const det = await detailCourse(db, pmuDate(iso), cible.re.numOfficiel, cible.c);
    for (const x of det.partants || []) noms[x.n] = x.nom;
  } catch (e) { /* noms indisponibles : les numéros suffisent */ }
  return numeros.map((n) => noms[n] ? `<b>${n}</b> ${esc(noms[n])}` : `<b>${n}</b>`).join(' · ');
}

const statutTicket = (a, nom) => !a || a.statut === 'attente' ? `${nom} : en attente du départ`
  : a.statut === 'abandon' ? `${nom} : course abandonnée, non comptée`
  : a.statut === 'rembourse' ? `${nom} : remboursé (${eur(a.gain != null ? a.gain : a.cout)})`
  : a.gain > 0 ? `${nom} : <b>${eur(a.gain)}</b> perçus pour ${eur(a.cout)}`
  : `${nom} : perdu (${eur(a.cout)})`;

async function texteRecap(db, auj, hier) {
  const [pHier, pAuj, tt, cdj, qAuj] = await Promise.all([
    prog(db, hier).catch(() => null), prog(db, auj).catch(() => null),
    ticketTest(db, auj).catch(() => null), chevalJourAuto(db, auj).catch(() => null),
    lireContenu(db, 'quinte-' + auj).catch(() => null),
  ]);
  const L = [];
  L.push(`<p>Bonjour à toutes et à tous. Voici le récapitulatif N-TURF : ce qui s'est passé hier, et ce qui vous attend aujourd'hui. Bilans en toute transparence, comme toujours.</p>`);

  // ── Hier ──
  L.push(`<h3>Hier, ${esc(dateLongue(hier))}</h3>`);
  const reusHier = programme(pHier).filter((r) => r.pays === 'FRA');
  const courues = reusHier.reduce((s, r) => s + r.courses.filter((c) => c.etat === 'couru').length, 0);
  if (reusHier.length) L.push(`<p>${reusHier.length} réunion${reusHier.length > 1 ? 's' : ''} en France (${reusHier.map((r) => esc(r.hippo)).join(', ')}), ${courues} course${courues > 1 ? 's' : ''} courue${courues > 1 ? 's' : ''}.</p>`);
  const qHier = quinteBrut(pHier);
  const arrHier = qHier ? arriveeDe(qHier.c).slice(0, 5) : [];
  if (qHier && arrHier.length >= 3)
    L.push(`<p><b>Quinté+</b> à ${esc(hippoDe(qHier.re))}${qHier.c.libelle ? ' (' + esc(qHier.c.libelle) + ')' : ''} : arrivée ${await nomsCourse(db, hier, qHier, arrHier)}.</p>`);
  else if (qHier) L.push(`<p><b>Quinté+</b> à ${esc(hippoDe(qHier.re))} : arrivée pas encore connue au moment de cette note.</p>`);
  const tHier = tt && (tt.historique || []).find((t) => t.date === hier);
  if (tHier) L.push(`<p><b>Ticket test</b> d'hier (${esc(tHier.hippodrome)} ${esc(tHier.course)}) : ${statutTicket(tHier.multi, 'Multi en 4')} ; ${statutTicket(tHier.tierce, 'Tiercé')} ; ${statutTicket(tHier.deuxSurQuatre, '2 sur 4')}.</p>`);
  const cHier = cdj && (cdj.historique || []).find((x) => x.date === hier);
  if (cHier) L.push(`<p><b>Cheval du jour</b> d'hier : le <b>${cHier.n}</b> ${esc(cHier.nom)} (${esc(cHier.hippodrome)}), ${cHier.statut === 'attente' ? 'résultat en attente' : cHier.statut === 'rembourse' ? 'remboursé' : cHier.rang === 1 ? 'gagnant' : cHier.rang >= 2 && cHier.rang <= 3 ? cHier.rang + 'e, placé' : 'hors des trois premiers'}${cHier.gain != null && cHier.statut !== 'attente' ? ` — ${eur(cHier.gain)} pour ${eur(cHier.cout)}` : ''}.</p>`);
  if (tt && tt.bilan) L.push(`<p>Ticket test, bilan à ce jour : ${tt.bilan.joues} course${tt.bilan.joues > 1 ? 's' : ''} sur ${tt.objectif}, Multi ${eur(tt.bilan.net)} net, Tiercé ${eur(tt.bilanTierce.net)} net, 2 sur 4 ${eur(tt.bilanDQ.net)} net. Étude à titre d'exemple, aucun argent réel, aucune promesse de gain.</p>`);

  // ── Aujourd'hui ──
  L.push(`<h3>Aujourd'hui, ${esc(dateLongue(auj))}</h3>`);
  const reusAuj = programme(pAuj).filter((r) => r.pays === 'FRA');
  if (reusAuj.length) {
    L.push('<ul>' + reusAuj.map((r) => {
      const discs = [...new Set(r.courses.map((c) => c.discipline).filter(Boolean))].join(', ');
      return `<li><b>${esc(r.hippo)}</b> : ${r.courses.length} courses${r.debut && isFinite(r.debut) ? ', première à ' + heure(r.debut) : ''}${discs ? ' (' + esc(discs.toLowerCase()) + ')' : ''}</li>`;
    }).join('') + '</ul>');
  } else L.push(`<p>Programme du jour pas encore connu au moment de cette note, il se complète dans la matinée.</p>`);
  const qCible = quinteBrut(pAuj);
  if (qCible) {
    const top3 = ((qAuj && qAuj.synthese) || []).slice(0, 3).map(Number).filter((n) => n > 0);
    L.push(`<p><b>Quinté+</b> du jour : ${esc(hippoDe(qCible.re))} R${qCible.re.numOfficiel}C${qCible.c.numOrdre}${qCible.c.heureDepart ? ', départ ' + heure(qCible.c.heureDepart) : ''}${qCible.c.libelle ? ' — ' + esc(qCible.c.libelle) : ''}.${top3.length ? ` Les 3 premiers de notre synthèse : ${await nomsCourse(db, auj, qCible, top3)}.` : ' Notre synthèse arrive dans la matinée.'} <a href="/pronostics.html#quinte">Voir le Quinté+</a></p>`);
  }
  const tAuj = tt && tt.ticket;
  if (tAuj && tAuj.chevaux && tAuj.chevaux.length)
    L.push(`<p><b>Ticket test</b> du jour, sa sélection de 6 chevaux : ${tAuj.chevaux.map((n) => `<b>${n}</b>${tAuj.noms && tAuj.noms[n] ? ' ' + esc(tAuj.noms[n]) : ''}`).join(' · ')}. <a href="/ticket-du-jour.html">Voir le ticket de Bruno</a></p>`);
  else L.push(`<p><b>Ticket test</b> du jour : sélection à venir, dès la publication du Quinté+. <a href="/ticket-du-jour.html">Voir le ticket de Bruno</a></p>`);
  const cAuj = cdj && cdj.jour;
  if (cAuj) L.push(`<p>⭐ <b>Cheval du jour N-TURF</b> : le <b>${cAuj.n}</b> ${esc(cAuj.nom)}, ${esc(cAuj.hippodrome)}${cAuj.heure ? ', départ ' + heure(cAuj.heure) : ''}.</p>`);
  else L.push(`<p>⭐ <b>Cheval du jour N-TURF</b> : à venir dans la matinée.</p>`);
  L.push(`<p>Bonne journée de courses à toutes et à tous, et jouez responsable.</p>`);
  return L.join('\n');
}

// Crée ou rafraîchit la note du jour. Silencieux en cas d'échec : le Journal s'affiche quand même.
export async function assurerRecapJournal(db) {
  try {
    await prepJournal(db);
    const auj = jourParis(), hier = jourParis(-1);
    const deja = await db.prepare("SELECT id, texte, modifie FROM billets WHERE recap_jour = ?").bind(auj).first();
    if (deja && deja.modifie && Date.now() - Date.parse(deja.modifie.replace(' ', 'T') + 'Z') < 30 * 60000) return deja.id;
    const admin = await db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").first();
    if (!admin) return null;
    const titre = `Récapitulatif du ${dateLongue(auj)}`;
    const texte = await texteRecap(db, auj, hier);
    if (deja) {
      if (deja.texte !== texte)
        await db.prepare("UPDATE billets SET titre = ?, texte = ?, modifie = datetime('now') WHERE id = ?").bind(titre, texte, deja.id).run();
      else
        await db.prepare("UPDATE billets SET modifie = datetime('now') WHERE id = ?").bind(deja.id).run();
      try { await indexerEnAttente(db, 3); } catch (e) {}
      return deja.id;
    }
    const r = await db.prepare(`INSERT OR IGNORE INTO billets (titre, texte, auteur_id, statut, type, recap_jour, publie_le, modifie)
      VALUES (?, ?, ?, 'publie', 'recap', ?, datetime('now'), datetime('now'))`).bind(titre, texte, admin.id, auj).run();
    try { await indexerEnAttente(db, 3); } catch (e) {}
    return (r.meta && r.meta.last_row_id) || null;
  } catch (e) { return null; }
}
