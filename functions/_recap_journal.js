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
  return ok.length ? `<h4>⭐ Les favoris du matin, réunion par réunion</h4><ul>${ok.join('')}</ul><!-- favoris-v2 -->` : '';
}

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
  const gagnantsHier = await q(db, `SELECT x.cheval,x.hippo,x.prix,x.disc,e.nom entr_nom,x.entr,m.nom monte_nom,x.monte FROM an_partants x LEFT JOIN an_pros e ON e.id=x.entr LEFT JOIN an_pros m ON m.id=x.monte WHERE x.jour=? AND x.place=1 ORDER BY x.reunion,x.course LIMIT 14`, hier);
  if (gagnantsHier.length) L.push(`<p><b>Les gagnants d'hier :</b></p><ul>`+gagnantsHier.map(x=>`<li>${lienCheval(x.cheval,x.disc)} à ${esc(x.hippo)}${x.prix?' ('+esc(x.prix)+')':''}${x.entr_nom?', entraîneur '+lienPro(x.entr,x.entr_nom):''}${x.monte_nom?', driver/jockey '+lienPro(x.monte,x.monte_nom):''}</li>`).join('')+'</ul>');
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
  const favMatin = await favorisMatin(db, auj, pAuj).catch(() => '');
  L.push(favMatin || '<!-- favoris du matin : aucun pour le moment --><!-- favoris-v2 -->');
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

async function textePro(db, auj, hier) {
  const L=[`<p>Bonjour aux professionnels et aux passionnés. Voici la journée des entraîneurs, drivers, jockeys, éleveurs et chevaux, d'après les résultats et partants officiels déjà sur N-TURF.</p>`];
  const bilan = async (col,jour) => q(db,`SELECT p.id,p.nom,COUNT(*) partants,SUM(CASE WHEN x.place=1 THEN 1 ELSE 0 END) victoires,SUM(CASE WHEN x.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) places FROM an_partants x JOIN an_pros p ON p.id=x.${col} WHERE x.jour=? AND p.masque=0 GROUP BY p.id ORDER BY victoires DESC,places DESC,partants DESC LIMIT 6`,jour);
  const [entrHier,monteHier,elevHier,gagnants,entrAuj,monteAuj,hippos,tot] = await Promise.all([
    bilan('entr',hier),bilan('monte',hier),bilan('elev',hier),
    q(db,`SELECT x.cheval,x.hippo,x.prix,x.disc,e.nom entr_nom,x.entr,m.nom monte_nom,x.monte,l.nom elev_nom,x.elev FROM an_partants x LEFT JOIN an_pros e ON e.id=x.entr LEFT JOIN an_pros m ON m.id=x.monte LEFT JOIN an_pros l ON l.id=x.elev WHERE x.jour=? AND x.place=1 ORDER BY x.reunion,x.course LIMIT 20`,hier),
    bilan('entr',auj),bilan('monte',auj),
    q(db,`SELECT hippo,COUNT(DISTINCT reunion||'-'||course) courses,COUNT(*) partants FROM an_partants WHERE jour=? GROUP BY hippo ORDER BY courses DESC`,auj),
    q1(db,`SELECT (SELECT COALESCE(SUM(faites),0) FROM an_histo_jours)+(SELECT COALESCE(SUM(faites),0) FROM an_histo_galop_jours) courses,(SELECT COUNT(DISTINCT pro_id) FROM an_agregats) pros,(SELECT COUNT(*) FROM an_pros WHERE type='entraineur' AND masque=0) entraineurs`)
  ]);
  const liste=(titre,rows,verbe)=>{ if(rows.length) L.push(`<p><b>${titre} :</b> `+rows.map(x=>`${lienPro(x.id,x.nom)} (${x.victoires} victoire${x.victoires>1?'s':''}, ${x.places} dans les 3, ${x.partants} partant${x.partants>1?'s':''})`).join(' · ')+`.</p>`); };
  L.push(`<h3>Hier, ${esc(dateLongue(hier))}</h3>`);
  liste('Entraîneurs en vue',entrHier); liste('Drivers et jockeys en vue',monteHier); liste('Éleveurs en vue',elevHier);
  if(gagnants.length) L.push(`<p><b>Tous les gagnants relevés :</b></p><ul>`+gagnants.map(x=>`<li>${lienCheval(x.cheval,x.disc)} — ${esc(x.hippo)}${x.prix?', '+esc(x.prix):''}${x.entr_nom?' · entraîneur '+lienPro(x.entr,x.entr_nom):''}${x.monte_nom?' · driver/jockey '+lienPro(x.monte,x.monte_nom):''}${x.elev_nom?' · éleveur '+lienPro(x.elev,x.elev_nom):''}</li>`).join('')+'</ul>');
  else L.push(`<p>Résultats d'hier en cours de rattrapage sur le site.</p>`);
  L.push(`<h3>Aujourd'hui, ${esc(dateLongue(auj))}</h3>`);
  if(hippos.length) L.push(`<p><b>Réunions du jour :</b> `+hippos.map(x=>`${esc(x.hippo)} (${x.courses} courses, ${x.partants} partants relevés)`).join(' · ')+`.</p>`);
  const engages=(titre,rows)=>{ if(rows.length) L.push(`<p><b>${titre} :</b> `+rows.map(x=>`${lienPro(x.id,x.nom)} (${x.partants} partant${x.partants>1?'s':''})`).join(' · ')+`.</p>`); };
  engages('Entraîneurs les plus engagés',entrAuj); engages('Drivers et jockeys les plus engagés',monteAuj);
  if(tot) L.push(`<p><b>La mémoire N-TURF :</b> ${nb(tot.courses)} courses d'historique 2014-2025, ${nb(tot.pros)} professionnels couverts, ${nb(tot.entraineurs)} fiches d'entraîneurs. <a href="/classements-historiques.html">Classements historiques</a> · <a href="/acteurs.html">Les Coulisses des Courses</a></p>`);
  L.push(`<p>Votre fiche existe peut-être déjà : cherchez votre nom ou celui de votre cheval, puis nourrissez-la avec vos photos et vos nouvelles.</p>`);
  return L.join('\n');
}

