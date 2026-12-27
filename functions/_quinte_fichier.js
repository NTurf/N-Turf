// Fichier Quinté de Bruno conservé tel quel (25/12/2026) : l'export rend SON
// fichier .xlsm, même mise en page, même mise en forme, macros VBA conservées
// (jamais exécutées ici). On ne réécrit que les valeurs corrigées, aux mêmes
// endroits : citations/signal/croisements de la feuille Saisie, cotes (ligne 24),
// drivers si une ligne driver existe déjà, colonnes corrigées de l'Archive.
// Tout le reste du classeur est recopié octet pour octet.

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
  for (const e of entrees) {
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
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, entrees.length, true);
  fin.setUint16(10, entrees.length, true); fin.setUint32(12, tailleCentral, true);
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

function poserCellule(xml, ref, valeur) {
  const re = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>([\\s\\S]*?)</c>)');
  const m = re.exec(xml);
  const contenu = (ancien) => {
    const f = ancien && /<f[^>]*>[\s\S]*?<\/f>|<f[^>]*\/>/.exec(ancien);
    const formule = f ? f[0] : '';
    if (valeur === null || valeur === undefined || valeur === '') return formule;
    if (typeof valeur === 'number') return formule + '<v>' + valeur + '</v>';
    return formule + '<is><t xml:space="preserve">' + escXml(valeur) + '</t></is>';
  };
  if (m) {
    let attrs = m[1].replace(/\s+t="[^"]*"/, '');
    if (typeof valeur === 'string' && valeur !== '') attrs += ' t="inlineStr"';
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
    const finRangee = xml.indexOf('</row>', avant.index);
    const autoFermante = xml.indexOf('/>', avant.index);
    const pos = (finRangee >= 0 && (autoFermante < 0 || finRangee < autoFermante)) ? finRangee + 6 : autoFermante + 2;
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
      xml = poserCellule(xml, 'B1', serial);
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
      for (const [iso, e] of saisies) {
        if (!e.d || e.d.source !== 'telephone') continue;
        let ligne = parDate.get(iso);
        const colLA1 = entetes.get('LA1');
        const dejaRemplie = ligne && colLA1 !== undefined &&
          typeof vals.get(colNom(colLA1) + ligne) === 'number';
        if (dejaRemplie) continue;
        if (!ligne) { ligne = ++derniereLigne; lignes.set(ligne, iso); parDate.set(iso, ligne); }
        const d = e.d;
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

  return ecrireZip(entrees, modifiees);
}
