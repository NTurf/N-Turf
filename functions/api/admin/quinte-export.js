import { json, initDb, currentUser, peutPublier, noDb } from '../../_auth.js';
import { initQuinte, recalculerQuinte } from '../../_quinte.js';

// Export du fichier Quinté corrigé (Administration seulement), 25/12/2026 :
// le fichier de Bruno, reconnaissable : feuille « Saisie » en premier (tableau de
// saisie lignes A-D, Pondéré, Synthèse, Perso, citations, signal, croisements
// Rang+4, cotes actualisées, drivers), puis ses pages TCR / ALGO / PERSO,
// puis l'Archive corrigée et les partants (drivers, cotes). Valeurs corrigées
// recalculées depuis les lignes A-D, jamais le fichier technique d'avant.

const escXml = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const colNom = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = COLS[m] + s; i = Math.floor((i - 1) / 26); } return s; };

// Feuille = Map "A1" -> valeur (nombre ou texte). Dates en texte JJ/MM/AAAA comme sa saisie.
function feuilleXml(cells, largeurs) {
  const lignes = new Map();
  for (const [ref, v] of cells) {
    if (v === null || v === undefined || v === '') continue;
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!lignes.has(+m[2])) lignes.set(+m[2], []);
    lignes.get(+m[2]).push([ref, v]);
  }
  let cols = '';
  if (largeurs) cols = '<cols>' + largeurs.map((w, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
  let rows = '';
  for (const r of [...lignes.keys()].sort((a, b) => a - b)) {
    rows += `<row r="${r}">` + lignes.get(r).map(([ref, v]) =>
      typeof v === 'number' && isFinite(v)
        ? `<c r="${ref}"><v>${v}</v></c>`
        : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escXml(v)}</t></is></c>`).join('') + '</row>';
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rows}</sheetData></worksheet>`;
}

// ZIP sans compression (stored), suffisant pour un .xlsx.
const CRC_T = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (const b of buf) c = CRC_T[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(fichiers) {
  const enc = new TextEncoder(), morceaux = [], central = [];
  let offset = 0;
  for (const [nom, texte] of fichiers) {
    const nomB = enc.encode(nom), data = enc.encode(texte), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, nomB.length, true);
    morceaux.push(new Uint8Array(h.buffer), nomB, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, nomB.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), nomB);
    offset += 30 + nomB.length + data.length;
  }
  const tailleCentral = central.reduce((s, x) => s + x.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, fichiers.length, true);
  fin.setUint16(10, fichiers.length, true); fin.setUint32(12, tailleCentral, true);
  fin.setUint32(16, offset, true);
  const tout = [...morceaux, ...central, new Uint8Array(fin.buffer)];
  const out = new Uint8Array(tout.reduce((s, x) => s + x.length, 0));
  let p = 0; for (const x of tout) { out.set(x, p); p += x.length; }
  return out;
}

function xlsx(feuilles) { // [[nom, xml], ...]
  const types = feuilles.map((f, i) =>
    `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const sheets = feuilles.map((f, i) => `<sheet name="${escXml(f[0])}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const rels = feuilles.map((f, i) =>
    `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${types}</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`],
    ...feuilles.map((f, i) => [`xl/worksheets/sheet${i + 1}.xml`, f[1]]),
  ]);
}

const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const frDe = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : '');

