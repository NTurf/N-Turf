# Site N-TURF (n-turf.net) — règles pour toute modification

Site de Bruno (administrateur, pseudo « N-Turf »), en français, hébergé sur Cloudflare Pages
(fonctions dans `functions/`, base D1 liée sous le nom `DB`). Toute publication sur `main` part en ligne.

## Règle n° 1 : la journée de demain se prépare la veille au soir

Bruno et les contributeurs préparent la journée du lendemain dès le soir (fichier N-Turf du lendemain
publié ou mis en attente, tickets, coups de cœur, Balançoire, Ticket du jour…). Le 28/11/2026, plusieurs
pages ont bloqué parce qu'elles ne connaissaient que « aujourd'hui ». Donc, pour toute page ou API :

- Ne jamais figer une action sur la date du jour côté serveur (`auj()`, `toLocaleDateString('fr-CA')`…) :
  accepter la date envoyée par la page quand c'est **aujourd'hui ou demain** (l'administrateur : tout jour).
- Côté page : un formulaire de publication doit rester disponible sur **aujourd'hui et demain**,
  et demain doit toujours être proposé dans les listes de dates.
- Quand la journée du jour est finie / close et que celle de demain existe, la page s'ouvre sur demain.
- Les pages d'administration utilisent `attente.js` (barre « Je prépare : Aujourd'hui | Demain »).

## Règle n° 2 : noms d'hippodrome

Ne jamais comparer un nom d'hippodrome par simple `includes` : utiliser `trouverReunion` / `memeHippo`
de `functions/_pmu.js` (tolèrent une faute de frappe). Le course par course publié est corrigé
d'après le programme PMU (`functions/api/admin/cpc.js`).

## Règle n° 3 : rapports PMU

Une combinaison gagnante sans rapport n'est jamais comptée perdante (« en attente »). Le PMU ne publie
souvent plus qu'un « Bonus 4sur5 » au Quinté+ : il paie aussi le Bonus 4.

## Vérifier avant d'envoyer

`node --check` / import des fonctions modifiées, et contrôle des `<script>` des pages HTML modifiées.

## Feuille de style et cache

La feuille de style s'appelle `nturf.css` (ancienne `style.css`, renommée le 29/11/2026 : une vieille copie
restait coincée dans le cache de Cloudflare). `_headers` interdit à Cloudflare de garder en cache les `.css`
et `.js`. Après chaque modification, changer le `?v=` dans toutes les pages et fonctions qui les chargent.

## Fiches des Acteurs des courses préparées par Claude

Quand Bruno donne les informations d'un pro (avec son accord), Claude crée la fiche dans `data/acteurs.json`
(id texte, ex. `benoit-travert`) et met les photos dans `data/acteurs/<id>/` (JPEG allégés ~1200 px), puis publie.
`/api/acteurs` mélange ces fiches avec celles de la base (gérées par les pros eux-mêmes). Ne jamais inventer
de présentation ni de « mot » : seulement ce que le pro a fourni. Si le pro veut reprendre la main plus tard,
Bruno crée sa fiche dans l'administration et on retire l'entrée du fichier.

## Versions par langue (/sv/ /fi/ /no/ /da/) — référencement Google

Depuis le 06/12/2026, les pages publiques de la liste `PAGES` de `tools/langues.py` (même liste que
`NT_PAGES_LANGUES` dans `site.js`) existent aussi en copies traduites dans `sv/`, `fi/`, `no/`, `da/`
(le français reste à la racine ; `/fr/…` renvoie vers la racine). Ces copies portent canonical + hreflang,
et `sitemap.xml` liste toutes les versions. **Ne jamais modifier les copies à la main** :
après toute modification d'une page de la liste, d'un `i18n-xx.js` ou d'un `?v=` qu'elles chargent,
relancer `python3 tools/langues.py` (il refait les copies, les balises des pages françaises et le sitemap).
