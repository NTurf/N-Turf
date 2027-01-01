// Bruno Turfiste dans TA-GA-DADA (30/12/2026, autorisation durable de Bruno :
// publications automatiques, sans validation course par course).
// Personnage récurrent qui publie son coup de cœur et son associé, une image
// par course choisie, environ trente minutes avant le départ, au maximum une
// image toutes les trente minutes, situations en rotation. Les choix du jour
// vivent dans _bruno_turfiste_choix.js, alimenté chaque soir quand le test
// du lendemain est préparé. Aucun choix figé : aucune publication.
// La publication se fait à l'ouverture du fil : les images dont l'heure est
// venue et dont la course n'est pas encore courue entrent dans le fil sous le
// compte brunoturfiste, affichées « Bruno Turfiste ». Modération après coup
// comme pour tout le monde, retrait possible depuis l'Administration.
// Variante fun occasionnelle (demande de Bruno le 30/12/2026) : une ou deux
// fois par jour au maximum, une course choisie porte un champ « jeu »
// (Multi ou Trio) et l'image devient « Allez, j'ai pété les câbles ! Je
// fais un Multi / un Trio », numéros du jeu en très gros, à la place de
// l'image coup de cœur de cette course, même cadence. Le jeu part du coup
// de cœur et de l'associé, complétés par les numéros visibles de la
// synthèse publique. Aucune mise affichée, aucune promesse de gain.

import { CHOIX_BRUNO_TURFISTE, FICHES_SPECIALES_BRUNO_TURFISTE } from './_bruno_turfiste_choix.js';
import { FONDS_BRUNO_TURFISTE } from './_bruno_turfiste_fonds.js';
import { IMAGE_ALGORITHME_QUINTE } from './_bruno_turfiste_algorithme_image.js';
import { IMAGE_ALGORITHME_QUINTE_ARRIVEE } from './_bruno_turfiste_algorithme_arrivee_image.js';
import { IMAGE_PADDOCK_ANNONCE } from './_paddock_annonce_image.js';
import { prog, courseBrute } from './_jeu.js';

export const PSEUDO_BRUNO_TURFISTE = 'brunoturfiste';
export const NOM_BRUNO_TURFISTE = 'Bruno Turfiste';