// La feuille Saisie, même disposition que le fichier de Bruno, valeurs corrigées.
function feuilleSaisie(d, prive) {
  const c = new Map(), set = (ref, v) => c.set(ref, v);
  const rangee = (ligne, vals, de = 1) => nums(vals).forEach((n, i) => set(colNom(de + i) + ligne, n));
  const m = recalculerQuinte(JSON.parse(JSON.stringify(d)));
  set('A1', 'DATE'); set('B1', d.date || frDe(prive && prive.date));
  set('D1', 'Discipline'); set('E1', d.discipline || (prive && prive.course && prive.course.discipline) || '');
  if (prive && prive.course && prive.course.hippo) { set('G1', 'Hippodrome'); set('H1', prive.course.hippo); }
  set('D2', 'NbrPartant'); set('E2', d.partants || (prive && prive.course && prive.course.partants) || null);
  ['1er', '2emes', '3emes', '4emes', '5emes'].forEach((t, i) => set(colNom(13 + i) + '2', t));
  set('A3', 'Non Partants');
  const np = ((prive && prive.chevaux) || []).filter((x) => x.np).map((x) => x.n);
  rangee(3, np);
  rangee(3, d.arrivee, 13);
  const L = d.lignes || {};
  set('A4', 'ligneA'); rangee(4, L.A);
  set('A5', 'LigneB'); rangee(5, L.B);
  set('A6', 'LigneC'); rangee(6, L.C);
  set('A7', 'LigneD'); rangee(7, L.D);
  set('M6', 'Rapport'); set('N6', 'SimpleG'); set('O6', '1erSP'); set('P6', '2eSP'); set('Q6', '3eSP');
  set('N8', 'coupleG'); set('O8', '1couplep'); set('P8', '2 couplep'); set('Q8', '3 couplep');
  const rap = d.rapports || {};
  const poseRap = (ref, cle) => { if (rap[cle] !== undefined && rap[cle] !== null) set(ref, rap[cle]); };
  poseRap('N7', 'Simple gagnant'); poseRap('O7', 'Simple placé 1er'); poseRap('P7', 'Simple placé 2e'); poseRap('Q7', 'Simple placé 3e');
  poseRap('N9', 'Couplé gagnant'); poseRap('O9', 'Couplé placé 1-2'); poseRap('P9', 'Couplé placé 1-3'); poseRap('Q9', 'Couplé placé 2-3');
  set('A9', 'Classement Pondéré'); rangee(9, d.pondere);
  set('A10', 'Synthèse'); rangee(10, d.synthese);
  set('N10', 'Tiercé O'); set('P10', 'Tiercé D'); poseRap('O10', 'Tiercé ordre'); poseRap('Q10', 'Tiercé désordre');
  set('A11', 'Pronos Perso'); rangee(11, d.perso);
  set('N11', 'Quarté O'); set('P11', 'Quarté D'); set('R11', 'Bonus 3');
  poseRap('O11', 'Quarté ordre'); poseRap('Q11', 'Quarté désordre'); poseRap('S11', 'Quarté bonus 3');
  set('N12', 'Quinté O'); set('P12', 'QuintéD'); set('R12', 'Bonus 4'); set('T12', 'b3');
  poseRap('O12', 'Quinté ordre'); poseRap('Q12', 'Quinté désordre'); poseRap('S12', 'Quinté bonus 4'); poseRap('U12', 'Quinté bonus 3');
  set('A13', 'Cites 1 fois'); rangee(13, m.citations.une);
  set('N13', '2sur4'); set('P13', 'Multi'); poseRap('O13', '2 sur 4'); poseRap('Q13', 'Multi');
  set('A14', 'Signal LA+LC'); rangee(14, m.signal);
  set('A15', 'Doublons (2x)'); rangee(15, m.citations.doublons);
  set('A16', '3x ou plus');
  m.citations.plus.forEach((x, i) => set(colNom(1 + i) + '16', x.n + ' (' + x.fois + 'x)'));
  set('A17', 'LA et LB (les 2) ='); rangee(17, m.ab.liste); set('M17', 'Rang+4 :'); rangee(17, m.ab.rang4, 13);
  set('A18', 'LC et LD (les 2) ='); rangee(18, m.cd.liste); set('M18', 'Rang+4 :'); rangee(18, m.cd.rang4, 13);
  set('A19', 'Angles LA1/LA8/LD1/LD8');
  rangee(19, [L.A && L.A[0], L.A && L.A[7], L.D && L.D[0], L.D && L.D[7]].filter(Boolean));
  for (let i = 1; i <= 13; i++) set(colNom(i) + '20', i);
  set('A21', 'Tiercé Ch réduit '); rangee(21, d.communs && d.communs.tierce);
  // Cotes actualisées et drivers, alignés par numéro comme ses lignes 23-24.
  const chevaux = (prive && prive.chevaux) || [];
  const parNum = new Map(chevaux.map((x) => [x.n, x]));
  const maxN = Math.max(d.partants || 0, ...chevaux.map((x) => x.n), ...(d.cotes || []).map((x) => x.n), 14);
  set('A23', 'Cheval N°'); set('A24', 'Cote (Matin)'); set('A25', 'Cote (Midi)');
  set('A26', 'Cheval'); set('A27', 'Driver'); set('A28', 'Entraîneur');
  for (let n = 1; n <= maxN; n++) {
    const col = colNom(n), ch = parNum.get(n);
    set(col + '23', n);
    const coteFichier = (d.cotes || []).find((x) => x.n === n);
    if (coteFichier && coteFichier.cote > 0) set(col + '24', coteFichier.cote);
    if (ch && ch.cote > 0) set(col + '25', ch.cote);
    if (ch && ch.nom) set(col + '26', ch.nom);
    if (ch && ch.monte) set(col + '27', ch.monte);
    if (ch && ch.entr) set(col + '28', ch.entr);
  }
  return feuilleXml(c, [26, ...Array(25).fill(7)]);
}

