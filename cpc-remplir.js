// Complète une copie du fichier course par course (.xlsm) avec les arrivées
// et les rapports du PMU, sous un nom différent : l'original de Bruno n'est
// jamais réécrit. 30/12/2026 au soir : une case qui contient une formule
// n'est jamais écrasée ni vidée, sa formule reste exactement telle quelle ;
// seules les cases de valeur des arrivées et des rapports sont remplies.
// Macros, couleurs et mise en page restent intacts.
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
        // 29/12/2026 au soir : une course du jour même, dans « Saisie
        // Demain » quand la bascule n'est pas faite, peut avoir ses
        // numéros en texte ou seulement dans la ligne de synthèse.
        // Elle compte comme saisie, sinon ses arrivées étaient sautées
        // en silence et seul l'ancien jour était rempli.
        for (var y = b; y <= b + 4 && !saisie; y++) for (var x = 2; x <= 9; x++) { var vv = v(COLS[x] + y); if (typeof vv === 'number' || (typeof vv === 'string' && /^\s*\d+\s*$/.test(vv))) { saisie = true; break; } }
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
        var hippos = [], saisie = false, reunionsD = [], dateD = '', blocsD = [];
        var vd = function (a) { var c = wd[a]; return c ? c.v : null; };
        for (var r2 = 1; r2 <= 400; r2++) {
          var a2 = vd('A' + r2);
          if (!(a2 && /^RÉUNION/i.test(String(a2)))) continue;
          var g2 = String(vd('G' + r2) || '').trim();
          // Vraie date écrite dans la feuille de demain : on ne suppose plus
          // « jour + 1 », sinon les arrivées d'aujourd'hui pouvaient être
          // écrites dans une feuille déjà préparée pour après-demain.
          if (!dateD) { var cd = wd['C' + r2]; if (cd) { if (cd.t === 'n') { var xd = new Date(Math.round((cd.v - 25569) * 86400000) + 12 * 3600000); dateD = ('0' + xd.getUTCDate()).slice(-2) + '/' + ('0' + (xd.getUTCMonth() + 1)).slice(-2) + '/' + xd.getUTCFullYear(); } else if (cd.w || cd.v) dateD = String(cd.w || cd.v); } }
          if (g2) hippos.push(g2);
          var reD = { nom: String(a2), numReunion: parseInt(String(a2).replace(/\D/g, ''), 10) || null, brut: g2, courses: [] };
          for (var k2 = 0; k2 < 10; k2++) {
            var b2 = r2 + 2 + k2 * 8, lab2 = vd('A' + b2);
            if (!lab2) continue;
            var num2 = parseInt(String(lab2).replace(/\D/g, ''), 10), saisieC = false;
            for (var y2 = b2; y2 <= b2 + 4 && !saisieC; y2++) for (var x2 = 2; x2 <= 9; x2++) { var vv2 = vd(COLS[x2] + y2); if (typeof vv2 === 'number' || (typeof vv2 === 'string' && /^\s*\d+\s*$/.test(vv2))) { saisieC = true; break; } }
            if (num2 && saisieC) { reD.courses.push({ num: num2, ligneArr: b2 + 5, ligneRap: b2 + 7 }); saisie = true; }
          }
          if (reD.courses.length) reunionsD.push(reD);
          // Bloc vide gardé aussi (29/12/2026 au soir, Bruno : fichier du
          // 29, rempli le 28) : si la feuille du jour même est vide dans
          // le fichier alors que les pronos du jour sont déjà sur le
          // site, on sait où les réécrire, avec les arrivées du jour.
          var blocD = { nom: String(a2), ligne: r2, courses: [] };
          for (var k3 = 0; k3 < 10; k3++) {
            var b3 = r2 + 2 + k3 * 8, lab3 = vd('A' + b3);
            if (!lab3) continue;
            var num3 = parseInt(String(lab3).replace(/\D/g, ''), 10);
            if (num3) blocD.courses.push({ num: num3, ligne: b3, ligneArr: b3 + 5, ligneRap: b3 + 7 });
          }
          if (blocD.courses.length) blocsD.push(blocD);
        }
        var p = date.split('/'), dd = new Date(Date.UTC(+p[2], +p[1] - 1, +p[0] + 1));
        demain = { date: /^\d{2}\/\d{2}\/\d{4}$/.test(dateD) ? dateD : ('0' + dd.getUTCDate()).slice(-2) + '/' + ('0' + (dd.getUTCMonth() + 1)).slice(-2) + '/' + dd.getUTCFullYear(), hippodromes: hippos, saisie: saisie, reunions: reunionsD, blocs: blocsD };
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
      // 30/12/2026 au soir : jamais de valeur à la place d'une formule.
      // La case garde sa formule exactement telle quelle, Excel recalcule.
      if (/<f[\\s>]/.test(mc[0])) return xml;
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

  // 3. Ouvre le fichier, remplit les cases, recalcule à l'ouverture dans Excel.
  // donnees : { reunions } pour « Saisie Journaux » seul, ou
  // { jour: { reunions }, demain: { reunions } } quand la bascule n'a pas été
  // faite (28/12/2026 : Saisie Journaux = hier, Saisie Demain = aujourd'hui,
  // les mises à jour du jour n'étaient jamais absorbées). On absorbe alors
  // les deux journées courues, chacune dans sa feuille, sans mélanger les dates.
  async function completer(XLSX, JSZip, buf, donnees, plan) {
    var zip = await JSZip.loadAsync(buf);
    var wbx = await zip.file('xl/workbook.xml').async('string');
    var rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    var cheminFeuille = function (nom) {
      var ms = new RegExp('<sheet [^>]*name="' + nom + '"[^>]*r:id="([^"]+)"').exec(wbx);
      if (!ms) throw new Error('Feuille « ' + nom + ' » introuvable.');
      var mr = new RegExp('<Relationship [^>]*Id="' + ms[1] + '"[^>]*Target="([^"]+)"').exec(rels) || new RegExp('<Relationship [^>]*Target="([^"]+)"[^>]*Id="' + ms[1] + '"').exec(rels);
      return 'xl/' + mr[1].replace(/^\/?xl\//, '').replace(/^\//, '');
    };
    var bilan = [];
    var feuilles = [{ nom: 'Saisie Journaux', date: plan.date, plan: plan.reunions, donnees: (donnees.jour || donnees).reunions || [] }];
    if (donnees.demain && plan.demain && plan.demain.reunions && plan.demain.reunions.length)
      feuilles.push({ nom: 'Saisie Demain', date: plan.demain.date, plan: plan.demain.reunions, donnees: donnees.demain.reunions || [] });
    for (var fi = 0; fi < feuilles.length; fi++) {
      var F = feuilles[fi], chemin = cheminFeuille(F.nom);
      var xml = await zip.file(chemin).async('string');
      F.plan.forEach(function (re, i) {
        var dr = F.donnees[i] || { courses: [] };
        if (re.ecrireHippo && re.ligne) {
          if (re.brut) xml = ecrire(xml, 'G' + re.ligne, re.brut);
          if (re.discipline) xml = ecrire(xml, 'I' + re.ligne, re.discipline);
        }
        re.courses.forEach(function (c) {
          var dc = (dr.courses || []).filter(function (x) { return x.num === c.num; })[0];
          var nomRe = (re.brut || re.nom) + ' · ' + F.date;
          if (!dc || (dc.etat !== 'ok' && dc.etat !== 'arrivee')) { bilan.push({ reunion: nomRe, course: c.num, etat: dc ? dc.etat : (dr.trouve === false ? 'hippodrome introuvable au PMU' : 'pas au programme du PMU') }); return; }
          if (dc.pronos && c.ligne) {
            var pa = (dc.pronos.a && dc.pronos.a.length) ? dc.pronos.a : (dc.pronos.synthese || []);
            var pb = (dc.pronos.b && dc.pronos.b.length) ? dc.pronos.b : pa;
            pa.slice(0, 8).forEach(function (n, k) { xml = ecrire(xml, COLS[2 + k] + c.ligne, n); });
            pb.slice(0, 8).forEach(function (n, k) { xml = ecrire(xml, COLS[2 + k] + (c.ligne + 1), n); });
          }
          dc.arrivee.slice(0, 4).forEach(function (n, k) { xml = ecrire(xml, COLS[2 + k] + c.ligneArr, n); });
          if (dc.etat === 'ok') (dc.rapports || []).forEach(function (v, k) {
            // un rapport absent efface l'ancienne valeur : jamais un vieux rapport gardé par erreur
            xml = (v === null || v === undefined) ? effacer(xml, COLS[2 + k] + c.ligneRap) : ecrire(xml, COLS[2 + k] + c.ligneRap, v);
          });
          bilan.push({ reunion: nomRe, course: c.num, etat: dc.etat === 'ok' ? 'ok' : 'arrivée écrite, rapports pas encore publiés', arrivee: dc.arrivee.slice(0, 4) });
        });
      });
      zip.file(chemin, xml);
    }
    // Excel recalcule toutes les formules à l'ouverture (synthèses, bilans…)
    if (/<calcPr[^>]*fullCalcOnLoad=/.test(wbx)) wbx = wbx.replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"');
    else if (/<calcPr/.test(wbx)) wbx = wbx.replace(/<calcPr/, '<calcPr fullCalcOnLoad="1"');
    else wbx = wbx.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
    zip.file('xl/workbook.xml', wbx);
    // La liste de calcul d'Excel (calcChain) décrit l'ancien fichier : gardée
    // telle quelle après nos écritures, elle faisait ouvrir le fichier en
    // « Réparations » (fichier dit corrompu). On la retire, comme pour
    // l'export Quinté ; Excel la refait tout seul à l'ouverture.
    if (zip.file('xl/calcChain.xml')) {
      zip.remove('xl/calcChain.xml');
      var rels2 = rels.replace(/<Relationship[^>]+Target="calcChain\.xml"[^>]*\/>/, '');
      if (rels2 !== rels) zip.file('xl/_rels/workbook.xml.rels', rels2);
      var ct = await zip.file('[Content_Types].xml').async('string');
      var ct2 = ct.replace(/<Override PartName="\/xl\/calcChain\.xml"[^>]*\/>/, '');
      if (ct2 !== ct) zip.file('[Content_Types].xml', ct2);
    }
    var sortie = await zip.generateAsync({ type: typeof window === 'undefined' ? 'nodebuffer' : 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12' });
    return { fichier: sortie, bilan: bilan };
  }

  // Efface une case en gardant son style (rapport absent : pas de vieux rapport)
  function effacer(xml, ref) {
    var reCell = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>[\\s\\S]*?</c>)');
    var mc = reCell.exec(xml);
    if (!mc) return xml;
    // 30/12/2026 au soir : une case avec formule n'est jamais vidée.
    if (/<f[\\s>]/.test(mc[0])) return xml;
    var attrs = mc[1].replace(/\s+t="[^"]*"/, '');
    return xml.slice(0, mc.index) + '<c r="' + ref + '"' + attrs + '/>' + xml.slice(mc.index + mc[0].length);
  }

  // Mise à jour complète en un seul dépôt : absorbe Saisie Journaux, et aussi
  // Saisie Demain si sa journée est déjà courue (bascule pas faite). Une
  // journée de demain encore à venir n'est jamais touchée.
  // demander(date, reunions) -> promesse des arrivées/rapports du serveur.
  async function mettreAJour(XLSX, JSZip, buf, demander) {
    var plan = structure(XLSX, new Uint8Array(buf));
    var auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
    var iso = function (d) { return d.split('/').reverse().join('-'); };
    var demande = function (date, reunions, options) {
      return demander(date, reunions.map(function (r) { return { brut: r.brut, nom: r.nom, numReunion: r.numReunion, courses: r.courses.map(function (c) { return c.num; }) }; }), options || {});
    };
    var jour = await demande(plan.date, plan.reunions);
    var donnees = { jour: jour }, demainAbsorbe = false;
    if (plan.demain && plan.demain.saisie && iso(plan.demain.date) <= auj) {
      donnees.demain = await demande(plan.demain.date, plan.demain.reunions);
      demainAbsorbe = true;
    }
    var demainDepuisSite = false;
    if (!demainAbsorbe && plan.demain && !plan.demain.saisie && iso(plan.demain.date) <= auj && plan.demain.blocs && plan.demain.blocs.length) {
      // Feuille du jour même vide dans le fichier (29/12/2026 : Saisie
      // Journaux = 28/12, Saisie Demain = 29/12 vide, pronos du 29 déjà
      // publiés sur le site depuis les captures) : le site rend les
      // pronos du jour qu'il connaît, avec les arrivées et les rapports
      // du jour, et on les écrit dans la feuille vide. Un seul dépôt,
      // comme avant : télécharger, archiver, basculer, insérer demain.
      var depuisSite = await demande(plan.demain.date, [], { depuisSite: true });
      var reunionsSite = ((depuisSite && depuisSite.reunions) || []).filter(function (r) { return r && (r.courses || []).some(function (c) { return c.arrivee; }); });
      if (reunionsSite.length) {
        plan.demain.reunions = reunionsSite.slice(0, plan.demain.blocs.length).map(function (r, i) {
          var bloc = plan.demain.blocs[i];
          return { nom: bloc.nom, ligne: bloc.ligne, ecrireHippo: true, brut: r.hippodrome || r.brut || '', discipline: r.discipline || '',
            courses: bloc.courses.filter(function (c) { return (r.courses || []).some(function (x) { return x.num === c.num; }); }) };
        }).filter(function (r) { return r.courses.length; });
        donnees.demain = { reunions: reunionsSite };
        demainAbsorbe = true; demainDepuisSite = true;
      }
    }
    var res = await completer(XLSX, JSZip, buf, donnees, plan);
    res.plan = plan; res.demainAbsorbe = demainAbsorbe; res.demainDepuisSite = demainDepuisSite;
    return res;
  }

  var api = { structure: structure, completer: completer, ecrire: ecrire, effacer: effacer, mettreAJour: mettreAJour };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else racine.CPCR = api;
})(this);
