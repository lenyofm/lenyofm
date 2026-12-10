# LenyOFM — Espace Accompagnement

Plateforme des élèves de l'accompagnement LenyOFM (dashboard, tâches, chiffres, calls, rediffusions, SOP, demandes Loom, paiements, admin et closer).

- `index.html` : design et pages
- `app.js` : toute la logique (Firebase Auth + Realtime Database, temps réel)
- `database.rules.json` : règles de sécurité à coller dans Firebase → Realtime Database → Règles

Hébergé sur GitHub Pages : chaque modification poussée sur `main` est en ligne en ~1 minute.

Rôles : `admin`, `closer`, `elite`, `pro`, `starter`. Les comptes se créent depuis le Panneau Admin, l'onboarding closer, ou un lien d'invitation.
