import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initConcours, courseDuJour, jourConcours, parisJour, tablePronos, joueurTM, jeuxValides, miseTM, JEUX_TM, isoVersFr } from '../../_concours.js';
import { prepEcurie, opsMise } from '../../_ecurie.js';

// Enregistre le pronostic du jour : 8 chevaux classés, jusqu'à 5 minutes avant le départ.
// Une fois validé, il est VERROUILLÉ : plus aucune modification (sauf correction exceptionnelle de l'administrateur, tracée).
// En échange, le joueur voit les pronostics des autres et la synthèse collective.
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await initConcours(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Réservé aux membres.' }, 401);
  let b; try { b = await request.json(); } catch (e) { return json({ erreur: 'Demande illisible.' }, 400); }
  // 20/12/2026 : salle 'tm' = concours de Turf Manager (réservé aux joueurs qui possèdent un cheval ou des parts)
  const salle = b.salle === 'tm' ? 'tm' : 'pro', T = tablePronos(salle);
  if (salle === 'tm' && !(await joueurTM(db, u))) return json({ erreur: 'Pour jouer le concours de Turf Manager, il faut posséder au moins un cheval ou une part.' }, 403);
  // La page envoie la date qu'elle affiche : on enregistre sous cette date-là
  // (aujourd'hui ou demain préparé le soir), jamais sous une autre date devinée.
  const auj = parisJour(), demain = new Date(auj + 'T12:00:00Z'); demain.setUTCDate(demain.getUTCDate() + 1);
  const iso = (b.date === auj || b.date === demain.toISOString().slice(0, 10)) ? b.date : await jourConcours(db);
  let j; try { j = await courseDuJour(db, iso); } catch (e) { return json({ erreur: 'Le programme du PMU ne répond pas, réessaie dans un instant.' }, 502); }
  if (!j) return json({ erreur: "Pas de Quinté+ trouvé aujourd'hui." }, 400);
  if (j.statut === 'calcule' || !j.heure || Date.now() > j.heure - 5 * 60000) return json({ erreur: 'Les pronostics sont fermés : ils se ferment 5 minutes avant le départ.' }, 400);
  const deja = await db.prepare(`SELECT chevaux, saisi${salle === 'tm' ? ', jeux, mise' : ''} FROM ${T} WHERE date = ? AND user_id = ?`).bind(iso, u.id).first();
  // Déjà validé : on le renvoie tel quel (verrouillé) au lieu d'une erreur,
  // pour que la page le réaffiche au lieu de redemander de tout refaire.
  if (deja) return json({ ok: true, deja: true, date: iso, chevaux: JSON.parse(deja.chevaux), saisi: deja.saisi, jeux: deja.jeux ? JSON.parse(deja.jeux) : undefined, mise: deja.mise });
  const ch = (b.chevaux || []).map((x) => parseInt(x, 10));
  const partants = JSON.parse(j.partants || '[]').filter((p) => !p.np).map((p) => p.n);
  if (ch.length !== 8 || ch.some((x) => !partants.includes(x)) || new Set(ch).size !== 8) return json({ erreur: 'Il faut classer 8 chevaux différents, tous partants (pas de non-partant).' }, 400);
  // 21/12/2026 (Bruno) : Turf Manager en fers — le joueur choisit ses paris, la mise est retirée tout de suite
  // (trésorerie de concours, puis compte principal quand elle est vide). Tout ou rien : pronostic et mise ensemble.
  if (salle === 'tm') {
    await prepEcurie(db);
    const jeux = jeuxValides(b.jeux);
    if (!jeux.length) return json({ erreur: 'Choisis au moins un pari : Tiercé, Quarté+, Quinté+ ou Multi en 4.' }, 400);
    const mise = miseTM(iso, jeux);
    const pay = await opsMise(db, u.id, mise, new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }), `🏆 Concours Quinté+ du ${isoVersFr(iso)} : ${jeux.map((k) => JEUX_TM[k]).join(', ')}`, `cqm-${iso}-${u.id}`);
    if (pay.erreur) return json({ erreur: pay.erreur }, 400);
    try {
      await db.batch([db.prepare(`INSERT INTO ${T} (date, user_id, chevaux, saisi, jeux, mise) VALUES (?, ?, ?, datetime('now'), ?, ?)`).bind(iso, u.id, JSON.stringify(ch), JSON.stringify(jeux), mise), ...pay.ops]);
    } catch (e) { return json({ erreur: 'Ton pronostic est déjà validé : il est verrouillé.' }, 400); }
    const r = await db.prepare(`SELECT saisi FROM ${T} WHERE date = ? AND user_id = ?`).bind(iso, u.id).first();
    return json({ ok: true, date: iso, chevaux: ch, saisi: r && r.saisi, jeux, mise });
  }
  // INSERT simple : si deux validations arrivent en même temps, la seconde échoue (pas d'écrasement)
  try {
    await db.prepare(`INSERT INTO ${T} (date, user_id, chevaux, saisi) VALUES (?, ?, ?, datetime('now'))`).bind(iso, u.id, JSON.stringify(ch)).run();
  } catch (e) { return json({ erreur: 'Ton pronostic est déjà validé : il est verrouillé.' }, 400); }
  const r = await db.prepare(`SELECT saisi FROM ${T} WHERE date = ? AND user_id = ?`).bind(iso, u.id).first();
  return json({ ok: true, date: iso, chevaux: ch, saisi: r && r.saisi });
}
