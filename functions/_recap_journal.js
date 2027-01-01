// RÉCAPITULATIF QUOTIDIEN DU JOURNAL (27/12/2026, Bruno) : une note automatique chaque jour
// dans le Journal N-TURF — résultats de la veille, courses du jour, Quinté+, ticket test et
// cheval du Quinté et vrai cheval du jour. Aucune méthode, aucune source, aucune promesse : seulement ce qui est déjà
// public sur le site (arrivées officielles, 3 premiers de la synthèse, sélection du ticket).
// Créée à la première visite du jour (Journal ou accueil), rafraîchie au plus toutes les
// 30 minutes pendant la journée (le Quinté ou les chevaux publiés après coup y entrent),
// un seul billet par jour (colonne recap_jour), jamais de doublon.
import { lireContenu } from './_auth.js';
import { prepJournal, indexerEnAttente, lienBillet, extrait } from './_journal.js';
import { jourParis } from './_acces.js';
import { prog, programme } from './_jeu.js';
import { detailCourse, memeHippo } from './_pmu.js';
import { ticketTest } from './_ticket_test.js';
import { chevalJourAuto } from './_cheval_jour.js';
import { initConcours, calculerSiPret, classementJour, classement, bornesMois, bornesAnnee } from './_concours.js';
import { resultatsFanny } from './_fanny.js';
import { enregistrerNotesCourse } from './_notes_course.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (x) => (Math.round((Number(x) || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' €';
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const dateLongue = (iso) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
  .format(new Date(iso + 'T12:00:00Z'));
const heure = (ms) => ms ? new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(ms)).replace(':', 'h') : '';
const coteFr = (x) => x > 0 ? String(Math.round(x * 10) / 10).replace('.', ',') : '';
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

const q = async (db, sql, ...b) => { try { return (await db.prepare(sql).bind(...b).all()).results || []; } catch(e){ return []; } };
const q1 = async (db, sql, ...b) => { try { return await db.prepare(sql).bind(...b).first(); } catch(e){ return null; } };
const nb = (x) => Number(x||0).toLocaleString('fr-FR');
const lienPro = (id,nom) => id&&nom ? `<a href="/pro.html?id=${encodeURIComponent(id)}">${esc(nom)}</a>` : esc(nom||'');
const lienCheval = (nom,disc) => nom ? `<a href="/cheval.html?nom=${encodeURIComponent(nom)}&pays=FR${disc?'&d='+(disc==='Trot'?'Trot':'Galop'):''}">${esc(nom)}</a>` : '';
const statutTicket = (a, nom) => !a || a.statut === 'attente' ? `${nom} : en attente du départ`
  : a.statut === 'abandon' ? `${nom} : course abandonnée, non comptée`
  : a.statut === 'rembourse' ? `${nom} : remboursé (${eur(a.gain != null ? a.gain : a.cout)})`
  : a.gain > 0 ? `${nom} : <b>${eur(a.gain)}</b> perçus pour ${eur(a.cout)}`
  : `${nom} : perdu (${eur(a.cout)})`;

const uneJournal = (classe, rubrique, titre, chapo, photo, legende) => `<section class="gazette-une ${classe}"><div><div class="gazette-kicker">${rubrique}</div><h2>${titre}</h2><p class="gazette-chapo">${chapo}</p></div><figure class="gazette-photo"><img src="${photo}" alt=""><figcaption>${legende}</figcaption></figure></section>`;
const sommaireJournal = (a,b,c) => `<nav class="gazette-sommaire" aria-label="Sommaire"><a href="#gaz-hier"><b>Hier</b>${a}</a><a href="#gaz-aujourdhui"><b>Aujourd’hui</b>${b}</a><a href="#gaz-encadre"><b>À retenir</b>${c}</a></nav>`;
const rubriqueJournal = (id, classe, titre, corps) => `<section class="gazette-rubrique ${classe}" id="${id}"><h3>${titre}</h3>${corps}</section>`;

