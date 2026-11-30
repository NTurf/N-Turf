// Ce qu'ont touché les trois classements sous le tableau de saisie du Quinté+ (Classement pondéré, Synthèse, Pronos Perso).
// Les k premiers de l'arrivée sont tous dans le classement (ses 8 chevaux) :
//   - cités dans le classement dans le même ordre qu'à l'arrivée → Tiercé / Quarté+ / Quinté+ ordre
//   - sinon → désordre
// Exemple du 30/11/2026 : Pronos Perso 15 13 10 5 14 17 8 11 ; les 4 premiers 15, 10, 14, 17 y sont cités dans cet ordre = Quarté+ ordre.
// Même calcul dans quinte.js (page du Quinté) : garder les deux identiques.
export const CLASSEMENTS = [['pondere', 'Classement pondéré'], ['synthese', 'Synthèse'], ['perso', 'Pronos Perso']];
const JEUX = [[5, 'Quinté+', 'Quinté'], [4, 'Quarté+', 'Quarté'], [3, 'Tiercé', 'Tiercé']];
const cle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// raps : [{ nom, euros }] (noms du fichier « Quarté ordre » ou du PMU « Quarté+ ordre » : les deux conviennent)
export function rapportDe(raps, jeu, ordre) {
  const k = cle(jeu + (ordre ? 'ordre' : 'desordre'));
  const r = (raps || []).find((x) => cle(x.nom) === k);
  return r && Number(r.euros) > 0 ? Number(r.euros) : null;
}
export function touchesListe(liste, arr, raps) {
  const L = (liste || []).map(Number), A = (arr || []).map(Number), out = [];
  for (const [k, jeu, court] of JEUX) {
    if (A.length < k || L.length < k) continue;
    const top = A.slice(0, k);
    if (!top.every((n) => L.includes(n))) continue;
    const pos = top.map((n) => L.indexOf(n)), ordre = pos.every((v, i) => !i || v > pos[i - 1]);
    out.push({ k, jeu, ordre, euros: rapportDe(raps, court, ordre) });
  }
  return out;
}
export function touchesClassements(Q, arr, raps) {
  const out = [];
  for (const [cleL, titre] of CLASSEMENTS) {
    const t = touchesListe(Q && Q[cleL], arr, raps);
    if (t.length) out.push({ cle: cleL, titre, touches: t });
  }
  return out;
}
const eur = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
export function texteTouches(t) {
  return t.touches.map((x) => `${x.jeu} ${x.ordre ? 'dans l\'ordre' : 'dans le désordre'}${x.euros ? ' (' + eur(x.euros) + ' pour 1 €)' : ''}`).join(', ');
}

// ---------- Études tickets (3 tickets de 6 du tableau, joués en combiné) ----------
// Les k premiers de l'arrivée dans le ticket : Tiercé (3), Quarté+ et Multi (4), Quinté+ (5) ;
// dans l'ordre si le ticket, lu de gauche à droite, les cite dans l'ordre d'arrivée (même règle que les classements).
export function touchesTicket(chevaux, arr, raps) {
  const L = (chevaux || []).map(Number), A = (arr || []).map(Number), out = [];
  for (const [k, jeu, court] of JEUX) {
    if (A.length < k) continue;
    const top = A.slice(0, k);
    if (!top.every((n) => L.includes(n))) continue;
    const pos = top.map((n) => L.indexOf(n)), ordre = pos.every((v, i) => !i || v > pos[i - 1]);
    out.push({ k, jeu, ordre, euros: rapportDe(raps, court, ordre) });
    if (k === 4) { const m = (raps || []).find((x) => cle(x.nom) === 'multien' + L.length && Number(x.euros) > 0); out.push({ k, jeu: 'Multi en ' + L.length, multi: true, euros: m ? Number(m.euros) : null }); }
  }
  return out;
}
export function texteTouchesTicket(T) {
  return T.map((x) => x.multi ? `${x.jeu}${x.euros ? ' (' + eur(x.euros) + ')' : ''}` : `${x.jeu} ${x.ordre ? 'dans l\'ordre' : 'dans le désordre'}${x.euros ? ' (' + eur(x.euros) + ' pour 1 €)' : ''}`).join(', ');
}

// Rapports du Quinté+ d'un jour (AAAA-MM-JJ) : ceux du fichier publié, complétés par ceux du PMU, + les non-partants
export async function rapportsQuinte(db, dq, Q, pmu) {
  let raps = Q && Q.rapports ? Object.keys(Q.rapports).map((k) => ({ nom: k, euros: Q.rapports[k] })) : [];
  let np = [], arrivee = [], partants = 0;
  try {
    const d = dq.slice(8, 10) + dq.slice(5, 7) + dq.slice(0, 4);
    const prog = await pmu.cache(db, 'prog-' + d, 60, () => pmu.get(`${pmu.BASE}/${d}`));
    for (const r of (prog && prog.programme && prog.programme.reunions) || []) for (const c of r.courses || []) {
      if ((c.paris || []).some((p) => p.codePari === 'QUINTE_PLUS')) {
        const det = await pmu.detailCourse(db, d, r.numOfficiel, c);
        raps = raps.concat(det.rapports || []);
        np = (det.partants || []).filter((p) => p.np).map((p) => p.n);
        arrivee = det.arrivee || []; partants = (det.partants || []).filter((p) => !p.np).length;
      }
    }
  } catch (e) {}
  return { raps, np, arrivee, partants };
}
