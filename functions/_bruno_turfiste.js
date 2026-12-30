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
        VALUES (?, 'nturf', ?, ?, ?, ?, ?, NULL, 'jour', ?, 'valide', ?, ?, ?, 'photo', 'vitrine', NULL, ?)`)
        .bind(u.id, cle, image, image, image, s.titre, jour,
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
export function imageBrunoTurfiste(jour, index) {
  // Fiches spéciales : index à partir de 100.
  if (index >= 100) {
    const s = (FICHES_SPECIALES_BRUNO_TURFISTE[jour] || [])[index - 100];
    if (!s) return null;
    const fondSpecial = FONDS_BRUNO_TURFISTE[(s.fond || 0) % FONDS_BRUNO_TURFISTE.length];
    if (s.cle === 'gestion-capital') return imageGestionCapitalBrunoTurfiste(fondSpecial);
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