async function texteManager(db, auj, hier) {
  const L=[`<p>Bonjour aux écuries virtuelles. Voici la vie de Turf Manager : résultats des chevaux, montes des joueurs, cœurs des joueurs et mouvements des écuries. Jeu gratuit, aucun argent réel.</p>`];
  const [joueurs,top,montesHier,montesAuj,coeurs,fil,chevaux] = await Promise.all([
    q1(db,`SELECT COUNT(*) n,COALESCE(SUM(tresor),0) tresor FROM ec_joueurs`),
    q(db,`SELECT j.nom,j.tresor,COUNT(DISTINCT p.cheval) chevaux FROM ec_joueurs j LEFT JOIN ec_parts p ON p.uid=j.uid GROUP BY j.uid ORDER BY j.tresor DESC LIMIT 6`),
    q(db,`SELECT u.pseudo,j.nom ecurie,m.cheval,m.hippo,m.place,m.gain FROM ec_montes m JOIN users u ON u.id=m.uid LEFT JOIN ec_joueurs j ON j.uid=m.uid WHERE m.jour=? AND m.place IS NOT NULL ORDER BY m.place ASC,m.gain DESC LIMIT 12`,hier),
    q(db,`SELECT COUNT(*) n,COUNT(DISTINCT uid) joueurs FROM ec_montes WHERE jour=?`,auj),
    q(db,`SELECT cheval,hippo,joueurs,place FROM ec_coeur_joueurs WHERE jour IN (?,?) ORDER BY jour DESC,heure LIMIT 8`,hier,auj),
    q(db,`SELECT quand,texte,cheval,fam FROM ec_fil WHERE date(quand) IN (?,?) ORDER BY id DESC LIMIT 12`,hier,auj),
    q(db,`SELECT c.nom,c.fam,COUNT(DISTINCT p.uid) proprietaires FROM ec_chevaux c LEFT JOIN ec_parts p ON p.cheval=c.id WHERE c.etat='actif' GROUP BY c.id ORDER BY proprietaires DESC,c.id DESC LIMIT 8`)
  ]);
  L.push(`<h3>Hier, ${esc(dateLongue(hier))}</h3>`);
  if(montesHier.length) L.push(`<p><b>Montes des joueurs :</b></p><ul>`+montesHier.map(x=>`<li>${esc(x.ecurie||x.pseudo)} sur ${lienCheval(x.cheval)} à ${esc(x.hippo||'')} : ${x.place===1?'victoire':x.place+'e'}${x.gain!=null?', '+nb(x.gain)+' fers':''}</li>`).join('')+'</ul>');
  else L.push(`<p>Pas de monte réglée relevée hier pour le moment.</p>`);
  if(coeurs.length) L.push(`<p><b>💛 Cœurs des joueurs :</b> `+coeurs.map(x=>`${lienCheval(x.cheval)} (${esc(x.hippo||'')}, ${x.joueurs} joueurs d'accord${x.place?', '+x.place+'e':''})`).join(' · ')+`.</p>`);
  L.push(`<h3>Aujourd'hui, ${esc(dateLongue(auj))}</h3>`);
  if(joueurs) L.push(`<p><b>${nb(joueurs.n)} écuries</b> dans le jeu, trésoreries réunies ${nb(joueurs.tresor)} fers.</p>`);
  if(top.length) L.push(`<p><b>Trésoreries en tête :</b> `+top.map(x=>`<a href="/ecurie-joueur.html?nom=${encodeURIComponent(x.nom)}">${esc(x.nom)}</a> (${nb(x.tresor)} fers, ${x.chevaux} cheval${x.chevaux>1?'aux':''})`).join(' · ')+`.</p>`);
  if(chevaux.length) L.push(`<p><b>Chevaux des écuries :</b> `+chevaux.map(x=>`${lienCheval(x.nom,x.fam)} (${x.proprietaires} propriétaire${x.proprietaires>1?'s':''})`).join(' · ')+`.</p>`);
  const ma=montesAuj[0]; if(ma) L.push(`<p><b>Montes du jour :</b> ${nb(ma.n)} choix gelés par ${nb(ma.joueurs)} joueur${ma.joueurs>1?'s':''}, en aveugle jusqu'au départ.</p>`);
  if(fil.length) L.push(`<p><b>Le fil des écuries :</b></p><ul>`+fil.map(x=>`<li>${esc(x.texte)}${x.cheval?' — '+lienCheval(x.cheval,x.fam):''}</li>`).join('')+'</ul>');
  L.push(`<p>Soins du matin et du soir, montes, palefrenier, éleveur : <a href="/mon-ecurie.html">Mon écurie</a> · <a href="/fil-manager.html">Le fil des écuries</a></p>`);
  return L.join('\n');
}

