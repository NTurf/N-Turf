// Complète le fichier course par course (.xlsm) avec les arrivées et les rapports du PMU,
// en ne touchant qu'aux cases de valeur : macros, couleurs, formules et mise en page restent intacts.
// Utilisable dans le navigateur (avec XLSX et JSZip chargés) et dans Node pour les essais.
(function (racine) {
  var COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  // 1. Repère les réunions et les lignes de chaque course dans « Saisie Journaux »
  function structure(XLSX, buf) {
    var wb = XLSX.read(buf, { type: 'array', bookVBA: false, cellFormula: false, sheets: ['Saisie Journaux'] });
    var ws = wb.Sheets['Saisie Journaux'];
    if (!ws) throw new Error("La feuille « Saisie Journaux » est introuvable : est-ce bien ton fichier course par course ?");
    var v = function (a) { var c = ws[a]; return c ? c.v : null; };
    var reunions = [], date = '';
    for (var r = 1; r <= 400; r++) {
      var a = v('A' + r);
      if (!(a && /^RÉUNION/i.test(String(a)))) continue;
      var d = ws['C' + r];
      if (!date && d) {
        if (d.t === 'n') { var x = new Date(Math.round((d.v - 25569) * 86400000) + 12 * 3600000); date = ('0' + x.getUTCDate()).slice(-2) + '/' + ('0' + (x.getUTCMonth() + 1)).slice(-2) + '/' + x.getUTCFullYear(); }
        else if (d.w || d.v) date = String(d.w || d.v);
      }
      var re = { nom: String(a), numReunion: parseInt(String(a).replace(/\D/g, ''), 10) || null, brut: String(v('G' + r) || '').trim(), courses: [] };
      for (var k = 0; k < 10; k++) {
        var b = r + 2 + k * 8, lab = v('A' + b);
        if (!lab) continue;
        var num = parseInt(String(lab).replace(/\D/g, ''), 10);
        // on ne garde que les courses saisies (au moins un cheval dans un journal)
        var saisie = false;
        for (var y = b; y <= b + 3 && !saisie; y++) for (var x = 2; x <= 9; x++) if (typeof v(COLS[x] + y) === 'number') { saisie = true; break; }
        if (num && saisie) re.courses.push({ num: num, ligneArr: b + 5, ligneRap: b + 7 });
      }
      // Une réunion saisie sans nom d'hippodrome en G n'est plus jetée en
      // silence : le serveur la retrouvera par son numéro de réunion.
      if (re.courses.length) reunions.push(re);
    }
    if (!reunions.length) throw new Error("Aucune course saisie trouvée dans « Saisie Journaux » : vérifie que c'est bien ton fichier course par course du jour, avec les chevaux des journaux remplis.");
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date)) throw new Error('La date des réunions est illisible dans ton fichier (case date à côté de « RÉUNION 1 »).');
    // 28/12/2026 : on dit en toutes lettres ce que contient « Saisie Demain »
    // (date = Saisie + 1 jour, hippodromes) et on n'y touche jamais : les
    // pronos de demain insérés par Bruno restent exactement tels quels.
    var demain = null;
    try {
      var wb2 = XLSX.read(buf, { type: 'array', bookVBA: false, cellFormula: false, sheets: ['Saisie Demain'] });
      var wd = wb2.Sheets['Saisie Demain'];
      if (wd) {
        var hippos = [], saisie = false;
        for (var r2 = 1; r2 <= 400; r2++) {
          var a2 = wd['A' + r2] ? wd['A' + r2].v : null;
          if (!(a2 && /^RÉUNION/i.test(String(a2)))) continue;
          var g2 = wd['G' + r2] ? String(wd['G' + r2].v || '').trim() : '';
          if (g2) hippos.push(g2);
          for (var k2 = 0; k2 < 10 && !saisie; k2++) {
            var b2 = r2 + 2 + k2 * 8;
            for (var y2 = b2; y2 <= b2 + 3 && !saisie; y2++) for (var x2 = 2; x2 <= 9; x2++) {
              var c2 = wd[COLS[x2] + y2];
              if (c2 && typeof c2.v === 'number') { saisie = true; break; }
            }
          }
        }
        var p = date.split('/'), dd = new Date(Date.UTC(+p[2], +p[1] - 1, +p[0] + 1));
        demain = { date: ('0' + dd.getUTCDate()).slice(-2) + '/' + ('0' + (dd.getUTCMonth() + 1)).slice(-2) + '/' + dd.getUTCFullYear(), hippodromes: hippos, saisie: saisie };
      }
    } catch (e) { demain = null; }
    return { date: date, reunions: reunions, demain: demain };
  }

  // 2. Écrit une case dans le XML de la feuille, en gardant son style
  function ecrire(xml, ref, valeur) {
    var ligne = parseInt(ref.replace(/\D/g, ''), 10), col = ref.replace(/\d/g, '');
    var cIdx = function (r) { var s = r.replace(/\d/g, ''), n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + COLS.indexOf(s[i]) + 1; return n; };
    var reRow = new RegExp('<row [^>]*?\\br="' + ligne + '"[^>]*?(/>|>)');
    var m = reRow.exec(xml);
    if (!m) throw new Error('Ligne ' + ligne + ' introuvable dans le fichier.');
    var debut = m.index, finOuv = debut + m[0].length, corps, finRow;
    if (m[1] === '/>') {
      xml = xml.slice(0, debut) + m[0].slice(0, -2) + '></row>' + xml.slice(finOuv);
      finOuv = debut + m[0].length - 1; finRow = finOuv;
    } else finRow = xml.indexOf('</row>', finOuv);
    corps = xml.slice(finOuv, finRow);
    var contenu = typeof valeur === 'number' ? '<v>' + valeur + '</v>' : '<is><t>' + String(valeur).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</t></is>';
    var typ = typeof valeur === 'number' ? '' : ' t="inlineStr"';
    var reCell = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>[\\s\\S]*?</c>)');
    var mc = reCell.exec(corps), neuf;
    if (mc) {
      var attrs = mc[1].replace(/\s+t="[^"]*"/, '');
      neuf = '<c r="' + ref + '"' + attrs + typ + '>' + contenu + '</c>';
      corps = corps.slice(0, mc.index) + neuf + corps.slice(mc.index + mc[0].length);
    } else {
      neuf = '<c r="' + ref + '"' + typ + '>' + contenu + '</c>';
      var reTous = /<c r="([A-Z]+)\d+"/g, t, pos = corps.length;
      while ((t = reTous.exec(corps))) { if (cIdx(t[1]) > cIdx(col)) { pos = t.index; break; } }
      corps = corps.slice(0, pos) + neuf + corps.slice(pos);
    }
    return xml.slice(0, finOuv) + corps + xml.slice(finRow);
  }

  // 3. Ouvre le fichier, remplit les cases, recalcule à l'ouverture dans Excel
  async function completer(XLSX, JSZip, buf, donnees, plan) {
    var zip = await JSZip.loadAsync(buf);
    var wbx = await zip.file('xl/workbook.xml').async('string');
    var rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    var ms = /<sheet [^>]*name="Saisie Journaux"[^>]*r:id="([^"]+)"/.exec(wbx);
    if (!ms) throw new Error('Feuille « Saisie Journaux » introuvable.');
    var mr = new RegExp('<Relationship [^>]*Id="' + ms[1] + '"[^>]*Target="([^"]+)"').exec(rels) || new RegExp('<Relationship [^>]*Target="([^"]+)"[^>]*Id="' + ms[1] + '"').exec(rels);
    var chemin = 'xl/' + mr[1].replace(/^\/?xl\//, '').replace(/^\//, '');
    var xml = await zip.file(chemin).async('string');
    var bilan = [];
    plan.reunions.forEach(function (re, i) {
      var dr = (donnees.reunions || [])[i] || { courses: [] };
      re.courses.forEach(function (c) {
        var dc = (dr.courses || []).filter(function (x) { return x.num === c.num; })[0];
        var nomRe = re.brut || re.nom;
        if (!dc || (dc.etat !== 'ok' && dc.etat !== 'arrivee')) { bilan.push({ reunion: nomRe, course: c.num, etat: dc ? dc.etat : (dr.trouve === false ? 'hippodrome introuvable au PMU' : 'pas au programme du PMU') }); return; }
        dc.arrivee.slice(0, 4).forEach(function (n, k) { xml = ecrire(xml, COLS[2 + k] + c.ligneArr, n); });
        if (dc.etat === 'ok') (dc.rapports || []).forEach(function (v, k) { if (v !== null && v !== undefined) xml = ecrire(xml, COLS[2 + k] + c.ligneRap, v); });
        bilan.push({ reunion: nomRe, course: c.num, etat: dc.etat === 'ok' ? 'ok' : 'arrivée écrite, rapports pas encore publiés', arrivee: dc.arrivee.slice(0, 4) });
      });
    });
    zip.file(chemin, xml);
    // Excel recalcule toutes les formules à l'ouverture (synthèses, bilans…)
    if (/<calcPr[^>]*fullCalcOnLoad=/.test(wbx)) wbx = wbx.replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"');
    else if (/<calcPr/.test(wbx)) wbx = wbx.replace(/<calcPr/, '<calcPr fullCalcOnLoad="1"');
    else wbx = wbx.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
    zip.file('xl/workbook.xml', wbx);
    var sortie = await zip.generateAsync({ type: typeof window === 'undefined' ? 'nodebuffer' : 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12' });
    return { fichier: sortie, bilan: bilan };
  }

  var api = { structure: structure, completer: completer, ecrire: ecrire };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else racine.CPCR = api;
})(this);
