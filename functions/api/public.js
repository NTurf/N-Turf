import { json, initDb, lireContenu, noDb } from '../_auth.js';
import { BASE, norm, cache, get, preparer, lireRapports, trouverReunion, detailCourse } from '../_pmu.js';
import { resultatsFanny } from '../_fanny.js';
import { cpcAvecCoeurs } from '../_coeurs.js';
import { touchesClassements, texteTouches } from '../_touches_quinte.js';
import { initConcours, calculerSiPret, courseDuJour, parisJour, dernierJourCalcule, classementJour, isoVersFr } from '../_concours.js';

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
      const arr = pc.ordreArrivee.map((x) => Array.isArray(x) ? x[0] : x);
      const s = c.synthese || [], w = arr[0], r = s.indexOf(w);
      const multi = arr.length >= 4 && arr.slice(0, 4).every((n) => s.includes(n));
      const coeur = (c.choix || []).includes(w);
      if (!(r >= 0 && r < 3) && !multi && !coeur) continue;
      let raps = [];
      if (appels < 8) { appels++; raps = lireRapports(await cache(db, `rap-${d}-R${pr.numOfficiel}C${num}`, 120, () => get(`${BASE}/${d}/R${pr.numOfficiel}/C${num}/rapports-definitifs`))); }
      const sg = raps.find((x) => x.nom === 'Gagnant'), m4 = raps.find((x) => /multi en 4/i.test(x.nom));
      const lieu = `${re.hippodrome} ${c.course}`;
      if (coeur) out.push(`❤ ${lieu} : le ${w}, coup de cœur de Bruno, gagne${sg ? ' (' + eur(sg.euros) + ' le gagnant)' : ''} !`);
      else if (r >= 0 && r < 3) out.push(`${lieu} : le ${w}, ${rang(r)} de notre synthèse, gagne${sg ? ' (' + eur(sg.euros) + ' le gagnant)' : ''}`);
      if (multi) out.push(`${lieu} : les 4 premiers sont dans notre synthèse, Multi en 4${m4 ? ' à ' + eur(m4.euros) : ''}`);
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
export async function onRequestGet({ env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await preparer(db);
  const q = await lireContenu(db, 'quinte');
  const cpc = await cpcAvecCoeurs(db, 'cpc', 'coeurs');
  const arrivees = [];
  if (cpc && Array.isArray(cpc.reunions)) {
    for (const re of cpc.reunions) for (const c of re.courses || []) {
      if (c.arrivee && c.arrivee.length) arrivees.push({ hippodrome: re.hippodrome, course: c.course, arrivee: c.arrivee.slice(0, 4) });
    }
  }
  const reunionsJour = cpc && Array.isArray(cpc.reunions) ? cpc.reunions.map((r) => ({ hippodrome: r.hippodrome, brut: r.brut || r.hippodrome })) : [];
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
          const arr = (pc && Array.isArray(pc.ordreArrivee) ? pc.ordreArrivee.map((x) => (Array.isArray(x) ? x[0] : x)) : (c.arrivee || [])).slice(0, 4).map(Number);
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
        const cj = await db.prepare("SELECT date, arrivee FROM concours_jours WHERE date <= ? AND arrivee IS NOT NULL AND length(arrivee) > 4 ORDER BY date DESC LIMIT 1").bind(auj).first();
        const arr = cj ? JSON.parse(cj.arrivee || '[]').slice(0, 5) : [];
        let dq = null, syn = [], Q = null;
        if (arr.length >= 3) { dq = cj.date; Q = await lireContenu(db, 'quinte-' + dq); syn = (Q && Q.synthese) || []; }
        else if (q && q.arrivee && q.arrivee.length && /^\d{2}\/\d{2}\/\d{4}$/.test(q.date || '')) { dq = q.date.split('/').reverse().join('-'); arr.push(...q.arrivee.slice(0, 5)); syn = q.synthese || []; Q = q; }
        if (dq) {
          const hier = new Date(Date.parse(auj + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
          const quand = dq === auj ? 'Quinté+ du jour' : dq === hier ? 'Hier, Quinté+ du ' + isoVersFr(dq) : 'Quinté+ du ' + isoVersFr(dq);
          b.push(`${quand} : arrivée ${arr.join(' - ')}`);
          const dans = syn.slice(0, 5).filter((n) => arr.includes(n));
          if (dans.length) b.push(`${quand} : ${dans.length} des 5 premiers de notre synthèse à l'arrivée (${dans.join(', ')})`);
          // Classement pondéré, Synthèse, Pronos Perso : Tiercé / Quarté+ / Quinté+ touchés, ordre ou désordre, avec le rapport
          try {
            let raps = Q && Q.rapports ? Object.keys(Q.rapports).map((k) => ({ nom: k, euros: Q.rapports[k] })) : [];
            let T = touchesClassements(Q, arr, raps);
            if (T.some((t) => t.touches.some((x) => !x.euros))) {
              const d = dq.slice(8, 10) + dq.slice(5, 7) + dq.slice(0, 4);
              const prog = await cache(db, 'prog-' + d, 60, () => get(`${BASE}/${d}`));
              for (const r of (prog && prog.programme && prog.programme.reunions) || []) for (const c of r.courses || []) {
                if ((c.paris || []).some((p) => p.codePari === 'QUINTE_PLUS')) { const det = await detailCourse(db, d, r.numOfficiel, c); raps = raps.concat(det.rapports || []); }
              }
              T = touchesClassements(Q, arr, raps);
            }
            for (const t of T) b.push(`${quand} : ${t.titre === 'Pronos Perso' ? 'les Pronos Perso de Bruno' : t.titre === 'Synthèse' ? 'notre Synthèse' : 'notre Classement pondéré'}, ${texteTouches(t)}`);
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
      } catch (e) {}
      // Repérés de Fanny : ses gagnants et ses couplés gagnants du jour
      try {
        const f = await resultatsFanny(db, await lireContenu(db, 'fanny'));
        if (f && f.date === aujourdhui()) for (const l of f.lignes || []) {
          if (l.gagnant) b.push(`Fanny, ${l.h} C${l.c} : le ${l.gagnant.n}${l.gagnant.nom ? ' ' + l.gagnant.nom : ''} gagne${l.gagnant.euros ? ' (' + eur(l.gagnant.euros) + ' le gagnant)' : ''}`);
          if (l.cg) b.push(`Fanny, ${l.h} C${l.c} : couplé gagnant${l.cg.euros ? ' à ' + eur(l.cg.euros) : ''}`);
        }
      } catch (e) {}
      let jour = [];
      try { jour = await touchesDuJour(db, cpc); } catch (e) { jour = []; }
      b.push(...jour);
      if (!jour.length) b.push(...bilanVeille(await lireContenu(db, 'cpc_archive')));
      b.push('N-TURF : pronostics Quinté+ et course par course, mises et résultats en toute transparence');
      // Appel au concours, en rouge (« !! » devant = affiché en rouge), au début et à la fin du bandeau
      const pub = '!!🏆 CONCOURS QUINTÉ+ GRATUIT : saurez-vous battre TCR, ALGO, PERSO et les pronostics du site ? Faites votre prono avant le départ, le podium vous attend !';
      b.unshift(pub); b.push(pub);
      return b;
    });
  } catch (e) { bandeau = ['N-TURF : pronostics Quinté+ et course par course, mises et résultats en toute transparence']; }

  if (!q) return json({ quinte: null, bandeau, arrivees, reunionsJour, dateCpc, cites });
  return json({
    quinte: { date: q.date, discipline: q.discipline, partants: q.partants, top3: (q.synthese || []).slice(0, 3), arrivee: q.arrivee || [] },
    bandeau, arrivees, reunionsJour, dateCpc, cites, maj: q.maj,
  });
}