function jourParis(d) {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Heure de Paris « 13h55 » le jour donné, convertie en instant UTC.
function instantParis(jour, heure) {
  const m = String(heure || '').match(/^(\d{1,2})h(\d{2})$/);
  if (!m) return null;
  const [a, mo, j] = jour.split('-').map(Number);
  // Décalage Paris ce jour-là, calculé sans bibliothèque.
  const essai = Date.UTC(a, mo - 1, j, +m[1], +m[2]);
  const rendu = new Intl.DateTimeFormat('fr-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(essai));
  const p = {};
  for (const x of rendu) p[x.type] = x.value;
  const renduUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return essai - (renduUtc - essai);
}

function sqlUtc(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

export function choixDuJour(jour) {
  const liste = CHOIX_BRUNO_TURFISTE[jour] || [];
  return liste.map((c, i) => ({ ...c, jour, index: i, departMs: instantParis(jour, c.depart) }))
    .filter((c) => c.departMs)
    .sort((x, y) => x.departMs - y.departMs);
}


// Bilan de la journée (30/12/2026, Bruno) : raconter honnêtement les
// fiches coup de cœur publiées, depuis les arrivées réelles du site.
// Si une arrivée manque encore, rien n'est publié, on réessaiera à la
// prochaine ouverture du fil. Aucune mise, aucune promesse de gain.
export async function bilanJourneeBrunoTurfiste(db, jour) {
  const choix = choixDuJour(jour);
  if (!choix.length || !db) return null;
  const p = await prog(db, jour);
  const lignes = [];
  for (const c of choix) {
    const b = courseBrute(p, c.reunion, c.course);
    const arr = b && Array.isArray(b.c.ordreArrivee)
      ? b.c.ordreArrivee.flatMap((x) => (Array.isArray(x) ? x : [x])).map(Number) : [];
    if (!arr.length) return null;
    const place = (n) => { const i = arr.indexOf(+n); return i >= 0 ? i + 1 : 0; };
    lignes.push({ c, arr, placeCoeur: place(c.coeur.num), placeAssocie: place(c.associe.num) });
  }
  const dit = (pl) => pl === 1 ? '1er' : pl ? pl + 'e' : "pas dans l'arrivée";
  const victoires = lignes.filter((l) => l.placeCoeur === 1).length;
  const quatre = lignes.filter((l) => l.placeCoeur && l.placeCoeur <= 4).length;
  const texte = 'Alors, vous avez suivi ? ' + lignes.map((l) =>
    'À ' + l.c.hippo + ' R' + l.c.reunion + 'C' + l.c.course + ', mon coup de cœur le '
    + l.c.coeur.num + ' ' + l.c.coeur.nom + ' finit ' + dit(l.placeCoeur)
    + ', associé le ' + l.c.associe.num + ' ' + l.c.associe.nom + ' ' + dit(l.placeAssocie) + '.'
  ).join(' ') + ' Au bout du compte : ' + victoires + ' victoire' + (victoires > 1 ? 's' : '')
    + ', ' + quatre + ' coup' + (quatre > 1 ? 's' : '') + ' de cœur dans les quatre premiers sur '
    + lignes.length + ' courses. On se retrouve demain, même passion !';
  return { lignes, texte };
}

// Publie les images dont l'heure est venue. Appelé à l'ouverture du fil,
// sans geste de Bruno. Une course déjà courue n'est jamais publiée.
export async function publierCoupsDeCoeurDus(db) {
  try {
    const maintenant = Date.now();
    const jour = jourParis(new Date(maintenant));
    const choix = choixDuJour(jour);
    const u = await db.prepare('SELECT id FROM users WHERE lower(pseudo) = ?').bind(PSEUDO_BRUNO_TURFISTE).first();
    if (!u) return;
    // Ménage : les anciennes images du personnage sortent du fil après deux
    // semaines, pour ne pas noyer les publications des membres.
    await db.prepare("DELETE FROM fm_videos WHERE user_id = ? AND plateforme = 'nturf' AND cree < datetime('now','-14 days')")
      .bind(u.id).run();
    let dernierePublication = 0;
    let jeuxPublies = 0;
    for (const c of choix) {
      // Heure habituelle : trente minutes avant le départ. Une course peut
      // porter un champ « publication » (heure de Paris) quand Bruno demande
      // d'avancer une fiche précise, sans changer la cadence des suivantes.
      const heurePublication = c.publication
        ? instantParis(jour, c.publication)
        : c.departMs - 30 * 60 * 1000;
      if (!heurePublication) continue;
      if (maintenant < heurePublication) continue;      // pas encore l'heure
      if (maintenant >= c.departMs) continue;           // course déjà partie
      if (heurePublication - dernierePublication < 30 * 60 * 1000 && dernierePublication) continue;
      dernierePublication = heurePublication;
      const cle = 'bt-' + jour + '-r' + c.reunion + 'c' + c.course;
      const deja = await db.prepare('SELECT id FROM fm_videos WHERE user_id = ? AND plateforme = ? AND video_id = ?')
        .bind(u.id, 'nturf', cle).first();
      if (deja) {
        if (c.son) await db.prepare('UPDATE fm_videos SET audio_url = COALESCE(audio_url, ?) WHERE id = ?')
          .bind(c.son, deja.id).run();
        continue;
      }
      const image = '/api/bruno-turfiste-image?d=' + jour + '&i=' + c.index;
      // Variante fun : deux fois par jour au maximum, sinon coup de cœur.
      const jeu = c.jeu && jeuxPublies < 2 ? c.jeu : null;
      if (jeu) jeuxPublies++;
      const titre = jeu
        ? "Allez, j'ai pété les câbles ! Je fais un " + jeu.type + ' à ' + c.hippo + ' : '
          + jeu.chevaux.map((x) => x.num).join('-')
        : 'Mon coup de cœur à ' + c.hippo + ' : le ' + c.coeur.num + ' ' + c.coeur.nom;
      await db.prepare(`INSERT OR IGNORE INTO fm_videos
          (user_id, plateforme, video_id, url, embed_url, couverture, titre, description,
           categorie, jour, statut, cree, maj, valide_le, type, contexte, fiche_id, audio_url)
        VALUES (?, 'nturf', ?, ?, ?, ?, ?, NULL, 'jour', ?, 'valide', ?, ?, ?, 'photo', 'vitrine', NULL, ?)`)
        .bind(u.id, cle, image, image, image, titre, jour,
          sqlUtc(heurePublication), sqlUtc(heurePublication), sqlUtc(heurePublication), c.son || null)
        .run();
    }
    // Fiches spéciales occasionnelles, programmées dans une fenêtre libre :
    // elles entrent dans le fil à leur heure, datées de cette heure-là,
    // sans retarder ni écraser les fiches coup de cœur du jour.
    const speciales = FICHES_SPECIALES_BRUNO_TURFISTE[jour] || [];
    for (let i = 0; i < speciales.length; i++) {
      const s = speciales[i];
      const heurePublication = instantParis(jour, s.publication);
      if (!heurePublication || maintenant < heurePublication) continue;
      // Bilan de la journée : seulement quand toutes les arrivées sont
      // connues, texte généré depuis les arrivées réelles.
      let bilan = null;
      if (s.cle === 'bilan-journee') {
        bilan = await bilanJourneeBrunoTurfiste(db, jour);
        if (!bilan) continue;
      }
      const cle = 'bt-' + jour + '-' + s.cle;
      const deja = await db.prepare('SELECT id FROM fm_videos WHERE user_id = ? AND plateforme = ? AND video_id = ?')
        .bind(u.id, 'nturf', cle).first();
      if (deja) {
        if (s.son) await db.prepare('UPDATE fm_videos SET audio_url = COALESCE(audio_url, ?) WHERE id = ?')
          .bind(s.son, deja.id).run();
        continue;
      }
      const image = '/api/bruno-turfiste-image?d=' + jour + '&i=' + (100 + i);
      await db.prepare(`INSERT OR IGNORE INTO fm_videos
          (user_id, plateforme, video_id, url, embed_url, couverture, titre, description,
           categorie, jour, statut, cree, maj, valide_le, type, contexte, fiche_id, audio_url)
        VALUES (?, 'nturf', ?, ?, ?, ?, ?, ?, 'jour', ?, 'valide', ?, ?, ?, 'photo', 'vitrine', NULL, ?)`)
        .bind(u.id, cle, image, image, image, s.titre, bilan ? bilan.texte : (s.description || null), jour,
          sqlUtc(heurePublication), sqlUtc(heurePublication), sqlUtc(heurePublication), s.son || null)
        .run();
    }
  } catch (e) { /* le fil doit s'ouvrir même si la publication automatique échoue */ }
}

function echapper(x) {
  return String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// L'image d'une course : fond du personnage en rotation, texte incrusté par
// le site, coup de cœur en très gros, associé en bandeau doré bien visible,
// bas de l'image libre pour l'auteur et les boutons du fil.
export async function imageBrunoTurfiste(jour, index, db) {
  // Fiches spéciales : index à partir de 100.
  if (index >= 100) {
    const s = (FICHES_SPECIALES_BRUNO_TURFISTE[jour] || [])[index - 100];
    if (!s) return null;
    const fondSpecial = FONDS_BRUNO_TURFISTE[(s.fond || 0) % FONDS_BRUNO_TURFISTE.length];
    if (s.cle === 'paddock-annonce-adresse') return imagePaddockAnnonce();
    if (s.cle === 'nouvel-algorithme-quinte') return imageAlgorithmeQuinteBrunoTurfiste();
    if (s.cle === 'nouvel-algorithme-quinte-arrivee') return imageAlgorithmeQuinteArriveeBrunoTurfiste();
    if (s.cle === 'gestion-capital') return imageGestionCapitalBrunoTurfiste(fondSpecial);
    if (s.cle === 'reducteur-quinte') return imageReducteurBrunoTurfiste(fondSpecial);
    if (s.cle === 'bilan-journee') {
      const bilan = await bilanJourneeBrunoTurfiste(db, jour);
      return bilan ? imageBilanBrunoTurfiste(bilan, fondSpecial) : null;
    }
    return null;
  }
  const choix = choixDuJour(jour);
  const c = choix.find((x) => x.index === index);
  if (!c) return null;
  const fond = FONDS_BRUNO_TURFISTE[index % FONDS_BRUNO_TURFISTE.length];
  // Variante fun « j'ai pété les câbles » : deux fois par jour au maximum,
  // les suivantes retombent sur l'image coup de cœur habituelle.
  const rangJeu = choix.filter((x) => x.jeu).findIndex((x) => x.index === index);
  if (c.jeu && rangJeu >= 0 && rangJeu < 2) return imageJeuBrunoTurfiste(c, fond);
  const nomCoeur = echapper(c.coeur.nom);
  const tailleNom = nomCoeur.length > 18 ? 62 : nomCoeur.length > 13 ? 74 : 88;
  const associe = 'Associé : ' + c.associe.num + ' ' + echapper(c.associe.nom);
  const tailleAssocie = associe.length > 30 ? 44 : 52;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<defs><linearGradient id="voile" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#0a2547" stop-opacity="0.88"/>
<stop offset="0.52" stop-color="#0a2547" stop-opacity="0.55"/>
<stop offset="0.72" stop-color="#0a2547" stop-opacity="0"/>
</linearGradient></defs>
<image href="${fond}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
<rect x="0" y="0" width="1080" height="1380" fill="url(#voile)"/>
<text x="60" y="118" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">N-TURF<tspan fill="#d9a441">.net</tspan></text>
<text x="62" y="172" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="700" letter-spacing="8" fill="#d9a441">TA-GA-DADA</text>
<text x="60" y="300" font-family="Arial, Helvetica, sans-serif" font-size="96" font-weight="800" fill="#ffffff">COUP DE</text>
<text x="60" y="408" font-family="Arial, Helvetica, sans-serif" font-size="118" font-weight="800" fill="#e8b64c">CŒUR</text>
<text x="52" y="640" font-family="Arial, Helvetica, sans-serif" font-size="250" font-weight="800" fill="#e8b64c">${c.coeur.num}</text>
<text x="60" y="730" font-family="Arial, Helvetica, sans-serif" font-size="${tailleNom}" font-weight="800" fill="#ffffff">${nomCoeur}</text>
<text x="60" y="800" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="600" fill="#ffffff">${echapper(c.hippo)} · ${echapper(c.prix)}</text>
<text x="60" y="862" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="600" fill="#ffffff">départ ${echapper(c.depart)}</text>
<rect x="48" y="902" width="984" height="104" rx="18" fill="#d9a441"/>
<text x="540" y="972" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${tailleAssocie}" font-weight="800" fill="#0a2547">${associe}</text>
<text x="60" y="1080" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700" fill="#ffffff">Bruno Turfiste</text>
</svg>`;
  return svg;
}

// L'image fun occasionnelle : « Allez, j'ai pété les câbles ! Je fais un
// Multi / un Trio », numéros du jeu en très gros et noms des chevaux,
// même personnage en fond, situation en rotation comme les autres images.
function imageJeuBrunoTurfiste(c, fond) {
  const chevaux = c.jeu.chevaux.slice(0, 5);
  const numeros = chevaux.map((x) => x.num).join(' - ');
  const tailleNumeros = numeros.length > 12 ? 150 : numeros.length > 8 ? 185 : 225;
  const noms = chevaux.map((x, i) =>
    `<text x="60" y="${950 + i * 68}" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="700" fill="#ffffff">${x.num} · ${echapper(x.nom)}</text>`
  ).join('\n');
  const yApresNoms = 950 + chevaux.length * 68;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<defs><linearGradient id="voile" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#0a2547" stop-opacity="0.9"/>
<stop offset="0.55" stop-color="#0a2547" stop-opacity="0.6"/>
<stop offset="0.75" stop-color="#0a2547" stop-opacity="0"/>
</linearGradient></defs>
<image href="${fond}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
<rect x="0" y="0" width="1080" height="1450" fill="url(#voile)"/>
<text x="60" y="118" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">N-TURF<tspan fill="#d9a441">.net</tspan></text>
<text x="62" y="172" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="700" letter-spacing="8" fill="#d9a441">TA-GA-DADA</text>
<text x="60" y="300" font-family="Arial, Helvetica, sans-serif" font-size="104" font-weight="800" fill="#ffffff">ALLEZ,</text>
<text x="60" y="425" font-family="Arial, Helvetica, sans-serif" font-size="118" font-weight="800" fill="#e8b64c">J'AI PÉTÉ</text>
<text x="60" y="550" font-family="Arial, Helvetica, sans-serif" font-size="118" font-weight="800" fill="#e8b64c">LES CÂBLES !</text>
<rect x="48" y="590" width="984" height="110" rx="18" fill="#d9a441"/>
<text x="540" y="666" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="62" font-weight="800" fill="#0a2547">Je fais un ${echapper(c.jeu.type)} à ${echapper(c.hippo)}</text>
<text x="540" y="815" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${tailleNumeros}" font-weight="800" fill="#e8b64c">${numeros}</text>
${noms}
<text x="60" y="${yApresNoms + 30}" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="600" fill="#ffffff">${echapper(c.prix)} · départ ${echapper(c.depart)}</text>
<text x="60" y="${yApresNoms + 110}" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700" fill="#ffffff">Bruno Turfiste</text>
</svg>`;
}

// Annonce Paddock validée par Bruno : image entière, sans recadrage.
function imagePaddockAnnonce() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
<image href="${IMAGE_PADDOCK_ANNONCE}" x="0" y="0" width="1080" height="1350" preserveAspectRatio="xMidYMid meet"/>
</svg>`;
}

// Fiche spéciale « nouvel algorithme Quinté+ » (31/12/2026, demande de
// Bruno) : affiche verticale fabriquée depuis la vraie capture de la page
// Mon algorithme, N-TURF.net en gros et TA-GA-DADA plus petit, choix du
// membre en phrases courtes, bas de l'image libre pour l'auteur et les
// boutons du fil. Aucune provenance, aucune méthode, aucune promesse.
function imageAlgorithmeQuinteBrunoTurfiste() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<image href="${IMAGE_ALGORITHME_QUINTE}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
</svg>`;
}

// Fiche spéciale « algorithme et arrivée du jour » (31/12/2026, demande
// de Bruno) : capture agrandie, sélection ressortie et arrivée du jour
// en très gros. Aucune provenance, aucune méthode, aucune promesse.
function imageAlgorithmeQuinteArriveeBrunoTurfiste() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<image href="${IMAGE_ALGORITHME_QUINTE_ARRIVEE}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
</svg>`;
}

// Fiche spéciale « idée lumineuse » : Bruno Turfiste cherche comment gérer
// son budget, puis découvre l'outil de gestion de capital dans son espace
// personnel, en cliquant sur son pseudo. Le geste est montré simplement,
// aucune promesse de gain, pas de martingale.
function imageGestionCapitalBrunoTurfiste(fond) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<defs><linearGradient id="voile" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#0a2547" stop-opacity="0.92"/>
<stop offset="0.58" stop-color="#0a2547" stop-opacity="0.68"/>
<stop offset="0.78" stop-color="#0a2547" stop-opacity="0"/>
</linearGradient></defs>
<image href="${fond}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
<rect x="0" y="0" width="1080" height="1500" fill="url(#voile)"/>
<text x="60" y="118" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">N-TURF<tspan fill="#d9a441">.net</tspan></text>
<text x="62" y="172" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="700" letter-spacing="8" fill="#d9a441">TA-GA-DADA</text>
<text x="60" y="292" font-family="Arial, Helvetica, sans-serif" font-size="72" font-weight="800" fill="#ffffff">JE N'ARRIVAIS PAS</text>
<text x="60" y="380" font-family="Arial, Helvetica, sans-serif" font-size="72" font-weight="800" fill="#ffffff">À GÉRER MON BUDGET…</text>
<text x="60" y="520" font-family="Arial, Helvetica, sans-serif" font-size="104" font-weight="800" fill="#e8b64c">IDÉE</text>
<text x="60" y="640" font-family="Arial, Helvetica, sans-serif" font-size="104" font-weight="800" fill="#e8b64c">LUMINEUSE !</text>
<rect x="48" y="690" width="984" height="150" rx="18" fill="#d9a441"/>
<text x="540" y="752" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="56" font-weight="800" fill="#0a2547">L'outil de gestion de capital</text>
<text x="540" y="820" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="56" font-weight="800" fill="#0a2547">est déjà sur N-TURF !</text>
<text x="60" y="940" font-family="Arial, Helvetica, sans-serif" font-size="58" font-weight="700" fill="#ffffff">1 · Je clique sur mon pseudo</text>
<text x="60" y="1024" font-family="Arial, Helvetica, sans-serif" font-size="58" font-weight="700" fill="#ffffff">2 · Mon espace personnel</text>
<text x="60" y="1108" font-family="Arial, Helvetica, sans-serif" font-size="58" font-weight="700" fill="#ffffff">3 · Gestion de capital</text>
<text x="60" y="1210" font-family="Arial, Helvetica, sans-serif" font-size="50" font-weight="600" fill="#ffffff">Capital · écart · mise de base · plafond</text>
<text x="60" y="1290" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700" fill="#ffffff">Bruno Turfiste</text>
</svg>`;
}

// Fiche spéciale « ça sert, de se servir du réducteur sur N-TURF »
// (30/12/2026, Bruno après l'arrivée du Quinté+ de Deauville) : arrivée
// réelle en gros, ticket Multi rentré, bases gardées, Flexi sans
// exploser le budget de course, les deux autres tickets non rentrés dit
// honnêtement. Aucune promesse de gain, aucun argent réel.
function imageReducteurBrunoTurfiste(fond) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<defs><linearGradient id="voile" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#0a2547" stop-opacity="0.92"/>
<stop offset="0.58" stop-color="#0a2547" stop-opacity="0.68"/>
<stop offset="0.8" stop-color="#0a2547" stop-opacity="0"/>
</linearGradient></defs>
<image href="${fond}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
<rect x="0" y="0" width="1080" height="1550" fill="url(#voile)"/>
<text x="60" y="118" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">N-TURF<tspan fill="#d9a441">.net</tspan></text>
<text x="62" y="172" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="700" letter-spacing="8" fill="#d9a441">TA-GA-DADA</text>
<text x="60" y="292" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">ÇA SERT, DE SE SERVIR</text>
<text x="60" y="392" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#e8b64c">DU RÉDUCTEUR</text>
<text x="60" y="492" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">SUR N-TURF !</text>
<text x="60" y="600" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="700" fill="#ffffff">Quinté+ de Deauville · Prix de Giverny</text>
<rect x="48" y="640" width="984" height="130" rx="18" fill="#d9a441"/>
<text x="540" y="700" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="800" fill="#0a2547">ARRIVÉE</text>
<text x="540" y="758" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="64" font-weight="800" fill="#0a2547">4 · 7 · 12 · 14 · 16</text>
<text x="60" y="880" font-family="Arial, Helvetica, sans-serif" font-size="58" font-weight="700" fill="#ffffff">Mes bases gardées,</text>
<text x="60" y="962" font-family="Arial, Helvetica, sans-serif" font-size="58" font-weight="700" fill="#ffffff">mon Multi est rentré :</text>
<text x="540" y="1090" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="120" font-weight="800" fill="#e8b64c">12 · 7 · 8 · 4 · 14</text>
<text x="60" y="1180" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="600" fill="#ffffff">En Flexi, sans exploser mon budget de course.</text>
<text x="60" y="1256" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="600" fill="#ffffff">Les deux autres tickets, non : je vous le dis.</text>
<text x="60" y="1340" font-family="Arial, Helvetica, sans-serif" font-size="50" font-weight="700" fill="#ffffff">Le réducteur, c'est dans le course par course.</text>
<text x="60" y="1420" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700" fill="#ffffff">Bruno Turfiste</text>
</svg>`;
}

// L'image du bilan de la journée : chaque coup de cœur du jour et sa
// place réelle à l'arrivée, associé compris, générée depuis les
// arrivées du site. N-TURF.net en gros, TA-GA-DADA plus petit.
function imageBilanBrunoTurfiste(bilan, fond) {
  const dit = (pl) => pl === 1 ? '1er' : pl ? pl + 'e' : 'pas à l\'arrivée';
  const lignes = bilan.lignes.slice(0, 8).map((l, i) => {
    const y = 640 + i * 92;
    return `<text x="60" y="${y}" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="700" fill="#ffffff">R${l.c.reunion}C${l.c.course} · ${l.c.coeur.num} ${echapper(l.c.coeur.nom)} : ${dit(l.placeCoeur)}</text>`
      + `<text x="60" y="${y + 44}" font-family="Arial, Helvetica, sans-serif" font-size="38" font-weight="600" fill="#d9a441">associé ${l.c.associe.num} ${echapper(l.c.associe.nom)} : ${dit(l.placeAssocie)}</text>`;
  }).join('\n');
  const victoires = bilan.lignes.filter((l) => l.placeCoeur === 1).length;
  const quatre = bilan.lignes.filter((l) => l.placeCoeur && l.placeCoeur <= 4).length;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
<defs><linearGradient id="voile" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#0a2547" stop-opacity="0.94"/>
<stop offset="0.72" stop-color="#0a2547" stop-opacity="0.78"/>
<stop offset="0.9" stop-color="#0a2547" stop-opacity="0"/>
</linearGradient></defs>
<image href="${fond}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
<rect x="0" y="0" width="1080" height="1650" fill="url(#voile)"/>
<text x="60" y="118" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">N-TURF<tspan fill="#d9a441">.net</tspan></text>
<text x="62" y="172" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="700" letter-spacing="8" fill="#d9a441">TA-GA-DADA</text>
<text x="60" y="300" font-family="Arial, Helvetica, sans-serif" font-size="76" font-weight="800" fill="#ffffff">ALORS, VOUS</text>
<text x="60" y="392" font-family="Arial, Helvetica, sans-serif" font-size="76" font-weight="800" fill="#ffffff">AVEZ SUIVI ?</text>
<rect x="48" y="440" width="984" height="96" rx="18" fill="#d9a441"/>
<text x="540" y="506" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="56" font-weight="800" fill="#0a2547">Le bilan de ma journée</text>
${lignes}
<text x="60" y="1440" font-family="Arial, Helvetica, sans-serif" font-size="50" font-weight="800" fill="#e8b64c">${victoires} victoire${victoires > 1 ? 's' : ''} · ${quatre} dans les quatre premiers</text>
<text x="60" y="1520" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700" fill="#ffffff">Bruno Turfiste · à demain, même passion !</text>
</svg>`;
}
