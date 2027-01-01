// Coups de cœur de Bruno Turfiste dans TA-GA-DADA (autorisation durable de
// Bruno le 30/12/2026 : publications automatiques, sans validation course par
// course, dans le cadre validé avec lui).
//
// Comment les choix du jour entrent ici : chaque soir, quand le test de jeu
// du lendemain est préparé et ses choix figés, l'agent qui prépare le test
// ajoute ici la journée du lendemain, une ou deux réunions principales du
// jour, courses choisies parmi les plus intéressantes pour le fil, pas
// toutes les courses, course du Quinté+ et course du Pick 5 toujours
// incluses, départs espacés pour garder au maximum une image toutes les
// trente minutes, publiée environ trente minutes avant le départ.
// Aucune mise, aucune méthode, aucune promesse de gain : seulement le coup
// de cœur et l'associé, avec leurs numéros et leurs noms exacts.
// Un jour sans choix figé ici : aucune publication, rien n'est inventé.
//
// Format d'une journée :
// 'AAAA-MM-JJ': [
//   { hippo: 'Deauville', reunion: 1, course: 1, prix: 'Prix de Giverny',
//     depart: '13h55', discipline: 'galop',
//     coeur: { num: 12, nom: 'Her Christopher' },
//     associe: { num: 3, nom: 'Olympic Goal' } },
// ]
// L'heure de départ est l'heure de Paris. Les anciennes journées peuvent
// rester ici, elles ne sont plus publiées une fois la course courue.
//
// Variante fun occasionnelle (demande de Bruno le 30/12/2026) : une ou deux
// courses par jour au maximum peuvent porter en plus un champ
//   jeu: { type: 'Trio', chevaux: [{ num: 12, nom: 'Her Christopher' }, ...] }
// Fiche avec son (demande de Bruno le 30/12/2026) : chaque course porte
// aussi un champ son: '/audio/bt-AAAA-MM-JJ-rNcN.mp3.b64', la voix d'homme
// du personnage, même voix chaleureuse d'une fiche à l'autre (voix de
// synthèse masculine française « Heartfelt Violin », avocado_v2:vdc_2561_fr_fr,
// jamais la voix réelle de Bruno ni celle d'Hervé), qui annonce le coup de
// cœur et l'associé en une douzaine de secondes. Chaque soir, l'agent qui
// ajoute la journée du lendemain génère les sons avec cette même voix,
// les allège en mono 48 kb/s, les encode en base64 dans audio/, et retire
// les sons de plus de deux semaines. Sans champ son, la fiche reste une
// image seule, rien n'est inventé.
//
// ou type 'Multi'. L'image de cette course devient alors « Allez, j'ai
// pété les câbles ! Je fais un Trio / un Multi », à la place du coup de
// cœur, même heure et même cadence. Composition honnête : le coup de cœur
// et l'associé, complétés par les numéros visibles de la synthèse
// publique de la course. Aucune mise affichée, aucune promesse de gain.

// Fiches spéciales occasionnelles, hors coup de cœur d'une course : une idée
// ou un geste du site raconté par le personnage, programmée dans une fenêtre
// libre pour respecter le plafond d'une image toutes les trente minutes et
// ne jamais retarder le Quinté+ ni le Pick 5. Aucune promesse de gain.
export const FICHES_SPECIALES_BRUNO_TURFISTE = {
  // Vendredi 01/01/2027 : annonce validée par Bruno après l'installation
  // prouvée de l'icône Paddock sur son téléphone.
  '2027-01-01': [
    { cle: 'paddock-annonce-adresse', publication: '10h35', fond: 0,
      titre: 'Nouveau : Paddock a son adresse',
      description: 'Ouvrez paddock.n-turf.net dans Chrome, touchez « Enregistrer Paddock sur mon téléphone », puis acceptez l’installation. Une icône Paddock, rien que Paddock. N-TURF reste à sa place.' },
  ],
  // Jeudi 31/12/2026 à 15h50 : Bruno demande une image de présentation du
  // nouvel algorithme Quinté+ des membres, publiée dans TA-GA-DADA depuis
  // sa capture de la page. Aucune provenance, aucune méthode, aucune
  // promesse de gain.
  '2026-12-31': [
    { cle: 'nouvel-algorithme-quinte', publication: '15h50', fond: 0,
      titre: 'Nouveau sur N-TURF : Mon algorithme Quinté+, pour les membres connectés',
      description: 'Croisez les classements, les lignes et les colonnes du tableau, les 1ers cités des croisements, la ferrure, le driver et la cote. Choisissez de 1 à 8 chevaux, vos réglages restent gardés sur votre compte. Onglet « Mon algorithme », dans la barre Quinté+.' },
    // Jeudi 31/12/2026 à 16h10 : nouvelle fiche demandée par Bruno, image
    // agrandie pour voir le résultat de l'algorithme du jour, avec
    // l'arrivée du jour marquée. Aucune promesse de gain.
    { cle: 'nouvel-algorithme-quinte-arrivee', publication: '16h10', fond: 0,
      titre: 'Mon algorithme Quinté+ : la sélection du jour et l’arrivée 14-12-9-4-8',
      description: 'Sélection ressortie aujourd’hui : 9 · 14 · 5 · 8 · 10 · 12 · 4. Arrivée du jour : 14 · 12 · 9 · 4 · 8. Croisez les classements, les lignes, les colonnes et les 1ers cités des croisements, choisissez de 1 à 8 chevaux, vos réglages restent gardés sur votre compte. Onglet « Mon algorithme », dans la barre Quinté+.' },
  ],
  // Mercredi 30/12/2026 à 12h30 : fenêtre libre entre Pontchâteau C3
  // (11h53) et le Trio du Quinté+ (13h25). Bruno a eu l'idée avant de
  // partir, les membres n'ont sans doute pas vu l'outil de gestion de
  // capital dans leur espace personnel, en cliquant sur leur pseudo.
  '2026-12-30': [
    { cle: 'gestion-capital', publication: '12h30', fond: 3,
      son: '/audio/bt-2026-12-30-gestion-capital.mp3.b64',
      titre: "Idée lumineuse : l'outil de gestion de capital est dans mon espace personnel" },
    // Mercredi 30/12/2026 à 14h30 : fenêtre libre entre Deauville C2
    // (14h00) et Deauville C5 (15h45), plafond d'une image toutes les
    // trente minutes respecté. Bruno, après l'arrivée du Quinté+ de
    // Deauville (4, 7, 12, 14, 16) et sa capture de ses tickets du
    // réducteur : « ça sert de se servir du réducteur sur N-TURF », à
    // mettre sur le fil. Son Multi 12, 7, 8, 4, 14 est rentré, les
    // deux autres tickets non, dit honnêtement. Aucune promesse de gain.
    { cle: 'reducteur-quinte', publication: '14h30', fond: 1,
      son: '/audio/bt-2026-12-30-reducteur.mp3.b64',
      titre: "Ça sert, de se servir du réducteur sur N-TURF ! Quinté de Deauville, arrivée 4-7-12-14-16" },
    // Mercredi 30/12/2026 à 19h00, après le Pick 5 (départ 18h00) :
    // bilan de la journée raconté par Bruno Turfiste, idée de Bruno le
    // 30/12/2026 avant de partir. Publiée seulement quand toutes les
    // arrivées des fiches coup de cœur du jour sont connues, texte et
    // image générés depuis les arrivées réelles du site, jamais un
    // résultat inventé. Le son raconté, même voix d'homme, est ajouté
    // ce soir une fois les arrivées connues.
    { cle: 'bilan-journee', publication: '19h00', fond: 2,
      son: '/audio/bt-2026-12-30-bilan.mp3.b64',
      titre: 'Alors, vous avez suivi ? Le bilan de ma journée' },
  ],
};

