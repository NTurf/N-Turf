// Fichier Quinté de Bruno conservé tel quel (25/12/2026) : l'export rend SON
// fichier .xlsm, même mise en page, même mise en forme, macros VBA conservées
// (jamais exécutées ici). On ne réécrit que les valeurs corrigées, aux mêmes
// endroits : citations/signal/croisements de la feuille Saisie, cotes (ligne 24),
// drivers si une ligne driver existe déjà, colonnes corrigées de l'Archive.
// Tout le reste du classeur est recopié octet pour octet.
// 27/12/2026 : les journées saisies sur le site reviennent DÉJÀ calculées
// (TCR, ALGO, synthèses, classement commun, 5 tickets), une semaine ou un
// mois plus tard, sans recliquer CALCULER jour par jour : Archive ligne par
// ligne, feuille « Calculs site » récapitulative, et dernière journée dans
// Saisie / 5 Tickets / Algorithme / Synthese Tickets / Tickets.
import { completerCalculQuinte, classementCommunQuinte, cinqTicketsQuinte } from './_quinte_calcul.js';

export async function initQuinteFichier(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS quinte_fichier (id INTEGER PRIMARY KEY CHECK (id = 1),
      nom TEXT NOT NULL, taille INTEGER NOT NULL, maj TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS quinte_fichier_morceaux (idx INTEGER PRIMARY KEY, data TEXT NOT NULL)`),
  ]);
}

const MORCEAU = 60000;
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
function deb64(t) {
  const s = atob(t), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function stockerQuinteFichier(db, nom, bytes) {
  await initQuinteFichier(db);
  const morceaux = [];
  for (let i = 0; i < bytes.length; i += MORCEAU) morceaux.push(b64(bytes.subarray(i, i + MORCEAU)));
  const stmts = [
    db.prepare('DELETE FROM quinte_fichier_morceaux'),
    db.prepare(`INSERT INTO quinte_fichier (id, nom, taille, maj) VALUES (1, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET nom = excluded.nom, taille = excluded.taille, maj = excluded.maj`)
      .bind(nom, bytes.length),
    ...morceaux.map((m, i) => db.prepare('INSERT INTO quinte_fichier_morceaux (idx, data) VALUES (?, ?)').bind(i, m)),
  ];
  await db.batch(stmts);
  return { taille: bytes.length, morceaux: morceaux.length };
}

export async function lireQuinteFichier(db) {
  await initQuinteFichier(db);
  const meta = await db.prepare('SELECT nom, taille FROM quinte_fichier WHERE id = 1').first();
  if (!meta) return null;
  const rows = ((await db.prepare('SELECT data FROM quinte_fichier_morceaux ORDER BY idx').all()).results) || [];
  const out = new Uint8Array(meta.taille);
  let p = 0;
  for (const r of rows) { const b = deb64(r.data); out.set(b.subarray(0, meta.taille - p), p); p += b.length; }
  if (p < meta.taille) return null;
  return { nom: meta.nom, bytes: out };
}

// ---------- ZIP : recopier tel quel, ne regonfler que les parties modifiées ----------
const CRC_T = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (const b of buf) c = CRC_T[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

async function flux(bytes, stream) {
  const r = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await r.arrayBuffer());
}
const gonfler = (b) => flux(b, new DecompressionStream('deflate-raw'));
const degonfler = (b) => flux(b, new CompressionStream('deflate-raw'));

function lireZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65536; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip illisible');
  const nb = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entrees = [];
  const dec = new TextDecoder();
  for (let k = 0; k < nb; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip illisible');
    const methode = dv.getUint16(p + 10, true);
    const heure = dv.getUint16(p + 12, true), date = dv.getUint16(p + 14, true);
    const crc = dv.getUint32(p + 16, true);
    const tailleComp = dv.getUint32(p + 20, true), taille = dv.getUint32(p + 24, true);
    const nNom = dv.getUint16(p + 28, true), nExtra = dv.getUint16(p + 30, true), nComm = dv.getUint16(p + 32, true);
    const attrs = dv.getUint32(p + 38, true), local = dv.getUint32(p + 42, true);
    const nom = dec.decode(bytes.subarray(p + 46, p + 46 + nNom));
    const nNomL = dv.getUint16(local + 26, true), nExtraL = dv.getUint16(local + 28, true);
    const debut = local + 30 + nNomL + nExtraL;
    entrees.push({ nom, methode, heure, date, crc, taille, attrs, comp: bytes.subarray(debut, debut + tailleComp) });
    p += 46 + nNom + nExtra + nComm;
  }
  return entrees;
}

async function ecrireZip(entrees, modifiees) {
  const enc = new TextEncoder(), morceaux = [], central = [];
  let offset = 0;
  // Parties nouvelles (feuille « Calculs site » la première fois) : ajoutées
  // au classeur, tout le reste recopié tel quel, macros comprises.
  const connues = new Set(entrees.map((e) => e.nom));
  // Valeur null = partie retirée du classeur (xl/calcChain.xml, voir plus bas).
  const toutes = entrees.filter((e) => modifiees.get(e.nom) !== null);
  for (const nom of modifiees.keys()) {
    if (!connues.has(nom) && modifiees.get(nom) !== null) toutes.push({ nom, methode: 8, heure: 0, date: 0, crc: 0, taille: 0, attrs: 0, comp: new Uint8Array() });
  }
  for (const e of toutes) {
    let comp = e.comp, methode = e.methode, crc = e.crc, taille = e.taille;
    if (modifiees.has(e.nom)) {
      const brut = enc.encode(modifiees.get(e.nom));
      comp = await degonfler(brut); methode = 8; crc = crc32(brut); taille = brut.length;
    }
    const nomB = enc.encode(e.nom);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(8, methode, true); h.setUint16(10, e.heure, true); h.setUint16(12, e.date, true);
    h.setUint32(14, crc, true); h.setUint32(18, comp.length, true); h.setUint32(22, taille, true);
    h.setUint16(26, nomB.length, true);
    morceaux.push(new Uint8Array(h.buffer), nomB, comp);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true); c.setUint16(10, methode, true);
    c.setUint16(12, e.heure, true); c.setUint16(14, e.date, true);
    c.setUint32(16, crc, true); c.setUint32(20, comp.length, true); c.setUint32(24, taille, true);
    c.setUint16(28, nomB.length, true); c.setUint32(38, e.attrs, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), nomB);
    offset += 30 + nomB.length + comp.length;
  }
  const tailleCentral = central.reduce((s, x) => s + x.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, toutes.length, true);
  fin.setUint16(10, toutes.length, true); fin.setUint32(12, tailleCentral, true);
  fin.setUint32(16, offset, true);
  const tout = [...morceaux, ...central, new Uint8Array(fin.buffer)];
  const out = new Uint8Array(tout.reduce((s, x) => s + x.length, 0));
  let p = 0; for (const x of tout) { out.set(x, p); p += x.length; }
  return out;
}

// ---------- cellules : valeur corrigée, style et formule d'origine conservés ----------
const escXml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const colNom = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = COLS[m] + s; i = Math.floor((i - 1) / 26); } return s; };
const colIdx = (ref) => { let n = 0; for (const ch of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

function poserCellule(xml, ref, valeur, forcer) {
  // Jamais de valeur dans une plage fusionnée hors sa case de tête : Excel
  // ouvre alors le fichier en « Réparations » (feuille Algorithme, diagnostic
  // fusionné A24:F24 écrasé par le classement le 27/12/2026).
  const iFusions = xml.indexOf('<mergeCells');
  if (iFusions >= 0) {
    const ligneRef = +/\d+$/.exec(ref)[0], colRef = colIdx(ref);
    for (const f of xml.slice(iFusions).matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)) {
      if (colRef >= colIdx(f[1] + '1') && colRef <= colIdx(f[3] + '1') &&
          ligneRef >= +f[2] && ligneRef <= +f[4] && ref !== f[1] + f[2]) return xml;
    }
  }
  const re = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>([\\s\\S]*?)</c>)');
  const m = re.exec(xml);
  const contenu = (ancien) => {
    const f = ancien && /<f[^>]*>[\s\S]*?<\/f>|<f[^>]*\/>/.exec(ancien);
    // forcer : la valeur du site remplace la formule (date de Saisie, sinon
    // =TODAY() changerait de jour à l'ouverture une semaine plus tard).
    const formule = f && !forcer ? f[0] : '';
    if (valeur === null || valeur === undefined || valeur === '') return formule;
    if (typeof valeur === 'number') return formule + '<v>' + valeur + '</v>';
    // Formule conservée + texte : résultat en cache t="str", jamais inlineStr
    // (invalide avec une formule, Excel répare le fichier).
    if (formule) return formule + '<v>' + escXml(valeur) + '</v>';
    return '<is><t xml:space="preserve">' + escXml(valeur) + '</t></is>';
  };
  if (m) {
    let attrs = m[1].replace(/\s+t="[^"]*"/, '');
    if (typeof valeur === 'string' && valeur !== '') {
      attrs += /<f[\s>]/.test(m[3] || '') && !forcer ? ' t="str"' : ' t="inlineStr"';
    }
    const dedans = contenu(m[3] || '');
    const neuve = dedans ? '<c r="' + ref + '"' + attrs + '>' + dedans + '</c>' : '<c r="' + ref + '"' + attrs + '/>';
    return xml.slice(0, m.index) + neuve + xml.slice(m.index + m[0].length);
  }
  if (valeur === null || valeur === undefined || valeur === '') return xml;
  const ligne = +/\d+$/.exec(ref)[0];
  const cellule = '<c r="' + ref + '"' + (typeof valeur === 'string' ? ' t="inlineStr"' : '') + '>' + contenu('') + '</c>';
  const reLigne = new RegExp('<row r="' + ligne + '"([^>]*?)(/>|>([\\s\\S]*?)</row>)');
  const ml = reLigne.exec(xml);
  if (!ml) {
    const rangee = '<row r="' + ligne + '">' + cellule + '</row>';
    const fin = xml.indexOf('</sheetData>');
    if (fin < 0) return xml;
    // insérer dans l'ordre des lignes
    const avant = [...xml.slice(0, fin).matchAll(/<row r="(\d+)"/g)].filter((x) => +x[1] < ligne).pop();
    if (!avant) {
      const debut = xml.indexOf('<sheetData>');
      const apres = xml.indexOf('>', debut) + 1;
      return xml.slice(0, apres) + rangee + xml.slice(apres);
    }
    // Fin réelle de la rangée précédente : sa balise ouvrante peut être
    // auto-fermante, sinon c'est son </row>. (Chercher le premier '/>'
    // insérait la nouvelle rangée dans une cellule auto-fermante.)
    const finOuverture = xml.indexOf('>', avant.index);
    const pos = xml[finOuverture - 1] === '/'
      ? finOuverture + 1
      : xml.indexOf('</row>', finOuverture) + 6;
    return xml.slice(0, pos) + rangee + xml.slice(pos);
  }
  if (ml[2] === '/>') {
    return xml.slice(0, ml.index) + '<row r="' + ligne + '"' + ml[1] + '>' + cellule + '</row>' + xml.slice(ml.index + ml[0].length);
  }
  const dedans = ml[3] || '';
  const cellules = [...dedans.matchAll(/<c r="([A-Z]+\d+)"/g)];
  const suivante = cellules.find((x) => colIdx(x[1]) > colIdx(ref));
  const pos = suivante ? ml.index + ml[0].indexOf(dedans) + suivante.index : ml.index + ml[0].length - 6;
  return xml.slice(0, pos) + cellule + xml.slice(pos);
}

function decodeXml(t) {
  return String(t || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
}

// Valeurs lues d'une feuille : Map ref -> valeur (nombre ou texte), chaînes partagées résolues.
function valeursFeuille(xml, chaines) {
  const out = new Map();
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const dedans = m[3] || '';
    const t = /t="([^"]+)"/.exec(m[2]);
    const v = /<v>([\s\S]*?)<\/v>/.exec(dedans);
    const is = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/.exec(dedans);
    if (t && t[1] === 's' && v) out.set(m[1], chaines[+v[1]] ?? '');
    else if (is) out.set(m[1], decodeXml(is[1]));
    else if (v) out.set(m[1], t && t[1] === 'str' ? decodeXml(v[1]) : Number(v[1]));
  }
  return out;
}

function chainesPartagees(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => decodeXml(x[1])).join(''));
}

// Corrige le classeur de Bruno en place : mêmes feuilles, même forme, macros intactes.
// saisies : Map iso -> { d, prive, marqueurs } ; derniere : iso de la feuille Saisie.
export async function corrigerClasseur(bytes, saisies, derniere) {
  const entrees = lireZip(bytes);
  const parNom = new Map(entrees.map((e) => [e.nom, e]));
  const texte = async (nom) => {
    const e = parNom.get(nom);
    if (!e) return null;
    const brut = e.methode === 8 ? await gonfler(e.comp) : e.comp;
    return new TextDecoder().decode(brut);
  };
  const wb = await texte('xl/workbook.xml');
  const rels = await texte('xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new Error('classeur illisible');
  const cibles = new Map([...rels.matchAll(/<Relationship[^>]+Id="([^"]+)"[^>]+Target="([^"]+)"/g)]
    .map((m) => [m[1], m[2].startsWith('/') ? m[2].slice(1) : 'xl/' + m[2].replace(/^\.\//, '')]));
  const feuilles = new Map([...wb.matchAll(/<sheet[^>]+name="([^"]+)"[^>]+r:id="([^"]+)"/g)]
    .map((m) => [decodeXml(m[1]), cibles.get(m[2])]));
  const chaines = chainesPartagees(await texte('xl/sharedStrings.xml'));
  const modifiees = new Map();

  // Excel recalcule les formules à l'ouverture (les macros restent les siennes).
  modifiees.set('xl/workbook.xml', /<calcPr[^>]*\/>/.test(wb)
    ? wb.replace(/<calcPr([^>]*?)\/>/, (m, a) => '<calcPr' + a.replace(/\s+fullCalcOnLoad="[^"]*"/, '') + ' fullCalcOnLoad="1"/>')
    : wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>'));

  // Nettoyage limité aux colonnes B à L : à droite vivent ses libellés
  // (« 2sur4 », « Multi » ligne 13, « Rang+4 : » colonne M lignes 17-18),
  // que l'ancien nettoyage B→Z effaçait. Ne jamais les toucher.
  const rangee = (xml, ligne, vals, deCol) => {
    let out = xml;
    for (let i = deCol; i < 12; i++) out = poserCellule(out, colNom(i) + ligne, null);
    (vals || []).slice(0, 12 - deCol).forEach((v, i) => { out = poserCellule(out, colNom(deCol + i) + ligne, v); });
    return out;
  };

  // Dates en jj/mm/aaaa forcé : le format intégré n° 14 dépend de la langue
  // d'Excel (mm-jj-aa en anglais). On le remplace, dans les styles seulement,
  // par un format personnalisé dd/mm/yyyy (et n° 22 par dd/mm/yyyy hh:mm).
  const styles = await texte('xl/styles.xml');
  if (styles) {
    let s = styles;
    const idFormat = (code, defaut) => {
      const deja = new RegExp('<numFmt numFmtId="(\\d+)" formatCode="' + code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"\\s*/>').exec(s);
      if (deja) return deja[1];
      const pris = new Set([...s.matchAll(/<numFmt numFmtId="(\d+)"/g)].map((x) => +x[1]));
      let id = defaut;
      while (pris.has(id)) id++;
      const ajout = '<numFmt numFmtId="' + id + '" formatCode="' + code + '"/>';
      if (/<numFmts count="\d+">/.test(s)) {
        s = s.replace(/<numFmts count="(\d+)">/, (m, n) => '<numFmts count="' + (+n + 1) + '">' + ajout);
      } else if (s.includes('<fonts')) {
        s = s.replace('<fonts', '<numFmts count="1">' + ajout + '</numFmts><fonts');
      }
      return String(id);
    };
    const idDate = idFormat('dd/mm/yyyy', 173);
    const idDateHeure = idFormat('dd/mm/yyyy\\ hh:mm', 174);
    s = s.replace(/numFmtId="14"/g, 'numFmtId="' + idDate + '"')
         .replace(/numFmtId="22"/g, 'numFmtId="' + idDateHeure + '"');
    if (s !== styles) modifiees.set('xl/styles.xml', s);
  }

  // Feuille Saisie : citations, signal, croisements, cotes — aux mêmes lignes que chez lui.
  const entreeJour = saisies.get(derniere);
  if (entreeJour && feuilles.get('Saisie')) {
    let xml = await texte(feuilles.get('Saisie'));
    const m = entreeJour.marqueurs, prive = entreeJour.prive;
    // Course saisie au téléphone (27/12/2026) : on remplit aussi le tableau
    // lui-même, aux mêmes cases que chez Bruno, pour qu'il retrouve sa course
    // dans son fichier. Une course venue du fichier n'est jamais réécrite.
    if (entreeJour.d && entreeJour.d.source === 'telephone') {
      const d = entreeJour.d;
      const serial = Math.round((Date.parse(derniere + 'T00:00:00Z') / 86400000) + 25569);
      xml = poserCellule(xml, 'B1', serial, true);
      if (d.discipline) xml = poserCellule(xml, 'E1', d.discipline);
      if (d.partants) xml = poserCellule(xml, 'E2', d.partants);
      const ecrireLigne = (ligne, vals) => {
        for (let i = 1; i <= 8; i++) xml = poserCellule(xml, colNom(i) + ligne, (vals || [])[i - 1] ?? null);
      };
      ecrireLigne(4, d.lignes.A); ecrireLigne(5, d.lignes.B);
      ecrireLigne(6, d.lignes.C); ecrireLigne(7, d.lignes.D);
      ecrireLigne(9, d.pondere); ecrireLigne(10, d.synthese); ecrireLigne(11, d.perso);
      const cotes = new Map((d.cotes || []).map((c) => [c.n, c.cote]));
      const midi = new Map(((d.calcul && d.calcul.cotesMidi) || []).map((c) => [c.n, c.cote]));
      const nb = Math.max(d.partants || 0, ...cotes.keys(), 0);
      for (let n = 1; n <= Math.min(nb, 20); n++) {
        xml = poserCellule(xml, colNom(n) + '23', n);
        xml = poserCellule(xml, colNom(n) + '24', cotes.get(n) ?? null);
        if (midi.size) xml = poserCellule(xml, colNom(n) + '25', midi.get(n) ?? null);
      }
      // Déjà calculé, comme après son bouton CALCULER : classement TCR
      // (ligne 21), scores TCR (ligne 26), synthèse combinée et simple du
      // matin (colonne Z). Bruno n'a rien à recliquer.
      completerCalculQuinte(d);
      const calc = d.calcul || {};
      const fr = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
      for (let i = 1; i <= 20; i++) {
        xml = poserCellule(xml, colNom(i) + '20', i <= 13 ? i : null);
        xml = poserCellule(xml, colNom(i) + '21', (calc.tcr || [])[i - 1] ? calc.tcr[i - 1].n : null);
        xml = poserCellule(xml, colNom(i) + '26', (calc.tcr || [])[i - 1] ? fr(calc.tcr[i - 1].score) : null);
        xml = poserCellule(xml, colNom(i) + '27', null);
      }
      const combinee = (calc.combinee || []).map((x) => x.n);
      xml = poserCellule(xml, 'Z23', (d.discipline || '') + '|' + (d.partants || ''));
      xml = poserCellule(xml, 'Z25', combinee.join(' - '));
      const parCote = [...cotes.entries()].filter(([, v]) => v > 0).sort((a, b) => a[1] - b[1]);
      if (parCote.length >= 3) {
        xml = poserCellule(xml, 'Z26', 'GAGNANT = ' + parCote[0][0] + ' (cote ' + fr(parCote[0][1]) +
          ')   |   PLACE = ' + parCote[1][0] + ' (cote ' + fr(parCote[1][1]) +
          ')   |   PLACE = ' + parCote[2][0] + ' (cote ' + fr(parCote[2][1]) + ')');
      }
      if (combinee.length >= 3) {
        const [a, b, c] = combinee;
        xml = poserCellule(xml, 'Z27', 'Champ (3) : ' + a + ' - ' + b + ' - ' + c +
          ' | Paires : ' + a + '-' + b + ' / ' + a + '-' + c + ' / ' + b + '-' + c);
      }
      // Anciennes lignes mise réduite d'une autre journée : effacées plutôt
      // que fausses. Les tickets calculés du jour sont dans « 5 Tickets »
      // et, pour toutes les journées du site, dans « Calculs site ».
      for (const ligne of [30, 31]) {
        for (let i = 0; i < 20; i++) xml = poserCellule(xml, colNom(i) + ligne, null);
      }
      xml = poserCellule(xml, 'A30', 'Tickets calculés sur le site : voir « 5 Tickets » et « Calculs site »');
    }
    xml = rangee(xml, 13, m.citations.une, 1);
    xml = rangee(xml, 14, m.signal, 1);
    xml = rangee(xml, 15, m.citations.doublons, 1);
    xml = rangee(xml, 16, m.citations.plus.map((x) => x.n + ' (' + x.fois + 'x)'), 1);
    // Rang+4 à droite du libellé colonne M : on n'efface que d'anciens
    // numéros, jamais un libellé.
    const avant = valeursFeuille(xml, chaines);
    const rang4 = (ligne, vals4) => {
      (vals4 || []).forEach((v, i) => { xml = poserCellule(xml, colNom(13 + i) + ligne, v); });
      for (let i = 13 + (vals4 || []).length; i < 26; i++) {
        if (typeof avant.get(colNom(i) + ligne) === 'number') xml = poserCellule(xml, colNom(i) + ligne, null);
      }
    };
    xml = rangee(xml, 17, m.ab.liste, 1);
    rang4('17', m.ab.rang4);
    xml = rangee(xml, 18, m.cd.liste, 1);
    rang4('18', m.cd.rang4);
    // Cotes actualisées ligne 24, alignées sur ses numéros de la ligne 23.
    const vals = valeursFeuille(xml, chaines);
    const chevaux = new Map(((prive && prive.chevaux) || []).map((x) => [x.n, x]));
    for (let i = 1; i < 26; i++) {
      const n = vals.get(colNom(i) + '23');
      const ch = typeof n === 'number' ? chevaux.get(n) : null;
      if (ch && ch.cote > 0) xml = poserCellule(xml, colNom(i) + '24', ch.cote);
    }
    // Drivers / cheval / entraîneur : seulement si ces lignes existent déjà chez lui.
    for (let ligne = 25; ligne <= 30; ligne++) {
      const etiquette = String(vals.get('A' + ligne) || '').toLowerCase();
      const cle = /driver|jockey|monte/.test(etiquette) ? 'monte'
        : /entra/.test(etiquette) ? 'entr' : /cheval|nom/.test(etiquette) ? 'nom' : null;
      if (!cle) continue;
      for (let i = 1; i < 26; i++) {
        const n = vals.get(colNom(i) + '23');
        const ch = typeof n === 'number' ? chevaux.get(n) : null;
        if (ch && ch[cle]) xml = poserCellule(xml, colNom(i) + ligne, ch[cle]);
      }
    }
    modifiees.set(feuilles.get('Saisie'), xml);
  }

  // Dernière journée saisie sur le site, déjà calculée dans ses feuilles :
  // 5 Tickets, Algorithme, Synthese Tickets, Tickets. Même calcul que le
  // fichier, aux mêmes cases, sans cliquer CALCULER.
  const jourSite = entreeJour && entreeJour.d && entreeJour.d.source === 'telephone' ? entreeJour : null;
  if (jourSite) {
    const d = completerCalculQuinte(jourSite.d);
    const calc = d.calcul || {};
    const dateFr = derniere.split('-').reverse().join('/');
    const fr = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
    const cinq = cinqTicketsQuinte(d);
    const poserFeuille = async (nom, remplir) => {
      if (!feuilles.get(nom)) return;
      let x = await texte(feuilles.get(nom));
      x = remplir(x);
      modifiees.set(feuilles.get(nom), x);
    };
    await poserFeuille('5 Tickets', (x) => {
      x = poserCellule(x, 'A1', 'LES 5 TICKETS DU QUINTE - ' + dateFr);
      x = poserCellule(x, 'X1', Math.round((Date.parse(derniere + 'T00:00:00Z') / 86400000) + 25569), true);
      for (let i = 0; i < 12; i++) {
        x = poserCellule(x, colNom(24 + i) + '2', cinq.commun[i] ?? null);
        x = poserCellule(x, colNom(i) + '4', i < 9 ? i + 1 : null);
        x = poserCellule(x, colNom(i) + '5', cinq.commun[i] ?? null);
      }
      cinq.tickets.forEach((t, i) => {
        const ligne = 8 + i;
        x = poserCellule(x, 'A' + ligne, i + 1);
        x = poserCellule(x, 'B' + ligne, t.jeu);
        x = poserCellule(x, 'C' + ligne, t.chevaux);
        x = poserCellule(x, 'D' + ligne, t.combinaisons);
        x = poserCellule(x, 'E' + ligne, t.mise);
      });
      x = poserCellule(x, 'D13', 'TOTAL');
      x = poserCellule(x, 'E13', cinq.total);
      return x;
    });
    await poserFeuille('Algorithme', (x) => {
      x = poserCellule(x, 'A1', 'ALGORITHME INDEPENDANT v5 - ' + dateFr + ' - ' + (d.discipline || ''));
      const algo = calc.algo || [];
      const sel = Math.min(8, algo.length);
      x = poserCellule(x, 'A11', 'CLASSEMENT ALGORITHMIQUE - ' + sel + ' SELECTIONNES (rangs 1-' + sel +
        ') + ' + Math.max(0, algo.length - sel) + ' COMPLEMENTAIRES / ' + algo.length + ' TOTAL');
      // Le diagnostic de Bruno vit sous le classement, en cellules fusionnées
      // (A24:F24, A26:F26) : on s'arrête avant, sans écraser ses libellés.
      // Le classement complet reste dans « Calculs site ».
      const fusions = [...x.matchAll(/<mergeCell ref="[A-Z]+(\d+):/g)]
        .map((f) => +f[1]).filter((r) => r > 12);
      const derniereLigne = Math.min(32, fusions.length ? Math.min(...fusions) - 1 : 32);
      for (let ligne = 13; ligne <= derniereLigne; ligne++) {
        const i = ligne - 13, a = algo[i];
        x = poserCellule(x, 'A' + ligne, a ? i + 1 : null);
        x = poserCellule(x, 'B' + ligne, a ? a.n : null);
        x = poserCellule(x, 'C' + ligne, a ? fr(a.score) : null);
        x = poserCellule(x, 'D' + ligne, a ? a.lignes + '/5' : null);
        x = poserCellule(x, 'E' + ligne, a ? (a.detail || '') : null);
      }
      return x;
    });
    await poserFeuille('Synthese Tickets', (x) => {
      const tcr = (calc.tcr || []).slice(0, 7).map((v) => v.n);
      const algo = (calc.algo || []).map((v) => v.n);
      x = poserCellule(x, 'A1', 'SYNTHESE TCR + ALGO - ' + dateFr);
      x = poserCellule(x, 'A4', 'TCR :');
      x = poserCellule(x, 'A5', 'ALGO :');
      for (let i = 0; i < 16; i++) {
        x = poserCellule(x, colNom(1 + i) + '4', tcr[i] ?? null);
        x = poserCellule(x, colNom(1 + i) + '5', algo[i] ?? null);
        x = poserCellule(x, colNom(i) + '9', (calc.basique || [])[i] ?? null);
      }
      x = poserCellule(x, 'A8', 'SYNTHESE BASIQUE (consensus strict) - ' + (calc.basique || []).length + ' chevaux');
      x = poserCellule(x, 'A12', 'SYNTHESE AGRESSIVE (consensus + divergences) - ' + (calc.agressive || []).length + ' chevaux');
      for (let i = 0; i < 24; i++) {
        const a = (calc.agressive || [])[i];
        x = poserCellule(x, 'A' + (14 + i), a ? a.n : null);
        x = poserCellule(x, 'B' + (14 + i), a ? a.source : null);
      }
      return x;
    });
    await poserFeuille('Tickets', (x) => {
      const combinee = (calc.combinee || []).map((v) => v.n);
      const cotes = new Map((d.cotes || []).map((c) => [c.n, c.cote]));
      const parCote = [...cotes.entries()].filter(([, v]) => v > 0).sort((a, b) => a[1] - b[1]);
      x = poserCellule(x, 'A4', 'PRONOS MATIN : ' + combinee.join(' - '));
      x = poserCellule(x, 'A5', 'Gagnants potentiels : ' + combinee.slice(0, 3).join(' - '));
      x = poserCellule(x, 'A6', 'Places potentielles : ' + combinee.slice(3, 6).join(' - '));
      x = poserCellule(x, 'A7', 'Outsiders : ' + combinee.slice(6).join(' - '));
      if (combinee.length >= 3) {
        const [a, b, c] = combinee;
        x = poserCellule(x, 'A12', 'COUPLE MATIN : Champ (3) : ' + a + ' - ' + b + ' - ' + c +
          ' | Paires : ' + a + '-' + b + ' / ' + a + '-' + c + ' / ' + b + '-' + c);
      }
      // Lignes mise réduite de l'ancienne journée effacées plutôt que fausses :
      // les tickets calculés sont dans « 5 Tickets » / « Calculs site ».
      for (let ligne = 16; ligne <= 26; ligne++) x = poserCellule(x, 'A' + ligne, null);
      x = poserCellule(x, 'A16', 'Tickets calculés sur le site : voir « 5 Tickets » et « Calculs site »');
      x = poserCellule(x, 'A27', null);
      x = poserCellule(x, 'A32', dateFr + '   -   calculé sur le site, sans cliquer CALCULER');
      if (parCote.length >= 3) {
        x = poserCellule(x, 'A35', 'SIMPLE MATIN : GAGNANT = ' + parCote[0][0] + ' (cote ' + fr(parCote[0][1]) +
          ')   |   PLACE = ' + parCote[1][0] + ' (cote ' + fr(parCote[1][1]) +
          ')   |   PLACE = ' + parCote[2][0] + ' (cote ' + fr(parCote[2][1]) + ')');
      }
      return x;
    });
  }

  // Feuille « Calculs site » : une ligne par journée saisie sur le site,
  // toutes déjà calculées (TCR, ALGO, synthèses, classement commun,
  // 5 tickets, arrivée et rapports quand connus). Semaine ou mois sans
  // ordinateur : tout est là, rien à recliquer jour par jour.
  {
    const joursSite = [...saisies.entries()]
      .filter(([, e]) => e.d && e.d.source === 'telephone')
      .sort(([a], [b]) => a.localeCompare(b));
    if (joursSite.length) {
      const entetes = ['Date', 'Discipline', 'Partants', 'TCR', 'Scores TCR', 'ALGO', 'Scores ALGO',
        'Synthèse', 'Synthèse basique', 'Synthèse agressive', 'Synthèse combinée', 'Classement commun',
        'Ticket 1 Tiercé ordre', 'Ticket 2 Tiercé illogique', 'Ticket 3 Multi en 4',
        'Ticket 4 Quarté', 'Ticket 5 Quinté', 'Arrivée', 'Rapports'];
      const lignesXml = [];
      const celluleXml = (ref, v) => v === null || v === undefined || v === '' ? ''
        : typeof v === 'number' ? '<c r="' + ref + '"><v>' + v + '</v></c>'
        : '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + escXml(v) + '</t></is></c>';
      lignesXml.push('<row r="1">' + entetes.map((h, i) => celluleXml(colNom(i) + '1', h)).join('') + '</row>');
      joursSite.forEach(([iso, e], idx) => {
        const d = completerCalculQuinte(e.d);
        const calc = d.calcul || {};
        const cinq = cinqTicketsQuinte(d);
        const rap = Object.entries(e.rapports || {})
          .filter(([, v]) => v > 0).map(([k, v]) => k + ' ' + v).join(' | ');
        const vals = [
          iso.split('-').reverse().join('/'), d.discipline || '', d.partants || '',
          (calc.tcr || []).map((v) => v.n).join('-'),
          (calc.tcr || []).map((v) => String(Math.round(v.score * 10) / 10).replace('.', ',')).join(' '),
          (calc.algo || []).map((v) => v.n).join('-'),
          (calc.algo || []).map((v) => String(v.score).replace('.', ',')).join(' '),
          (d.synthese || []).join('-'),
          (calc.basique || []).join('-'),
          (calc.agressive || []).map((v) => v.n + '(' + v.source + ')').join(' '),
          (calc.combinee || []).map((v) => v.n).join('-'),
          cinq.commun.join('-'),
          ...cinq.tickets.map((t) => t.chevaux),
          (e.arrivee || []).join('-'), rap,
        ];
        const r = idx + 2;
        lignesXml.push('<row r="' + r + '">' + vals.map((v, i) => celluleXml(colNom(i) + r, v)).join('') + '</row>');
      });
      const largeurs = [12, 12, 10, 26, 30, 26, 34, 20, 20, 42, 26, 24, 44, 30, 24, 22, 24, 16, 60];
      const feuilleXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
        '<cols>' + largeurs.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>' +
        '<sheetData>' + lignesXml.join('') + '</sheetData></worksheet>';
      if (feuilles.get('Calculs site')) {
        modifiees.set(feuilles.get('Calculs site'), feuilleXml);
      } else {
        const pris = new Set(entrees.map((e) => e.nom));
        let num = 1;
        while (pris.has('xl/worksheets/sheet' + num + '.xml')) num++;
        const chemin = 'xl/worksheets/sheet' + num + '.xml';
        const idsRel = [...rels.matchAll(/Id="rId(\d+)"/g)].map((m) => +m[1]);
        const rid = 'rId' + (Math.max(0, ...idsRel) + 1);
        const idsFeuille = [...wb.matchAll(/<sheet[^>]+sheetId="(\d+)"/g)].map((m) => +m[1]);
        const sheetId = Math.max(0, ...idsFeuille) + 1;
        modifiees.set(chemin, feuilleXml);
        const wbAvant = modifiees.get('xl/workbook.xml') || wb;
        modifiees.set('xl/workbook.xml', wbAvant.replace('</sheets>',
          '<sheet name="Calculs site" sheetId="' + sheetId + '" r:id="' + rid + '"/></sheets>'));
        modifiees.set('xl/_rels/workbook.xml.rels', rels.replace('</Relationships>',
          '<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + num + '.xml"/></Relationships>'));
        const types = await texte('[Content_Types].xml');
        if (types && !types.includes('/' + chemin)) {
          modifiees.set('[Content_Types].xml', types.replace('</Types>',
            '<Override PartName="/' + chemin + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'));
        }
      }
    }
  }

  // Feuille Archive : colonnes corrigées existantes, ligne par ligne, par date.
  if (feuilles.get('Archive')) {
    let xml = await texte(feuilles.get('Archive'));
    const vals = valeursFeuille(xml, chaines);
    const entetes = new Map();
    for (const [ref, v] of vals) if (/^[A-Z]+1$/.test(ref) && typeof v === 'string') entetes.set(v.trim(), colIdx(ref));
    const colDate = entetes.get('Date');
    if (colDate !== undefined) {
      const isoDeSerial = (s) => {
        const d = new Date(Date.UTC(1899, 11, 30) + Math.round(s) * 86400000);
        return d.toISOString().slice(0, 10);
      };
      const lignes = new Map();
      for (const [ref, v] of vals) {
        if (colIdx(ref) !== colDate) continue;
        const ligne = +/\d+$/.exec(ref)[0];
        if (ligne > 1 && typeof v === 'number') lignes.set(ligne, isoDeSerial(v));
      }
      const pose = (ligne, entete, valeur) => {
        const c = entetes.get(entete);
        if (c !== undefined && valeur !== null && valeur !== undefined && valeur !== '') {
          xml = poserCellule(xml, colNom(c) + ligne, valeur);
        }
      };
      // Courses du téléphone absentes de l'Archive : on les ajoute en bas,
      // mêmes colonnes que chez Bruno. Si la ligne existe déjà avec son
      // tableau, le fichier maître gagne : on ne touche qu'aux corrections.
      let derniereLigne = 1;
      for (const ref of vals.keys()) derniereLigne = Math.max(derniereLigne, +/\d+$/.exec(ref)[0]);
      const parDate = new Map([...lignes.entries()].map(([l, iso]) => [iso, l]));
      // Numéro de course suivant, pour les journées ajoutées dans l'ordre.
      let prochainNumero = 0;
      const colNumero = entetes.get('NbreCourse');
      if (colNumero !== undefined) {
        for (const [ref, v] of vals) {
          if (colIdx(ref) === colNumero && typeof v === 'number') prochainNumero = Math.max(prochainNumero, v);
        }
      }
      const joursSiteArchive = [...saisies.entries()]
        .filter(([, e]) => e.d && e.d.source === 'telephone')
        .sort(([a], [b]) => a.localeCompare(b));
      for (const [iso, e] of joursSiteArchive) {
        let ligne = parDate.get(iso);
        const colLA1 = entetes.get('LA1');
        const dejaRemplie = ligne && colLA1 !== undefined &&
          typeof vals.get(colNom(colLA1) + ligne) === 'number';
        if (!ligne) { ligne = ++derniereLigne; lignes.set(ligne, iso); parDate.set(iso, ligne); }
        const d = completerCalculQuinte(e.d);
        // Ligne déjà remplie par un export précédent ou par Bruno : son
        // tableau n'est pas réécrit, mais le calcul, l'arrivée et les
        // rapports sont complétés quand même (semaine/mois sans ordinateur).
        if (dejaRemplie) {
          const serieCalculee = (prefixe, valsSerie) =>
            (valsSerie || []).forEach((v, i) => pose(ligne, prefixe + (i + 1), v));
          serieCalculee('Synthese', d.synthese);
          serieCalculee('TCR_', d.approches && d.approches.TCR && d.approches.TCR.selection);
          serieCalculee('Algo_', d.approches && d.approches.ALGO && d.approches.ALGO.selection);
          serieCalculee('Multi', [...((d.approches && d.approches.TCR && d.approches.TCR.selection) || [])]
            .slice(0, 7).sort((a, b) => a - b));
          (e.arrivee || []).slice(0, 5).forEach((v, i) => pose(ligne, 'Arrivee' + (i + 1), v));
          const rapEntetes = {
            'Simple gagnant': 'Rap_SG', 'Simple placé 1er': 'Rap_SP', 'Simple placé 2e': 'Rap_SP2',
            'Simple placé 3e': 'Rap_SP3', 'Couplé gagnant': 'Rap_CG', 'Couplé placé 1-2': 'Rap_CG2',
            'Couplé placé 1-3': 'Rap_CG3', 'Couplé placé 2-3': 'Rap_CG4', 'Tiercé ordre': 'Rap_CP1',
            'Tiercé désordre': 'Rap_CP2', 'Quarté ordre': 'Rap_CP3', 'Quarté désordre': 'Rap_CP4',
            'Quinté ordre': 'Rap_CP5', 'Quinté désordre': 'Rap_CP6', '2 sur 4': 'Rap_CP7',
            'Multi': 'Rap_CP8', 'Quarté bonus 3': 'Bonus3_Quarte', 'Quinté bonus 4': 'Bonus4_Quinte',
            'Quinté bonus 3': 'Bonus3_Quinte',
          };
          for (const [nom, entete] of Object.entries(rapEntetes)) {
            if (e.rapports && e.rapports[nom] > 0) pose(ligne, entete, e.rapports[nom]);
          }
          for (const c of d.cotes || []) pose(ligne, 'Cote_Matin_' + c.n, c.cote);
          for (const c of (d.calcul && d.calcul.cotesMidi) || []) pose(ligne, 'Cote_Midi_' + c.n, c.cote);
          continue;
        }
        pose(ligne, 'Date', Math.round((Date.parse(iso + 'T00:00:00Z') / 86400000) + 25569));
        // Même format de date que la ligne au-dessus (sinon numéro de série).
        if (colDate !== undefined && ligne > 2) {
          const refDate = colNom(colDate) + ligne, refAvant = colNom(colDate) + (ligne - 1);
          const styleAvant = new RegExp('<c r="' + refAvant + '"[^>]*?\\ss="(\\d+)"').exec(xml);
          if (styleAvant && !new RegExp('<c r="' + refDate + '"[^>]*?\\ss="').test(xml)) {
            xml = xml.replace('<c r="' + refDate + '"', '<c r="' + refDate + '" s="' + styleAvant[1] + '"');
          }
        }
        pose(ligne, 'Discipline', d.discipline);
        pose(ligne, 'Nb_Partants', d.partants);
        const serie = (prefixe, valsSerie) => (valsSerie || []).forEach((v, i) => pose(ligne, prefixe + (i + 1), v));
        serie('LA', d.lignes.A); serie('LB', d.lignes.B); serie('LC', d.lignes.C); serie('LD', d.lignes.D);
        serie('Pondere', d.pondere); serie('Synthese', d.synthese); serie('Perso', d.perso);
        serie('TCR_', d.approches && d.approches.TCR && d.approches.TCR.selection);
        serie('Algo_', d.approches && d.approches.ALGO && d.approches.ALGO.selection);
        // Déjà calculé : Multi = les 7 premiers du TCR en numéros croissants
        // (comme dans son Archive), arrivée et rapports si la course est courue.
        serie('Multi', [...((d.approches && d.approches.TCR && d.approches.TCR.selection) || [])]
          .slice(0, 7).sort((a, b) => a - b));
        if (prochainNumero > 0) pose(ligne, 'NbreCourse', ++prochainNumero);
        (e.arrivee || []).slice(0, 5).forEach((v, i) => pose(ligne, 'Arrivee' + (i + 1), v));
        const rapEntetes = {
          'Simple gagnant': 'Rap_SG', 'Simple placé 1er': 'Rap_SP', 'Simple placé 2e': 'Rap_SP2',
          'Simple placé 3e': 'Rap_SP3', 'Couplé gagnant': 'Rap_CG', 'Couplé placé 1-2': 'Rap_CG2',
          'Couplé placé 1-3': 'Rap_CG3', 'Couplé placé 2-3': 'Rap_CG4', 'Tiercé ordre': 'Rap_CP1',
          'Tiercé désordre': 'Rap_CP2', 'Quarté ordre': 'Rap_CP3', 'Quarté désordre': 'Rap_CP4',
          'Quinté ordre': 'Rap_CP5', 'Quinté désordre': 'Rap_CP6', '2 sur 4': 'Rap_CP7',
          'Multi': 'Rap_CP8', 'Quarté bonus 3': 'Bonus3_Quarte', 'Quinté bonus 4': 'Bonus4_Quinte',
          'Quinté bonus 3': 'Bonus3_Quinte',
        };
        for (const [nom, entete] of Object.entries(rapEntetes)) {
          if (e.rapports && e.rapports[nom] > 0) pose(ligne, entete, e.rapports[nom]);
        }
        for (const c of d.cotes || []) pose(ligne, 'Cote_Matin_' + c.n, c.cote);
        for (const c of (d.calcul && d.calcul.cotesMidi) || []) pose(ligne, 'Cote_Midi_' + c.n, c.cote);
      }
      for (const [ligne, iso] of lignes) {
        const e = saisies.get(iso);
        if (!e) continue;
        const m = e.marqueurs, prive = e.prive;
        pose(ligne, 'Esseule_LA_LC', m.esseuleFort.join('-'));
        pose(ligne, 'Esseule_LB_LD', m.esseuleFaible.join('-'));
        pose(ligne, 'Signal_LA_LC', m.signal.join('-'));
        pose(ligne, 'Doublons', m.citations.doublons.join('-'));
        pose(ligne, 'Triple_ou_plus', m.citations.plus.map((x) => x.n + '(' + x.fois + 'x)').join('-'));
        pose(ligne, 'Croisement_LALB', m.ab.rang4.join('-'));
        pose(ligne, 'Croisement_LCLD', m.cd.rang4.join('-'));
        pose(ligne, 'Hippodrome', prive && prive.course && prive.course.hippo);
        const chevaux = (prive && prive.chevaux) || [];
        pose(ligne, 'Drivers', chevaux.filter((x) => x.monte).map((x) => x.n + ':' + x.monte).join(' | '));
        for (const ch of chevaux) if (ch.cote > 0) pose(ligne, 'Cote_Matin_' + ch.n, ch.cote);
      }
      modifiees.set(feuilles.get('Archive'), xml);
    }
  }

  // Archive Synthese : une ligne par journée du site, basique et agressive
  // déjà calculées, arrivée quand elle est connue. Ligne existante complétée,
  // jamais doublée.
  if (feuilles.get('Archive Synthese')) {
    let xml = await texte(feuilles.get('Archive Synthese'));
    const vals = valeursFeuille(xml, chaines);
    const parSerial = new Map();
    let derniereLigne = 1;
    for (const [ref, v] of vals) {
      const ligne = +/\d+$/.exec(ref)[0];
      derniereLigne = Math.max(derniereLigne, ligne);
      if (/^A\d+$/.test(ref) && ligne > 1 && typeof v === 'number') parSerial.set(Math.round(v), ligne);
    }
    const joursSite = [...saisies.entries()]
      .filter(([, e]) => e.d && e.d.source === 'telephone')
      .sort(([a], [b]) => a.localeCompare(b));
    for (const [iso, e] of joursSite) {
      const d = completerCalculQuinte(e.d);
      const calc = d.calcul || {};
      const serial = Math.round((Date.parse(iso + 'T00:00:00Z') / 86400000) + 25569);
      let ligne = parSerial.get(serial);
      if (!ligne) { ligne = ++derniereLigne; parSerial.set(serial, ligne); }
      xml = poserCellule(xml, 'A' + ligne, serial, true);
      // Même format de date que la ligne au-dessus (sinon numéro de série).
      if (ligne > 2) {
        const styleAvant = new RegExp('<c r="A' + (ligne - 1) + '"[^>]*?\\ss="(\\d+)"').exec(xml);
        if (styleAvant && !new RegExp('<c r="A' + ligne + '"[^>]*?\\ss="').test(xml)) {
          xml = xml.replace('<c r="A' + ligne + '"', '<c r="A' + ligne + '" s="' + styleAvant[1] + '"');
        }
      }
      if (d.discipline) xml = poserCellule(xml, 'B' + ligne, d.discipline);
      xml = poserCellule(xml, 'C' + ligne,
        'SYNTHESE BASIQUE (consensus strict) - ' + (calc.basique || []).length + ' chevaux : ' +
        (calc.basique || []).join('-'));
      xml = poserCellule(xml, 'D' + ligne,
        'Cheval(Source),' + (calc.agressive || []).map((v) => v.n + '(' + v.source + ')').join(','));
      (e.arrivee || []).slice(0, 5).forEach((v, i) => {
        xml = poserCellule(xml, colNom(4 + i) + ligne, v);
      });
      const tcrSeul = (calc.agressive || []).filter((v) => v.source === 'TCR seul');
      const algoSeul = (calc.agressive || []).filter((v) => v.source === 'Algo seul');
      xml = poserCellule(xml, 'K' + ligne, tcrSeul.length);
      xml = poserCellule(xml, 'M' + ligne, algoSeul.length);
      if ((e.arrivee || []).length >= 3) {
        xml = poserCellule(xml, 'L' + ligne, tcrSeul.some((v) => e.arrivee.slice(0, 3).includes(v.n)) ? 1 : 0);
        xml = poserCellule(xml, 'N' + ligne, algoSeul.some((v) => e.arrivee.slice(0, 3).includes(v.n)) ? 1 : 0);
      }
    }
    if (joursSite.length) modifiees.set(feuilles.get('Archive Synthese'), xml);
  }

  // Chaîne de calcul d'origine retirée : des cellules ont changé et le
  // classeur recalcule à l'ouverture (fullCalcOnLoad). La garder faisait
  // ouvrir Excel en « Réparations » (formule calcChain supprimée).
  // Excel la régénère tout seul à l'enregistrement.
  if (parNom.has('xl/calcChain.xml')) {
    modifiees.set('xl/calcChain.xml', null);
    const relsFinal = modifiees.get('xl/_rels/workbook.xml.rels') || rels;
    modifiees.set('xl/_rels/workbook.xml.rels',
      relsFinal.replace(/<Relationship[^>]+Target="calcChain\.xml"[^>]*\/>/, ''));
    const typesFinal = modifiees.get('[Content_Types].xml') || await texte('[Content_Types].xml');
    if (typesFinal) {
      modifiees.set('[Content_Types].xml',
        typesFinal.replace(/<Override PartName="\/xl\/calcChain\.xml"[^>]*\/>/, ''));
    }
  }

  return ecrireZip(entrees, modifiees);
}
