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

const MOTS_PARCOURS = /(en tete|a la corde|corde|wagon|nez au vent|a l'abri|dans le dos|en dehors|en dedans|queue de peloton|peloton|ligne droite|dernier tournant|tournant final|montee|plaine|descente|fautif|fautive|galop|bloque|gene|ouverture|effort|termine|finit|sprint|prolonge|soutenu|domine|plafonne|coince|resiste|ajuste|echoue|menacant|rythme|rapproche|progresse|decale|relaye|rabattu|anime|animateur|animatrice|patient|attente|lutte|courage|pointe|obstacle|haie|steeple|fence|poursuite|sur le plat|accessit|detache|ligne opposee|ligne d'en face|tour du but|chute|arrete|faute|saute|sillage|faiblir|cede|debord|relancer|tenace|lassitude|brillante|figure|position|retrait|terrain|mouvement|kilometre|phase finale|second plan|contact des premiers|poteau|endigu|incliner|conserve|serrant|lache|calque|cale|epaule|depose|file au|bon rang|mi-peloton|dernier tiers|avant-postes|plein centre|couloir|acceleration|penche|s'allonge|sollicite|en mains|intraitable|roue libre|trio de tete|brook|relance|foulees|gagne des rangs|parmi les derniers|dans son action|derobe|demarrage|rush|attentiste|fini|compromis|chances|regrets|commandement|sulkys|contenance|epaisseur|honora|plaisamment|passage|tromper|hesitation|pavillon|meilleur|relais|avance|impression|malchance|degager|enferme|ramene|maintenu|installe|prudent|contrainte|accroch|temps de galop|allure|tribunes|intersection|decisif|accessit|bonne contenance|joli bout|bonne fin|controle|difference|suspension|recoll|vitesse|en tete)/g;
const MOTS_AVANT = /(devrait|pourrait|peut esp|chance|prono|favori de|a suivre|base|outsider|surprise possible|demain|aujourd'hui il)/g;
const DEBUTS = /(Vite|Longtemps|Rapproch|Rabattu|Relégu|Après|A figuré|S'est|Très|Progressivement|En tête|Au sein|Parti|Venu|Venue|Placé|Placée|Couvert|Couverte|Piégé|Piégée|Animateur|Animatrice|Patient|Attentiste|Bien parti|Mal parti|Fautif|Fautive|Gêné|Gênée|Bloqué|Bloquée|Relayé|Relayée|Décalé|Décalée|Progressé|Progressée|Tardé|Contraint|Contrainte|Installé|Installée|Assuré|Assurée|Mené|Menée|Pointé|Pointée|Un peu|Calé|Calée|Rapidement|Fortement|Patiemment|A chuté|A commis|Monté|Montée|Au début|Dans le|En retrait|Le favori|Son parcours|Sa course|Toujours|Constamment|Patiente|Animatrice d|En troisième|En deuxième|En quatrième|Prudent|Ramené|Ramenée|Maintenu|Maintenue|A perdu|A rapidement|Jamais loin)/;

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
        const voir = seg.search(/Voir plus|Rapports|Pronostics|Partants en détail|\b\d{1,2}\s*(?:er|e)\s+\d{1,2}\b|Disqualifié/i);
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
        if (seg.length >= 35 && seg.length <= 700) score += 4;
        if (/^(vite|longtemps|rapproch|rabattu|relégu|après|a figuré|s'est|très|progressivement|en tête|parti|venu|venue|placé|placée|piégé|piégée|patient|attentiste|bien parti|mal parti|fautif|fautive|gêné|gênée|bloqué|bloquée|pointé|pointée|un peu|calé|calée|rapidement|fortement|patiemment|a chuté|a commis|animateur|animatrice|au début|en retrait)/i.test(seg)) score += 5;
        // Commentaires trot très courts (01/01/2027) : « S'est vite montré
        // fautif », « A rapidement compromis ses chances » ne portent qu'un
        // mot de parcours ; la ligne de résultat propre au cheval (numéro
        // juste avant le nom, +20) suffit à les reconnaître sans risque.
        if (parcours >= 1 && (!meilleur || score > meilleur.score)) meilleur = { score, seg };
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
  // obstacle : chute, arrêt, faute sur un obstacle (29/12/2026, Bruno : Pau sans compte rendu)
  [/(^| )a chute|chute (au|a l|a la|dans)/, 'a chuté pendant le parcours'],
  [/contrariee? par la chute/, 'contrarié par la chute d\'un rival'],
  [/a ete arrete|a ete arretee|arrete a l'amorce|arrete au|arretee peu apres|arrete par son partenaire/, 'arrêté avant le bout, sans pouvoir finir sa course'],
  [/mal saute le dernier obstacle|mal negocie le dernier obstacle|mal saute l'ultime haie|commis une enorme faute|commis une faute|faute assez serieuse|faute au brook|faute sur l'ultime haie|fautif au saut|fautif au fence|fautive des les premiers obstacles|faute a la premiere haie|faute au dernier obstacle/, 'faute sur un obstacle, qui lui coûte cher'],
  [/dernier obstacle|ultime haie/, 'au dernier obstacle'],
  [/fortement gene|mauvais parcours|empruntant un mauvais parcours|emprunte un autre parcours/, 'fortement gêné, contraint à un mauvais parcours'],
  [/gene (dans|a|en|par)/, 'gêné pendant le parcours'],
  [/bloque|piege|tard\w* a pouvoir s'exprimer|tard\w* a pouvoir se decaler|cherche l'ouverture|cherche une ouverture|pas les coudees franches|sans pouvoir s'exprimer/, 'longtemps sans passage, l\'ouverture est venue tard'],
  // position et parcours
  [/rabattu en tete|venu en tete|prend le commandement|pris le commandement|en tete en plaine|en tete dans la descente|anime la course|a anime|animateur,|animatrice,|animateur a bonne allure|conduit le wagon de deux|conduire le wagon de deux/, 'a pris les commandes'],
  [/relaye/, 'relayé pendant le parcours'],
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
  // galop et obstacle : position, poursuite, ligne opposée, tournant final
  [/pointe en (troisieme|quatrieme|cinquieme|sixieme|septieme) position|figure en (troisieme|quatrieme|cinquieme) position|figure en bon rang|au contact des premiers/, 'pointé près des premiers pendant le parcours'],
  [/pointe en net retrait|vite en retrait|rapidement en net retrait|en net retrait|toujours vue? en retrait|vue en retrait/, 'vite en retrait'],
  [/un peu brillante en debut|un peu brillant en debut|brillante en debut de course/, 'un peu brillant en début de course'],
  [/pris la tete apres|a pris la tete|pris l'avantage|a pris l'avantage/, 'a pris l\'avantage pendant le parcours'],
  [/detachee? dans la ligne opposee|detache dans la ligne/, 'détaché dans la ligne opposée'],
  [/cale dans le sillage|calque sa course|epaule l'animateur|sillage des animateurs|sillage des premiers/, 'calé dans le sillage des animateurs'],
  [/serrant la corde/, 'en serrant la corde'],
  [/passe dernier|lache par le peloton/, 'un moment lâché par le peloton'],
  [/lancee? a la poursuite|se lance a la poursuite/, 'en poursuite du leader dans le tournant final'],
  [/suivi le mouvement|facilement suivi/, 'a suivi le mouvement sans peine'],
  [/ligne d'en face|ligne opposee/, 'effort dans la ligne d\'en face'],
  [/tournant final/, 'dans le tournant final'],
  [/signes de lassitude|poursuivi a son rythme/, 'lassitude en face, poursuivi à son rythme'],
  [/rapprochee? progressivement en dehors|rapproche en dehors|rapprochee en dehors/, 'rapproché progressivement en dehors'],
  [/belle acceleration|joli demarrage|place une belle acceleration/, 'belle accélération au début de la ligne droite'],
  [/roue libre/, 'rapproché en roue libre dans le tournant final'],
  [/trio de tete/, 'toujours vu dans le trio de tête'],
  [/constamment parmi les derniers|parmi les derniers|vite derniere|vite dernier/, 'longtemps parmi les derniers'],
  [/gagne des rangs/, 'a gagné des rangs dans le tournant final'],
  [/venu pres des animateurs|pres des animateurs a/, 'venu près des animateurs en fin de parcours'],
  [/rester dans son action|reste dans son action/, 'resté dans son action sur le plat, sans accélérer'],
  [/bien poursuivi son effort|poursuivi son effort/, 'a bien poursuivi son effort'],
  [/venant ajuster|venu ajuster|ajuster .*dernieres foulees/, 'venu ajuster le leader dans les dernières foulées'],
  [/derobe devant|s'est derobe/, 's\'est dérobé devant un obstacle'],
  [/parti lentement|sorti lentement|mal parti/, 'parti lentement'],
  [/plein centre|en pleine piste/, 'venu plein centre'],
  [/a l'ouvrage|sollicite de bonne heure/, 'à l\'ouvrage de bonne heure'],
  // effort et fin de course
  [/reparti|repart de plus belle|accelere franchement|accelere nettement/, 'reparti nettement dans la ligne droite'],
  [/prolonge .*effort|soutenu son effort|soutient son effort|prolonge remarquablement/, 'effort prolongé jusqu\'au bout'],
  [/bien termine|bien fini|termine bien|finit bien|excellent coup de reins|bon finisseur|fini tres fort|termine fort|bien sprint|sprint/, 'belle fin de course, en avançant jusqu\'au poteau'],
  [/termine convenablement|termine tres convenablement|bien comporte|honorablement/, 'fin de course convenable, sans être dangereux'],
  [/resiste|se defend|defendu|defendue|vaillamment|courageu|courage/, 's\'est défendu courageusement jusqu\'au bout'],
  [/courageusement terminer|arracher la .*place|arrachant la .*place/, 'a arraché sa place au courage'],
  [/conserve .*accessit|conserver le premier accessit|tenace pour conserver|conserve courageusement/, 'tenace jusqu\'au bout pour garder sa place'],
  [/depose au debut|file au poteau|filer au poteau|filet au poteau/, 'déposé ses rivaux au début de la ligne droite, puis filé au poteau'],
  [/domine .*rival|domine tres facilement|domine sur le plat|n'en a fait qu'une bouchee|intraitable a la lutte|intraitable sur le plat|de haute lutte|domine son rival/, 'le plus fort à la lutte sur le plat'],
  [/n'a pu endiguer|s'incliner a la lutte|incliner a la lutte/, 'n\'a pas pu résister au retour d\'un rival'],
  [/revenir fournir|refait du terrain|refaisant du terrain|boucle un parcours interessant|parcours interessant au second plan/, 'revenu fournir un effort en fin de course'],
  [/bien se relancer|s'est relance|a bien relance|remarquablement relance/, 's\'est bien relancé après l\'obstacle'],
  [/n'a pu se relancer|pas pu se relancer|ne peut se relancer/, 'n\'a pas pu se relancer sur le plat'],
  [/ete deborde|deborde par/, 'débordé dans le tournant final'],
  [/commence a faiblir|faiblir des|totalement cede|lacher prise|sombre|perdre du terrain|retrograde|n'a pu s'accrocher|fini peniblement|deborde dans le tournant|n'a pu soutenir son effort|n'a pu soutenir la comparaison|sans pouvoir lutter/, 'a faibli en fin de parcours, sans pouvoir suivre les premiers'],
  [/ajuste par|etant ajuste|echoue de peu|echoue d'un rien|echoue de pres/, 'battu de très peu au poteau'],
  [/apres lutte|vive empoignade|lutte jusqu'au bout/, 'après une vraie lutte dans la ligne droite'],
  [/domine en fin|dominee? par|a ete domine|plafonne|coince|n'a pu suivre|pas suivi le rythme|sans pouvoir suivre/, 'dominé en fin de course, sans pouvoir suivre le rythme'],
  [/jamais .*menacant|pas menacant|sans etre menacant|jamais pu etre .*lance/, 'jamais vraiment menaçant'],
  [/fait illusion|longtemps fait illusion/, 'longtemps en mesure de gagner'],
  [/comme a la parade|nette superiorite|belle superiorite|superiorite|detache facilement|detache nettement|imperial|autorite/, 'supérieur à ses rivaux ce jour-là'],
  [/bon effort final|effort final/, 'bon effort final malgré le parcours'],
  [/rentree/, 'course de rentrée'],
  [/vite en tete|en tete des le depart|aux commandes des le depart/, 'vite en tête'],
  [/controle la course|controle a sa guise|maitrise la course/, 'a contrôlé la course à sa guise'],
  [/fait la difference|creuse l'ecart|prend le large/, 'a fait la différence dans la ligne droite'],
  [/reste en suspension|en suspension/, 'un moment en suspension dans le dernier tournant'],
  [/honorable effort final|tres honorable effort/, 'très honorable effort final'],
  [/termine a son rythme|fini a son rythme/, 'a terminé à son rythme, en retrait'],
  [/recolle progressivement|recollant progressivement/, 'a recollé progressivement après le départ'],
  [/n'a pu changer de vitesse|pas pu changer de vitesse/, 'n\'a pas pu changer de vitesse dans la ligne droite'],
  [/pas ete inquiete|sans etre inquiete/, 'sans être inquiété pour sa place'],
  // vocabulaire trot des commentaires courts (01/01/2027, notes du 31/12) :
  // un tiers des encadrés de Vincennes restaient sans parcours alors que la
  // page publique le donnait, en phrases brèves.
  [/compromis ses chances|perdu toute chance/, 'a rapidement compromis ses chances'],
  [/fautive au depart|fautif au depart/, 'fautif au départ'],
  [/montre fautif|montree fautive|vite au galop|temps de galop/, 'vite fautif, parti sur un temps de galop'],
  [/laisse des regrets/, 'a laissé des regrets en retrait'],
  [/attentiste/, 'course d\'attente, gardé pour la fin'],
  [/installee au commandement|au commandement|pris le meilleur/, 'installé au commandement'],
  [/plusieurs sulkys d'avance|sulkys d'avance/, 'plusieurs sulkys d\'avance sur le peloton'],
  [/effectuant un relais|effectuer un relais/, 'relais effectué pendant le parcours'],
  [/ramene.*wagon|ramener le wagon|tete du wagon|deuxieme epaisseur/, 'dans le wagon de la deuxième épaisseur, en dehors'],
  [/bonne contenance/, 'a fait bonne contenance jusqu\'au bout'],
  [/fini vite|fini le mieux|finit fort|a fini vite/, 'a fini vite, en avançant jusqu\'au poteau'],
  [/fini plaisamment|fini honorablement|fini convenablement|termine convenablement|terminant convenablement/, 'a fini convenablement'],
  [/sans avoir le passage|sans passage/, 'sans avoir le passage en fin de course'],
  [/manquer de se tromper|hesitation/, 'une hésitation dans les derniers mètres, maintenu après enquête'],
  [/baisse pavillon|baisse de pied/, 'a baissé pavillon dans le tournant final'],
  [/accroch/, 'accroché au départ, puis revenu dans la course'],
  [/troisieme ligne cote corde/, 'relégué sur une troisième ligne côté corde'],
  [/en troisieme position|en deuxieme position|en quatrieme position/, 'bien placé dans un peloton étiré'],
  [/prudent en debut/, 'prudent en début de course'],
  [/avantage decisif|faisant impression/, 'avantage décisif dans le tournant final, en faisant impression'],
  [/joli bout/, 'beau rapproché dans le tournant final'],
  [/malchance/, 'un moment malchanceux, puis bien relancé'],
  [/enfermee|enferme/, 'enfermé un moment, sans passage'],
  [/se degager|degager dans/, 'a pu se dégager dans le tournant final'],
  [/bonne fin de course|plaisant effort final/, 'bonne fin de course, en avançant jusqu\'au poteau'],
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
    // pas de doublon : la poursuite dit déjà le tournant final, le sillage
    // des animateurs dit déjà l'abri dans un dos
    .filter((f, i, L) => !(f === 'dans le tournant final' && L.some((x) => /poursuite du leader/.test(x))))
    .filter((f, i, L) => !(f === 'patienté à l\'abri, dans un dos' && L.some((x) => /sillage des animateurs/.test(x))))
    .filter((f, i, L) => !(f === 'sur une troisième ligne pendant le parcours' && L.some((x) => /troisième ligne côté corde/.test(x))))
    .slice(0, 6);
  if (!faits.length) {
    const pl = +c.place || 0, nb = +c.partants || 0, dist = +c.dist || 0, rk = +c.rk || 0;
    const chrono = rk > 1000 ? `${Math.floor(rk / 60000)}'${String(Math.floor((rk % 60000) / 1000)).padStart(2, '0')}"${Math.round((rk % 1000) / 100)}` : '';
    const faitsOfficiels = [
      pl === 1 ? 'victoire' : pl > 1 ? `${pl}e place` : (/disqualif/.test(bas(c.statut || '')) || c.disq ? 'disqualification' : ''),
      nb ? `sur ${nb} partants` : '', dist ? `sur ${dist} mètres` : '',
      chrono ? `réduction kilométrique ${chrono}` : '',
      +c.recul ? `avec ${c.recul} mètres de recul` : '',
      c.fer === 'D4' ? 'déferré des quatre pieds' : c.fer === 'DA' ? 'déferré des antérieurs' : c.fer === 'DP' ? 'déferré des postérieurs' : '',
      +c.cote ? `cote ${String(c.cote).replace('.', ',')} contre 1` : '',
    ].filter(Boolean);
    if (!faitsOfficiels.length) return '';
    return `Faits officiels de la sortie : ${faitsOfficiels.join(', ')}. Le parcours détaillé n'est pas donné sur la page publique de cette course ; on retient le résultat et le chrono, sans rien inventer.`;
  }
  const parcours = faits.slice(0, 3).join(', ');
  const fin = faits.slice(3).join(', ');
  let verdict = '';
  const place = +c.place || 0, cote = +c.cote || 0;
  if (/disqualif/.test(bas(c.statut || '')) || c.disq) verdict = faits.some((f) => /effort final|belle fin/.test(f))
    ? 'Disqualifié, mais l\'effort fourni dit qu\'il faudra le reprendre.'
    : 'Disqualifié : course à effacer, à revoir dans de meilleures conditions.';
  else if (place === 1) verdict = faits.some((f) => /supérieur|reparti nettement|plus fort à la lutte|filé au poteau|contrôlé la course|fait la différence/.test(f))
    ? 'Victoire nette : un cheval à retenir.'
    : 'Victoire arrachée : il a tout donné jusqu\'au poteau.';
  else if (place >= 2 && place <= 3 && faits.some((f) => /en mesure de gagner|battu de très peu/.test(f)))
    verdict = 'Battu de peu après avoir longtemps fait illusion : belle course, à retenir.';
  else if (place >= 2 && place <= 3 && cote >= 15) verdict = 'Belle course à grosse cote : à retenir pour la suite.';
  else if (place >= 2 && place <= 3) verdict = 'Dans le coup jusqu\'au bout : sa forme est là.';
  else if (place >= 4 && place <= 5 && faits.some((f) => /sans passage|gêné|nez au vent|queue de peloton|quatrième ligne|cinquième ligne|faute sur un obstacle/.test(f)))
    verdict = 'Mieux que le résultat ne le dit, vu le parcours : à reprendre.';
  else if (cote > 0 && cote <= 3.5 && !(place >= 1 && place <= 3)) verdict = 'Favori battu : déception, à reprendre avec prudence.';
  else if (faits.some((f) => /sans passage|gêné|fautif/.test(f))) verdict = 'Parcours contrarié : on ne le condamne pas sur cette sortie.';
  else if (place >= 4 && place <= 7) verdict = 'Course honnête, sans plus ce jour-là.';
  return `Parcours : ${parcours}.${fin ? ` Fin de course : ${fin}.` : ''}${verdict ? ` ${verdict}` : ''}`;
}

// Lit la page de la course, réécrit chaque note et la garde en base.
// course : { jour, reunion, course, hippo, prix, partants: [{n, nom, place, cote, statut, disq}] }
// Retourne { num: note } pour les chevaux dont le parcours a été lu.
// Les chevaux d'une même course demandent leur compte rendu en même temps
// (29/12/2026, Bruno) : une seule lecture de la page de la course pour tous.
const _notesEnCours = new Map();
export async function enregistrerNotesCourse(db, course) {
  const cle = `${course.jour}|${course.reunion}|${course.course}`;
  if (_notesEnCours.has(cle)) return _notesEnCours.get(cle);
  const promesse = enregistrerNotesCourseInterne(db, course);
  _notesEnCours.set(cle, promesse);
  try { return await promesse; } finally { _notesEnCours.delete(cle); }
}
async function enregistrerNotesCourseInterne(db, course) {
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
      const noteLue = bruts[p.n] ? noteDetaillee(bruts[p.n], p) : '';
      const note = noteLue || noteDetaillee('', p);
      if (note) out[p.n] = note;
      ops.push(db.prepare(`INSERT INTO notes_chevaux (jour, reunion, course, num, cheval, hippo, prix, place, texte)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(jour, reunion, course, num) DO UPDATE SET cheval = excluded.cheval, hippo = excluded.hippo,
          prix = excluded.prix, place = excluded.place, cree = datetime('now'),
          texte = CASE WHEN excluded.texte <> '' THEN excluded.texte ELSE notes_chevaux.texte END`)
        .bind(course.jour, course.reunion, course.course, p.n, p.nom || '', course.hippo || '', course.prix || '', p.place != null ? p.place : null, noteLue));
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
    const rows = (await db.prepare(`SELECT jour, reunion, course, num, texte, cree FROM notes_chevaux
      WHERE (jour, reunion, course, num) IN (${cinq.map(() => '(?, ?, ?, ?)').join(', ')})`)
      .bind(...cinq.flatMap((x) => [x.jour, x.r, x.c, x.num])).all()).results || [];
    const connues = new Map(rows.map((x) => [`${x.jour}|${x.reunion}|${x.course}|${x.num}`, x.texte || '']));
    // Une ligne gardée avec un texte vide n'est pas une note : on réessaie de
    // lire le parcours, sinon la fiche reste sans compte rendu pour toujours.
    // Mais pas à chaque survol (31/12/2026) : une course relue sans succès il
    // y a moins d'une heure attend la prochaine heure avant un nouvel essai.
    const essayees = new Map(rows.filter((x) => !x.texte && x.cree)
      .map((x) => [`${x.jour}|${x.reunion}|${x.course}|${x.num}`, Date.parse(String(x.cree).replace(' ', 'T') + 'Z')]));
    const manquantes = cinq.filter((x) => {
      const cle = `${x.jour}|${x.r}|${x.c}|${x.num}`;
      if (connues.get(cle)) return false;
      const essai = essayees.get(cle);
      return !(essai && essai > Date.parse('2027-01-01T13:15:00Z') && Date.now() - essai < 3600000);
    });
    await Promise.all(manquantes.map(async (x) => {
      // tous les partants de la course, pour reconnaître chaque commentaire
      let partants = [{ n: x.num, nom, place: x.place, cote: x.cote, partants: x.partants, dist: x.dist, spec: x.spec, fer: x.fer, rk: x.rk, recul: x.recul, statut: x.statut }];
      try {
        const P = (await db.prepare('SELECT num, cheval, place, dist, spec, fer, rk, recul FROM an_partants WHERE jour = ? AND reunion = ? AND course = ?')
          .bind(x.jour, x.r, x.c).all()).results || [];
        if (P.length > 1) partants = P.map((p) => ({ n: p.num, nom: p.cheval, place: p.place, cote: p.num === x.num ? x.cote : null, partants: P.filter((y) => y.place !== null).length, dist: p.dist || x.dist, spec: p.spec || x.spec, fer: p.fer || (p.num === x.num ? x.fer : null), rk: p.rk || (p.num === x.num ? x.rk : null), recul: p.recul || (p.num === x.num ? x.recul : null), statut: p.num === x.num ? x.statut : null }));
      } catch (e) { /* annuaire indisponible : le seul cheval suffit */ }
      const notes = await enregistrerNotesCourse(db, {
        jour: x.jour, reunion: x.r, course: x.c, hippo: x.hippo || '', prix: x.prix || '', partants,
      });
      if (notes[x.num]) connues.set(`${x.jour}|${x.r}|${x.c}|${x.num}`, notes[x.num]);
    }));
    for (const x of cinq) {
      const note = connues.get(`${x.jour}|${x.r}|${x.c}|${x.num}`) || noteDetaillee('', x);
      if (note) x.note = note;
    }
  } catch (e) { /* notes indisponibles : la fiche garde ses faits officiels */ }
}
