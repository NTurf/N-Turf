// Coups de cœur saisis depuis l'Administration : ajoutés aux choix ❤ du fichier course par course
import { norm, memeHippo } from './_pmu.js';
import { lireContenu } from './_auth.js';

export function fusionCoeurs(cpc, coeurs) {
  if (!cpc || !Array.isArray(cpc.reunions) || !coeurs || coeurs.date !== cpc.date || !Array.isArray(coeurs.lignes)) return cpc;
  const out = JSON.parse(JSON.stringify(cpc));
  for (const l of coeurs.lignes) {
    const h = norm(l.h);
    // même hippodrome, même avec une petite faute dans le nom du fichier (« Laumagne » / « Lomagne »)
    const re = h && out.reunions.find((r) => memeHippo(r.brut || r.hippodrome, l.h) || memeHippo(r.hippodrome, l.h));
    if (!re) continue;
    const c = (re.courses || []).find((k) => parseInt(String(k.course).replace(/\D/g, ''), 10) === l.c);
    if (!c) continue;
    c.choix = (c.choix || []).concat(l.ch.filter((n) => !(c.choix || []).includes(n)));
  }
  return out;
}

// Le course par course du jour (ou d'une date) avec les coups de cœur ajoutés
export async function cpcAvecCoeurs(db, cleCpc, cleCoeurs) {
  const cpc = await lireContenu(db, cleCpc);
  if (!cpc) return cpc;
  return fusionCoeurs(cpc, await lireContenu(db, cleCoeurs));
}
