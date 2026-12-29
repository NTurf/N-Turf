import { json, initDb, lireContenu, noDb } from '../_auth.js';
import { BASE, norm, cache, get, preparer, lireRapports, trouverReunion, detailCourse, exAequo, menageCache, rapportsPick5, pick5Synthese } from '../_pmu.js';
import { resultatsFanny } from '../_fanny.js';
import { cpcAvecCoeurs } from '../_coeurs.js';
import { basculerCpcDuJour } from '../_cpc.js';
import { touchesClassements, texteTouches, touchesTicket, texteTouchesTicket, rapportsQuinte } from '../_touches_quinte.js';
import { fabriquerTickets } from '../_tickets_tableau.js';
import { reparerDeadHeat } from '../_reparation.js';
import { avancerAnnuaire, avancerDetails, avancerHistorique, avancerHistoriqueGalop } from '../_annuaire.js';
import { avancerHistoriqueHippodromes } from '../_hippo_histo.js';
import { avancerPcif } from '../_presse_cif.js';
import { avancerInt, preparerSyntheses } from '../_annuaire_int.js';
import { avancerBilanInt } from '../_bilan_int.js';
import { avancerRepart, lignesBandeau } from '../_repart.js';
import { initConcours, calculerSiPret, courseDuJour, parisJour, rattraper, dernierJourCalcule, classementJour, grosScoreJour, flashBrunoJour, isoVersFr } from '../_concours.js';
import { preparerStatFr, avancerStatFr } from '../_stat_fr.js';
import { avancerCotes } from '../_etude_cotes.js';
import { photographierCotes, figerDecision } from '../_banc_decision.js';
import { avancerTest } from '../_test_jeux.js';
import { extrasResultats, ticketsQuinte } from '../_td.js';
import { quinteAAfficher } from '../_ticket_test.js';

const eur = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') + ' €';
const rang = (r) => (r + 1) + (r ? 'e' : 'er');
const aujourdhui = () => new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });

// Les touches du jour sur le course par course, d'après les arrivées du PMU
async function touchesDuJour(db, cpc) {
  const out = [];
  if (!cpc || !Array.isArray(cpc.reunions) || cpc.date !== aujourdhui()) return out;
  const d = cpc.date.split('/').join('');
  const prog = await cache(db, 'prog-' + d, 60, () => get(`${BASE}/${d}`));
  const reunions = (prog && prog.programme && prog.programme.reunions) || [];
  let appels = 0;
  for (const re of cpc.reunions) {
    const h = norm(re.brut || re.hippodrome);
    const pr = trouverReunion(reunions, h);
    if (!pr) continue;
    for (const c of re.courses || []) {
      const num = parseInt(String(c.course).replace(/\D/g, ''), 10);
      const pc = (pr.courses || []).find((x) => x.numOrdre === num);
      if (!pc || !Array.isArray(pc.ordreArrivee) || !pc.ordreArrivee.length) continue;
      const arr = pc.ordreArrivee.flatMap((x) => (Array.isArray(x) ? x : [x]));
      const s = c.synthese || [], w = arr[0], r = s.indexOf(w);
      const multi = arr.length >= 4 && arr.slice(0, 4).every((n) => s.includes(n));
      const coeur = (c.choix || []).includes(w);
      // Super Pick 5 : les 5 premiers dans les 8 de notre synthèse
      const estPick = (pc.paris || []).some((x) => /PICK/.test(String(x.codePari || '')));
      let pk = estPick ? pick5Synthese(s.slice(0, 8), arr, []) : null;
      if (!(r >= 0 && r < 3) && !multi && !coeur && !pk) continue;
      let raps = [], brut = null;
      if (appels < 8 || pk) { appels++; brut = await cache(db, `rap-${d}-R${pr.numOfficiel}C${num}`, 120, () => get(`${BASE}/${d}/R${pr.numOfficiel}/C${num}/rapports-definitifs`)); raps = lireRapports(brut); }
      const sg = raps.find((x) => x.nom === 'Gagnant'), m4 = raps.find((x) => /multi en 4/i.test(x.nom));
      const lieu = `${re.hippodrome} ${c.course}`;
      if (coeur) out.push(`❤ ${lieu} : le ${w}, coup de cœur de Bruno, gagne${sg ? ' (' + eur(sg.euros) + ' le gagnant)' : ''} !`);
      else if (r >= 0 && r < 3) out.push(`${lieu} : le ${w}, ${rang(r)} de notre synthèse, gagne${sg ? ' (' + eur(sg.euros) + ' le gagnant)' : ''}`);
      if (multi) out.push(`${lieu} : les 4 premiers sont dans notre synthèse, Multi en 4${m4 ? ' à ' + eur(m4.euros) : ''}`);
      if (pk) {
        pk = pick5Synthese(s.slice(0, 8), arr, rapportsPick5(brut));
        out.push(`${lieu} : Super Pick 5, les 5 premiers sont dans les ${pk.n} premiers de notre synthèse${pk.gain ? ' : joué en ' + pk.n + ' chevaux (' + pk.lignes + ' ligne' + (pk.lignes > 1 ? 's' : '') + ' à 2 €, ' + eur(pk.mise) + '), il rapporte ' + eur(pk.gain) + ' (' + pk.type + ' ' + eur(pk.euros) + ' pour 1 €)' : ' (rapport en attente)'}`);
      }
    }
  }
  return out;
}