function feuilleApproche(d, cle) {
  const c = new Map();
  c.set('A1', cle); c.set('B1', d.date || '');
  c.set('A22', 'Sélection');
  nums(d.approches && d.approches[cle] && d.approches[cle].selection)
    .forEach((n, i) => c.set(colNom(1 + i) + '22', n));
  return feuilleXml(c, [26, ...Array(16).fill(7)]);
}

// Archive : ses colonnes habituelles, valeurs corrigées, drivers/cotes en plus à droite.
const ARCHIVE_COLS = ['Date', 'Discipline', 'NbreCourse',
  ...['LA', 'LB', 'LC', 'LD', 'Pondere', 'Synthese', 'Perso'].flatMap((b) =>
    Array.from({ length: 8 }, (_, i) => b + (i + 1))),
  'Arrivee1', 'Arrivee2', 'Arrivee3', 'Arrivee4', 'Arrivee5',
  'Rap_SG', 'Rap_SP', 'Rap_SP2', 'Rap_SP3', 'Rap_CG', 'Rap_CG2', 'Rap_CG3', 'Rap_CG4',
  'Rap_CP1', 'Rap_CP2', 'Rap_CP3', 'Rap_CP4', 'Rap_CP5', 'Rap_CP6', 'Rap_CP7', 'Rap_CP8',
  ...Array.from({ length: 12 }, (_, i) => 'TCR_' + (i + 1)),
  ...Array.from({ length: 16 }, (_, i) => 'Algo_' + (i + 1)),
  'Nb_Partants', 'Esseule_LA_LC', 'Esseule_LB_LD', 'Signal_LA_LC', 'Doublons',
  'Triple_ou_plus', 'Croisement_LALB', 'Croisement_LCLD',
  ...Array.from({ length: 16 }, (_, i) => 'Cote_Matin_' + (i + 1)),
  'Bonus3_Quarte', 'Bonus4_Quinte', 'Bonus3_Quinte', 'Hippodrome', 'Drivers', 'Cotes_actualisees'];

function ligneArchive(d, prive) {
  const m = recalculerQuinte(JSON.parse(JSON.stringify(d)));
  const L = d.lignes || {}, rap = d.rapports || {};
  const serie = (a, n) => { const v = nums(a).slice(0, n); while (v.length < n) v.push(null); return v; };
  const chevaux = (prive && prive.chevaux) || [];
  const cotes = new Map((d.cotes || []).map((x) => [x.n, x.cote]));
  return [
    d.date || frDe(prive && prive.date), d.discipline || '', null,
    ...serie(L.A, 8), ...serie(L.B, 8), ...serie(L.C, 8), ...serie(L.D, 8),
    ...serie(d.pondere, 8), ...serie(d.synthese, 8), ...serie(d.perso, 8),
    ...serie(d.arrivee && d.arrivee.length ? d.arrivee : prive && prive.arrivee, 5),
    rap['Simple gagnant'] ?? null, rap['Simple placé 1er'] ?? null, rap['Simple placé 2e'] ?? null,
    rap['Simple placé 3e'] ?? null, rap['Couplé gagnant'] ?? null, rap['Couplé placé 1-2'] ?? null,
    rap['Couplé placé 1-3'] ?? null, rap['Couplé placé 2-3'] ?? null, rap['Tiercé ordre'] ?? null,
    rap['Tiercé désordre'] ?? null, rap['Quarté ordre'] ?? null, rap['Quarté désordre'] ?? null,
    rap['Quinté ordre'] ?? null, rap['Quinté désordre'] ?? null, rap['2 sur 4'] ?? null, rap['Multi'] ?? null,
    ...serie(d.approches && d.approches.TCR && d.approches.TCR.selection, 12),
    ...serie(d.approches && d.approches.ALGO && d.approches.ALGO.selection, 16),
    d.partants || null,
    m.esseuleFort.join('-'), m.esseuleFaible.join('-'), m.signal.join('-'),
    m.citations.doublons.join('-'),
    m.citations.plus.map((x) => x.n + '(' + x.fois + 'x)').join('-'),
    m.ab.rang4.join('-'), m.cd.rang4.join('-'),
    ...Array.from({ length: 16 }, (_, i) => cotes.get(i + 1) || null),
    rap['Quarté bonus 3'] ?? null, rap['Quinté bonus 4'] ?? null, rap['Quinté bonus 3'] ?? null,
    (prive && prive.course && prive.course.hippo) || '',
    chevaux.filter((x) => x.monte).map((x) => x.n + ':' + x.monte).join(' | '),
    chevaux.filter((x) => x.cote).map((x) => x.n + ':' + x.cote).join(' | '),
  ];
}

