// Fiche cheval commune (11/12/2026, Bruno) : un seul modèle pour tout le site — Ticket de Bruno, Hippodrome,
// Repérés de Fanny, Vitrine des pronostiqueurs. Le haut de la fiche (numéro, musique, driver, entraîneur,
// propriétaire, gains, record…) vient du programme PMU ; le pronostiqueur écrit, s'il le veut, son statut,
// son commentaire, le « Pour » et le « Contre ». Les jeux, bilans et statistiques de chaque rubrique ne changent pas.
import { BASE, cache, get } from './_pmu.js';

let pret = false;
export async function prepFc(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fc_fiches (qui TEXT NOT NULL, jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, n INTEGER NOT NULL,
      nom TEXT, statut TEXT, com TEXT, pour TEXT, contre TEXT, auteur_id INTEGER NOT NULL, maj TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (qui, jour, r, c, n))`),
    db.prepare('CREATE INDEX IF NOT EXISTS fc_jour ON fc_fiches (jour, qui)'),
  ]);
  pret = true;
}

export const STATUTS = ['base', 'chance', 'outsider', 'ecarte'];
export const MAX = { com: 1500, pour: 600, contre: 600 };

// Éditeur simplifié : seuls gras, italique, souligné, listes et retours à la ligne sont gardés ;
// tout le reste (styles collés depuis Word, liens, scripts…) est retiré.
export function nettoyer(html, max) {
  let s = String(html || '');
  s = s.replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<\s*(\/?)\s*(strong)\b[^>]*>/gi, '<$1b>').replace(/<\s*(\/?)\s*(em)\b[^>]*>/gi, '<$1i>');
  s = s.replace(/<\s*(div|p)\b[^>]*>/gi, '<br>').replace(/<\s*\/\s*(div|p)\s*>/gi, '');
  s = s.replace(/<\s*(\/?)\s*([a-z0-9]+)\b[^>]*>/gi, (m, f, t) => {
    t = t.toLowerCase();
    if (t === 'br') return '<br>';
    return ['b', 'i', 'u', 'ul', 'ol', 'li'].includes(t) ? '<' + f + t + '>' : '';
  });
  s = s.replace(/&nbsp;/g, ' ').replace(/(<br>\s*){3,}/g, '<br><br>').replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');
  // un texte sans balise : < et > restent du texte
  s = s.replace(/<(?!\/?(b|i|u|ul|ol|li|br)>)/g, '&lt;');
  if (s.replace(/<[^>]+>/g, '').length > max) return null;
  return s;
}

const pmuJour = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const SEXE = { MALES: 'Mâle', FEMELLES: 'Femelle', HONGRES: 'Hongre' };
const rec = (ms) => { if (!ms) return ''; const t = Math.round(ms / 100) / 10, m = Math.floor(t / 60), s = t - m * 60; return m + "'" + String(Math.floor(s)).padStart(2, '0') + '"' + Math.round((s % 1) * 10); };

// Informations PMU d'une course, réduites à ce que montre la fiche (gardées 30 min pour ne pas relire le programme complet)
export async function infosCourse(db, jour, R, C) {
  if (!(R > 0 && R < 1000 && C > 0)) return null;
  const d = pmuJour(jour);
  return cache(db, `fc2-${d}-R${R}C${C}`, 1800, async () => {
    const prog = await cache(db, 'prog-' + d, 600, () => get(`${BASE}/${d}`));
    const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === R);
    const c = reu && (reu.courses || []).find((x) => x.numOrdre === C);
    if (!c) return null;
    const parts = await cache(db, `part-${d}-R${R}C${C}`, 600, () => get(`${BASE}/${d}/R${R}/C${C}/participants`));
    const P = {};
    ((parts && parts.participants) || []).forEach((p) => {
      const g = p.gainsParticipant || {};
      P[p.numPmu] = {
        n: p.numPmu, nom: p.nom || '', sexe: SEXE[p.sexe] || '', age: p.age || null, monte: p.driver || '', entr: p.entraineur || '', prop: p.proprietaire || '',
        mus: p.musique || '', gains: g.gainsCarriere ? Math.round(g.gainsCarriere / 100) : null, nc: p.nombreCourses || 0, nv: p.nombreVictoires || 0, np2: p.nombrePlaces || 0,
        rec: rec(p.reductionKilometrique), casaque: p.urlCasaque || '', nonp: p.statut === 'NON_PARTANT', cote: (p.dernierRapportDirect && p.dernierRapportDirect.rapport) || null,
      };
    });
    return { hippo: (reu.hippodrome && (reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong)) || 'R' + R, libelle: c.libelle || '', heure: c.heureDepart || null,
      discipline: c.discipline || '', specialite: c.specialite || '', distance: c.distance || null, allocation: c.montantPrix || null, corde: c.corde || '', partantsN: Object.values(P).filter((x) => !x.nonp).length, conditions: String(c.conditions || '').slice(0, 600), galop: !/ATTELE|MONTE|TROT/i.test(c.discipline || ''), partants: P };
  });
}

// « Choix de Bruno » → bruno, « Choix Hippodrome » → hippodrome
export const slugSig = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^choix\s+(de\s+|d['\u2019])?/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Les rubriques où ce membre peut écrire ses fiches cheval
export async function espaces(db, u) {
  if (!u) return [];
  const L = [], ajout = (qui, nom) => { if (!L.some((x) => x.qui === qui)) L.push({ qui, nom }); };
  const adm = u.role === 'admin';
  let sig = null;
  try { const c = await db.prepare('SELECT signature FROM td_contributeurs WHERE user_id = ?').bind(u.id).first(); sig = c && c.signature; } catch (e) { sig = null; }
  if (adm) ajout('td:' + (slugSig(sig) || 'bruno'), 'Ticket de Bruno');
  else if (sig && u.publier) ajout('td:' + slugSig(sig), 'Ticket ' + sig.replace(/^choix\s+/i, 'de '));
  if (adm || u.hippo) ajout('td:hippodrome', 'Hippodrome');
  if (adm || u.fanny) ajout('fanny', 'Repérés de Fanny');
  ajout('v:' + u.id, 'Ma fiche de la Vitrine');
  return L;
}
