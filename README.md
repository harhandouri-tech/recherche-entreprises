# Recherche d'entreprises

Page de recherche d'entreprises françaises, affichée dans Flexio via un widget Iframe.

- Données : API Recherche d'entreprises (https://recherche-entreprises.api.gouv.fr), sans clé. Seules les entreprises actives sont affichées.
- Clic sur une ligne : popup de détail (identité, activité, siège, dirigeants, finances).
- En haut de la popup : nom, SIREN, SIRET et adresse en lecture seule, puis Interlocuteur + Email + Téléphone et le bouton Envoyer, qui enregistre la fiche dans une ressource Flexio. Le relais relit la fiche par SIREN : les données Sirene envoyées à Flexio ne peuvent pas être modifiées depuis la page.
- Filtre code postal : 5 chiffres (code postal exact) ou 2 chiffres pour un département (ex : 29, 2A, 971).
- Paramètres d'URL facultatifs : `?nom=...&cp=...&ville=...&adresse=...` pré-remplissent le formulaire et lancent la recherche.

## Hébergement

Le site est déployé sur **Vercel** (page + relais `api/contact.js` et `api/routage.js`). C'est l'URL Vercel qu'il faut mettre dans le widget Iframe de Flexio : depuis GitHub Pages, la recherche fonctionne mais le bouton Envoyer ne peut pas enregistrer (pas de relais).

Variables d'environnement à définir dans Vercel (Settings > Environment Variables) :

| Variable | Obligatoire | Rôle |
| --- | --- | --- |
| `FLEXIO_BEARER` | oui | Token de la connexion API Service « API_IN recherche entreprises ». Ne jamais le mettre dans le code. |
| `FLEXIO_URL` | non | URL du point d'entrée Flexio (par défaut : `https://api.flexio.io/customer/sync/pegase-expert-demo/rechercheEntreprises/contact`). |
| `ALLOWED_ORIGINS` | non | Origines autorisées en plus du site lui-même, séparées par des virgules. |
| `PISTE_CLIENT_ID` | pour l'annuaire | Client ID OAuth de l'application PISTE abonnée à l'API « Annuaire G2B ». |
| `PISTE_CLIENT_SECRET` | pour l'annuaire | Secret OAuth de cette application. Ne jamais le mettre dans le code. |
| `CPRO_TECH_LOGIN`, `CPRO_TECH_PASSWORD` | si l'annuaire l'exige | Compte technique Chorus Pro, envoyé dans l'en-tête `cpro-account`. |
| `PISTE_OAUTH_URL`, `ANNUAIRE_API_URL` | non | URL du jeton et de l'API (sandbox par défaut ; à changer pour la production). |

## Fichiers

- `index.html` : la page (HTML, CSS et JavaScript, sans dépendance).
- `api/contact.js` : relais Vercel qui ajoute le token et appelle l'API Service de Flexio (scénario « Définir un service d'API simple », point d'entrée `contact`, paramètres `siren;siret;nom;adresse;code_postal;ville;forme_juridique;naf;activite;date_creation;categorie;effectif;tva;interlocuteur;email;telephone`).
- `api/routage.js` : relais Vercel qui interroge l'annuaire de la facturation électronique (API « Annuaire G2B » de l'AIFE via PISTE) pour un SIREN et renvoie ses lignes : code routage, suffixe, SIRET, identifiant d'adressage, statut de la plateforme.
- `natures-juridiques.json`, `codes-naf.json` : libellés des formes juridiques et des codes NAF, repris du projet [annuaire-entreprises-data-gouv-fr/search-api](https://github.com/annuaire-entreprises-data-gouv-fr/search-api) sous licence MIT (voir `LICENSE-libelles.txt`).
