/**
 * LenyOFM — Relance automatique des élèves inactifs
 * Tourne chaque jour (déclencheur Apps Script) sur le compte leny@ofmsystem.com.
 * Envoie un email aux élèves sans connexion depuis 7, 14 et 30 jours.
 * Lecture seule sur Firebase (rôle Lecteur), aucun mot de passe ni clé dans ce fichier.
 */
const DB_URL = 'https://lenyofm-platform-default-rtdb.europe-west1.firebasedatabase.app';
const SITE_URL = 'https://lenyofm.github.io/lenyofm/';
const SENDER_NAME = 'LenyOFM Accompagnement';
const PALIERS = [7, 14, 30]; // jours d'inactivité qui déclenchent un email

function relanceInactifs() {
  const res = UrlFetchApp.fetch(DB_URL + '/users.json?access_token=' + ScriptApp.getOAuthToken(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Lecture Firebase impossible : ' + res.getContentText());
  const users = JSON.parse(res.getContentText()) || {};
  const today = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  let sent = 0;
  Object.keys(users).forEach(function (uid) {
    const u = users[uid];
    if (!u || !u.email || ['elite', 'pro', 'starter'].indexOf(u.grade) < 0) return;
    if (u.suspended || (u.expiresAt && u.expiresAt < today)) return;
    const last = u.lastSeen || u.createdAt;
    if (!last) return;
    const days = Math.floor((Date.now() - last) / 86400000);
    if (PALIERS.indexOf(days) < 0) return;
    envoyer(u, days);
    sent++;
  });
  console.log(sent + ' email(s) envoyé(s)');
}

function envoyer(u, days) {
  const prenom = String(u.name || '').split(' ')[0] || 'toi';
  const sujets = {
    7: prenom + ', ça fait une semaine 👀',
    14: prenom + ', on ne t\'a pas vu depuis 2 semaines',
    30: prenom + ', ton espace t\'attend toujours'
  };
  const textes = {
    7: 'Ça fait 7 jours que tu ne t\'es pas connecté à ton espace. Les élèves qui avancent le plus sont ceux qui reviennent chaque semaine : mets à jour tes chiffres, coche tes tâches et regarde les dernières rediffusions.',
    14: 'Deux semaines sans connexion. Si tu bloques sur quelque chose, c\'est exactement le moment de poser ta question à Leny ou de revoir les SOP. Une petite action aujourd\'hui suffit pour relancer la machine.',
    30: 'Ça fait un mois. Ton accompagnement est toujours là : tes tâches, les calls groupés, les replays et le mur des victoires. Reviens faire le point, même 10 minutes.'
  };
  const html =
    '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0d1630;line-height:1.6">' +
    '<p style="font-size:13px;letter-spacing:2px;color:#00a3d9;font-weight:bold">LENYOFM · ACCOMPAGNEMENT</p>' +
    '<p>Salut ' + esc(prenom) + ',</p><p>' + textes[days] + '</p>' +
    '<p style="margin:28px 0"><a href="' + SITE_URL + '" style="background:#00c2ff;color:#05070f;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Ouvrir mon espace →</a></p>' +
    '<p>On se voit à l\'intérieur 💪<br>Leny</p></div>';
  MailApp.sendEmail({
    to: u.email,
    name: SENDER_NAME,
    subject: sujets[days],
    htmlBody: html,
    body: 'Salut ' + prenom + ',\n\n' + textes[days] + '\n\nTon espace : ' + SITE_URL + '\n\nLeny'
  });
}

function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

/** À lancer une seule fois : installe le déclencheur quotidien (10h, heure de Paris) et envoie un email test. */
function installer() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('relanceInactifs').timeBased().everyDays(1).atHour(10).inTimezone('Europe/Paris').create();
  relanceInactifs();
  envoyer({ name: 'Leny (test)', email: Session.getActiveUser().getEmail() }, 7);
}
