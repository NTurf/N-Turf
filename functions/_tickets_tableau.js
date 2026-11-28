// ÉTUDES TICKETS — « Tickets Tableau » : 10 tickets de 6 chevaux faits uniquement avec le tableau
// Ligne A, B, C, D (8 colonnes de 4 chevaux) et le Classement pondéré du fichier N-Turf publié.
// Même règle que la page « Tickets Tableau » du fichier (Module45) :
//  - 3 tickets colonnes 1-2, 3 tickets colonnes 3-4, 2 tickets colonnes 5-6, 2 tickets colonnes 7-8 ;
//  - base = le cheval le plus cité dans les 2 colonnes (à égalité : le premier lu, colonne de gauche A→D puis droite A→D),
//    présente sur chaque ticket de la paire ;
//  - les 5 autres places : les autres chevaux des 2 colonnes (les plus cités d'abord), puis le Classement pondéré,
//    en tournant ; un ticket déjà fait (mêmes 6 chevaux) est décalé d'un cran ;
//  - non-partants retirés.

const REPART = [3, 3, 2, 2];

// arrondi « au pair » (comme Excel VBA) : 4,5 → 4 ; 5,5 → 6
function arrondi(x) {
  const b = Math.floor(x), f = x - b;
  if (Math.abs(f - 0.5) < 1e-7) return b % 2 === 0 ? b : b + 1;
  return f > 0.5 ? b + 1 : b;
}

function poolPaire(T, pond, p) {
  // T[ligne 0..3][colonne 0..7], 0 = case vide
  const seq = [];
  for (const c of [2 * p, 2 * p + 1]) for (let r = 0; r < 4; r++) seq.push(T[r][c]);
  const ordre = [], nb = new Map();
  for (const x of seq) { if (!x) continue; if (!nb.has(x)) { ordre.push(x); nb.set(x, 0); } nb.set(x, nb.get(x) + 1); }
  const pool = ordre.slice().sort((a, b) => nb.get(b) - nb.get(a)); // tri stable : à égalité, ordre de lecture
  for (const x of pond) if (x && !pool.includes(x)) pool.push(x);
  for (let q = 1; pool.length < 6 && q < 4; q++) {
    const c = (2 * p + 2 * q) % 8;
    for (let r = 0; r < 4 && pool.length < 6; r++) { const x = T[r][c]; if (x && !pool.includes(x)) pool.push(x); }
  }
  return pool;
}

export function fabriquerTickets(lignes, pondere, nonPartants) {
  const np = new Set((nonPartants || []).map(Number));
  const net = (x) => { const n = Number(x); return Number.isInteger(n) && n > 0 && !np.has(n) ? n : 0; };
  const T = ['A', 'B', 'C', 'D'].map((L) => { const a = (lignes && lignes[L]) || []; const out = []; for (let c = 0; c < 8; c++) out.push(net(a[c])); return out; });
  if (!T[0][0]) return [];
  const pond = (pondere || []).slice(0, 8).map(net);
  const faits = [], tickets = [];
  for (let p = 0; p < 4; p++) {
    const pool = poolPaire(T, pond, p);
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
      if (!deja && tickets.length < 10) { faits.push(cle); tickets.push({ t: tickets.length + 1, colonnes: (2 * p + 1) + ' et ' + (2 * p + 2), chevaux: ln }); }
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