// Le bilan de la veille, d'après l'historique du fichier course par course
function bilanVeille(arch) {
  const L = (arch && arch.courses) || [];
  const auj = aujourdhui().split('/').reverse().join('-');
  const iso = (x) => String(x || '').split('/').reverse().join('-');
  const veille = L.map((c) => iso(c.d)).filter((x) => x < auj).sort().pop();
  if (!veille) return [];
  const J = L.filter((c) => iso(c.d) === veille);
  const g3 = J.filter((c) => { const r = c.s.indexOf(c.a[0]); return r >= 0 && r < 3; }).length;
  const m4 = J.filter((c) => c.a.length >= 4 && c.a.slice(0, 4).every((n) => c.s.includes(n)));
  const out = [`Hier (${veille.split('-').reverse().join('/')}) : le gagnant était dans nos 3 premiers ${g3} fois sur ${J.length} courses`];
  m4.sort((a, b) => (Number(b.m4) || 0) - (Number(a.m4) || 0)).slice(0, 4).forEach((c) => {
    out.push(`Hier, ${c.h} ${c.c} : les 4 premiers dans notre synthèse${Number(c.m4) > 0 ? ', Multi en 4 à ' + eur(Number(c.m4)) : ''}`);
  });
  return out;
}

// Ce que voit tout le monde : 3 premiers de la synthèse du Quinté+, arrivées, bandeau défilant
export async function onRequestGet({ env, waitUntil }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await preparer(db);
  // dead-heat : jours du concours restés ouverts et résultats déjà enregistrés de la course du 02/12/2026 (une seule fois)
  try { await initConcours(db); await rattraper(db, parisJour()); } catch (e) {}
  try { await reparerDeadHeat(db); } catch (e) {}
  try { await avancerRepart(db, 1); } catch (e) {} // simulation répartition simple gagnant : au plus toutes les 5 minutes
  try { const p = (async () => { const a = await avancerAnnuaire(db, 3); if (!a.traitees) await avancerDetails(db, 1); })(); if (waitUntil) waitUntil(p); else await p; } catch (e) {} // chevaux/pros à jour chaque jour, en arrière-plan : l'affichage n'attend pas (Bruno, 25/12/2026)
  try { await avancerHistorique(db, 1); } catch (e) {} // historique trot 2014-2025 : une course ancienne à la fois, au plus toutes les 30 s (25/12/2026)
  try { await avancerHistoriqueGalop(db, 1); } catch (e) {} // historique galop plat/obstacle 2014-2025 : même rythme, file séparée (26/12/2026)
  try { const p = avancerHistoriqueHippodromes(db, 10, 30000).catch(() => {}); if (waitUntil) waitUntil(p); else await p; } catch (e) {} // hippodromes 2014-2025 : 10 jours par visite au plus, en arrière-plan (27/12/2026)
  // annuaires étrangers (05/12/2026) : un pays à la fois, à tour de rôle chaque minute, une course par visite (quota Cloudflare)
  try { await menageCache(db); } catch (e) {}
  try { await avancerCotes(db); } catch (e) {}
  // Banc décisionnel privé (26/12/2026) : photos de cote à heures fixes et figement 30 min
  // avant le départ, aux visites du site ; rien n'en sort dans la réponse publique.
  try { await photographierCotes(db); } catch (e) {}
  try { await figerDecision(db); } catch (e) {}
  try { await avancerTest(db); } catch (e) {} // banc d'essai des jeux conseillés (administrateur) : conseils figés avant le départ, au plus toutes les 2 minutes // étude Jouer/Passer du Multi (12/12/2026) : cotes PMU du 01/11 au 11/12, une seule fois, au plus toutes les 15 s
  try { await avancerPcif(db); } catch (e) {} // étude Presse · Coef · Indice du Quinté+ : au plus toutes les 10 minutes (06/12/2026)
  { const P5 = ['SE', 'FI', 'NO', 'DK', 'BE', 'DE', 'NL', 'HK'][Math.floor(Date.now() / 60000) % 8];
    try { await avancerInt(db, P5, 1); } catch (e) {}
    try { await preparerSyntheses(db, P5, 1); } catch (e) {} // synthèse N-TURF des courses à venir (05/12/2026)
    try { await avancerBilanInt(db, 1); } catch (e) {} // bilan des synthèses étrangères après l'arrivée
    try { await preparerStatFr(db, 1); } catch (e) {} // pronostic statistique des courses françaises (05/12/2026)
    try { await avancerStatFr(db, 1); } catch (e) {} // et son bilan après l'arrivée
  }
  try { await basculerCpcDuJour(db); } catch (e) { /* bascule au prochain passage */ }
  const q = await lireContenu(db, 'quinte');
  const cpc = await cpcAvecCoeurs(db, 'cpc', 'coeurs');
  const arrivees = [];
  if (cpc && Array.isArray(cpc.reunions)) {
    for (const re of cpc.reunions) for (const c of re.courses || []) {
      if (c.arrivee && c.arrivee.length) arrivees.push({ hippodrome: re.hippodrome, course: c.course, arrivee: c.arrivee.slice(0, 4) });
    }
  }
  const reunionsJour = cpc && Array.isArray(cpc.reunions) ? cpc.reunions.map((r) => ({ hippodrome: r.hippodrome, brut: r.brut || r.hippodrome, nom: r.nom || '' })) : [];
  const dateCpc = cpc ? cpc.date : '';
  // Chevaux de notre synthèse arrivés dans les 4 premiers, pour les courses déjà courues seulement (jamais avant la course)
  const cites = {};
  try {
    if (cpc && Array.isArray(cpc.reunions) && /^\d{2}\/\d{2}\/\d{4}$/.test(cpc.date || '')) {
      const d = cpc.date.replace(/\//g, '');
      const prog = await cache(db, 'prog-' + d, 60, () => get(`${BASE}/${d}`));
      const reus = (prog && prog.programme && prog.programme.reunions) || [];
      for (const re of cpc.reunions) {
        const h = norm(re.brut || re.hippodrome);
        const pr = trouverReunion(reus, h);
        for (const c of re.courses || []) {
          const num = parseInt(String(c.course).replace(/\D/g, ''), 10);
          const pc = pr && (pr.courses || []).find((x) => x.numOrdre === num);
          const arr = (pc && Array.isArray(pc.ordreArrivee) ? pc.ordreArrivee.flatMap((x) => (Array.isArray(x) ? x : [x])) : (c.arrivee || [])).slice(0, 4).map(Number);
          if (arr.length) cites[re.hippodrome + '|C' + num] = arr.filter((n) => (c.synthese || []).map(Number).includes(n));
        }
      }
    }
  } catch (e) {}

  // Bandeau : calculé au plus une fois par minute
  let bandeau = [];
  try {
    bandeau = await cache(db, 'bandeau', 60, async () => {
      const b = [];
      // Arrivée du Quinté+ : celle du jour dès qu'elle est connue (PMU), sinon la dernière courue
      try {
        await initConcours(db);
        const auj = parisJour();
        try { await calculerSiPret(db, auj); } catch (e) {}
        // la veille : on va chercher son arrivée au PMU si elle n'est pas encore enregistrée
        const veille = new Date(Date.parse(auj + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
        try { const v = await db.prepare('SELECT arrivee FROM concours_jours WHERE date = ?').bind(veille).first(); if (!v || JSON.parse(v.arrivee || '[]').length < 3) await courseDuJour(db, veille); } catch (e) {}
        const cj = await db.prepare("SELECT date, arrivee, groupes FROM concours_jours WHERE date <= ? AND arrivee IS NOT NULL AND length(arrivee) > 4 ORDER BY date DESC LIMIT 1").bind(auj).first();
        const arr = cj ? JSON.parse(cj.arrivee || '[]').slice(0, 5) : [];
        let dq = null, syn = [], Q = null;
        if (arr.length >= 3) { dq = cj.date; Q = await lireContenu(db, 'quinte-' + dq); syn = (Q && Q.synthese) || []; }
        else if (q && q.arrivee && q.arrivee.length && /^\d{2}\/\d{2}\/\d{4}$/.test(q.date || '')) { dq = q.date.split('/').reverse().join('-'); arr.push(...q.arrivee.slice(0, 5)); syn = q.synthese || []; Q = q; }
        if (dq) {
          const hier = new Date(Date.parse(auj + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
          const quand = dq === auj ? 'Quinté+ du jour' : dq === hier ? 'Hier, Quinté+ du ' + isoVersFr(dq) : 'Quinté+ du ' + isoVersFr(dq);
          let exq = ''; try { exq = exAequo(JSON.parse((cj && cj.groupes) || '[]')).map((x) => ` (${x.chevaux.map((n) => 'le ' + n).join(' et ')} à égalité pour la ${x.rang === 1 ? '1re' : x.rang + 'e'} place, dead-heat)`).join(''); } catch (e) {}
          b.push(`${quand} : arrivée ${arr.join(' - ')}${exq}`);
          const dans = syn.slice(0, 5).filter((n) => arr.includes(n));
          if (dans.length) b.push(`${quand} : ${dans.length} des 5 premiers de notre synthèse à l'arrivée (${dans.join(', ')})`);
          // Classement pondéré, Synthèse, Pronos Perso, puis les 3 tickets de l'Étude tickets : touchés, ordre ou désordre, avec le rapport
          try {
            const { raps, np, variantes } = await rapportsQuinte(db, dq, Q, { cache, get, BASE, detailCourse });
            for (const t of touchesClassements(Q, arr, raps, variantes)) b.push(`${quand} : ${t.titre === 'Pronos Perso' ? 'les Pronos Perso de Bruno' : t.titre === 'Synthèse' ? 'notre Synthèse' : 'notre Classement pondéré'}, ${texteTouches(t)}`);
            if (Q && Q.lignes && Array.isArray(Q.lignes.A) && Q.lignes.A.length) {
              for (const tk of fabriquerTickets(Q, np)) {
                const T = touchesTicket(tk.chevaux, arr, raps, variantes);
                if (T.length) b.push(`${quand} : Étude tickets, ticket T${tk.t} (${tk.chevaux.join(' ')}), ${texteTouchesTicket(T)}`);
              }
            }
            // 19/12/2026 : les tickets du Quinté+ du Ticket du jour (Choix Bruno…) qui ont gagné, avec gain et mise
            let tq = await lireContenu(db, 'tdq-' + dq);
            if (!tq || !tq.final) { try { await ticketsQuinte(db); } catch (e) {} tq = await lireContenu(db, 'tdq-' + dq); }
            for (const tk of (tq && tq.tickets) || []) if (tk.gagne > 0) b.push(`${quand} : ticket ${tk.auteur || 'N-TURF'}, ${tk.pari} gagnant ! ${eur(tk.gagne)} pour ${eur(tk.mise)} misés${(tk.detail || []).length ? ' (' + tk.detail.join(', ').replace(/1 × /g, '') + ')' : ''}`);
          } catch (e) {}
        }
      } catch (e) {}
      // Concours Quinté+ : calcul dès l'arrivée validée, puis le podium du jour dans le bandeau
      try {
        await initConcours(db); await calculerSiPret(db, parisJour());
        const dj = await dernierJourCalcule(db);
        if (dj) {
          const L = (await classementJour(db, dj)).filter((x) => !x.robot);
          if (L.length) b.push(`Concours Quinté+ du ${isoVersFr(dj)} : ` + L.slice(0, 3).map((x, i) => `${i + 1}${i ? 'e' : 'er'} ${x.pseudo} (${x.net >= 0 ? '+' : ''}${eur(x.net).replace(' €', ' fers')})`).join(', '));
        }
        // 28/12/2026 (Bruno) : un gros score au concours Quinté+ en tête du bandeau, pour donner envie de jouer,
        // automatique chaque jour (dès 1 000 fers gagnés, le jour même puis le lendemain comme score d'hier)
        const gs = await grosScoreJour(db, 'pro');
        if (gs) b.unshift(`!!🔥 GROS SCORE au concours Quinté+ ${gs.quand} : ${gs.pseudo} a gagné ${eur(gs.gains).replace(',00', '').replace(' €', ' fers')} ! À vous de jouer pour faire mieux !`);
        // 28/12/2026 (Bruno) : flash spécial quand Bruno fait mieux que TCR et ALGO, pour faire bisquer
        // les autres et les pousser à jouer. Le résultat seulement, jamais la méthode ni la provenance.
        const fb = await flashBrunoJour(db);
        if (fb) b.unshift(`!!⚡ FLASH SPÉCIAL : Bruno fait mieux que TCR et ALGO ${fb.quand} ! ${eur(fb.gains).replace(',00', '').replace(' €', ' fers')} gagnés au concours Quinté+, contre ${eur(fb.tcr).replace(',00', '').replace(' €', ' fers')} pour TCR et ${eur(fb.algo).replace(',00', '').replace(' €', ' fers')} pour ALGO. À vous de jouer pour faire mieux !`);
      } catch (e) {}
      // Repérés de Fanny : ses gagnants et ses couplés gagnants du jour
      try {
        const f = await resultatsFanny(db, await lireContenu(db, 'fanny'));
        if (f && f.date === aujourdhui()) for (const l of f.lignes || []) {
          if (l.gagnant) b.push(`Fanny, ${l.h} C${l.c} : le ${l.gagnant.n}${l.gagnant.nom ? ' ' + l.gagnant.nom : ''} gagne${l.gagnant.euros ? ' (' + eur(l.gagnant.euros) + ' le gagnant)' : ''}`);
          if (l.cg) b.push(`Fanny, ${l.h} C${l.c} : couplé gagnant${l.cg.euros ? ' à ' + eur(l.cg.euros) : ''}`);
        }
      } catch (e) {}
      // 19/12/2026 : le Ticket du jour de Bruno (cheval du jour, reports, tickets sur d'autres courses) : chaque jeu gagnant du jour
      try {
        const auj = parisJour(), T = await lireContenu(db, 'tickets-' + auj);
        const X = T && T.extras ? await extrasResultats(db, auj, T.extras) : null;
        if (X) {
          const k = X.cheval, rk = k && k.resultat;
          if (rk && !rk.np && ((rk.gagne || 0) + (rk.place || 0)) > 0) b.push(`Ticket de Bruno, cheval du jour : le ${k.n}${k.nom ? ' ' + k.nom : ''} ${rk.rang === 1 ? 'gagne' : 'est placé'}${k.hippodrome ? ' (' + k.hippodrome + ' C' + k.c + ')' : ''}, ${eur((rk.gagne || 0) + (rk.place || 0))} pour ${eur(rk.mise || 2)} misés`);
          for (const p of X.reports || []) { const r = p.resultat; if (r && r.gagne > 0) b.push(`Ticket de Bruno, report ${p.n1}${p.nom1 ? ' ' + p.nom1 : ''} sur ${p.n2}${p.nom2 ? ' ' + p.nom2 : ''} : gagnant, ${eur(r.gagne)} pour ${eur(r.mise)} misés`); }
          const FORM = { reduit: 'champ réduit', champ: 'champ total', combine: 'combiné', libre: 'champ libre', positions: 'champ réduit', ligne: 'unitaire' };
          for (const t of X.autres || []) {
            const r = t.resultat; if (!r || !(r.gagne > 0)) continue;
            const spec = Array.isArray(t.spec) && t.spec.length ? ' ' + t.spec.join('-') : '';
            const ass = (t.associes || []).length ? ' avec ' + t.associes.join('-') : '';
            b.push(`Ticket de Bruno, ${t.hippodrome || 'R' + t.r} C${t.c} : ${t.pari} ${FORM[t.formule] || ''}${spec}${ass} gagnant ! ${eur(r.gagne)} pour ${eur(r.mise)} misés`);
          }
        }
      } catch (e) {}
      let jour = [];
      try { jour = await touchesDuJour(db, cpc); } catch (e) { jour = []; }
      b.push(...jour);
      if (!jour.length) b.push(...bilanVeille(await lireContenu(db, 'cpc_archive')));
      // simulation répartition simple gagnant : bilan des réunions terminées du jour (sinon celui de la veille)
      try { b.push(...await lignesBandeau(db)); } catch (e) {}
      b.push('N-TURF : pronostics Quinté+ et course par course, mises et résultats en toute transparence');
      // Appel au concours, en rouge (« !! » devant = affiché en rouge), au début et à la fin du bandeau
      const pub = '!!🏆 CONCOURS QUINTÉ+ GRATUIT : saurez-vous battre TCR, ALGO, PERSO et les pronostics du site ? Faites votre prono avant le départ, le podium vous attend !';
      b.unshift(pub); b.push(pub);
      return b;
    });
  } catch (e) { bandeau = ['N-TURF : pronostics Quinté+ et course par course, mises et résultats en toute transparence']; }

  // Flash spécial de la page des pronostics (28/12/2026) : calculé à chaque appel, jamais périmé
  let flashBruno = null;
  try { await initConcours(db); flashBruno = await flashBrunoJour(db); } catch (e) {}
  // Le soir, une fois le Quinté du jour couru, l'accueil montre celui de
  // demain déjà déposé (29/12/2026, Bruno), comme la page Pronos Quinté+.
  let qAff = q;
  try { qAff = (await quinteAAfficher(db)) || q; } catch (e) { /* on sert le Quinté en ligne */ }
  if (!qAff) return json({ quinte: null, bandeau, flashBruno, arrivees, reunionsJour, dateCpc, cites });
  return json({
    quinte: { date: qAff.date, discipline: qAff.discipline, partants: qAff.partants, top3: (qAff.synthese || []).slice(0, 3), arrivee: qAff.arrivee || [] },
    bandeau, flashBruno, arrivees, reunionsJour, dateCpc, cites, maj: qAff.maj,
  });
}
