// Version suédoise (05/12/2026) : chargée par site.js quand le visiteur choisit 🇸🇪 Svenska.
// Les textes connus sont remplacés par leur traduction (menus, Les Acteurs des courses, annuaire, fiches).
// Le reste du site garde lang="fr" : le navigateur du visiteur propose alors de traduire automatiquement ce qui reste.
(function(){
  var D = {
    // Les métiers du cheval (19/12/2026)
    "L'Italie vient d'ouvrir sur Turf Pro : les professionnels italiens peuvent déjà créer leur page. L'annuaire et les fiches des chevaux d'Italie arrivent bientôt.": "Italien har precis öppnat på Turf Pro: italienska yrkesfolk kan redan skapa sin sida. Registret och hästkorten för Italien kommer snart.", "Italie": "Italien", "Votre nom ou celui de votre entreprise": "Ditt namn eller ditt företags namn", "Le nom de votre école ou de votre campus": "Namnet på din skola", "Les métiers du cheval": "Yrken kring hästen", "Autour de chaque cheval de course, il y a toute une équipe. Trouvez les professionnels de votre région, ou présentez votre métier.": "Bakom varje tävlingshäst finns ett helt team. Hitta yrkesfolk i din region, eller presentera ditt yrke.", "Tous": "Alla", "Maréchal-ferrant": "Hovslagare", "Vétérinaire équin": "Hästveterinär", "Ostéopathe, dentiste, soins du cheval": "Osteopat, tandvård, hästvård", "Transporteur de chevaux": "Hästtransportör", "Sellier / équipementier": "Sadelmakare / utrustning", "Pré-entraînement / débourrage": "Förträning / inkörning", "Photographe / vidéaste": "Fotograf / filmare", "Agent de jockeys / courtier": "Jockeyagent / mäklare", "Métier du cheval": "Hästyrke", "Lequel ?": "Vilket?", "Aucune page pour ce métier dans ce pays pour l'instant.": "Ingen sida för det här yrket i det här landet ännu.", "Vous êtes du métier ? Créez la première →": "Är du i branschen? Skapa den första →", "Vous êtes du métier ?": "Är du i branschen?", "Créer ma page": "Skapa min sida", "Maréchal-ferrant, vétérinaire, ostéopathe, transporteur, sellier, photographe… Votre page est gratuite.": "Hovslagare, veterinär, osteopat, transportör, sadelmakare, fotograf… Din sida är gratis.", "Présentez votre travail, vos photos, la zone où vous intervenez et comment vous joindre. Vous la gérez vous-même, depuis votre téléphone.": "Presentera ditt arbete, dina bilder, området där du arbetar och hur man når dig. Du sköter den själv, från din telefon.", "Chaque page est vérifiée par N-TURF avant d'être publiée. Vous pouvez la faire retirer à tout moment.": "Varje sida kontrolleras av N-TURF innan den publiceras. Du kan få den borttagen när som helst.", "Le mot du professionnel": "Yrkespersonens ord", "École / formation": "Skola / utbildning",
    // Accueil en trois mondes (18/12/2026)
    'Choisissez votre monde.': 'Välj din värld.', 'Le jeu du turfiste': 'Spelarens värld', 'Courses du jour, synthèses, Balançoire, arrivées': 'Dagens lopp, sammanställningar, Balançoire, resultat', 'Le monde des pros': 'Proffsens värld', 'Éleveurs, étalons, entraîneurs, drivers, annonces': 'Uppfödare, hingstar, tränare, kuskar, annonser', 'Le jeu du propriétaire': 'Ägarspelet', 'Vivez le rêve de propriétaire, en virtuel': 'Lev drömmen som hästägare, virtuellt', 'Entrer →': 'Gå in →', 'Découvrir →': 'Upptäck →', 'Bientôt': 'Snart',
    'Le collectif des passionnés de courses hippiques de tous horizons': 'Kollektivet för alla som älskar hästsport, oavsett var de kommer ifrån', 'Réunis par une même passion': 'Förenade av en gemensam passion',
    'Ticket': 'Kupong', 'Repérés': 'Spikar',
    'Hong Kong ↓': 'Hongkong ↓',
    'Allemagne': 'Tyskland', 'Pays-Bas': 'Nederländerna', 'Allemagne ↓': 'Tyskland ↓', 'Pays-Bas ↓': 'Nederländerna ↓',
    'Course par course': 'Lopp för lopp',
    'À l\'étranger': 'Utomlands',
    'Norvège': 'Norge',
    'Danemark': 'Danmark',
    'Analyse Quinté': 'Quinté-analys',
    'Analyse Quinté · Hippodrome': 'Quinté-analys · Hippodrome',
    'Belgique': 'Belgien',
    ' Belgique': ' Belgien',
    'Belgique ↓': 'Belgien ↓',
    'Les hippodromes de Belgique arrivent bientôt.': 'Belgiens travbanor kommer snart.',
    'Belgique : les réunions belges (Mons…) du programme PMU.': 'Belgien: de belgiska tävlingarna (Mons…) i PMU:s program.',
    'Programme international': 'Internationellt program',
    'Course par course – à l\'étranger': 'Lopp för lopp – utomlands',
    'Les courses de trot en Suède, en Finlande, en Norvège et au Danemark : réunions, partants, drivers, entraîneurs et arrivées officielles.': 'Travloppen i Sverige, Finland, Norge och Danmark: tävlingsdagar, startande hästar, kuskar, tränare och officiella resultat.',
    'Programme public d\'ATG, mis à jour au fil de la journée. Finlande, Norvège, Danemark : les réunions que publie ATG. Heures à l\'heure de Paris.': 'ATG:s offentliga program, uppdateras under dagen. Finland, Norge, Danmark: de tävlingsdagar som ATG publicerar. Tider i svensk tid.',
    'Pas de course dans ce pays ce jour-là dans le programme d\'ATG, ou le programme n\'est pas encore arrivé.': 'Inga lopp i det här landet den dagen i ATG:s program, eller så har programmet inte kommit än.',
    'Créé automatiquement à partir des partants officiels des courses norvégiennes publiées par ATG et mis à jour chaque jour : chevaux au départ, résultats officiels.': 'Skapas automatiskt utifrån de officiella startlistorna för norska lopp som ATG publicerar och uppdateras varje dag: startande hästar, officiella resultat.',
    'Créé automatiquement à partir des partants officiels des courses danoises publiées par ATG et mis à jour chaque jour : chevaux au départ, résultats officiels.': 'Skapas automatiskt utifrån de officiella startlistorna för danska lopp som ATG publicerar och uppdateras varje dag: startande hästar, officiella resultat.',
    'Les hippodromes de Norvège arrivent bientôt.': 'Norges travbanor kommer snart.',
    'Les hippodromes du Danemark arrivent bientôt.': 'Danmarks travbanor kommer snart.',
    'Joue sur les courses de trot de Suède, de Finlande, de Norvège et du Danemark, comme un vrai turfiste, en neurones (aucun argent réel). Une tirelire et un classement par pays, à part de La Balançoire française.': 'Spela på travloppen i Sverige, Finland, Norge och Danmark som en riktig travspelare, med neuroner (inga riktiga pengar). En spargris och en topplista per land, skilda från den franska La Balançoire.',
    'Cheval à vendre ou à louer, saillie, emploi, matériel, service : l\'annonce est gratuite. Elle est en ligne après vérification par N-TURF.': 'Häst till salu eller uthyrning, betäckning, jobb, utrustning, tjänst: annonsen är gratis. Den publiceras efter granskning av N-TURF.',
    'Petites annonces': 'Annonser',
    'Déposer une annonce': 'Lägg in en annons',
    'Mes annonces': 'Mina annonser',
    'Une annonce à passer ?': 'Vill du annonsera?',
    'Rechercher dans les annonces…': 'Sök i annonserna…',
    'Chevaux à vendre ou à louer, saillies, emploi, matériel et services. Gratuites, vérifiées par N-TURF avant d\'être en ligne.': 'Hästar till salu eller uthyrning, betäckningar, jobb, utrustning och tjänster. Gratis, granskas av N-TURF innan de publiceras.',
    'Chevaux à louer': 'Hästar att hyra',
    'Saillies': 'Betäckningar',
    'Emploi': 'Jobb',
    'Matériel': 'Utrustning',
    'Services': 'Tjänster',
    'Divers': 'Övrigt',
    'Contact :': 'Kontakt:',
    'Envoyer mon annonce': 'Skicka min annons',
    'Voir les annonces ›': 'Se annonserna ›',
    'La Balançoire – Suède · Finlande': 'La Balançoire – Sverige · Finland',
    'La Balançoire à l\'étranger': 'La Balançoire utomlands',
    'Jouer à La Balançoire sur ces courses': 'Spela La Balançoire på de här loppen',
    'Valider ma sélection': 'Bekräfta mitt spel',
    'Mes dernières sélections': 'Mina senaste spel',
    'Classement du mois': 'Månadens topplista',
    'Les règles': 'Reglerna',
    'Me connecter': 'Logga in',
    'Connecte-toi pour jouer à La Balançoire.': 'Logga in för att spela La Balançoire.',
    'disponibles': 'tillgängliga',
    'à la banque': 'på banken',
    'dette Picsou': 'skuld till Picsou',
    'engagés': 'insatta',
    'À la banque': 'Till banken',
    'Retirer': 'Ta ut',
    'Rembourser Picsou': 'Betala Picsou',
    'Mes sélections sur cette course': 'Mina spel på det här loppet',
    'en attente': 'väntar',
    'perdu': 'förlorat',
    'Annuler': 'Ångra',
    'Choisis un type de jeu.': 'Välj en spelform.',
    'Programme du jour': 'Dagens program',
    'Programme Suède · Finlande': 'Program Sverige · Finland',
    'Les courses de trot en Suède et en Finlande : réunions, partants, drivers, entraîneurs et arrivées officielles.': 'Travloppen i Sverige och Finland: tävlingsdagar, startande hästar, kuskar, tränare och officiella resultat.',
    'Aujourd\'hui': 'Idag',
    'Demain': 'Imorgon',
    'N°': 'Nr',
    'Arrivée :': 'Resultat:',
    'autostart': 'autostart',
    'volte': 'voltstart',
    'Les partants de cette course arrivent dans quelques minutes : revenez un peu plus tard.': 'Startlistan för loppet kommer om några minuter: kom tillbaka lite senare.',
    'Pas de course en Suède ce jour-là, ou le programme n\'est pas encore arrivé.': 'Inga lopp i Sverige den dagen, eller så har programmet inte kommit än.',
    'Pas de course en Finlande ce jour-là dans le programme d\'ATG, ou le programme n\'est pas encore arrivé.': 'Inga lopp i Finland den dagen i ATG:s program, eller så har programmet inte kommit än.',
    'Programme indisponible pour le moment.': 'Programmet är inte tillgängligt just nu.',
    'Programme public d\'ATG, mis à jour au fil de la journée. Finlande : les réunions que publie ATG (Vermo et les grandes réunions). Heures à l\'heure de Paris.': 'ATG:s offentliga program, uppdateras under dagen. Finland: de tävlingsdagar som ATG publicerar (Vermo och de stora dagarna). Tider i svensk tid.',
    // En-tête, menus, pied de page
    'Menu': 'Meny', 'Accueil': 'Hem', 'Pronostics ▾': 'Tips ▾', 'Les Acteurs des courses ▾': 'Aktörerna inom travet ▾',
    'Créateurs de contenu': 'Innehållsskapare', '● En live': '● Live nu', "S'inscrire": 'Registrera dig', 'Déconnexion': 'Logga ut',
    'Le collectif des passionnés de courses hippiques': 'Kollektivet för alla som älskar hästsport', 'Réunis par la même passion': 'Förenade av samma passion',
    'Pronostics': 'Tips', 'Le Journal N-TURF': 'N-TURF Journalen', 'Pronos Quinté+': 'Quinté+ tips', 'Concours Quinté+': 'Quinté+ tävling', 'Études Quinté+': 'Quinté+ studier',
    'Ticket de Bruno': 'Brunos kupong', 'Pronos course par course': 'Tips lopp för lopp', 'La Balançoire – le prono des membres': 'La Balançoire – medlemmarnas tips',
    'Études course par course': 'Studier lopp för lopp', 'Analyses': 'Analyser', 'Pronos Hippodrome': 'Hippodromes tips', 'Repérés de Fanny': 'Fannys spikar',
    'Vitrine des pronostiqueurs': 'Tipsarnas skyltfönster', 'Tchat': 'Chatt', 'Outils': 'Verktyg', 'Statistiques': 'Statistik', 'Arrivées et rapports': 'Resultat och odds',
    'Archives': 'Arkiv', 'Espace membres': 'Medlemssidor', 'Rejoindre N-TURF': 'Gå med i N-TURF', 'Présentation': 'Presentation',
    'Les Acteurs des courses': 'Aktörerna inom travet', 'Éleveurs': 'Uppfödare', 'Entraîneurs': 'Tränare', 'Écuries de propriétaires': 'Ägarstall',
    'Jockeys et drivers': 'Kuskar och jockeys', 'Tous les hippodromes': 'Alla travbanor', 'Hippodromes': 'Travbanor', 'Espace pro : ma fiche': 'Proffssida: min sida',
    'Installer l\'application': 'Installera appen', 'Contactez-nous': 'Kontakta oss', 'Plan du site': 'Webbplatskarta', 'Confidentialité': 'Integritet',
    'Jeu responsable · Interdit aux mineurs': 'Spela ansvarsfullt · Förbjudet för minderåriga', 'Pays :': 'Land:', 'France': 'Frankrike', 'Suède': 'Sverige',
    // Présentation des Acteurs des courses
    'Éleveurs · Entraîneurs · Écuries de propriétaires · Jockeys et drivers · Hippodromes': 'Uppfödare · Tränare · Ägarstall · Kuskar och jockeys · Travbanor',
    'Éleveurs · Entraîneurs · Écuries de propriétaires · Jockeys et drivers': 'Uppfödare · Tränare · Ägarstall · Kuskar och jockeys',
    'Derrière chaque cheval, il y a des femmes et des hommes. N-TURF leur ouvre ses pages, pour que les passionnés découvrent ceux qui font les courses.': 'Bakom varje häst finns kvinnor och män. N-TURF öppnar sina sidor för dem, så att alla travälskare får lära känna dem som gör sporten.',
    'En 30 secondes : ce que N-TURF vous propose': 'På 30 sekunder: det här erbjuder N-TURF dig',
    'Un espace pour tout le monde des courses': 'En plats för hela travvärlden',
    "N-TURF est le collectif des passionnés de courses hippiques. Nos membres suivent les chevaux tous les jours : ils ont envie de savoir d'où ils viennent, qui les prépare et qui les fait courir. Cet espace est fait pour vous présenter à eux.": 'N-TURF är kollektivet för alla som älskar hästsport. Våra medlemmar följer hästarna varje dag: de vill veta var de kommer ifrån, vem som tränar dem och vem som äger dem. Här kan du presentera dig för dem.',
    'On y parle des chevaux et du métier. Il ne contient aucun pronostic.': 'Här pratar vi om hästarna och yrket. Här finns inga speltips.',
    'Trois rubriques': 'Avdelningar', 'Votre élevage, vos souches, vos produits et leurs résultats, vos chevaux à vendre.': 'Ditt uppfödningsstall, dina stammar, dina avkommor och deras resultat, dina hästar till salu.',
    'Voir un exemple →': 'Se ett exempel →', "Votre écurie d'entraînement, votre effectif, vos partants, le mot de l'entraîneur.": 'Ditt träningsstall, dina hästar, dina starter, tränarens ord.',
    "Les 257 hippodromes de France : plan d'accès, itinéraire, disciplines et prochaines réunions.": 'Frankrikes 257 banor: vägbeskrivning, karta, grenar och kommande tävlingsdagar.',
    'Voir les hippodromes →': 'Se banorna →', "Un propriétaire ou un groupement d'amis : vos couleurs, vos chevaux, la vie de l'écurie.": 'En ägare eller ett kompisgäng: era färger, era hästar, livet i stallet.',
    'Professionnels et amateurs : montes, victoires et résultats officiels, mis à jour chaque jour.': 'Proffs och amatörer: uppsittningar, segrar och officiella resultat, uppdaterade varje dag.',
    "Voir l'annuaire ›": 'Se registret ›', 'Ce que votre page peut contenir': 'Det här kan din sida innehålla',
    'Votre présentation': 'Din presentation', ': votre histoire, votre région, vos photos.': ': din historia, din region, dina bilder.',
    'Vos chevaux et leurs résultats': 'Dina hästar och deras resultat', ', repris des résultats officiels des courses.': ', hämtade från de officiella resultaten.',
    'Vos prochains partants': 'Dina kommande starter', ", pour que nos membres vous suivent sur l'hippodrome.": ', så att våra medlemmar kan följa dig på banan.',
    'Vos annonces': 'Dina annonser', ": chevaux à vendre, places à l'entraînement, recherche de personnel.": ': hästar till salu, lediga träningsplatser, personal sökes.',
    'Vous gardez la main': 'Du bestämmer', 'Vous écrivez vous-même': 'Du skriver själv', 'sur votre page, ou vous nous envoyez vos textes et vos photos : nous les mettons en ligne pour vous.': 'på din sida, eller skickar dina texter och bilder till oss: vi lägger ut dem åt dig.',
    "Vos textes et vos photos ne sont publiés qu'avec votre accord": 'Dina texter och bilder publiceras bara med ditt godkännande',
    ". L'annuaire automatique ne reprend que les données officielles publiques des courses (partants, résultats).": '. Det automatiska registret visar bara officiella, offentliga tävlingsuppgifter (starter, resultat).',
    'Vous pouvez faire retirer votre page': 'Du kan få din sida borttagen', 'à tout moment, sur simple demande.': 'när som helst, det räcker att fråga.',
    'Vous êtes du métier ?': 'Arbetar du med travet?', 'Éleveur, entraîneur, propriétaire ou groupement de propriétaires : votre page est gratuite.': 'Uppfödare, tränare, ägare eller ägargrupp: din sida är gratis.',
    'Deux formules, au choix :': 'Välj mellan två sätt:', 'Nous nous en chargeons': 'Vi sköter det',
    "Pas le temps ? Envoyez-nous ce que vous avez : votre fichier Excel de chevaux ou de poulains, vos photos, quelques lignes sur vous. Nous mettons tout en page, vous relisez, et c'est en ligne.": 'Har du inte tid? Skicka det du har: din Excel-fil med hästar eller föl, dina bilder, några rader om dig. Vi gör sidan, du läser igenom, och den är ute.',
    'Vous la gérez vous-même': 'Du sköter den själv', 'Vous demandez votre accès, puis vous ajoutez textes, photos et annonces quand vous voulez, depuis votre téléphone.': 'Du ansöker om åtkomst och lägger sedan in texter, bilder och annonser när du vill, från din telefon.',
    'Envoyer mes fichiers et photos': 'Skicka mina filer och bilder', 'Gérer ma page moi-même': 'Sköta min sida själv',
    "Vos fichiers par e-mail, par Messenger ou par WhatsApp : comme cela vous arrange. Pour gérer la page vous-même, créez d'abord votre compte N-TURF (gratuit) puis faites la demande : nous vérifions que c'est bien vous. Vous pouvez aussi commencer avec nous, et reprendre la main plus tard.": 'Skicka dina filer via e-post, Messenger eller WhatsApp, som det passar dig. För att sköta sidan själv skapar du först ett N-TURF-konto (gratis) och ansöker sedan: vi kontrollerar att det verkligen är du. Du kan också börja med oss och ta över senare.',
    "Votre page est gratuite. Vos textes et photos ne sont publiés qu'avec votre accord ; l'annuaire ne reprend que les données officielles publiques des courses. Vous pouvez faire retirer votre fiche à tout moment.": 'Din sida är gratis. Dina texter och bilder publiceras bara med ditt godkännande; registret visar bara officiella, offentliga tävlingsuppgifter. Du kan få din sida borttagen när som helst.',
    // Pages des rubriques (exemples)
    'Ceux qui préparent les chevaux au quotidien. Présentez votre écurie, votre effectif et vos partants.': 'De som förbereder hästarna varje dag. Presentera ditt stall, dina hästar och dina starter.',
    'Ceux qui font naître les champions. Présentez votre élevage, vos souches et vos produits.': 'De som föder upp mästarna. Presentera din uppfödning, dina stammar och dina avkommor.',
    "Un propriétaire seul ou un groupement d'amis qui fait courir ses chevaux sous ses couleurs, chez un ou plusieurs entraîneurs.": 'En ensam ägare eller ett kompisgäng som tävlar med sina hästar i egna färger, hos en eller flera tränare.',
    'Ceux qui montent et qui drivent, professionnels comme amateurs : leurs montes, leurs victoires et leurs résultats, mis à jour chaque jour.': 'De som kör och rider, proffs som amatörer: deras uppsittningar, segrar och resultat, uppdaterade varje dag.',
    'Jockey, driver, professionnel ou amateur : votre page est gratuite.': 'Jockey eller kusk, proffs eller amatör: din sida är gratis.',
    'Exemple de présentation.': 'Exempel på presentation.',
    "L'entraîneur et les chevaux de cette page sont inventés. Ils montrent ce que pourrait être votre page.": 'Tränaren och hästarna på den här sidan är påhittade. De visar hur din sida skulle kunna se ut.',
    "L'écurie et les chevaux de cette page sont inventés. Ils montrent ce que pourrait être votre page.": 'Stallet och hästarna på den här sidan är påhittade. De visar hur din sida skulle kunna se ut.',
    "L'élevage et les chevaux de cette page sont inventés. Ils montrent ce que pourrait être votre page.": 'Uppfödningen och hästarna på den här sidan är påhittade. De visar hur din sida skulle kunna se ut.',
    "Carrière d'entraîneur": 'Tränarkarriär', 'victoires': 'segrar', 'fois dans les 3': 'gånger bland de 3 första', 'courses': 'lopp', 'chevaux': 'hästar', 'entraîneurs': 'tränare',
    'Parcours': 'Bakgrund', "Le mot de l'entraîneur": 'Tränarens ord', "Les chevaux de l'écurie": 'Stallets hästar', 'Prochains partants': 'Kommande starter',
    "Annonces de l'écurie": 'Stallets annonser', "L'histoire de l'écurie": 'Stallets historia', "Le bilan de l'écurie": 'Stallets statistik',
    'Les chevaux et leurs entraîneurs': 'Hästarna och deras tränare', 'Cheval': 'Häst', 'Entraîneur': 'Tränare', "La vie de l'écurie": 'Livet i stallet',
    "Le mot de l'éleveur": 'Uppfödarens ord', "Le champion de l'élevage": 'Uppfödningens stjärna', 'de gains': 'i insprunget', "Les autres produits de l'élevage": 'Uppfödningens andra avkommor',
    'Gains': 'Insprunget', 'Chevaux à vendre': 'Hästar till salu', 'Annuaire': 'Register', 'Chargement…': 'Laddar…',
    // Exemples des rubriques
    "[ Photo de l'écurie ou d'un cheval à l'entraînement ]": '[ Bild på stallet eller en häst i träning ]', 'Entraîneur et driver · trot': 'Tränare och kusk · trav',
    "Centre d'entraînement · hippodromes habituels": 'Träningsanläggning · vanliga banor', 'Effectif actuel : 18 chevaux': 'Antal hästar i träning: 18',
    "Ici, l'entraîneur présente son parcours : où il a appris le métier, ses débuts, son installation, les chevaux qui l'ont marqué.": 'Här berättar tränaren om sin bakgrund: var yrket lärdes in, de första åren, etableringen, hästarna som betytt mest.',
    "Avant une course : l'état du cheval, la ferrure, l'objectif. Des nouvelles de l'écurie, sans conseil de jeu.": 'Inför ett lopp: hästens form, skoning, målsättning. Nyheter från stallet, utan speltips.',
    "Les partants de l'écurie s'affichent ici avec l'hippodrome et l'heure de la course.": 'Stallets starter visas här med bana och starttid.',
    "Places à l'entraînement pour de nouveaux propriétaires, chevaux à vendre, recherche de lad ou d'apprenti.": 'Lediga träningsplatser för nya ägare, hästar till salu, hästskötare eller lärling sökes.',
    "[ Photo de la casaque, des associés ou d'une victoire ]": '[ Bild på färgerna, delägarna eller en seger ]', 'Groupement de propriétaires · trot': 'Ägargrupp · trav',
    'Casaque bleue, étoile or · créée en 2021': 'Blå dress, guldstjärna · bildat 2021',
    "Ici, l'écurie raconte comment elle est née : une bande d'amis, un premier cheval acheté ensemble, la première victoire, les objectifs de la saison.": 'Här berättar stallet hur det kom till: ett kompisgäng, en första häst köpt tillsammans, den första segern, säsongens mål.',
    "Les chevaux de l'écurie qui courent bientôt, avec l'hippodrome et l'heure.": 'Stallets hästar som snart startar, med bana och tid.',
    "Photos de victoires, sorties à l'hippodrome, nouvelles des chevaux au repos.": 'Segerbilder, besök på banan, nyheter om hästarna som vilar.',
    "[ Photo de l'élevage, des poulinières ou des poulains ]": '[ Bild på uppfödningen, stona eller fölen ]', 'Éleveur de trotteurs': 'Uppfödare av travhästar',
    "Commune de l'élevage · région": 'Uppfödningens ort · region',
    "Ici, l'éleveur raconte son élevage : son histoire, ses juments de tête, ce qu'il recherche chez un trotteur, ses meilleurs souvenirs de courses.": 'Här berättar uppfödaren om sin uppfödning: historien, de bästa stona, vad som eftersträvas hos en travare, de bästa tävlingsminnena.',
    'Hongre bai, 6 ans · par Étalon Exemple et Jument Modèle': 'Brun valack, 6 år · e. Étalon Exemple u. Jument Modèle',
    "Dès qu'un cheval de l'élevage est partant, il s'affiche ici avec l'hippodrome et l'heure de la course.": 'Så snart en häst från uppfödningen ska starta visas den här med bana och starttid.',
    "Yearlings, chevaux à l'entraînement, poulinières : l'éleveur publie ses annonces ici.": 'Ettåringar, hästar i träning, ston: uppfödaren lägger ut sina annonser här.',
    '· 4 ans': '· 4 år', '· 3 ans': '· 3 år', '· 5 ans': '· 5 år',
    // Fiche d'un pro (pro.html)
    'Vous êtes ce professionnel ?': 'Är det du?', 'Cette fiche reprend seulement des données officielles publiques des courses (partants, résultats).': 'Den här sidan visar bara officiella, offentliga tävlingsuppgifter (starter, resultat).',
    'Réclamez-la gratuitement': 'Gör anspråk på den gratis', "pour la compléter vous-même (présentation, photos, annonces), ou envoyez-nous vos informations et nous nous en chargeons. Vous pouvez aussi demander qu'elle soit retirée.": 'för att komplettera den själv (presentation, bilder, annonser), eller skicka dina uppgifter så sköter vi det. Du kan också be att den tas bort.',
    'Réclamer ma fiche': 'Gör anspråk på min sida', 'Nous écrire': 'Skriv till oss', 'Fiche introuvable.': 'Sidan hittades inte.', 'Fiche indisponible pour le moment.': 'Sidan är inte tillgänglig just nu.',
    'Prochaines montes': 'Kommande uppsittningar', 'Derniers résultats': 'Senaste resultat', 'Les chevaux drivés': 'Körda hästar', 'Les chevaux montés': 'Ridna hästar',
    "Les chevaux de l'élevage vus au départ": 'Uppfödningens hästar som har startat', 'Les chevaux vus au départ': 'Hästar som har startat', 'Ses entraîneurs': 'Tränare',
    'Les entraîneurs de ses produits': 'Avkommornas tränare', 'Les entraîneurs pour qui il monte le plus': 'Tränare som kusken kör mest för', 'Écuries dont il entraîne des chevaux': 'Stall vars hästar tränaren har',
    'non placé': 'oplacerad', 'Driver': 'Kusk', 'Jockey': 'Jockey', 'Jockey et driver': 'Jockey och kusk', 'Éleveur': 'Uppfödare', 'Écurie de propriétaires': 'Ägarstall',
    'Annuaire des écuries': 'Register över ägarstall', 'Annuaire des jockeys et drivers': 'Register över kuskar och jockeys', 'Annuaire des éleveurs': 'Register över uppfödare', 'Annuaire des entraîneurs': 'Register över tränare',
    // Annuaire (annuaire.js)
    'Rechercher un nom…': 'Sök ett namn…', 'Les plus victorieux': 'Flest segrar', 'Vus récemment': 'Senast sedda', 'Par nom': 'Efter namn', 'Voir plus': 'Visa fler',
    'Aucun nom trouvé.': 'Inget namn hittades.', "L'annuaire se remplit avec les courses du jour : revenez un peu plus tard.": 'Registret fylls på med dagens lopp: kom tillbaka lite senare.',
    'Annuaire indisponible pour le moment.': 'Registret är inte tillgängligt just nu.',
    'Créé automatiquement à partir des partants officiels des courses suédoises (ATG) et mis à jour chaque jour : chevaux au départ, résultats officiels.': 'Skapas automatiskt utifrån de officiella startlistorna för svenska lopp (ATG) och uppdateras varje dag: startande hästar, officiella resultat.',
    'Créé automatiquement à partir des partants officiels des courses finlandaises publiées par ATG (Vermo et les grandes réunions) et mis à jour chaque jour : chevaux au départ, résultats officiels.': 'Skapas automatiskt utifrån de officiella startlistorna för finska lopp som ATG publicerar (Vermo och de stora tävlingsdagarna) och uppdateras varje dag: startande hästar, officiella resultat.',
    'Les hippodromes de Suède arrivent bientôt.': 'Sveriges travbanor kommer snart.', 'Les hippodromes de Finlande arrivent bientôt.': 'Finlands travbanor kommer snart.', 'Finlande': 'Finland'
  };
  // Métier · discipline (fiches) et discipline · lieu (annuaire)
  var MET = { 'Entraîneur': 'Tränare', 'Driver': 'Kusk', 'Jockey': 'Jockey', 'Jockey et driver': 'Jockey och kusk', 'Driver amateur': 'Amatörkusk', 'Jockey amateur': 'Amatörjockey', 'Jockey et driver amateur': 'Amatörjockey och kusk', 'Éleveur': 'Uppfödare', 'Écurie de propriétaires': 'Ägarstall' };
  var DSC = { trot: 'trav', galop: 'galopp', plat: 'galopp', obstacle: 'hinder', 'trot plat': 'trav galopp', Trot: 'Trav', Galop: 'Galopp', Plat: 'Galopp', Obstacle: 'Hinder' };
  // Phrases avec des nombres ou des dates
  var R = [
    [/^Toutes \((\d+)\)$/, 'Alla ($1)'],
    [/^(.+) \((\d+)\)$/, function(t, a, n){ return (D[a] || a) + ' (' + n + ')'; }],
    [/^\((\d+)(?:er|e)\)$/, '($1:a)'],
    [/^((?:🇸🇪|🇫🇮) )?(Entraîneur|Driver|Jockey|Jockey et driver|Driver amateur|Jockey amateur|Jockey et driver amateur|Éleveur|Écurie de propriétaires) · (.+)$/, function(t, f, m, d){ return (f || '') + MET[m] + ' · ' + (DSC[d] || d); }],
    [/^(🇸🇪|🇫🇮) (Annuaire des .+)$/, function(t, f, a){ return f + ' ' + (D[a] || a); }],
    [/^(Trot|Galop|Plat|Obstacle)( · .+)?$/, function(t, d, r){ return (DSC[d] || d) + (r || ''); }],
    [/^(\d+) victoires? · (\d+) fois dans les 3 · (\d+) partants?$/, '$1 seg. · $2 gånger bland de 3 första · $3 starter'],
    [/^Vu le (.+)$/, 'Senast sedd $1'], [/^Depuis le (.+)$/, 'Sedan $1'],
    [/^Fiche automatique de l'annuaire · données officielles des courses depuis le (.+)$/, 'Automatisk sida i registret · officiella tävlingsuppgifter sedan $1'],
    [/^(\d+)e$/, '$1:a'], [/^1er$/, '1:a'], [/^victoires?$/, 'segrar'], [/^partants?$/, 'starter'], [/^montes?$/, 'uppsittningar'],
    [/^(\d+) membres? en ligne$/, '$1 medlem(mar) online'], [/^(.+) vict\.$/, '$1 seg.']
  ];
  function tr(s){
    var t = s.trim(); if (!t) return null;
    var r = Object.prototype.hasOwnProperty.call(D, t) ? D[t] : null;
    if (r === null) for (var i = 0; i < R.length; i++) if (R[i][0].test(t)) { r = t.replace(R[i][0], R[i][1]); break; }
    return r === null || r === t ? null : s.replace(t, r);
  }
  var SAUT = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, CODE: 1 };
  function traduire(n){
    if (!n) return;
    if (n.nodeType === 3) { if (n.parentNode && SAUT[n.parentNode.tagName]) return; var r = tr(n.nodeValue); if (r !== null) n.nodeValue = r; return; }
    if (n.nodeType !== 1 || (n.closest && n.closest('[translate="no"]'))) return;
    if (n.tagName === 'INPUT') { if (n.placeholder) { var p = tr(n.placeholder); if (p !== null) n.placeholder = p; } return; }
    if (SAUT[n.tagName]) return;
    ['placeholder', 'title', 'aria-label'].forEach(function(a){ var v = n.getAttribute(a); if (v) { var x = tr(v); if (x !== null) n.setAttribute(a, x); } });
    var w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), x;
    while ((x = w.nextNode())) {
      if (x.nodeType === 3) { if (!x.parentNode || SAUT[x.parentNode.tagName]) continue; var r2 = tr(x.nodeValue); if (r2 !== null) x.nodeValue = r2; }
      else if (x.tagName === 'INPUT' && x.placeholder) { var p2 = tr(x.placeholder); if (p2 !== null) x.placeholder = p2; }
    }
  }
  traduire(document.body);
  new MutationObserver(function(M){ M.forEach(function(m){
    if (m.type === 'characterData') traduire(m.target); else m.addedNodes.forEach(traduire);
  }); }).observe(document.body, { childList: true, subtree: true, characterData: true });
})();