function feuilleTable(entetes, lignes, largeurs) {
  const c = new Map();
  entetes.forEach((h, i) => c.set(colNom(i) + '1', h));
  lignes.forEach((l, r) => l.forEach((v, i) => { if (v !== null && v !== undefined && v !== '') c.set(colNom(i) + (r + 2), v); }));
  return feuilleXml(c, largeurs);
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  await initQuinte(env.DB);
  const priveRows = ((await env.DB.prepare('SELECT date, data FROM quinte_prive ORDER BY date').all()).results) || [];
  const priveParDate = new Map(priveRows.map((r) => [r.date, JSON.parse(r.data)]));
  // Les saisies complètes vivent dans contenu (quinte-AAAA-MM-JJ, quinte, quinte_attente).
  const saisies = new Map();
  try {
    const rows = ((await env.DB.prepare(
      "SELECT cle, data FROM contenu WHERE cle LIKE 'quinte-%' OR cle IN ('quinte','quinte_attente')").all()).results) || [];
    for (const r of rows) {
      try {
        const d = JSON.parse(r.data), iso = isoDe(d.date);
        if (iso && d.lignes && nums(d.lignes.A).length) saisies.set(iso, d);
      } catch (e) { /* ligne illisible ignorée */ }
    }
  } catch (e) { /* contenu absent : on retombe sur le privé */ }
  for (const [iso, p] of priveParDate) if (!saisies.has(iso) && p.saisie) saisies.set(iso, p.saisie);
  const dates = [...saisies.keys()].sort();
  if (!dates.length) return json({ erreur: 'Aucune saisie Quinté en base : réimporte ton fichier, puis réexporte.' }, 404);
  const derniere = dates[dates.length - 1];
  const dJour = saisies.get(derniere);
  const feuilles = [
    ['Saisie', feuilleSaisie(dJour, priveParDate.get(derniere))],
    ['Page TCR', feuilleApproche(dJour, 'TCR')],
    ['Page ALGO', feuilleApproche(dJour, 'ALGO')],
    ['Page PERSO', feuilleApproche(dJour, 'PERSO')],
    ['Archive', feuilleTable(ARCHIVE_COLS,
      dates.map((iso) => ligneArchive(saisies.get(iso), priveParDate.get(iso))),
      [12, 12, 10, ...Array(ARCHIVE_COLS.length - 3).fill(9)])],
  ];
  const partants = [];
  for (const iso of dates) {
    const p = priveParDate.get(iso);
    for (const ch of (p && p.chevaux) || []) partants.push([
      frDe(iso), (p.course && p.course.hippo) || '', ch.n, ch.nom || '', ch.monte || '', ch.entr || '',
      ch.cote || null, ch.fer || '', ch.corde || null, ch.age || null, ch.sexe || '', ch.musique || '']);
  }
  if (partants.length) feuilles.push(['Partants', feuilleTable(
    ['Date', 'Hippodrome', 'N°', 'Cheval', 'Driver', 'Entraîneur', 'Cote', 'Ferrure', 'Corde', 'Âge', 'Sexe', 'Musique'],
    partants, [12, 18, 6, 26, 22, 22, 8, 10, 8, 6, 6, 22])]);
  return new Response(xlsx(feuilles), {
    headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': 'attachment; filename="N-Turf_Quinte_corrige.xlsx"', 'cache-control': 'no-store' },
  });
}