// Favori du matin par réunion (27/12/2026, Bruno) : dans la plus belle course à venir
// de chaque réunion française (le Quinté+ s'il y en a un), le cheval à la plus petite
// cote de référence du matin, avec la question accroche. Aucune promesse.
async function favorisMatin(db, auj, pAuj) {
  const reus = ((pAuj && pAuj.programme && pAuj.programme.reunions) || [])
    .filter((r) => r.pays && r.pays.code === 'FRA').slice(0, 4);
  const lignes = await Promise.all(reus.map(async (re) => {
    const aVenir = (re.courses || []).filter((c) => !arriveeDe(c).length && (!c.heureDepart || c.heureDepart > Date.now()));
    if (!aVenir.length) return '';
    const cible = aVenir.find((c) => (c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS'))
      || [...aVenir].sort((a, b) => (b.montantPrix || 0) - (a.montantPrix || 0))[0];
    try {
      const det = await detailCourse(db, pmuDate(auj), re.numOfficiel, cible);
      const fav = (det.partants || []).filter((x) => !x.np && x.coteRef > 0)
        .sort((a, b) => a.coteRef - b.coteRef)[0];
      if (!fav) return '';
      const cote = String(fav.coteRef).replace('.', ',');
      const prix = cible.libelle ? esc(cible.libelle) : 'la C' + cible.numOrdre;
      return `<li><b>R${re.numOfficiel} ${esc(hippoDe(re))}</b> — dans ${cible.libelle ? 'le ' : ''}${prix} (C${cible.numOrdre}${cible.heureDepart ? ', départ ' + heure(cible.heureDepart) : ''}), le favori du matin est le <b>${fav.n}</b> ${lienCheval(fav.nom, /ATTELE|MONTE|trot/i.test(det.discipline||'') ? 'Trot' : 'Galop')}, cote ${cote}. <b>Remportera-t-il ${cible.libelle ? 'le ' + prix : 'cette course'} ?</b> Réponse à l'arrivée, rien n'est joué d'avance.</li>`;
    } catch (e) { return ''; }
  }));
  const ok = lignes.filter(Boolean);
  return ok.length ? `<aside class="gazette-encadre"><h4>⭐ Les favoris du matin</h4><p><b>Réunion par réunion, qui tiendra son rang ?</b></p><ul>${ok.join('')}</ul></aside><!-- favoris-v2 -->` : '';
}

// Hommes de la journée d'hier (27/12/2026, Bruno) : pas citer tout le monde,
// seulement les meilleurs résultats, la personne en avant avec ses chiffres en
// gros et le détail de ses courses dans les 3 (prix, hippodrome, R/C, liens).
async function vedettesHier(db, hier) {
  const roles = [
    { col: 'entr', autre: 'monte', titre: '⭐ L’homme de la journée — entraîneur', autreNom: 'driver/jockey' },
    { col: 'monte', autre: 'entr', titre: '⭐ L’homme de la journée — driver / jockey', autreNom: 'entraîneur' },
  ];
  const blocs = [];
  let vedette = null;
  for (const r of roles) {
    const top = await q(db, `SELECT p.id,p.nom,COUNT(*) partants,SUM(CASE WHEN x.place=1 THEN 1 ELSE 0 END) victoires,SUM(CASE WHEN x.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) places FROM an_partants x JOIN an_pros p ON p.id=x.${r.col} WHERE x.jour=? AND x.place IS NOT NULL AND p.masque=0 GROUP BY p.id HAVING places>0 ORDER BY victoires DESC,places DESC,partants ASC,p.nom LIMIT 3`, hier);
    if (!top.length) continue;
    const detail = async (id, queVictoires) => q(db, `SELECT x.cheval,x.disc,x.hippo,x.prix,x.reunion,x.course,x.place,a.nom autre_nom,x.${r.autre} autre_id FROM an_partants x LEFT JOIN an_pros a ON a.id=x.${r.autre} WHERE x.jour=? AND x.${r.col}=? AND x.place BETWEEN 1 AND ${queVictoires ? 1 : 3} ORDER BY x.place,x.reunion,x.course`, hier, id);
    const ligne = (x) => `<li><b>${x.place === 1 ? '1er' : x.place + 'e'}</b> ${lienCheval(x.cheval, x.disc)} — R${x.reunion}C${x.course} ${esc(x.hippo)}${x.prix ? ', ' + esc(x.prix) : ''}${x.autre_nom ? ' · ' + r.autreNom + ' ' + lienPro(x.autre_id, x.autre_nom) : ''}</li>`;
    const v = top[0];
    if (!vedette) vedette = v;
    const ses = await detail(v.id, false);
    const aussi = [];
    for (const x of top.slice(1)) {
      const gains = await detail(x.id, true);
      aussi.push(`${lienPro(x.id, x.nom)} (${x.victoires} victoire${x.victoires > 1 ? 's' : ''}, ${x.places} dans les 3, ${x.partants} partant${x.partants > 1 ? 's' : ''})${gains.length ? ' — ' + gains.map((g) => lienCheval(g.cheval, g.disc) + ' à ' + esc(g.hippo) + (g.prix ? ' (' + esc(g.prix) + ')' : '')).join(', ') : ''}`);
    }
    blocs.push(`<aside class="gazette-encadre pro"><h4>${r.titre}</h4>`
      + `<p><b>${lienPro(v.id, v.nom)}</b> a fait la journée d’hier.</p>`
      + `<div class="gazette-chiffres"><div><b>${v.victoires}</b><span>victoire${v.victoires > 1 ? 's' : ''}</span></div><div><b>${v.places}</b><span>dans les 3</span></div><div><b>${v.partants}</b><span>partant${v.partants > 1 ? 's' : ''}</span></div></div>`
      + (ses.length ? `<ul>${ses.map(ligne).join('')}</ul>` : '')
      + (aussi.length ? `<p><b>Aussi en vue :</b> ${aussi.join(' · ')}.</p>` : '')
      + `</aside>`);
  }
  return { html: blocs.join('\n'), vedette };
}

async function texteRecap(db, auj, hier) {
  const [pHier, pAuj, tt, cdj, qAuj] = await Promise.all([
    prog(db, hier).catch(() => null), prog(db, auj).catch(() => null),
    ticketTest(db, auj).catch(() => null), chevalJourAuto(db, auj).catch(() => null),
    lireContenu(db, 'quinte-' + auj).catch(() => null),
  ]);
  const H = [], A = [];

  // ── Hier ──

  const reusHier = programme(pHier).filter((r) => r.pays === 'FRA');
  const courues = reusHier.reduce((s, r) => s + r.courses.filter((c) => c.etat === 'couru').length, 0);
  if (reusHier.length) H.push(`<p>${reusHier.length} réunion${reusHier.length > 1 ? 's' : ''} en France (${reusHier.map((r) => esc(r.hippo)).join(', ')}), ${courues} course${courues > 1 ? 's' : ''} courue${courues > 1 ? 's' : ''}.</p>`);
  const qHier = quinteBrut(pHier);
  const arrHier = qHier ? arriveeDe(qHier.c).slice(0, 5) : [];
  if (qHier && arrHier.length >= 3)
    H.push(`<p><b>Quinté+</b> à ${esc(hippoDe(qHier.re))}${qHier.c.libelle ? ' (' + esc(qHier.c.libelle) + ')' : ''} : arrivée ${await nomsCourse(db, hier, qHier, arrHier)}.</p>`);
  else if (qHier) H.push(`<p><b>Quinté+</b> à ${esc(hippoDe(qHier.re))} : arrivée pas encore connue au moment de cette note.</p>`);
  if (auj === '2026-12-28') H.push(`<p><b>Lord du Bassin en route pour l'Amérique.</b> Vainqueur du Prix Ténor de Baune hier à Paris-Vincennes en 1'10"9, record de la course, déferré des quatre pieds pour la première fois, il est le <b>seul qualifié</b> pour le Prix d'Amérique. Derrière lui, Frank Gio, L'As Desbois et Liberté de Choisel complètent l'arrivée. <b>Mentor de Play</b>, battu, a pourtant fait une belle course : un cheval à retenir.</p>`);
  const vedettes = await vedettesHier(db, hier).catch(() => null);
  if (vedettes && vedettes.html) H.push(vedettes.html);
  const tHier = tt && (tt.historique || []).find((t) => t.date === hier);
  if (tHier) H.push(`<p><b>Ticket test</b> d'hier (${esc(tHier.hippodrome)} ${esc(tHier.course)}) : ${statutTicket(tHier.multi, 'Multi en 4')} ; ${statutTicket(tHier.tierce, 'Tiercé')} ; ${statutTicket(tHier.deuxSurQuatre, '2 sur 4')}.</p>`);
  const cHier = cdj && (cdj.historique || []).find((x) => x.date === hier);
  if (cHier) H.push(`<p><b>Cheval du Quinté</b> d'hier : le <b>${cHier.n}</b> ${esc(cHier.nom)} (${esc(cHier.hippodrome)}), ${cHier.statut === 'attente' ? 'résultat en attente' : cHier.statut === 'rembourse' ? 'remboursé' : cHier.rang === 1 ? 'gagnant' : cHier.rang >= 2 && cHier.rang <= 3 ? cHier.rang + 'e, placé' : 'hors des trois premiers'}${cHier.gain != null && cHier.statut !== 'attente' ? ` — ${eur(cHier.gain)} pour ${eur(cHier.cout)}` : ''}.</p>`);
  const vHier = cdj && cdj.vrai && (cdj.vrai.historique || []).find((x) => x.date === hier);
  if (vHier) H.push(`<p><b>Cheval du jour</b> d'hier : le <b>${vHier.n}</b> ${esc(vHier.nom)} (${esc(vHier.hippodrome)}${vHier.cote ? ', cote ' + coteFr(vHier.cote) + ' contre 1 au moment du choix' : ''}), ${vHier.statut === 'attente' ? 'résultat en attente' : vHier.statut === 'rembourse' ? 'remboursé' : vHier.rang === 1 ? 'gagnant' : vHier.rang >= 2 && vHier.rang <= 3 ? vHier.rang + 'e, placé' : 'hors des trois premiers'}${vHier.gain != null && vHier.statut !== 'attente' ? ` — ${eur(vHier.gain)} pour ${eur(vHier.cout)}` : ''}.</p>`);
  if (tt && tt.bilan) H.push(`<p>Ticket test, bilan à ce jour : ${tt.bilan.joues} course${tt.bilan.joues > 1 ? 's' : ''} sur ${tt.objectif}, Multi ${eur(tt.bilan.net)} net, Tiercé ${eur(tt.bilanTierce.net)} net, 2 sur 4 ${eur(tt.bilanDQ.net)} net. Étude à titre d'exemple, aucun argent réel, aucune promesse de gain.</p>`);

  // ── Aujourd'hui ──

  const reusAuj = programme(pAuj).filter((r) => r.pays === 'FRA');
  if (reusAuj.length) {
    A.push('<ul>' + reusAuj.map((r) => {
      const discs = [...new Set(r.courses.map((c) => c.discipline).filter(Boolean))].join(', ');
      return `<li><b>${esc(r.hippo)}</b> : ${r.courses.length} courses${r.debut && isFinite(r.debut) ? ', première à ' + heure(r.debut) : ''}${discs ? ' (' + esc(discs.toLowerCase()) + ')' : ''}</li>`;
    }).join('') + '</ul>');
  } else A.push(`<p>Programme du jour pas encore connu au moment de cette note, il se complète dans la matinée.</p>`);
  const favMatin = await favorisMatin(db, auj, pAuj).catch(() => '');
  A.push(favMatin || '<!-- favoris du matin : aucun pour le moment --><!-- favoris-v2 -->');
  const qCible = quinteBrut(pAuj);
  if (qCible) {
    const top3 = ((qAuj && qAuj.synthese) || []).slice(0, 3).map(Number).filter((n) => n > 0);
    A.push(`<p><b>Quinté+</b> du jour : ${esc(hippoDe(qCible.re))} R${qCible.re.numOfficiel}C${qCible.c.numOrdre}${qCible.c.heureDepart ? ', départ ' + heure(qCible.c.heureDepart) : ''}${qCible.c.libelle ? ' — ' + esc(qCible.c.libelle) : ''}.${top3.length ? ` Les 3 premiers de notre synthèse : ${await nomsCourse(db, auj, qCible, top3)}.` : ' Notre synthèse arrive dans la matinée.'} <a href="/pronostics.html#quinte">Voir le Quinté+</a></p>`);
  }
  const tAuj = tt && tt.ticket;
  if (tAuj && tAuj.chevaux && tAuj.chevaux.length)
    A.push(`<p><b>Ticket test</b> du jour, sa sélection de 6 chevaux : ${tAuj.chevaux.map((n) => `<b>${n}</b>${tAuj.noms && tAuj.noms[n] ? ' ' + esc(tAuj.noms[n]) : ''}`).join(' · ')}. <a href="/ticket-du-jour.html">Voir le ticket de Bruno</a></p>`);
  else A.push(`<p><b>Ticket test</b> du jour : sélection à venir, dès la publication du Quinté+. <a href="/ticket-du-jour.html">Voir le ticket de Bruno</a></p>`);
  const cAuj = cdj && cdj.jour;
  if (cAuj) A.push(`<p>⭐ <b>Cheval du Quinté N-TURF</b> : le <b>${cAuj.n}</b> ${esc(cAuj.nom)}, ${esc(cAuj.hippodrome)}${cAuj.heure ? ', départ ' + heure(cAuj.heure) : ''}.</p>`);
  else A.push(`<p>⭐ <b>Cheval du Quinté N-TURF</b> : à venir dans la matinée.</p>`);
  const vAuj = cdj && cdj.vrai && cdj.vrai.jour;
  if (vAuj) A.push(`<p>🌟 <b>Cheval du jour N-TURF</b> : le <b>${vAuj.n}</b> ${esc(vAuj.nom)}, ${esc(vAuj.hippodrome)} R${vAuj.r}C${vAuj.c}${vAuj.heure ? ', départ ' + heure(vAuj.heure) : ''}${vAuj.cote ? ', cote ' + coteFr(vAuj.cote) + ' contre 1 au moment du choix' : ''}. Un seul cheval du jour, dans n'importe quelle réunion.</p>`);
  else if (cdj && cdj.vrai && auj >= cdj.vrai.debut) A.push(`<p>🌟 <b>Cheval du jour N-TURF</b> : à venir dès la publication des courses du jour, un seul cheval dans n'importe quelle réunion.</p>`);
  const uneTitre = auj === '2026-12-28' ? 'Lord du Bassin en route pour l\'Amérique' : qCible ? `${esc(hippoDe(qCible.re))} tient la une` : 'Les courses du jour tiennent la une';
  const uneChapo = auj === '2026-12-28' ? 'Vainqueur du Prix Ténor de Baune en 1\'10"9, record de la course, Lord du Bassin est le seul qualifié pour le Prix d\'Amérique. Mentor de Play, battu, a fait une belle course. Et aujourd\'hui, place aux courses du jour.' : qCible ? `Le Quinté+${qCible.c.libelle ? ' — ' + esc(qCible.c.libelle) : ''}${qCible.c.heureDepart ? ', départ ' + heure(qCible.c.heureDepart) : ''}, les favoris du matin, le cheval du Quinté et le cheval du jour : tout ce qu’il faut savoir avant le départ.` : 'Résultats d’hier, favoris du matin, ticket et cheval du jour : tout ce qu’il faut savoir avant le départ.';
  return uneJournal('', '🏇 Le Journal des Courses', uneTitre, uneChapo, '/img/accueil-coucher.jpg', 'La journée commence à l’écurie, avant les partants et les arrivées.')
    + sommaireJournal('L’arrivée a parlé', 'Favoris et Quinté+', 'Ticket, cheval du Quinté et cheval du jour')
    + `<div class="gazette-cols two">${rubriqueJournal('gaz-hier','',`Hier, l’arrivée a parlé`, H.join('\n'))}${rubriqueJournal('gaz-aujourdhui','',`Aujourd’hui, place aux favoris`, A.join('\n'))}</div>`
    + await bilanNTurf(db, hier, tt, cdj, pHier);
}

// Bilan N-TURF en fin de journal (27/12/2026, Bruno) : d'abord la journée
// d'hier en entier — ticket, cheval du jour, synthèse, notes et repérés,
// podium du concours Quinté+ (les trois premiers membres, jamais les robots) —
// cheval du Quinté et vrai cheval du jour, puis le bilan depuis le début. Chiffres en gros, aucune promesse.
async function bilanNTurf(db, hier, tt, cdj, pHier) {
  const ligne = (nom, b) => b ? `<li><b>${nom}</b> : ${b.touches} trouvé${b.touches > 1 ? 's' : ''} sur ${b.regles} course${b.regles > 1 ? 's' : ''} réglée${b.regles > 1 ? 's' : ''}, misé ${eur(b.mise)}, perçu ${eur(b.percu)}, <b>net ${eur(b.net)}</b>${b.rendement != null ? ', rendement ' + String(b.rendement).replace('.', ',') + ' € par euro' : ''}</li>` : '';
  const b = tt && tt.bilan, c = cdj && cdj.bilan, v = cdj && cdj.vrai && cdj.vrai.bilan;
  const tHier = tt && (tt.historique || []).find((t) => t.date === hier);
  const cHier = cdj && (cdj.historique || []).find((x) => x.date === hier);
  const vHier = cdj && cdj.vrai && (cdj.vrai.historique || []).find((x) => x.date === hier);
  const approches = tHier ? [tHier.multi, tHier.tierce, tHier.deuxSurQuatre].filter(Boolean) : [];
  const reglees = approches.filter((a) => a.statut !== 'attente' && a.statut !== 'abandon');
  const netHier = reglees.length ? Math.round(reglees.reduce((s, a) => s + (a.gain || 0) - (a.cout || 0), 0) * 100) / 100 : null;

  const [cpc, fannyBrut, qHier] = await Promise.all([
    lireContenu(db, 'cpc-' + hier).catch(() => null),
    lireContenu(db, 'fanny-' + hier).catch(() => null),
    lireContenu(db, 'quinte-' + hier).catch(() => null),
  ]);

  // Podium du concours Quinté+ d'hier : calculé si les rapports sont tombés
  let podium = [], concoursStatut = null;
  try {
    await initConcours(db);
    const j = await calculerSiPret(db, hier).catch(() => null);
    concoursStatut = j && j.statut;
    if (concoursStatut === 'calcule') podium = (await classementJour(db, hier)).filter((x) => !x.robot).slice(0, 3);
  } catch (e) { /* podium indisponible : on le dit, rien d'inventé */ }
  // 01/01/2027 (Bruno) : clôture du mois et de l'année, Globe de Cristal en évidence.
  let globeHtml = '';
  try {
    const aujG = jourParis(0);
    if (hier.slice(0, 7) !== aujG.slice(0, 7)) {
      const [pm1, pm2] = bornesMois(hier), [pa1, pa2] = bornesAnnee(hier);
      const moisNom = new Date(hier + 'T12:00:00Z').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const gagnant = async (d1, d2, salle) => { const C = await classement(db, d1, d2, true, salle); const L = (C.liste || []).filter((x) => !x.robot); return L[0] || null; };
      const [gPro, gTm, aPro, aTm] = await Promise.all([gagnant(pm1, pm2, 'pro'), gagnant(pm1, pm2, 'tm'), gagnant(pa1, pa2, 'pro'), gagnant(pa1, pa2, 'tm')]);
      const carte = (titre, x, lien) => x ? `<div style="flex:1;min-width:220px;text-align:center;background:#fdf6e3;border:2px solid #d3b878;padding:14px 10px"><div style="font-size:40px;line-height:1">🔮</div><div style="font-weight:900;color:#0D1E3D">${titre}</div><div style="font-size:30px;font-weight:900;color:#0D1E3D;overflow-wrap:anywhere">${esc(x.pseudo)}</div><div>${x.joues} pronostic${x.joues > 1 ? 's' : ''} · mises ${nb(Math.round(x.mises))} fers · gains ${nb(Math.round(x.gains))} fers<br><b>net ${x.net >= 0 ? '+' : '−'}${nb(Math.abs(Math.round(x.net)))} fers</b>${x.rend != null ? ' · rendement ' + String(x.rend).replace('.', ',') + ' par fer misé' : ''}</div><p style="margin:8px 0 0"><a href="${lien}">Voir le classement complet en archive</a></p></div>` : '';
      globeHtml = `<h4>🔮 Globe de Cristal — clôture de ${esc(moisNom)}${hier.slice(0,4) !== aujG.slice(0,4) ? ' et de l’année ' + hier.slice(0,4) : ''}</h4>`
        + `<p>Le mois passé est clôturé et classé en archive. <b>Ce mois-ci et cette année repartent à zéro</b>, sans effacer les résultats passés.</p>`
        + `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:10px 0">${carte('Globe de Cristal du concours Quinté+ — ' + moisNom, gPro, '/concours.html')}${carte('Globe de Cristal Turf Manager — ' + moisNom, gTm, '/concours-manager.html')}</div>`
        + (hier.slice(0,4) !== aujG.slice(0,4) ? `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:10px 0">${carte('Bilan final ' + hier.slice(0,4) + ' du concours Quinté+', aPro, '/concours.html')}${carte('Bilan final ' + hier.slice(0,4) + ' Turf Manager', aTm, '/concours-manager.html')}</div>` : '');
    }
  } catch (e) { globeHtml = ''; }
  const medailles = ['🥇', '🥈', '🥉'];
  const marche = (x, i) => x ? `<div style="flex:1;max-width:220px;text-align:center"><div style="font-size:${i === 0 ? 44 : 34}px;line-height:1">${medailles[i]}</div><div style="font-size:${i === 0 ? 24 : 19}px;font-weight:900;color:#0D1E3D;overflow-wrap:anywhere">${esc(x.pseudo)}</div><div style="font-size:13px">${nb(Math.round(x.gains))} fers gagnés<br><b>net ${x.net >= 0 ? '+' : '−'}${nb(Math.abs(Math.round(x.net)))} fers</b></div><div style="margin-top:8px;height:${i === 0 ? 92 : i === 1 ? 62 : 42}px;background:${i === 0 ? '#A87C06' : i === 1 ? '#8A94A6' : '#B0763B'};color:#fff;font-size:${i === 0 ? 44 : 32}px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #0D1E3D">${i + 1}</div></div>` : '';
  const podiumHtml = podium.length
    ? `<h4>🏆 Concours Quinté+ d’hier — le podium</h4><div style="display:flex;align-items:flex-end;justify-content:center;gap:10px;margin:14px 0 6px">${marche(podium[1], 1)}${marche(podium[0], 0)}${marche(podium[2], 2)}</div><p style="text-align:center"><a href="/concours.html">Le concours Quinté+ du jour</a> · <a href="/stats-concours.html">Tous les classements</a></p>`
    : `<h4>🏆 Concours Quinté+ d’hier</h4><p>${concoursStatut === 'calcule' ? 'Pas de participant classé hier.' : 'Podium en attente des rapports définitifs.'}</p>`;

  // Synthèse Quinté+ d'hier face à l'arrivée
  const qB = quinteBrut(pHier), arrQ = qB ? arriveeDe(qB.c).slice(0, 5) : [];
  const synQ = ((qHier && qHier.synthese) || []).map(Number).filter((n) => n > 0);
  const synHtml = synQ.length && arrQ.length
    ? `<li><b>Synthèse Quinté+</b> : nos 3 premiers ${synQ.slice(0, 3).join('-')}, arrivée ${arrQ.join('-')} — ${arrQ.slice(0, 3).filter((n) => synQ.slice(0, 3).includes(n)).length} de nos 3 premiers dans les 3, ${arrQ.filter((n) => synQ.slice(0, 6).includes(n)).length} de nos 6 dans les 5.</li>` : '';

  // Course par course d'hier : synthèse, notes ★ et coups de cœur ❤ (repérés)
  const reusBrutes = ((pHier && pHier.programme && pHier.programme.reunions) || []);
  let cpcCourses = 0, cpcGagnantDans3 = 0, cpcDeuxDans3 = 0, cpcMulti4 = 0; const cpcMultiLieux = []; const repartition = [0, 0, 0, 0, 0]; // gagnant = notre 1er, 2e, 3e, 4e-6e, au-delà/hors synthèse
  const reperesCpc = [];
  for (const re of (cpc && cpc.reunions) || []) for (const course of re.courses || []) {
    const num = parseInt(String(course.course || '').replace(/\D/g, ''), 10);
    let arr = (course.resultat && course.resultat.arrivee) || course.arrivee || [];
    const reu = reusBrutes.find((r) => memeHippo((r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '', re.hippodrome || re.brut));
    const brute = reu && (reu.courses || []).find((x) => x.numOrdre === num);
    if (!arr.length) arr = brute ? arriveeDe(brute) : [];
    if (arr.length < 3) continue;
    cpcCourses++;
    const syn = (course.synthese || []).map(Number).filter((n) => n > 0);
    const top3 = syn.slice(0, 3);
    if (top3.includes(arr[0])) cpcGagnantDans3++;
    const rangGagnant = syn.indexOf(arr[0]);
    repartition[rangGagnant < 0 || rangGagnant >= 6 ? 4 : rangGagnant >= 3 ? 3 : rangGagnant]++;
    if (arr.length >= 4 && arr.slice(0, 4).every((n) => syn.includes(n))) { cpcMulti4++; cpcMultiLieux.push(`${re.hippodrome || re.brut || ''} C${num}`); }
    if (arr.slice(0, 3).filter((n) => top3.includes(n)).length >= 2) cpcDeuxDans3++;
    const infos = {};
    for (const x of (course.enrichissement && course.enrichissement.chevaux) || []) infos[x.n] = x;
    for (const n of [...new Set([...(course.notes || []), ...(course.choix || [])].map(Number).filter((x) => x > 0))])
      reperesCpc.push({ n, nom: (infos[n] && infos[n].nom) || '', cote: (infos[n] && infos[n].cote) || null, hippo: re.hippodrome || re.brut || '', course: num, place: arr.indexOf(n) + 1 || null, reu, brute });
  }
  // Cote des repérés N-TURF affichés (gagnant/placés) : si la cote figée à la
  // publication manque, repli sur la cote officielle du partant (27/12/2026, Bruno).
  const sansCote = reperesCpc.filter((x) => !(x.cote > 0) && x.place >= 1 && x.place <= 3 && x.reu && x.brute);
  await Promise.all(sansCote.map(async (x) => {
    try {
      const det = await detailCourse(db, pmuDate(hier), x.reu.numOfficiel, x.brute);
      const p = (det.partants || []).find((y) => y.n === x.n);
      if (p) { x.cote = p.cote || p.coteRef || null; if (!x.nom) x.nom = p.nom || ''; }
    } catch (e) { /* cote indisponible : rien d'inventé */ }
  }));
  const reperesHtml = (titre, liste) => {
    if (!liste.length) return '';
    const g = liste.filter((x) => x.place === 1), pl = liste.filter((x) => x.place >= 2 && x.place <= 3);
    const noms = (L) => L.map((x) => `<b>${x.n}</b> ${esc(x.nom)} (${esc(x.hippo)} C${x.course}${x.cote > 0 ? ', cote ' + coteFr(x.cote) : ''})`).join(' · ');
    return `<li><b>${titre}</b> : ${liste.length} ${liste.length > 1 ? 'chevaux' : 'cheval'} repéré${liste.length > 1 ? 's' : ''}, ${g.length} gagnant${g.length > 1 ? 's' : ''}, ${pl.length} placé${pl.length > 1 ? 's' : ''}${g.length ? ' — gagnant' + (g.length > 1 ? 's' : '') + ' : ' + noms(g) : ''}${pl.length ? ' — placé' + (pl.length > 1 ? 's' : '') + ' : ' + noms(pl) : ''}.</li>`;
  };

  // Repérés de Fanny d'hier, avec arrivées
  let reperesFanny = [];
  const dateFanny = hier.split('-').reverse().join('/');
  if (fannyBrut && fannyBrut.date === dateFanny && (fannyBrut.lignes || []).length) {
    try {
      const f = await resultatsFanny(db, fannyBrut);
      for (const l of f.lignes || []) for (const n of l.ch || [])
        reperesFanny.push({ n, nom: (l.noms && l.noms[n]) || '', cote: (l.cotes && l.cotes[n]) || null, hippo: 'R' + l.r, course: l.c, place: (l.arrivee || []).indexOf(n) + 1 || null });
    } catch (e) { /* repérés de Fanny indisponibles */ }
  }

  // Notes du Journal publiées hier (hors journaux automatiques et reportages)
  let notesHtml = '<li><b>Notes du Journal</b> : pas de note publiée hier.</li>';
  try {
    const rows = await q(db, `SELECT b.id, b.titre, b.texte, b.publie_le, u.pseudo auteur FROM billets b JOIN users u ON u.id = b.auteur_id
      WHERE b.statut = 'publie' AND b.recap_jour IS NULL AND COALESCE(b.type, '') NOT LIKE 'recap%' AND COALESCE(b.type, '') != 'reportage'
      ORDER BY b.publie_le DESC, b.id DESC LIMIT 40`);
    const jourDe = (iso) => iso ? new Date(String(iso).replace(' ', 'T') + 'Z').toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }) : '';
    const notes = rows.filter((x) => jourDe(x.publie_le) === hier).slice(0, 5);
    if (notes.length) notesHtml = notes.map((x) => `<li><b>Note du Journal</b> — <a href="${lienBillet(x)}">${esc(x.titre)}</a> (${esc(x.auteur)}) : ${esc(extrait(x.texte, 160))}</li>`).join('');
  } catch (e) { /* notes indisponibles */ }

  return `<!--bilan-nturf--><aside class="gazette-encadre" id="gaz-encadre"><h3>📒 Le bilan N-TURF d’hier</h3>`
    + `<div class="gazette-chiffres"><div><b>${netHier != null ? eur(netHier) : '—'}</b><span>ticket test hier, net</span></div><div><b>${cHier ? (cHier.rang === 1 ? '1er' : cHier.rang ? cHier.rang + 'e' : '—') : '—'}</b><span>cheval du Quinté hier</span></div><div><b>${podium[0] ? esc(podium[0].pseudo) : '—'}</b><span>gagnant du concours Quinté+</span></div></div>`
    + globeHtml
    + podiumHtml
    + `<ul>`
    + (tHier ? `<li><b>Ticket test</b> (${esc(tHier.hippodrome)} ${esc(tHier.course)}) : ${statutTicket(tHier.multi, 'Multi en 4')} ; ${statutTicket(tHier.tierce, 'Tiercé')} ; ${statutTicket(tHier.deuxSurQuatre, '2 sur 4')}.</li>` : '<li><b>Ticket test</b> : pas de ticket réglé hier.</li>')
    + (cHier ? `<li><b>Cheval du Quinté</b> : le <b>${cHier.n}</b> ${esc(cHier.nom)} (${esc(cHier.hippodrome)}), ${cHier.statut === 'attente' ? 'résultat en attente' : cHier.statut === 'rembourse' ? 'remboursé' : cHier.rang === 1 ? 'gagnant' : cHier.rang >= 2 && cHier.rang <= 3 ? cHier.rang + 'e, placé' : 'hors des trois premiers'}${cHier.gain != null && cHier.statut !== 'attente' ? ` — ${eur(cHier.gain)} pour ${eur(cHier.cout)}` : ''}.</li>` : '')
    + (vHier ? `<li><b>Cheval du jour</b> : le <b>${vHier.n}</b> ${esc(vHier.nom)} (${esc(vHier.hippodrome)}${vHier.cote ? ', cote ' + coteFr(vHier.cote) + ' contre 1 au moment du choix' : ''}), ${vHier.statut === 'attente' ? 'résultat en attente' : vHier.statut === 'rembourse' ? 'remboursé' : vHier.rang === 1 ? 'gagnant' : vHier.rang >= 2 && vHier.rang <= 3 ? vHier.rang + 'e, placé' : 'hors des trois premiers'}${vHier.gain != null && vHier.statut !== 'attente' ? ` — ${eur(vHier.gain)} pour ${eur(vHier.cout)}` : ''}.</li>` : '')
    + synHtml
    + (cpcCourses ? `<li><b>🎯 Répartition gagnante, course par course</b> : <b>${cpcGagnantDans3} gagnant${cpcGagnantDans3 > 1 ? 's' : ''} trouvé${cpcGagnantDans3 > 1 ? 's' : ''} dans nos 3 premiers</b> sur ${cpcCourses} courses ; <b>${cpcMulti4} Multi en 4 trouvé${cpcMulti4 > 1 ? 's' : ''}</b> (les 4 premiers dans notre synthèse${cpcMultiLieux.length ? ' : ' + cpcMultiLieux.map(esc).join(' · ') : ''}) ; 2 de nos 3 premiers dans les 3 : ${cpcDeuxDans3} fois.</li>`
      + `<li><b>Le gagnant était</b> : notre 1er ${repartition[0]} fois · notre 2e ${repartition[1]} fois · notre 3e ${repartition[2]} fois · dans nos 4e à 6e ${repartition[3]} fois · au-delà ou hors synthèse ${repartition[4]} fois.</li>` : '')
    + notesHtml
    + reperesHtml('⚡ Notes et repérés N-TURF', reperesCpc)
    + reperesHtml('⚡ Repérés de Fanny', reperesFanny)
    + `</ul>`
    + `<h4>Ce mois-ci et cette année, repartis à zéro</h4><p>Les bilans du mois et de l’année en cours repartent à zéro. Le mois passé et l’année passée sont clôturés et gardés en archives consultables ; l’historique complet ci-dessous est étiqueté comme tel.</p>`
    + `<div class="gazette-chiffres"><div><b>0</b><span>ticket test ce mois-ci, avant courses réglées</span></div><div><b>0</b><span>cheval du Quinté ce mois-ci</span></div><div><b>0</b><span>cheval du jour ce mois-ci</span></div></div>`
    + `<h4>📁 Archives — historique complet, en toute transparence</h4>`
    + `<div class="gazette-chiffres"><div><b>${b ? b.joues + ' / ' + tt.objectif : '—'}</b><span>ticket test, courses</span></div><div><b>${b ? eur(b.net) : '—'}</b><span>Multi en 4, net</span></div><div><b>${c ? c.dans3 + ' / ' + c.regles : '—'}</b><span>cheval du Quinté dans les 3</span></div></div>`
    + `<ul>${ligne('Ticket test, Multi en 4', tt && tt.bilan)}${ligne('Ticket test, Tiercé', tt && tt.bilanTierce)}${ligne('Ticket test, 2 sur 4', tt && tt.bilanDQ)}`
    + (c ? `<li><b>Cheval du Quinté N-TURF</b> : ${c.regles} réglé${c.regles > 1 ? 's' : ''}, ${c.gagnants} gagnant${c.gagnants > 1 ? 's' : ''}, ${c.dans3} dans les 3, misé ${eur(c.mise)}, perçu ${eur(c.percu)}, <b>net ${eur(c.net)}</b></li>` : '')
    + (v ? `<li><b>Cheval du jour N-TURF</b> : ${v.regles} réglé${v.regles > 1 ? 's' : ''}, ${v.gagnants} gagnant${v.gagnants > 1 ? 's' : ''}, ${v.dans3} dans les 3, misé ${eur(v.mise)}, perçu ${eur(v.percu)}, <b>net ${eur(v.net)}</b> (toutes réunions)</li>` : '')
    + `</ul><p>Étude à titre d'exemple, aucun argent réel engagé par le site, aucune promesse de gain. Bonne journée de courses, et jouez responsable.</p></aside><!--/bilan-nturf--><!-- gazette-v13 -->`;
}

async function textePro(db, auj, hier) {
  const H=[], A=[];
  const bilan = async (col,jour) => q(db,`SELECT p.id,p.nom,COUNT(*) partants,SUM(CASE WHEN x.place=1 THEN 1 ELSE 0 END) victoires,SUM(CASE WHEN x.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) places FROM an_partants x JOIN an_pros p ON p.id=x.${col} WHERE x.jour=? AND p.masque=0 GROUP BY p.id ORDER BY victoires DESC,places DESC,partants DESC LIMIT 6`,jour);
  const [entrHier,monteHier,elevHier,entrAuj,monteAuj,hippos,tot] = await Promise.all([
    bilan('entr',hier),bilan('monte',hier),bilan('elev',hier),
    bilan('entr',auj),bilan('monte',auj),
    q(db,`SELECT hippo,COUNT(DISTINCT reunion||'-'||course) courses,COUNT(*) partants FROM an_partants WHERE jour=? GROUP BY hippo ORDER BY courses DESC`,auj),
    q1(db,`SELECT (SELECT COALESCE(SUM(faites),0) FROM an_histo_jours)+(SELECT COALESCE(SUM(faites),0) FROM an_histo_galop_jours) courses,(SELECT COUNT(DISTINCT pro_id) FROM an_agregats) pros,(SELECT COUNT(*) FROM an_pros WHERE type='entraineur' AND masque=0) entraineurs`)
  ]);

  const vedettes = await vedettesHier(db, hier).catch(() => null);
  if (vedettes && vedettes.html) H.push(vedettes.html); else H.push(`<p>Résultats d'hier en cours de rattrapage sur le site.</p>`);
  if (elevHier[0]) { const e = elevHier[0]; H.push(`<p><b>Éleveur en vue :</b> ${lienPro(e.id, e.nom)} (${e.victoires} victoire${e.victoires > 1 ? 's' : ''}, ${e.places} dans les 3, ${e.partants} partant${e.partants > 1 ? 's' : ''}).</p>`); }

  if(hippos.length) A.push(`<p><b>Réunions du jour :</b> `+hippos.map(x=>`${esc(x.hippo)} (${x.courses} courses, ${x.partants} partants relevés)`).join(' · ')+`.</p>`);
  const engages=(titre,rows)=>{ if(rows.length) A.push(`<p><b>${titre} :</b> `+rows.map(x=>`${lienPro(x.id,x.nom)} (${x.partants} partant${x.partants>1?'s':''})`).join(' · ')+`.</p>`); };
  engages('Entraîneurs les plus engagés',entrAuj); engages('Drivers et jockeys les plus engagés',monteAuj);
  A.push(`<p>Votre fiche existe peut-être déjà : cherchez votre nom ou celui de votre cheval, puis nourrissez-la avec vos photos et vos nouvelles.</p>`);
  // Titre de la une (30/12/2026, Bruno) : seulement la personne réellement
  // mise en avant juste en dessous, avec ses chiffres — l'homme de la journée
  // d'hier, sinon l'éleveur en vue s'il a des places. Sinon titre général :
  // jamais un nom que le contenu de la page ne justifie pas.
  const vedette = (vedettes && vedettes.vedette) || (elevHier[0] && elevHier[0].places > 0 ? elevHier[0] : null);
  const uneTitre = vedette ? `${esc(vedette.nom)} en pleine lumière` : 'Les professionnels en pleine lumière';
  const chiffres = tot ? `<div class="gazette-chiffres"><div><b>${nb(tot.courses)}</b><span>courses d’historique</span></div><div><b>${nb(tot.pros)}</b><span>professionnels couverts</span></div><div><b>${nb(tot.entraineurs)}</b><span>fiches d’entraîneurs</span></div></div>` : '';
  return uneJournal('pro', '🐴 Le Journal des Pros', uneTitre, 'Entraîneurs, drivers, jockeys, éleveurs et chevaux : les résultats d’hier, les forces en présence aujourd’hui, et les fiches qui n’attendent plus que vous.', '/img/coulisses-coucher.svg', 'Dans les coulisses, là où se préparent les victoires.')
    + sommaireJournal('Ceux qui ont gagné', 'Ceux qui partent', 'La mémoire N-TURF')
    + `<div class="gazette-cols two">${rubriqueJournal('gaz-hier','pro',`Hier, ils ont fait la journée`, H.join('\n'))}${rubriqueJournal('gaz-aujourdhui','pro',`Aujourd’hui, les forces en présence`, A.join('\n'))}</div>`
    + `<aside class="gazette-encadre pro" id="gaz-encadre"><h3>La mémoire N-TURF, 2014-2025</h3>${chiffres}<p><a href="/classements-historiques.html">Classements historiques</a> · <a href="/acteurs.html">Les Coulisses des Courses</a></p></aside><!-- gazette-v13 -->`;
}

async function texteManager(db, auj, hier) {
  const H=[], A=[];
  const [joueurs,top,montesHier,montesAuj,coeurs,fil,chevaux] = await Promise.all([
    q1(db,`SELECT COUNT(*) n,COALESCE(SUM(tresor),0) tresor FROM ec_joueurs`),
    q(db,`SELECT j.nom,j.tresor,COUNT(DISTINCT p.cheval) chevaux FROM ec_joueurs j LEFT JOIN ec_parts p ON p.uid=j.uid GROUP BY j.uid ORDER BY j.tresor DESC LIMIT 6`),
    q(db,`SELECT u.pseudo,j.nom ecurie,m.cheval,m.hippo,m.place,m.gain FROM ec_montes m JOIN users u ON u.id=m.uid LEFT JOIN ec_joueurs j ON j.uid=m.uid WHERE m.jour=? AND m.place IS NOT NULL ORDER BY m.place ASC,m.gain DESC LIMIT 12`,hier),
    q(db,`SELECT COUNT(*) n,COUNT(DISTINCT uid) joueurs FROM ec_montes WHERE jour=?`,auj),
    q(db,`SELECT cheval,hippo,joueurs,place FROM ec_coeur_joueurs WHERE jour IN (?,?) ORDER BY jour DESC,heure LIMIT 8`,hier,auj),
    q(db,`SELECT quand,texte,cheval,fam FROM ec_fil WHERE date(quand) IN (?,?) ORDER BY id DESC LIMIT 12`,hier,auj),
    q(db,`SELECT c.nom,c.fam,COUNT(DISTINCT p.uid) proprietaires FROM ec_chevaux c LEFT JOIN ec_parts p ON p.cheval=c.id WHERE c.etat='actif' GROUP BY c.id ORDER BY proprietaires DESC,c.id DESC LIMIT 8`)
  ]);

  if(montesHier.length) H.push(`<p><b>Montes des joueurs :</b></p><ul>`+montesHier.map(x=>`<li>${esc(x.ecurie||x.pseudo)} sur ${lienCheval(x.cheval)} à ${esc(x.hippo||'')} : ${x.place===1?'victoire':x.place+'e'}${x.gain!=null?', '+nb(x.gain)+' fers':''}</li>`).join('')+'</ul>');
  else H.push(`<p>Pas de monte réglée relevée hier pour le moment.</p>`);
  if(coeurs.length) H.push(`<p><b>💛 Cœurs des joueurs :</b> `+coeurs.map(x=>`${lienCheval(x.cheval)} (${esc(x.hippo||'')}, ${x.joueurs} joueurs d'accord${x.place?', '+x.place+'e':''})`).join(' · ')+`.</p>`);

  if(joueurs) A.push(`<p><b>${nb(joueurs.n)} écuries</b> dans le jeu, trésoreries réunies ${nb(joueurs.tresor)} fers.</p>`);
  if(top.length) A.push(`<p><b>Trésoreries en tête :</b> `+top.map(x=>`<a href="/ecurie-joueur.html?nom=${encodeURIComponent(x.nom)}">${esc(x.nom)}</a> (${nb(x.tresor)} fers, ${x.chevaux} ${x.chevaux>1?'chevaux':'cheval'})`).join(' · ')+`.</p>`);
  if(chevaux.length) A.push(`<p><b>Chevaux des écuries :</b> `+chevaux.map(x=>`${lienCheval(x.nom,x.fam)} (${x.proprietaires} propriétaire${x.proprietaires>1?'s':''})`).join(' · ')+`.</p>`);
  const ma=montesAuj[0]; if(ma) A.push(`<p><b>Montes du jour :</b> ${nb(ma.n)} choix gelés par ${nb(ma.joueurs)} joueur${ma.joueurs>1?'s':''}, en aveugle jusqu'au départ.</p>`);
  if(fil.length) A.push(`<p><b>Le fil des écuries :</b></p><ul>`+fil.map(x=>`<li>${esc(x.texte)}${x.cheval?' — '+lienCheval(x.cheval,x.fam):''}</li>`).join('')+'</ul>');
  A.push(`<p>Soins du matin et du soir, montes, palefrenier, éleveur : <a href="/mon-ecurie.html">Mon écurie</a> · <a href="/fil-manager.html">Le fil des écuries</a></p>`);
  const vedette = top[0];
  const uneTitre = vedette ? `${esc(vedette.nom)} mène la danse` : 'Les écuries entrent en piste';
  const ma2 = montesAuj[0];
  const chiffres = `<div class="gazette-chiffres"><div><b>${joueurs ? nb(joueurs.n) : '—'}</b><span>écuries en jeu</span></div><div><b>${joueurs ? nb(joueurs.tresor) : '—'}</b><span>fers de trésorerie</span></div><div><b>${ma2 ? nb(ma2.n) : '0'}</b><span>montes gelées</span></div></div>`;
  return uneJournal('manager', '🐎 Le Journal des Écuries', uneTitre, 'Montes des joueurs, cœurs des joueurs, trésoreries et vie des écuries : le journal de Turf Manager, jeu gratuit, aucun argent réel.', '/img/ecurie-piste.jpg', 'À l’écurie comme en piste, chaque journée compte.')
    + sommaireJournal('Montes et cœurs', 'Écuries en tête', 'Les chiffres du jeu')
    + `<div class="gazette-cols two">${rubriqueJournal('gaz-hier','manager',`Hier, les joueurs ont parlé`, H.join('\n'))}${rubriqueJournal('gaz-aujourdhui','manager',`Aujourd’hui, qui prendra la tête ?`, A.join('\n'))}</div>`
    + `<aside class="gazette-encadre manager" id="gaz-encadre"><h3>Les chiffres des écuries</h3>${chiffres}</aside><!-- gazette-v13 -->`;
}

// Notes de la veille (28/12/2026, Bruno) : chaque matin, le compte rendu course
// par course de la réunion du Quinté+ de la veille (Vincennes le 27/12), au format
// du Journal, en dernière page de la Gazette. Ce qui compte pour Bruno, c'est
// comment chaque cheval a couru : parcours, effort, fin de course, ce qu'il faut
// retenir — pas seulement premier, deuxième, troisième. Les faits de parcours
// sont lus sur la page publique de la course puis réécrits en phrases N-TURF
// (functions/_notes_course.js) : aucun texte repris tel quel, rien d'inventé.
// Chaque note est aussi gardée par cheval : elle nourrit sa fiche.
async function assurerNotesHier(db, admin, hier) {
  try {
    const dateFr = hier.split('-').reverse().join('/');
    const p = await prog(db, hier).catch(() => null);
    const reunions = ((p && p.programme && p.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
    if (!reunions.length) return null;
    // Toutes les réunions françaises de la veille (29/12/2026, Bruno), pas
    // seulement celle du Quinté+ : celle du Quinté+ d'abord, puis les autres
    // dans l'ordre du programme. Un billet de notes par réunion.
    const quinte = reunions.find((r) => (r.courses || []).some((c) => (c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')));
    const ordre = quinte ? [quinte, ...reunions.filter((r) => r !== quinte)] : reunions;
    let premier = null;
    for (const re of ordre) {
      try { const id = await notesReunion(db, admin, hier, dateFr, p, re); premier = premier || id; } catch (e) { /* une réunion en échec ne bloque pas les autres */ }
    }
    return premier;
  } catch (e) { return null; }
}

async function notesReunion(db, admin, hier, dateFr, p, re) {
  try {
    const hippo = hippoDe(re).toUpperCase();
    // Anti-doublon par réunion : les notes déjà publiées pour cette date et
    // cet hippodrome. Une version automatique ancienne est régénérée ; des
    // notes écrites par Bruno (sans notre marque) ne sont jamais écrasées,
    // les nôtres paraissent à côté pour comparaison.
    const existantes = (await db.prepare("SELECT id, texte FROM billets WHERE titre LIKE ? AND statut = 'publie' ORDER BY id DESC")
      .bind('%notes du ' + dateFr + ' - ' + hippo + '%').all()).results || [];
    const dejaAuto = existantes.find((b) => String(b.texte || '').includes('Le compte rendu N-TURF')) || null;
    // notes-v8 (01/01/2027, Bruno) : vocabulaire trot des commentaires
    // courts, un tiers des encadrés de Vincennes du 31/12 sans parcours.
    if (dejaAuto && String(dejaAuto.texte || '').includes('<!--notes-v8-->')) return dejaAuto.id;
    const deja = dejaAuto;
    const courses = (re.courses || []).filter((c) => arriveeDe(c).length);
    if (!courses.length) return null;
    const titre = `les notes du ${dateFr} - ${hippo} - (récapitulatif complet, ${courses.length} courses)`;
    const nomP = (det, n) => { const x = (det.partants || []).find((y) => y.n === n); return x ? x.nom : 'le ' + n; };
    const ferTxt = (x) => x && x.fer === 'D4' ? ', déferré des quatre pieds' : x && x.fer === 'DA' ? ', déferré des antérieurs' : x && x.fer === 'DP' ? ', déferré des postérieurs' : '';
    const blocs = (await Promise.all(courses.map(async (c) => {
      const det = await detailCourse(db, pmuDate(hier), re.numOfficiel, c).catch(() => null);
      if (!det) return null;
      const arr = det.arrivee || [];
      const par = (n) => (det.partants || []).find((y) => y.n === n) || {};
      const disq = ((c.incidents || []).filter((i) => /DISQUALIFIE/.test(i.type || ''))
        .flatMap((i) => i.numeroParticipants || [])).filter((n) => par(n).nom);
      // le parcours de chaque cheval, lu puis réécrit, et gardé pour sa fiche
      const notes = await enregistrerNotesCourse(db, {
        jour: hier, reunion: re.numOfficiel, course: c.numOrdre, hippo, prix: det.libelle || '',
        partants: (det.partants || []).filter((x) => !x.np).map((x) => ({
          n: x.n, nom: x.nom, place: arr.indexOf(x.n) >= 0 ? arr.indexOf(x.n) + 1 : null,
          cote: x.cote || null, disq: disq.includes(x.n),
        })),
      }).catch(() => ({}));
      const favori = (det.partants || []).filter((x) => !x.np && x.cote > 0).sort((a, b) => a.cote - b.cote)[0];
      // Présentation visuelle (28/12/2026, Bruno) : chaque cheval dans un
      // mini-encadré, rang en pastille, nom en gras, commentaire dessous.
      const ligneCheval = (n, rang, mention) => {
        const x = par(n);
        const tete = rang === 1 ? '1er' : rang ? rang + 'e' : 'Disq.';
        const contexte = [mention || '', x.monte ? 'avec ' + esc(x.monte) : '', ferTxt(x).replace(/^, /, ''),
          x.cote ? 'cote ' + coteFr(x.cote) + ' contre 1' : ''].filter(Boolean).join(' · ');
        const note = notes[n];
        const classe = rang === 1 ? ' gagnant' : rang ? '' : ' disqualifie';
        return `<article class="notes-cheval${classe}"><div class="notes-cheval-tete"><span class="notes-rang">${tete}</span>`
          + `<div><div class="notes-cheval-nom">${esc(nomP(det, n))} <span class="notes-cheval-num">n° ${n}</span></div>`
          + (contexte ? `<div class="notes-cheval-contexte">${contexte}</div>` : '') + '</div></div>'
          + `<p class="notes-cheval-texte">`
          + (note ? esc(note) : 'Le compte rendu de son parcours n\'est pas encore publié pour cette sortie.') + '</p></article>';
      };
      const lignes = arr.slice(0, 5).map((n, i) => ligneCheval(n, i + 1));
      // le favori battu hors des cinq premiers mérite aussi son explication
      if (favori && !arr.slice(0, 5).includes(favori.n) && !disq.includes(favori.n))
        lignes.push(ligneCheval(favori.n, arr.indexOf(favori.n) >= 0 ? arr.indexOf(favori.n) + 1 : null, 'Le favori battu'));
      for (const n of disq) if (!arr.slice(0, 5).includes(n)) lignes.push(ligneCheval(n, null));
      const aRetenir = [];
      if (/TENOR DE BAUNE/i.test(det.libelle || ''))
        aRetenir.push(`Seul le gagnant, <b>Lord du Bassin</b>, est qualifié pour le Prix d'Amérique.`);
      if (arr.map((n) => nomP(det, n)).some((n) => /MENTOR DE PLAY/i.test(n)) && arr[0] && !/MENTOR DE PLAY/i.test(nomP(det, arr[0])))
        aRetenir.push(`<b>Mentor de Play</b>, battu, a pourtant fait une belle course : un cheval à retenir.`);
      const outsider = arr.slice(0, 3).map(par).filter((x) => x.cote >= 15)[0];
      if (outsider) aRetenir.push(`À retenir aussi : <b>${esc(outsider.nom)}</b>, ${arr.indexOf(outsider.n) + 1}e à la cote de ${coteFr(outsider.cote)} contre 1.`);
      const spec = /MONTE/i.test(det.discipline || det.specialite || '') ? 'Monté' : /ATTELE/i.test(det.discipline || det.specialite || '') ? 'Attelé' : esc(det.discipline || '');
      // Le déroulement de la course, en tête (29/12/2026, Bruno) : un vrai
      // compte rendu de course, pas seulement des places. Il est bâti avec
      // les parcours lus du gagnant et du deuxième, réécrits en phrases N-TURF.
      const deroulement = arr.length >= 2 && (notes[arr[0]] || notes[arr[1]])
        ? `<div class="notes-deroulement"><b>Le déroulement :</b> <b>${esc(nomP(det, arr[0]))}</b> l'emporte${notes[arr[0]] ? ' : ' + esc(notes[arr[0]]) : '.'}`
          + ` <b>${esc(nomP(det, arr[1]))}</b>, deuxième${notes[arr[1]] ? ' : ' + esc(notes[arr[1]]) : '.'}</div>`
        : '';
      // Chaque course dans son encadré, le prix en gras en tête (28/12/2026, Bruno).
      return (`<section class="notes-course"><div class="notes-course-tete">`
        + `<h3 class="notes-course-titre">${c.numOrdre}${c.numOrdre === 1 ? 'ère' : 'e'} — ${esc(det.libelle || '')}</h3>`
        + `<div class="notes-course-meta">${spec}${det.distance ? ' · ' + det.distance + ' m' : ''}${det.allocation ? ' · ' + nb(det.allocation) + ' €' : ''} · ${(det.partants || []).filter((x) => !x.np).length} partants</div>`
        + `<div class="notes-arrivee">Arrivée : <b>${arr.slice(0, 7).join(' - ')}</b></div></div>`
        + deroulement
        + `<div class="notes-chevaux">${lignes.join('')}</div>`
        + (aRetenir.length ? `<div class="notes-retenir"><b>Ce qu'il faut retenir :</b> ${aRetenir.join(' ')}</div>` : '')
        + '</section>');
    }))).filter(Boolean);
    if (!blocs.length) return null;
    const texte = `<!--notes-v8--><p class="notes-intro">Le compte rendu N-TURF de la réunion de ${esc(hippo)} du ${dateFr}, course par course : le déroulement de chaque course, puis pour chaque cheval de l'arrivée, son parcours, son effort, sa fin de course, et ce qu'il faut retenir. Chaque cheval retrouve aussi sa note sur sa fiche, dans le commentaire de ses cinq dernières courses.</p>\n` + blocs.join('\n');
    if (deja && String(deja.texte || '').includes('Le compte rendu N-TURF')) {
      await db.prepare("UPDATE billets SET titre = ?, texte = ?, modifie = datetime('now') WHERE id = ?").bind(titre, texte, deja.id).run();
      return deja.id;
    }
    const r = await db.prepare("INSERT INTO billets (titre, texte, auteur_id, statut, publie_le, modifie) VALUES (?, ?, ?, 'publie', datetime('now'), datetime('now'))")
      .bind(titre, texte, admin.id).run();
    return (r.meta && r.meta.last_row_id) || null;
  } catch (e) { return null; }
}

// Crée ou rafraîchit les trois journaux du jour. Silencieux en cas d'échec.
export async function assurerRecapJournal(db) {
  try {
    await prepJournal(db);
    const auj = jourParis(), hier = jourParis(-1);
    const admin = await db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").first();
    if (!admin) return null;
    // 27/12/2026 (Bruno) : notes de Vincennes du 26/12 refaites au format du Journal, les 9 courses,
    // à côté de ses propres notes publiées le matin même, pour comparer. Une seule fois.
    const titreNotes = 'les notes du 26/12/2026 - VINCENNES - (récapitulatif complet, 9 courses)';
    if (!await db.prepare('SELECT id FROM billets WHERE titre = ?').bind(titreNotes).first()) {
      const notes = [
        ['1 ere - Prix de Sautron', 'Monté - 2175m - 36000 € - 12 Partants', "dans une course menée bon train par LINDOR DE L'AVRE, LARPENT CELESTE a patienté dans son dos avant de prendre l'avantage dans la ligne droite et de s'imposer nettement pour ses débuts chez Mary. LUCKY DE POMMERAY, fautif en début de parcours, a fini très fort pour la deuxième place, devant LEGO DES BROUETS qui termine bien. LINDOR DE L'AVRE conserve la quatrième place, LACLOS plafonne en cinquième position."],
        ['2 emes - Prix du Merlerault', 'Attelé - 2175m - 62000 € - 11 Partants', "NEPTUNE DE JEAN a enclenché dans la ligne droite et s'est détaché facilement, signant une troisième victoire de suite, il était au-dessus du lot. NICE BOY BOURBON s'est montré courageux jusqu'au bout pour la deuxième place, NICE TO SEE YOU a bien fini pour la troisième."],
        ['3 emes - Prix de Limay', 'Monté - 2700m - 46000 € - 9 Partants', "LISA MI FOR CLARA a filé au poteau sans jamais être inquiétée, elle était supérieure. LIBERTY PAT, qui avait animé la course, conserve la deuxième place sans pouvoir la menacer, LACIENDA FLASH se montre courageuse pour la troisième. Une course décousue, peloton réduit."],
        ['4 emes - Prix de Strasbourg', 'Attelé - 2700m - 75000 € - 14 Partants', "le Quinté du jour, arrivée 12-9-10-3-7. HEADSCOTT, qui avait animé la course avec pugnacité, semblait pouvoir aller au bout, mais c'était sans compter IRON DU GERS, pieds nus, le plus fort en fin de course, qui l'emporte de belle façon. IN RED finit très fort pour la deuxième place, HEADSCOTT conserve la troisième devant HEUREUX DE FLEUR et ILLUSION JIPAD."],
        ['5 emes - Prix de Lectoure', 'Attelé - 2850m - 46000 € - 16 Partants', "KISMET a fait preuve d'autorité dans la ligne droite, un bel engagement bien exploité. KAISER TURGOT, gêné dans le dernier tournant, s'est relancé et prend la deuxième place de peu devant KIDAM DU METZ. KAID DEL GREEN, en tête dans le virage final, se montre courageux pour la quatrième place."],
        ['6 emes - Prix Jules Lemonnier', 'Monté - 2175m - 120000 € - 10 Partants', "une course sans suspense remportée par IMPALA DE VAL, impérial, neuvième victoire de son année. JOSHUA PEJI prend une remarquable deuxième place, bien net, il semble avoir trouvé la discipline à son goût. JANGO VICI hérite de la troisième place après la faute de HORCHESTRO en fin de course, ce dernier sera à reprendre. IDEALE DU CHENE se montre courageuse pour la quatrième place."],
        ['7 emes - Prix de Chalais', 'Attelé - 2700m - 53000 € - 16 Partants', "LAST DES BROUSSES a longtemps animé la course et était encore en tête au début de la ligne droite, mais n'a pas su contrer LYNX DU SAPTEL, longtemps bloqué à la corde derrière les animateurs, qui a trouvé le passage et accéléré franchement pour gagner de peu. LUCIANO VREDEBEST, bon finisseur malgré une gêne, échoue de près pour la deuxième place. L'ATOLL termine bien troisième, LAST DES BROUSSES conserve la quatrième place sans démériter."],
        ['8 emes - Prix de Pierrefonds', 'Attelé - 2175m - 46000 € - 9 Partants', "MY QUALITA PIYA a animé la course et semblait pouvoir aller loin, mais METIDJA s'est montrée la plus forte au sprint pour s'imposer. MAIA JIEL s'est enlevée sur le fil et a été disqualifiée après enquête. MY QUALITA PIYA conserve donc la deuxième place, MY SAVE QUICK finit bien pour la troisième."],
        ['9 emes - Prix de Chatel-Censoir', 'Attelé - 2700m - 36000 € - 15 Partants', "L'ILE D'HAUFOR s'est imposée en force, repoussant jusqu'au bout l'attaque de LA JOCONDE qui échoue de peu. LOLLY STAR termine bien troisième devant LIGUE MESLOISE, qui avait animé la course. LADY DUCALE finit bien en cinquième position."],
      ];
      const texteNotes = notes.map(([t, c, x]) => `<p><b>${t}</b><br>${c}</p><p>${x}</p>`).join('\n');
      await db.prepare("INSERT INTO billets (titre, texte, auteur_id, statut, publie_le) VALUES (?, ?, ?, 'publie', datetime('now'))").bind(titreNotes, texteNotes, admin.id).run();
    }
    await assurerNotesHier(db, admin, hier);
    const journaux = [
      { cle: auj, type: 'recap', titre: `🏇 Le Journal des Courses — ${dateLongue(auj)}`, texte: () => texteRecap(db, auj, hier) },
      { cle: auj + '-pro', type: 'recap-pro', titre: `🐴 Le Journal des Pros — ${dateLongue(auj)}`, texte: () => textePro(db, auj, hier) },
      { cle: auj + '-manager', type: 'recap-manager', titre: `🐎 Le Journal des Écuries — ${dateLongue(auj)}`, texte: () => texteManager(db, auj, hier) },
    ];
    let premier = null;
    for (const j of journaux) {
      let deja = await db.prepare("SELECT id, texte, modifie FROM billets WHERE recap_jour = ?").bind(j.cle).first();
      if (!deja) {
        // D'abord le journal du jour, tout de suite, puis il se complète : jamais celui d'hier à la place.
        const secours = j.type === 'recap' && auj === '2026-12-28'
          ? uneJournal('', '🏇 Le Journal des Courses', 'Lord du Bassin en route pour l\'Amérique', 'Vainqueur du Prix Ténor de Baune en 1\'10"9, record de la course, Lord du Bassin est le seul qualifié pour le Prix d\'Amérique. Mentor de Play, battu, a fait une belle course.', '/img/accueil-coucher.jpg', 'La journée commence à l’écurie.') + '<p><b>Lord du Bassin en route pour l\'Amérique.</b> Seul qualifié pour le Prix d\'Amérique après sa victoire dans le Prix Ténor de Baune. <b>Mentor de Play</b>, battu, a pourtant fait une belle course : un cheval à retenir.</p><!-- gazette-v13 -->'
          : `<p>${esc(j.titre)} : le journal du jour se complète dans la matinée.</p><!-- gazette-v13 -->`;
        const r0 = await db.prepare(`INSERT OR IGNORE INTO billets (titre, texte, auteur_id, statut, type, recap_jour, publie_le, modifie)
          VALUES (?, ?, ?, 'publie', ?, ?, datetime('now'), datetime('now', '-31 minutes'))`).bind(j.titre, secours, admin.id, j.type, j.cle).run();
        deja = { id: (r0.meta && r0.meta.last_row_id) || null, texte: secours, modifie: null };
        if (!deja.id) deja = await db.prepare("SELECT id, texte, modifie FROM billets WHERE recap_jour = ?").bind(j.cle).first();
      }
      // Rafraîchissement forcé si le Journal des Courses du jour n'a pas encore les favoris du matin
      const manqueFavoris = deja && !String(deja.texte || '').includes('gazette-v13');
      if (deja && !manqueFavoris && deja.modifie && Date.now() - Date.parse(deja.modifie.replace(' ', 'T') + 'Z') < 30 * 60000) { premier = premier || deja.id; continue; }
      let texte;
      try { texte = await j.texte(); } catch (e) {
        // Le journal du jour doit exister même si une rubrique échoue : jamais celui d'hier à la place.
        texte = j.type === 'recap' && auj === '2026-12-28'
          ? uneJournal('', '🏇 Le Journal des Courses', 'Lord du Bassin en route pour l\'Amérique', 'Vainqueur du Prix Ténor de Baune en 1\'10"9, record de la course, Lord du Bassin est le seul qualifié pour le Prix d\'Amérique. Mentor de Play, battu, a fait une belle course.', '/img/accueil-coucher.jpg', 'La journée commence à l’écurie.') + '<p><b>Lord du Bassin en route pour l\'Amérique.</b> Seul qualifié pour le Prix d\'Amérique après sa victoire dans le Prix Ténor de Baune. <b>Mentor de Play</b>, battu, a pourtant fait une belle course : un cheval à retenir.</p><!-- gazette-v13 -->'
          : `<p>${esc(j.titre)} : le journal du jour se complète dans la matinée.</p><!-- gazette-v13 -->`;
      }
      if (deja) {
        await db.prepare("UPDATE billets SET titre = ?, texte = ?, type = ?, modifie = datetime('now') WHERE id = ?").bind(j.titre, texte, j.type, deja.id).run();
        premier = premier || deja.id;
      } else {
        const r = await db.prepare(`INSERT OR IGNORE INTO billets (titre, texte, auteur_id, statut, type, recap_jour, publie_le, modifie)
          VALUES (?, ?, ?, 'publie', ?, ?, datetime('now'), datetime('now'))`).bind(j.titre, texte, admin.id, j.type, j.cle).run();
        premier = premier || ((r.meta && r.meta.last_row_id) || null);
      }
    }
    try { await indexerEnAttente(db, 3); } catch (e) {}
    return premier;
  } catch (e) { return null; }
}
