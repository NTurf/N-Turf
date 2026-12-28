// 17/12/2026 : message privé de bienvenue envoyé automatiquement par N-Turf (l'administrateur) à chaque nouvel inscrit.
// Pas d'e-mail (Brevo abandonné le 27/11) : la page bienvenue.html et ce message privé le remplacent.
export function texteBienvenue(pseudo) {
  return `Bienvenue sur N-TURF, ${pseudo} !

Ton compte est créé. Pour te reconnecter, il te suffit de ton pseudo (ou de ton adresse e-mail) et de ton mot de passe. Si tu l'oublies : page « Mot de passe ou pseudo oublié ? », tu tapes ton pseudo, ton adresse e-mail d'inscription et tu choisis un nouveau mot de passe, tout seul.

Pour bien commencer :
1. Joue le Concours Quinté+ (gratuit) ou une course à La Balançoire, dans Course par course : ça te débloque les synthèses du jour (synthèse des membres, synthèse du concours…). C'est à refaire chaque jour.
2. Publie tes pronos dans Tagada, avec les pronostiqueurs : ta fiche, ton historique et tes résultats aux vrais rapports PMU.
3. Viens discuter sur le Tchat avec les autres passionnés.
4. Installe N-TURF sur ton téléphone comme une application (page « Installer l'application », en bas du site).

Une question, une idée ? Réponds simplement à ce message.
Bonnes courses !
Bruno – N-TURF`;
}

// envoi du message : contact déjà accepté (pas de « demande de contact » à valider), message non lu
export async function envoyerBienvenue(db, userId, pseudo) {
  const adm = await db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").first();
  if (!adm || adm.id === userId) return;
  const [a, b] = adm.id < userId ? [adm.id, userId] : [userId, adm.id];
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO contacts (a, b, demandeur, statut) VALUES (?, ?, ?, 'accepte')").bind(a, b, adm.id),
    db.prepare('INSERT INTO mp (de, a, texte) VALUES (?, ?, ?)').bind(adm.id, userId, texteBienvenue(pseudo)),
  ]);
}