// Crée ou rafraîchit les trois journaux du jour. Silencieux en cas d'échec.
export async function assurerRecapJournal(db) {
  try {
    await prepJournal(db);
    const auj = jourParis(), hier = jourParis(-1);
    const admin = await db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").first();
    if (!admin) return null;
    const journaux = [
      { cle: auj, type: 'recap', titre: `🏇 Le Journal des Courses — ${dateLongue(auj)}`, texte: () => texteRecap(db, auj, hier) },
      { cle: auj + '-pro', type: 'recap-pro', titre: `🐴 Le Journal des Pros — ${dateLongue(auj)}`, texte: () => textePro(db, auj, hier) },
      { cle: auj + '-manager', type: 'recap-manager', titre: `🐎 Le Journal des Écuries — ${dateLongue(auj)}`, texte: () => texteManager(db, auj, hier) },
    ];
    let premier = null;
    for (const j of journaux) {
      const deja = await db.prepare("SELECT id, texte, modifie FROM billets WHERE recap_jour = ?").bind(j.cle).first();
      // Rafraîchissement forcé si le Journal des Courses du jour n'a pas encore les favoris du matin
      const manqueFavoris = j.type === 'recap' && deja && !String(deja.texte || '').includes('favoris-v2');
      if (deja && !manqueFavoris && deja.modifie && Date.now() - Date.parse(deja.modifie.replace(' ', 'T') + 'Z') < 30 * 60000) { premier = premier || deja.id; continue; }
      const texte = await j.texte();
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
