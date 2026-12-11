# Recherche d'entreprises

Page de recherche d'entreprises françaises, affichée dans Flexio via un widget Iframe.

- Données : API Recherche d'entreprises (https://recherche-entreprises.api.gouv.fr), sans clé. Seules les entreprises actives sont affichées.
- Clic sur une ligne : popup de détail (identité, activité, siège, dirigeants, finances).
- En haut de la popup : Email + Téléphone + bouton Envoyer, qui enregistre le contact dans la ressource Flexio « Contacts entreprises ».
- Paramètres d'URL facultatifs : `?nom=...&cp=...&ville=...&adresse=...` pré-remplissent le formulaire et lancent la recherche.

## Hébergement

Le site est déployé sur **Vercel** (page + relais `api/contact.js`). C'est l'URL Vercel qu'il faut mettre dans le widget Iframe de Flexio : depuis GitHub Pages, la recherche fonctionne mais le bouton Envoyer ne peut pas enregistrer (pas de relais).

Variables d'environnement à définir dans Vercel (Settings > Environment Variables) :

| Variable | Obligatoire | Rôle |
| --- | --- | --- |
| `FLEXIO_BEARER` | oui | Token de la connexion API Service « API_IN recherche entreprises ». Ne jamais le mettre dans le code. |
| `FLEXIO_URL` | non | URL du point d'entrée Flexio (par défaut : `https://pegase-expert-demo.flexio.io/customer/sync/pegase-expert-demo/rechercheEntreprises/contact`). |
| `ALLOWED_ORIGINS` | non | Origines autorisées en plus du site lui-même, séparées par des virgules. |

## Fichiers

- `index.html` : la page (HTML, CSS et JavaScript, sans dépendance).
- `api/contact.js` : relais Vercel qui ajoute le token et appelle l'API Service de Flexio (scénario « Définir un service d'API simple », point d'entrée `contact`, paramètres `siren;nom;email;telephone`).
- `natures-juridiques.json`, `codes-naf.json` : libellés des formes juridiques et des codes NAF, repris du projet [annuaire-entreprises-data-gouv-fr/search-api](https://github.com/annuaire-entreprises-data-gouv-fr/search-api) sous licence MIT (voir `LICENSE-libelles.txt`).