export const CHOIX_BRUNO_TURFISTE = {
  // Mercredi 30/12/2026 : Réunion 1 Deauville (galop) et Pontchâteau (trot),
  // courses choisies, huit images dans la journée.
  '2026-12-30': [
    { hippo: 'Pontchâteau', reunion: 3, course: 1, prix: 'Prix du Café PMU « Le Myros »', depart: '11h19', discipline: 'trot',
      // Bruno a demandé le 30/12/2026 à 10h28 de publier déjà cette
      // première fiche, au lieu de 10h49.
      publication: '10h28',
      son: '/audio/bt-2026-12-30-r3c1.mp3.b64',
      coeur: { num: 17, nom: 'Mystic Man' }, associe: { num: 3, nom: 'Mae Scott' } },
    { hippo: 'Pontchâteau', reunion: 3, course: 2, prix: 'Prix de la Ville de Pontchâteau', depart: '11h51', discipline: 'trot',
      son: '/audio/bt-2026-12-30-r3c2.mp3.b64',
      coeur: { num: 13, nom: 'Lubie de Celiniere' }, associe: { num: 18, nom: 'Lara de Chenu' } },
    { hippo: 'Pontchâteau', reunion: 3, course: 3, prix: 'Prix de la Société du Trotteur Français', depart: '12h23', discipline: 'trot',
      son: '/audio/bt-2026-12-30-r3c3.mp3.b64',
      coeur: { num: 10, nom: 'Kalathas du Bocage' }, associe: { num: 13, nom: 'Kontessa Dream' } },
    // Variante fun du jour : Trio sur la course du Quinté+, coup de cœur,
    // associé et troisième numéro visible de la synthèse publique.
    { hippo: 'Deauville', reunion: 1, course: 1, prix: 'Prix de Giverny', depart: '13h55', discipline: 'galop',
      son: '/audio/bt-2026-12-30-r1c1.mp3.b64',
      coeur: { num: 12, nom: 'Her Christopher' }, associe: { num: 3, nom: 'Olympic Goal' },
      jeu: { type: 'Trio', chevaux: [
        { num: 12, nom: 'Her Christopher' },
        { num: 3, nom: 'Olympic Goal' },
        { num: 14, nom: 'Hermes Wood' },
      ] } },
    { hippo: 'Deauville', reunion: 1, course: 2, prix: "Prix de l'Hermeraie", depart: '14h30', discipline: 'galop',
      son: '/audio/bt-2026-12-30-r1c2.mp3.b64',
      coeur: { num: 9, nom: 'The Little Swan' }, associe: { num: 7, nom: 'Sainte Marthe' } },
    { hippo: 'Deauville', reunion: 1, course: 5, prix: 'Prix de la Pierre aux Fées', depart: '16h15', discipline: 'galop',
      son: '/audio/bt-2026-12-30-r1c5.mp3.b64',
      coeur: { num: 2, nom: 'Lovely Warrior' }, associe: { num: 1, nom: 'Divo Two Times' } },
    { hippo: 'Deauville', reunion: 1, course: 6, prix: 'Prix du Pont Japonais', depart: '16h50', discipline: 'galop',
      son: '/audio/bt-2026-12-30-r1c6.mp3.b64',
      coeur: { num: 6, nom: 'Neuschwanstein' }, associe: { num: 5, nom: 'Timea' } },
    { hippo: 'Deauville', reunion: 1, course: 8, prix: "Prix de l'Atelier des Nymphéas", depart: '18h00', discipline: 'galop',
      son: '/audio/bt-2026-12-30-r1c8.mp3.b64',
      coeur: { num: 3, nom: 'Marques' }, associe: { num: 11, nom: 'Dari River' } },
  ],
};
