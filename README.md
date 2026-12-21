# EAD Backstage

Application web installable (PWA) pour la logistique backstage du festival EAD : runs et navettes des artistes, dispatch, loges.

## Contenu

- Frontend statique (HTML, CSS, JavaScript, sans build) : `index.html`, `app.js`, `dispatch.js`, `loges.js`, `carte.js`, `sw.js`.
- `appscript/` : copie versionnée des scripts Google Apps Script. Le code tourne côté Google, pas dans ce dépôt. Voir `appscript/README.md`.
- `AGENTS.md` : contexte, conventions et règles de développement. `TODO.md` : suivi des tâches.

## Lancer en local

```
python -m http.server
```

Puis ouvrir `http://localhost:8000`. En `file://`, le service worker ne fonctionne pas.

## Backend

L'API est une Web App Google Apps Script, hors de ce dépôt. Le code de `appscript/` doit être recopié dans le projet Apps Script du classeur, puis publié en nouvelle version du déploiement existant. L'URL de l'API est dans `config.js`.

## Sécurité

Le dépôt est public : aucun secret ici. Les mots de passe, tokens et identifiants privés vivent dans les Script Properties d'Apps Script. Détails dans `AGENTS.md`.
