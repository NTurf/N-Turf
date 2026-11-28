// ÉTUDES TICKETS — 3 tickets de 6 chevaux faits uniquement avec le tableau du Quinté+ publié :
// Ligne A, B, C, D (8 colonnes), Classement pondéré, Synthèse et Pronos Perso = 7 lignes sur 8 colonnes.
// Même règle que la version « V3 3 tickets » de la page « Tickets Tableau » du fichier N-Turf (Module45) :
//  - 1 ticket par paire de colonnes : colonnes 1-2, 3-4 et 5-6 ;
//  - chaque paire est lue sur les 7 lignes (ligne par ligne) ; les chevaux sont classés du plus cité au moins cité,
//    à égalité celui de la ligne A passe devant, puis celui de la ligne C, puis l'ordre de lecture ;
//  - le ticket = les 6 premiers (le 1er est la base) ; moins de 6 chevaux : on complète avec la colonne suivante ;
//  - un ticket identique à un précédent (mêmes 6 chevaux) est décalé d'un cran ;
//  - non-partants retirés.

const REPART = [1, 1, 1, 0];

function arrondi(x) {
  const b = Math.floor(x), f = x - b;
  if (Math.abs(f - 0.5) < 1e-7) return b % 2 === 0 ? b : b + 1;
  return f > 0.5 ? b + 1 : b;
}

function poolPaire(G, p) {
  // G[ligne 0..6][colonne 0..7], 0 = case vide
  const c1 = 2 * p, c2 = 2 * p + 1, seq = [];
  for (let r = 0; r < 7; r++) seq.push(G[r][c1], G[r][c2]);
  const ordre = [], nb = new Map();
  for (const x of seq) { if (!x) continue; if (!nb.has(x)) { ordre.push(x); nb.set(x, 0); } nb.set(x, nb.get(x) + 1); }
  const cle = (x) => nb.get(x) * 100 + ((G[0][c1] === x || G[0][c2] === x) ? 10 : 0) + ((G[2][c1] === x || G[2][c2] === x) ? 1 : 0);
  const pool = ordre.slice().sort((a, b) => cle(b) - cle(a)); // tri stable : à égalité, ordre de lecture
  for (let q = 1; pool.length < 6 && q < 4; q++) {
    const c = (2 * p + 2 * q) % 8;
    for (let r = 0; r < 7 && pool.length < 6; r++) { const x = G[r][c]; if (x && !pool.includes(x)) pool.push(x); }
  }
  return pool;
}

// q = contenu « quinte » publié (lignes A-D, pondere, synthese, perso)
export function fabriquerTickets(q, nonPartants) {
  const np = new Set((nonPartants || []).map(Number));
  const net = (x) => { const n = Number(x); return Number.isInteger(n) && n > 0 && !np.has(n) ? n : 0; };
  const L = (q && q.lignes) || {};
  const rangs = [L.A, L.B, L.C, L.D, q && q.pondere, q && q.synthese, q && q.perso];
  const G = rangs.map((a) => { const out = []; for (let c = 0; c < 8; c++) out.push(net((a || [])[c])); return out; });
  if (!G[0][0]) return [];
  const faits = [], tickets = [];
  for (let p = 0; p < 4; p++) {
    if (!REPART[p]) continue;
    const pool = poolPaire(G, p);
    if (pool.length < 6) continue;
    const reste = pool.length - 1;
    for (let j = 0; j < REPART[p]; j++) {
      const s = reste > 5 ? arrondi(j * reste / REPART[p]) : 0;
      let ln = null, cle = null, deja = true;
      for (let essai = 0; essai < reste; essai++) {
        ln = [pool[0]];
        for (let i = 0; i < 5; i++) ln.push(pool[1 + ((s + essai + i) % reste)]);
        cle = ln.slice().sort((a, b) => a - b).join(',');
        deja = faits.includes(cle);
        if (!deja) break;
      }
      if (!deja) { faits.push(cle); tickets.push({ t: tickets.length + 1, colonnes: (2 * p + 1) + ' et ' + (2 * p + 2), chevaux: ln }); }
    }
  }
  return tickets;
}

// Ce que chaque ticket touche (joué en combiné, désordre) : 3 premiers = Tiercé, 4 = Quarté/Multi, 5 = Quinté.
// « ordre » = le ticket, lu de gauche à droite, donne ces premiers dans l'ordre.
export function resultatTickets(tickets, arrivee) {
  const A = (arrivee || []).map(Number).filter((n) => n > 0);
  if (A.length < 3) return null;
  return tickets.map((tk) => {
    let k = 0;
    while (k < A.length && k < 5 && tk.chevaux.includes(A[k])) k++;
    const ordre = (n) => { let prev = -1; for (let i = 0; i < n; i++) { const pos = tk.chevaux.indexOf(A[i]); if (pos <= prev) return false; prev = pos; } return true; };
    const jeux = [];
    if (k >= 3) jeux.push('Tiercé' + (ordre(3) ? ' (dans l\'ordre écrit)' : ''));
    if (k >= 4) jeux.push('Quarté+ et Multi' + (ordre(4) ? ' (Quarté dans l\'ordre écrit)' : ''));
    if (k >= 5) jeux.push('Quinté+' + (ordre(5) ? ' (dans l\'ordre écrit)' : ''));
    return { t: tk.t, nb: k, jeux };
  });
}
