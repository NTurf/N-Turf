// NOTES DÉTAILLÉES DE COURSE (28/12/2026, Bruno) : ce qui compte, c'est comment
// le cheval a couru — son parcours, son effort, sa fin de course — pas seulement
// premier, deuxième, troisième. Les faits de parcours sont lus sur la page
// publique de la course (commentaires par cheval en accès libre), puis réécrits
// en phrases N-TURF : aucun texte repris tel quel, aucun déroulement inventé.
// Chaque note est gardée par cheval et par course : elle nourrit le compte
// rendu de la veille dans la Gazette et le commentaire des 5 dernières courses
// sur la fiche du cheval. Si la page est illisible, on ne fabrique rien :
// la fiche et la Gazette retombent sur les faits officiels (place, cote,
// ferrure, chrono), en le disant simplement.

const sansAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const bas = (s) => sansAccents(s).toLowerCase().replace(/['’]/g, "'");

let _prep = false;
export async function prepNotes(db) {
  if (_prep) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS notes_chevaux (
    jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL, num INTEGER NOT NULL,
    cheval TEXT, hippo TEXT, prix TEXT, place INTEGER, texte TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (jour, reunion, course, num))`).run();
  _prep = true;
}

// ---------- Lecture de la page publique de la course ----------
function htmlEnTexte(html) {
  let t = String(html || '');
  // JSON embarqué : les accents y sont souvent échappés
  t = t.replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
       .replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\//g, '/');
  t = t.replace(/<script[\s\S]*?<\/script>/gi, (m) => ' ' + m.replace(/<[^>]+>/g, ' ') + ' ');
  t = t.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6]|section|article)>/gi, '\n');
  t = t.replace(/<[^>]+>/g, ' ');
  t = t.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
       .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
       .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n))
       .replace(/&eacute;/gi, 'é').replace(/&egrave;/gi, 'è').replace(/&ecirc;/gi, 'ê')
       .replace(/&agrave;/gi, 'à').replace(/&acirc;/gi, 'â').replace(/&icirc;/gi, 'î')
       .replace(/&ocirc;/gi, 'ô').replace(/&ucirc;/gi, 'û').replace(/&ccedil;/gi, 'ç')
       .replace(/&iuml;/gi, 'ï').replace(/&euml;/gi, 'ë').replace(/&oelig;/gi, 'œ');
  return t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n');
}

const MOTS_PARCOURS = /(en tete|a la corde|corde|wagon|nez au vent|a l'abri|dans le dos|en dehors|en dedans|queue de peloton|peloton|ligne droite|dernier tournant|montee|plaine|descente|fautif|galop|bloque|gene|ouverture|effort|termine|finit|sprint|prolonge|soutenu|domine|plafonne|coince|resiste|ajuste|echoue|menacant|rythme|rapproche|progresse|decale|relaye|rabattu|anime|patient|attente|lutte|courage)/g;
const MOTS_AVANT = /(devrait|pourrait|peut esp|chance|prono|favori de|a suivre|base|outsider|surprise possible|demain|aujourd'hui il)/g;
const DEBUTS = /(Vite|Longtemps|Rapproch|Rabattu|Relégu|Après|A figuré|S'est|Très|Progressivement|En tête|Au sein|Parti|Venu|Venue|Placé|Placée|Couvert|Couverte|Piégé|Piégée|Animateur|Animatrice|Patient|Attentiste|Bien parti|Mal parti|Fautif|Fautive|Gêné|Gênée|Bloqué|Bloquée|Relayé|Relayée|Décalé|Décalée|Progressé|Progressée|Tardé|Contraint|Contrainte|Installé|Installée|Assuré|Assurée|Mené|Menée)/;

// Pour chaque partant connu, le commentaire de son parcours dans la page.
// partants : [{ n, nom }] — retourne { num: texteBrut } (faits seulement,
// réécrits ensuite ; le texte brut n'est jamais publié ni gardé).
export function commentairesParcours(html, partants) {
  const texte = htmlEnTexte(html).replace(/[’‘]/g, "'");
  const haut = texte.toUpperCase();
  const noms = (partants || []).filter((p) => p && p.nom).map((p) => ({
    n: p.n, nom: String(p.nom).trim(),
    variantes: [...new Set([String(p.nom).trim().replace(/[’‘]/g, "'").toUpperCase(), sansAccents(String(p.nom).trim()).replace(/[’‘]/g, "'").toUpperCase()])],
  }));
  const out = {};
  for (const p of noms) {
    let meilleur = null;
    for (const variante of p.variantes) {
      let i = haut.indexOf(variante);
      while (i >= 0) {
        const avant = haut.slice(Math.max(0, i - 90), i);
        let seg = texte.slice(i + variante.length, i + variante.length + 760);
        // couper au prochain cheval connu ou à la fin du bloc résultats
        let coupe = seg.length;
        for (const autre of noms) for (const v of autre.variantes) {
          // on ne coupe qu'à la ligne de résultat du cheval suivant (son numéro
          // juste avant son nom), pas à une simple mention dans le commentaire
          let j = seg.toUpperCase().indexOf(v);
          while (j >= 0) {
            if (j > 25 && j < coupe && /\d+\s*$/.test(seg.slice(Math.max(0, j - 14), j))) coupe = j;
            j = seg.toUpperCase().indexOf(v, j + v.length);
          }
        }
        const voir = seg.search(/Voir plus|Rapports|Pronostics|Partants en détail|\b\d{1,2}(?:er|e)\s+\d{1,2}\b|Disqualifié/i);
        if (voir > 25 && voir < coupe) coupe = voir;
        seg = seg.slice(0, coupe).replace(/\s+/g, ' ').trim();
        // le commentaire commence après le nom du driver/jockey (en capitales)
        const d = seg.search(DEBUTS);
        if (d >= 0 && d < 90) seg = seg.slice(d);
        else seg = seg.replace(/^([A-ZÀ-Þ.'-]{2,}\s+){1,4}/, '');
        seg = seg.replace(/^[^A-Za-zÀ-ÿ]+/, '').trim();
        const b = bas(seg);
        const parcours = (b.match(MOTS_PARCOURS) || []).length;
        const avantCourse = (b.match(MOTS_AVANT) || []).length;
        let score = parcours * 3 - avantCourse * 4;
        if (/(1er|2e|3e|4e|5e|6e|7e|8e|9e|10e|11e|12e|13e|14e|15e|16e|17e|18e|disqualifie|non partant)/.test(bas(avant))) score += 8;
        // sa propre ligne de résultat porte son numéro juste avant son nom ;
        // une simple mention dans le commentaire d'un rival est précédée de à/de/par
        if (new RegExp('\\b' + p.n + '\\s*$').test(avant.trim())) score += 20;
        if (/\b(a|de|par|devant|derriere|sur|avec)\s*$/i.test(bas(avant).trim())) score -= 18;
        if (seg.length >= 45 && seg.length <= 560) score += 4;
        if (/^(vite|longtemps|rapproch|rabattu|relégu|après|a figuré|s'est|très|progressivement|en tête|parti|venu|venue|placé|placée|piégé|piégée|patient|bien parti|mal parti|fautif|fautive|gêné|gênée|bloqué|bloquée)/i.test(seg)) score += 5;
        if (parcours >= 2 && (!meilleur || score > meilleur.score)) meilleur = { score, seg };
        i = haut.indexOf(variante, i + variante.length);
      }
    }
    if (meilleur && meilleur.score >= 8) out[p.n] = meilleur.seg;
  }
  return out;
}

// ---------- Réécriture en phrases N-TURF, à partir des seuls faits lus ----------
// Chaque règle reconnaît un fait de parcours et le redit avec nos mots.
const FAITS = [
  // fautes et incidents
  [/tres longuement fautif|longuement fautif/, 'longuement fautif en début de parcours'],
  [/rapidement (montre )?fautif|vite fautif|s'est rapidement montre fautif/, 'vite fautif'],
  [/fautif (a|dans|en) (mi-ligne|la ligne|le dernier|entree)/, 'fautif au moment de l\'effort final'],
  [/fautif/, 'fautif pendant le parcours'],
  [/s'est enleve|enleve sur le fil/, 's\'est enlevé sur le fil'],
  [/parti au galop|elance au galop|s'est elance au galop/, 'parti au galop, déjà loin d\'entrée'],
  [/bute sur|bute a/, 'gêné en fin de course, contraint de couper son effort'],
  [/gene (dans|a|en)/, 'gêné pendant le parcours'],
  [/bloque|piege|tard\w* a pouvoir s'exprimer|tard\w* a pouvoir se decaler|cherche l'ouverture|cherche une ouverture|pas les coudees franches|sans pouvoir s'exprimer/, 'longtemps sans passage, l\'ouverture est venue tard'],
  // position et parcours
  [/rabattu en tete|venu en tete|prend le commandement|pris le commandement|en tete en plaine|en tete dans la descente|anime|animatrice|animateur|conduit le wagon de deux|conduire le wagon de deux/, 'a pris les commandes'],
  [/relaye/, 'relayé ensuite, sans lâcher le groupe de tête'],
  [/nez au vent/, 'un moment nez au vent, sans abri'],
  [/(vite )?couvert|couverte/, 'vite couvert, à l\'abri'],
  [/a l'abri|dans le dos|dans le sillage|emboite le pas|suivi .*wagon/, 'patienté à l\'abri, dans un dos'],
  [/wagon de trois/, 'venu dans le wagon de trois, en dehors'],
  [/wagon de deux|troisieme ligne, a deux|a deux,/, 'dans le wagon de deux, en dehors du peloton'],
  [/troisieme ligne/, 'sur une troisième ligne pendant le parcours'],
  [/quatrieme ligne/, 'sur une quatrième ligne, loin des premiers'],
  [/cinquieme ligne/, 'relégué sur une cinquième ligne'],
  [/a la corde|en dedans/, 'le long de la corde, en dedans'],
  [/queue de peloton|dernier tiers|arriere-garde/, 'longtemps en queue de peloton'],
  [/seconde moitie|deuxieme moitie/, 'dans la seconde moitié du peloton'],
  [/sein du peloton|au sein/, 'au sein du peloton'],
  [/proximite du groupe de tete|groupe de tete|avant-postes|aux avant-postes/, 'vite près du groupe de tête'],
  [/rapproche en dehors|progresse en dehors|venu en dehors|venue en dehors|progresse .*exterieur/, 'rapproché en dehors, en épaisseur'],
  [/decale|se decaler/, 'décalé pour lancer son effort'],
  [/force l'allure|forcing/, 'a forcé l\'allure pour venir devant'],
  [/patient|attentiste|en attente/, 'course d\'attente, gardé pour la fin'],
  // effort et fin de course
  [/reparti|repart de plus belle|accelere franchement|accelere nettement/, 'reparti nettement dans la ligne droite'],
  [/prolonge .*effort|soutenu son effort|soutient son effort|prolonge remarquablement/, 'effort prolongé jusqu\'au bout'],
  [/bien termine|bien fini|termine bien|finit bien|excellent coup de reins|bon finisseur|fini tres fort|termine fort|bien sprint|sprint/, 'belle fin de course, en avançant jusqu\'au poteau'],
  [/termine convenablement|termine tres convenablement|bien comporte|honorablement/, 'fin de course convenable, sans être dangereux'],
  [/resiste|se defend|defendu|defendue|vaillamment|courageu|courage/, 's\'est défendu courageusement jusqu\'au bout'],
  [/ajuste|echoue de peu|echoue d'un rien|echoue de pres|de peu/, 'battu de très peu au poteau'],
  [/apres lutte|vive empoignade|lutte jusqu'au bout/, 'après une vraie lutte dans la ligne droite'],
  [/domine|plafonne|coince|n'a pu suivre|pas suivi le rythme|sans pouvoir suivre/, 'dominé en fin de course, sans pouvoir suivre le rythme'],
  [/jamais .*menacant|pas menacant|sans etre menacant|jamais pu etre .*lance/, 'jamais vraiment menaçant'],
  [/fait illusion|longtemps fait illusion/, 'longtemps en mesure de gagner'],
  [/comme a la parade|nette superiorite|belle superiorite|superiorite|detache facilement|detache nettement|imperial|autorite/, 'supérieur à ses rivaux ce jour-là'],
  [/bon effort final|effort final/, 'bon effort final malgré le parcours'],
  [/rentree/, 'course de rentrée'],
];

export function noteDetaillee(brut, contexte) {
  const c = contexte || {};
  const b = bas(brut || '');
  const trouves = [];
  for (const [re, phrase] of FAITS) {
    const m = b.match(re);
    if (m && !trouves.some((x) => x.phrase === phrase)) trouves.push({ i: m.index, phrase });
  }
  // un fait précis suffit : pas de doublon générique derrière (fautif, dominé…)
  const faits = trouves.sort((a, b2) => a.i - b2.i).map((x) => x.phrase)
    .filter((f, i, L) => !(f === 'fautif pendant le parcours' && L.some((x) => /fautif/.test(x) && x !== f)))
    .slice(0, 5);
  if (!faits.length) return '';
  const parcours = faits.slice(0, 3).join(', ');
  const fin = faits.slice(3).join(', ');
  let verdict = '';
  const place = +c.place || 0, cote = +c.cote || 0;
  if (/disqualif/.test(bas(c.statut || '')) || c.disq) verdict = faits.some((f) => /effort final|belle fin/.test(f))
    ? 'Disqualifié, mais l\'effort fourni dit qu\'il faudra le reprendre.'
    : 'Disqualifié : course à effacer, à revoir dans de meilleures conditions.';
  else if (place === 1) verdict = faits.some((f) => /supérieur|reparti nettement/.test(f))
    ? 'Victoire nette : un cheval à retenir.'
    : 'Victoire arrachée : il a tout donné jusqu\'au poteau.';
  else if (place >= 2 && place <= 3 && faits.some((f) => /en mesure de gagner|battu de très peu/.test(f)))
    verdict = 'Battu de peu après avoir longtemps fait illusion : belle course, à retenir.';
  else if (place >= 2 && place <= 3 && cote >= 15) verdict = 'Belle course à grosse cote : à retenir pour la suite.';
  else if (place >= 2 && place <= 3) verdict = 'Dans le coup jusqu\'au bout : sa forme est là.';
  else if (place >= 4 && place <= 5 && faits.some((f) => /sans passage|gêné|nez au vent|queue de peloton|quatrième ligne|cinquième ligne/.test(f)))
    verdict = 'Mieux que le résultat ne le dit, vu le parcours : à reprendre.';
  else if (cote > 0 && cote <= 3.5 && !(place >= 1 && place <= 3)) verdict = 'Favori battu : déception, à reprendre avec prudence.';
  else if (faits.some((f) => /sans passage|gêné|fautif/.test(f))) verdict = 'Parcours contrarié : on ne le condamne pas sur cette sortie.';
  else if (place >= 4 && place <= 7) verdict = 'Course honnête, sans plus ce jour-là.';
  return `Parcours : ${parcours}.${fin ? ` Fin de course : ${fin}.` : ''}${verdict ? ` ${verdict}` : ''}`;
}

// Lit la page de la course, réécrit chaque note et la garde en base.
// course : { jour, reunion, course, hippo, prix, partants: [{n, nom, place, cote, statut, disq}] }
// Retourne { num: note } pour les chevaux dont le parcours a été lu.
export async function enregistrerNotesCourse(db, course) {
  const out = {};
  try {
    await prepNotes(db);
    const url = `https://www.equidia.fr/courses/${course.jour}/R${course.reunion}/C${course.course}`;
    const r = await fetch(url, {
      headers: { 'accept': 'text/html', 'accept-language': 'fr-FR,fr;q=0.9', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36' },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return out;
    const html = await r.text();
    const bruts = commentairesParcours(html, course.partants || []);
    const ops = [];
    for (const p of course.partants || []) {
      const note = bruts[p.n] ? noteDetaillee(bruts[p.n], p) : '';
      if (note) out[p.n] = note;
      ops.push(db.prepare(`INSERT INTO notes_chevaux (jour, reunion, course, num, cheval, hippo, prix, place, texte)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(jour, reunion, course, num) DO UPDATE SET cheval = excluded.cheval, hippo = excluded.hippo,
          prix = excluded.prix, place = excluded.place,
          texte = CASE WHEN excluded.texte <> '' THEN excluded.texte ELSE notes_chevaux.texte END`)
        .bind(course.jour, course.reunion, course.course, p.n, p.nom || '', course.hippo || '', course.prix || '', p.place != null ? p.place : null, note));
    }
    for (let i = 0; i < ops.length; i += 40) await db.batch(ops.slice(i, i + 40));
  } catch (e) { /* page illisible : aucune note inventée, on réessaiera */ }
  return out;
}

// Notes des dernières courses d'un cheval, pour sa fiche : lues en base,
// complétées course par course quand elles manquent (5 au plus, en parallèle).
// courses : objets de la fiche avec jour, r, c, num, place, cote…
export async function assurerNotesCheval(db, nom, courses) {
  const cinq = (courses || []).filter((x) => x.jour && x.r && x.c && x.num).slice(0, 5);
  if (!cinq.length) return;
  try {
    await prepNotes(db);
    const rows = (await db.prepare(`SELECT jour, reunion, course, num, texte FROM notes_chevaux
      WHERE (jour, reunion, course, num) IN (${cinq.map(() => '(?, ?, ?, ?)').join(', ')})`)
      .bind(...cinq.flatMap((x) => [x.jour, x.r, x.c, x.num])).all()).results || [];
    const connues = new Map(rows.map((x) => [`${x.jour}|${x.reunion}|${x.course}|${x.num}`, x.texte || '']));
    const manquantes = cinq.filter((x) => !connues.has(`${x.jour}|${x.r}|${x.c}|${x.num}`));
    await Promise.all(manquantes.map(async (x) => {
      // tous les partants de la course, pour reconnaître chaque commentaire
      let partants = [{ n: x.num, nom, place: x.place, cote: x.cote }];
      try {
        const P = (await db.prepare('SELECT num, cheval, place FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?')
          .bind(x.jour, x.r, x.c).all()).results || [];
        if (P.length > 1) partants = P.map((p) => ({ n: p.num, nom: p.cheval, place: p.place, cote: p.num === x.num ? x.cote : null }));
      } catch (e) { /* annuaire indisponible : le seul cheval suffit */ }
      const notes = await enregistrerNotesCourse(db, {
        jour: x.jour, reunion: x.r, course: x.c, hippo: x.hippo || '', prix: x.prix || '', partants,
      });
      if (notes[x.num]) connues.set(`${x.jour}|${x.r}|${x.c}|${x.num}`, notes[x.num]);
    }));
    for (const x of cinq) {
      const note = connues.get(`${x.jour}|${x.r}|${x.c}|${x.num}`);
      if (note) x.note = note;
    }
  } catch (e) { /* notes indisponibles : la fiche garde ses faits officiels */ }
}
